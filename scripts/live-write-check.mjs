// Live write validation of the built extension against a disposable scratch project:
// scratch branches, one disposable PR, one disposable work item.
// Runs mutations through the running OpenChamber server (real provider routes), verifies
// every write with direct Azure DevOps GETs, then cleans up branches and the work item.
//
// Usage: ADO_PAT=<token> node scripts/live-write-check.mjs <organization> [project] [repository] [fallbackProject]
// project defaults to Scratch (it must have a master branch), repository to the project name,
// fallbackProject is optional and only tried for reviewer candidates.
// OPENCHAMBER_URL defaults to http://127.0.0.1:57123 (the running desktop server).

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const org = process.argv[2];
const token = process.env.ADO_PAT;
const ocBase = process.env.OPENCHAMBER_URL ?? 'http://127.0.0.1:57123';
if (!org || !token) {
  console.error('usage: ADO_PAT=<token> node scripts/live-write-check.mjs <organization> [project] [repository] [fallbackProject]');
  process.exit(2);
}

const PROJECT = process.argv[3] ?? 'Scratch';
const REPO = process.argv[4] ?? PROJECT;
const FALLBACK_PROJECT = process.argv[5] ?? '';
const INSTANCE = `https://${org}.visualstudio.com`;
const PROVIDER = 'ext-azure-devops';
const auth = `Basic ${Buffer.from(`pat:${token}`).toString('base64')}`;
const ZERO = '0000000000000000000000000000000000000000';
const STAMP = Date.now().toString(36).slice(-5);
const BASE_BRANCH = `ado-ext-test-base-${STAMP}`;
const BASE2_BRANCH = `ado-ext-test-base2-${STAMP}`;
const FEATURE_BRANCH = `ado-ext-test-feature-${STAMP}`;
const PROJECT_REF = { owner: `${PROJECT}/_git`, name: REPO };

let passed = 0;
let failed = 0;
const report = (label, ok, detail) => {
  if (ok) passed += 1; else failed += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};

const ado = async (method, pathname, { query = {}, body, raw, contentType = 'application/json' } = {}) => {
  const url = new URL(INSTANCE + pathname);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers = { authorization: auth, accept: 'application/json' };
  let payload;
  if (raw !== undefined) { payload = raw; headers['content-type'] = contentType; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = contentType; }
  const response = await fetch(url, { method, headers, body: payload, redirect: 'manual' });
  const text = await response.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, json, text };
};

const repoApi = `/${encodeURIComponent(PROJECT)}/_apis/git/repositories/${encodeURIComponent(REPO)}`;
const getPull = async (number) => (await ado('GET', `${repoApi}/pullrequests/${number}`, { query: { 'api-version': '7.1' } })).json;
const getPullLabels = async (number) => ((await ado('GET', `${repoApi}/pullrequests/${number}/labels`, { query: { 'api-version': '7.1-preview.1' } })).json?.value ?? []).map((label) => label.name).sort();
const getThreads = async (number) => (await ado('GET', `${repoApi}/pullrequests/${number}/threads`, { query: { 'api-version': '7.1' } })).json?.value ?? [];
const getLabels = async (number) => ((await ado('GET', `${repoApi}/pullrequests/${number}/labels`, { query: { 'api-version': '7.1-preview.1' } })).json?.value ?? []);
const getWorkItem = async (id) => (await ado('GET', `/${encodeURIComponent(PROJECT)}/_apis/wit/workitems/${id}`, { query: { 'api-version': '7.1' } })).json;
const getWorkItemComments = async (id) => ((await ado('GET', `/${encodeURIComponent(PROJECT)}/_apis/wit/workItems/${id}/comments`, { query: { 'api-version': '7.1-preview.3' } })).json?.comments ?? []);
const closedStates = new Set(['closed', 'done', 'removed', 'completed', 'cut']);
const isClosed = (state) => closedStates.has(String(state ?? '').toLowerCase());

// ---- running OpenChamber context -------------------------------------------------
const authStatus = await (await fetch(`${ocBase}/api/source-control/${PROVIDER}/auth/status?instance=${encodeURIComponent(INSTANCE)}`)).json();
if (authStatus.status !== 'connected') {
  console.error('Azure DevOps account is not connected in OpenChamber');
  process.exit(1);
}
const accountId = authStatus.accounts?.[0]?.id;
const meId = String(authStatus.user?.id ?? '');
const state = { workDir: null, number: null, issueId: null, branchesToDelete: [BASE_BRANCH, BASE2_BRANCH, FEATURE_BRANCH] };

try {
  const repositoryContext = await (await fetch(`${ocBase}/api/source-control/repository-context?directory=${encodeURIComponent(await (async () => {
    state.workDir = await mkdtemp(path.join(tmpdir(), 'oc-ado-live-write-'));
    execFileSync('git', ['init', '-q', state.workDir]);
    execFileSync('git', ['-C', state.workDir, 'remote', 'add', 'origin', `${INSTANCE}/${encodeURIComponent(PROJECT)}/_git/${encodeURIComponent(REPO)}`]);
    return state.workDir;
  })())}`)).json();

  let bindingRevision = 0;
  const binding = await (await fetch(`${ocBase}/api/source-control/binding?directory=${encodeURIComponent(state.workDir)}`)).json();
  bindingRevision = binding.revision ?? 0;

  const context = {
    directory: state.workDir,
    repositoryId: repositoryContext.repositoryId,
    provider: PROVIDER,
    instance: INSTANCE,
    accountId,
    primaryRemote: 'origin',
    bindingRevision,
  };
  const mutate = async (route, fields) => {
    const response = await fetch(`${ocBase}/api/source-control/${PROVIDER}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...context, idempotencyKey: randomUUID(), ...fields }),
    });
    const text = await response.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { ok: response.ok && json?.status === 'succeeded', status: response.status, json, text };
  };
  const failureOf = (result) => `HTTP ${result.status} ${result.json?.code ?? ''} ${result.json?.error ?? result.text}`.slice(0, 260);

  // ---- fixtures ----------------------------------------------------------------
  const projects = (await ado('GET', '/_apis/projects', { query: { 'api-version': '7.1', $top: '50' } })).json?.value ?? [];
  const project = projects.find((entry) => String(entry.name).toLowerCase() === PROJECT.toLowerCase());
  const fallbackProject = FALLBACK_PROJECT
    ? projects.find((entry) => String(entry.name).toLowerCase() === FALLBACK_PROJECT.toLowerCase())
    : null;
  if (!project) throw new Error(`${PROJECT} project not found`);

  const masterRef = (await ado('GET', `${repoApi}/refs`, { query: { 'api-version': '7.1', filter: 'heads/master' } })).json?.value?.[0];
  if (!masterRef?.objectId) throw new Error(`${PROJECT} repository has no master branch`);
  const masterSha = masterRef.objectId;

  for (const branch of [BASE_BRANCH, BASE2_BRANCH]) {
    const created = await ado('POST', `${repoApi}/refs`, {
      query: { 'api-version': '7.1' },
      body: [{ name: `refs/heads/${branch}`, oldObjectId: ZERO, newObjectId: masterSha }],
    });
    report(`fixture: branche ${branch}`, created.status === 200 && created.json?.value?.[0]?.success !== false, created.status === 200 ? 'créée' : created.text.slice(0, 160));
  }

  const push = await ado('POST', `${repoApi}/pushes`, {
    query: { 'api-version': '7.1' },
    body: {
      refUpdates: [{ name: `refs/heads/${FEATURE_BRANCH}`, oldObjectId: masterSha }],
      commits: [{
        comment: 'ADO extension live check',
        changes: [{
          changeType: 'add',
          item: { path: '/ado-extension-live-check.txt' },
          newContent: { content: 'hello from openchamber-azure-devops live check\n', contentType: 'rawtext' },
        }],
      }],
    },
  });
  const featureSha = push.json?.commits?.[0]?.commitId ?? push.json?.refUpdates?.[0]?.newObjectId;
  report('fixture: branche feature + commit', (push.status === 200 || push.status === 201) && Boolean(featureSha), featureSha ? `sha ${String(featureSha).slice(0, 8)}` : push.text.slice(0, 200));
  if (!featureSha) throw new Error('feature branch push failed');

  const createdItem = await ado('POST', `/${encodeURIComponent(PROJECT)}/_apis/wit/workitems/$Bug`, {
    query: { 'api-version': '7.1' },
    contentType: 'application/json-patch+json',
    raw: JSON.stringify([
      { op: 'add', path: '/fields/System.Title', value: '[test] openchamber-azure-devops live check' },
      { op: 'add', path: '/fields/System.Description', value: 'Disposable work item for live validation of the OpenChamber Azure DevOps extension. Safe to delete.' },
    ]),
  });
  state.issueId = createdItem.json?.id ?? null;
  report('fixture: work item Bug jetable', createdItem.status === 200 && Boolean(state.issueId), state.issueId ? `#${state.issueId}` : createdItem.text.slice(0, 200));
  if (!state.issueId) throw new Error('work item creation failed');

  // Reviewer candidates that are not the token user: project team members, else the optional fallback project's.
  const pickReviewerCandidates = async () => {
    const ids = [];
    for (const candidateProject of [project, fallbackProject].filter(Boolean)) {
      const teams = (await ado('GET', `/_apis/projects/${candidateProject.id}/teams`, { query: { 'api-version': '7.1' } })).json?.value ?? [];
      for (const team of teams.slice(0, 10)) {
        const members = (await ado('GET', `/_apis/projects/${candidateProject.id}/teams/${team.id}/members`, { query: { 'api-version': '7.1' } })).json?.value ?? [];
        for (const member of members) {
          const id = member?.identity?.id;
          if (typeof id === 'string' && id && id !== meId && !ids.includes(id)) ids.push(id);
        }
      }
      if (ids.length > 0) break;
    }
    return ids;
  };
  const reviewerCandidates = await pickReviewerCandidates();

  // ---- PR creation ---------------------------------------------------------------
  const create = await mutate('/pr/create', {
    target: { project: PROJECT_REF, head: FEATURE_BRANCH, base: BASE_BRANCH },
    title: '[test] openchamber-azure-devops live check',
    body: 'Disposable pull request for live validation of the OpenChamber Azure DevOps extension.',
    draft: true,
  });
  const number = create.json?.result?.number ?? create.json?.target?.number ?? null;
  state.number = number;
  report('PR create (brouillon)', create.ok && Boolean(number), create.ok ? `#${number}` : failureOf(create));
  if (!number) throw new Error('PR creation failed, stopping');
  let pull = await getPull(number);
  report('PR créée active et brouillon', pull?.status === 'active' && pull?.isDraft === true && pull?.sourceRefName === `refs/heads/${FEATURE_BRANCH}` && pull?.targetRefName === `refs/heads/${BASE_BRANCH}`, { status: pull?.status, isDraft: pull?.isDraft, target: pull?.targetRefName });

  let currentBase = BASE_BRANCH;
  const prTarget = () => ({ project: PROJECT_REF, number, head: FEATURE_BRANCH, base: currentBase, headSha: featureSha });

  // ready / draft / ready
  let result = await mutate('/pr/ready', { target: prTarget() });
  pull = await getPull(number);
  report('PR ready (publier le brouillon)', result.ok && pull?.isDraft === false, result.ok ? { isDraft: pull?.isDraft } : failureOf(result));
  result = await mutate('/pr/draft', { target: prTarget() });
  pull = await getPull(number);
  report('PR draft (repasser en brouillon)', result.ok && pull?.isDraft === true, result.ok ? { isDraft: pull?.isDraft } : failureOf(result));
  result = await mutate('/pr/ready', { target: prTarget() });

  // update title/body
  result = await mutate('/pr/update', { target: prTarget(), title: '[test] openchamber-azure-devops live check (updated)', body: 'Updated body from live check.' });
  pull = await getPull(number);
  report('PR update (titre + description)', result.ok && pull?.title === '[test] openchamber-azure-devops live check (updated)' && pull?.description === 'Updated body from live check.', result.ok ? {} : failureOf(result));

  // base retarget and back
  result = await mutate('/pr/base', { target: prTarget(), base: BASE2_BRANCH });
  pull = await getPull(number);
  report('PR base → branche 2', result.ok && pull?.targetRefName === `refs/heads/${BASE2_BRANCH}`, result.ok ? { target: pull?.targetRefName } : failureOf(result));
  if (result.ok) currentBase = BASE2_BRANCH;
  result = await mutate('/pr/base', { target: prTarget(), base: BASE_BRANCH });
  pull = await getPull(number);
  report('PR base → branche 1', result.ok && pull?.targetRefName === `refs/heads/${BASE_BRANCH}`, result.ok ? { target: pull?.targetRefName } : failureOf(result));
  if (result.ok) currentBase = BASE_BRANCH;

  // labels
  result = await mutate('/pr/labels', { target: prTarget(), labels: ['ado-ext-live', 'second-label'] });
  let labels = await getPullLabels(number);
  report('PR labels ajoutés', result.ok && JSON.stringify(labels) === JSON.stringify(['ado-ext-live', 'second-label']), result.ok ? labels : failureOf(result));
  result = await mutate('/pr/labels', { target: prTarget(), labels: ['ado-ext-live'] });
  labels = await getPullLabels(number);
  report('PR label retiré', result.ok && JSON.stringify(labels) === JSON.stringify(['ado-ext-live']), result.ok ? labels : failureOf(result));
  result = await mutate('/pr/labels', { target: prTarget(), labels: [] });
  labels = await getPullLabels(number);
  report('PR labels vidés', result.ok && labels.length === 0, result.ok ? labels : failureOf(result));

  // reviewers: try the team members until one is allowed to see the repository
  let chosenReviewer = null;
  let lastReviewerError = '';
  for (const candidate of reviewerCandidates.slice(0, 10)) {
    const attempt = await mutate('/pr/reviewers', { target: prTarget(), reviewers: [candidate] });
    if (!attempt.ok) { lastReviewerError = failureOf(attempt); continue; }
    pull = await getPull(number);
    const ids = (pull?.reviewers ?? []).filter((entry) => entry.isContainer !== true).map((entry) => entry.id);
    if (ids.includes(candidate)) { chosenReviewer = candidate; break; }
  }
  if (chosenReviewer) report('PR reviewer ajouté', true, { reviewerId: chosenReviewer });
  else console.log(`SKIP PR reviewer ajouté — aucun candidat autorisé à voir la PR dans ${PROJECT} : ${lastReviewerError}`);
  if (chosenReviewer) {
    result = await mutate('/pr/reviewers', { target: prTarget(), reviewers: [] });
    pull = await getPull(number);
    const afterRemove = (pull?.reviewers ?? []).filter((entry) => entry.isContainer !== true).map((entry) => entry.id);
    report('PR reviewer retiré', result.ok && !afterRemove.includes(chosenReviewer), result.ok ? {} : failureOf(result));
  }

  // general comment: add, edit, delete (DTO comment ids are "threadId:commentId")
  result = await mutate('/pr/comment', { target: prTarget(), body: 'Live check comment' });
  let threads = await getThreads(number);
  let foundThread = threads.find((thread) => (thread.comments ?? []).some((entry) => entry.content === 'Live check comment' && entry.commentType !== 'system'));
  let foundComment = foundThread?.comments?.find((entry) => entry.content === 'Live check comment');
  const commentRef = foundThread && foundComment ? `${foundThread.id}:${foundComment.id}` : null;
  report('PR commentaire ajouté', result.ok && commentRef !== null, result.ok ? { commentRef } : failureOf(result));
  if (commentRef) {
    result = await mutate('/pr/comment/update', { target: prTarget(), commentId: commentRef, body: 'Live check comment (edited)' });
    threads = await getThreads(number);
    foundThread = threads.find((thread) => thread.id === Number(commentRef.split(':')[0]));
    foundComment = foundThread?.comments?.find((entry) => String(entry.id) === commentRef.split(':')[1]);
    report('PR commentaire modifié', result.ok && foundComment?.content === 'Live check comment (edited)', result.ok ? { content: foundComment?.content } : failureOf(result));
    result = await mutate('/pr/comment/delete', { target: prTarget(), commentId: commentRef });
    threads = await getThreads(number);
    foundThread = threads.find((thread) => thread.id === Number(commentRef.split(':')[0]));
    foundComment = foundThread?.comments?.find((entry) => String(entry.id) === commentRef.split(':')[1]);
    report('PR commentaire supprimé', result.ok && (foundComment === undefined || foundComment.isDeleted === true), result.ok ? { deleted: true, comment: foundComment ?? null } : failureOf(result));
  }

  // file thread fixture, then reply / resolve / reopen through the extension
  const threadFixture = await ado('POST', `${repoApi}/pullrequests/${number}/threads`, {
    query: { 'api-version': '7.1' },
    body: {
      comments: [{ parentCommentId: 0, content: 'File comment for extension live check', commentType: 1 }],
      threadContext: { filePath: '/ado-extension-live-check.txt', rightFileStart: { line: 1, offset: 1 }, rightFileEnd: { line: 1, offset: 5 } },
      status: 'active',
    },
  });
  const threadId = threadFixture.json?.id;
  report('fixture: thread de fichier', threadFixture.status === 200 && threadId !== undefined, threadId ? `thread ${threadId}` : threadFixture.text.slice(0, 160));
  if (threadId !== undefined) {
    result = await mutate('/pr/thread/reply', { target: prTarget(), threadId: String(threadId), body: 'Reply from the extension' });
    threads = await getThreads(number);
    let thread = threads.find((entry) => entry.id === threadId);
    let reply = (thread?.comments ?? []).find((entry) => entry.content === 'Reply from the extension');
    report('PR réponse dans le thread', result.ok && Boolean(reply) && Number(reply?.parentCommentId) === Number(threadFixture.json?.comments?.[0]?.id), result.ok ? { replyId: reply?.id, parent: reply?.parentCommentId } : failureOf(result));
    result = await mutate('/pr/thread/resolve', { target: prTarget(), threadId: String(threadId), resolved: true });
    threads = await getThreads(number);
    thread = threads.find((entry) => entry.id === threadId);
    report('PR thread résolu', result.ok && String(thread?.status).toLowerCase() === 'fixed', result.ok ? { status: thread?.status } : failureOf(result));
    result = await mutate('/pr/thread/resolve', { target: prTarget(), threadId: String(threadId), resolved: false });
    threads = await getThreads(number);
    thread = threads.find((entry) => entry.id === threadId);
    report('PR thread rouvert', result.ok && String(thread?.status).toLowerCase() === 'active', result.ok ? { status: thread?.status } : failureOf(result));
  }

  // review vote (the token user is the PR author: Azure DevOps may refuse self-review)
  result = await mutate('/pr/review', { target: prTarget(), verdict: 'approve', body: 'LGTM from live check' });
  pull = await getPull(number);
  let myVote = (pull?.reviewers ?? []).find((entry) => entry.id === meId)?.vote;
  if (result.ok) {
    report('PR review approve (vote +10 + commentaire)', myVote === 10, { vote: myVote });
    threads = await getThreads(number);
    const reviewComment = threads.flatMap((thread) => thread.comments ?? []).find((entry) => entry.content === 'LGTM from live check');
    report('PR review commentaire publié', Boolean(reviewComment), reviewComment ? { commentId: reviewComment.id } : undefined);
    result = await mutate('/pr/review', { target: prTarget(), verdict: 'request-changes' });
    pull = await getPull(number);
    myVote = (pull?.reviewers ?? []).find((entry) => entry.id === meId)?.vote;
    report('PR review request-changes (vote -10)', result.ok && myVote === -10, result.ok ? { vote: myVote } : failureOf(result));
    if (result.ok) await mutate('/pr/review', { target: prTarget(), verdict: 'approve', body: 'Back to approve from live check' });
  } else {
    console.log(`SKIP PR review (vote) — Azure DevOps refuse un vote sur sa propre PR : ${failureOf(result)}`);
  }

  // close / reopen
  result = await mutate('/pr/state', { target: prTarget(), state: 'closed' });
  pull = await getPull(number);
  report('PR abandonnée (close)', result.ok && pull?.status === 'abandoned', result.ok ? { status: pull?.status } : failureOf(result));
  result = await mutate('/pr/state', { target: prTarget(), state: 'open' });
  pull = await getPull(number);
  report('PR réactivée (reopen)', result.ok && pull?.status === 'active', result.ok ? { status: pull?.status } : failureOf(result));

  // merge (squash) into the scratch base branch
  result = await mutate('/pr/merge', { target: prTarget(), method: 'squash' });
  pull = await getPull(number);
  report('PR merge squash', result.ok && pull?.status === 'completed', result.ok ? { status: pull?.status, mergeStrategy: result.json?.result?.mergeStrategy } : failureOf(result));

  // ---- work item writes ----------------------------------------------------------
  const issueTarget = { project: PROJECT_REF, number: state.issueId };

  result = await mutate('/issues/update', { target: issueTarget, title: '[test] openchamber-azure-devops live check (updated)', body: 'Updated work item body from live check.' });
  let item = await getWorkItem(state.issueId);
  report('Work item update (titre + description)', result.ok && item?.fields?.['System.Title'] === '[test] openchamber-azure-devops live check (updated)' && item?.fields?.['System.Description'] === 'Updated work item body from live check.', result.ok ? {} : failureOf(result));

  result = await mutate('/issues/labels', { target: issueTarget, labels: ['ado-ext-live', 'second-tag'] });
  item = await getWorkItem(state.issueId);
  let tags = String(item?.fields?.['System.Tags'] ?? '').split(';').map((tag) => tag.trim()).filter(Boolean).sort();
  report('Work item tags ajoutés', result.ok && JSON.stringify(tags) === JSON.stringify(['ado-ext-live', 'second-tag']), result.ok ? { tags } : failureOf(result));
  result = await mutate('/issues/labels', { target: issueTarget, labels: [] });
  item = await getWorkItem(state.issueId);
  tags = String(item?.fields?.['System.Tags'] ?? '').split(';').map((tag) => tag.trim()).filter(Boolean);
  report('Work item tags vidés', result.ok && tags.length === 0, result.ok ? { tags } : failureOf(result));

  result = await mutate('/issues/comment', { target: issueTarget, body: 'Live check work item comment' });
  let comments = await getWorkItemComments(state.issueId);
  let issueComment = comments.find((entry) => entry.text === 'Live check work item comment' && entry.isDeleted !== true);
  const issueCommentId = issueComment?.id !== undefined ? String(issueComment.id) : null;
  report('Work item commentaire ajouté', result.ok && issueCommentId !== null, result.ok ? { commentId: issueCommentId } : failureOf(result));
  if (issueCommentId) {
    result = await mutate('/issues/comment/update', { target: issueTarget, commentId: issueCommentId, body: 'Live check work item comment (edited)' });
    comments = await getWorkItemComments(state.issueId);
    issueComment = comments.find((entry) => String(entry.id) === issueCommentId);
    report('Work item commentaire modifié', result.ok && issueComment?.text === 'Live check work item comment (edited)', result.ok ? {} : failureOf(result));
    result = await mutate('/issues/comment/delete', { target: issueTarget, commentId: issueCommentId });
    comments = await getWorkItemComments(state.issueId);
    issueComment = comments.find((entry) => String(entry.id) === issueCommentId);
    report('Work item commentaire supprimé', result.ok && (issueComment === undefined || issueComment.isDeleted === true), result.ok ? {} : failureOf(result));
  }

  result = await mutate('/issues/state', { target: issueTarget, state: 'closed' });
  item = await getWorkItem(state.issueId);
  report('Work item fermé', result.ok && isClosed(item?.fields?.['System.State']), result.ok ? { state: item?.fields?.['System.State'] } : failureOf(result));
  result = await mutate('/issues/state', { target: issueTarget, state: 'open' });
  item = await getWorkItem(state.issueId);
  report('Work item rouvert', result.ok && !isClosed(item?.fields?.['System.State']), result.ok ? { state: item?.fields?.['System.State'] } : failureOf(result));
} catch (error) {
  failed += 1;
  console.log(`FAIL script — ${error instanceof Error ? error.message : String(error)}`);
} finally {
  // ---- cleanup -------------------------------------------------------------------
  try {
    if (state.number && state.number > 0) {
      const pull = await getPull(state.number);
      if (pull?.status === 'active') {
        await ado('PATCH', `${repoApi}/pullrequests/${state.number}`, { query: { 'api-version': '7.1' }, body: { status: 'abandoned' } });
      }
    }
  } catch { /* best effort */ }
  for (const branch of state.branchesToDelete) {
    try {
      const ref = (await ado('GET', `${repoApi}/refs`, { query: { 'api-version': '7.1', filter: `heads/${branch}` } })).json?.value?.[0];
      if (!ref?.objectId) continue;
      const deleted = await ado('POST', `${repoApi}/refs`, {
        query: { 'api-version': '7.1' },
        body: [{ name: `refs/heads/${branch}`, oldObjectId: ref.objectId, newObjectId: ZERO }],
      });
      const ok = deleted.status === 200 && deleted.json?.value?.[0]?.success !== false;
      if (ok) console.log(`cleanup: branche ${branch} supprimée`);
      else console.log(`cleanup: branche ${branch} NON supprimée — ${deleted.text.slice(0, 140)}`);
    } catch (error) {
      console.log(`cleanup: branche ${branch} erreur ${String(error).slice(0, 100)}`);
    }
  }
  if (state.issueId) {
    const removed = await ado('DELETE', `/${encodeURIComponent(PROJECT)}/_apis/wit/workitems/${state.issueId}`, { query: { 'api-version': '7.1' } });
    console.log(`cleanup: work item #${state.issueId} ${removed.status < 300 ? 'supprimé (corbeille)' : `NON supprimé (HTTP ${removed.status})`}`);
  }
  if (state.number) console.log(`cleanup: PR #${state.number} laissée dans l'historique de ${PROJECT} (statut final : ${(await getPull(state.number))?.status})`);
  if (state.workDir) await rm(state.workDir, { recursive: true, force: true });
}

console.log(`live write check: ${passed} passed, ${failed} failed`);
process.exitCode = failed === 0 ? 0 : 1;
