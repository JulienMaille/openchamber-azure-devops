// In-memory stand-in for the small Azure DevOps REST surface the extension uses.
// It speaks Git REST 7.1 JSON shapes so the service bundle runs unmodified.

export const INSTANCE = 'https://contoso.visualstudio.com';
export const PROJECT = 'Alpha';
export const PROJECT_ID = '99999999-9999-4999-8999-999999999999';
export const REPO = 'Repo';
export const REPO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export const ME = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: 'Jane Doe',
  uniqueName: 'jane@example.com',
  properties: { Account: { $value: 'jane@example.com' } },
};
export const MONA = {
  id: '22222222-2222-4222-8222-222222222222',
  displayName: 'Mona',
  uniqueName: 'mona@example.com',
  properties: { Account: { $value: 'mona@example.com' } },
};
export const ALEX = {
  id: '33333333-3333-4333-8333-333333333333',
  displayName: 'Alex Stone',
  uniqueName: 'alex.stone@example.com',
  properties: { Account: { $value: 'alex.stone@example.com' } },
};

export const BASE_SHA = 'a'.repeat(40);
export const HEAD_SHA = 'b'.repeat(40);

const identity = (user) => ({ id: user.id, displayName: user.displayName, uniqueName: user.uniqueName });
const vote = (user, value) => ({ ...identity(user), vote: value });

const json = (status, value) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
const text = (status, value, contentType = 'text/plain') => ({ status, headers: { 'content-type': contentType }, body: value });

const REPO_JSON = {
  id: REPO_ID,
  name: REPO,
  defaultBranch: 'refs/heads/main',
  webUrl: `${INSTANCE}/${PROJECT}/_git/${REPO}`,
  remoteUrl: `${INSTANCE}/${PROJECT}/_git/${REPO}`,
  sshUrl: 'git@ssh.dev.azure.com:v3/contoso/Alpha/Repo',
  project: { id: PROJECT_ID, name: PROJECT },
};

const initialPulls = () => [
  {
    pullRequestId: 1,
    title: 'Add feature',
    description: 'Body of PR 1',
    status: 'active',
    isDraft: false,
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    createdBy: identity(ME),
    creationDate: '2026-12-01T10:00:00Z',
    lastMergeSourceCommit: { commitId: HEAD_SHA },
    lastMergeTargetCommit: { commitId: BASE_SHA },
    reviewers: [vote(MONA, 10), vote(ME, 0)],
    labels: [{ id: 'label-1', name: 'bug', active: true }],
  },
  {
    pullRequestId: 2,
    title: 'WIP draft',
    description: 'Still drafting',
    status: 'active',
    isDraft: true,
    sourceRefName: 'refs/heads/draft-work',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'conflicts',
    createdBy: identity(MONA),
    creationDate: '2026-12-02T10:00:00Z',
    lastMergeSourceCommit: { commitId: 'c'.repeat(40) },
    lastMergeTargetCommit: { commitId: BASE_SHA },
    reviewers: [],
    labels: [],
  },
  {
    pullRequestId: 3,
    title: 'Old merged',
    status: 'completed',
    isDraft: false,
    sourceRefName: 'refs/heads/old',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    createdBy: identity(ME),
    creationDate: '2026-11-20T10:00:00Z',
    closedDate: '2026-11-21T10:00:00Z',
    lastMergeSourceCommit: { commitId: 'd'.repeat(40) },
    labels: [{ id: 'label-2', name: 'enhancement', active: true }],
  },
  {
    pullRequestId: 4,
    title: 'Closed one',
    status: 'abandoned',
    isDraft: false,
    sourceRefName: 'refs/heads/closed-branch',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    createdBy: identity(ME),
    creationDate: '2026-11-22T10:00:00Z',
    closedDate: '2026-11-23T10:00:00Z',
    lastMergeSourceCommit: { commitId: 'e'.repeat(40) },
    labels: [],
  },
  {
    pullRequestId: 5,
    title: 'Review me',
    status: 'active',
    isDraft: false,
    sourceRefName: 'refs/heads/review-work',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    createdBy: identity(MONA),
    creationDate: '2026-12-03T10:00:00Z',
    lastMergeSourceCommit: { commitId: HEAD_SHA },
    reviewers: [vote(ME, 0)],
    labels: [],
  },
];

const iterations = [
  { id: 1, description: 'Iteration 1', commonRefCommit: { commitId: BASE_SHA }, sourceRefCommit: { commitId: HEAD_SHA }, targetRefCommit: { commitId: BASE_SHA } },
];

const changes = [
  { changeTrackingId: 1, changeType: 'edit', item: { path: '/src/app.ts', objectId: 'blob-1' } },
  { changeTrackingId: 2, changeType: 'add', item: { path: '/README.md', objectId: 'blob-2' } },
  { changeTrackingId: 3, changeType: 'delete', item: { path: '/old.txt', objectId: 'blob-3' } },
  { changeTrackingId: 4, changeType: 'rename', sourceServerItem: '/lib/old-name.ts', item: { path: '/lib/new-name.ts', objectId: 'blob-4' } },
  { changeTrackingId: 5, changeType: 'edit', item: { path: '/assets', isFolder: true, gitObjectType: 'tree' } },
];

const blobs = new Map([
  [`${BASE_SHA}:/src/app.ts`, 'line one\nline two\nline three\n'],
  [`${HEAD_SHA}:/src/app.ts`, 'line one\nline TWO changed\nline three\n'],
  [`${HEAD_SHA}:/README.md`, '# Repo\n'],
  [`${BASE_SHA}:/old.txt`, 'gone\n'],
  [`${BASE_SHA}:/lib/old-name.ts`, 'export const a = 1;\n'],
  [`${HEAD_SHA}:/lib/new-name.ts`, 'export const a = 2;\n'],
  [`${BASE_SHA}:/lib/new-name.ts`, 'export const a = 1;\n'],
]);

const initialThreads = () => [
  {
    id: 10,
    status: 'active',
    comments: [
      { id: 1, parentCommentId: 0, author: identity(MONA), content: 'Looks good overall', commentType: 'text', publishedDate: '2026-12-01T11:00:00Z' },
      { id: 2, parentCommentId: 0, author: identity(ME), content: 'Mona voted 10', commentType: 'system', publishedDate: '2026-12-01T11:01:00Z' },
    ],
  },
  {
    id: 11,
    status: 'active',
    threadContext: { filePath: '/src/app.ts', rightFileStart: { line: 2, offset: 1 }, rightFileEnd: { line: 2, offset: 5 } },
    comments: [
      { id: 3, parentCommentId: 0, author: identity(MONA), content: 'Should this be uppercase?', commentType: 'text', publishedDate: '2026-12-01T12:00:00Z' },
      { id: 4, parentCommentId: 3, author: identity(ME), content: 'Will check', commentType: 'text', publishedDate: '2026-12-01T12:30:00Z' },
    ],
  },
  {
    id: 12,
    status: 'fixed',
    threadContext: { filePath: '/README.md', rightFileStart: { line: 1, offset: 1 } },
    comments: [
      { id: 5, parentCommentId: 0, author: identity(ME), content: 'Title fixed', commentType: 'text', publishedDate: '2026-12-01T13:00:00Z' },
    ],
  },
  {
    id: 13,
    status: 'pending',
    comments: [
      { id: 6, parentCommentId: 0, author: identity(ME), content: 'Unpublished draft', commentType: 'text', publishedDate: '2026-12-01T14:00:00Z' },
    ],
  },
];

const prStatuses = () => [
  { id: 1, description: 'Coverage status check queued for main', context: { name: 'codecoverage', genre: 'main' }, creationDate: '2026-12-27T13:26:29Z', updatedDate: '2026-12-27T13:26:29Z' },
  { id: 2, state: 'pending', description: 'Coverage status check in progress for main', context: { name: 'codecoverage', genre: 'main' }, creationDate: '2026-12-27T13:29:47.500Z', updatedDate: '2026-12-27T13:29:47.500Z' },
  { id: 3, state: 'notApplicable', description: 'Coverage status check not applicable for main', context: { name: 'codecoverage', genre: 'main' }, creationDate: '2026-12-27T13:29:47.600Z', updatedDate: '2026-12-27T13:29:47.600Z' },
];

const builds = [
  {
    id: 1001, buildNumber: '20261226.1', status: 'completed', result: 'failed',
    definition: { id: 2, name: 'CI build' }, sourceBranch: 'refs/pull/1/merge',
    startTime: '2026-12-26T10:00:00Z', finishTime: '2026-12-26T10:05:00Z',
  },
  {
    id: 1002, buildNumber: '20261227.2', status: 'completed', result: 'succeeded',
    definition: { id: 2, name: 'CI build' }, sourceBranch: 'refs/pull/1/merge',
    startTime: '2026-12-27T13:26:26Z', finishTime: '2026-12-27T13:29:41Z',
    _links: { web: { href: `${INSTANCE}/${PROJECT_ID}/_build/results?buildId=1002` } },
  },
  {
    id: 1003, buildNumber: '20261227.1', status: 'completed', result: 'succeeded',
    definition: { id: 8, name: 'CI review' }, sourceBranch: 'refs/pull/1/merge',
    startTime: '2026-12-27T14:13:42Z', finishTime: '2026-12-27T14:14:07Z',
    _links: { web: { href: `${INSTANCE}/${PROJECT_ID}/_build/results?buildId=1003` } },
  },
  {
    id: 1004, buildNumber: '20261227.3', status: 'inProgress',
    definition: { id: 2, name: 'CI build' }, sourceBranch: 'refs/pull/2/merge',
    startTime: '2026-12-27T14:00:00Z',
  },
];

const teams = [
  { id: 'team-1', name: 'Dev Team', members: [MONA] },
  { id: 'team-2', name: 'Support Team', members: [MONA, ALEX] },
];

const workItemStates = [
  { name: 'New', category: 'Proposed' },
  { name: 'Active', category: 'InProgress' },
  { name: 'Resolved', category: 'Resolved' },
  { name: 'Closed', category: 'Completed' },
];

const closedWorkItemStates = new Set(['closed', 'done', 'removed', 'completed', 'cut']);

const workItemUrl = (id) => `${INSTANCE}/Alpha/_workitems/edit/${id}`;

const initialWorkItems = () => [
  {
    id: 101, rev: 1, html: `${INSTANCE}/${PROJECT_ID}/_workitems/edit/101`,
    fields: {
      'System.Id': 101,
      'System.Title': 'Demo: stack overflow in event filter',
      'System.Description': 'The demo app crashes with a **stack overflow** after resume.',
      'System.State': 'New',
      'System.WorkItemType': 'Bug',
      'System.CreatedBy': identity(ME),
      'System.CreatedDate': '2026-12-27T13:23:55Z',
      'System.ChangedBy': identity(ME),
      'System.ChangedDate': '2026-12-27T13:26:22Z',
      'System.AssignedTo': identity(ME),
      'System.Tags': 'sample; crash',
    },
  },
  {
    id: 102, rev: 1, html: `${INSTANCE}/${PROJECT_ID}/_workitems/edit/102`,
    fields: {
      'System.Id': 102,
      'System.Title': 'DemoCam: incomplete frames from sample stream',
      'System.Description': 'Frames marked `Incomplete` while the sample service runs.',
      'System.State': 'Active',
      'System.WorkItemType': 'Bug',
      'System.CreatedBy': identity(MONA),
      'System.CreatedDate': '2026-12-26T10:00:00Z',
      'System.ChangedBy': identity(MONA),
      'System.ChangedDate': '2026-12-26T11:00:00Z',
      'System.AssignedTo': identity(MONA),
      'System.Tags': '',
    },
  },
  {
    id: 103, rev: 1, html: `${INSTANCE}/${PROJECT_ID}/_workitems/edit/103`,
    fields: {
      'System.Id': 103,
      'System.Title': 'DemoApp: profile selector shows previous profile',
      'System.Description': 'Quand un script charge un autre profil, le sélecteur reste sur le précédent.',
      'System.State': 'Resolved',
      'System.WorkItemType': 'Bug',
      'System.CreatedBy': identity(ME),
      'System.CreatedDate': '2026-12-24T09:00:00Z',
      'System.ChangedBy': identity(ME),
      'System.ChangedDate': '2026-12-24T12:00:00Z',
      'System.AssignedTo': identity(ME),
      'System.Tags': '',
    },
  },
  {
    id: 104, rev: 1, html: `${INSTANCE}/${PROJECT_ID}/_workitems/edit/104`,
    fields: {
      'System.Id': 104,
      'System.Title': 'Old closed bug',
      'System.Description': 'Fixed long ago.',
      'System.State': 'Closed',
      'System.WorkItemType': 'Bug',
      'System.CreatedBy': identity(MONA),
      'System.CreatedDate': '2026-12-01T09:00:00Z',
      'System.ChangedBy': identity(MONA),
      'System.ChangedDate': '2026-12-02T09:00:00Z',
      'System.Tags': 'legacy',
    },
  },
  {
    id: 105, rev: 1, html: `${INSTANCE}/${PROJECT_ID}/_workitems/edit/105`,
    fields: {
      'System.Id': 105,
      'System.Title': 'Done task',
      'System.Description': 'A finished task.',
      'System.State': 'Done',
      'System.WorkItemType': 'Task',
      'System.CreatedBy': identity(ME),
      'System.CreatedDate': '2026-11-20T09:00:00Z',
      'System.ChangedBy': identity(ME),
      'System.ChangedDate': '2026-11-21T09:00:00Z',
      'System.Tags': '',
    },
  },
];

export const createFakeAdo = () => {
  const pulls = initialPulls();
  const threadsByPr = new Map([[1, initialThreads()]]);
  const workItems = initialWorkItems();
  const workItemComments = new Map([[101, [
    { id: 27000001, text: 'Completing pull request 84 and the associated work items.', createdBy: identity(MONA), createdDate: '2026-10-14T13:29:39Z', modifiedDate: '2026-10-14T13:29:39Z' },
  ]]]);
  const log = [];
  const state = { pulls, threadsByPr, workItems, workItemComments, log, completion: null, commentSeq: 90000000, workItemCommentSeq: 27000001, changePageSize: null, commitsByPr: new Map(), builds, policyEvaluationsByPr: new Map() };

  const findPull = (id) => pulls.find((pull) => pull.pullRequestId === id);
  const items = (query) => {
    const key = `${query['versionDescriptor.version']}:${query.path}`;
    if (!blobs.has(key)) return json(404, { message: 'Item not found' });
    return text(200, blobs.get(key), 'application/octet-stream');
  };
  const refs = () => json(200, {
    value: ['main', 'feature', 'draft-work'].map((name) => ({ name: `refs/heads/${name}`, objectId: 'f'.repeat(40) })),
    count: 3,
  });
  const threadsOf = (id) => {
    if (!threadsByPr.has(id)) threadsByPr.set(id, []);
    return threadsByPr.get(id);
  };
  const commentsOf = (id) => {
    if (!workItemComments.has(id)) workItemComments.set(id, []);
    return workItemComments.get(id);
  };
  const nextPullId = () => pulls.reduce((max, pull) => Math.max(max, pull.pullRequestId), 0) + 1;

  const handleWit = (method, pathname, query, payload) => {
    const witIndex = pathname.indexOf('/_apis/wit');
    const tail = pathname.slice(witIndex + '/_apis/wit'.length);
    if (method === 'GET' && tail.toLowerCase() === '/reporting/workitemrevisions') {
      const listed = [...workItems].sort((left, right) => left.id - right.id);
      const start = Math.max(0, Number(query.continuationToken ?? 0) || 0);
      const size = Math.max(1, Math.min(Number(query.$maxPageSize ?? 2) || 2, 2));
      const wanted = typeof query.fields === 'string' ? query.fields.split(',').filter(Boolean) : null;
      const pageItems = listed.slice(start, start + size);
      const end = start + pageItems.length;
      const values = pageItems.map((item) => ({
        id: item.id,
        rev: item.rev,
        fields: wanted
          ? Object.fromEntries(Object.entries(item.fields).filter(([key]) => wanted.includes(key)))
          : { ...item.fields },
      }));
      const body = { values, isLastBatch: end >= listed.length };
      if (end < listed.length) body.nextLink = `${INSTANCE}/${PROJECT_ID}/_apis/wit/reporting/workItemRevisions?continuationToken=${end}`;
      return json(200, body);
    }
    if (method === 'POST' && tail === '/wiql') {
      const wiql = String(payload?.query ?? '');
      let list = [...workItems];
      if (wiql.includes('[System.State] NOT IN')) list = list.filter((item) => !closedWorkItemStates.has(String(item.fields['System.State']).toLowerCase()));
      else if (wiql.includes('[System.State] IN')) list = list.filter((item) => closedWorkItemStates.has(String(item.fields['System.State']).toLowerCase()));
      if (wiql.includes('[System.AssignedTo] = @Me')) list = list.filter((item) => item.fields['System.AssignedTo']?.id === ME.id);
      if (wiql.includes('[System.CreatedBy] = @Me')) list = list.filter((item) => item.fields['System.CreatedBy']?.id === ME.id);
      const titleMatch = /\[System\.Title\] CONTAINS '((?:[^']|'')*)'/.exec(wiql);
      if (titleMatch) {
        const needle = titleMatch[1].replace(/''/g, "'").toLowerCase();
        list = list.filter((item) => String(item.fields['System.Title']).toLowerCase().includes(needle));
      }
      const idMatch = /\[System\.Id\] = (\d+)/.exec(wiql);
      if (idMatch) list = list.filter((item) => item.id === Number(idMatch[1]));
      list.sort((left, right) => right.id - left.id);
      const top = Number(query.$top ?? list.length);
      return json(200, {
        queryType: 'flat',
        workItems: list.slice(0, top).map((item) => ({ id: item.id, url: `${INSTANCE}/Alpha/_apis/wit/workItems/${item.id}` })),
        columns: [{ referenceName: 'System.Id', name: 'ID' }],
      });
    }
    if (method === 'GET' && tail === '/workitems') {
      const ids = String(query.ids ?? '').split(',').map(Number).filter((id) => Number.isSafeInteger(id));
      const wanted = typeof query.fields === 'string' ? query.fields.split(',').filter(Boolean) : null;
      const value = workItems.filter((item) => ids.includes(item.id)).map((item) => {
        const fields = wanted ? Object.fromEntries(Object.entries(item.fields).filter(([key]) => wanted.includes(key))) : { ...item.fields };
        return { id: item.id, rev: item.rev, fields };
      });
      return json(200, { count: value.length, value });
    }
    if (method === 'POST' && tail === '/workitemsbatch') {
      const ids = Array.isArray(payload?.ids) ? payload.ids.map(Number) : [];
      const wanted = Array.isArray(payload?.fields) ? payload.fields : null;
      const value = workItems.filter((item) => ids.includes(item.id)).map((item) => {
        const fields = wanted ? Object.fromEntries(Object.entries(item.fields).filter(([key]) => wanted.includes(key))) : { ...item.fields };
        return { id: item.id, rev: item.rev, fields };
      });
      return json(200, { count: value.length, value });
    }
    const commentMatch = /^\/workitems\/(\d+)\/comments(?:\/(\d+))?$/i.exec(tail);
    if (commentMatch) {
      const id = Number(commentMatch[1]);
      const commentId = commentMatch[2] ? Number(commentMatch[2]) : null;
      if (!workItems.some((item) => item.id === id)) return json(404, { message: 'Work item not found' });
      const comments = commentsOf(id);
      if (method === 'GET' && commentId === null) {
        const top = Math.max(1, Number(query.$top ?? 200) || 200);
        const start = Math.max(0, Number(query.continuationToken ?? 0) || 0);
        const page = comments.slice(start, start + top);
        const body = { comments: page, count: page.length, totalCount: comments.length };
        if (start + page.length < comments.length) body.continuationToken = String(start + page.length);
        return json(200, body);
      }
      if (method === 'POST' && commentId === null) {
        state.workItemCommentSeq += 1;
        const comment = {
          id: state.workItemCommentSeq,
          text: payload?.text ?? '',
          createdBy: identity(ME),
          createdDate: '2026-12-27T15:00:00Z',
          modifiedDate: '2026-12-27T15:00:00Z',
        };
        comments.push(comment);
        return json(200, comment);
      }
      const comment = comments.find((entry) => entry.id === commentId);
      if (!comment || comment.isDeleted === true) return json(404, { message: 'Comment not found' });
      if (method === 'PATCH') {
        comment.text = payload?.text ?? comment.text;
        comment.modifiedDate = '2026-12-27T15:30:00Z';
        return json(200, comment);
      }
      if (method === 'DELETE') {
        comment.isDeleted = true;
        return json(200, comment);
      }
    }
    const workItemMatch = /^\/workitems\/(\d+)$/i.exec(tail);
    if (workItemMatch) {
      const id = Number(workItemMatch[1]);
      const item = workItems.find((entry) => entry.id === id);
      if (!item) return json(404, { message: 'Work item not found' });
      if (method === 'GET') return json(200, { id: item.id, rev: item.rev, fields: item.fields, _links: { html: { href: item.html } } });
      if (method === 'PATCH') {
        if (!Array.isArray(payload)) return json(400, { message: 'A JSON patch array is required' });
        for (const operation of payload) {
          if (operation?.op === 'add' || operation?.op === 'replace') {
            const field = String(operation.path ?? '').replace(/^\/fields\//, '');
            if (field === 'System.AssignedTo' && typeof operation.value === 'string') {
              const user = [ME, MONA, ALEX].find((entry) => entry.id === operation.value || entry.uniqueName === operation.value || entry.displayName === operation.value);
              item.fields[field] = user ? identity(user) : { id: operation.value, uniqueName: operation.value, displayName: operation.value };
            } else {
              item.fields[field] = operation.value;
            }
          }
          if (operation?.op === 'remove') {
            const field = String(operation.path ?? '').replace(/^\/fields\//, '');
            delete item.fields[field];
          }
        }
        item.rev += 1;
        return json(200, { id: item.id, rev: item.rev, fields: item.fields, _links: { html: { href: item.html } } });
      }
    }
    const statesMatch = /^\/workitemtypes\/([^/]+)\/states$/i.exec(tail);
    if (method === 'GET' && statesMatch) return json(200, { value: workItemStates, count: workItemStates.length });
    return json(404, { message: `Unhandled WIT ${method} ${tail}` });
  };

  const handle = ({ method, path, query = {}, headers = {}, body }) => {
    const auth = headers.authorization ?? '';
    const match = /^Basic (.+)$/.exec(auth);
    const credentials = match ? Buffer.from(match[1], 'base64').toString('utf8') : '';
    const password = credentials.slice(credentials.indexOf(':') + 1);
    if (match && password === 'redirect') {
      return { status: 302, headers: { location: 'https://login.microsoftonline.com/' }, body: '<html>sign in</html>' };
    }
    if (!match || password !== 'good') {
      return { status: 401, headers: { 'www-authenticate': 'Basic realm="AzureDevOps"' }, body: '' };
    }

    let pathname = path;
    if (pathname.startsWith('/DefaultCollection/')) pathname = pathname.slice('/DefaultCollection'.length);
    let payload = null;
    if (body) {
      try { payload = JSON.parse(body); } catch { payload = null; }
    }
    log.push({ method, path, query, body: payload, contentType: headers['content-type'] });

    if (method === 'GET' && (pathname === '/_apis/connectionData' || pathname === `/${PROJECT}/_apis/connectionData`)) {
      return json(200, { authenticatedUser: ME });
    }

    if (pathname.startsWith(`/${PROJECT}/_apis/wit/`) || pathname.startsWith(`/${PROJECT_ID}/_apis/wit/`)) {
      return handleWit(method, pathname, query, payload);
    }

    if (method === 'GET' && pathname === `/${PROJECT}/_apis/policy/evaluations`) {
      const match = /^vstfs:\/\/\/CodeReview\/CodeReviewId\/[^/]+\/(\d+)$/.exec(String(query.artifactId ?? ''));
      const list = state.policyEvaluationsByPr.get(match ? Number(match[1]) : 0) ?? [];
      return json(200, { value: list, count: list.length });
    }

    if (method === 'GET' && pathname === `/${PROJECT}/_apis/build/builds`) {
      const branch = query.branchName;
      const timeOf = (build) => Date.parse(build.startTime ?? build.queueTime ?? '') || 0;
      let list = builds.filter((build) => !branch || build.sourceBranch === branch);
      if (Number(query.maxBuildsPerDefinition ?? 0) > 0) {
        const newest = new Map();
        for (const build of list) {
          const key = String(build.definition?.id ?? build.definition?.name ?? build.id);
          const previous = newest.get(key);
          if (!previous || timeOf(build) > timeOf(previous) || (timeOf(build) === timeOf(previous) && Number(build.id) > Number(previous.id))) {
            newest.set(key, build);
          }
        }
        list = [...newest.values()];
      }
      list = [...list].sort((left, right) => timeOf(right) - timeOf(left) || Number(right.id) - Number(left.id)).slice(0, Number(query.$top ?? 30));
      return json(200, { value: list, count: list.length });
    }

    if (method === 'GET' && pathname === `/_apis/projects/${PROJECT_ID}/teams`) {
      return json(200, { value: teams.map(({ id, name }) => ({ id, name })), count: teams.length });
    }
    const teamMembers = new RegExp(`^/_apis/projects/${PROJECT_ID}/teams/([^/]+)/members$`).exec(pathname);
    if (method === 'GET' && teamMembers) {
      const team = teams.find((entry) => entry.id === teamMembers[1]);
      if (!team) return json(404, { message: 'Team not found' });
      return json(200, { value: team.members.map((user) => ({ identity: identity(user) })), count: team.members.length });
    }

    const base = `/${PROJECT}/_apis/git/repositories/${REPO}`;
    if (!pathname.startsWith(base) && !pathname.startsWith(`/${PROJECT}/_apis/git/repositories/${REPO_ID}`)) {
      return json(404, { message: 'Not found' });
    }
    const rest = pathname.slice(pathname.indexOf('/git/repositories/') + '/git/repositories/'.length);
    const slash = rest.indexOf('/');
    const repoPart = slash < 0 ? rest : rest.slice(0, slash);
    const tail = slash < 0 ? '' : rest.slice(slash);
    if (repoPart !== REPO && repoPart !== REPO_ID && repoPart !== encodeURIComponent(REPO)) return json(404, { message: 'Repository not found' });

    if (method === 'GET' && tail === '') return json(200, REPO_JSON);
    if (method === 'GET' && tail === '/items') return items(query);
    if (method === 'GET' && tail === '/refs') return refs();

    if (method === 'GET' && tail === '/pullrequests') {
      const status = query['searchCriteria.status'] ?? 'active';
      const creatorId = query['searchCriteria.creatorId'];
      const reviewerId = query['searchCriteria.reviewerId'];
      const sourceRefName = query['searchCriteria.sourceRefName'];
      const skip = Number(query.$skip ?? 0);
      const top = Number(query.$top ?? 100);
      let list = [...pulls].sort((left, right) => right.pullRequestId - left.pullRequestId);
      if (['active', 'completed', 'abandoned'].includes(status)) list = list.filter((pull) => pull.status === status);
      if (creatorId) list = list.filter((pull) => pull.createdBy?.id === creatorId);
      if (reviewerId) list = list.filter((pull) => (pull.reviewers ?? []).some((reviewer) => reviewer.id === reviewerId));
      if (sourceRefName) list = list.filter((pull) => (pull.sourceRefName ?? '').toLowerCase() === sourceRefName.toLowerCase());
      // ADO's list response cuts descriptions at 400 characters; the single PR read keeps the full text.
      const page = list.slice(skip, skip + top).map((pull) => (
        typeof pull.description === 'string' ? { ...pull, description: pull.description.slice(0, 400) } : pull
      ));
      return json(200, { value: page, count: page.length });
    }

    if (method === 'POST' && tail === '/pullrequests') {
      const duplicate = pulls.find((pull) => pull.status === 'active' && pull.sourceRefName === payload?.sourceRefName && pull.targetRefName === payload?.targetRefName);
      if (duplicate) return json(409, { message: 'TF401179: An active pull request for the source and target branch already exists.' });
      const created = {
        pullRequestId: nextPullId(),
        title: payload?.title ?? '',
        description: payload?.description ?? '',
        status: 'active',
        isDraft: payload?.isDraft === true,
        sourceRefName: payload?.sourceRefName,
        targetRefName: payload?.targetRefName,
        mergeStatus: 'succeeded',
        createdBy: identity(ME),
        creationDate: '2026-12-27T10:00:00Z',
        lastMergeSourceCommit: { commitId: HEAD_SHA },
        lastMergeTargetCommit: { commitId: BASE_SHA },
        reviewers: [],
        labels: [],
      };
      pulls.push(created);
      return json(200, created);
    }

    const prMatch = /^\/pullrequests\/(\d+)(\/.*)?$/.exec(tail);
    if (!prMatch) return json(404, { message: 'Not found' });
    const prId = Number(prMatch[1]);
    const sub = prMatch[2] ?? '';
    const pull = findPull(prId);
    if (!pull) return json(404, { message: 'Pull request not found' });

    if (method === 'GET' && sub === '') return json(200, pull);

    if (method === 'PATCH' && sub === '') {
      if (payload?.status === 'completed') {
        const expected = payload.lastMergeSourceCommit?.commitId;
        if (!expected || expected !== pull.lastMergeSourceCommit?.commitId) {
          return json(400, { message: 'TF401192: The source branch has new changes since this merge was evaluated.' });
        }
        pull.status = 'completed';
        pull.closedDate = '2026-12-27T12:00:00Z';
        state.completion = payload;
        return json(200, pull);
      }
      if (payload?.status === 'abandoned' || payload?.status === 'active') pull.status = payload.status;
      if (typeof payload?.title === 'string') pull.title = payload.title;
      if (typeof payload?.description === 'string') pull.description = payload.description;
      if (typeof payload?.targetRefName === 'string') pull.targetRefName = payload.targetRefName;
      if (typeof payload?.isDraft === 'boolean') pull.isDraft = payload.isDraft;
      return json(200, pull);
    }

    const labelsMatch = /^\/labels(?:\/(.+))?$/.exec(sub);
    if (labelsMatch) {
      const labelArg = labelsMatch[1] ? decodeURIComponent(labelsMatch[1]) : '';
      const labels = pull.labels ?? (pull.labels = []);
      if (method === 'GET' && !labelArg) return json(200, { value: labels, count: labels.length });
      if (method === 'POST' && !labelArg) {
        const name = String(payload?.name ?? '').trim();
        if (!name) return json(400, { message: 'Label name is required' });
        let label = labels.find((entry) => entry.name === name);
        if (!label) {
          state.commentSeq += 1;
          label = { id: `label-${state.commentSeq}`, name, active: true };
          labels.push(label);
        }
        return json(200, label);
      }
      if (method === 'DELETE' && labelArg) {
        const index = labels.findIndex((entry) => entry.id === labelArg || entry.name === labelArg);
        if (index < 0) return json(404, { message: 'Label not found' });
        labels.splice(index, 1);
        return { status: 204, headers: {}, body: '' };
      }
    }

    if (method === 'GET' && sub === '/statuses') {
      const list = prId === 1 ? prStatuses() : [];
      return json(200, { value: list, count: list.length });
    }

    if (method === 'GET' && sub === '/iterations') {
      return json(200, { value: prId === 1 ? iterations : [] });
    }
    if (method === 'GET' && /^\/iterations\/\d+\/changes$/.test(sub)) {
      const all = prId === 1 ? changes : [];
      const pageSize = state.changePageSize;
      if (!pageSize) return json(200, { changeEntries: all });
      const skip = Math.max(0, Number(query.$skip ?? 0) || 0);
      const top = Math.max(1, Math.min(Number(query.$top ?? pageSize) || pageSize, pageSize));
      const page = all.slice(skip, skip + top);
      const end = skip + page.length;
      const body = { changeEntries: page };
      if (end < all.length) {
        body.nextSkip = end;
        body.nextTop = top;
      }
      return json(200, body);
    }
    if (method === 'GET' && sub === '/threads') {
      return json(200, { value: threadsOf(prId) });
    }
    if (method === 'POST' && sub === '/threads') {
      const threads = threadsOf(prId);
      const nextId = threads.reduce((max, thread) => Math.max(max, thread.id), 0) + 1;
      const content = payload?.comments?.[0]?.content ?? '';
      const commentType = payload?.comments?.[0]?.commentType === 1 ? 'text' : (payload?.comments?.[0]?.commentType ?? 'text');
      const thread = {
        id: nextId,
        status: payload?.status ?? 'active',
        comments: [{ id: 1, parentCommentId: 0, author: identity(ME), content, commentType, publishedDate: '2026-12-27T10:00:00Z' }],
      };
      if (payload?.threadContext) thread.threadContext = payload.threadContext;
      threads.push(thread);
      return json(200, thread);
    }
    const threadMatch = /^\/threads\/(\d+)(\/comments(?:\/(\d+))?)?$/.exec(sub);
    if (threadMatch) {
      const thread = threadsOf(prId).find((entry) => entry.id === Number(threadMatch[1]));
      if (!thread) return json(404, { message: 'Thread not found' });
      const commentsPart = threadMatch[2];
      const commentId = threadMatch[3] ? Number(threadMatch[3]) : null;
      if (method === 'PATCH' && !commentsPart) {
        thread.status = payload?.status ?? thread.status;
        return json(200, thread);
      }
      if (method === 'POST' && commentsPart && commentId === null) {
        const nextId = thread.comments.reduce((max, comment) => Math.max(max, comment.id), 0) + 1;
        const comment = {
          id: nextId,
          parentCommentId: payload?.parentCommentId ?? 0,
          author: identity(ME),
          content: payload?.content ?? '',
          commentType: payload?.commentType === 1 ? 'text' : (payload?.commentType ?? 'text'),
          publishedDate: '2026-12-27T10:30:00Z',
        };
        thread.comments.push(comment);
        return json(200, comment);
      }
      if (commentsPart && commentId !== null) {
        const comment = thread.comments.find((entry) => entry.id === commentId);
        if (!comment) return json(404, { message: 'Comment not found' });
        if (method === 'PATCH') {
          comment.content = payload?.content ?? comment.content;
          comment.lastUpdatedDate = '2026-12-27T11:00:00Z';
          return json(200, comment);
        }
        if (method === 'DELETE') {
          comment.isDeleted = true;
          return json(200, comment);
        }
      }
    }
    const voteMatch = /^\/reviewers\/([^/]+)$/.exec(sub);
    if ((method === 'PUT' || method === 'DELETE') && voteMatch) {
      const userId = decodeURIComponent(voteMatch[1]);
      const reviewers = pull.reviewers ?? (pull.reviewers = []);
      const index = reviewers.findIndex((entry) => entry.id === userId);
      if (method === 'DELETE') {
        if (index < 0) return json(404, { message: 'Reviewer not found' });
        const [removed] = reviewers.splice(index, 1);
        return json(200, removed);
      }
      const baseUser = [ME, MONA, ALEX].find((user) => user.id === userId);
      if (!baseUser) return json(404, { message: 'Reviewer not found' });
      let reviewer = index >= 0 ? reviewers[index] : null;
      if (!reviewer) {
        reviewer = vote(baseUser, 0);
        reviewers.push(reviewer);
      }
      reviewer.vote = Number(payload?.vote) || 0;
      return json(200, reviewer);
    }
    if (method === 'GET' && sub === '/commits') {
      const all = state.commitsByPr.get(prId) ?? (prId === 1
        ? [{ commitId: HEAD_SHA, comment: 'Change line two\n\nDetails in body', author: { name: 'Jane Doe', email: 'jane@example.com', date: '2026-12-01T10:05:00Z' } }]
        : []);
      const top = Math.max(1, Number(query.$top ?? 100) || 100);
      const skip = Math.max(0, Number(query.$skip ?? 0) || 0);
      const page = all.slice(skip, skip + top);
      return json(200, { value: page, count: page.length });
    }
    return json(404, { message: `Unhandled ${method} ${tail}` });
  };

  return { handle, state };
};
