// src/main.ts
import http from "node:http";

// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== void 0)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "TOO_MANY_NOTIFICATIONS",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_PATH = "/source-control";
var SOURCE_CONTROL_PROVIDER_WIRE_VERSION = 1;
var SOURCE_CONTROL_PROVIDER_METHODS = [
  "auth.verify",
  "auth.probe",
  "auth.status",
  "changeRequestStatus",
  "listChangeRequests",
  "changeRequestContext",
  "listIssues",
  "getIssue",
  "issueComments",
  "projectUpstream",
  "projectBranches",
  "listLabels",
  "listReviewerCandidates",
  "readChangeRequestPatch",
  "readChangeRequestFile",
  "liveSummaries",
  "readChangeRequestHead",
  "resolveChangeRequestSource",
  "reviewState",
  "mutation.resolveTarget",
  "mutation.perform",
  "mutation.reconcile"
];
var SOURCE_CONTROL_PROVIDER_ERROR_MESSAGE_MAX = 2e3;
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var OPENCHAMBER_HOST_CALLBACK_URL = "OPENCHAMBER_HOST_CALLBACK_URL";
var SOURCE_CONTROL_OUTBOUND_PATH = "/source-control/outbound";
var SOURCE_CONTROL_OUTBOUND_TIMEOUT_MS = 2e4;
var isSourceControlProviderMethod = (value) => SOURCE_CONTROL_PROVIDER_METHODS.some((method) => method === value);
var readSessionUser = (user) => {
  if (user === null)
    return null;
  if (Object(user) !== user || user === void 0)
    return void 0;
  const { id, login } = user;
  const isPositiveSafeIntegerId = typeof id === "number" && Number.isSafeInteger(id) && id > 0;
  const isBoundedStringId = typeof id === "string" && id.length > 0 && id.length <= 256;
  const validId = isPositiveSafeIntegerId || isBoundedStringId;
  if (!validId || String(login) !== login || login.length === 0)
    return void 0;
  return { id, login };
};
var readSession = (session) => {
  if (session === null)
    return null;
  if (Object(session) !== session || session === void 0)
    return void 0;
  const { instance, handle } = session;
  if (String(instance) !== instance || instance.length === 0 || String(handle) !== handle || handle.length === 0)
    return void 0;
  const user = readSessionUser(session.user);
  if (user === void 0)
    return void 0;
  return { instance, handle, user };
};
var readSourceControlProviderRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, method, provider, input } = wire;
  if (v !== SOURCE_CONTROL_PROVIDER_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (String(provider) !== provider || provider.length === 0)
    return null;
  if (String(method) !== method || !isSourceControlProviderMethod(method))
    return null;
  if (Object(input) !== input || Array.isArray(input))
    return null;
  const session = readSession(wire.session);
  if (session === void 0)
    return null;
  return { v: SOURCE_CONTROL_PROVIDER_WIRE_VERSION, requestId, method, provider, session, input };
};
var SourceControlForgeError = class extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "SourceControlForgeError";
    this.code = code;
    this.status = status;
  }
};
var postOutbound = async (url, handle, request, timeoutMs, fail) => {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${handle}`, "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs + 5e3)
    });
  } catch (error) {
    throw fail(`OpenChamber did not answer: ${error instanceof Error ? error.message : String(error)}`, "HOST_UNAVAILABLE", 0);
  }
  let answer2;
  try {
    answer2 = Object(await response.json());
  } catch {
    throw fail("OpenChamber answered with something other than JSON", "HOST_UNAVAILABLE", response.status);
  }
  if (!response.ok) {
    const message = answer2.error?.message;
    const code = answer2.error?.code;
    throw fail(String(message) === message && message.length > 0 ? message : `OpenChamber refused the request (${response.status})`, String(code) === code && code.length > 0 ? code : "OUTBOUND_REFUSED", response.status);
  }
  if (!Number.isSafeInteger(answer2.status) || String(answer2.body) !== answer2.body) {
    throw fail("OpenChamber relayed a malformed answer", "HOST_UNAVAILABLE", response.status);
  }
  const headers = {};
  for (const [name, text2] of Object.entries(Object(answer2.headers ?? {}))) {
    if (String(text2) === text2)
      headers[name] = text2;
  }
  return { status: Number(answer2.status), headers, body: answer2.body };
};
var createSourceControlForge = ({ env }) => {
  const base = env[OPENCHAMBER_HOST_CALLBACK_URL];
  if (!base)
    throw new Error(`${OPENCHAMBER_HOST_CALLBACK_URL} is not set: only a service that provides "source-control" can reach a forge.`);
  const url = `${base.replace(/\/+$/, "")}${SOURCE_CONTROL_OUTBOUND_PATH}`;
  return {
    request: (handle, request) => postOutbound(url, handle, request, SOURCE_CONTROL_OUTBOUND_TIMEOUT_MS, (message, code, status) => new SourceControlForgeError(message, code, status))
  };
};
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// src/ado.ts
import { execFile } from "node:child_process";

// src/core.ts
var CallError = class extends Error {
  status;
  code;
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var text = (input, key) => {
  const value = input[key];
  return String(value) === value ? value : "";
};
var integer = (input, key) => {
  const value = input[key];
  return Number.isSafeInteger(value) ? Number(value) : 0;
};
var objectOf = (input, key) => {
  const value = input[key];
  return Object(value) === value && !Array.isArray(value) && value !== null ? Object(value) : {};
};
var selectorOf = (input, key) => {
  const value = input[key];
  if (Object(value) !== value || Array.isArray(value) || value === null) return void 0;
  const object = Object(value);
  const owner = text(object, "owner");
  const name = text(object, "name") || text(object, "repo");
  return owner && name ? { owner, name } : void 0;
};
var isSystemCommentType = (value) => value === "system" || value === "codeChange" || value === 2 || value === 3;
var forgeUserOf = (raw) => {
  if (!raw || !raw.id) return null;
  const account = raw.properties?.Account?.$value;
  const unique = raw.uniqueName && !raw.uniqueName.startsWith("vstfs://") ? raw.uniqueName : void 0;
  const email = [account, unique].find((value) => typeof value === "string" && value.includes("@"));
  const name = raw.customDisplayName || raw.providerDisplayName || raw.displayName;
  const login = unique ?? account ?? name ?? String(raw.id);
  const user = { id: String(raw.id), login };
  if (name) user.name = name;
  if (email) user.email = email;
  return user;
};
var stripRef = (ref) => (ref ?? "").replace(/^refs\/heads\//, "");
var headRef = (branch) => branch.startsWith("refs/") ? branch : `refs/heads/${branch}`;
var relPath = (value) => (value ?? "").replace(/^\/+/, "");

// src/coords.ts
var isGitSeparator = (segment) => segment.toLowerCase() === "_git";
var parseSegments = (input) => {
  const segments = [...input];
  if (segments.length < 3 || segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  for (let index = segments.length - 2; index >= 1; index -= 1) {
    if (!isGitSeparator(segments[index])) continue;
    const project = segments[index - 1];
    const repo = segments[index + 1];
    if (!project || !repo) return null;
    return { segments, prefix: segments.slice(0, index - 1), project, repo };
  }
  return null;
};
var coordsFromBinding = (owner, name) => {
  if (!owner || !name) return null;
  const ownerParts = owner.split("/").filter(Boolean);
  if (ownerParts.length < 2) return null;
  return parseSegments([...ownerParts, name]);
};
var decodePath = (raw) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};
var parseRemote = (raw, instance) => {
  let origin;
  try {
    origin = new URL(instance);
  } catch {
    return null;
  }
  const value = raw.trim();
  if (!value) return null;
  let path;
  let protocol;
  const scp = value.includes("://") ? null : /^(?:[^@\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(value);
  if (scp) {
    if (scp[1].toLowerCase() !== origin.hostname.toLowerCase()) return null;
    path = scp[2];
    protocol = "ssh:";
  } else {
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol === "https:" || url.protocol === "http:") {
      if (url.host.toLowerCase() !== origin.host.toLowerCase()) return null;
      protocol = url.protocol;
    } else if (url.protocol === "ssh:" || url.protocol === "git:") {
      if (url.hostname.toLowerCase() !== origin.hostname.toLowerCase()) return null;
      protocol = "ssh:";
    } else {
      return null;
    }
    path = decodePath(url.pathname);
  }
  const trimmed = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  if (!trimmed) return null;
  const coords = parseSegments(trimmed.split("/"));
  return coords ? { coords, protocol } : null;
};
var encoded = (parts) => parts.map(encodeURIComponent).join("/");
var projectApiPath = (coords) => `/${encoded([...coords.prefix, coords.project])}/_apis`;
var repoApiPath = (coords) => `${projectApiPath(coords)}/git/repositories/${encodeURIComponent(coords.repo)}`;
var collectionApiPath = (coords) => coords.prefix.length ? `/${encoded(coords.prefix)}/_apis` : "/_apis";
var webRepoUrl = (instance, coords) => `${instance.replace(/\/+$/, "")}/${encoded(coords.segments)}`;

// src/ado.ts
var PR_LABELS_API = { "api-version": "7.1-preview.1" };
var WIT_COMMENTS_API = { "api-version": "7.1-preview.3" };
var API = { "api-version": "7.1" };
var cleanMessage = (message) => message.replace(/\s+/g, " ").trim().slice(0, 1500);
var authRedirect = () => new CallError(
  "Azure DevOps answered a sign-in redirect instead of data: the personal access token was refused or expired",
  403,
  "AUTH_REDIRECT"
);
var forgeFailure = (response) => {
  if (response.status >= 300 && response.status < 400) return authRedirect();
  let message = `Azure DevOps answered ${response.status}`;
  try {
    const parsed = JSON.parse(response.body);
    if (typeof parsed?.message === "string" && parsed.message.trim()) message = cleanMessage(parsed.message);
  } catch {
  }
  return new CallError(message, response.status);
};
var createAdo = (forge2) => {
  const request = (call, method, path, options = {}) => forge2.request(call.session.handle, {
    method,
    path,
    ...options.query ? { query: options.query } : {},
    headers: options.body !== void 0 ? { accept: "application/json", "content-type": options.contentType ?? "application/json" } : { accept: options.accept ?? "application/json" },
    ...options.body !== void 0 ? { body: JSON.stringify(options.body) } : {}
  });
  const api = async (call, method, path, options = {}) => {
    const response = await request(call, method, path, options);
    if (response.status >= 300) throw forgeFailure(response);
    if (!response.body) return null;
    try {
      return JSON.parse(response.body);
    } catch {
      throw new CallError("Azure DevOps answered a response that is not JSON", 502, "MALFORMED_RESPONSE");
    }
  };
  const remoteUrl = (directory, remote) => new Promise((resolve, reject) => {
    if (!directory || !remote) {
      reject(new CallError("A directory and a remote are required", 400));
      return;
    }
    execFile("git", ["-C", directory, "remote", "get-url", "--", remote], { timeout: 5e3 }, (error, stdout) => {
      if (error) reject(new CallError(`The remote "${remote}" could not be read`, 404, "REMOTE_NOT_FOUND"));
      else resolve(stdout.trim());
    });
  });
  const readConnectionUser = async (call, basePath) => {
    const key = `connection:${basePath}`;
    const cached = call.memo.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const data = await api(call, "GET", `${basePath}/connectionData`);
      const user = forgeUserOf(data?.authenticatedUser);
      if (!user) throw new CallError("Azure DevOps did not say which account the token belongs to", 502, "MALFORMED_RESPONSE");
      return user;
    })();
    call.memo.set(key, pending);
    return pending;
  };
  const currentUser = (call, coords) => readConnectionUser(call, collectionApiPath(coords));
  const readRepo = (call, coords) => api(call, "GET", repoApiPath(coords), { query: { ...API } });
  const readPull = (call, coords, number) => {
    if (!Number.isSafeInteger(number) || number < 1) throw new CallError("A pull request number is required", 400);
    return api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}`, { query: { ...API } });
  };
  const listPulls = async (call, coords, criteria, top, skip) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests`, {
      query: { ...API, ...criteria, $top: String(top), $skip: String(skip) }
    });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readThreads = async (call, coords, number) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}/threads`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readIterations = async (call, coords, number) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}/iterations`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const CHANGE_PAGE = 100;
  const CHANGE_PAGES_MAX = 50;
  const readIterationChanges = async (call, coords, number, iterationId) => {
    const entries = [];
    let top = CHANGE_PAGE;
    let skip = 0;
    for (let page = 0; page < CHANGE_PAGES_MAX; page += 1) {
      const data = await api(
        call,
        "GET",
        `${repoApiPath(coords)}/pullrequests/${number}/iterations/${iterationId}/changes`,
        { query: { ...API, $top: String(top), $skip: String(skip) } }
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
  const readItemText = async (call, coords, filePath, commitSha) => {
    if (!filePath || !commitSha) return null;
    const response = await request(call, "GET", `${repoApiPath(coords)}/items`, {
      query: {
        path: filePath,
        includeContent: "true",
        "versionDescriptor.version": commitSha,
        "versionDescriptor.versionType": "commit",
        ...API
      },
      accept: "text/plain"
    });
    if (response.status === 404) return null;
    if (response.status >= 300) throw forgeFailure(response);
    const body = response.body ?? "";
    return body.includes("\0") ? null : body;
  };
  const COMMIT_PAGE = 100;
  const COMMIT_PAGES_MAX = 10;
  const readCommits2 = async (call, coords, number) => {
    const commits = [];
    for (let page = 0; page < COMMIT_PAGES_MAX; page += 1) {
      const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}/commits`, {
        query: { ...API, $top: String(COMMIT_PAGE), $skip: String(page * COMMIT_PAGE) }
      });
      const batch = Array.isArray(data?.value) ? data.value : [];
      commits.push(...batch);
      if (batch.length < COMMIT_PAGE) return { commits, complete: true };
    }
    return { commits, complete: false };
  };
  const readBranchNames = async (call, coords) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/refs`, {
      query: { ...API, filter: "heads/", $top: "1000" }
    });
    return (Array.isArray(data?.value) ? data.value : []).flatMap((ref) => {
      const name = typeof ref?.name === "string" ? ref.name.replace(/^refs\/heads\//, "") : "";
      return name ? [name] : [];
    });
  };
  const readPrLabels = async (call, coords, number) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}/labels`, { query: { ...PR_LABELS_API } });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readPrStatuses = async (call, coords, number) => {
    const data = await api(call, "GET", `${repoApiPath(coords)}/pullrequests/${number}/statuses`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readPrBuilds = async (call, coords, number) => {
    const data = await api(call, "GET", `${projectApiPath(coords)}/build/builds`, {
      query: { ...API, branchName: `refs/pull/${number}/merge`, $top: "100", maxBuildsPerDefinition: "1" }
    });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readPolicyEvaluations = async (call, coords, projectId, codeReviewId) => {
    const artifactId = `vstfs:///CodeReview/CodeReviewId/${projectId}/${codeReviewId}`;
    const data = await api(call, "GET", `${projectApiPath(coords)}/policy/evaluations`, {
      query: { artifactId, "api-version": "7.1-preview.1" }
    });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readProjectTeams = async (call, projectId) => {
    const data = await api(call, "GET", `/_apis/projects/${encodeURIComponent(projectId)}/teams`, { query: { ...API } });
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readTeamMembers = async (call, projectId, teamId) => {
    const data = await api(
      call,
      "GET",
      `/_apis/projects/${encodeURIComponent(projectId)}/teams/${encodeURIComponent(teamId)}/members`,
      { query: { ...API } }
    );
    return Array.isArray(data?.value) ? data.value : [];
  };
  const readWorkItem = (call, coords, id) => {
    if (!Number.isSafeInteger(id) || id < 1) throw new CallError("A work item id is required", 400);
    return api(call, "GET", `${projectApiPath(coords)}/wit/workitems/${id}`, { query: { ...API } });
  };
  const WORKITEM_GET_BATCH_MAX = 200;
  const readWorkItemDescriptions = async (call, coords, ids) => {
    const wanted = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    const descriptions = /* @__PURE__ */ new Map();
    for (let start = 0; start < wanted.length; start += WORKITEM_GET_BATCH_MAX) {
      const chunk = wanted.slice(start, start + WORKITEM_GET_BATCH_MAX);
      const data = await api(call, "GET", `${projectApiPath(coords)}/wit/workitems`, {
        query: { ...API, ids: chunk.join(","), fields: "System.Description" }
      });
      for (const item of Array.isArray(data?.value) ? data.value : []) {
        const id = Number(item?.id);
        const description = item?.fields?.["System.Description"];
        if (Number.isSafeInteger(id) && typeof description === "string") descriptions.set(id, description);
      }
    }
    return descriptions;
  };
  const REVISION_PAGES_MAX = 40;
  const readLatestWorkItemRevisions = async (call, coords, fields) => {
    const collected = /* @__PURE__ */ new Map();
    let path = `${projectApiPath(coords)}/wit/reporting/workitemrevisions`;
    let continuationToken = null;
    for (let page = 0; page < REVISION_PAGES_MAX; page += 1) {
      const data = await api(call, "GET", path, {
        query: {
          ...API,
          "api-version": "7.1-preview.2",
          fields: fields.join(","),
          includeLatestOnly: "true",
          includeIdentityRef: "true",
          ...continuationToken ? { continuationToken } : {}
        }
      });
      const values = Array.isArray(data?.values) ? data.values : [];
      for (const entry of values) {
        const id = Number(entry?.id);
        if (!Number.isSafeInteger(id) || id < 1) continue;
        const previous = collected.get(id);
        if (!previous || Number(entry.rev ?? 0) >= Number(previous.rev ?? 0)) collected.set(id, entry);
      }
      if (data?.isLastBatch === true || values.length === 0) break;
      const link = typeof data?.nextLink === "string" ? data.nextLink : "";
      if (!link) break;
      let parsed;
      try {
        parsed = new URL(link);
      } catch {
        break;
      }
      continuationToken = parsed.searchParams.get("continuationToken");
      path = parsed.pathname;
      if (!continuationToken) break;
    }
    return [...collected.values()];
  };
  const WIT_COMMENT_PAGES_MAX = 25;
  const readWorkItemComments = async (call, coords, id) => {
    const comments = [];
    let continuationToken = "";
    for (let page = 0; page < WIT_COMMENT_PAGES_MAX; page += 1) {
      const data = await api(call, "GET", `${projectApiPath(coords)}/wit/workItems/${id}/comments`, {
        query: { ...WIT_COMMENTS_API, $top: "200", ...continuationToken ? { continuationToken } : {} }
      });
      if (Array.isArray(data?.comments)) comments.push(...data.comments);
      continuationToken = typeof data?.continuationToken === "string" ? data.continuationToken : "";
      if (!continuationToken) break;
    }
    return comments;
  };
  const readWorkItemTypeStates = async (call, coords, workItemType) => {
    const data = await api(
      call,
      "GET",
      `${projectApiPath(coords)}/wit/workitemtypes/${encodeURIComponent(workItemType)}/states`,
      { query: { ...API } }
    );
    return Array.isArray(data?.value) ? data.value : [];
  };
  const patchWorkItem = (call, coords, id, operations) => api(call, "PATCH", `${projectApiPath(coords)}/wit/workitems/${id}`, {
    query: { ...API },
    body: operations,
    contentType: "application/json-patch+json"
  });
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
    readCommits: readCommits2,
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
    witCommentsApi: WIT_COMMENTS_API
  };
};

// src/ci.ts
var BUILD_CONCLUSION = {
  succeeded: "success",
  failed: "failure",
  partiallysucceeded: "failure",
  canceled: "cancelled",
  cancelled: "cancelled",
  abandoned: "cancelled",
  skipped: "skipped"
};
var buildTime = (build) => Date.parse(build.startTime ?? build.queueTime ?? "") || 0;
var latestBuilds = (builds) => {
  const byDefinition = /* @__PURE__ */ new Map();
  for (const build of builds) {
    if (!build || !Number.isSafeInteger(Number(build.id))) continue;
    const key = String(build.definition?.id ?? build.definition?.name ?? build.id);
    const previous = byDefinition.get(key);
    if (!previous || buildTime(build) > buildTime(previous) || buildTime(build) === buildTime(previous) && Number(build.id) > Number(previous.id)) {
      byDefinition.set(key, build);
    }
  }
  return [...byDefinition.values()];
};
var buildRun = (call, build) => {
  const status = (build.status ?? "").toLowerCase();
  const result = (build.result ?? "").toLowerCase();
  const completed = status === "completed" || status === "cancelled";
  const runStatus = status === "inprogress" ? "in_progress" : status === "notstarted" || status === "postponed" ? "queued" : "completed";
  const run = {
    ...call.identity,
    id: String(build.id),
    name: build.definition?.name ?? `Build ${build.id}`,
    status: runStatus,
    conclusion: completed ? BUILD_CONCLUSION[result] ?? null : null
  };
  if (build.startTime) run.startedAt = build.startTime;
  if (completed && build.finishTime) run.completedAt = build.finishTime;
  const href = build._links?.web?.href;
  if (typeof href === "string" && href) run.detailsUrl = href;
  if (build.buildNumber) run.output = { title: `Build ${build.buildNumber}`, summary: result || status };
  return run;
};
var statusTime = (status) => [
  Date.parse(status.creationDate ?? status.updatedDate ?? "") || 0,
  Number(status.id) || 0
];
var latestStatuses = (statuses) => {
  const byContext = /* @__PURE__ */ new Map();
  for (const status of statuses) {
    if (!status) continue;
    const key = `${status.context?.genre ?? ""}\0${status.context?.name ?? ""}`;
    const previous = byContext.get(key);
    const [time, id] = statusTime(status);
    const [previousTime, previousId] = previous ? statusTime(previous) : [-1, -1];
    if (!previous || time > previousTime || time === previousTime && id >= previousId) byContext.set(key, status);
  }
  return [...byContext.values()];
};
var STATUS_STATE = {
  succeeded: { status: "completed", conclusion: "success" },
  failed: { status: "completed", conclusion: "failure" },
  error: { status: "completed", conclusion: "failure" },
  notapplicable: { status: "completed", conclusion: "skipped" },
  pending: { status: "in_progress", conclusion: null },
  notset: { status: "queued", conclusion: null }
};
var statusRun = (call, status) => {
  const name = status.context?.name || status.context?.genre || "status";
  const genre = status.context?.genre ?? "";
  const mapped = STATUS_STATE[(status.state ?? "notset").toLowerCase()] ?? { status: "queued", conclusion: null };
  const run = {
    ...call.identity,
    id: String(status.id ?? name),
    name,
    status: mapped.status,
    conclusion: mapped.conclusion
  };
  if (genre && genre.toLowerCase() !== name.toLowerCase()) run.application = { name: genre };
  if (status.creationDate) run.startedAt = status.creationDate;
  if (mapped.status === "completed") run.completedAt = status.updatedDate ?? status.creationDate;
  if (status.targetUrl) run.detailsUrl = status.targetUrl;
  if (status.description) run.output = { summary: status.description };
  return run;
};
var summarizeRuns = (runs) => {
  const counts = { success: 0, failure: 0, pending: 0, inProgress: 0, queued: 0 };
  let startedAt;
  for (const run of runs) {
    if (run.status === "in_progress") {
      counts.pending += 1;
      counts.inProgress += 1;
      if (run.startedAt && (!startedAt || run.startedAt < startedAt)) startedAt = run.startedAt;
      continue;
    }
    if (run.status === "queued" || run.status === "manual") {
      counts.pending += 1;
      counts.queued += 1;
      continue;
    }
    if (!run.conclusion) {
      counts.pending += 1;
      continue;
    }
    if (["success", "neutral", "skipped"].includes(run.conclusion)) counts.success += 1;
    else counts.failure += 1;
  }
  const total = counts.success + counts.failure + counts.pending;
  const state = counts.failure > 0 ? "failure" : counts.pending > 0 ? "pending" : total > 0 ? "success" : "unknown";
  const summary = { state, total, ...counts };
  if (startedAt) summary.startedAt = startedAt;
  return summary;
};
var BUILD_POLICY_TYPE_ID = "0609b952-1397-4640-95ec-e00a01b2c241";
var POLICY_STATE = {
  approved: { status: "completed", conclusion: "success" },
  rejected: { status: "completed", conclusion: "failure" },
  broken: { status: "completed", conclusion: "failure" },
  queued: { status: "queued", conclusion: null },
  running: { status: "in_progress", conclusion: null },
  notapplicable: { status: "completed", conclusion: "skipped" }
};
var policyRun = (call, evaluation) => {
  const type = evaluation.configuration?.type;
  if (type?.id === BUILD_POLICY_TYPE_ID || evaluation.configuration?.isEnabled === false) return null;
  const mapped = POLICY_STATE[(evaluation.status ?? "").toLowerCase()] ?? { status: "queued", conclusion: null };
  const name = type?.displayName || "Branch policy";
  const run = {
    ...call.identity,
    id: String(evaluation.evaluationId ?? `${type?.id ?? "policy"}:${name}`),
    name,
    status: mapped.status,
    conclusion: mapped.conclusion
  };
  if (evaluation.startedDate) run.startedAt = evaluation.startedDate;
  if (mapped.status === "completed" && evaluation.completedDate) run.completedAt = evaluation.completedDate;
  return run;
};
var buildCi = (call, builds, statuses, includeRuns, policies = []) => {
  const runs = [
    ...latestBuilds(builds).map((build) => buildRun(call, build)),
    ...latestStatuses(statuses).filter((status) => status.context?.name || status.context?.genre).map((status) => statusRun(call, status)),
    ...policies.flatMap((evaluation) => policyRun(call, evaluation) ?? [])
  ];
  const summary = summarizeRuns(runs);
  if (summary.total === 0) return null;
  return includeRuns ? { summary, runs } : { summary };
};

// node_modules/diff/libesm/diff/base.js
var Diff = class {
  diff(oldStr, newStr, options = {}) {
    let callback;
    if (typeof options === "function") {
      callback = options;
      options = {};
    } else if ("callback" in options) {
      callback = options.callback;
    }
    const oldString = this.castInput(oldStr, options);
    const newString = this.castInput(newStr, options);
    const oldTokens = this.removeEmpty(this.tokenize(oldString, options));
    const newTokens = this.removeEmpty(this.tokenize(newString, options));
    return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
  }
  diffWithOptionsObj(oldTokens, newTokens, options, callback) {
    var _a;
    const done = (value) => {
      value = this.postProcess(value, options);
      if (callback) {
        setTimeout(function() {
          callback(value);
        }, 0);
        return void 0;
      } else {
        return value;
      }
    };
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let editLength = 1;
    let maxEditLength = newLen + oldLen;
    if (options.maxEditLength != null) {
      maxEditLength = Math.min(maxEditLength, options.maxEditLength);
    }
    const maxExecutionTime = (_a = options.timeout) !== null && _a !== void 0 ? _a : Infinity;
    const abortAfterTimestamp = Date.now() + maxExecutionTime;
    const bestPath = [{ oldPos: -1, lastComponent: void 0 }];
    let newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
    if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
      return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
    }
    let minDiagonalToConsider = -Infinity, maxDiagonalToConsider = Infinity;
    const execEditLength = () => {
      for (let diagonalPath = Math.max(minDiagonalToConsider, -editLength); diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
        let basePath;
        const removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
        if (removePath) {
          bestPath[diagonalPath - 1] = void 0;
        }
        let canAdd = false;
        if (addPath) {
          const addPathNewPos = addPath.oldPos - diagonalPath;
          canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
        }
        const canRemove = removePath && removePath.oldPos + 1 < oldLen;
        if (!canAdd && !canRemove) {
          bestPath[diagonalPath] = void 0;
          continue;
        }
        if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) {
          basePath = this.addToPath(addPath, true, false, 0, options);
        } else {
          basePath = this.addToPath(removePath, false, true, 1, options);
        }
        newPos = this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
        if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
          return done(this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
        } else {
          bestPath[diagonalPath] = basePath;
          if (basePath.oldPos + 1 >= oldLen) {
            maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
          }
          if (newPos + 1 >= newLen) {
            minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
          }
        }
      }
      editLength++;
    };
    if (callback) {
      (function exec() {
        setTimeout(function() {
          if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) {
            return callback(void 0);
          }
          if (!execEditLength()) {
            exec();
          }
        }, 0);
      })();
    } else {
      while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
        const ret = execEditLength();
        if (ret) {
          return ret;
        }
      }
    }
  }
  addToPath(path, added, removed, oldPosInc, options) {
    const last = path.lastComponent;
    if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: last.count + 1, added, removed, previousComponent: last.previousComponent }
      };
    } else {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: 1, added, removed, previousComponent: last }
      };
    }
  }
  extractCommon(basePath, newTokens, oldTokens, diagonalPath, options) {
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
    while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
      newPos++;
      oldPos++;
      commonCount++;
      if (options.oneChangePerToken) {
        basePath.lastComponent = { count: 1, previousComponent: basePath.lastComponent, added: false, removed: false };
      }
    }
    if (commonCount && !options.oneChangePerToken) {
      basePath.lastComponent = { count: commonCount, previousComponent: basePath.lastComponent, added: false, removed: false };
    }
    basePath.oldPos = oldPos;
    return newPos;
  }
  equals(left, right, options) {
    if (options.comparator) {
      return options.comparator(left, right);
    } else {
      return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
    }
  }
  removeEmpty(array) {
    const ret = [];
    for (let i = 0; i < array.length; i++) {
      if (array[i]) {
        ret.push(array[i]);
      }
    }
    return ret;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  castInput(value, options) {
    return value;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  tokenize(value, options) {
    return Array.from(value);
  }
  join(chars) {
    return chars.join("");
  }
  postProcess(changeObjects, options) {
    return changeObjects;
  }
  get useLongestToken() {
    return false;
  }
  buildValues(lastComponent, newTokens, oldTokens) {
    const components = [];
    let nextComponent;
    while (lastComponent) {
      components.push(lastComponent);
      nextComponent = lastComponent.previousComponent;
      delete lastComponent.previousComponent;
      lastComponent = nextComponent;
    }
    components.reverse();
    const componentLen = components.length;
    let componentPos = 0, newPos = 0, oldPos = 0;
    for (; componentPos < componentLen; componentPos++) {
      const component = components[componentPos];
      if (!component.removed) {
        if (!component.added && this.useLongestToken) {
          let value = newTokens.slice(newPos, newPos + component.count);
          value = value.map(function(value2, i) {
            const oldValue = oldTokens[oldPos + i];
            return oldValue.length > value2.length ? oldValue : value2;
          });
          component.value = this.join(value);
        } else {
          component.value = this.join(newTokens.slice(newPos, newPos + component.count));
        }
        newPos += component.count;
        if (!component.added) {
          oldPos += component.count;
        }
      } else {
        component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
        oldPos += component.count;
      }
    }
    return components;
  }
};

// node_modules/diff/libesm/diff/line.js
var LineDiff = class extends Diff {
  constructor() {
    super(...arguments);
    this.tokenize = tokenize;
  }
  equals(left, right, options) {
    if (options.ignoreWhitespace) {
      if (!options.newlineIsToken || !left.includes("\n")) {
        left = left.trim();
      }
      if (!options.newlineIsToken || !right.includes("\n")) {
        right = right.trim();
      }
    } else if (options.ignoreNewlineAtEof && !options.newlineIsToken) {
      if (left.endsWith("\n")) {
        left = left.slice(0, -1);
      }
      if (right.endsWith("\n")) {
        right = right.slice(0, -1);
      }
    }
    return super.equals(left, right, options);
  }
};
var lineDiff = new LineDiff();
function diffLines(oldStr, newStr, options) {
  return lineDiff.diff(oldStr, newStr, options);
}
function tokenize(value, options) {
  if (options.stripTrailingCr) {
    value = value.replace(/\r\n/g, "\n");
  }
  const retLines = [], linesAndNewlines = value.split(/(\n|\r\n)/);
  if (!linesAndNewlines[linesAndNewlines.length - 1]) {
    linesAndNewlines.pop();
  }
  for (let i = 0; i < linesAndNewlines.length; i++) {
    const line = linesAndNewlines[i];
    if (i % 2 && !options.newlineIsToken) {
      retLines[retLines.length - 1] += line;
    } else {
      retLines.push(line);
    }
  }
  return retLines;
}

// node_modules/diff/libesm/patch/create.js
function structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
  let optionsObj;
  if (!options) {
    optionsObj = {};
  } else if (typeof options === "function") {
    optionsObj = { callback: options };
  } else {
    optionsObj = options;
  }
  if (typeof optionsObj.context === "undefined") {
    optionsObj.context = 4;
  }
  const context = optionsObj.context;
  if (optionsObj.newlineIsToken) {
    throw new Error("newlineIsToken may not be used with patch-generation functions, only with diffing functions");
  }
  if (!optionsObj.callback) {
    return diffLinesResultToPatch(diffLines(oldStr, newStr, optionsObj));
  } else {
    const { callback } = optionsObj;
    diffLines(oldStr, newStr, Object.assign(Object.assign({}, optionsObj), { callback: (diff) => {
      const patch = diffLinesResultToPatch(diff);
      callback(patch);
    } }));
  }
  function diffLinesResultToPatch(diff) {
    if (!diff) {
      return;
    }
    diff.push({ value: "", lines: [] });
    function contextLines(lines) {
      return lines.map(function(entry) {
        return " " + entry;
      });
    }
    const hunks = [];
    let oldRangeStart = 0, newRangeStart = 0, curRange = [], oldLine = 1, newLine = 1;
    for (let i = 0; i < diff.length; i++) {
      const current = diff[i], lines = current.lines || splitLines(current.value);
      current.lines = lines;
      if (current.added || current.removed) {
        if (!oldRangeStart) {
          const prev = diff[i - 1];
          oldRangeStart = oldLine;
          newRangeStart = newLine;
          if (prev) {
            curRange = context > 0 ? contextLines(prev.lines.slice(-context)) : [];
            oldRangeStart -= curRange.length;
            newRangeStart -= curRange.length;
          }
        }
        for (const line of lines) {
          curRange.push((current.added ? "+" : "-") + line);
        }
        if (current.added) {
          newLine += lines.length;
        } else {
          oldLine += lines.length;
        }
      } else {
        if (oldRangeStart) {
          if (lines.length <= context * 2 && i < diff.length - 2) {
            for (const line of contextLines(lines)) {
              curRange.push(line);
            }
          } else {
            const contextSize = Math.min(lines.length, context);
            for (const line of contextLines(lines.slice(0, contextSize))) {
              curRange.push(line);
            }
            const hunk = {
              oldStart: oldRangeStart,
              oldLines: oldLine - oldRangeStart + contextSize,
              newStart: newRangeStart,
              newLines: newLine - newRangeStart + contextSize,
              lines: curRange
            };
            hunks.push(hunk);
            oldRangeStart = 0;
            newRangeStart = 0;
            curRange = [];
          }
        }
        oldLine += lines.length;
        newLine += lines.length;
      }
    }
    for (const hunk of hunks) {
      for (let i = 0; i < hunk.lines.length; i++) {
        if (hunk.lines[i].endsWith("\n")) {
          hunk.lines[i] = hunk.lines[i].slice(0, -1);
        } else {
          hunk.lines.splice(i + 1, 0, "\\ No newline at end of file");
          i++;
        }
      }
    }
    return {
      oldFileName,
      newFileName,
      oldHeader,
      newHeader,
      hunks
    };
  }
}
function splitLines(text2) {
  const hasTrailingNl = text2.endsWith("\n");
  const result = text2.split("\n").map((line) => line + "\n");
  if (hasTrailingNl) {
    result.pop();
  } else {
    result.push(result.pop().slice(0, -1));
  }
  return result;
}

// src/diff.ts
var buildFilePatch = (change) => {
  const oldPath = change.previousPath ?? change.path;
  const newPath = change.path;
  const lines = [`diff --git a/${oldPath} b/${newPath}`];
  if (change.status === "added") lines.push("new file mode 100644");
  if (change.status === "removed") lines.push("deleted file mode 100644");
  if (change.status === "renamed") {
    lines.push(`rename from ${oldPath}`, `rename to ${newPath}`);
  }
  if (change.binary) {
    const from = change.status === "added" ? "/dev/null" : `a/${oldPath}`;
    const to = change.status === "removed" ? "/dev/null" : `b/${newPath}`;
    lines.push(`Binary files ${from} and ${to} differ`);
    return { patch: `${lines.join("\n")}
`, additions: 0, deletions: 0 };
  }
  const original = change.status === "added" ? "" : change.original;
  const modified = change.status === "removed" ? "" : change.modified;
  const { hunks } = structuredPatch(oldPath, newPath, original, modified, void 0, void 0, { context: 3 });
  let additions = 0;
  let deletions = 0;
  if (hunks.length > 0) {
    lines.push(change.status === "added" ? "--- /dev/null" : `--- a/${oldPath}`);
    lines.push(change.status === "removed" ? "+++ /dev/null" : `+++ b/${newPath}`);
    for (const hunk of hunks) {
      lines.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`);
      for (const line of hunk.lines) {
        lines.push(line);
        if (line.startsWith("+")) additions += 1;
        else if (line.startsWith("-")) deletions += 1;
      }
    }
  }
  return { patch: `${lines.join("\n")}
`, additions, deletions };
};

// src/mapping.ts
var projectOf = (call, coords, repo) => {
  const url = webRepoUrl(call.session.instance, coords);
  const project = {
    ...call.identity,
    id: String(repo.id ?? coords.segments.join("/")),
    owner: coords.segments.slice(0, -1).join("/"),
    name: coords.repo,
    url,
    cloneUrl: url
  };
  const branch = stripRef(repo.defaultBranch);
  if (branch) project.defaultBranch = branch;
  return project;
};
var repoAtCoords = async (call, ado2, coords) => {
  const repo = await ado2.readRepo(call, coords);
  return { coords, repo, project: projectOf(call, coords, repo) };
};
var resolveRepo = async (call, ado2, directory, remote, selector) => {
  let coords;
  if (selector) {
    coords = coordsFromBinding(selector.owner, selector.name);
    if (!coords) throw new CallError("The repository coordinates are not an Azure DevOps repository address", 400, "INVALID_REPOSITORY");
  } else {
    coords = parseRemote(await ado2.remoteUrl(directory, remote), call.session.instance)?.coords ?? null;
    if (!coords) throw new CallError(`The remote "${remote}" is not an Azure DevOps repository on ${call.session.instance}`, 404, "REMOTE_NOT_FOUND");
  }
  return repoAtCoords(call, ado2, coords);
};
var compactProject = (project) => ({ id: project.id, owner: project.owner, name: project.name });
var mapUser = (call, raw) => {
  const mapped = forgeUserOf(raw);
  if (!mapped) return null;
  const user = { ...call.identity, id: String(mapped.id), username: mapped.login };
  if (mapped.name) user.name = mapped.name;
  if (mapped.email) user.email = mapped.email;
  return user;
};
var pullState = (raw) => {
  const status = (raw.status ?? "").toLowerCase();
  if (status === "completed") return "merged";
  if (status === "abandoned") return "closed";
  return "open";
};
var mapPull = (call, raw, project) => {
  const number = Number(raw.pullRequestId) || 0;
  const request = {
    ...call.identity,
    id: `${project.id}#${number}`,
    number,
    project,
    title: raw.title ?? "",
    url: `${project.url}/pullrequest/${number}`,
    state: pullState(raw),
    draft: raw.isDraft === true,
    base: stripRef(raw.targetRefName),
    head: stripRef(raw.sourceRefName),
    author: mapUser(call, raw.createdBy),
    labels: (Array.isArray(raw.labels) ? raw.labels : []).filter((label) => label && label.active !== false && typeof label.name === "string").map((label) => ({ name: String(label.name) }))
  };
  if (typeof raw.description === "string") request.body = raw.description;
  const headSha = raw.lastMergeSourceCommit?.commitId?.toLowerCase();
  if (headSha) request.headSha = headSha;
  if (raw.creationDate) request.createdAt = raw.creationDate;
  if (raw.closedDate) request.updatedAt = raw.closedDate;
  if (request.state === "open") {
    const mergeStatus = (raw.mergeStatus ?? "").toLowerCase();
    request.mergeable = mergeStatus === "succeeded" ? true : mergeStatus === "conflicts" ? false : null;
    request.mergeableState = mergeStatus === "succeeded" ? "clean" : mergeStatus === "conflicts" ? "dirty" : "unknown";
  }
  return request;
};
var THREAD_STATUS = /* @__PURE__ */ new Map([
  [1, "active"],
  [2, "fixed"],
  [3, "wontFix"],
  [4, "closed"],
  [5, "byDesign"],
  [6, "pending"]
]);
var threadStatusOf = (value) => {
  if (typeof value === "string") return value.toLowerCase();
  if (typeof value === "number") return THREAD_STATUS.get(value) ?? "active";
  return "active";
};
var RESOLVED_STATUSES = /* @__PURE__ */ new Set(["fixed", "wontfix", "closed", "bydesign"]);
var isResolvedThread = (status) => RESOLVED_STATUSES.has(status.toLowerCase());
var mapThreads = (call, threads, pull, open) => {
  const issueComments = [];
  const reviewComments = [];
  for (const thread of threads) {
    if (!thread || thread.isDeleted === true) continue;
    const status = threadStatusOf(thread.status);
    if (status === "pending" || status === "unknown") continue;
    const threadId = Number(thread.id);
    if (!Number.isSafeInteger(threadId)) continue;
    const comments = (Array.isArray(thread.comments) ? thread.comments : []).filter((comment) => comment && comment.isDeleted !== true && !isSystemCommentType(comment.commentType) && typeof comment.content === "string" && Number.isSafeInteger(Number(comment.id))).sort((left, right) => Number(left.id) - Number(right.id));
    if (comments.length === 0) continue;
    const firstId = Number(comments[0].id);
    const context = thread.threadContext;
    const anchored = Boolean(context && (context.filePath || context.rightFileStart || context.rightFileEnd || context.leftFileStart || context.leftFileEnd));
    const anchorPath = relPath(context?.filePath);
    const line = context?.rightFileStart?.line ?? context?.rightFileEnd?.line ?? context?.leftFileStart?.line ?? context?.leftFileEnd?.line ?? null;
    const resolved = isResolvedThread(status);
    for (const raw of comments) {
      const comment = {
        ...call.identity,
        // Azure DevOps comment ids are only unique inside their thread, while
        // OpenChamber later hands this id back to edit or delete the comment.
        id: `${threadId}:${raw.id}`,
        url: `${pull.url}?_a=files&discussionId=${threadId}`,
        body: raw.content ?? "",
        author: mapUser(call, raw.author)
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
          canResolve: open
        };
        reviewComments.push(comment);
      } else {
        issueComments.push(comment);
      }
    }
  }
  const commentSeq = (id) => Number(id.slice(id.lastIndexOf(":") + 1)) || 0;
  const chronological = (left, right) => String(left.createdAt ?? "").localeCompare(String(right.createdAt ?? "")) || commentSeq(left.id) - commentSeq(right.id) || left.id.localeCompare(right.id);
  issueComments.sort(chronological);
  reviewComments.sort(chronological);
  return { issueComments, reviewComments };
};
var mapReviewers = (call, raw, pullUrl) => {
  const reviewers = [];
  const reviewerStates = [];
  const reviews = [];
  const verdicts = [];
  const seen = /* @__PURE__ */ new Set();
  for (const rawReviewer of raw.reviewers ?? []) {
    if (!rawReviewer || rawReviewer.isContainer === true) continue;
    const user = mapUser(call, rawReviewer);
    if (!user || seen.has(user.id)) continue;
    seen.add(user.id);
    reviewers.push(user);
    const vote = Number(rawReviewer.vote) || 0;
    const state = vote >= 5 ? "approved" : vote <= -5 ? "changes_requested" : "pending";
    reviewerStates.push({ user: { id: user.id, username: user.username }, state });
    if (state !== "pending") {
      reviews.push({ id: user.id, state, author: { login: user.username }, submittedAt: null });
      verdicts.push({ state, author: user, createdAt: null, url: pullUrl });
    }
  }
  return { reviewers, reviewerStates, reviews, verdicts };
};
var CHANGE_CONCURRENCY = 6;
var changeTokens = (entry) => (entry.changeType ?? "").toLowerCase().split(",").map((token) => token.trim()).filter(Boolean);
var groupChanges = (entries) => {
  const groups = /* @__PURE__ */ new Map();
  entries.forEach((entry, index) => {
    if (!entry || entry.item?.isFolder === true || entry.item?.gitObjectType === "tree") return;
    if (!entry.item?.path) return;
    const key = entry.changeTrackingId !== void 0 && entry.changeTrackingId !== null ? String(entry.changeTrackingId) : `i${index}`;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  });
  const changes = [];
  for (const group of groups.values()) {
    const tokens = new Set(group.flatMap(changeTokens));
    const renamed = ["rename", "sourcerename", "targetrename"].some((token) => tokens.has(token));
    const current = group.find((entry) => changeTokens(entry).some((token) => ["rename", "targetrename", "add", "edit", "undelete", "branch", "merge"].includes(token))) ?? group[group.length - 1];
    const path = relPath(current?.item?.path);
    if (!path) continue;
    if (renamed) {
      const source = group.map((entry) => relPath(entry.sourceServerItem || (changeTokens(entry).includes("sourcerename") ? entry.item?.path : ""))).find(Boolean);
      let previousPath = source ?? "";
      if (!previousPath) {
        const other = group.find((entry) => {
          const candidate = relPath(entry.item?.path);
          return candidate && candidate !== path;
        });
        previousPath = relPath(other?.item?.path);
      }
      changes.push(previousPath && previousPath !== path ? { path, previousPath, status: "renamed" } : { path, status: "renamed" });
      continue;
    }
    if (tokens.has("add")) changes.push({ path, status: "added" });
    else if (tokens.has("delete")) changes.push({ path, status: "removed" });
    else changes.push({ path, status: "modified" });
  }
  return changes;
};
var MAX_DIFF_FILES = 200;
var MAX_DIFF_BYTES = 3e6;
var pickLatestIteration = (iterations) => {
  let latest = null;
  for (const iteration of iterations) {
    const id = Number(iteration?.id);
    if (!Number.isSafeInteger(id) || id < 1) continue;
    if (!latest || id > Number(latest.id)) latest = iteration;
  }
  return latest;
};
var readPrDiff = async (call, ado2, coords, raw, limits = {}) => {
  const number = Number(raw.pullRequestId) || 0;
  const iterations = await ado2.readIterations(call, coords, number);
  const latest = pickLatestIteration(iterations);
  if (!latest || !latest.id) return { files: [], patch: "", baseSha: "", headSha: "" };
  const baseSha = (latest.commonRefCommit?.commitId ?? iterations[0]?.commonRefCommit?.commitId ?? "").toLowerCase();
  const headSha = (raw.lastMergeSourceCommit?.commitId ?? latest.sourceRefCommit?.commitId ?? "").toLowerCase();
  const entries = await ado2.readIterationChanges(call, coords, number, Number(latest.id));
  const descriptors = groupChanges(entries);
  const files = descriptors.map((descriptor) => ({ path: descriptor.path, status: descriptor.status }));
  const maxFiles = limits.maxFiles ?? MAX_DIFF_FILES;
  const maxBytes = limits.maxBytes ?? MAX_DIFF_BYTES;
  const work = descriptors.slice(0, maxFiles);
  const built = new Array(work.length).fill(null);
  let cursor = 0;
  const worker = async () => {
    for (; ; ) {
      const index = cursor;
      cursor += 1;
      if (index >= work.length) return;
      const descriptor = work[index];
      const [original, modified] = await Promise.all([
        descriptor.status === "added" ? Promise.resolve("") : ado2.readItemText(call, coords, `/${descriptor.previousPath ?? descriptor.path}`, baseSha),
        descriptor.status === "removed" ? Promise.resolve("") : ado2.readItemText(call, coords, `/${descriptor.path}`, headSha)
      ]);
      const binary = descriptor.status !== "added" && original === null || descriptor.status !== "removed" && modified === null;
      const change = {
        path: descriptor.path,
        ...descriptor.previousPath ? { previousPath: descriptor.previousPath } : {},
        status: descriptor.status,
        original: original ?? "",
        modified: modified ?? "",
        binary
      };
      built[index] = buildFilePatch(change);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CHANGE_CONCURRENCY, work.length) }, worker));
  let patch = "";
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
var readPullBaseHead = async (call, ado2, coords, raw) => {
  const iterations = await ado2.readIterations(call, coords, Number(raw.pullRequestId) || 0);
  const latest = pickLatestIteration(iterations);
  const baseSha = (latest?.commonRefCommit?.commitId ?? iterations[0]?.commonRefCommit?.commitId ?? "").toLowerCase();
  const headSha = raw.lastMergeSourceCommit?.commitId?.toLowerCase() ?? "";
  return { baseSha, headSha };
};
var WORK_ITEM_FIELDS = [
  "System.Id",
  "System.Title",
  "System.Description",
  "System.State",
  "System.WorkItemType",
  "System.CreatedBy",
  "System.CreatedDate",
  "System.ChangedBy",
  "System.ChangedDate",
  "System.AssignedTo",
  "System.Tags",
  "System.AreaPath"
];
var WORK_ITEM_LIST_FIELDS = WORK_ITEM_FIELDS.filter((field) => field !== "System.Description");
var CLOSED_WORK_ITEM_STATES = /* @__PURE__ */ new Set(["closed", "done", "removed", "completed", "cut"]);
var isClosedWorkItemState = (state) => typeof state === "string" && CLOSED_WORK_ITEM_STATES.has(state.trim().toLowerCase());
var workItemState = (fields) => isClosedWorkItemState(fields["System.State"]) ? "closed" : "open";
var workItemTags = (fields) => {
  const raw = fields["System.Tags"];
  if (typeof raw !== "string") return [];
  return [...new Set(raw.split(";").map((tag) => tag.trim()).filter(Boolean))];
};
var LOOKS_LIKE_HTML = /<\/?(?:p|div|br|ul|ol|li|b|strong|em|i|code|pre|h[1-6]|table|tr|td|span)\b[^>]*>/i;
var descriptionText = (value) => {
  if (typeof value !== "string") return "";
  if (!LOOKS_LIKE_HTML.test(value)) return value;
  return value.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&amp;/gi, "&").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
};
var storedDescription = (fields) => typeof fields["System.Description"] === "string" ? fields["System.Description"] : "";
var workItemWebUrl = (instance, coords, raw) => {
  const href = raw._links?.html?.href;
  if (typeof href === "string" && href) return href;
  const projectPath = [...coords.prefix, coords.project].map(encodeURIComponent).join("/");
  return `${instance.replace(/\/+$/, "")}/${projectPath}/_workitems/edit/${raw.id}`;
};
var mapWorkItem = (call, raw, project, coords) => {
  const id = Number(raw?.id);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const fields = raw.fields ?? {};
  const issue = {
    ...call.identity,
    id: String(id),
    number: id,
    project,
    title: typeof fields["System.Title"] === "string" ? fields["System.Title"] : "",
    url: workItemWebUrl(call.session.instance, coords, raw),
    state: workItemState(fields),
    author: mapUser(call, fields["System.CreatedBy"]),
    labels: workItemTags(fields).map((name) => ({ name }))
  };
  if (typeof fields["System.Description"] === "string") issue.body = descriptionText(fields["System.Description"]);
  const assigned = fields["System.AssignedTo"];
  if (assigned && typeof assigned === "object" && !Array.isArray(assigned)) {
    const user = mapUser(call, assigned);
    if (user) issue.assignees = [user];
  }
  if (typeof fields["System.CreatedDate"] === "string") issue.createdAt = fields["System.CreatedDate"];
  if (typeof fields["System.ChangedDate"] === "string") issue.updatedAt = fields["System.ChangedDate"];
  return issue;
};
var mapWorkItemComment = (call, raw, issueUrl, viewerId) => {
  const id = Number(raw?.id);
  if (!Number.isSafeInteger(id)) return null;
  const comment = {
    ...call.identity,
    id: String(id),
    url: `${issueUrl}#comment-${id}`,
    body: typeof raw.text === "string" ? raw.text : "",
    author: mapUser(call, raw.createdBy)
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

// src/main.ts
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
var serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!port || !serviceToken) {
  console.error("OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required");
  process.exit(1);
}
var forge = createSourceControlForge({ env: process.env });
var ado = createAdo(forge);
var PAGE_SIZE = 20;
var QUERY_SCAN_PAGES = 5;
var QUERY_SCAN_SIZE = 50;
var CONTEXT_DIFF_LIMIT = { maxFiles: 60, maxBytes: 12e5 };
var PATCH_LIMIT = { maxFiles: 200, maxBytes: 4e6 };
var unsupported = async (_call, _input, request) => {
  throw new CallError(`${request.method} is not something this Git host offers`, 501, "UNSUPPORTED");
};
var voteOfVerdict = (verdict) => verdict === "approve" ? 10 : -10;
var readNames = (normalized) => {
  const value = normalized.names;
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry) => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()))].sort();
};
var sameStringSet = (left, right) => {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
};
var activeLabelNames = (labels) => [...new Set(labels.filter((label) => label && label.active !== false && typeof label.name === "string" && label.name.trim()).map((label) => String(label.name).trim()))];
var ADO_LIST_DESCRIPTION_LIMIT = 400;
var mapListedPulls = async (call, coords, project, pulls) => {
  const items = pulls.map((pull) => mapPull(call, pull, project));
  const work = items.filter((_item, index) => {
    const description = pulls[index]?.description;
    return typeof description === "string" && description.length >= ADO_LIST_DESCRIPTION_LIMIT;
  });
  let cursor = 0;
  const worker = async () => {
    for (; ; ) {
      const item = work[cursor];
      cursor += 1;
      if (!item) return;
      const full = await ado.readPull(call, coords, item.number);
      if (typeof full.description === "string") item.body = full.description;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, work.length) }, worker));
  return items;
};
var findCommentThread = (threads, commentRef) => {
  const match = /^(\d{1,20}):(\d{1,20})$/.exec(commentRef);
  if (!match) return null;
  const thread = threads.find((entry) => String(entry.id) === match[1]);
  const comment = thread?.comments?.find((entry) => Number(entry.id) === Number(match[2]));
  return thread && comment ? { thread, comment } : null;
};
var sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});
var pollPullUntil = async (call, coords, number, done, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let raw = await ado.readPull(call, coords, number);
  while (!done(raw) && Date.now() < deadline) {
    await sleep(750);
    raw = await ado.readPull(call, coords, number);
  }
  return raw;
};
var newestPull = (pulls) => pulls.reduce((best, pull) => !best || (Number(pull.pullRequestId) || 0) > (Number(best.pullRequestId) || 0) ? pull : best, null);
var readCommits = async (call, coords, number) => {
  const { commits, complete } = await ado.readCommits(call, coords, number);
  const timeline = commits.flatMap((commit) => {
    const sha = (commit.commitId ?? "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) return [];
    return [{
      sha,
      headline: (commit.comment ?? "").split(/\r?\n/)[0] ?? "",
      authorName: commit.author?.name ?? null,
      committedAt: commit.author?.date ?? commit.committer?.date ?? null,
      url: null
    }];
  });
  return { timeline, complete };
};
var ensureSourceRepo = (input, project) => {
  const source = objectOf(input, "sourceRepo");
  const owner = text(source, "owner");
  const repo = text(source, "repo");
  if (!owner && !repo) return;
  if (owner.toLowerCase() === project.owner.toLowerCase() && repo.toLowerCase() === project.name.toLowerCase()) return;
  throw new CallError("This pull request lives in a repository outside this project", 404, "NOT_IN_NETWORK");
};
var readProjectPeople = async (call, projectId) => {
  const teams = await ado.readProjectTeams(call, projectId);
  const people = /* @__PURE__ */ new Map();
  const queue = teams.filter((team) => team?.id).slice(0, 20);
  const worker = async () => {
    for (; ; ) {
      const team = queue.shift();
      if (!team?.id || people.size >= 200) return;
      const members = await ado.readTeamMembers(call, projectId, team.id);
      for (const member of members) {
        const identity = member?.identity;
        if (!identity?.id || people.has(identity.id)) continue;
        const login = identity.uniqueName || identity.displayName || identity.id;
        const person = { id: identity.id, login };
        if (identity.displayName) person.name = identity.displayName;
        people.set(identity.id, person);
        if (people.size >= 200) return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  return [...people.values()].sort((left, right) => left.login.localeCompare(right.login));
};
var assignedOf = (fields) => {
  const value = fields["System.AssignedTo"];
  if (!value || typeof value !== "object" || Array.isArray(value)) return { id: "", uniqueName: "" };
  const identity = value;
  return {
    id: typeof identity.id === "string" ? identity.id : "",
    uniqueName: typeof identity.uniqueName === "string" ? identity.uniqueName : ""
  };
};
var handlers = {
  "auth.status": unsupported,
  "auth.verify": async (call) => {
    const host = new URL(call.session.instance).hostname.toLowerCase();
    if (host === "dev.azure.com" || host.endsWith(".dev.azure.com")) {
      throw new CallError(
        "Azure DevOps cannot check a token on https://dev.azure.com because the address does not name the organization. Add your organization as https://<organization>.visualstudio.com instead; the username can be anything, such as pat.",
        400,
        "INSTANCE_NEEDS_ORGANIZATION"
      );
    }
    try {
      const user = await ado.readConnectionUser(call, "/_apis");
      return { user };
    } catch (error) {
      if (error instanceof CallError && error.status === 404) {
        const legacyOrg = /\.visualstudio\.com$/i.test(host);
        throw new CallError(
          legacyOrg ? `No Azure DevOps organization answers at ${call.session.instance}.` : `Azure DevOps did not answer at ${call.session.instance}/_apis/connectionData. Cloud organizations must be added as https://<organization>.visualstudio.com; on-premises servers are not supported yet.`,
          404,
          "INSTANCE_NOT_FOUND"
        );
      }
      throw error;
    }
  },
  "auth.probe": async () => ({ supported: true }),
  changeRequestStatus: async (call, input) => {
    const { coords, repo, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    const branch = text(input, "branch");
    const ref = headRef(branch);
    const isBranch = (pull) => (pull.sourceRefName ?? "").toLowerCase() === ref.toLowerCase();
    let found = newestPull((await ado.listPulls(call, coords, {
      "searchCriteria.status": "active",
      "searchCriteria.sourceRefName": ref
    }, PAGE_SIZE, 0)).filter((pull) => pullState(pull) === "open" && isBranch(pull)));
    if (!found) {
      found = newestPull((await ado.listPulls(call, coords, {
        "searchCriteria.status": "all",
        "searchCriteria.sourceRefName": ref
      }, 50, 0)).filter(isBranch));
    }
    const changeRequest = found ? mapPull(call, found, project) : null;
    const status = {
      identity: call.identity,
      project,
      branch,
      changeRequest,
      ci: null,
      resolvedRemoteName: text(input, "remote") || null,
      defaultBranch: stripRef(repo.defaultBranch) || null
    };
    if (changeRequest) status.canMerge = changeRequest.state === "open" && changeRequest.mergeable === true;
    return status;
  },
  listChangeRequests: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    const page = Math.max(1, integer(input, "page") || 1);
    const state = text(input, "state") || "open";
    const criteria = {
      "searchCriteria.status": state === "merged" ? "completed" : state === "closed" ? "abandoned" : state === "open" ? "active" : "all"
    };
    const people = text(input, "people") || "any";
    if (people === "created" || people === "reviewRequested" || people === "assigned") {
      const me = await ado.currentUser(call, coords);
      if (people === "created") criteria["searchCriteria.creatorId"] = me.id;
      else criteria["searchCriteria.reviewerId"] = me.id;
    }
    const query = text(input, "query").trim();
    if (query) {
      const needle = query.replace(/^#/, "").toLowerCase();
      const matches = [];
      for (let scan = 0, skip = 0; scan < QUERY_SCAN_PAGES; scan += 1, skip += QUERY_SCAN_SIZE) {
        const batch2 = await ado.listPulls(call, coords, criteria, QUERY_SCAN_SIZE, skip);
        matches.push(...batch2.filter((pull) => String(pull.pullRequestId) === needle || (pull.title ?? "").toLowerCase().includes(needle)));
        if (batch2.length < QUERY_SCAN_SIZE) break;
      }
      const start = (page - 1) * PAGE_SIZE;
      return {
        items: await mapListedPulls(call, coords, project, matches.slice(start, start + PAGE_SIZE)),
        page,
        hasMore: start + PAGE_SIZE < matches.length
      };
    }
    const batch = await ado.listPulls(call, coords, criteria, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    const items = await mapListedPulls(call, coords, project, batch);
    return { items, page, hasMore: items.length === PAGE_SIZE };
  },
  changeRequestContext: async (call, input) => {
    const { coords, repo, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"), selectorOf(input, "project"));
    const number = integer(input, "number");
    const raw = await ado.readPull(call, coords, number);
    const includeDiff = input.includeDiff === true;
    const includeTimeline = input.includeTimeline === true;
    const includeCIDetails = input.includeCIDetails === true;
    const open = pullState(raw) === "open";
    const policyProjectId = repo.project?.id;
    const codeReviewId = Number(raw.codeReviewId) || number;
    const ciPromise = open ? Promise.all([
      ado.readPrBuilds(call, coords, number),
      ado.readPrStatuses(call, coords, number),
      policyProjectId ? ado.readPolicyEvaluations(call, coords, policyProjectId, codeReviewId) : Promise.resolve([])
    ]).then(([builds, statuses, policies]) => buildCi(call, builds, statuses, includeCIDetails, policies)) : Promise.resolve(null);
    const labelsPromise = ado.readPrLabels(call, coords, number);
    const [threads, diffPart, commits, labels, ci] = await Promise.all([
      ado.readThreads(call, coords, number),
      includeDiff ? readPrDiff(call, ado, coords, raw, CONTEXT_DIFF_LIMIT) : Promise.resolve(null),
      includeTimeline ? readCommits(call, coords, number) : Promise.resolve(null),
      labelsPromise,
      ciPromise
    ]);
    const pull = mapPull(call, raw, project);
    if (labels) pull.labels = activeLabelNames(labels).map((name) => ({ name }));
    const { issueComments, reviewComments } = mapThreads(call, threads, pull, open);
    const context = {
      identity: call.identity,
      project,
      changeRequest: pull,
      issueComments,
      reviewComments,
      files: diffPart ? diffPart.files : [],
      diff: diffPart ? diffPart.patch : "",
      ci: ci ?? null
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
    return context;
  },
  listIssues: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    const page = Math.max(1, integer(input, "page") || 1);
    const state = text(input, "state") || "open";
    const people = text(input, "people") || "any";
    const queryText = text(input, "query").trim().toLowerCase();
    const viewerId = call.session.user !== null ? String(call.session.user.id) : null;
    const revisions = await ado.readLatestWorkItemRevisions(call, coords, WORK_ITEM_LIST_FIELDS);
    const issues = revisions.map((entry) => mapWorkItem(call, { id: entry.id, rev: entry.rev, fields: entry.fields }, project, coords)).filter((issue) => issue !== null);
    let filtered = issues;
    if (state === "open") filtered = filtered.filter((issue) => issue.state === "open");
    else if (state === "closed") filtered = filtered.filter((issue) => issue.state === "closed");
    if (people === "assigned") filtered = filtered.filter((issue) => viewerId !== null && issue.assignees?.some((user) => user.id === viewerId));
    else if (people === "created") filtered = filtered.filter((issue) => viewerId !== null && issue.author?.id === viewerId);
    if (queryText) {
      const numeric = /^#?(\d+)$/.exec(queryText);
      filtered = numeric ? filtered.filter((issue) => issue.number === Number(numeric[1])) : filtered.filter((issue) => issue.title.toLowerCase().includes(queryText));
    }
    const timeOf = (issue) => Date.parse(issue.updatedAt ?? issue.createdAt ?? "") || 0;
    filtered.sort((left, right) => timeOf(right) - timeOf(left) || right.number - left.number);
    const start = (page - 1) * PAGE_SIZE;
    const items = filtered.slice(start, start + PAGE_SIZE);
    const descriptions = await ado.readWorkItemDescriptions(call, coords, items.map((issue) => issue.number));
    for (const issue of items) {
      const description = descriptions.get(issue.number);
      if (typeof description === "string") issue.body = descriptionText(description);
    }
    return { items, page, hasMore: start + PAGE_SIZE < filtered.length };
  },
  getIssue: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"), selectorOf(input, "project"));
    const raw = await ado.readWorkItem(call, coords, integer(input, "number"));
    const issue = mapWorkItem(call, raw, project, coords);
    if (!issue) throw new CallError("Azure DevOps returned an invalid work item", 502, "MALFORMED_RESPONSE");
    return issue;
  },
  issueComments: async (call, input) => {
    const { coords } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"), selectorOf(input, "project"));
    const number = integer(input, "number");
    const raw = await ado.readWorkItem(call, coords, number);
    const issueUrl = workItemWebUrl(call.session.instance, coords, raw);
    const viewerId = call.session.user !== null ? String(call.session.user.id) : null;
    const comments = (await ado.readWorkItemComments(call, coords, number)).filter((comment) => comment && comment.isDeleted !== true).map((comment) => mapWorkItemComment(call, comment, issueUrl, viewerId)).filter((comment) => comment !== null);
    comments.sort((left, right) => String(left.createdAt ?? "").localeCompare(String(right.createdAt ?? "")) || Number(left.id) - Number(right.id));
    return comments;
  },
  projectUpstream: async (call, input) => {
    await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    return { identity: call.identity, isFork: false, upstream: null };
  },
  projectBranches: async (call, input) => {
    const selector = selectorOf(input, "project");
    if (!selector) throw new CallError("project is required", 400);
    const coords = coordsFromBinding(selector.owner, selector.name);
    if (!coords) throw new CallError("The project address is not an Azure DevOps repository", 400);
    return ado.readBranchNames(call, coords);
  },
  listLabels: async (call, input) => {
    const { coords } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"), selectorOf(input, "project"));
    const pulls = await ado.listPulls(call, coords, { "searchCriteria.status": "all" }, 100, 0);
    const names = /* @__PURE__ */ new Set();
    for (const pull of pulls) {
      for (const label of activeLabelNames(Array.isArray(pull.labels) ? pull.labels : [])) names.add(label);
    }
    return [...names].sort((left, right) => left.localeCompare(right)).map((name) => ({ name }));
  },
  listReviewerCandidates: async (call, input) => {
    const selector = selectorOf(input, "project");
    const { repo } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"), selector);
    const projectId = repo.project?.id;
    if (!projectId) return [];
    return readProjectPeople(call, projectId);
  },
  readChangeRequestPatch: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    ensureSourceRepo(input, project);
    const number = integer(input, "number");
    const raw = await ado.readPull(call, coords, number);
    const { patch } = await readPrDiff(call, ado, coords, raw, PATCH_LIMIT);
    return { patch, meta: { owner: project.owner, repo: project.name, number } };
  },
  readChangeRequestFile: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    ensureSourceRepo(input, project);
    const number = integer(input, "number");
    const raw = await ado.readPull(call, coords, number);
    const { baseSha, headSha } = await readPullBaseHead(call, ado, coords, raw);
    const filePath = text(input, "path");
    if (!filePath) throw new CallError("A file path is required", 400);
    const previousPath = text(input, "previousPath") || filePath;
    const status = text(input, "status").toUpperCase();
    const [original, modified] = await Promise.all([
      status === "A" || !baseSha ? Promise.resolve("") : ado.readItemText(call, coords, `/${relPath(previousPath)}`, baseSha),
      status === "D" || !headSha ? Promise.resolve("") : ado.readItemText(call, coords, `/${relPath(filePath)}`, headSha)
    ]);
    return { original: original ?? "", modified: modified ?? "" };
  },
  liveSummaries: async (call, input) => {
    const refsOf = (key) => {
      const value = input[key];
      return (Array.isArray(value) ? value : []).flatMap((ref) => {
        if (Object(ref) !== ref || Array.isArray(ref) || ref === null) return [];
        const object = Object(ref);
        const owner = text(object, "owner");
        const repo = text(object, "repo");
        const number = integer(object, "number");
        return owner && repo && number ? [{ owner, repo, number }] : [];
      });
    };
    const summaries = await Promise.all(refsOf("refs").map(async (ref) => {
      try {
        const coords = coordsFromBinding(ref.owner, ref.repo);
        if (!coords) return null;
        const raw = await ado.readPull(call, coords, ref.number);
        const state = pullState(raw);
        const mergeStatus = (raw.mergeStatus ?? "").toLowerCase();
        return {
          owner: ref.owner,
          repo: ref.repo,
          number: Number(raw.pullRequestId) || ref.number,
          state,
          draft: raw.isDraft === true,
          title: raw.title ?? "",
          mergeable: state === "open" ? mergeStatus === "succeeded" ? true : mergeStatus === "conflicts" ? false : null : null,
          mergeableState: state === "open" ? mergeStatus === "succeeded" ? "clean" : mergeStatus === "conflicts" ? "dirty" : "unknown" : null,
          checks: null,
          headSha: raw.lastMergeSourceCommit?.commitId?.toLowerCase() ?? "",
          base: stripRef(raw.targetRefName)
        };
      } catch (error) {
        if (error instanceof CallError && (error.status === 401 || error.code === "AUTH_REDIRECT")) throw error;
        return null;
      }
    }));
    return { summaries: summaries.filter((item) => item !== null), issueSummaries: [] };
  },
  readChangeRequestHead: async (call, input) => {
    const { coords, project } = await resolveRepo(call, ado, text(input, "directory"), text(input, "remote"));
    const raw = await ado.readPull(call, coords, integer(input, "number"));
    const headSha = (raw.lastMergeSourceCommit?.commitId ?? "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(headSha)) throw new CallError("The pull request has no source commit", 502, "MALFORMED_RESPONSE");
    return {
      project: compactProject(project),
      headSha,
      headBranch: stripRef(raw.sourceRefName),
      headOwner: project.owner
    };
  },
  resolveChangeRequestSource: async (call, input) => {
    const target = selectorOf(input, "project");
    if (!target) throw new CallError("project is required", 400);
    const coords = coordsFromBinding(target.owner, target.name);
    if (!coords) throw new CallError("The project address is not an Azure DevOps repository", 400);
    const { repo, project } = await repoAtCoords(call, ado, coords);
    const number = integer(input, "number");
    const raw = await ado.readPull(call, coords, number);
    const expected = text(input, "expectedHeadSha").toLowerCase();
    const headSha = (raw.lastMergeSourceCommit?.commitId ?? "").toLowerCase();
    if (headSha !== expected) throw new CallError("The pull request head changed", 409, "SOURCE_CONTROL_CHANGE_REQUEST_STALE");
    const forkId = raw.forkSource?.repository?.id;
    if (forkId && repo.id && forkId !== repo.id) {
      throw new CallError("Pull request sources from forks are not supported yet", 501, "UNSUPPORTED");
    }
    return {
      sourceProject: compactProject(project),
      targetProject: compactProject(project),
      classification: "same-repository",
      headSha: expected,
      headRef: headRef(stripRef(raw.sourceRefName)),
      endpoint: project.cloneUrl ?? project.url
    };
  },
  reviewState: unsupported,
  "mutation.resolveTarget": async (call, input) => resolveTarget(call, input),
  "mutation.perform": async (call, input) => perform(call, input),
  "mutation.reconcile": async (call, input) => reconcile(call, input)
};
var asJson = (resolution) => ({
  providerTarget: resolution.providerTarget,
  target: { ...resolution.target, project: { ...resolution.target.project } }
});
var targetOf = (target) => {
  const project = objectOf(target, "project");
  const coords = coordsFromBinding(text(project, "owner"), text(project, "name"));
  if (!coords) throw new CallError("The target repository address is invalid", 400, "INVALID_SOURCE_CONTROL_MUTATION_CONTEXT");
  return coords;
};
var targetFields = (context, project, fields) => {
  const target = {
    repositoryId: text(context, "repositoryId"),
    bindingRevision: integer(context, "bindingRevision"),
    primaryRemote: text(context, "primaryRemote"),
    project: compactProject(project)
  };
  if (fields.number !== void 0) target.number = fields.number;
  if (fields.head !== void 0) target.head = fields.head;
  if (fields.base !== void 0) target.base = fields.base;
  if (fields.headSha !== void 0) target.headSha = fields.headSha;
  return target;
};
var resolveTarget = async (call, input) => {
  const context = objectOf(input, "context");
  const expected = objectOf(context, "target");
  const kind = text(input, "kind");
  const replayOf = objectOf(input, "replayOf");
  const primaryRemote = text(context, "primaryRemote");
  const { coords, repo, project } = await resolveRepo(call, ado, text(context, "directory"), primaryRemote);
  const repoId = String(repo.id ?? project.id);
  if (kind === "change-request-create") {
    const normalized = objectOf(input, "input");
    const remote = text(normalized, "remote");
    if (remote && remote !== primaryRemote) {
      throw new CallError(`Pull requests open on the bound remote "${primaryRemote}", not "${remote}"`, 409, "SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH");
    }
    const headRemote = text(normalized, "headRemote");
    if (headRemote && headRemote !== primaryRemote) {
      const head = await resolveRepo(call, ado, text(context, "directory"), headRemote);
      if (String(head.repo.id ?? head.project.id) !== repoId) {
        throw new CallError("Pull request sources from forks are not supported yet", 409, "SOURCE_CONTROL_MUTATION_REMOTE_MISMATCH");
      }
    }
    return asJson({
      providerTarget: { repoId },
      target: targetFields(context, project, { head: text(expected, "head"), base: text(expected, "base") })
    });
  }
  const replayTarget = objectOf(replayOf, "target");
  const number = integer(replayTarget, "number") || integer(expected, "number");
  if (!number) throw new CallError("target number is required", 400, "INVALID_SOURCE_CONTROL_MUTATION_CONTEXT");
  if (Object.keys(replayTarget).length > 0) {
    return { providerTarget: { repoId, number }, target: replayTarget };
  }
  if (kind.startsWith("issue-")) {
    await ado.readWorkItem(call, coords, number);
    return asJson({
      providerTarget: { repoId, number },
      target: targetFields(context, project, { number })
    });
  }
  const raw = await ado.readPull(call, coords, number);
  const actual = {
    head: stripRef(raw.sourceRefName),
    base: stripRef(raw.targetRefName),
    headSha: (raw.lastMergeSourceCommit?.commitId ?? "").toLowerCase()
  };
  for (const [key, value] of Object.entries(actual)) {
    const wanted = text(expected, key);
    if (wanted && wanted !== value) {
      throw new CallError(`The pull request ${key} changed`, 409, "SOURCE_CONTROL_MUTATION_TARGET_MISMATCH");
    }
  }
  if (kind === "change-request-review" && raw.isDraft === true) {
    throw new CallError("This pull request is a draft. Publish it before approving or requesting changes.", 409, "DRAFT_PULL_REQUEST");
  }
  return asJson({
    providerTarget: { repoId, number },
    target: targetFields(context, project, { number, ...actual })
  });
};
var readResolved = (input) => {
  const resolved = objectOf(input, "resolved");
  const providerTarget = objectOf(resolved, "providerTarget");
  return {
    providerTarget: {
      repoId: text(providerTarget, "repoId"),
      number: integer(providerTarget, "number") || void 0
    },
    target: objectOf(resolved, "target")
  };
};
var isMineComment = (comment, userId, body) => comment.author?.id === userId && (comment.content ?? "") === body;
var findThread = (threads, threadId) => threads.find((thread) => String(thread.id) === threadId);
var hasGeneralComment = (threads, userId, body) => threads.some((thread) => {
  if (thread.threadContext && (thread.threadContext.filePath || thread.threadContext.rightFileStart || thread.threadContext.leftFileStart)) return false;
  const comments = (thread.comments ?? []).filter((comment) => comment.isDeleted !== true && !isSystemCommentType(comment.commentType));
  return comments.length > 0 && isMineComment(comments[0], userId, body);
});
var pickWorkItemState = async (call, coords, fields, desired) => {
  const type = typeof fields["System.WorkItemType"] === "string" ? fields["System.WorkItemType"] : "";
  if (!type) throw new CallError("The work item has no type", 502, "MALFORMED_RESPONSE");
  const states = (await ado.readWorkItemTypeStates(call, coords, type)).filter((state) => typeof state?.name === "string" && state.name && (state.category ?? "").toLowerCase() !== "removed");
  const byCategory = (category) => states.find((state) => (state.category ?? "").toLowerCase() === category)?.name;
  if (desired === "closed") {
    const target2 = byCategory("completed") ?? states.find((state) => isClosedWorkItemState(state.name))?.name;
    if (!target2) throw new CallError(`No closed state is defined for work item type "${type}"`, 409, "UNSUPPORTED");
    return target2;
  }
  const target = byCategory("proposed") ?? byCategory("inprogress") ?? states.find((state) => !isClosedWorkItemState(state.name))?.name;
  if (!target) throw new CallError(`No open state is defined for work item type "${type}"`, 409, "UNSUPPORTED");
  return target;
};
var perform = async (call, input) => {
  const kind = text(input, "kind");
  const normalized = objectOf(input, "input");
  const { providerTarget, target } = readResolved(input);
  const coords = targetOf(target);
  const number = integer(target, "number") || integer(providerTarget, "number");
  const repo = repoApiPath(coords);
  const api = ado.api;
  const v = ado.apiVersion;
  switch (kind) {
    case "change-request-create": {
      const body = {
        sourceRefName: headRef(text(target, "head")),
        targetRefName: headRef(text(target, "base")),
        title: text(normalized, "title"),
        isDraft: normalized.draft === true
      };
      if (Object.hasOwn(normalized, "body")) body.description = text(normalized, "body");
      const data = await api(call, "POST", `${repo}/pullrequests`, { query: { ...v }, body });
      const created = Number(data?.pullRequestId);
      if (!Number.isSafeInteger(created) || created < 1) throw new CallError("Azure DevOps did not return the new pull request", 502, "MALFORMED_RESPONSE");
      return { number: created };
    }
    case "change-request-update": {
      const body = { title: text(normalized, "title") };
      if (Object.hasOwn(normalized, "body")) body.description = text(normalized, "body");
      await api(call, "PATCH", `${repo}/pullrequests/${number}`, { query: { ...v }, body });
      return {};
    }
    case "change-request-base": {
      const wanted = headRef(text(normalized, "base"));
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}`, { query: { ...v }, body: { targetRefName: wanted } });
      if (data?.targetRefName && data.targetRefName !== wanted) throw new CallError("Azure DevOps did not move the pull request onto that base", 502, "MALFORMED_RESPONSE");
      return {};
    }
    case "change-request-merge": {
      const method = text(normalized, "method");
      const strategy = method === "squash" ? "squash" : method === "rebase" ? "rebase" : "noFastForward";
      const headSha = text(target, "headSha");
      if (!/^[0-9a-f]{40}$/.test(headSha)) throw new CallError("The pull request head commit is required to merge", 409, "SOURCE_CONTROL_MUTATION_TARGET_MISMATCH");
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}`, {
        query: { ...v },
        body: {
          status: "completed",
          lastMergeSourceCommit: { commitId: headSha },
          completionOptions: { mergeStrategy: strategy, deleteSourceBranch: false }
        }
      });
      const done = (raw) => raw.status === "completed" || raw.status === "abandoned";
      const current = data?.status && done(data) ? data : await pollPullUntil(call, coords, number, done, 18e3);
      if (current.status === "completed") return { merged: true };
      if (current.status === "abandoned") {
        throw new CallError(current.mergeFailureMessage || "Azure DevOps abandoned the pull request instead of completing it", 409, "NOT_MERGED");
      }
      return { merged: false, outcome: "queued" };
    }
    case "change-request-ready": {
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}`, { query: { ...v }, body: { isDraft: false } });
      if (data?.isDraft !== void 0 && data.isDraft !== false) throw new CallError("Azure DevOps did not publish the pull request", 502, "MALFORMED_RESPONSE");
      return { ready: true };
    }
    case "change-request-draft": {
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}`, { query: { ...v }, body: { isDraft: true } });
      if (data?.isDraft !== void 0 && data.isDraft !== true) throw new CallError("Azure DevOps did not convert the pull request to a draft", 502, "MALFORMED_RESPONSE");
      return { draft: true };
    }
    case "change-request-state": {
      const state = text(normalized, "state");
      if (state !== "open" && state !== "closed") throw new CallError("state is required", 400);
      const status = state === "closed" ? "abandoned" : "active";
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}`, { query: { ...v }, body: { status } });
      if (data?.status && data.status !== status) throw new CallError("Azure DevOps did not change the pull request state", 502, "MALFORMED_RESPONSE");
      return { state };
    }
    case "change-request-comment": {
      await api(call, "POST", `${repo}/pullrequests/${number}/threads`, {
        query: { ...v },
        body: { comments: [{ parentCommentId: 0, content: text(normalized, "body"), commentType: 1 }], status: "active" }
      });
      return {};
    }
    case "change-request-review": {
      const verdict = text(normalized, "verdict");
      const body = text(normalized, "body");
      const me = await ado.currentUser(call, coords);
      const vote = voteOfVerdict(verdict);
      await api(call, "PUT", `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(me.id)}`, {
        query: { ...v },
        body: { vote, id: me.id }
      });
      let commented = false;
      if (body.trim()) {
        await api(call, "POST", `${repo}/pullrequests/${number}/threads`, {
          query: { ...v },
          body: { comments: [{ parentCommentId: 0, content: body, commentType: 1 }], status: "active" }
        });
        commented = true;
      }
      return { commented };
    }
    case "change-request-thread-reply": {
      const threadId = text(normalized, "threadId");
      const thread = findThread(await ado.readThreads(call, coords, number), threadId);
      const rootId = Number(thread?.comments?.[0]?.id);
      if (!thread || !Number.isSafeInteger(rootId)) {
        throw new CallError("The thread is not on this pull request", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      }
      await api(call, "POST", `${repo}/pullrequests/${number}/threads/${encodeURIComponent(threadId)}/comments`, {
        query: { ...v },
        body: { content: text(normalized, "body"), parentCommentId: rootId, commentType: 1 }
      });
      return {};
    }
    case "change-request-thread-resolve": {
      const threadId = text(normalized, "threadId");
      const resolved = normalized.resolved === true;
      const thread = findThread(await ado.readThreads(call, coords, number), threadId);
      if (!thread) throw new CallError("The thread is not on this pull request", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      const wanted = resolved ? "fixed" : "active";
      const data = await api(call, "PATCH", `${repo}/pullrequests/${number}/threads/${encodeURIComponent(threadId)}`, {
        query: { ...v },
        body: { status: wanted }
      });
      if (data?.status !== void 0 && threadStatusOf(data.status) !== wanted && isResolvedThread(threadStatusOf(data.status)) !== resolved) {
        throw new CallError("Azure DevOps did not change the thread status", 502, "MALFORMED_RESPONSE");
      }
      return {};
    }
    case "change-request-reviewers": {
      const wanted = readNames(normalized);
      const current = (await ado.readPull(call, coords, number)).reviewers ?? [];
      const existing = new Set(current.filter((reviewer) => reviewer && reviewer.isContainer !== true && typeof reviewer.id === "string").map((reviewer) => String(reviewer.id)));
      for (const id of existing) {
        if (wanted.includes(id)) continue;
        await api(call, "DELETE", `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(id)}`, { query: { ...v } });
      }
      for (const id of wanted) {
        if (existing.has(id)) continue;
        await api(call, "PUT", `${repo}/pullrequests/${number}/reviewers/${encodeURIComponent(id)}`, {
          query: { ...v },
          body: { id, vote: 0 }
        });
      }
      return {};
    }
    case "change-request-labels": {
      const wanted = readNames(normalized);
      const current = await ado.readPrLabels(call, coords, number);
      const currentNames = new Map(current.filter((label) => label && typeof label.name === "string" && label.name.trim()).map((label) => [String(label.name).trim(), label]));
      for (const [name, label] of currentNames) {
        if (wanted.includes(name)) continue;
        await api(call, "DELETE", `${repo}/pullrequests/${number}/labels/${encodeURIComponent(String(label.id || name))}`, { query: { ...ado.prLabelsApi } });
      }
      for (const name of wanted) {
        if (currentNames.has(name)) continue;
        await api(call, "POST", `${repo}/pullrequests/${number}/labels`, { query: { ...ado.prLabelsApi }, body: { name } });
      }
      return {};
    }
    case "change-request-comment-update": {
      const commentId = text(normalized, "commentId");
      const body = text(normalized, "body");
      const found = findCommentThread(await ado.readThreads(call, coords, number), commentId);
      if (!found || found.comment.isDeleted === true) {
        throw new CallError("The comment is not on this pull request", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      }
      await api(call, "PATCH", `${repo}/pullrequests/${number}/threads/${encodeURIComponent(String(found.thread.id))}/comments/${encodeURIComponent(String(found.comment.id))}`, {
        query: { ...v },
        body: { content: body }
      });
      return {};
    }
    case "change-request-comment-delete": {
      const commentId = text(normalized, "commentId");
      const found = findCommentThread(await ado.readThreads(call, coords, number), commentId);
      if (!found) throw new CallError("The comment is not on this pull request", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      await api(call, "DELETE", `${repo}/pullrequests/${number}/threads/${encodeURIComponent(String(found.thread.id))}/comments/${encodeURIComponent(String(found.comment.id))}`, { query: { ...v } });
      return {};
    }
    case "issue-comment": {
      await api(call, "POST", `${projectApiPath(coords)}/wit/workItems/${number}/comments`, {
        query: { ...ado.witCommentsApi },
        body: { text: text(normalized, "body") }
      });
      return {};
    }
    case "issue-comment-update":
    case "issue-comment-delete": {
      const commentId = text(normalized, "commentId");
      if (!/^\d{1,20}$/.test(commentId)) throw new CallError("The comment id is invalid", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      const found = (await ado.readWorkItemComments(call, coords, number)).find((comment) => String(comment.id) === commentId);
      if (!found) throw new CallError("The comment is not on this work item", 409, "SOURCE_CONTROL_MUTATION_TARGET_INVALID");
      if (kind === "issue-comment-update") {
        await api(call, "PATCH", `${projectApiPath(coords)}/wit/workItems/${number}/comments/${commentId}`, {
          query: { ...ado.witCommentsApi },
          body: { text: text(normalized, "body") }
        });
      } else {
        await api(call, "DELETE", `${projectApiPath(coords)}/wit/workItems/${number}/comments/${commentId}`, { query: { ...ado.witCommentsApi } });
      }
      return {};
    }
    case "issue-update": {
      const operations = [{ op: "add", path: "/fields/System.Title", value: text(normalized, "title") }];
      if (Object.hasOwn(normalized, "body")) {
        operations.push({ op: "add", path: "/fields/System.Description", value: text(normalized, "body") });
      }
      const updated = await ado.patchWorkItem(call, coords, number, operations);
      const title = updated?.fields?.["System.Title"];
      if (typeof title === "string" && title !== text(normalized, "title")) {
        throw new CallError("Azure DevOps did not update the work item title", 502, "MALFORMED_RESPONSE");
      }
      return {};
    }
    case "issue-labels": {
      const wanted = readNames(normalized);
      const raw = await ado.readWorkItem(call, coords, number);
      const current = workItemTags(raw.fields ?? {});
      if (sameStringSet(current, wanted)) return {};
      const change = wanted.length > 0 ? { op: "add", path: "/fields/System.Tags", value: wanted.join("; ") } : { op: "remove", path: "/fields/System.Tags" };
      await ado.patchWorkItem(call, coords, number, [change]);
      return {};
    }
    case "issue-assignees": {
      const wanted = readNames(normalized);
      if (wanted.length > 1) throw new CallError("Azure DevOps work items take a single assignee", 409, "UNSUPPORTED");
      const raw = await ado.readWorkItem(call, coords, number);
      const current = assignedOf(raw.fields ?? {});
      if (wanted.length === 0) {
        if (!current.id) return {};
        await ado.patchWorkItem(call, coords, number, [{ op: "remove", path: "/fields/System.AssignedTo" }]);
        return {};
      }
      const name = wanted[0];
      if (current.id === name || current.uniqueName !== "" && current.uniqueName.toLowerCase() === name.toLowerCase()) return {};
      const { repo: targetRepo } = await repoAtCoords(call, ado, coords);
      const projectId = targetRepo.project?.id;
      const people = projectId ? await readProjectPeople(call, projectId) : [];
      const person = people.find((entry) => entry.id === name || entry.login.toLowerCase() === name.toLowerCase());
      const value = person?.login ?? name;
      const updated = await ado.patchWorkItem(call, coords, number, [{ op: "add", path: "/fields/System.AssignedTo", value }]);
      const assigned = updated?.fields?.["System.AssignedTo"];
      const assignedId = assigned && typeof assigned === "object" && !Array.isArray(assigned) ? String(assigned.id ?? "") : "";
      if (!assignedId || person && assignedId !== person.id) {
        throw new CallError("Azure DevOps did not assign the work item", 502, "MALFORMED_RESPONSE");
      }
      return {};
    }
    case "issue-state": {
      const desired = text(normalized, "state");
      if (desired !== "open" && desired !== "closed") throw new CallError("state is required", 400);
      const raw = await ado.readWorkItem(call, coords, number);
      const fields = raw.fields ?? {};
      if (workItemState(fields) === desired) return { state: desired };
      const targetState = await pickWorkItemState(call, coords, fields, desired);
      const updated = await ado.patchWorkItem(call, coords, number, [{ op: "add", path: "/fields/System.State", value: targetState }]);
      let nextState = updated?.fields?.["System.State"];
      if (typeof nextState !== "string") nextState = (await ado.readWorkItem(call, coords, number)).fields?.["System.State"];
      if (isClosedWorkItemState(nextState) !== (desired === "closed")) {
        throw new CallError("Azure DevOps did not change the work item state", 502, "MALFORMED_RESPONSE");
      }
      return { state: desired };
    }
    default:
      throw new CallError(`${kind} is not something this Git host offers`, 501, "UNSUPPORTED");
  }
};
var NOT_APPLIED = {
  state: "failed",
  result: { failureStatus: 409, failureCode: "SOURCE_CONTROL_MUTATION_NOT_APPLIED" }
};
var reconcile = async (call, input) => {
  const kind = text(input, "kind");
  const normalized = objectOf(input, "input");
  const { providerTarget, target } = readResolved(input);
  const coords = targetOf(target);
  const number = integer(target, "number") || integer(providerTarget, "number");
  switch (kind) {
    case "change-request-create": {
      const source = headRef(text(target, "head"));
      const base = headRef(text(target, "base"));
      const pulls = await ado.listPulls(call, coords, {
        "searchCriteria.status": "all",
        "searchCriteria.sourceRefName": source
      }, 50, 0);
      const matches = pulls.filter((pull) => (pull.sourceRefName ?? "") === source && (pull.targetRefName ?? "") === base);
      const active = matches.filter((pull) => pullState(pull) === "open");
      const candidates = active.length ? active : matches;
      return candidates.length === 1 && Number.isSafeInteger(Number(candidates[0].pullRequestId)) ? { state: "succeeded", result: { number: Number(candidates[0].pullRequestId) } } : { state: "outcome-unknown" };
    }
    case "change-request-update": {
      const raw = await ado.readPull(call, coords, number);
      const landed = (raw.title ?? "") === text(normalized, "title") && (!Object.hasOwn(normalized, "body") || (raw.description ?? "") === text(normalized, "body"));
      return landed ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-base": {
      const raw = await ado.readPull(call, coords, number);
      return (raw.targetRefName ?? "") === headRef(text(normalized, "base")) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-merge": {
      const raw = await ado.readPull(call, coords, number);
      if (pullState(raw) === "merged") return { state: "succeeded", result: { merged: true } };
      if (pullState(raw) === "open" && raw.completionQueueTime) return { state: "outcome-unknown" };
      return NOT_APPLIED;
    }
    case "change-request-ready": {
      const raw = await ado.readPull(call, coords, number);
      return raw.isDraft === false ? { state: "succeeded", result: { ready: true } } : NOT_APPLIED;
    }
    case "change-request-draft": {
      const raw = await ado.readPull(call, coords, number);
      return raw.isDraft === true ? { state: "succeeded", result: { draft: true } } : NOT_APPLIED;
    }
    case "change-request-state": {
      const desired = text(normalized, "state");
      const raw = await ado.readPull(call, coords, number);
      const current = pullState(raw) === "closed" ? "closed" : pullState(raw) === "open" ? "open" : "merged";
      return current === desired ? { state: "succeeded", result: { state: desired } } : NOT_APPLIED;
    }
    case "change-request-comment": {
      const me = await ado.currentUser(call, coords);
      const threads = await ado.readThreads(call, coords, number);
      return hasGeneralComment(threads, me.id, text(normalized, "body")) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-review": {
      const body = text(normalized, "body");
      const vote = voteOfVerdict(text(normalized, "verdict"));
      const me = await ado.currentUser(call, coords);
      const raw = await ado.readPull(call, coords, number);
      const mine = (raw.reviewers ?? []).find((reviewer) => reviewer.id === me.id);
      if ((Number(mine?.vote) || 0) !== vote) return NOT_APPLIED;
      if (!body.trim()) return { state: "succeeded", result: { commented: false } };
      const threads = await ado.readThreads(call, coords, number);
      return hasGeneralComment(threads, me.id, body) ? { state: "succeeded", result: { commented: true } } : { state: "outcome-unknown" };
    }
    case "change-request-thread-reply": {
      const body = text(normalized, "body");
      const me = await ado.currentUser(call, coords);
      const thread = findThread(await ado.readThreads(call, coords, number), text(normalized, "threadId"));
      if (!thread) return { state: "outcome-unknown" };
      const comments = (thread.comments ?? []).filter((comment) => comment.isDeleted !== true && !isSystemCommentType(comment.commentType));
      const found = comments.slice(1).some((comment) => isMineComment(comment, me.id, body));
      return found ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-thread-resolve": {
      const resolved = normalized.resolved === true;
      const thread = findThread(await ado.readThreads(call, coords, number), text(normalized, "threadId"));
      if (!thread) return { state: "outcome-unknown" };
      return isResolvedThread(threadStatusOf(thread.status)) === resolved ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-reviewers": {
      const wanted = readNames(normalized);
      const raw = await ado.readPull(call, coords, number);
      const current = (raw.reviewers ?? []).filter((reviewer) => reviewer && reviewer.isContainer !== true && typeof reviewer.id === "string").map((reviewer) => String(reviewer.id));
      return sameStringSet(current, wanted) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-labels": {
      const current = activeLabelNames(await ado.readPrLabels(call, coords, number));
      return sameStringSet(current, readNames(normalized)) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-comment-update": {
      const found = findCommentThread(await ado.readThreads(call, coords, number), text(normalized, "commentId"));
      if (!found || found.comment.isDeleted === true) return { state: "outcome-unknown" };
      return (found.comment.content ?? "") === text(normalized, "body") ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "change-request-comment-delete": {
      const found = findCommentThread(await ado.readThreads(call, coords, number), text(normalized, "commentId"));
      if (!found) return { state: "succeeded", result: {} };
      return found.comment.isDeleted === true ? { state: "succeeded", result: {} } : NOT_APPLIED;
    }
    case "issue-comment": {
      const me = await ado.currentUser(call, coords);
      const body = text(normalized, "body");
      const comments = await ado.readWorkItemComments(call, coords, number);
      return comments.some((comment) => comment.createdBy?.id === me.id && (comment.text ?? "") === body) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "issue-comment-update": {
      const comments = await ado.readWorkItemComments(call, coords, number);
      const found = comments.find((comment) => String(comment.id) === text(normalized, "commentId"));
      if (!found) return { state: "outcome-unknown" };
      return (found.text ?? "") === text(normalized, "body") ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "issue-comment-delete": {
      const comments = await ado.readWorkItemComments(call, coords, number);
      const found = comments.find((comment) => String(comment.id) === text(normalized, "commentId"));
      return !found || found.isDeleted === true ? { state: "succeeded", result: {} } : NOT_APPLIED;
    }
    case "issue-update": {
      const raw = await ado.readWorkItem(call, coords, number);
      const fields = raw.fields ?? {};
      const landed = (fields["System.Title"] ?? "") === text(normalized, "title") && (!Object.hasOwn(normalized, "body") || descriptionText(storedDescription(fields)) === text(normalized, "body"));
      return landed ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "issue-labels": {
      const raw = await ado.readWorkItem(call, coords, number);
      return sameStringSet(workItemTags(raw.fields ?? {}), readNames(normalized)) ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "issue-assignees": {
      const wanted = readNames(normalized);
      if (wanted.length > 1) return NOT_APPLIED;
      const raw = await ado.readWorkItem(call, coords, number);
      const current = assignedOf(raw.fields ?? {});
      if (wanted.length === 0) return current.id ? { state: "outcome-unknown" } : { state: "succeeded", result: {} };
      const match = current.id === wanted[0] || current.uniqueName !== "" && current.uniqueName.toLowerCase() === wanted[0].toLowerCase();
      return match ? { state: "succeeded", result: {} } : { state: "outcome-unknown" };
    }
    case "issue-state": {
      const desired = text(normalized, "state");
      const raw = await ado.readWorkItem(call, coords, number);
      return workItemState(raw.fields ?? {}) === desired ? { state: "succeeded", result: { state: desired } } : NOT_APPLIED;
    }
    default:
      return { state: "outcome-unknown" };
  }
};
var failureOf = (error) => {
  const message = error.message.slice(0, SOURCE_CONTROL_PROVIDER_ERROR_MESSAGE_MAX) || "Unexpected failure";
  if (error instanceof SourceControlForgeError) return { message, status: 502, code: "FORGE_UNREACHABLE" };
  if (!(error instanceof CallError)) return { message, status: 500 };
  const failure = { message, status: error.status };
  if (error.code) failure.code = error.code;
  return failure;
};
var answer = async (request) => {
  if (!request.session) return { ok: false, error: { message: "Every call to this Git host needs a session", status: 400 } };
  const call = {
    session: request.session,
    identity: { provider: request.provider, instance: request.session.instance },
    memo: /* @__PURE__ */ new Map()
  };
  try {
    return { ok: true, data: await handlers[request.method](call, request.input, request) };
  } catch (error) {
    return { ok: false, error: failureOf(error instanceof Error ? error : new Error(String(error))) };
  }
};
var send = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};
var server = http.createServer((request, response) => {
  if (request.headers.authorization !== `Bearer ${serviceToken}`) {
    send(response, 401, { error: "unauthorized" });
    return;
  }
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (request.method === "GET" && path === "/health") {
    send(response, 200, { ok: true });
    return;
  }
  if (request.method !== "POST" || path !== SOURCE_CONTROL_PROVIDER_PATH) {
    send(response, 404, { error: "not found" });
    return;
  }
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const call = readSourceControlProviderRequest(Buffer.concat(chunks).toString("utf8"));
    if (!call) {
      send(response, 400, { error: "not a source-control call" });
      return;
    }
    answer(call).then((result) => send(response, 200, result), () => send(response, 500, { error: "unexpected failure" }));
  });
});
server.listen(port, "127.0.0.1");
