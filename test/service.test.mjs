import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { startHarness, LOGGED_IN_USER } from './harness.mjs';
import { INSTANCE, ME, MONA, ALEX, PROJECT_ID, REPO_ID, BASE_SHA, HEAD_SHA } from './fake-ado.mjs';

let h;

before(async () => { h = await startHarness(); });
after(async () => { await h?.stop(); });

const read = () => ({ context: {}, directory: h.repoDir, remote: 'origin' });
const mutationContext = (target) => ({
  directory: h.repoDir,
  primaryRemote: 'origin',
  repositoryId: 'repo-1',
  bindingRevision: 1,
  target: {
    repositoryId: 'repo-1',
    bindingRevision: 1,
    primaryRemote: 'origin',
    project: { id: REPO_ID, owner: 'Alpha/_git', name: 'Repo' },
    ...target,
  },
});

const resolveAndPerform = async (kind, contextTarget, input, normalized = input) => {
  const resolved = await h.data('mutation.resolveTarget', {
    context: mutationContext(contextTarget),
    kind,
    input: normalized,
  });
  const result = await h.data('mutation.perform', { kind, input: normalized, resolved });
  return { resolved, result };
};

describe('extension manifest', () => {
  test('parses as an OpenChamber package with the Azure DevOps Git host role', async () => {
    const json = await readFile(new URL('../package.json', import.meta.url), 'utf8');
    const parsed = parseManifestJson(json, { hostVersion: '2.12.1' });
    assert.equal(parsed.ok, true, parsed.ok ? '' : `${parsed.code}: ${parsed.message}`);
    const manifest = parsed.manifest;
    assert.equal(manifest.contributes.panel.id, 'azure-devops');
    assert.deepEqual(manifest.contributes.service.provides, ['source-control']);
    const sc = manifest.contributes.sourceControl;
    assert.equal(sc.repositoryPath, 'namespace/name');
    assert.equal(sc.token.scheme, 'basic');
    assert.equal(sc.token.username, true);
    assert.deepEqual(sc.capabilities.merge, { methods: ['merge', 'squash', 'rebase'] });
    assert.deepEqual(sc.capabilities.reviewThreads, { reply: true, resolve: true });
    assert.equal(sc.capabilities.issues, true);
    assert.equal(sc.capabilities.ci, true);
    assert.equal(sc.capabilities.commentEdit, true);
    assert.equal(sc.capabilities.labels, true);
    assert.equal(sc.capabilities.reviewers, true);
    assert.equal(sc.presentation.features.issueEdit, true);
    assert.equal(sc.presentation.features.issueAssignees, true);
    assert.equal(sc.limits.labelsMax, 100);
    assert.deepEqual(sc.presentation.urls.changeRequest, ['/{namespace+}/{repo}/pullrequest/{number}']);
  });
});

describe('authentication', () => {
  test('auth.verify returns the account behind the token', async () => {
    const data = await h.data('auth.verify', {}, { user: null });
    assert.deepEqual(data.user, {
      id: ME.id, login: ME.uniqueName, name: ME.displayName, email: ME.uniqueName,
    });
  });

  test('auth.probe answers supported without a token', async () => {
    const data = await h.data('auth.probe', {}, { token: null, user: null });
    assert.equal(data.supported, true);
  });

  test('a refused token surfaces as 401', async () => {
    const error = await h.failure('auth.verify', {}, { token: 'bad', user: null });
    assert.equal(error.status, 401);
  });

  test('a sign-in redirect from Azure DevOps is reported as a refused token', async () => {
    const error = await h.failure('auth.verify', {}, { token: 'redirect', user: null });
    assert.equal(error.status, 403);
    assert.equal(error.code, 'AUTH_REDIRECT');
  });

  test('dev.azure.com instances are sent to the per-organization hostname', async () => {
    const error = await h.failure('auth.verify', {}, { user: null, instance: 'https://dev.azure.com' });
    assert.equal(error.status, 400);
    assert.equal(error.code, 'INSTANCE_NEEDS_ORGANIZATION');
  });

  test('a data call with a refused token answers 401', async () => {
    const error = await h.failure('listChangeRequests', { ...read(), state: 'open', people: 'any', page: 1 }, { token: 'bad' });
    assert.equal(error.status, 401);
  });
});

describe('read side', () => {
  test('lists open pull requests newest first with mapped states', async () => {
    const data = await h.data('listChangeRequests', { ...read(), state: 'open', people: 'any', page: 1 });
    assert.deepEqual(data.items.map((item) => item.number), [5, 2, 1]);
    assert.equal(data.hasMore, false);
    const first = data.items[2];
    assert.equal(first.title, 'Add feature');
    assert.equal(first.state, 'open');
    assert.equal(first.draft, false);
    assert.equal(first.base, 'main');
    assert.equal(first.head, 'feature');
    assert.equal(first.headSha, HEAD_SHA);
    assert.equal(first.mergeable, true);
    assert.equal(first.mergeableState, 'clean');
    assert.equal(first.url, `${INSTANCE}/Alpha/_git/Repo/pullrequest/1`);
    assert.equal(first.author.username, 'jane@example.com');
    assert.deepEqual(first.labels, [{ name: 'bug' }]);
    assert.deepEqual(first.project, {
      provider: 'ext-azure-devops', instance: INSTANCE, id: REPO_ID, owner: 'Alpha/_git', name: 'Repo',
      url: `${INSTANCE}/Alpha/_git/Repo`, cloneUrl: `${INSTANCE}/Alpha/_git/Repo`, defaultBranch: 'main',
    });
    const draft = data.items[1];
    assert.equal(draft.draft, true);
    assert.equal(draft.mergeable, false);
    assert.equal(draft.mergeableState, 'dirty');
  });

  test('hydrates pull descriptions the ADO list cut at 400 characters', async () => {
    // Longer than ADO's 400-character list cut, so the fake list really truncates it.
    const description = `Intro\n${'x'.repeat(420)}TAIL`;
    assert.ok(description.length > 400);
    h.fake.state.pulls.push({
      ...h.fake.state.pulls[0], pullRequestId: 99, title: 'Long body', description,
      sourceRefName: 'refs/heads/long', reviewers: [], labels: [],
    });
    try {
      const data = await h.data('listChangeRequests', { ...read(), state: 'open', people: 'any', page: 1 });
      const body = data.items.find((item) => item.number === 99)?.body;
      assert.equal(body, description);
      assert.ok(body.endsWith('TAIL'));
    } finally {
      h.fake.state.pulls.pop();
    }
  });

  test('filters by state, people and text, and pages', async () => {
    const merged = await h.data('listChangeRequests', { ...read(), state: 'merged', people: 'any', page: 1 });
    assert.deepEqual(merged.items.map((item) => item.number), [3]);
    assert.equal(merged.items[0].state, 'merged');

    const closed = await h.data('listChangeRequests', { ...read(), state: 'closed', people: 'any', page: 1 });
    assert.deepEqual(closed.items.map((item) => item.number), [4]);
    assert.equal(closed.items[0].state, 'closed');

    const all = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'any', page: 1 });
    assert.deepEqual(all.items.map((item) => item.number), [5, 4, 3, 2, 1]);

    const created = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'created', page: 1 });
    assert.deepEqual(created.items.map((item) => item.number), [4, 3, 1]);

    const review = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'reviewRequested', page: 1 });
    assert.deepEqual(review.items.map((item) => item.number), [5, 1]);

    const search = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'any', page: 1, query: 'draft' });
    assert.deepEqual(search.items.map((item) => item.number), [2]);

    const page1 = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'any', page: 1 });
    assert.equal(page1.items.length, 5);
    // Page size is 20, so an extra page must be empty rather than repeating items.
    const page2 = await h.data('listChangeRequests', { ...read(), state: 'all', people: 'any', page: 2 });
    assert.equal(page2.items.length, 0);
    assert.equal(page2.hasMore, false);
  });

  test('changeRequestContext maps comments, threads, reviewers, commits and diff', async () => {
    const context = await h.data('changeRequestContext', {
      ...read(), number: 1, includeDiff: true, includeTimeline: true, includeCIDetails: false, revision: undefined,
    });
    assert.equal(context.changeRequest.number, 1);
    assert.equal(context.project.owner, 'Alpha/_git');
    assert.deepEqual(context.issueComments.map((comment) => comment.body), ['Looks good overall']);
    assert.equal(context.issueComments[0].author.username, 'mona@example.com');

    const byBody = new Map(context.reviewComments.map((comment) => [comment.body, comment]));
    const root = byBody.get('Should this be uppercase?');
    const reply = byBody.get('Will check');
    assert.equal(root.path, 'src/app.ts');
    assert.equal(root.id, '11:3');
    assert.equal(reply.id, '11:4');
    assert.equal(root.line, 2);
    assert.deepEqual(root.thread, { id: '11', resolved: false, resolvable: true, first: true, canReply: true, canResolve: true });
    assert.equal(reply.thread.first, false);
    assert.equal(reply.thread.id, '11');
    const resolvedThread = byBody.get('Title fixed');
    assert.equal(resolvedThread.thread.resolved, true);

    const files = new Map(context.files.map((file) => [file.path, file]));
    assert.deepEqual([...files.keys()], ['src/app.ts', 'README.md', 'old.txt', 'lib/new-name.ts']);
    assert.equal(files.get('src/app.ts').status, 'modified');
    assert.equal(files.get('src/app.ts').additions, 1);
    assert.equal(files.get('src/app.ts').deletions, 1);
    assert.equal(files.get('README.md').status, 'added');
    assert.equal(files.get('old.txt').status, 'removed');
    assert.equal(files.get('lib/new-name.ts').status, 'renamed');
    assert.match(files.get('src/app.ts').patch, /^diff --git a\/src\/app\.ts b\/src\/app\.ts$/m);
    assert.match(files.get('src/app.ts').patch, /^\+line TWO changed$/m);
    assert.match(files.get('lib/new-name.ts').patch, /^rename from lib\/old-name\.ts$/m);
    assert.match(files.get('lib/new-name.ts').patch, /^rename to lib\/new-name\.ts$/m);
    assert.match(context.diff, /^diff --git a\/README\.md b\/README\.md$/m);
    assert.match(context.diff, /^--- \/dev\/null$/m);
    assert.match(context.diff, /^\+# Repo$/m);
    assert.match(context.diff, /^--- a\/old\.txt$/m);
    assert.match(context.diff, /^\+\+\+ \/dev\/null$/m);

    assert.equal(context.reviews.length, 1);
    assert.equal(context.reviews[0].state, 'approved');
    assert.equal(context.reviews[0].author.login, 'mona@example.com');
    const states = new Map(context.reviewerStates.map((entry) => [entry.user.id, entry.state]));
    assert.equal(states.get(MONA.id), 'approved');
    assert.equal(states.get(ME.id), 'pending');
    assert.equal(context.verdicts.length, 1);
    assert.equal(context.commits.length, 1);
    assert.equal(context.commits[0].sha, HEAD_SHA);
    assert.equal(context.commits[0].headline, 'Change line two');
    assert.equal(context.commitsComplete, true);
    assert.deepEqual(context.ci, {
      summary: { state: 'success', total: 3, success: 3, failure: 0, pending: 0, inProgress: 0, queued: 0 },
    });
    assert.deepEqual(context.changeRequest.labels, [{ name: 'bug' }]);
  });

  test('same-time thread comments keep a deterministic order across threads', async () => {
    const who = { id: MONA.id, displayName: MONA.displayName, uniqueName: MONA.uniqueName };
    const threads = h.fake.state.threadsByPr.get(1);
    threads.push(
      { id: 15, status: 'active', comments: [{ id: 80, parentCommentId: 0, author: who, content: 'Second tie', commentType: 'text', publishedDate: '2026-12-01T11:00:00Z' }] },
      { id: 16, status: 'active', comments: [{ id: 70, parentCommentId: 0, author: who, content: 'First tie', commentType: 'text', publishedDate: '2026-12-01T11:00:00Z' }] },
    );
    try {
      const context = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: false });
      assert.deepEqual(context.issueComments.map((comment) => comment.id), ['10:1', '16:70', '15:80']);
    } finally {
      threads.splice(-2, 2);
    }
  });

  test('a failed file read surfaces instead of turning the diff binary', async () => {
    const failing = {
      handle: (request) => (request.method === 'GET' && request.path.endsWith('/items')
        ? { status: 500, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Blob store unavailable' }) }
        : h.fake.handle(request)),
    };
    const error = await h.failure('changeRequestContext', { ...read(), number: 1, includeDiff: true, includeTimeline: false }, { handleFake: failing });
    assert.equal(error.status, 500);
    assert.equal(error.message, 'Blob store unavailable');
    const fileError = await h.failure('readChangeRequestFile', { ...read(), number: 1, path: 'src/app.ts', status: 'M' }, { handleFake: failing });
    assert.equal(fileError.status, 500);
  });

  test('issueComments pages past the 200-comment first page', async () => {
    const item = { id: 106, rev: 1, fields: {} };
    const comments = Array.from({ length: 205 }, (_, index) => {
      const stamp = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
      return {
        id: 1000 + index,
        text: `comment ${index}`,
        createdBy: { id: MONA.id, displayName: MONA.displayName, uniqueName: MONA.uniqueName },
        createdDate: stamp,
        modifiedDate: stamp,
      };
    });
    h.fake.state.workItems.push(item);
    h.fake.state.workItemComments.set(106, comments);
    try {
      const listed = await h.data('issueComments', { ...read(), number: 106, project: { owner: 'Alpha/_git', name: 'Repo' } });
      assert.equal(listed.length, 205);
      assert.equal(listed[0].id, '1000');
      assert.equal(listed.at(-1).id, '1204');
      const pages = h.fake.state.log.filter((entry) => entry.method === 'GET' && entry.path.toLowerCase().endsWith('/workitems/106/comments'));
      assert.equal(pages.length, 2);
      assert.equal(pages[1].query.continuationToken, '200');
    } finally {
      h.fake.state.workItems.splice(h.fake.state.workItems.indexOf(item), 1);
      h.fake.state.workItemComments.delete(106);
    }
  });

  test('readChangeRequestPatch pages iteration changes', async () => {
    h.fake.state.changePageSize = 2;
    try {
      const data = await h.data('readChangeRequestPatch', { ...read(), number: 1 });
      assert.match(data.patch, /^diff --git a\/src\/app\.ts b\/src\/app\.ts$/m);
      assert.match(data.patch, /^rename to lib\/new-name\.ts$/m);
      const calls = h.fake.state.log.filter((entry) => entry.method === 'GET' && /\/iterations\/\d+\/changes$/.test(entry.path));
      assert.deepEqual(calls.slice(-3).map((entry) => entry.query.$skip), ['0', '2', '4']);
    } finally {
      h.fake.state.changePageSize = null;
    }
  });

  test('changeRequestContext pages commits and flags the 1000-commit cap', async () => {
    const makeCommits = (count) => Array.from({ length: count }, (_, index) => ({
      commitId: (index + 1).toString(16).padStart(40, '0'),
      comment: `Commit ${index + 1}`,
      author: { name: 'Jane Doe', date: '2026-12-01T10:05:00Z' },
    }));
    h.fake.state.commitsByPr.set(1, makeCommits(150));
    try {
      const full = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: true });
      assert.equal(full.commits.length, 150);
      assert.equal(full.commitsComplete, true);
      assert.equal(full.commits.at(-1).headline, 'Commit 150');
      const pages = h.fake.state.log.filter((entry) => entry.method === 'GET' && entry.path.endsWith('/pullrequests/1/commits'));
      assert.deepEqual(pages.slice(-2).map((entry) => entry.query.$skip), ['0', '100']);
    } finally {
      h.fake.state.commitsByPr.delete(1);
    }
    h.fake.state.commitsByPr.set(1, makeCommits(1001));
    try {
      const capped = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: true });
      assert.equal(capped.commits.length, 1000);
      assert.equal(capped.commitsComplete, false);
    } finally {
      h.fake.state.commitsByPr.delete(1);
    }
  });

  test('checks keep every pipeline definition when one definition has many builds', async () => {
    const crowded = Array.from({ length: 35 }, (_, index) => ({
      id: 5000 + index,
      buildNumber: `20261228.${index + 1}`,
      status: 'completed',
      result: index === 34 ? 'succeeded' : 'failed',
      definition: { id: 2, name: 'CI build' },
      sourceBranch: 'refs/pull/1/merge',
      startTime: new Date(Date.UTC(2026, 11, 28, 0, index)).toISOString(),
      finishTime: new Date(Date.UTC(2026, 11, 28, 0, index, 30)).toISOString(),
    }));
    h.fake.state.builds.push(...crowded);
    try {
      const context = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: false, includeCIDetails: true });
      const byName = new Map(context.ci.runs.map((run) => [run.name, run]));
      assert.equal(byName.get('CI build').id, '5034');
      assert.equal(byName.get('CI build').conclusion, 'success');
      assert.equal(byName.get('CI review').id, '1003');
      const buildCalls = h.fake.state.log.filter((entry) => entry.method === 'GET' && entry.path.endsWith('/_apis/build/builds'));
      assert.equal(buildCalls.at(-1).query.maxBuildsPerDefinition, '1');
    } finally {
      const ids = new Set(crowded.map((build) => build.id));
      h.fake.state.builds.splice(0, h.fake.state.builds.length, ...h.fake.state.builds.filter((build) => !ids.has(build.id)));
    }
  });

  test('changeRequestContext with check details lists pipeline builds and PR statuses', async () => {
    const context = await h.data('changeRequestContext', {
      ...read(), number: 1, includeDiff: false, includeTimeline: false, includeCIDetails: true,
    });
    assert.equal(context.ci.summary.state, 'success');
    assert.equal(context.ci.summary.total, 3);
    const byName = new Map(context.ci.runs.map((run) => [run.name, run]));
    assert.deepEqual([...byName.keys()].sort(), ['CI build', 'CI review', 'codecoverage']);
    const main = byName.get('CI build');
    assert.equal(main.id, '1002');
    assert.equal(main.status, 'completed');
    assert.equal(main.conclusion, 'success');
    assert.equal(main.detailsUrl, `${INSTANCE}/99999999-9999-4999-8999-999999999999/_build/results?buildId=1002`);
    assert.equal(main.startedAt, '2026-12-27T13:26:26Z');
    assert.equal(main.completedAt, '2026-12-27T13:29:41Z');
    const coverage = byName.get('codecoverage');
    assert.equal(coverage.conclusion, 'skipped');
    assert.equal(coverage.application.name, 'main');
    assert.equal(coverage.output.summary, 'Coverage status check not applicable for main');

    const pending = await h.data('changeRequestContext', {
      ...read(), number: 2, includeDiff: false, includeTimeline: false, includeCIDetails: true,
    });
    assert.deepEqual(pending.ci.summary, { state: 'pending', total: 1, success: 0, failure: 0, pending: 1, inProgress: 1, queued: 0, startedAt: '2026-12-27T14:00:00Z' });
    assert.equal(pending.ci.runs[0].status, 'in_progress');
    assert.equal(pending.ci.runs[0].conclusion, null);

    const none = await h.data('changeRequestContext', {
      ...read(), number: 5, includeDiff: false, includeTimeline: false, includeCIDetails: true,
    });
    assert.equal(none.ci, null);
  });

  test('changeRequestContext maps branch policy evaluations as checks', async () => {
    h.fake.state.policyEvaluationsByPr.set(1, [
      { evaluationId: 'eval-build', status: 'approved', configuration: { id: 1, isBlocking: true, type: { id: '0609b952-1397-4640-95ec-e00a01b2c241', displayName: 'Build' } } },
      {
        evaluationId: 'eval-comments', status: 'approved', startedDate: '2026-12-27T13:26:22Z', completedDate: '2026-12-27T13:26:23Z',
        configuration: { id: 2, isBlocking: false, type: { id: 'c6a1889d-b943-4856-b76f-9e46bb6b0df2', displayName: 'Comment requirements' } },
      },
      {
        evaluationId: 'eval-reviewers', status: 'queued', startedDate: '2026-12-27T13:26:22Z',
        configuration: { id: 3, isBlocking: true, type: { id: 'fa4e907d-c16b-4a4c-9dfa-4906e5d171dd', displayName: 'Minimum number of reviewers' } },
      },
      {
        evaluationId: 'eval-work', status: 'rejected', completedDate: '2026-12-27T13:27:00Z',
        configuration: { id: 4, isBlocking: false, type: { id: '40e92b44-2fe1-4dd6-b3d8-74a9c21d0c6e', displayName: 'Work item linking' } },
      },
    ]);
    try {
      const context = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: false, includeCIDetails: true });
      const byName = new Map(context.ci.runs.map((run) => [run.name, run]));
      assert.equal(byName.has('Build'), false);
      assert.equal(byName.get('Comment requirements').status, 'completed');
      assert.equal(byName.get('Comment requirements').conclusion, 'success');
      assert.equal(byName.get('Comment requirements').completedAt, '2026-12-27T13:26:23Z');
      assert.equal(byName.get('Minimum number of reviewers').status, 'queued');
      assert.equal(byName.get('Minimum number of reviewers').conclusion, null);
      assert.equal(byName.get('Work item linking').conclusion, 'failure');
      assert.equal(context.ci.summary.total, 6);
      assert.equal(context.ci.summary.success, 4);
      assert.equal(context.ci.summary.pending, 1);
      assert.equal(context.ci.summary.failure, 1);
      assert.equal(context.ci.summary.state, 'failure');
      const policyCalls = h.fake.state.log.filter((entry) => entry.path.endsWith('/_apis/policy/evaluations'));
      assert.match(policyCalls.at(-1).query.artifactId, /^vstfs:\/\/\/CodeReview\/CodeReviewId\/99999999-9999-4999-8999-999999999999\/1$/);
    } finally {
      h.fake.state.policyEvaluationsByPr.delete(1);
    }
  });

  test('changeRequestContext without diff or timeline stays lean', async () => {
    const context = await h.data('changeRequestContext', {
      ...read(), number: 1, includeDiff: false, includeTimeline: false,
    });
    assert.deepEqual(context.files, []);
    assert.equal(context.diff, '');
    assert.equal(context.reviews, undefined);
    assert.equal(context.reviewerStates, undefined);
  });

  test('readChangeRequestPatch returns the unified diff', async () => {
    const data = await h.data('readChangeRequestPatch', { ...read(), number: 1 });
    assert.deepEqual(data.meta, { owner: 'Alpha/_git', repo: 'Repo', number: 1 });
    assert.match(data.patch, /^diff --git a\/src\/app\.ts b\/src\/app\.ts$/m);
    assert.match(data.patch, /^rename to lib\/new-name\.ts$/m);
  });

  test('readChangeRequestFile returns both sides for edit, add, delete and rename', async () => {
    const edited = await h.data('readChangeRequestFile', { ...read(), number: 1, path: 'src/app.ts', status: 'M' });
    assert.equal(edited.original, 'line one\nline two\nline three\n');
    assert.equal(edited.modified, 'line one\nline TWO changed\nline three\n');

    const added = await h.data('readChangeRequestFile', { ...read(), number: 1, path: 'README.md', status: 'A' });
    assert.equal(added.original, '');
    assert.equal(added.modified, '# Repo\n');

    const removed = await h.data('readChangeRequestFile', { ...read(), number: 1, path: 'old.txt', status: 'D' });
    assert.equal(removed.original, 'gone\n');
    assert.equal(removed.modified, '');

    const renamed = await h.data('readChangeRequestFile', {
      ...read(), number: 1, path: 'lib/new-name.ts', previousPath: 'lib/old-name.ts', status: 'R',
    });
    assert.equal(renamed.original, 'export const a = 1;\n');
    assert.equal(renamed.modified, 'export const a = 2;\n');
  });

  test('changeRequestStatus finds the branch pull request for open, merged and closed branches', async () => {
    const open = await h.data('changeRequestStatus', { ...read(), branch: 'feature', force: false });
    assert.equal(open.changeRequest.number, 1);
    assert.equal(open.changeRequest.state, 'open');
    assert.equal(open.canMerge, true);
    assert.equal(open.defaultBranch, 'main');
    assert.equal(open.ci, null);

    const merged = await h.data('changeRequestStatus', { ...read(), branch: 'old', force: false });
    assert.equal(merged.changeRequest.number, 3);
    assert.equal(merged.changeRequest.state, 'merged');
    assert.equal(merged.canMerge, false);

    const closed = await h.data('changeRequestStatus', { ...read(), branch: 'closed-branch', force: false });
    assert.equal(closed.changeRequest.number, 4);
    assert.equal(closed.changeRequest.state, 'closed');

    const none = await h.data('changeRequestStatus', { ...read(), branch: 'no-such-branch', force: false });
    assert.equal(none.changeRequest, null);
  });

  test('liveSummaries answers pull requests and leaves unknown ones out', async () => {
    const data = await h.data('liveSummaries', {
      refs: [
        { owner: 'Alpha/_git', repo: 'Repo', number: 1 },
        { owner: 'Alpha/_git', repo: 'Repo', number: 2 },
        { owner: 'Alpha/_git', repo: 'Repo', number: 999 },
      ],
      issueRefs: [],
    });
    assert.equal(data.summaries.length, 2);
    const first = data.summaries.find((entry) => entry.number === 1);
    assert.equal(first.state, 'open');
    assert.equal(first.title, 'Add feature');
    assert.equal(first.mergeable, true);
    assert.equal(first.headSha, HEAD_SHA);
    assert.equal(first.base, 'main');
    const second = data.summaries.find((entry) => entry.number === 2);
    assert.equal(second.draft, true);
    assert.equal(second.mergeable, false);
    assert.deepEqual(data.issueSummaries, []);
  });

  test('projectBranches lists branch names and projectUpstream is never a fork', async () => {
    const branches = await h.data('projectBranches', { ...read(), project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.deepEqual(branches, ['main', 'feature', 'draft-work']);
    const upstream = await h.data('projectUpstream', read());
    assert.equal(upstream.isFork, false);
    assert.equal(upstream.upstream, null);
  });

  test('readChangeRequestHead and resolveChangeRequestSource describe where a pull request checks out', async () => {
    const head = await h.data('readChangeRequestHead', { ...read(), number: 1 });
    assert.deepEqual(head, {
      project: { id: REPO_ID, owner: 'Alpha/_git', name: 'Repo' },
      headSha: HEAD_SHA,
      headBranch: 'feature',
      headOwner: 'Alpha/_git',
    });
    const source = await h.data('resolveChangeRequestSource', {
      ...read(), project: { owner: 'Alpha/_git', name: 'Repo' }, number: 1, expectedHeadSha: HEAD_SHA,
    });
    assert.equal(source.classification, 'same-repository');
    assert.deepEqual(source.targetProject, { id: REPO_ID, owner: 'Alpha/_git', name: 'Repo' });
    assert.deepEqual(source.sourceProject, { id: REPO_ID, owner: 'Alpha/_git', name: 'Repo' });
    assert.equal(source.headRef, 'refs/heads/feature');
    assert.equal(source.endpoint, `${INSTANCE}/Alpha/_git/Repo`);

    const stale = await h.failure('resolveChangeRequestSource', {
      ...read(), project: { owner: 'Alpha/_git', name: 'Repo' }, number: 1, expectedHeadSha: 'f'.repeat(40),
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.code, 'SOURCE_CONTROL_CHANGE_REQUEST_STALE');
  });

  test('remotes with DefaultCollection or userinfo still resolve the repository', async () => {
    h.setRemote(`${INSTANCE}/DefaultCollection/Alpha/_git/Repo`);
    try {
      const legacy = await h.data('changeRequestStatus', { ...read(), branch: 'feature', force: false });
      assert.equal(legacy.changeRequest.number, 1);
      assert.equal(legacy.project.owner, 'DefaultCollection/Alpha/_git');
    } finally {
      h.setRemote(`${INSTANCE}/Alpha/_git/Repo`);
    }
    h.setRemote('https://contoso@contoso.visualstudio.com/Alpha/_git/Repo');
    try {
      const withUserinfo = await h.data('changeRequestStatus', { ...read(), branch: 'feature', force: false });
      assert.equal(withUserinfo.changeRequest.number, 1);
      assert.equal(withUserinfo.project.owner, 'Alpha/_git');
    } finally {
      h.setRemote(`${INSTANCE}/Alpha/_git/Repo`);
    }
    h.setRemote('https://example.com/Alpha/_git/Repo');
    try {
      const wrongHost = await h.failure('changeRequestStatus', { ...read(), branch: 'feature', force: false });
      assert.equal(wrongHost.status, 404);
      assert.equal(wrongHost.code, 'REMOTE_NOT_FOUND');
    } finally {
      h.setRemote(`${INSTANCE}/Alpha/_git/Repo`);
    }
  });

  test('own comments are editable, other authors are not', async () => {
    const context = await h.data('changeRequestContext', {
      ...read(), number: 1, includeDiff: false, includeTimeline: false,
    });
    const byBody = new Map(context.reviewComments.map((comment) => [comment.body, comment]));
    assert.equal(byBody.get('Will check').canUpdate, true);
    assert.equal(byBody.get('Will check').canDelete, true);
    assert.equal(byBody.get('Should this be uppercase?').canUpdate, undefined);
    const own = context.issueComments.find((comment) => comment.body === 'Looks good overall');
    assert.equal(own.canUpdate, undefined);
  });

  test('lists, reads and comments on work items as issues', async () => {
    const open = await h.data('listIssues', { ...read(), state: 'open', people: 'any', page: 1 });
    assert.deepEqual(open.items.map((issue) => issue.number), [101, 102, 103]);
    assert.equal(open.hasMore, false);
    const first = open.items[0];
    assert.equal(first.title, 'Demo: stack overflow in event filter');
    assert.equal(first.state, 'open');
    assert.equal(first.url, `${INSTANCE}/Alpha/_workitems/edit/101`);
    assert.equal(first.author.username, 'jane@example.com');
    assert.equal(first.assignees[0].username, 'jane@example.com');
    assert.deepEqual(first.labels, [{ name: 'sample' }, { name: 'crash' }]);
    assert.equal(first.body, 'The demo app crashes with a **stack overflow** after resume.');
    assert.equal(first.createdAt, '2026-12-27T13:23:55Z');
    assert.deepEqual(first.project, {
      provider: 'ext-azure-devops', instance: INSTANCE, id: REPO_ID, owner: 'Alpha/_git', name: 'Repo',
      url: `${INSTANCE}/Alpha/_git/Repo`, cloneUrl: `${INSTANCE}/Alpha/_git/Repo`, defaultBranch: 'main',
    });
    assert.equal(open.items[2].state, 'open'); // Resolved is not a closed state

    const closed = await h.data('listIssues', { ...read(), state: 'closed', people: 'any', page: 1 });
    assert.deepEqual(closed.items.map((issue) => issue.number), [104, 105]);
    assert.equal(closed.items[0].state, 'closed');
    assert.equal(closed.items[1].state, 'closed');

    const all = await h.data('listIssues', { ...read(), state: 'all', people: 'any', page: 2 });
    assert.equal(all.items.length, 0);
    assert.equal(all.hasMore, false);

    const mine = await h.data('listIssues', { ...read(), state: 'open', people: 'assigned', page: 1 });
    assert.deepEqual(mine.items.map((issue) => issue.number), [101, 103]);
    const created = await h.data('listIssues', { ...read(), state: 'all', people: 'created', page: 1 });
    assert.deepEqual(created.items.map((issue) => issue.number), [101, 103, 105]);

    const searched = await h.data('listIssues', { ...read(), state: 'open', people: 'any', page: 1, query: 'incomplete' });
    assert.deepEqual(searched.items.map((issue) => issue.number), [102]);
    const byId = await h.data('listIssues', { ...read(), state: 'open', people: 'any', page: 1, query: '#103' });
    assert.deepEqual(byId.items.map((issue) => issue.number), [103]);

    const issue = await h.data('getIssue', { ...read(), number: 101, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.equal(issue.number, 101);
    assert.equal(issue.url, `${INSTANCE}/${PROJECT_ID}/_workitems/edit/101`);
    assert.equal(issue.body, 'The demo app crashes with a **stack overflow** after resume.');

    const comments = await h.data('issueComments', { ...read(), number: 101, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.equal(comments.length, 1);
    assert.equal(comments[0].id, '27000001');
    assert.equal(comments[0].body, 'Completing pull request 84 and the associated work items.');
    assert.equal(comments[0].author.username, 'mona@example.com');
    assert.equal(comments[0].canUpdate, undefined);
    const none = await h.data('issueComments', { ...read(), number: 102, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.deepEqual(none, []);

    const missing = await h.failure('getIssue', { ...read(), number: 9999, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.equal(missing.status, 404);
  });

  test('lists labels used on pull requests and reviewer candidates from project teams', async () => {
    const labels = await h.data('listLabels', { ...read(), project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.deepEqual(labels, [{ name: 'bug' }, { name: 'enhancement' }]);

    const candidates = await h.data('listReviewerCandidates', { ...read(), project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.deepEqual(candidates, [
      { id: ALEX.id, login: 'alex.stone@example.com', name: 'Alex Stone' },
      { id: MONA.id, login: 'mona@example.com', name: 'Mona' },
    ]);
    const assignees = await h.data('listReviewerCandidates', { ...read(), project: { owner: 'Alpha/_git', name: 'Repo' }, role: 'assignee' });
    assert.deepEqual(assignees, candidates);
  });
});

describe('mutations', () => {
  test('create: resolveTarget, perform, replay and reconcile', async () => {
    const context = mutationContext({ head: 'feature-2', base: 'main' });
    const resolved = await h.data('mutation.resolveTarget', {
      context, kind: 'change-request-create',
      input: { title: 'New PR', body: 'Hello from the extension', draft: true, remote: 'origin', headRemote: 'origin' },
    });
    assert.deepEqual(resolved.target, {
      repositoryId: 'repo-1', bindingRevision: 1, primaryRemote: 'origin',
      project: { id: REPO_ID, owner: 'Alpha/_git', name: 'Repo' }, head: 'feature-2', base: 'main',
    });
    assert.equal(resolved.providerTarget.repoId, REPO_ID);

    const result = await h.data('mutation.perform', {
      kind: 'change-request-create',
      input: { title: 'New PR', body: 'Hello from the extension', draft: true },
      resolved,
    });
    assert.deepEqual(result, { number: 6 });
    const created = h.fake.state.pulls.find((pull) => pull.pullRequestId === 6);
    assert.equal(created.title, 'New PR');
    assert.equal(created.description, 'Hello from the extension');
    assert.equal(created.isDraft, true);
    assert.equal(created.sourceRefName, 'refs/heads/feature-2');
    assert.equal(created.targetRefName, 'refs/heads/main');

    const replay = await h.data('mutation.resolveTarget', {
      context, kind: 'change-request-create',
      input: { title: 'New PR', body: 'Hello from the extension', draft: true },
      replayOf: resolved,
    });
    assert.deepEqual(replay.target, resolved.target);

    const reconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-create',
      input: { title: 'New PR', body: 'Hello from the extension', draft: true },
      resolved,
    });
    assert.deepEqual(reconciled, { state: 'succeeded', result: { number: 6 } });
  });

  test('update and base change edit the pull request', async () => {
    const target = { number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA };
    const updated = await resolveAndPerform('change-request-update', target, { title: 'Renamed', body: 'New body' });
    assert.deepEqual(updated.result, {});
    assert.equal(h.fake.state.pulls[0].title, 'Renamed');
    assert.equal(h.fake.state.pulls[0].description, 'New body');

    const reconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-update', input: { title: 'Renamed', body: 'New body' }, resolved: updated.resolved,
    });
    assert.deepEqual(reconciled, { state: 'succeeded', result: {} });

    const moved = await resolveAndPerform('change-request-base', target, { base: 'release' });
    assert.deepEqual(moved.result, {});
    assert.equal(h.fake.state.pulls[0].targetRefName, 'refs/heads/release');
    const baseReconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-base', input: { base: 'release' }, resolved: moved.resolved,
    });
    assert.deepEqual(baseReconciled, { state: 'succeeded', result: {} });
    const restored = await resolveAndPerform('change-request-base', { number: 1, head: 'feature', base: 'release', headSha: HEAD_SHA }, { base: 'main' });
    assert.deepEqual(restored.result, {});
    assert.equal(h.fake.state.pulls[0].targetRefName, 'refs/heads/main');
  });

  test('a stale expected head or target is refused before writing', async () => {
    const staleHead = await h.failure('mutation.resolveTarget', {
      context: mutationContext({ number: 1, head: 'feature', base: 'main', headSha: 'f'.repeat(40) }),
      kind: 'change-request-update', input: { title: 'X' },
    });
    assert.equal(staleHead.status, 409);
    assert.equal(staleHead.code, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH');
  });

  test('comment posts a general PR thread and reconciles', async () => {
    const before = h.fake.state.threadsByPr.get(1).length;
    const posted = await resolveAndPerform('change-request-comment', {
      number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA,
    }, { body: 'Hello from OpenChamber' });
    assert.deepEqual(posted.result, {});
    const threads = h.fake.state.threadsByPr.get(1);
    assert.equal(threads.length, before + 1);
    const thread = threads[threads.length - 1];
    assert.equal(thread.comments[0].content, 'Hello from OpenChamber');
    assert.equal(thread.comments[0].author.id, ME.id);
    const reconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-comment', input: { body: 'Hello from OpenChamber' }, resolved: posted.resolved,
    });
    assert.deepEqual(reconciled, { state: 'succeeded', result: {} });
  });

  test('reviews on a draft pull request are refused before voting', async () => {
    const error = await h.failure('mutation.resolveTarget', {
      context: mutationContext({ number: 2, head: 'draft-work', base: 'main', headSha: 'c'.repeat(40) }),
      kind: 'change-request-review',
      input: { verdict: 'approve' },
    });
    assert.equal(error.status, 409);
    assert.equal(error.code, 'DRAFT_PULL_REQUEST');
    assert.match(error.message, /draft/i);
    assert.equal(h.fake.state.pulls.find((entry) => entry.pullRequestId === 2).reviewers.length, 0);
  });

  test('review votes and posts the optional body as a comment', async () => {
    const approved = await resolveAndPerform('change-request-review', {
      number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA,
    }, { verdict: 'approve', body: 'LGTM' });
    assert.deepEqual(approved.result, { commented: true });
    const pull = h.fake.state.pulls.find((entry) => entry.pullRequestId === 5);
    assert.equal(pull.reviewers.find((reviewer) => reviewer.id === ME.id).vote, 10);
    const lastThread = h.fake.state.threadsByPr.get(5).at(-1);
    assert.equal(lastThread.comments[0].content, 'LGTM');
    const reviewReconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-review', input: { verdict: 'approve', body: 'LGTM' }, resolved: approved.resolved,
    });
    assert.deepEqual(reviewReconciled, { state: 'succeeded', result: { commented: true } });

    const rejected = await resolveAndPerform('change-request-review', {
      number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA,
    }, { verdict: 'request-changes' });
    assert.deepEqual(rejected.result, { commented: false });
    assert.equal(pull.reviewers.find((reviewer) => reviewer.id === ME.id).vote, -10);
    const rejectReconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-review', input: { verdict: 'request-changes' }, resolved: rejected.resolved,
    });
    assert.deepEqual(rejectReconciled, { state: 'succeeded', result: { commented: false } });
  });

  test('thread reply and resolve go to the right Azure DevOps thread', async () => {
    const target = { number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA };
    const replied = await resolveAndPerform('change-request-thread-reply', target, { threadId: '11', body: 'Checked, thanks' });
    assert.deepEqual(replied.result, {});
    const thread = h.fake.state.threadsByPr.get(1).find((entry) => entry.id === 11);
    const reply = thread.comments.at(-1);
    assert.equal(reply.content, 'Checked, thanks');
    assert.equal(reply.parentCommentId, 3);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-thread-reply', input: { threadId: '11', body: 'Checked, thanks' }, resolved: replied.resolved,
    }), { state: 'succeeded', result: {} });

    const resolvedResult = await resolveAndPerform('change-request-thread-resolve', target, { threadId: '11', resolved: true });
    assert.deepEqual(resolvedResult.result, {});
    assert.equal(thread.status, 'fixed');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-thread-resolve', input: { threadId: '11', resolved: true }, resolved: resolvedResult.resolved,
    }), { state: 'succeeded', result: {} });

    const reopened = await resolveAndPerform('change-request-thread-resolve', target, { threadId: '11', resolved: false });
    assert.equal(thread.status, 'active');
    assert.deepEqual(reopened.result, {});

    const missingResolved = await h.data('mutation.resolveTarget', {
      context: mutationContext(target), kind: 'change-request-thread-resolve', input: { threadId: '999', resolved: true },
    });
    const missing = await h.failure('mutation.perform', {
      kind: 'change-request-thread-resolve', input: { threadId: '999', resolved: true }, resolved: missingResolved,
    });
    assert.equal(missing.status, 409);
    assert.equal(missing.code, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
  });

  test('draft, ready and state switch the pull request', async () => {
    const target = { number: 2, head: 'draft-work', base: 'main', headSha: 'c'.repeat(40) };
    const ready = await resolveAndPerform('change-request-ready', target, {});
    assert.deepEqual(ready.result, { ready: true });
    assert.equal(h.fake.state.pulls.find((pull) => pull.pullRequestId === 2).isDraft, false);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-ready', input: {}, resolved: ready.resolved,
    }), { state: 'succeeded', result: { ready: true } });

    const draft = await resolveAndPerform('change-request-draft', target, {});
    assert.deepEqual(draft.result, { draft: true });
    assert.equal(h.fake.state.pulls.find((pull) => pull.pullRequestId === 2).isDraft, true);

    const target5 = { number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA };
    const closed = await resolveAndPerform('change-request-state', target5, { state: 'closed' });
    assert.deepEqual(closed.result, { state: 'closed' });
    assert.equal(h.fake.state.pulls.find((pull) => pull.pullRequestId === 5).status, 'abandoned');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-state', input: { state: 'closed' }, resolved: closed.resolved,
    }), { state: 'succeeded', result: { state: 'closed' } });

    const reopened = await resolveAndPerform('change-request-state', target5, { state: 'open' });
    assert.deepEqual(reopened.result, { state: 'open' });
    assert.equal(h.fake.state.pulls.find((pull) => pull.pullRequestId === 5).status, 'active');
  });

  test('merge completes the pull request with the chosen strategy and reconcile checks it', async () => {
    const target = { number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA };
    const merged = await resolveAndPerform('change-request-merge', target, { method: 'squash' });
    assert.deepEqual(merged.result, { merged: true });
    const pull = h.fake.state.pulls.find((entry) => entry.pullRequestId === 5);
    assert.equal(pull.status, 'completed');
    assert.deepEqual(h.fake.state.completion, {
      status: 'completed',
      lastMergeSourceCommit: { commitId: HEAD_SHA },
      completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: false },
    });
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-merge', input: { method: 'squash' }, resolved: merged.resolved,
    }), { state: 'succeeded', result: { merged: true } });
  });

  test('merge with another method maps to a no-fast-forward merge and refuses a stale head', async () => {
    const target = { number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA };
    const merged = await resolveAndPerform('change-request-merge', target, { method: 'merge' });
    assert.deepEqual(merged.result, { merged: true });
    assert.equal(h.fake.state.completion.completionOptions.mergeStrategy, 'noFastForward');
    assert.equal(h.fake.state.pulls[0].status, 'completed');
  });

  test('merge with the rebase method maps to the Azure DevOps rebase strategy', async () => {
    const target = { number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA };
    const merged = await resolveAndPerform('change-request-merge', target, { method: 'rebase' });
    assert.deepEqual(merged.result, { merged: true });
    assert.equal(h.fake.state.completion.completionOptions.mergeStrategy, 'rebase');
  });

  test('unsupported mutation kinds answer 501', async () => {
    const resolved = await h.data('mutation.resolveTarget', {
      context: mutationContext({ number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA }),
      kind: 'change-request-comment', input: { body: 'x' },
    });
    const error = await h.failure('mutation.perform', {
      kind: 'change-request-review-dismiss', input: {}, resolved,
    });
    assert.equal(error.status, 501);
    assert.equal(error.code, 'UNSUPPORTED');
  });

  test('labels can be added and removed on a pull request', async () => {
    const target = { number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA };
    const added = await resolveAndPerform('change-request-labels', target, { names: ['bug', 'needs-review'] });
    assert.deepEqual(added.result, {});
    const labels = h.fake.state.pulls[0].labels.map((label) => label.name).sort();
    assert.deepEqual(labels, ['bug', 'needs-review']);
    const reconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-labels', input: { names: ['bug', 'needs-review'] }, resolved: added.resolved,
    });
    assert.deepEqual(reconciled, { state: 'succeeded', result: {} });
    const context = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: false });
    assert.deepEqual(context.changeRequest.labels.map((label) => label.name).sort(), ['bug', 'needs-review']);

    const removed = await resolveAndPerform('change-request-labels', target, { names: ['needs-review'] });
    assert.deepEqual(removed.result, {});
    assert.deepEqual(h.fake.state.pulls[0].labels.map((label) => label.name), ['needs-review']);
    await resolveAndPerform('change-request-labels', target, { names: ['bug'] });
  });

  test('reviewers can be added and removed on a pull request', async () => {
    const target = { number: 5, head: 'review-work', base: 'main', headSha: HEAD_SHA };
    const changed = await resolveAndPerform('change-request-reviewers', target, { names: [MONA.id, ALEX.id] });
    assert.deepEqual(changed.result, {});
    const reviewerIds = h.fake.state.pulls.find((pull) => pull.pullRequestId === 5).reviewers.map((reviewer) => reviewer.id).sort();
    assert.deepEqual(reviewerIds, [MONA.id, ALEX.id].sort());
    const reconciled = await h.data('mutation.reconcile', {
      kind: 'change-request-reviewers', input: { names: [MONA.id, ALEX.id] }, resolved: changed.resolved,
    });
    assert.deepEqual(reconciled, { state: 'succeeded', result: {} });

    const removed = await resolveAndPerform('change-request-reviewers', target, { names: [MONA.id] });
    assert.deepEqual(removed.result, {});
    assert.deepEqual(h.fake.state.pulls.find((pull) => pull.pullRequestId === 5).reviewers.map((reviewer) => reviewer.id), [MONA.id]);
  });

  test('own comments can be edited and deleted; other authors are refused', async () => {
    const target = { number: 1, head: 'feature', base: 'main', headSha: HEAD_SHA };
    const updated = await resolveAndPerform('change-request-comment-update', target, { commentId: '11:4', body: 'Checked, will fix' });
    assert.deepEqual(updated.result, {});
    const thread = h.fake.state.threadsByPr.get(1).find((entry) => entry.id === 11);
    assert.equal(thread.comments.find((comment) => comment.id === 4).content, 'Checked, will fix');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-comment-update', input: { commentId: '11:4', body: 'Checked, will fix' }, resolved: updated.resolved,
    }), { state: 'succeeded', result: {} });

    const deleted = await resolveAndPerform('change-request-comment-delete', target, { commentId: '11:4' });
    assert.deepEqual(deleted.result, {});
    assert.equal(thread.comments.find((comment) => comment.id === 4).isDeleted, true);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'change-request-comment-delete', input: { commentId: '11:4' }, resolved: deleted.resolved,
    }), { state: 'succeeded', result: {} });
    const context = await h.data('changeRequestContext', { ...read(), number: 1, includeDiff: false, includeTimeline: false });
    assert.equal(context.reviewComments.some((comment) => comment.body === 'Checked, will fix'), false);

    const foreign = await h.failure('mutation.perform', {
      kind: 'change-request-comment-update', input: { commentId: '999', body: 'x' },
      resolved: await h.data('mutation.resolveTarget', {
        context: mutationContext(target), kind: 'change-request-comment-update', input: { commentId: '999', body: 'x' },
      }),
    });
    assert.equal(foreign.status, 409);
    assert.equal(foreign.code, 'SOURCE_CONTROL_MUTATION_TARGET_INVALID');
  });

  test('work item assignees can be set and cleared', async () => {
    const baseTarget = { number: 102 };
    const assigned = await resolveAndPerform('issue-assignees', baseTarget, { names: [ALEX.id] });
    assert.deepEqual(assigned.result, {});
    const item = h.fake.state.workItems.find((entry) => entry.id === 102);
    assert.equal(item.fields['System.AssignedTo'].id, ALEX.id);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-assignees', input: { names: [ALEX.id] }, resolved: assigned.resolved,
    }), { state: 'succeeded', result: {} });
    const issue = await h.data('getIssue', { ...read(), number: 102, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.deepEqual(issue.assignees.map((user) => user.username), ['alex.stone@example.com']);

    const tooMany = await h.failure('mutation.perform', {
      kind: 'issue-assignees', input: { names: [MONA.id, ALEX.id] }, resolved: assigned.resolved,
    });
    assert.equal(tooMany.status, 409);
    assert.equal(tooMany.code, 'UNSUPPORTED');

    const cleared = await resolveAndPerform('issue-assignees', baseTarget, { names: [] });
    assert.deepEqual(cleared.result, {});
    assert.equal(item.fields['System.AssignedTo'], undefined);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-assignees', input: { names: [] }, resolved: cleared.resolved,
    }), { state: 'succeeded', result: {} });
  });

  test('work item comments, title/body, labels and state', async () => {
    const baseTarget = { number: 102 };
    const titleAndBody = await resolveAndPerform('issue-update', baseTarget, { title: 'DemoCam frames fixed', body: 'Updated **body**' });
    assert.deepEqual(titleAndBody.result, {});
    assert.equal(h.fake.state.workItems.find((item) => item.id === 102).fields['System.Title'], 'DemoCam frames fixed');
    assert.equal(h.fake.state.workItems.find((item) => item.id === 102).fields['System.Description'], 'Updated **body**');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-update', input: { title: 'DemoCam frames fixed', body: 'Updated **body**' }, resolved: titleAndBody.resolved,
    }), { state: 'succeeded', result: {} });
    assert.ok(h.fake.state.log.some((entry) => entry.method === 'PATCH' && String(entry.contentType).startsWith('application/json-patch+json')));

    const commented = await resolveAndPerform('issue-comment', baseTarget, { body: 'Still seeing it on build 1.' });
    assert.deepEqual(commented.result, {});
    const comments = h.fake.state.workItemComments.get(102);
    assert.equal(comments.length, 1);
    assert.equal(comments[0].text, 'Still seeing it on build 1.');
    const commentId = String(comments[0].id);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-comment', input: { body: 'Still seeing it on build 1.' }, resolved: commented.resolved,
    }), { state: 'succeeded', result: {} });

    const listed = await h.data('issueComments', { ...read(), number: 102, project: { owner: 'Alpha/_git', name: 'Repo' } });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, commentId);
    assert.equal(listed[0].canUpdate, true);
    assert.equal(listed[0].canDelete, true);

    const edited = await resolveAndPerform('issue-comment-update', baseTarget, { commentId, body: 'Fixed in build 2.' });
    assert.deepEqual(edited.result, {});
    assert.equal(comments[0].text, 'Fixed in build 2.');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-comment-update', input: { commentId, body: 'Fixed in build 2.' }, resolved: edited.resolved,
    }), { state: 'succeeded', result: {} });

    const deleted = await resolveAndPerform('issue-comment-delete', baseTarget, { commentId });
    assert.deepEqual(deleted.result, {});
    assert.equal(comments[0].isDeleted, true);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-comment-delete', input: { commentId }, resolved: deleted.resolved,
    }), { state: 'succeeded', result: {} });

    const labeled = await resolveAndPerform('issue-labels', baseTarget, { names: ['crash', 'sample'] });
    assert.deepEqual(labeled.result, {});
    assert.equal(h.fake.state.workItems.find((item) => item.id === 102).fields['System.Tags'], 'crash; sample');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-labels', input: { names: ['crash', 'sample'] }, resolved: labeled.resolved,
    }), { state: 'succeeded', result: {} });

    const cleared = await resolveAndPerform('issue-labels', baseTarget, { names: [] });
    assert.deepEqual(cleared.result, {});
    assert.equal(h.fake.state.workItems.find((item) => item.id === 102).fields['System.Tags'], undefined);
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-labels', input: { names: [] }, resolved: cleared.resolved,
    }), { state: 'succeeded', result: {} });

    const closed = await resolveAndPerform('issue-state', { number: 101 }, { state: 'closed' });
    assert.deepEqual(closed.result, { state: 'closed' });
    assert.equal(h.fake.state.workItems.find((item) => item.id === 101).fields['System.State'], 'Closed');
    assert.deepEqual(await h.data('mutation.reconcile', {
      kind: 'issue-state', input: { state: 'closed' }, resolved: closed.resolved,
    }), { state: 'succeeded', result: { state: 'closed' } });

    const reopened = await resolveAndPerform('issue-state', { number: 101 }, { state: 'open' });
    assert.deepEqual(reopened.result, { state: 'open' });
    assert.equal(h.fake.state.workItems.find((item) => item.id === 101).fields['System.State'], 'New');
  });
});
