import type { SourceControlReviewerState } from '@openchamber/sdk';
import type { Ado, AdoIteration, AdoPull, AdoRepo, AdoThread, AdoWorkItem, AdoWorkItemComment } from './ado.js';
import { buildFilePatch, type BuiltPatch, type FileChange, type FileStatus } from './diff.js';
import { coordsFromBinding, parseRemote, webRepoUrl, type Coords } from './coords.js';
import {
  CallError, forgeUserOf, isSystemCommentType, relPath, stripRef,
  type AdoIdentityRef, type Call, type Identity,
} from './core.js';

export type Project = Identity & {
  id: string;
  owner: string;
  name: string;
  url: string;
  cloneUrl?: string;
  defaultBranch?: string;
};

export type User = Identity & { id: string; username: string; name?: string; email?: string };

export type Label = { name: string };

export type ChangeRequest = Identity & {
  id: string;
  number: number;
  project: Project;
  title: string;
  body?: string;
  url: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  base: string;
  head: string;
  headSha?: string;
  author: User | null;
  labels: Label[];
  createdAt?: string;
  updatedAt?: string;
  mergeable?: boolean | null;
  mergeableState?: string | null;
};

export type ThreadRef = {
  id: string;
  resolved: boolean;
  resolvable: boolean;
  first: boolean;
  outdated?: boolean;
  canResolve?: boolean;
  canReply?: boolean;
};

export type Comment = Identity & {
  id: string;
  url: string;
  body: string;
  author: User | null;
  createdAt?: string;
  updatedAt?: string;
  path?: string;
  line?: number | null;
  thread?: ThreadRef;
  canUpdate?: boolean;
  canDelete?: boolean;
};

export type MappedFile = {
  path: string;
  status: FileStatus;
  additions?: number;
  deletions?: number;
  changes?: number;
  patch?: string;
};

export type ChangeRequestStatus = {
  identity: Identity;
  project: Project | null;
  branch: string;
  changeRequest: ChangeRequest | null;
  ci: null;
  canMerge?: boolean;
  resolvedRemoteName: string | null;
  defaultBranch: string | null;
};

export type ResolvedRepo = { coords: Coords; repo: AdoRepo; project: Project };

export const projectOf = (call: Call, coords: Coords, repo: AdoRepo): Project => {
  const url = webRepoUrl(call.session.instance, coords);
  const project: Project = {
    ...call.identity,
    id: String(repo.id ?? coords.segments.join('/')),
    owner: coords.segments.slice(0, -1).join('/'),
    name: coords.repo,
    url,
    cloneUrl: url,
  };
  const branch = stripRef(repo.defaultBranch);
  if (branch) project.defaultBranch = branch;
  return project;
};

export const repoAtCoords = async (call: Call, ado: Ado, coords: Coords): Promise<ResolvedRepo> => {
  const repo = await ado.readRepo(call, coords);
  return { coords, repo, project: projectOf(call, coords, repo) };
};

export const resolveRepo = async (
  call: Call,
  ado: Ado,
  directory: string,
  remote: string,
  selector?: { owner: string; name: string },
): Promise<ResolvedRepo> => {
  let coords: Coords | null;
  if (selector) {
    coords = coordsFromBinding(selector.owner, selector.name);
    if (!coords) throw new CallError('The repository coordinates are not an Azure DevOps repository address', 400, 'INVALID_REPOSITORY');
  } else {
    coords = parseRemote(await ado.remoteUrl(directory, remote), call.session.instance)?.coords ?? null;
    if (!coords) throw new CallError(`The remote "${remote}" is not an Azure DevOps repository on ${call.session.instance}`, 404, 'REMOTE_NOT_FOUND');
  }
  return repoAtCoords(call, ado, coords);
};

export const compactProject = (project: Project) => ({ id: project.id, owner: project.owner, name: project.name });

export const mapUser = (call: Call, raw: AdoIdentityRef | undefined): User | null => {
  const mapped = forgeUserOf(raw);
  if (!mapped) return null;
  const user: User = { ...call.identity, id: String(mapped.id), username: mapped.login };
  if (mapped.name) user.name = mapped.name;
  if (mapped.email) user.email = mapped.email;
  return user;
};

export const pullState = (raw: AdoPull): 'open' | 'closed' | 'merged' => {
  const status = (raw.status ?? '').toLowerCase();
  if (status === 'completed') return 'merged';
  if (status === 'abandoned') return 'closed';
  return 'open';
};

export const mapPull = (call: Call, raw: AdoPull, project: Project): ChangeRequest => {
  const number = Number(raw.pullRequestId) || 0;
  const request: ChangeRequest = {
    ...call.identity,
    id: `${project.id}#${number}`,
    number,
    project,
    title: raw.title ?? '',
    url: `${project.url}/pullrequest/${number}`,
    state: pullState(raw),
    draft: raw.isDraft === true,
    base: stripRef(raw.targetRefName),
    head: stripRef(raw.sourceRefName),
    author: mapUser(call, raw.createdBy),
    labels: (Array.isArray(raw.labels) ? raw.labels : [])
      .filter((label) => label && label.active !== false && typeof label.name === 'string')
      .map((label) => ({ name: String(label.name) })),
  };
  if (typeof raw.description === 'string') request.body = raw.description;
  const headSha = raw.lastMergeSourceCommit?.commitId?.toLowerCase();
  if (headSha) request.headSha = headSha;
  if (raw.creationDate) request.createdAt = raw.creationDate;
  if (raw.closedDate) request.updatedAt = raw.closedDate;
  if (request.state === 'open') {
    const mergeStatus = (raw.mergeStatus ?? '').toLowerCase();
    request.mergeable = mergeStatus === 'succeeded' ? true : mergeStatus === 'conflicts' ? false : null;
    request.mergeableState = mergeStatus === 'succeeded' ? 'clean' : mergeStatus === 'conflicts' ? 'dirty' : 'unknown';
  }
  return request;
};

const THREAD_STATUS: ReadonlyMap<number, string> = new Map([
  [1, 'active'], [2, 'fixed'], [3, 'wontFix'], [4, 'closed'], [5, 'byDesign'], [6, 'pending'],
]);

export const threadStatusOf = (value: unknown): string => {
  if (typeof value === 'string') return value.toLowerCase();
  if (typeof value === 'number') return THREAD_STATUS.get(value) ?? 'active';
  return 'active';
};

const RESOLVED_STATUSES = new Set(['fixed', 'wontfix', 'closed', 'bydesign']);

export const isResolvedThread = (status: string): boolean => RESOLVED_STATUSES.has(status.toLowerCase());

export const mapThreads = (
  call: Call,
  threads: AdoThread[],
  pull: ChangeRequest,
  open: boolean,
): { issueComments: Comment[]; reviewComments: Comment[] } => {
  const issueComments: Comment[] = [];
  const reviewComments: Comment[] = [];
  for (const thread of threads) {
    if (!thread || thread.isDeleted === true) continue;
    const status = threadStatusOf(thread.status);
    if (status === 'pending' || status === 'unknown') continue;
    const threadId = Number(thread.id);
    if (!Number.isSafeInteger(threadId)) continue;
    const comments = (Array.isArray(thread.comments) ? thread.comments : [])
      .filter((comment) => comment && comment.isDeleted !== true && !isSystemCommentType(comment.commentType)
        && typeof comment.content === 'string' && Number.isSafeInteger(Number(comment.id)))
      .sort((left, right) => Number(left.id) - Number(right.id));
    if (comments.length === 0) continue;
    const firstId = Number(comments[0].id);
    const context = thread.threadContext;
    const anchored = Boolean(context && (context.filePath || context.rightFileStart || context.rightFileEnd
      || context.leftFileStart || context.leftFileEnd));
    const anchorPath = relPath(context?.filePath);
    const line = context?.rightFileStart?.line ?? context?.rightFileEnd?.line
      ?? context?.leftFileStart?.line ?? context?.leftFileEnd?.line ?? null;
    const resolved = isResolvedThread(status);
    for (const raw of comments) {
      const comment: Comment = {
        ...call.identity,
        // Azure DevOps comment ids are only unique inside their thread, while
        // OpenChamber later hands this id back to edit or delete the comment.
        id: `${threadId}:${raw.id}`,
        url: `${pull.url}?_a=files&discussionId=${threadId}`,
        body: raw.content ?? '',
        author: mapUser(call, raw.author),
      };
      if (raw.publishedDate) comment.createdAt = raw.publishedDate;
      if (raw.lastUpdatedDate) comment.updatedAt = raw.lastUpdatedDate;
      if (call.session.user !== null && raw.author?.id === call.session.user.id) {
        comment.canUpdate = true;
        comment.canDelete = true;
      }
      if (anchored) {
        if (anchorPath) comment.path = anchorPath;
        comment.line = line;
        comment.thread = {
          id: String(threadId),
          resolved,
          resolvable: true,
          first: Number(raw.id) === firstId,
          canReply: open,
          canResolve: open,
        };
        reviewComments.push(comment);
      } else {
        issueComments.push(comment);
      }
    }
  }
  const commentSeq = (id: string) => Number(id.slice(id.lastIndexOf(':') + 1)) || 0;
  const chronological = (left: Comment, right: Comment) => String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? ''))
    || commentSeq(left.id) - commentSeq(right.id) || left.id.localeCompare(right.id);
  issueComments.sort(chronological);
  reviewComments.sort(chronological);
  return { issueComments, reviewComments };
};

export type ReviewSummary = {
  id: string;
  state: 'approved' | 'changes_requested';
  author: { login: string } | null;
  submittedAt: string | null;
};

export const mapReviewers = (call: Call, raw: AdoPull, pullUrl: string) => {
  const reviewers: User[] = [];
  const reviewerStates: Array<{ user: { id: string; username: string }; state: SourceControlReviewerState['state'] }> = [];
  const reviews: ReviewSummary[] = [];
  const verdicts: Array<{ state: 'approved' | 'changes_requested'; author: User; createdAt: string | null; url: string }> = [];
  const seen = new Set<string>();
  for (const rawReviewer of raw.reviewers ?? []) {
    if (!rawReviewer || rawReviewer.isContainer === true) continue;
    const user = mapUser(call, rawReviewer);
    if (!user || seen.has(user.id)) continue;
    seen.add(user.id);
    reviewers.push(user);
    const vote = Number(rawReviewer.vote) || 0;
    const state: 'approved' | 'changes_requested' | 'pending' = vote >= 5 ? 'approved' : vote <= -5 ? 'changes_requested' : 'pending';
    reviewerStates.push({ user: { id: user.id, username: user.username }, state });
    if (state !== 'pending') {
      reviews.push({ id: user.id, state, author: { login: user.username }, submittedAt: null });
      verdicts.push({ state, author: user, createdAt: null, url: pullUrl });
    }
  }
  return { reviewers, reviewerStates, reviews, verdicts };
};

const CHANGE_CONCURRENCY = 6;

type ChangeDescriptor = { path: string; previousPath?: string; status: FileStatus };

const changeTokens = (entry: { changeType?: string }): string[] => (
  (entry.changeType ?? '').toLowerCase().split(',').map((token) => token.trim()).filter(Boolean)
);

const groupChanges = (entries: AdoChangeEntryLike[]): ChangeDescriptor[] => {
  const groups = new Map<string, AdoChangeEntryLike[]>();
  entries.forEach((entry, index) => {
    if (!entry || entry.item?.isFolder === true || entry.item?.gitObjectType === 'tree') return;
    if (!entry.item?.path) return;
    const key = entry.changeTrackingId !== undefined && entry.changeTrackingId !== null ? String(entry.changeTrackingId) : `i${index}`;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  });
  const changes: ChangeDescriptor[] = [];
  for (const group of groups.values()) {
    const tokens = new Set(group.flatMap(changeTokens));
    const renamed = ['rename', 'sourcerename', 'targetrename'].some((token) => tokens.has(token));
    const current = group.find((entry) => changeTokens(entry).some((token) => (
      ['rename', 'targetrename', 'add', 'edit', 'undelete', 'branch', 'merge'].includes(token)
    ))) ?? group[group.length - 1];
    const path = relPath(current?.item?.path);
    if (!path) continue;
    if (renamed) {
      const source = group.map((entry) => relPath(entry.sourceServerItem || (changeTokens(entry).includes('sourcerename') ? entry.item?.path : ''))).find(Boolean);
      let previousPath = source ?? '';
      if (!previousPath) {
        const other = group.find((entry) => {
          const candidate = relPath(entry.item?.path);
          return candidate && candidate !== path;
        });
        previousPath = relPath(other?.item?.path);
      }
      changes.push(previousPath && previousPath !== path ? { path, previousPath, status: 'renamed' } : { path, status: 'renamed' });
      continue;
    }
    if (tokens.has('add')) changes.push({ path, status: 'added' });
    else if (tokens.has('delete')) changes.push({ path, status: 'removed' });
    else changes.push({ path, status: 'modified' });
  }
  return changes;
};

// Only the fields the grouping reads, kept structural so tests can drive it directly.
type AdoChangeEntryLike = {
  changeTrackingId?: number | null;
  changeType?: string;
  sourceServerItem?: string;
  item?: { path?: string; isFolder?: boolean; gitObjectType?: string };
};

const MAX_DIFF_FILES = 200;
const MAX_DIFF_BYTES = 3_000_000;

const pickLatestIteration = (iterations: AdoIteration[]): AdoIteration | null => {
  let latest: AdoIteration | null = null;
  for (const iteration of iterations) {
    const id = Number(iteration?.id);
    if (!Number.isSafeInteger(id) || id < 1) continue;
    if (!latest || id > Number(latest.id)) latest = iteration;
  }
  return latest;
};

export const readPrDiff = async (
  call: Call,
  ado: Ado,
  coords: Coords,
  raw: AdoPull,
  limits: { maxFiles?: number; maxBytes?: number } = {},
): Promise<{ files: MappedFile[]; patch: string; baseSha: string; headSha: string }> => {
  const number = Number(raw.pullRequestId) || 0;
  const iterations = await ado.readIterations(call, coords, number);
  const latest = pickLatestIteration(iterations);
  if (!latest || !latest.id) return { files: [], patch: '', baseSha: '', headSha: '' };
  const baseSha = (latest.commonRefCommit?.commitId ?? iterations[0]?.commonRefCommit?.commitId ?? '').toLowerCase();
  const headSha = (raw.lastMergeSourceCommit?.commitId ?? latest.sourceRefCommit?.commitId ?? '').toLowerCase();
  const entries = await ado.readIterationChanges(call, coords, number, Number(latest.id));
  const descriptors = groupChanges(entries);
  const files: MappedFile[] = descriptors.map((descriptor) => ({ path: descriptor.path, status: descriptor.status }));
  const maxFiles = limits.maxFiles ?? MAX_DIFF_FILES;
  const maxBytes = limits.maxBytes ?? MAX_DIFF_BYTES;
  const work = descriptors.slice(0, maxFiles);
  const built: Array<BuiltPatch | null> = new Array(work.length).fill(null);
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= work.length) return;
      const descriptor = work[index];
      const [original, modified] = await Promise.all([
        descriptor.status === 'added'
          ? Promise.resolve('')
          : ado.readItemText(call, coords, `/${descriptor.previousPath ?? descriptor.path}`, baseSha),
        descriptor.status === 'removed'
          ? Promise.resolve('')
          : ado.readItemText(call, coords, `/${descriptor.path}`, headSha),
      ]);
      const binary = (descriptor.status !== 'added' && original === null)
        || (descriptor.status !== 'removed' && modified === null);
      const change: FileChange = {
        path: descriptor.path,
        ...(descriptor.previousPath ? { previousPath: descriptor.previousPath } : {}),
        status: descriptor.status,
        original: original ?? '',
        modified: modified ?? '',
        binary,
      };
      built[index] = buildFilePatch(change);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CHANGE_CONCURRENCY, work.length) }, worker));
  // shortcut: files past maxFiles or maxBytes are listed without a patch, and the DTO cannot flag the truncation.
  let patch = '';
  let used = 0;
  built.forEach((result, index) => {
    if (!result) return;
    if (used + result.patch.length > maxBytes) return;
    used += result.patch.length;
    patch += result.patch;
    const file = files[index];
    file.additions = result.additions;
    file.deletions = result.deletions;
    file.changes = result.additions + result.deletions;
    file.patch = result.patch;
  });
  return { files, patch, baseSha, headSha };
};

export const readPullBaseHead = async (
  call: Call,
  ado: Ado,
  coords: Coords,
  raw: AdoPull,
): Promise<{ baseSha: string; headSha: string }> => {
  const iterations = await ado.readIterations(call, coords, Number(raw.pullRequestId) || 0);
  const latest = pickLatestIteration(iterations);
  const baseSha = (latest?.commonRefCommit?.commitId ?? iterations[0]?.commonRefCommit?.commitId ?? '').toLowerCase();
  const headSha = (raw.lastMergeSourceCommit?.commitId?.toLowerCase()) ?? '';
  return { baseSha, headSha };
};

// ---------------------------------------------------------------------------
// Work items (issues)
// ---------------------------------------------------------------------------

export type Issue = Identity & {
  id: string;
  number: number;
  project: Project;
  title: string;
  body?: string;
  url: string;
  state: 'open' | 'closed';
  author: User | null;
  assignees?: User[];
  labels?: Label[];
  createdAt?: string;
  updatedAt?: string;
};

export type IssueComment = Identity & {
  id: string;
  url: string;
  body: string;
  author: User | null;
  createdAt?: string;
  updatedAt?: string;
  canUpdate?: boolean;
  canDelete?: boolean;
};

const WORK_ITEM_FIELDS = [
  'System.Id',
  'System.Title',
  'System.Description',
  'System.State',
  'System.WorkItemType',
  'System.CreatedBy',
  'System.CreatedDate',
  'System.ChangedBy',
  'System.ChangedDate',
  'System.AssignedTo',
  'System.Tags',
  'System.AreaPath',
];

/** Fields for list rows: no Description, so a full project snapshot stays small. */
export const WORK_ITEM_LIST_FIELDS = WORK_ITEM_FIELDS.filter((field) => field !== 'System.Description');

const CLOSED_WORK_ITEM_STATES = new Set(['closed', 'done', 'removed', 'completed', 'cut']);

export const isClosedWorkItemState = (state: unknown): boolean => (
  typeof state === 'string' && CLOSED_WORK_ITEM_STATES.has(state.trim().toLowerCase())
);

export const workItemState = (fields: Record<string, unknown>): 'open' | 'closed' => (
  isClosedWorkItemState(fields['System.State']) ? 'closed' : 'open'
);

export const workItemTags = (fields: Record<string, unknown>): string[] => {
  const raw = fields['System.Tags'];
  if (typeof raw !== 'string') return [];
  return [...new Set(raw.split(';').map((tag) => tag.trim()).filter(Boolean))];
};

const LOOKS_LIKE_HTML = /<\/?(?:p|div|br|ul|ol|li|b|strong|em|i|code|pre|h[1-6]|table|tr|td|span)\b[^>]*>/i;

/** Work item descriptions are Markdown in newer projects and HTML in older ones. */
export const descriptionText = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  if (!LOOKS_LIKE_HTML.test(value)) return value;
  return value
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export const storedDescription = (fields: Record<string, unknown>): string => (
  typeof fields['System.Description'] === 'string' ? fields['System.Description'] : ''
);

export const workItemWebUrl = (instance: string, coords: Coords, raw: AdoWorkItem): string => {
  const href = raw._links?.html?.href;
  if (typeof href === 'string' && href) return href;
  const projectPath = [...coords.prefix, coords.project].map(encodeURIComponent).join('/');
  return `${instance.replace(/\/+$/, '')}/${projectPath}/_workitems/edit/${raw.id}`;
};

export const mapWorkItem = (call: Call, raw: AdoWorkItem, project: Project, coords: Coords): Issue | null => {
  const id = Number(raw?.id);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const fields = raw.fields ?? {};
  const issue: Issue = {
    ...call.identity,
    id: String(id),
    number: id,
    project,
    title: typeof fields['System.Title'] === 'string' ? fields['System.Title'] : '',
    url: workItemWebUrl(call.session.instance, coords, raw),
    state: workItemState(fields),
    author: mapUser(call, fields['System.CreatedBy'] as AdoIdentityRef | undefined),
    labels: workItemTags(fields).map((name) => ({ name })),
  };
  if (typeof fields['System.Description'] === 'string') issue.body = descriptionText(fields['System.Description']);
  const assigned = fields['System.AssignedTo'];
  if (assigned && typeof assigned === 'object' && !Array.isArray(assigned)) {
    const user = mapUser(call, assigned as AdoIdentityRef);
    if (user) issue.assignees = [user];
  }
  if (typeof fields['System.CreatedDate'] === 'string') issue.createdAt = fields['System.CreatedDate'];
  if (typeof fields['System.ChangedDate'] === 'string') issue.updatedAt = fields['System.ChangedDate'];
  return issue;
};

export const mapWorkItemComment = (
  call: Call,
  raw: AdoWorkItemComment,
  issueUrl: string,
  viewerId: string | null,
): IssueComment | null => {
  const id = Number(raw?.id);
  if (!Number.isSafeInteger(id)) return null;
  const comment: IssueComment = {
    ...call.identity,
    id: String(id),
    url: `${issueUrl}#comment-${id}`,
    body: typeof raw.text === 'string' ? raw.text : '',
    author: mapUser(call, raw.createdBy),
  };
  if (raw.createdDate) comment.createdAt = raw.createdDate;
  if (raw.modifiedDate) comment.updatedAt = raw.modifiedDate;
  const mine = viewerId !== null && raw.createdBy?.id === viewerId;
  if (mine) {
    comment.canUpdate = true;
    comment.canDelete = true;
  }
  return comment;
};
