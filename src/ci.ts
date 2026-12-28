import type { AdoBuild, AdoPolicyEvaluation, AdoPrStatus } from './ado.js';
import type { Call, Identity } from './core.js';

export type CiRun = Identity & {
  id: string;
  name: string;
  startedAt?: string;
  completedAt?: string;
  status?: string;
  conclusion?: string | null;
  detailsUrl?: string;
  application?: { name?: string; slug?: string };
  output?: { title?: string; summary?: string; text?: string };
};

export type CiSummary = {
  state: 'success' | 'failure' | 'pending' | 'unknown';
  total: number;
  success: number;
  failure: number;
  pending: number;
  inProgress?: number;
  queued?: number;
  startedAt?: string;
};

export type Ci = { summary: CiSummary; runs?: CiRun[] };

const BUILD_CONCLUSION: Record<string, string> = {
  succeeded: 'success',
  failed: 'failure',
  partiallysucceeded: 'failure',
  canceled: 'cancelled',
  cancelled: 'cancelled',
  abandoned: 'cancelled',
  skipped: 'skipped',
};

const buildTime = (build: AdoBuild): number => Date.parse(build.startTime ?? build.queueTime ?? '') || 0;

/** One run per pipeline definition: the newest build of the PR merge ref is its current state. */
const latestBuilds = (builds: AdoBuild[]): AdoBuild[] => {
  const byDefinition = new Map<string, AdoBuild>();
  for (const build of builds) {
    if (!build || !Number.isSafeInteger(Number(build.id))) continue;
    const key = String(build.definition?.id ?? build.definition?.name ?? build.id);
    const previous = byDefinition.get(key);
    if (!previous || buildTime(build) > buildTime(previous)
      || (buildTime(build) === buildTime(previous) && Number(build.id) > Number(previous.id))) {
      byDefinition.set(key, build);
    }
  }
  return [...byDefinition.values()];
};

const buildRun = (call: Call, build: AdoBuild): CiRun => {
  const status = (build.status ?? '').toLowerCase();
  const result = (build.result ?? '').toLowerCase();
  const completed = status === 'completed' || status === 'cancelled';
  const runStatus = status === 'inprogress' ? 'in_progress' : status === 'notstarted' || status === 'postponed' ? 'queued' : 'completed';
  const run: CiRun = {
    ...call.identity,
    id: String(build.id),
    name: build.definition?.name ?? `Build ${build.id}`,
    status: runStatus,
    conclusion: completed ? (BUILD_CONCLUSION[result] ?? null) : null,
  };
  if (build.startTime) run.startedAt = build.startTime;
  if (completed && build.finishTime) run.completedAt = build.finishTime;
  const href = build._links?.web?.href;
  if (typeof href === 'string' && href) run.detailsUrl = href;
  if (build.buildNumber) run.output = { title: `Build ${build.buildNumber}`, summary: result || status };
  return run;
};

const statusTime = (status: AdoPrStatus): [number, number] => [
  Date.parse(status.creationDate ?? status.updatedDate ?? '') || 0,
  Number(status.id) || 0,
];

/** One run per status context: Azure DevOps keeps a history of states, the latest is the current one. */
const latestStatuses = (statuses: AdoPrStatus[]): AdoPrStatus[] => {
  const byContext = new Map<string, AdoPrStatus>();
  for (const status of statuses) {
    if (!status) continue;
    const key = `${status.context?.genre ?? ''}\u0000${status.context?.name ?? ''}`;
    const previous = byContext.get(key);
    const [time, id] = statusTime(status);
    const [previousTime, previousId] = previous ? statusTime(previous) : [-1, -1];
    if (!previous || time > previousTime || (time === previousTime && id >= previousId)) byContext.set(key, status);
  }
  return [...byContext.values()];
};

const STATUS_STATE: Record<string, { status: string; conclusion: string | null }> = {
  succeeded: { status: 'completed', conclusion: 'success' },
  failed: { status: 'completed', conclusion: 'failure' },
  error: { status: 'completed', conclusion: 'failure' },
  notapplicable: { status: 'completed', conclusion: 'skipped' },
  pending: { status: 'in_progress', conclusion: null },
  notset: { status: 'queued', conclusion: null },
};

const statusRun = (call: Call, status: AdoPrStatus): CiRun => {
  const name = status.context?.name || status.context?.genre || 'status';
  const genre = status.context?.genre ?? '';
  const mapped = STATUS_STATE[(status.state ?? 'notset').toLowerCase()] ?? { status: 'queued', conclusion: null };
  const run: CiRun = {
    ...call.identity,
    id: String(status.id ?? name),
    name,
    status: mapped.status,
    conclusion: mapped.conclusion,
  };
  if (genre && genre.toLowerCase() !== name.toLowerCase()) run.application = { name: genre };
  if (status.creationDate) run.startedAt = status.creationDate;
  if (mapped.status === 'completed') run.completedAt = status.updatedDate ?? status.creationDate;
  if (status.targetUrl) run.detailsUrl = status.targetUrl;
  if (status.description) run.output = { summary: status.description };
  return run;
};

const summarizeRuns = (runs: CiRun[]): CiSummary => {
  const counts = { success: 0, failure: 0, pending: 0, inProgress: 0, queued: 0 };
  let startedAt: string | undefined;
  for (const run of runs) {
    if (run.status === 'in_progress') {
      counts.pending += 1;
      counts.inProgress += 1;
      if (run.startedAt && (!startedAt || run.startedAt < startedAt)) startedAt = run.startedAt;
      continue;
    }
    if (run.status === 'queued' || run.status === 'manual') {
      counts.pending += 1;
      counts.queued += 1;
      continue;
    }
    if (!run.conclusion) {
      counts.pending += 1;
      continue;
    }
    if (['success', 'neutral', 'skipped'].includes(run.conclusion)) counts.success += 1;
    else counts.failure += 1;
  }
  const total = counts.success + counts.failure + counts.pending;
  const state = counts.failure > 0 ? 'failure' : counts.pending > 0 ? 'pending' : total > 0 ? 'success' : 'unknown';
  const summary: CiSummary = { state, total, ...counts };
  if (startedAt) summary.startedAt = startedAt;
  return summary;
};

const BUILD_POLICY_TYPE_ID = '0609b952-1397-4640-95ec-e00a01b2c241';

const POLICY_STATE: Record<string, { status: string; conclusion: string | null }> = {
  approved: { status: 'completed', conclusion: 'success' },
  rejected: { status: 'completed', conclusion: 'failure' },
  broken: { status: 'completed', conclusion: 'failure' },
  queued: { status: 'queued', conclusion: null },
  running: { status: 'in_progress', conclusion: null },
  notapplicable: { status: 'completed', conclusion: 'skipped' },
};

// Build validation policies repeat the builds already listed from the builds endpoint, so they are skipped here.
const policyRun = (call: Call, evaluation: AdoPolicyEvaluation): CiRun | null => {
  const type = evaluation.configuration?.type;
  if (type?.id === BUILD_POLICY_TYPE_ID || evaluation.configuration?.isEnabled === false) return null;
  const mapped = POLICY_STATE[(evaluation.status ?? '').toLowerCase()] ?? { status: 'queued', conclusion: null };
  const name = type?.displayName || 'Branch policy';
  const run: CiRun = {
    ...call.identity,
    id: String(evaluation.evaluationId ?? `${type?.id ?? 'policy'}:${name}`),
    name,
    status: mapped.status,
    conclusion: mapped.conclusion,
  };
  if (evaluation.startedDate) run.startedAt = evaluation.startedDate;
  if (mapped.status === 'completed' && evaluation.completedDate) run.completedAt = evaluation.completedDate;
  return run;
};

export const buildCi = (call: Call, builds: AdoBuild[], statuses: AdoPrStatus[], includeRuns: boolean, policies: AdoPolicyEvaluation[] = []): Ci | null => {
  const runs: CiRun[] = [
    ...latestBuilds(builds).map((build) => buildRun(call, build)),
    ...latestStatuses(statuses).filter((status) => status.context?.name || status.context?.genre).map((status) => statusRun(call, status)),
    ...policies.flatMap((evaluation) => policyRun(call, evaluation) ?? []),
  ];
  const summary = summarizeRuns(runs);
  if (summary.total === 0) return null;
  return includeRuns ? { summary, runs } : { summary };
};
