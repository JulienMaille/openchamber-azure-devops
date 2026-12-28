import http from 'node:http';
import {
  SOURCE_CONTROL_PROVIDER_ERROR_MESSAGE_MAX,
  SOURCE_CONTROL_PROVIDER_PATH,
  SourceControlForgeError,
  createSourceControlForge,
  readSourceControlProviderRequest,
  type SourceControlJson,
  type SourceControlJsonObject,
  type SourceControlMutationResolution,
  type SourceControlMutationResult,
  type SourceControlMutationTarget,
  type SourceControlProbeData,
  type SourceControlProviderError,
  type SourceControlProviderMethod,
  type SourceControlProviderRequest,
  type SourceControlProviderResult,
  type SourceControlReconcileData,
} from '@openchamber/sdk';
import { createAdo, type AdoLabel, type AdoPull, type AdoThread } from './ado.js';
import { buildCi } from './ci.js';
import { coordsFromBinding, projectApiPath, repoApiPath, type Coords } from './coords.js';
import {
  CallError, headRef, integer, isSystemCommentType, objectOf, relPath, selectorOf, stripRef, text,
  type Call, type Input,
} from './core.js';
import {
  compactProject, descriptionText, isClosedWorkItemState, mapPull, mapReviewers, mapThreads, mapWorkItem,
  mapWorkItemComment, pullState, readPrDiff, readPullBaseHead, repoAtCoords, resolveRepo, storedDescription,
  threadStatusOf, isResolvedThread, workItemState, workItemTags, workItemWebUrl, WORK_ITEM_LIST_FIELDS,
  type ChangeRequestStatus, type Issue, type Project,
} from './mapping.js';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
if (!port || !serviceToken) {
  console.error('OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const forge = createSourceControlForge({ env: process.env });
const ado = createAdo(forge);

const PAGE_SIZE = 20;
// shortcut: PR title/number search scans only the 250 newest PRs matching the filters; upgrade when ADO search fits the GET-only proxy.
const QUERY_SCAN_PAGES = 5;
const QUERY_SCAN_SIZE = 50;
const CONTEXT_DIFF_LIMIT = { maxFiles: 60, maxBytes: 1_200_000 };
const PATCH_LIMIT = { maxFiles: 200, maxBytes: 4_000_000 };

type Handler = (call: Call, input: Input, request: SourceControlProviderRequest) => Promise<SourceControlJson>;

const unsupported: Handler = async (_call, _input, request) => {
  throw new CallError(`${request.method} is not something this Git host offers`, 501, 'UNSUPPORTED');
};

const voteOfVerdict = (verdict: string): number => (verdict === 'approve' ? 10 : -10);

const readNames = (normalized: Input): string[] => {
  const value = normalized.names;
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim()))].sort();
};

const sameStringSet = (left: readonly string[], right: readonly string[]): boolean => {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
};

const activeLabelNames = (labels: AdoLabel[]): string[] => [...new Set(labels
  .filter((label) => label && label.active !== false && typeof label.name === 'string' && label.name.trim())
  .map((label) => String(label.name).trim()))];

// ADO's pull request list cuts each description at 400 characters, while the
// preview reads the list body: hydrate cut descriptions from the single pull.
// A small worker pool keeps a page of long descriptions from bursting ADO.
const ADO_LIST_DESCRIPTION_LIMIT = 400;
const mapListedPulls = async (call: Call, coords: Coords, project: Project, pulls: AdoPull[]) => {
  const items = pulls.map((pull) => mapPull(call, pull, project));
  const work = items.filter((_item, index) => {
    const description = pulls[index]?.description;
    return typeof description === 'string' && description.length >= ADO_LIST_DESCRIPTION_LIMIT;
  });
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const item = work[cursor];
      cursor += 1;
      if (!item) return;
      const full = await ado.readPull(call, coords, item.number);
      if (typeof full.description === 'string') item.body = full.description;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, work.length) }, worker));
  return items;
};

const findCommentThread = (threads: AdoThread[], commentRef: string): { thread: AdoThread; comment: NonNullable<AdoThread['comments']>[number] } | null => {
  const match = /^(\d{1,20}):(\d{1,20})$/.exec(commentRef);
  if (!match) return null;
  const thread = threads.find((entry) => String(entry.id) === match[1]);
  const comment = thread?.comments?.find((entry) => Number(entry.id) === Number(match[2]));
  return thread && comment ? { thread, comment } : null;
};

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Azure DevOps may complete a merge asynchronously (HTTP 202 or a still-active PR); poll it for a while. */
const pollPullUntil = async (
  call: Call,
  coords: Coords,
  number: number,
  done: (raw: AdoPull) => boolean,
  timeoutMs: number,
): Promise<AdoPull> => {
  const deadline = Date.now() + timeoutMs;
  let raw = await ado.readPull(call, coords, number);
  while (!done(raw) && Date.now() < deadline) {
    await sleep(750);
    raw = await ado.readPull(call, coords, number);
  }
  return raw;
};

const newestPull = (pulls: AdoPull[]): AdoPull | null => pulls.reduce<AdoPull | null>((best, pull) => (
  !best || (Number(pull.pullRequestId) || 0) > (Number(best.pullRequestId) || 0) ? pull : best
), null);

const readCommits = async (call: Call, coords: Coords, number: number) => {
  const { commits, complete } = await ado.readCommits(call, coords, number);
  const timeline = commits.flatMap((commit) => {
    const sha = (commit.commitId ?? '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) return [];
    return [{
      sha,
      headline: (commit.comment ?? '').split(/\r?\n/)[0] ?? '',
      authorName: commit.author?.name ?? null,
      committedAt: commit.author?.date ?? commit.committer?.date ?? null,
      url: null,
    }];
  });
  return { timeline, complete };
};

const ensureSourceRepo = (input: Input, project: Project): void => {
  const source = objectOf(input, 'sourceRepo');
  const owner = text(source, 'owner');
  const repo = text(source, 'repo');
  if (!owner && !repo) return;
  if (owner.toLowerCase() === project.owner.toLowerCase() && repo.toLowerCase() === project.name.toLowerCase()) return;
  throw new CallError('This pull request lives in a repository outside this project', 404, 'NOT_IN_NETWORK');
};

type PersonChoice = { id: string; login: string; name?: string };

const readProjectPeople = async (call: Call, projectId: string): Promise<PersonChoice[]> => {
  const teams = await ado.readProjectTeams(call, projectId);
  const people = new Map<string, PersonChoice>();
  const queue = teams.filter((team) => team?.id).slice(0, 20);
  const worker = async () => {
    for (;;) {
      const team = queue.shift();
      if (!team?.id || people.size >= 200) return;
      const members = await ado.readTeamMembers(call, projectId, team.id);
      for (const member of members) {
        const identity = member?.identity;
        if (!identity?.id || people.has(identity.id)) continue;
        const login = identity.uniqueName || identity.displayName || identity.id;
        const person: PersonChoice = { id: identity.id, login };
        if (identity.displayName) person.name = identity.displayName;
        people.set(identity.id, person);
        if (people.size >= 200) return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  return [...people.values()].sort((left, right) => left.login.localeCompare(right.login));
};

const assignedOf = (fields: Record<string, unknown>): { id: string; uniqueName: string } => {
  const value = fields['System.AssignedTo'];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { id: '', uniqueName: '' };
  const identity = value as Record<string, unknown>;
  return {
    id: typeof identity.id === 'string' ? identity.id : '',
    uniqueName: typeof identity.uniqueName === 'string' ? identity.uniqueName : '',
  };
};

const handlers = {
  'auth.status': unsupported,
  'auth.verify': async (call) => {
    const host = new URL(call.session.instance).hostname.toLowerCase();
    if (host === 'dev.azure.com' || host.endsWith('.dev.azure.com')) {
      throw new CallError(
        'Azure DevOps cannot check a token on https://dev.azure.com because the address does not name the organization. '
        + 'Add your organization as https://<organization>.visualstudio.com instead; the username can be anything, such as pat.',
        400,
        'INSTANCE_NEEDS_ORGANIZATION',
      );
    }
    try {
      const user = await ado.readConnectionUser(call, '/_apis');
      return { user };
    } catch (error) {
      if (error instanceof CallError && error.status === 404) {
        const legacyOrg = /\.visualstudio\.com$/i.test(host);
        throw new CallError(
          legacyOrg
            ? `No Azure DevOps organization answers at ${call.session.instance}.`
            : `Azure DevOps did not answer at ${call.session.instance}/_apis/connectionData. `
              + 'Cloud organizations must be added as https://<organization>.visualstudio.com; on-premises servers are not supported yet.',
          404,
          'INSTANCE_NOT_FOUND',
        );
      }
      throw error;
    }
  },
  'auth.probe': async (): Promise<SourceControlProbeData> => ({ supported: true }),

  changeRequestStatus: async (call, input) => {
    const { coords, repo, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    const branch = text(input, 'branch');
    const ref = headRef(branch);
    const isBranch = (pull: AdoPull) => (pull.sourceRefName ?? '').toLowerCase() === ref.toLowerCase();
    let found = newestPull((await ado.listPulls(call, coords, {
      'searchCriteria.status': 'active', 'searchCriteria.sourceRefName': ref,
    }, PAGE_SIZE, 0)).filter((pull) => pullState(pull) === 'open' && isBranch(pull)));
    if (!found) {
      found = newestPull((await ado.listPulls(call, coords, {
        'searchCriteria.status': 'all', 'searchCriteria.sourceRefName': ref,
      }, 50, 0)).filter(isBranch));
    }
    const changeRequest = found ? mapPull(call, found, project) : null;
    const status: ChangeRequestStatus = {
      identity: call.identity,
      project,
      branch,
      changeRequest,
      ci: null,
      resolvedRemoteName: text(input, 'remote') || null,
      defaultBranch: stripRef(repo.defaultBranch) || null,
    };
    if (changeRequest) status.canMerge = changeRequest.state === 'open' && changeRequest.mergeable === true;
    return status as unknown as SourceControlJson;
  },

  listChangeRequests: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    const page = Math.max(1, integer(input, 'page') || 1);
    const state = text(input, 'state') || 'open';
    const criteria: Record<string, string> = {
      'searchCriteria.status': state === 'merged' ? 'completed' : state === 'closed' ? 'abandoned' : state === 'open' ? 'active' : 'all',
    };
    const people = text(input, 'people') || 'any';
    if (people === 'created' || people === 'reviewRequested' || people === 'assigned') {
      const me = await ado.currentUser(call, coords);
      if (people === 'created') criteria['searchCriteria.creatorId'] = me.id;
      else criteria['searchCriteria.reviewerId'] = me.id;
    }
    const query = text(input, 'query').trim();
    if (query) {
      const needle = query.replace(/^#/, '').toLowerCase();
      const matches: AdoPull[] = [];
      for (let scan = 0, skip = 0; scan < QUERY_SCAN_PAGES; scan += 1, skip += QUERY_SCAN_SIZE) {
        const batch = await ado.listPulls(call, coords, criteria, QUERY_SCAN_SIZE, skip);
        matches.push(...batch.filter((pull) => String(pull.pullRequestId) === needle || (pull.title ?? '').toLowerCase().includes(needle)));
        if (batch.length < QUERY_SCAN_SIZE) break;
      }
      const start = (page - 1) * PAGE_SIZE;
      return {
        items: await mapListedPulls(call, coords, project, matches.slice(start, start + PAGE_SIZE)),
        page,
        hasMore: start + PAGE_SIZE < matches.length,
      };
    }
    const batch = await ado.listPulls(call, coords, criteria, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    const items = await mapListedPulls(call, coords, project, batch);
    return { items, page, hasMore: items.length === PAGE_SIZE };
  },

  changeRequestContext: async (call, input) => {
    const { coords, repo, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'), selectorOf(input, 'project'));
    const number = integer(input, 'number');
    const raw = await ado.readPull(call, coords, number);
    const includeDiff = input.includeDiff === true;
    const includeTimeline = input.includeTimeline === true;
    const includeCIDetails = input.includeCIDetails === true;
    const open = pullState(raw) === 'open';
    const policyProjectId = repo.project?.id;
    const codeReviewId = Number(raw.codeReviewId) || number;
    const ciPromise = open
      ? Promise.all([
        ado.readPrBuilds(call, coords, number),
        ado.readPrStatuses(call, coords, number),
        policyProjectId ? ado.readPolicyEvaluations(call, coords, policyProjectId, codeReviewId) : Promise.resolve([]),
      ])
        .then(([builds, statuses, policies]) => buildCi(call, builds, statuses, includeCIDetails, policies))
      : Promise.resolve(null);
    const labelsPromise = ado.readPrLabels(call, coords, number);
    const [threads, diffPart, commits, labels, ci] = await Promise.all([
      ado.readThreads(call, coords, number),
      includeDiff ? readPrDiff(call, ado, coords, raw, CONTEXT_DIFF_LIMIT) : Promise.resolve(null),
      includeTimeline ? readCommits(call, coords, number) : Promise.resolve(null),
      labelsPromise,
      ciPromise,
    ]);
    const pull = mapPull(call, raw, project);
    if (labels) pull.labels = activeLabelNames(labels).map((name) => ({ name }));
    const { issueComments, reviewComments } = mapThreads(call, threads, pull, open);
    const context: Record<string, unknown> = {
      identity: call.identity,
      project,
      changeRequest: pull,
      issueComments,
      reviewComments,
      files: diffPart ? diffPart.files : [],
      diff: diffPart ? diffPart.patch : '',
      ci: ci ?? null,
    };
    if (includeTimeline) {
      const reviewInfo = mapReviewers(call, raw, pull.url);
      context.reviewers = reviewInfo.reviewers;
      context.reviews = reviewInfo.reviews;
      if (reviewInfo.reviewerStates.length) context.reviewerStates = reviewInfo.reviewerStates;
      if (reviewInfo.verdicts.length) context.verdicts = reviewInfo.verdicts;
      if (commits) {
        context.commits = commits.timeline;
        context.commitsComplete = commits.complete;
      }
    }
    return context as SourceControlJson;
  },

  listIssues: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    const page = Math.max(1, integer(input, 'page') || 1);
    const state = text(input, 'state') || 'open';
    const people = text(input, 'people') || 'any';
    const queryText = text(input, 'query').trim().toLowerCase();
    const viewerId = call.session.user !== null ? String(call.session.user.id) : null;
    // shortcut: GET-only proxy rules out WIQL, so the whole project feed is read (capped in ado.ts) and filtered in memory.
    const revisions = await ado.readLatestWorkItemRevisions(call, coords, WORK_ITEM_LIST_FIELDS);
    const issues = revisions
      .map((entry) => mapWorkItem(call, { id: entry.id, rev: entry.rev, fields: entry.fields }, project, coords))
      .filter((issue): issue is Issue => issue !== null);
    let filtered = issues;
    if (state === 'open') filtered = filtered.filter((issue) => issue.state === 'open');
    else if (state === 'closed') filtered = filtered.filter((issue) => issue.state === 'closed');
    if (people === 'assigned') filtered = filtered.filter((issue) => viewerId !== null && issue.assignees?.some((user) => user.id === viewerId));
    else if (people === 'created') filtered = filtered.filter((issue) => viewerId !== null && issue.author?.id === viewerId);
    if (queryText) {
      const numeric = /^#?(\d+)$/.exec(queryText);
      filtered = numeric
        ? filtered.filter((issue) => issue.number === Number(numeric[1]))
        : filtered.filter((issue) => issue.title.toLowerCase().includes(queryText));
    }
    const timeOf = (issue: Issue) => Date.parse(issue.updatedAt ?? issue.createdAt ?? '') || 0;
    filtered.sort((left, right) => timeOf(right) - timeOf(left) || right.number - left.number);
    const start = (page - 1) * PAGE_SIZE;
    const items = filtered.slice(start, start + PAGE_SIZE);
    // The list feed drops descriptions; the preview reads the list body, so fetch
    // the descriptions of this page only.
    const descriptions = await ado.readWorkItemDescriptions(call, coords, items.map((issue) => issue.number));
    for (const issue of items) {
      const description = descriptions.get(issue.number);
      if (typeof description === 'string') issue.body = descriptionText(description);
    }
    return { items, page, hasMore: start + PAGE_SIZE < filtered.length };
  },

  getIssue: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'), selectorOf(input, 'project'));
    const raw = await ado.readWorkItem(call, coords, integer(input, 'number'));
    const issue = mapWorkItem(call, raw, project, coords);
    if (!issue) throw new CallError('Azure DevOps returned an invalid work item', 502, 'MALFORMED_RESPONSE');
    return issue as unknown as SourceControlJson;
  },

  issueComments: async (call, input) => {
    const { coords } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'), selectorOf(input, 'project'));
    const number = integer(input, 'number');
    const raw = await ado.readWorkItem(call, coords, number);
    const issueUrl = workItemWebUrl(call.session.instance, coords, raw);
    const viewerId = call.session.user !== null ? String(call.session.user.id) : null;
    const comments = (await ado.readWorkItemComments(call, coords, number))
      .filter((comment) => comment && comment.isDeleted !== true)
      .map((comment) => mapWorkItemComment(call, comment, issueUrl, viewerId))
      .filter((comment) => comment !== null);
    comments.sort((left, right) => String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? '')) || Number(left.id) - Number(right.id));
    return comments as unknown as SourceControlJson;
  },

  projectUpstream: async (call, input) => {
    await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    return { identity: call.identity, isFork: false, upstream: null };
  },

  projectBranches: async (call, input) => {
    const selector = selectorOf(input, 'project');
    if (!selector) throw new CallError('project is required', 400);
    const coords = coordsFromBinding(selector.owner, selector.name);
    if (!coords) throw new CallError('The project address is not an Azure DevOps repository', 400);
    return ado.readBranchNames(call, coords);
  },

  listLabels: async (call, input) => {
    const { coords } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'), selectorOf(input, 'project'));
    // Azure DevOps Repos has no repository label catalog: labels are free-form tags on each pull request.
    // Offer the ones already in use on recent pull requests so the picker has choices.
    const pulls = await ado.listPulls(call, coords, { 'searchCriteria.status': 'all' }, 100, 0);
    const names = new Set<string>();
    for (const pull of pulls) {
      for (const label of activeLabelNames(Array.isArray(pull.labels) ? pull.labels : [])) names.add(label);
    }
    return [...names].sort((left, right) => left.localeCompare(right)).map((name) => ({ name }));
  },

  listReviewerCandidates: async (call, input) => {
    const selector = selectorOf(input, 'project');
    const { repo } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'), selector);
    const projectId = repo.project?.id;
    if (!projectId) return [];
    return readProjectPeople(call, projectId);
  },

  readChangeRequestPatch: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    ensureSourceRepo(input, project);
    const number = integer(input, 'number');
    const raw = await ado.readPull(call, coords, number);
    const { patch } = await readPrDiff(call, ado, coords, raw, PATCH_LIMIT);
    return { patch, meta: { owner: project.owner, repo: project.name, number } };
  },

  readChangeRequestFile: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    ensureSourceRepo(input, project);
    const number = integer(input, 'number');
    const raw = await ado.readPull(call, coords, number);
    const { baseSha, headSha } = await readPullBaseHead(call, ado, coords, raw);
    const filePath = text(input, 'path');
    if (!filePath) throw new CallError('A file path is required', 400);
    const previousPath = text(input, 'previousPath') || filePath;
    const status = text(input, 'status').toUpperCase();
    const [original, modified] = await Promise.all([
      status === 'A' || !baseSha ? Promise.resolve('') : ado.readItemText(call, coords, `/${relPath(previousPath)}`, baseSha),
      status === 'D' || !headSha ? Promise.resolve('') : ado.readItemText(call, coords, `/${relPath(filePath)}`, headSha),
    ]);
    return { original: original ?? '', modified: modified ?? '' };
  },

  liveSummaries: async (call, input) => {
    const refsOf = (key: string) => {
      const value = input[key];
      return (Array.isArray(value) ? value : []).flatMap((ref) => {
        if (Object(ref) !== ref || Array.isArray(ref) || ref === null) return [];
        const object: Input = Object(ref);
        const owner = text(object, 'owner');
        const repo = text(object, 'repo');
        const number = integer(object, 'number');
        return owner && repo && number ? [{ owner, repo, number }] : [];
      });
    };
    const summaries = await Promise.all(refsOf('refs').map(async (ref) => {
      try {
        const coords = coordsFromBinding(ref.owner, ref.repo);
        if (!coords) return null;
        const raw = await ado.readPull(call, coords, ref.number);
        const state = pullState(raw);
        const mergeStatus = (raw.mergeStatus ?? '').toLowerCase();
        return {
          owner: ref.owner,
          repo: ref.repo,
          number: Number(raw.pullRequestId) || ref.number,
          state,
          draft: raw.isDraft === true,
          title: raw.title ?? '',
          mergeable: state === 'open' ? (mergeStatus === 'succeeded' ? true : mergeStatus === 'conflicts' ? false : null) : null,
          mergeableState: state === 'open' ? (mergeStatus === 'succeeded' ? 'clean' : mergeStatus === 'conflicts' ? 'dirty' : 'unknown') : null,
          checks: null,
          headSha: raw.lastMergeSourceCommit?.commitId?.toLowerCase() ?? '',
          base: stripRef(raw.targetRefName),
        };
      } catch (error) {
        if (error instanceof CallError && (error.status === 401 || error.code === 'AUTH_REDIRECT')) throw error;
        return null;
      }
    }));
    return { summaries: summaries.filter((item) => item !== null), issueSummaries: [] };
  },

  readChangeRequestHead: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, 'directory'), text(input, 'remote'));
    const raw = await ado.readPull(call, coords, integer(input, 'number'));
    const headSha = (raw.lastMergeSourceCommit?.commitId ?? '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(headSha)) throw new CallError('The pull request has no source commit', 502, 'MALFORMED_RESPONSE');
    return {
      project: compactProject(project),
      headSha,
      headBranch: stripRef(raw.sourceRefName),
      headOwner: project.owner,
    };
  },

  resolveChangeRequestSource: async (call, input) => {
    const target = selectorOf(input, 'project');
    if (!target) throw new CallError('project is required', 400);
    const coords = coordsFromBinding(target.owner, target.name);
    if (!coords) throw new CallError('The project address is not an Azure DevOps repository', 400);
    const { repo, project } = await repoAtCoords(call, ado, coords);
    const number = integer(input, 'number');
    const raw = await ado.readPull(call, coords, number);
    const expected = text(input, 'expectedHeadSha').toLowerCase();
    const headSha = (raw.lastMergeSourceCommit?.commitId ?? '').toLowerCase();
    if (headSha !== expected) throw new CallError('The pull request head changed', 409, 'SOURCE_CONTROL_CHANGE_REQUEST_STALE');
    const forkId = raw.forkSource?.repository?.id;
    if (forkId && repo.id && forkId !== repo.id) {
      throw new CallError('Pull request sources from forks are not supported yet', 501, 'UNSUPPORTED');
    }
    return {
      sourceProject: compactProject(project),
      targetProject: compactProject(project),
      classification: 'same-repository',
      headSha: expected,
      headRef: headRef(stripRef(raw.sourceRefName)),
      endpoint: project.cloneUrl ?? project.url,
    };
  },

  reviewState: unsupported,

  'mutation.resolveTarget': async (call, input) => resolveTarget(call, input),
  'mutation.perform': async (call, input) => perform(call, input),
  'mutation.reconcile': async (call, input) => reconcile(call, input),
} satisfies Record<SourceControlProviderMethod, Handler>;

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

type ProviderTarget = { repoId: string; number?: number };

const asJson = (resolution: SourceControlMutationResolution): SourceControlJsonObject => ({
  providerTarget: resolution.providerTarget,
  target: { ...resolution.target, project: { ...resolution.target.project } },
});

const targetOf = (target: Input): Coords => {
  const project = objectOf(target, 'project');
  const coords = coordsFromBinding(text(project, 'owner'), text(project, 'name'));
  if (!coords) throw new CallError('The target repository address is invalid', 400, 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT');
  return coords;
};

const targetFields = (context: Input, project: Project, fields: Partial<Pick<SourceControlMutationTarget, 'number' | 'head' | 'base' | 'headSha'>>): SourceControlMutationTarget => {
  const target: SourceControlMutationTarget = {
    repositoryId: text(context, 'repositoryId'),
    bindingRevision: integer(context, 'bindingRevision'),
    primaryRemote: text(context, 'primaryRemote'),
    project: compactProject(project),
  };
  if (fields.number !== undefined) target.number = fields.number;
  if (fields.head !== undefined) target.head = fields.head;
  if (fields.base !== undefined) target.base = fields.base;
  if (fields.headSha !== undefined) target.headSha = fields.headSha;
  return target;
};

const resolveTarget = async (call: Call, input: Input): Promise<SourceControlJson> => {
  const context = objectOf(input, 'context');
  const expected = objectOf(context, 'target');
  const kind = text(input, 'kind');
  const replayOf = objectOf(input, 'replayOf');
  const primaryRemote = text(context, 'primaryRemote');
  const { coords, repo, project } = await resolveRepo(call, ado, text(context, 'directory'), primaryRemote);
  const repoId = String(repo.id ?? project.id);
  if (kind === 'change-request-create') {
    const normalized = objectOf(input, 'input');
    const remote = text(normalized, 'remote');
    if (remote && remote !== primaryRemote) {
      throw new CallError(`Pull requests open on the bound remote "${primaryRemote}", not "${remote}"`, 409, 'SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH');
    }
    const headRemote = text(normalized, 'headRemote');
    if (headRemote && headRemote !== primaryRemote) {
      const head = await resolveRepo(call, ado, text(context, 'directory'), headRemote);
      if (String(head.repo.id ?? head.project.id) !== repoId) {
        throw new CallError('Pull request sources from forks are not supported yet', 409, 'SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH');
      }
    }
    return asJson({
      providerTarget: { repoId },
      target: targetFields(context, project, { head: text(expected, 'head'), base: text(expected, 'base') }),
    });
  }
  const replayTarget = objectOf(replayOf, 'target');
  const number = integer(replayTarget, 'number') || integer(expected, 'number');
  if (!number) throw new CallError('target number is required', 400, 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT');
  if (Object.keys(replayTarget).length > 0) {
    return { providerTarget: { repoId, number }, target: replayTarget };
  }
  if (kind.startsWith('issue-')) {
    await ado.readWorkItem(call, coords, number);
    return asJson({
      providerTarget: { repoId, number },
      target: targetFields(context, project, { number }),
    });
  }
  const raw = await ado.readPull(call, coords, number);
  const actual = {
    head: stripRef(raw.sourceRefName),
    base: stripRef(raw.targetRefName),
    headSha: (raw.lastMergeSourceCommit?.commitId ?? '').toLowerCase(),
  };
  for (const [key, value] of Object.entries(actual)) {
    const wanted = text(expected, key);
    if (wanted && wanted !== value) {
      throw new CallError(`The pull request ${key} changed`, 409, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH');
    }
  }
  if (kind === 'change-request-review' && raw.isDraft === true) {
    throw new CallError('This pull request is a draft. Publish it before approving or requesting changes.', 409, 'DRAFT_PULL_REQUEST');
  }
  return asJson({
    providerTarget: { repoId, number },
    target: targetFields(context, project, { number, ...actual }),
  });
};

const readResolved = (input: Input): { providerTarget: ProviderTarget; target: Input } => {
  const resolved = objectOf(input, 'resolved');
  const providerTarget = objectOf(resolved, 'providerTarget');
  return {
    providerTarget: {
      repoId: text(providerTarget, 'repoId'),
      number: integer(providerTarget, 'number') || undefined,
    },
    target: objectOf(resolved, 'target'),
  };
};

const isMineComment = (comment: { author?: { id?: string }; content?: string }, userId: string, body: string): boolean => (
  comment.author?.id === userId && (comment.content ?? '') === body
);

const findThread = (threads: AdoThread[], threadId: string): AdoThread | undefined => (
  threads.find((thread) => String(thread.id) === threadId)
);

const hasGeneralComment = (threads: AdoThread[], userId: string, body: string): boolean => threads.some((thread) => {
  if (thread.threadContext && (thread.threadContext.filePath || thread.threadContext.rightFileStart || thread.threadContext.leftFileStart)) return false;
  const comments = (thread.comments ?? []).filter((comment) => comment.isDeleted !== true && !isSystemCommentType(comment.commentType));
  return comments.length > 0 && isMineComment(comments[0], userId, body);
});

const pickWorkItemState = async (call: Call, coords: Coords, fields: Record<string, unknown>, desired: 'open' | 'closed'): Promise<string> => {
  const type = typeof fields['System.WorkItemType'] === 'string' ? fields['System.WorkItemType'] : '';
  if (!type) throw new CallError('The work item has no type', 502, 'MALFORMED_RESPONSE');
  const states = (await ado.readWorkItemTypeStates(call, coords, type))
    .filter((state) => typeof state?.name === 'string' && state.name && (state.category ?? '').toLowerCase() !== 'removed');
  const byCategory = (category: string) => states.find((state) => (state.category ?? '').toLowerCase() === category)?.name;
  if (desired === 'closed') {
    const target = byCategory('completed') ?? states.find((state) => isClosedWorkItemState(state.name))?.name;
    if (!target) throw new CallError(`No closed state is defined for work item type "${type}"`, 409, 'UNSUPPORTED');
    return target;
  }
  const target = byCategory('proposed') ?? byCategory('inprogress') ?? states.find((state) => !isClosedWorkItemState(state.name))?.name;
  if (!target) throw new CallError(`No open state is defined for work item type "${type}"`, 409, 'UNSUPPORTED');
  return target;
};

const perform = async (call: Call, input: Input): Promise<SourceControlMutationResult> => {
  const kind = text(input, 'kind');
  const normalized = objectOf(input, 'input');
  const { providerTarget, target } = readResolved(input);
  const coords = targetOf(target);
  const number = integer(target, 'number') || integer(providerTarget, 'number');
  const repo = repoApiPath(coords);
  const api = ado.api;
  const v = ado.apiVersion;
  switch (kind) {
    case 'change-request-create': {
      const body: SourceControlJsonObject = {
        sourceRefName: headRef(text(target, 'head')),
        targetRefName: headRef(text(target, 'base')),
        title: text(normalized, 'title'),
        isDraft: normalized.draft === true,
      };
      if (Object.hasOwn(normalized, 'body')) body.description = text(normalized, 'body');
      const data = await api<AdoPull>(call, 'POST', `${repo}/pullrequests`, { query: { ...v }, body });
      const created = Number(data?.pullRequestId);
      if (!Number.isSafeInteger(created) || created < 1) throw new CallError('Azure DevOps did not return the new pull request', 502, 'MALFORMED_RESPONSE');
      return { number: created };
    }
    case 'change-request-update': {
      const body: SourceControlJsonObject = { title: text(normalized, 'title') };
      if (Object.hasOwn(normalized, 'body')) body.description = text(normalized, 'body');
      await api(call, 'PATCH', `${repo}/pullrequests/${number}`, { query: { ...v }, body });
      return {};
    }
    case 'change-request-base': {
      const wanted = headRef(text(normalized, 'base'));
      const data = await api<AdoPull>(call, 'PATCH', `${repo}/pullrequests/${number}`, { query: { ...v }, body: { targetRefName: wanted } });
      if (data?.targetRefName && data.targetRefName !== wanted) throw new CallError('Azure DevOps did not move the pull request onto that base', 502, 'MALFORMED_RESPONSE');
      return {};
    }
    case 'change-request-merge': {
      const method = text(normalized, 'method');
      const strategy = method === 'squash' ? 'squash' : method === 'rebase' ? 'rebase' : 'noFastForward';
      const headSha = text(target, 'headSha');
      if (!/^[0-9a-f]{40}$/.test(headSha)) throw new CallError('The pull request head commit is required to merge', 409, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH');
      const data = await api<AdoPull | null>(call, 'PATCH', `${repo}/pullrequests/${number}`, {
        query: { ...v },
        body: {
          status: 'completed',
          lastMergeSourceCommit: { commitId: headSha },
          completionOptions: { mergeStrategy: strategy, deleteSourceBranch: false },
        },
      });
      const done = (raw: AdoPull) => raw.status === 'completed' || raw.status === 'abandoned';
      const current = data?.status && done(data)
        ? data
        : await pollPullUntil(call, coords, number, done, 18_000);
      if (current.status === 'completed') return { merged: true };
      if (current.status === 'abandoned') {
        throw new CallError(current.mergeFailureMessage || 'Azure DevOps abandoned the pull request instead of completing it', 409, 'NOT_MERGED');
      }
      return { merged: false, outcome: 'queued' };
    }
    case 'change-request-ready': {
      const data = await api<AdoPull>(call, 'PATCH', `${repo}/pullrequests/${number}`, { query: { ...v }, body: { isDraft: false } });
      if (data?.isDraft !== undefined && data.isDraft !== false) throw new CallError('Azure DevOps did not publish the pull request', 502, 'MALFORMED_RESPONSE');
      return { ready: true };
    }
    case 'change-request-draft': {
      const data = await api<AdoPull>(call, 'PATCH', `${repo}/pullrequests/${number}`, { query: { ...v }, body: { isDraft: true } });
      if (data?.isDraft !== undefined && data.isDraft !== true) throw new CallError('Azure DevOps did not convert the pull request to a draft', 502, 'MALFORMED_RESPONSE');
      return { draft: true };
    }
    case 'change-request-state': {
      const state = text(normalized, 'state');
      if (state !== 'open' && state !== 'closed') throw new CallError('state is required', 400);
      const status = state === 'closed' ? 'abandoned' : 'active';
      const data = await api<AdoPull>(call, 'PATCH', `${repo}/pullrequests/${number}`, { query: { ...v }, body: { status } });
      if (data?.status && data.status !== status) throw new CallError('Azure DevOps did not change the pull request state', 502, 'MALFORMED_RESPONSE');
      return { state };
    }
    case 'change-request-comment': {
      await api(call, 'POST', `${repo}/pullrequests/${number}/threads`, {
        query: { ...v },
        body: { comments: [{ parentCommentId: 0, content: text(normalized, 'body'), commentType: 1 }], status: 'active' },
      });
      return {};
    }
    case 'change-request-review': {
      const verdict = text(normalized, 'verdict');
      const body = text(normalized, 'body');
      const me = await ado.currentUser(call, coords);
      const vote = voteOfVerdict(verdict);
      await api(call, 'PUT', `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(me.id)}`, {
        query: { ...v },
        body: { vote, id: me.id },
      });
      let commented = false;
      if (body.trim()) {
        await api(call, 'POST', `${repo}/pullrequests/${number}/threads`, {
          query: { ...v },
          body: { comments: [{ parentCommentId: 0, content: body, commentType: 1 }], status: 'active' },
        });
        commented = true;
      }
      return { commented };
    }
    case 'change-request-thread-reply': {
      const threadId = text(normalized, 'threadId');
      const thread = findThread(await ado.readThreads(call, coords, number), threadId);
      const rootId = Number(thread?.comments?.[0]?.id);
      if (!thread || !Number.isSafeInteger(rootId)) {
        throw new CallError('The thread is not on this pull request', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      }
      await api(call, 'POST', `${repo}/pullrequests/${number}/threads/${encodeURIComponent(threadId)}/comments`, {
        query: { ...v },
        body: { content: text(normalized, 'body'), parentCommentId: rootId, commentType: 1 },
      });
      return {};
    }
    case 'change-request-thread-resolve': {
      const threadId = text(normalized, 'threadId');
      const resolved = normalized.resolved === true;
      const thread = findThread(await ado.readThreads(call, coords, number), threadId);
      if (!thread) throw new CallError('The thread is not on this pull request', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      const wanted = resolved ? 'fixed' : 'active';
      const data = await api<AdoThread>(call, 'PATCH', `${repo}/pullrequests/${number}/threads/${encodeURIComponent(threadId)}`, {
        query: { ...v },
        body: { status: wanted },
      });
      if (data?.status !== undefined && threadStatusOf(data.status) !== wanted && isResolvedThread(threadStatusOf(data.status)) !== resolved) {
        throw new CallError('Azure DevOps did not change the thread status', 502, 'MALFORMED_RESPONSE');
      }
      return {};
    }
    case 'change-request-reviewers': {
      const wanted = readNames(normalized);
      const current = (await ado.readPull(call, coords, number)).reviewers ?? [];
      const existing = new Set(current
        .filter((reviewer) => reviewer && reviewer.isContainer !== true && typeof reviewer.id === 'string')
        .map((reviewer) => String(reviewer.id)));
      for (const id of existing) {
        if (wanted.includes(id)) continue;
        await api(call, 'DELETE', `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(id)}`, { query: { ...v } });
      }
      for (const id of wanted) {
        if (existing.has(id)) continue;
        await api(call, 'PUT', `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(id)}`, {
          query: { ...v }, body: { id, vote: 0 },
        });
      }
      return {};
    }
    case 'change-request-labels': {
      const wanted = readNames(normalized);
      const current = await ado.readPrLabels(call, coords, number);
      const currentNames = new Map(current
        .filter((label) => label && typeof label.name === 'string' && label.name.trim())
        .map((label) => [String(label.name).trim(), label]));
      for (const [name, label] of currentNames) {
        if (wanted.includes(name)) continue;
        await api(call, 'DELETE', `${repo}/pullrequests/${number}/labels/${encodeURIComponent(String(label.id || name))}`, { query: { ...ado.prLabelsApi } });
      }
      for (const name of wanted) {
        if (currentNames.has(name)) continue;
        await api(call, 'POST', `${repo}/pullrequests/${number}/labels`, { query: { ...ado.prLabelsApi }, body: { name } });
      }
      return {};
    }
    case 'change-request-comment-update': {
      const commentId = text(normalized, 'commentId');
      const body = text(normalized, 'body');
      const found = findCommentThread(await ado.readThreads(call, coords, number), commentId);
      if (!found || found.comment.isDeleted === true) {
        throw new CallError('The comment is not on this pull request', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      }
      await api(call, 'PATCH', `${repo}/pullrequests/${number}/threads/${encodeURIComponent(String(found.thread.id))}/comments/${encodeURIComponent(String(found.comment.id))}`, {
        query: { ...v }, body: { content: body },
      });
      return {};
    }
    case 'change-request-comment-delete': {
      const commentId = text(normalized, 'commentId');
      const found = findCommentThread(await ado.readThreads(call, coords, number), commentId);
      if (!found) throw new CallError('The comment is not on this pull request', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      await api(call, 'DELETE', `${repo}/pullrequests/${number}/threads/${encodeURIComponent(String(found.thread.id))}/comments/${encodeURIComponent(String(found.comment.id))}`, { query: { ...v } });
      return {};
    }
    case 'issue-comment': {
      await api(call, 'POST', `${projectApiPath(coords)}/wit/workItems/${number}/comments`, {
        query: { ...ado.witCommentsApi }, body: { text: text(normalized, 'body') },
      });
      return {};
    }
    case 'issue-comment-update':
    case 'issue-comment-delete': {
      const commentId = text(normalized, 'commentId');
      if (!/^\d{1,20}$/.test(commentId)) throw new CallError('The comment id is invalid', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      const found = (await ado.readWorkItemComments(call, coords, number)).find((comment) => String(comment.id) === commentId);
      if (!found) throw new CallError('The comment is not on this work item', 409, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
      if (kind === 'issue-comment-update') {
        await api(call, 'PATCH', `${projectApiPath(coords)}/wit/workItems/${number}/comments/${commentId}`, {
          query: { ...ado.witCommentsApi }, body: { text: text(normalized, 'body') },
        });
      } else {
        await api(call, 'DELETE', `${projectApiPath(coords)}/wit/workItems/${number}/comments/${commentId}`, { query: { ...ado.witCommentsApi } });
      }
      return {};
    }
    case 'issue-update': {
      const operations: SourceControlJson[] = [{ op: 'add', path: '/fields/System.Title', value: text(normalized, 'title') }];
      if (Object.hasOwn(normalized, 'body')) {
        operations.push({ op: 'add', path: '/fields/System.Description', value: text(normalized, 'body') });
      }
      const updated = await ado.patchWorkItem(call, coords, number, operations);
      const title = updated?.fields?.['System.Title'];
      if (typeof title === 'string' && title !== text(normalized, 'title')) {
        throw new CallError('Azure DevOps did not update the work item title', 502, 'MALFORMED_RESPONSE');
      }
      return {};
    }
    case 'issue-labels': {
      const wanted = readNames(normalized);
      const raw = await ado.readWorkItem(call, coords, number);
      const current = workItemTags(raw.fields ?? {});
      if (sameStringSet(current, wanted)) return {};
      // An empty System.Tags value leaves the existing tags in place; remove the field instead.
      const change: SourceControlJson = wanted.length > 0
        ? { op: 'add', path: '/fields/System.Tags', value: wanted.join('; ') }
        : { op: 'remove', path: '/fields/System.Tags' };
      await ado.patchWorkItem(call, coords, number, [change]);
      return {};
    }
    case 'issue-assignees': {
      const wanted = readNames(normalized);
      if (wanted.length > 1) throw new CallError('Azure DevOps work items take a single assignee', 409, 'UNSUPPORTED');
      const raw = await ado.readWorkItem(call, coords, number);
      const current = assignedOf(raw.fields ?? {});
      if (wanted.length === 0) {
        if (!current.id) return {};
        await ado.patchWorkItem(call, coords, number, [{ op: 'remove', path: '/fields/System.AssignedTo' }]);
        return {};
      }
      const name = wanted[0];
      if (current.id === name || (current.uniqueName !== '' && current.uniqueName.toLowerCase() === name.toLowerCase())) return {};
      const { repo: targetRepo } = await repoAtCoords(call, ado, coords);
      const projectId = targetRepo.project?.id;
      const people = projectId ? await readProjectPeople(call, projectId) : [];
      const person = people.find((entry) => entry.id === name || entry.login.toLowerCase() === name.toLowerCase());
      const value = person?.login ?? name;
      const updated = await ado.patchWorkItem(call, coords, number, [{ op: 'add', path: '/fields/System.AssignedTo', value }]);
      const assigned = updated?.fields?.['System.AssignedTo'];
      const assignedId = assigned && typeof assigned === 'object' && !Array.isArray(assigned) ? String((assigned as Record<string, unknown>).id ?? '') : '';
      if (!assignedId || (person && assignedId !== person.id)) {
        throw new CallError('Azure DevOps did not assign the work item', 502, 'MALFORMED_RESPONSE');
      }
      return {};
    }
    case 'issue-state': {
      const desired = text(normalized, 'state');
      if (desired !== 'open' && desired !== 'closed') throw new CallError('state is required', 400);
      const raw = await ado.readWorkItem(call, coords, number);
      const fields = raw.fields ?? {};
      if (workItemState(fields) === desired) return { state: desired };
      const targetState = await pickWorkItemState(call, coords, fields, desired);
      const updated = await ado.patchWorkItem(call, coords, number, [{ op: 'add', path: '/fields/System.State', value: targetState }]);
      let nextState = updated?.fields?.['System.State'];
      if (typeof nextState !== 'string') nextState = (await ado.readWorkItem(call, coords, number)).fields?.['System.State'];
      if (isClosedWorkItemState(nextState) !== (desired === 'closed')) {
        throw new CallError('Azure DevOps did not change the work item state', 502, 'MALFORMED_RESPONSE');
      }
      return { state: desired };
    }
    default:
      throw new CallError(`${kind} is not something this Git host offers`, 501, 'UNSUPPORTED');
  }
};

const NOT_APPLIED: SourceControlReconcileData = {
  state: 'failed',
  result: { failureStatus: 409, failureCode: 'SOURCE_CONTROL_MUTATION_NOT_APPLIED' },
};

const reconcile = async (call: Call, input: Input): Promise<SourceControlReconcileData> => {
  const kind = text(input, 'kind');
  const normalized = objectOf(input, 'input');
  const { providerTarget, target } = readResolved(input);
  const coords = targetOf(target);
  const number = integer(target, 'number') || integer(providerTarget, 'number');
  switch (kind) {
    case 'change-request-create': {
      const source = headRef(text(target, 'head'));
      const base = headRef(text(target, 'base'));
      const pulls = await ado.listPulls(call, coords, {
        'searchCriteria.status': 'all', 'searchCriteria.sourceRefName': source,
      }, 50, 0);
      const matches = pulls.filter((pull) => (pull.sourceRefName ?? '') === source && (pull.targetRefName ?? '') === base);
      const active = matches.filter((pull) => pullState(pull) === 'open');
      const candidates = active.length ? active : matches;
      return candidates.length === 1 && Number.isSafeInteger(Number(candidates[0].pullRequestId))
        ? { state: 'succeeded', result: { number: Number(candidates[0].pullRequestId) } }
        : { state: 'outcome-unknown' };
    }
    case 'change-request-update': {
      const raw = await ado.readPull(call, coords, number);
      const landed = (raw.title ?? '') === text(normalized, 'title')
        && (!Object.hasOwn(normalized, 'body') || (raw.description ?? '') === text(normalized, 'body'));
      return landed ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-base': {
      const raw = await ado.readPull(call, coords, number);
      return (raw.targetRefName ?? '') === headRef(text(normalized, 'base'))
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-merge': {
      const raw = await ado.readPull(call, coords, number);
      if (pullState(raw) === 'merged') return { state: 'succeeded', result: { merged: true } };
      if (pullState(raw) === 'open' && raw.completionQueueTime) return { state: 'outcome-unknown' };
      return NOT_APPLIED;
    }
    case 'change-request-ready': {
      const raw = await ado.readPull(call, coords, number);
      return raw.isDraft === false ? { state: 'succeeded', result: { ready: true } } : NOT_APPLIED;
    }
    case 'change-request-draft': {
      const raw = await ado.readPull(call, coords, number);
      return raw.isDraft === true ? { state: 'succeeded', result: { draft: true } } : NOT_APPLIED;
    }
    case 'change-request-state': {
      const desired = text(normalized, 'state');
      const raw = await ado.readPull(call, coords, number);
      const current = pullState(raw) === 'closed' ? 'closed' : pullState(raw) === 'open' ? 'open' : 'merged';
      return current === desired ? { state: 'succeeded', result: { state: desired } } : NOT_APPLIED;
    }
    case 'change-request-comment': {
      const me = await ado.currentUser(call, coords);
      const threads = await ado.readThreads(call, coords, number);
      return hasGeneralComment(threads, me.id, text(normalized, 'body'))
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-review': {
      const body = text(normalized, 'body');
      const vote = voteOfVerdict(text(normalized, 'verdict'));
      const me = await ado.currentUser(call, coords);
      const raw = await ado.readPull(call, coords, number);
      const mine = (raw.reviewers ?? []).find((reviewer) => reviewer.id === me.id);
      if ((Number(mine?.vote) || 0) !== vote) return NOT_APPLIED;
      if (!body.trim()) return { state: 'succeeded', result: { commented: false } };
      const threads = await ado.readThreads(call, coords, number);
      return hasGeneralComment(threads, me.id, body)
        ? { state: 'succeeded', result: { commented: true } } : { state: 'outcome-unknown' };
    }
    case 'change-request-thread-reply': {
      const body = text(normalized, 'body');
      const me = await ado.currentUser(call, coords);
      const thread = findThread(await ado.readThreads(call, coords, number), text(normalized, 'threadId'));
      if (!thread) return { state: 'outcome-unknown' };
      const comments = (thread.comments ?? []).filter((comment) => comment.isDeleted !== true && !isSystemCommentType(comment.commentType));
      const found = comments.slice(1).some((comment) => isMineComment(comment, me.id, body));
      return found ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-thread-resolve': {
      const resolved = normalized.resolved === true;
      const thread = findThread(await ado.readThreads(call, coords, number), text(normalized, 'threadId'));
      if (!thread) return { state: 'outcome-unknown' };
      return isResolvedThread(threadStatusOf(thread.status)) === resolved
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-reviewers': {
      const wanted = readNames(normalized);
      const raw = await ado.readPull(call, coords, number);
      const current = (raw.reviewers ?? [])
        .filter((reviewer) => reviewer && reviewer.isContainer !== true && typeof reviewer.id === 'string')
        .map((reviewer) => String(reviewer.id));
      return sameStringSet(current, wanted) ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-labels': {
      const current = activeLabelNames(await ado.readPrLabels(call, coords, number));
      return sameStringSet(current, readNames(normalized)) ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-comment-update': {
      const found = findCommentThread(await ado.readThreads(call, coords, number), text(normalized, 'commentId'));
      if (!found || found.comment.isDeleted === true) return { state: 'outcome-unknown' };
      return (found.comment.content ?? '') === text(normalized, 'body')
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'change-request-comment-delete': {
      const found = findCommentThread(await ado.readThreads(call, coords, number), text(normalized, 'commentId'));
      if (!found) return { state: 'succeeded', result: {} };
      return found.comment.isDeleted === true ? { state: 'succeeded', result: {} } : NOT_APPLIED;
    }
    case 'issue-comment': {
      const me = await ado.currentUser(call, coords);
      const body = text(normalized, 'body');
      const comments = await ado.readWorkItemComments(call, coords, number);
      return comments.some((comment) => comment.createdBy?.id === me.id && (comment.text ?? '') === body)
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'issue-comment-update': {
      const comments = await ado.readWorkItemComments(call, coords, number);
      const found = comments.find((comment) => String(comment.id) === text(normalized, 'commentId'));
      if (!found) return { state: 'outcome-unknown' };
      return (found.text ?? '') === text(normalized, 'body') ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'issue-comment-delete': {
      const comments = await ado.readWorkItemComments(call, coords, number);
      const found = comments.find((comment) => String(comment.id) === text(normalized, 'commentId'));
      return !found || found.isDeleted === true ? { state: 'succeeded', result: {} } : NOT_APPLIED;
    }
    case 'issue-update': {
      const raw = await ado.readWorkItem(call, coords, number);
      const fields = raw.fields ?? {};
      const landed = (fields['System.Title'] ?? '') === text(normalized, 'title')
        && (!Object.hasOwn(normalized, 'body') || descriptionText(storedDescription(fields)) === text(normalized, 'body'));
      return landed ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'issue-labels': {
      const raw = await ado.readWorkItem(call, coords, number);
      return sameStringSet(workItemTags(raw.fields ?? {}), readNames(normalized))
        ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'issue-assignees': {
      const wanted = readNames(normalized);
      if (wanted.length > 1) return NOT_APPLIED;
      const raw = await ado.readWorkItem(call, coords, number);
      const current = assignedOf(raw.fields ?? {});
      if (wanted.length === 0) return current.id ? { state: 'outcome-unknown' } : { state: 'succeeded', result: {} };
      const match = current.id === wanted[0] || (current.uniqueName !== '' && current.uniqueName.toLowerCase() === wanted[0].toLowerCase());
      return match ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
    }
    case 'issue-state': {
      const desired = text(normalized, 'state');
      const raw = await ado.readWorkItem(call, coords, number);
      return workItemState(raw.fields ?? {}) === desired
        ? { state: 'succeeded', result: { state: desired } } : NOT_APPLIED;
    }
    default:
      return { state: 'outcome-unknown' };
  }
};

// ---------------------------------------------------------------------------
// Service loop
// ---------------------------------------------------------------------------

const failureOf = (error: Error): SourceControlProviderError => {
  const message = error.message.slice(0, SOURCE_CONTROL_PROVIDER_ERROR_MESSAGE_MAX) || 'Unexpected failure';
  if (error instanceof SourceControlForgeError) return { message, status: 502, code: 'FORGE_UNREACHABLE' };
  if (!(error instanceof CallError)) return { message, status: 500 };
  const failure: SourceControlProviderError = { message, status: error.status };
  if (error.code) failure.code = error.code;
  return failure;
};

const answer = async (request: SourceControlProviderRequest): Promise<SourceControlProviderResult> => {
  if (!request.session) return { ok: false, error: { message: 'Every call to this Git host needs a session', status: 400 } };
  const call: Call = {
    session: request.session,
    identity: { provider: request.provider, instance: request.session.instance },
    memo: new Map(),
  };
  try {
    return { ok: true, data: await handlers[request.method](call, request.input, request) };
  } catch (error) {
    return { ok: false, error: failureOf(error instanceof Error ? error : new Error(String(error))) };
  }
};

const send = (response: http.ServerResponse, status: number, body: SourceControlProviderResult | { error: string } | { ok: true }) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

const server = http.createServer((request, response) => {
  if (request.headers.authorization !== `Bearer ${serviceToken}`) {
    send(response, 401, { error: 'unauthorized' });
    return;
  }
  const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
  if (request.method === 'GET' && path === '/health') {
    send(response, 200, { ok: true });
    return;
  }
  if (request.method !== 'POST' || path !== SOURCE_CONTROL_PROVIDER_PATH) {
    send(response, 404, { error: 'not found' });
    return;
  }
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const call = readSourceControlProviderRequest(Buffer.concat(chunks).toString('utf8'));
    if (!call) {
      send(response, 400, { error: 'not a source-control call' });
      return;
    }
    answer(call).then((result) => send(response, 200, result), () => send(response, 500, { error: 'unexpected failure' }));
  });
});

server.listen(port, '127.0.0.1');
