import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OPENCHAMBER_HOST_CALLBACK_URL,
  SOURCE_CONTROL_OUTBOUND_PATH,
  SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS,
  SOURCE_CONTROL_PROVIDER_PATH,
} from '@openchamber/sdk';
import { sourceControlProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import { createFakeAdo, INSTANCE, ME } from './fake-ado.mjs';

const serviceEntry = fileURLToPath(new URL('../service/main.js', import.meta.url));
export const PROVIDER = 'ext-azure-devops';
export const LOGGED_IN_USER = { id: ME.id, login: 'jane@example.com' };

const listen = (server) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

export const startHarness = async () => {
  const fake = createFakeAdo();
  const handles = new Map();
  const callback = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const grant = handles.get((request.headers.authorization ?? '').replace(/^Bearer /, ''));
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      const fail = (status, message, code) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message, code } }));
      };
      if (pathname !== SOURCE_CONTROL_OUTBOUND_PATH || !grant) return fail(403, 'Unknown handle', 'HANDLE_UNKNOWN');
      let outbound;
      try { outbound = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return fail(400, 'Malformed request', 'BAD_REQUEST'); }
      if (typeof outbound.path !== 'string' || !outbound.path.startsWith('/') || outbound.path.includes('..')) {
        return fail(403, 'Off the instance', 'OFF_ORIGIN');
      }
      const headers = { ...(outbound.headers ?? {}) };
      if (grant.token) {
        if (grant.scheme === 'basic') headers.authorization = `Basic ${Buffer.from(`${grant.login}:${grant.token}`).toString('base64')}`;
        else headers.authorization = `Bearer ${grant.token}`;
      }
      let result;
      try {
        result = grant.fake.handle({
          method: outbound.method,
          path: outbound.path,
          query: outbound.query ?? {},
          headers,
          body: outbound.body,
        });
      } catch (error) {
        return fail(500, String(error), 'FAKE_FAILED');
      }
      const relayed = {};
      for (const [key, value] of Object.entries(result.headers ?? {})) {
        if (SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS.includes(key.toLowerCase())) relayed[key.toLowerCase()] = value;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ status: result.status, headers: relayed, body: result.body }));
    });
  });
  const callbackPort = await listen(callback);

  const serviceToken = randomBytes(16).toString('hex');
  const probe = createServer();
  const servicePort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));

  const repoDir = await mkdtemp(path.join(tmpdir(), 'oc-ado-ext-'));
  execFileSync('git', ['init', '-q', repoDir]);
  execFileSync('git', ['-C', repoDir, 'remote', 'add', 'origin', `${INSTANCE}/Alpha/_git/Repo`]);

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

  const healthy = async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${servicePort}/health`, { headers: { authorization: `Bearer ${serviceToken}` } });
        if (response.ok) return;
      } catch {
        // not listening yet
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Service did not start. stderr: ${stderr}`);
  };
  await healthy();

  const setRemote = (url) => {
    execFileSync('git', ['-C', repoDir, 'remote', 'set-url', 'origin', url]);
  };

  const call = async (method, input, options = {}) => {
    const {
      token = 'good', user = LOGGED_IN_USER, instance = INSTANCE, origin = INSTANCE, handleFake = fake, login = 'pat',
    } = options;
    const handle = randomBytes(32).toString('hex');
    handles.set(handle, { token, login, scheme: 'basic', fake: handleFake, origin });
    try {
      const response = await fetch(`http://127.0.0.1:${servicePort}${SOURCE_CONTROL_PROVIDER_PATH}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${serviceToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          v: 1,
          requestId: `req-${handle.slice(0, 8)}`,
          method,
          provider: PROVIDER,
          session: { instance, handle, user },
          input,
        }),
      });
      if (response.status !== 200) throw new Error(`service answered HTTP ${response.status}: ${await response.text()} ${stderr}`);
      const envelope = schemas.envelope.parse(await response.json());
      return envelope;
    } finally {
      handles.delete(handle);
    }
  };

  const data = async (method, input, options) => {
    const result = await call(method, input, options);
    if (!result.ok) throw new Error(`${method}: ${result.error.message}`);
    const checked = schemas.data[method].safeParse(result.data);
    if (!checked.success) throw new Error(`${method} answered a malformed DTO: ${JSON.stringify(checked.error.issues?.[0])}\n${JSON.stringify(result.data).slice(0, 600)}`);
    return result.data;
  };

  const failure = async (method, input, options) => {
    const result = await call(method, input, options);
    if (result.ok) throw new Error(`${method} unexpectedly succeeded: ${JSON.stringify(result.data).slice(0, 300)}`);
    return result.error;
  };

  const stop = async () => {
    service.kill();
    await new Promise((resolve) => callback.close(resolve));
    await rm(repoDir, { recursive: true, force: true });
  };

  return { fake, repoDir, setRemote, call, data, failure, stop, stderr: () => stderr };
};
