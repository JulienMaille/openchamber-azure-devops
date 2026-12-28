import { execFile } from 'node:child_process';
import { type SourceControlForge, type SourceControlJson,
  type SourceControlOutboundMethod,
  type SourceControlOutboundResponse,
} from '@openchamber/sdk';
import { CallError, forgeUserOf, type AdoConnectionData, type AdoIdentityRef, type Call, type ForgeUser, type Input } from './core.js';
import { collectionApiPath, projectApiPath, repoApiPath, type Coords } from './coords.js';

const PR_LABELS_API = { 'api-version': '7.1-preview.1' };
const WIT_COMMENTS_API = { 'api-version': '7.1-preview.3' };

export type AdoRepo = {
  id?: string;
  name?: string;
  defaultBranch?: string;
  webUrl?: string;
  remoteUrl?: string;
  sshUrl?: string;
  isFork?: boolean;
  project?: { id?: string; name?: string };
};

export type AdoReviewer = AdoIdentityRef & { vote?: number; isRequired?: boolean };

export type AdoLabel = { id?: string; name?: string; active?: boolean };

export type AdoPull = {
  pullRequestId?: number;
  codeReviewId?: number;
  title?: string;
  description?: string;
  status?: string;
  isDraft?: boolean;
  sourceRefName?: string;
  targetRefName?: string;
  mergeStatus?: string;
  mergeFailureMessage?: string;
  completionQueueTime?: string;
  createdBy?: AdoIdentityRef;
  creationDate?: string;
  closedDate?: string;
  lastMergeSourceCommit?: { commitId?: string };
  lastMergeTargetCommit?: { commitId?: string };
  reviewers?: AdoReviewer[];
  labels?: AdoLabel[];
  repository?: { id?: string; name?: string };
  forkSource?: { repository?: { id?: string; name?: string } };
  url?: string;
};

export type AdoCommentPosition = { line?: number; offset?: number };

export type AdoThreadContext = {
  filePath?: string;
  rightFileStart?: AdoCommentPosition;
  rightFileEnd?: AdoCommentPosition;
  leftFileStart?: AdoCommentPosition;
  leftFileEnd?: AdoCommentPosition;
};

export type AdoThreadComment = {
  id?: number;
  parentCommentId?: number;
  author?: AdoIdentityRef;
  content?: string;
  publishedDate?: string;
  lastUpdatedDate?: string;
  commentType?: string | number;
  isDeleted?: boolean;
};

export type AdoThread = {
  id?: number;
  status?: string | number;
  comments?: AdoThreadComment[];
  threadContext?: AdoThreadContext | null;
  isDeleted?: boolean;
  publishedDate?: string;
  lastUpdatedDate?: string;
};

export type AdoIteration = {
  id?: number;
  description?: string;
  createdDate?: string;
  sourceRefCommit?: { commitId?: string };
  targetRefCommit?: { commitId?: string };
  commonRefCommit?: { commitId?: string };
};

export type AdoChangeEntry = {
  changeTrackingId?: number;
  changeType?: string;
  sourceServerItem?: string;
  originalPath?: string;
  item?: { path?: string; objectId?: string; isFolder?: boolean; gitObjectType?: string };
};

export type AdoIterationChanges = {
  changeEntries?: AdoChangeEntry[];
  nextSkip?: number;
  nextTop?: number;
};

export type AdoCommitRef = {
  commitId?: string;
  comment?: string;
  author?: { name?: string; email?: string; date?: string };
  committer?: { name?: string; date?: string };
};

export type AdoList<T> = { value?: T[]; count?: number };

export type AdoPrStatus = {
  id?: number;
  state?: string;
  description?: string;
  context?: { name?: string; genre?: string };
  targetUrl?: string;
  creationDate?: string;
  updatedDate?: string;
};

export type AdoBuild = {
  id?: number;
  buildNumber?: string;
  status?: string;
  result?: string;
  definition?: { id?: number; name?: string };
  sourceBranch?: string;
  startTime?: string;
  finishTime?: string;
  queueTime?: string;
  _links?: { web?: { href?: string } };
};

export type AdoPolicyEvaluation = {
  evaluationId?: string;
  status?: string;
  startedDate?: string;
  completedDate?: string;
  configuration?: { id?: number; isBlocking?: boolean; isEnabled?: boolean; type?: { id?: string; displayName?: string } };
};

export type AdoTeam = { id?: string; name?: string; isDefaultTeam?: boolean };

export type AdoTeamMember = { identity?: AdoIdentityRef };

export type AdoWorkItem = {
  id?: number;
  rev?: number;
  fields?: Record<string, unknown>;
  _links?: { html?: { href?: string } };
};

export type AdoWorkItemComment = {
  id?: number;
  text?: string;
  createdBy?: AdoIdentityRef;
  createdDate?: string;
  modifiedDate?: string;
  isDeleted?: boolean;
};

export type AdoWorkItemTypeState = { name?: string; category?: string };

const API = { 'api-version': '7.1' };

const cleanMessage = (message: string): string => message.replace(/\s+/g, ' ').trim().slice(0, 1500);

// Without the X-TFS-FedAuthRedirect header (not relayed by OpenChamber's proxy)
// Azure DevOps answers a refused or expired token with a 302 sign-in redirect
// instead of a 401, so a redirect is reported as a refused credential.
const authRedirect = (): CallError => new CallError(
  'Azure DevOps answered a sign-in redirect instead of data: the personal access token was refused or expired',
  403,
  'AUTH_REDIRECT',
);

export const forgeFailure = (response: SourceControlOutboundResponse): CallError => {
  if (response.status >= 300 && response.status < 400) return authRedirect();
  let message = `Azure DevOps answered ${response.status}`;
  try {
    const parsed = JSON.parse(response.body) as { message?: unknown };
    if (typeof parsed?.message === 'string' && parsed.message.trim()) message = cleanMessage(parsed.message);
  } catch {
    // Not JSON: the status says enough.
  }
  return new CallError(message, response.status);
};

export const createAdo = (forge: SourceControlForge) => {
  const request = (call: Call, method: SourceControlOutboundMethod, path: string, options: {
    query?: Record<string, string>;
    body?: SourceControlJson;
    accept?: string;
    contentType?: string;
  } = {}) => forge.request(call.session.handle, {
    method,
    path,
    ...(options.query ? { query: options.query } : {}),
    headers: options.body !== undefined
      ? { accept: 'application/json', 'content-type': options.contentType ?? 'application/json' }
      : { accept: options.accept ?? 'application/json' },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const api = async <T,>(
    call: Call,
    method: SourceControlOutboundMethod,
    path: string,
    options: { query?: Record<string, string>; body?: SourceControlJson; contentType?: string } = {},
  ): Promise<T> => {
    const response = await request(call, method, path, options);
    if (response.status >= 300) throw forgeFailure(response);
    if (!response.body) return null as T;
    try {
      return JSON.parse(response.body) as T;
    } catch {
      throw new CallError('Azure DevOps answered a response that is not JSON', 502, 'MALFORMED_RESPONSE');
    }
  };

  const remoteUrl = (directory: string, remote: string): Promise<string> => new Promise((resolve, reject) => {
    if (!directory || !remote) {
      reject(new CallError('A directory and a remote are required', 400));
      return;
    }
    execFile('git', ['-C', directory, 'remote', 'get-url', '--', remote], { timeout: 5_000 }, (error, stdout) => {
      if (error) reject(new CallError(`The remote "${remote}" could not be read`, 404, 'REMOTE_NOT_FOUND'));
      else resolve(stdout.trim());
    });
  });

  const readConnectionUser = async (call: Call, basePath: string): Promise<ForgeUser> => {
    const key = `connection:${basePath}`;
    const cached = call.memo.get(key) as Promise<ForgeUser> | undefined;
    if (cached) return cached;
    const pending = (async () => {
      const data = await api<AdoConnectionData>(call, 'GET', `${basePath}/connectionData`);
      const user = forgeUserOf(data?.authenticatedUser);
      if (!user) throw new CallError('Azure DevOps did not say which account the token belongs to', 502, 'MALFORMED_RESPONSE');
      return user;
    })();
    call.memo.set(key, pending);
    return pending;
  };

  /** The account behind the call, read at collection level so it works on every instance shape. */
  const currentUser = (call: Call, coords: Coords): Promise<ForgeUser> => (
    readConnectionUser(call, collectionApiPath(coords))
  );

  const readRepo = (call: Call, coords: Coords): Promise<AdoRepo> => (
    api<AdoRepo>(call, 'GET', repoApiPath(coords), { query: { ...API } })
  );

  const readPull = (call: Call, coords: Coords, number: number): Promise<AdoPull> => {
    if (!Number.isSafeInteger(number) || number < 1) throw new CallError('A pull request number is required', 400);
    return api<AdoPull>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}`, { query: { ...API } });
  };

  const listPulls = async (
    call: Call,
    coords: Coords,
    criteria: Record<string, string>,
    top: number,
    skip: number,
  ): Promise<AdoPull[]> => {
    const data = await api<AdoList<AdoPull>>(call, 'GET', `${repoApiPath(coords)}/pullrequests`, {
      query: { ...API, ...criteria, $top: String(top), $skip: String(skip) },
    });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readThreads = async (call: Call, coords: Coords, number: number): Promise<AdoThread[]> => {
    const data = await api<AdoList<AdoThread>>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}/threads`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readIterations = async (call: Call, coords: Coords, number: number): Promise<AdoIteration[]> => {
    const data = await api<AdoList<AdoIteration>>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}/iterations`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const CHANGE_PAGE = 100;
  // shortcut: stops after CHANGE_PAGES_MAX pages (5000 changes); a PR with more changed entries shows only the first 5000.
  const CHANGE_PAGES_MAX = 50;

  const readIterationChanges = async (call: Call, coords: Coords, number: number, iterationId: number): Promise<AdoChangeEntry[]> => {
    const entries: AdoChangeEntry[] = [];
    let top = CHANGE_PAGE;
    let skip = 0;
    for (let page = 0; page < CHANGE_PAGES_MAX; page += 1) {
      const data = await api<AdoIterationChanges>(
        call,
        'GET',
        `${repoApiPath(coords)}/pullrequests/${number}/iterations/${iterationId}/changes`,
        { query: { ...API, $top: String(top), $skip: String(skip) } },
      );
      const batch = Array.isArray(data?.changeEntries) ? data.changeEntries : [];
      entries.push(...batch);
      const nextSkip = Number(data?.nextSkip);
      const nextTop = Number(data?.nextTop);
      if (!batch.length || !Number.isFinite(nextSkip) || !Number.isFinite(nextTop) || nextSkip <= 0 || nextTop <= 0) return entries;
      if (nextSkip <= skip) return entries;
      skip = nextSkip;
      top = Math.min(nextTop, CHANGE_PAGE);
    }
    return entries;
  };

  /** Raw file text at a commit, or null for binary/missing blobs. Other failures throw. */
  const readItemText = async (call: Call, coords: Coords, filePath: string, commitSha: string): Promise<string | null> => {
    if (!filePath || !commitSha) return null;
    const response = await request(call, 'GET', `${repoApiPath(coords)}/items`, {
      query: {
        path: filePath,
        includeContent: 'true',
        'versionDescriptor.version': commitSha,
        'versionDescriptor.versionType': 'commit',
        ...API,
      },
      accept: 'text/plain',
    });
    if (response.status === 404) return null;
    if (response.status >= 300) throw forgeFailure(response);
    const body = response.body ?? '';
    return body.includes('\u0000') ? null : body;
  };

  const COMMIT_PAGE = 100;
  // shortcut: stops after COMMIT_PAGES_MAX pages (1000 commits); complete stays false past the cap so no wrong total is shown.
  const COMMIT_PAGES_MAX = 10;

  const readCommits = async (call: Call, coords: Coords, number: number): Promise<{ commits: AdoCommitRef[]; complete: boolean }> => {
    const commits: AdoCommitRef[] = [];
    for (let page = 0; page < COMMIT_PAGES_MAX; page += 1) {
      const data = await api<AdoList<AdoCommitRef>>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}/commits`, {
        query: { ...API, $top: String(COMMIT_PAGE), $skip: String(page * COMMIT_PAGE) },
      });
      const batch = Array.isArray(data?.value) ? data.value : [];
      commits.push(...batch);
      if (batch.length < COMMIT_PAGE) return { commits, complete: true };
    }
    return { commits, complete: false };
  };

  const readBranchNames = async (call: Call, coords: Coords): Promise<string[]> => {
    // shortcut: one page of 1000 refs; the proxy does not relay x-ms-continuationtoken, so repositories with more branches list only the first 1000.
    const data = await api<AdoList<{ name?: string }>>(call, 'GET', `${repoApiPath(coords)}/refs`, {
      query: { ...API, filter: 'heads/', $top: '1000' },
    });
    return (Array.isArray(data?.value) ? data.value : []).flatMap((ref) => {
      const name = typeof ref?.name === 'string' ? ref.name.replace(/^refs\/heads\//, '') : '';
      return name ? [name] : [];
    });
  };

  const readPrLabels = async (call: Call, coords: Coords, number: number): Promise<AdoLabel[]> => {
    const data = await api<AdoList<AdoLabel>>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}/labels`, { query: { ...PR_LABELS_API } });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readPrStatuses = async (call: Call, coords: Coords, number: number): Promise<AdoPrStatus[]> => {
    const data = await api<AdoList<AdoPrStatus>>(call, 'GET', `${repoApiPath(coords)}/pullrequests/${number}/statuses`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readPrBuilds = async (call: Call, coords: Coords, number: number): Promise<AdoBuild[]> => {
    // shortcut: Azure DevOps returns only the newest build of each definition here; build continuation tokens are not relayed by the proxy, so definitions beyond 100 are omitted.
    const data = await api<AdoList<AdoBuild>>(call, 'GET', `${projectApiPath(coords)}/build/builds`, {
      query: { ...API, branchName: `refs/pull/${number}/merge`, $top: '100', maxBuildsPerDefinition: '1' },
    });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readPolicyEvaluations = async (call: Call, coords: Coords, projectId: string, codeReviewId: number): Promise<AdoPolicyEvaluation[]> => {
    const artifactId = `vstfs:///CodeReview/CodeReviewId/${projectId}/${codeReviewId}`;
    const data = await api<AdoList<AdoPolicyEvaluation>>(call, 'GET', `${projectApiPath(coords)}/policy/evaluations`, {
      query: { artifactId, 'api-version': '7.1-preview.1' },
    });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readProjectTeams = async (call: Call, projectId: string): Promise<AdoTeam[]> => {
    const data = await api<AdoList<AdoTeam>>(call, 'GET', `/_apis/projects/${encodeURIComponent(projectId)}/teams`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readTeamMembers = async (call: Call, projectId: string, teamId: string): Promise<AdoTeamMember[]> => {
    const data = await api<AdoList<AdoTeamMember>>(
      call, 'GET', `/_apis/projects/${encodeURIComponent(projectId)}/teams/${encodeURIComponent(teamId)}/members`, { query: { ...API } },
    );
    return Array.isArray(data?.value) ? data.value : [];
  };

  const readWorkItem = (call: Call, coords: Coords, id: number): Promise<AdoWorkItem> => {
    if (!Number.isSafeInteger(id) || id < 1) throw new CallError('A work item id is required', 400);
    return api<AdoWorkItem>(call, 'GET', `${projectApiPath(coords)}/wit/workitems/${id}`, { query: { ...API } });
  };

  const WORKITEM_GET_BATCH_MAX = 200;

  // The project feed omits System.Description to stay small; read the list page's
  // descriptions through the GET batch form (a POST batch would be refused by the proxy).
  const readWorkItemDescriptions = async (call: Call, coords: Coords, ids: number[]): Promise<Map<number, string>> => {
    const wanted = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    const descriptions = new Map<number, string>();
    for (let start = 0; start < wanted.length; start += WORKITEM_GET_BATCH_MAX) {
      const chunk = wanted.slice(start, start + WORKITEM_GET_BATCH_MAX);
      const data = await api<AdoList<AdoWorkItem>>(call, 'GET', `${projectApiPath(coords)}/wit/workitems`, {
        query: { ...API, ids: chunk.join(','), fields: 'System.Description' },
      });
      for (const item of Array.isArray(data?.value) ? data.value : []) {
        const id = Number(item?.id);
        const description = item?.fields?.['System.Description'];
        if (Number.isSafeInteger(id) && typeof description === 'string') descriptions.set(id, description);
      }
    }
    return descriptions;
  };

  // Work item search (WIQL) is a POST endpoint, and OpenChamber's outbound proxy
  // only allows GET on provider reads. The reporting revisions endpoint is the
  // GET-only way to list every work item of a project; the page's descriptions
  // come from the GET workitems batch read above.
  // shortcut: stops after REVISION_PAGES_MAX pages; work items past that are silently omitted.
  const REVISION_PAGES_MAX = 40;

  const readLatestWorkItemRevisions = async (call: Call, coords: Coords, fields: string[]): Promise<AdoWorkItem[]> => {
    const collected = new Map<number, AdoWorkItem>();
    let path = `${projectApiPath(coords)}/wit/reporting/workitemrevisions`;
    let continuationToken: string | null = null;
    for (let page = 0; page < REVISION_PAGES_MAX; page += 1) {
      const data: { values?: AdoWorkItem[]; isLastBatch?: boolean; nextLink?: string } = await api<{
        values?: AdoWorkItem[]; isLastBatch?: boolean; nextLink?: string;
      }>(call, 'GET', path, {
        query: {
          ...API,
          'api-version': '7.1-preview.2',
          fields: fields.join(','),
          includeLatestOnly: 'true',
          includeIdentityRef: 'true',
          ...(continuationToken ? { continuationToken } : {}),
        },
      });
      const values: AdoWorkItem[] = Array.isArray(data?.values) ? data.values : [];
      for (const entry of values) {
        const id = Number(entry?.id);
        if (!Number.isSafeInteger(id) || id < 1) continue;
        const previous = collected.get(id);
        if (!previous || Number(entry.rev ?? 0) >= Number(previous.rev ?? 0)) collected.set(id, entry);
      }
      if (data?.isLastBatch === true || values.length === 0) break;
      const link: string = typeof data?.nextLink === 'string' ? data.nextLink : '';
      if (!link) break;
      let parsed: URL;
      try {
        parsed = new URL(link);
      } catch {
        break;
      }
      continuationToken = parsed.searchParams.get('continuationToken');
      path = parsed.pathname;
      if (!continuationToken) break;
    }
    return [...collected.values()];
  };

  const WIT_COMMENT_PAGES_MAX = 25;

  const readWorkItemComments = async (call: Call, coords: Coords, id: number): Promise<AdoWorkItemComment[]> => {
    const comments: AdoWorkItemComment[] = [];
    let continuationToken = '';
    // shortcut: stops after WIT_COMMENT_PAGES_MAX pages (5000 comments); upgrade if a work item ever exceeds that.
    for (let page = 0; page < WIT_COMMENT_PAGES_MAX; page += 1) {
      const data = await api<{ comments?: AdoWorkItemComment[]; continuationToken?: string }>(call, 'GET', `${projectApiPath(coords)}/wit/workItems/${id}/comments`, {
        query: { ...WIT_COMMENTS_API, $top: '200', ...(continuationToken ? { continuationToken } : {}) },
      });
      if (Array.isArray(data?.comments)) comments.push(...data.comments);
      continuationToken = typeof data?.continuationToken === 'string' ? data.continuationToken : '';
      if (!continuationToken) break;
    }
    return comments;
  };

  const readWorkItemTypeStates = async (call: Call, coords: Coords, workItemType: string): Promise<AdoWorkItemTypeState[]> => {
    const data = await api<AdoList<AdoWorkItemTypeState>>(
      call, 'GET', `${projectApiPath(coords)}/wit/workitemtypes/${encodeURIComponent(workItemType)}/states`, { query: { ...API } },
    );
    return Array.isArray(data?.value) ? data.value : [];
  };

  const patchWorkItem = (call: Call, coords: Coords, id: number, operations: SourceControlJson): Promise<AdoWorkItem> => (
    api<AdoWorkItem>(call, 'PATCH', `${projectApiPath(coords)}/wit/workitems/${id}`, {
      query: { ...API },
      body: operations,
      contentType: 'application/json-patch+json',
    })
  );

  return {
    api,
    request,
    remoteUrl,
    readConnectionUser,
    currentUser,
    readRepo,
    readPull,
    listPulls,
    readThreads,
    readIterations,
    readIterationChanges,
    readItemText,
    readCommits,
    readBranchNames,
    readPrLabels,
    readPrStatuses,
    readPrBuilds,
    readPolicyEvaluations,
    readProjectTeams,
    readTeamMembers,
    readWorkItem,
    readWorkItemDescriptions,
    readLatestWorkItemRevisions,
    readWorkItemComments,
    readWorkItemTypeStates,
    patchWorkItem,
    apiVersion: API,
    prLabelsApi: PR_LABELS_API,
    witCommentsApi: WIT_COMMENTS_API,
  };
};

export type Ado = ReturnType<typeof createAdo>;
export type { Input };
