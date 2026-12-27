// Read-only smoke test of the built extension against a real Azure DevOps organization.
// Usage: ADO_PAT=<personal access token> node scripts/live-smoke.mjs <organization>
// The token is only read from the environment and sent to https://<organization>.visualstudio.com.

import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OPENCHAMBER_HOST_CALLBACK_URL, SOURCE_CONTROL_OUTBOUND_PATH, SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS, SOURCE_CONTROL_PROVIDER_PATH,
} from '@openchamber/sdk';

const org = process.argv[2];
const token = process.env.ADO_PAT;
if (!org || !token) {
  console.error('usage: ADO_PAT=<token> node scripts/live-smoke.mjs <organization>');
  process.exit(2);
}

const instance = `https://${org}.visualstudio.com`;
const basic = `Basic ${Buffer.from(`pat:${token}`).toString('base64')}`;
const serviceEntry = fileURLToPath(new URL('../service/main.js', import.meta.url));

const listen = (server) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

const direct = async (pathname, query = {}) => {
  const url = new URL(instance + pathname);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { authorization: basic, accept: 'application/json' }, redirect: 'manual' });
  if (response.status >= 300) throw new Error(`HTTP ${response.status} on ${pathname}`);
  return response.json();
};

const handles = new Map();
const callback = createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', async () => {
    const grant = handles.get((request.headers.authorization ?? '').replace(/^Bearer /, ''));
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const reply = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
    if (pathname !== SOURCE_CONTROL_OUTBOUND_PATH || !grant) return reply(403, { error: { message: 'Unknown handle', code: 'HANDLE_UNKNOWN' } });
    try {
      const outbound = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (typeof outbound.path !== 'string' || !outbound.path.startsWith('/') || outbound.path.includes('..')) {
        return reply(403, { error: { message: 'Off the instance', code: 'OFF_ORIGIN' } });
      }
      const target = new URL(grant.origin + outbound.path);
      for (const [key, value] of Object.entries(outbound.query ?? {})) target.searchParams.set(key, value);
      const headers = { ...(outbound.headers ?? {}) };
      if (grant.token) headers.authorization = `Basic ${Buffer.from(`${grant.login}:${grant.token}`).toString('base64')}`;
      const answer = await fetch(target, {
        method: outbound.method,
        headers,
        ...(outbound.body !== undefined ? { body: outbound.body } : {}),
        redirect: 'manual',
      });
      const relayed = {};
      for (const [key, value] of Object.entries(Object.fromEntries(answer.headers.entries()))) {
        if (SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS.includes(key.toLowerCase())) relayed[key.toLowerCase()] = value;
      }
      reply(200, { status: answer.status, headers: relayed, body: await answer.text() });
    } catch (error) {
      reply(502, { error: { message: String(error), code: 'UPSTREAM_FAILED' } });
    }
  });
});
const callbackPort = await listen(callback);

const serviceToken = randomBytes(16).toString('hex');
const probe = createServer();
const servicePort = await listen(probe);
await new Promise((resolve) => probe.close(resolve));
let stderr = '';
const service = spawn(process.execPath, [serviceEntry], {
  env: {
    ...process.env,
    OPENCHAMBER_SERVICE_PORT: String(servicePort),
    OPENCHAMBER_SERVICE_TOKEN: serviceToken,
    [OPENCHAMBER_HOST_CALLBACK_URL]: `http://127.0.0.1:${callbackPort}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
service.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

const call = async (method, input, { token: callToken = token, user = null } = {}) => {
  const handle = randomBytes(32).toString('hex');
  handles.set(handle, { token: callToken, login: 'pat', origin: instance });
  try {
    const response = await fetch(`http://127.0.0.1:${servicePort}${SOURCE_CONTROL_PROVIDER_PATH}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${serviceToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        v: 1, requestId: `live-${handle.slice(0, 8)}`, method, provider: 'ext-azure-devops',
        session: { instance, handle, user }, input,
      }),
    });
    const envelope = await response.json();
    if (!response.ok) throw new Error(`service HTTP ${response.status}`);
    return envelope;
  } finally {
    handles.delete(handle);
  }
};

const work = await mkdtemp(path.join(tmpdir(), 'oc-ado-live-'));
let failures = 0;
const report = (label, value) => console.log(`${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
const step = async (label, run) => {
  try {
    return await run();
  } catch (error) {
    failures += 1;
    console.log(`${label}: FAILED ${String(error?.message ?? error).slice(0, 300)}`);
    return null;
  }
};

try {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const health = await fetch(`http://127.0.0.1:${servicePort}/health`, { headers: { authorization: `Bearer ${serviceToken}` } });
      if (health.ok) break;
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const probeResult = await step('auth.probe', () => call('auth.probe', {}, { token: null }));
  report('auth.probe.ok', probeResult?.ok === true ? (probeResult.data?.supported === true ? 'supported' : JSON.stringify(probeResult.data)) : JSON.stringify(probeResult?.error));

  const verified = await step('auth.verify', () => call('auth.verify', {}, { token }));
  if (!verified?.ok) {
    report('auth.verify', JSON.stringify(verified?.error));
    process.exitCode = 1;
  } else {
    const user = verified.data.user;
    report('auth.verify', { id: user.id, login: user.login, name: user.name ?? null });
    const sessionUser = { id: String(user.id), login: user.login };

    const projects = (await direct('/_apis/projects', { 'api-version': '7.1', $top: '30' })).value ?? [];
    report('projects', projects.length);

    let testedRepo = false;
    for (const project of projects.slice(0, 12)) {
      if (project.state && project.state !== 'wellFormed') continue;
      let repos = [];
      try {
        repos = (await direct(`/${encodeURIComponent(project.name)}/_apis/git/repositories`, { 'api-version': '7.1' })).value ?? [];
      } catch (error) {
        report(`repos(${project.name})`, String(error.message).slice(0, 120));
        continue;
      }
      for (const repo of repos.slice(0, 8)) {
        if (!repo.size) continue;
        const repoDir = await mkdtemp(path.join(tmpdir(), 'oc-ado-repo-'));
        try {
          execFileSync('git', ['init', '-q', repoDir]);
          const remote = `${instance}/${encodeURIComponent(project.name)}/_git/${encodeURIComponent(repo.name)}`;
          execFileSync('git', ['-C', repoDir, 'remote', 'add', 'origin', remote]);
          const read = { context: {}, directory: repoDir, remote: 'origin' };
          const listed = await call('listChangeRequests', { ...read, state: 'all', people: 'any', page: 1 }, { user: sessionUser });
          if (!listed.ok) {
            report(`list(${project.name}/${repo.name})`, JSON.stringify(listed.error));
            failures += 1;
            continue;
          }
          const items = listed.data.items ?? [];
          report(`list(${project.name}/${repo.name})`, { total: items.length, hasMore: listed.data.hasMore });
          testedRepo = true;
          if (items.length === 0) continue;

          const pr = items[0];
          report('first PR', { number: pr.number, state: pr.state, draft: pr.draft, owner: pr.project.owner, name: pr.project.name, headSha: Boolean(pr.headSha) });
          const contextResult = await call('changeRequestContext', { ...read, number: pr.number, includeDiff: true, includeTimeline: true, includeCIDetails: false }, { user: sessionUser });
          if (!contextResult.ok) {
            report('changeRequestContext', JSON.stringify(contextResult.error));
            failures += 1;
          } else {
            const context = contextResult.data;
            report('context', {
              issueComments: context.issueComments.length,
              reviewComments: context.reviewComments.length,
              files: context.files.length,
              diffChars: (context.diff ?? '').length,
              reviews: context.reviews?.length ?? null,
              reviewerStates: context.reviewerStates?.length ?? null,
              commits: context.commits?.length ?? null,
              verdicts: context.verdicts?.length ?? null,
              reviewThreadIdSample: context.reviewComments?.[0]?.thread?.id ?? null,
              reviewCommentPathSample: context.reviewComments?.[0]?.path ?? null,
              patchHeaderSample: (context.files?.[0]?.patch ?? '').split('\n')[0] ?? null,
            });
          }
          const patchResult = await call('readChangeRequestPatch', { ...read, number: pr.number }, { user: sessionUser });
          report('readChangeRequestPatch', patchResult.ok ? { patchChars: patchResult.data.patch.length, meta: patchResult.data.meta } : JSON.stringify(patchResult.error));
          if (!patchResult.ok) failures += 1;
          const firstFile = contextResult.ok ? contextResult.data.files?.[0] : null;
          if (firstFile) {
            const fileResult = await call('readChangeRequestFile', { ...read, number: pr.number, path: firstFile.path, status: firstFile.status === 'added' ? 'A' : firstFile.status === 'removed' ? 'D' : 'M' }, { user: sessionUser });
            report('readChangeRequestFile', fileResult.ok ? { originalChars: fileResult.data.original.length, modifiedChars: fileResult.data.modified.length } : JSON.stringify(fileResult.error));
            if (!fileResult.ok) failures += 1;
          }
          if (pr.state === 'open') {
            const statusResult = await call('changeRequestStatus', { ...read, branch: pr.head, force: false }, { user: sessionUser });
            report('changeRequestStatus', statusResult.ok ? { number: statusResult.data.changeRequest?.number ?? null, canMerge: statusResult.data.canMerge ?? null, defaultBranch: statusResult.data.defaultBranch ?? null } : JSON.stringify(statusResult.error));
            if (!statusResult.ok) failures += 1;
          }
          const branchesResult = await call('projectBranches', { ...read, project: { owner: pr.project.owner, name: pr.project.name } }, { user: sessionUser });
          report('projectBranches', branchesResult.ok ? { count: branchesResult.data.length, sample: branchesResult.data.slice(0, 3) } : JSON.stringify(branchesResult.error));
          if (!branchesResult.ok) failures += 1;
          const summariesResult = await call('liveSummaries', { refs: [{ owner: pr.project.owner, repo: pr.project.name, number: pr.number }], issueRefs: [] }, { user: sessionUser });
          report('liveSummaries', summariesResult.ok ? { count: summariesResult.data.summaries.length, state: summariesResult.data.summaries[0]?.state ?? null, mergeable: summariesResult.data.summaries[0]?.mergeable ?? null } : JSON.stringify(summariesResult.error));
          if (!summariesResult.ok) failures += 1;

          // Look through the page's PRs for one that exercises threads and reviews on real data.
          let best = null;
          for (const candidate of items.slice(0, 20)) {
            const result = await call('changeRequestContext', { ...read, number: candidate.number, includeDiff: false, includeTimeline: true, includeCIDetails: false }, { user: sessionUser });
            if (!result.ok) {
              report(`context(#${candidate.number})`, JSON.stringify(result.error));
              failures += 1;
              continue;
            }
            const c = result.data;
            const comments = (c.reviewComments?.length ?? 0) + (c.issueComments?.length ?? 0);
            const score = comments * 4 + (c.reviews?.length ?? 0) * 2 + (c.reviewerStates?.length ?? 0);
            if (!best || score > best.score) best = { score, number: candidate.number, c };
            if (comments > 0 && (c.reviews?.length ?? 0) > 0) break;
          }
          if (best && best.score > 0) {
            const c = best.c;
            report(`rich context(#${best.number})`, {
              issueComments: c.issueComments.length,
              reviewComments: c.reviewComments.length,
              reviews: c.reviews?.length ?? null,
              reviewerStates: c.reviewerStates?.length ?? null,
              verdicts: c.verdicts?.length ?? null,
              practiceThread: c.reviewComments?.find((comment) => comment.thread)?.thread ?? null,
              reviewPath: c.reviewComments?.find((comment) => comment.path)?.path ?? null,
              reviewLine: c.reviewComments?.find((comment) => comment.line != null)?.line ?? null,
            });
          } else {
            report('rich context', 'no PR on the first page had comments, reviews or reviewers');
          }
          if (best && best.score > 0) {
            const editable = [...best.c.issueComments, ...best.c.reviewComments].filter((comment) => comment.canUpdate).length;
            report(`editable own comments(#${best.number})`, { count: editable });
          }

          const selector = { owner: pr.project.owner, name: pr.project.name };
          const labelsResult = await call('listLabels', { ...read, project: selector }, { user: sessionUser });
          report('listLabels', labelsResult.ok ? { count: labelsResult.data.length, sample: labelsResult.data.slice(0, 5) } : JSON.stringify(labelsResult.error));
          if (!labelsResult.ok) failures += 1;
          const candidatesResult = await call('listReviewerCandidates', { ...read, project: selector }, { user: sessionUser });
          report('listReviewerCandidates', candidatesResult.ok ? { count: candidatesResult.data.length, sample: candidatesResult.data.slice(0, 3) } : JSON.stringify(candidatesResult.error));
          if (!candidatesResult.ok) failures += 1;

          const issuesResult = await call('listIssues', { ...read, state: 'open', people: 'any', page: 1 }, { user: sessionUser });
          if (!issuesResult.ok) {
            report('listIssues', JSON.stringify(issuesResult.error));
            failures += 1;
          } else {
            const issue = issuesResult.data.items?.[0];
            report('listIssues', {
              count: issuesResult.data.items?.length,
              hasMore: issuesResult.data.hasMore,
              first: issue ? { number: issue.number, state: issue.state, labels: issue.labels?.map((label) => label.name).slice(0, 3), urlShape: issue.url?.replace(/\/\d+$/, '/N') } : null,
            });
            if (issue) {
              const detailResult = await call('getIssue', { ...read, number: issue.number, project: selector }, { user: sessionUser });
              report('getIssue', detailResult.ok ? { number: detailResult.data.number, titleChars: detailResult.data.title?.length ?? 0, bodyChars: detailResult.data.body?.length ?? 0, labels: detailResult.data.labels?.length ?? 0 } : JSON.stringify(detailResult.error));
              if (!detailResult.ok) failures += 1;
              const commentsResult = await call('issueComments', { ...read, number: issue.number, project: selector }, { user: sessionUser });
              report('issueComments', commentsResult.ok ? { count: commentsResult.data.length, firstEditable: commentsResult.data.find((comment) => comment.canUpdate) ? true : false } : JSON.stringify(commentsResult.error));
              if (!commentsResult.ok) failures += 1;
            }
          }

          if (pr.state === 'open') {
            const ciResult = await call('changeRequestContext', { ...read, number: pr.number, includeDiff: false, includeTimeline: false, includeCIDetails: true }, { user: sessionUser });
            report('checks', ciResult.ok ? {
              summary: ciResult.data.ci?.summary ?? null,
              runs: (ciResult.data.ci?.runs ?? []).map((run) => `${run.name}:${run.status}:${run.conclusion}`),
            } : JSON.stringify(ciResult.error));
            if (!ciResult.ok) failures += 1;
          }
          break;
        } finally {
          await rm(repoDir, { recursive: true, force: true });
        }
      }
      if (testedRepo) break;
    }
    if (!testedRepo) {
      report('repo', 'no non-empty repository could be listed');
      failures += 1;
    }
  }
} finally {
  service.kill();
  callback.close();
  await rm(work, { recursive: true, force: true });
}
console.log(`live smoke finished with ${failures} failure(s)`);
if (stderr.trim()) console.log(`service stderr: ${stderr.trim().slice(0, 500)}`);
process.exitCode = failures === 0 ? 0 : 1;
