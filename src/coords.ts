// Azure DevOps repository paths carry the project before a literal `_git`
// segment: /{prefix...}/{project}/_git/{repo}. OpenChamber's own repository
// coordinates are derived by splitting on the last slash, so `owner` keeps the
// `_git` segment ("MyProject/_git") and `name` is the repository name.

export type Coords = {
  /** Every decoded path segment of the repository address, e.g. ["MyProject","_git","Repo"]. */
  segments: string[];
  /** Segment indexes before the project (`DefaultCollection`, `tfs/Collection`, ...). */
  prefix: string[];
  project: string;
  repo: string;
};

const isGitSeparator = (segment: string): boolean => segment.toLowerCase() === '_git';

export const parseSegments = (input: readonly string[]): Coords | null => {
  const segments = [...input];
  if (segments.length < 3 || segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  for (let index = segments.length - 2; index >= 1; index -= 1) {
    if (!isGitSeparator(segments[index])) continue;
    const project = segments[index - 1];
    const repo = segments[index + 1];
    if (!project || !repo) return null;
    return { segments, prefix: segments.slice(0, index - 1), project, repo };
  }
  return null;
};

/** Repository coordinates as OpenChamber derives them (`owner` = everything before the repository name). */
export const coordsFromBinding = (owner: string, name: string): Coords | null => {
  if (!owner || !name) return null;
  const ownerParts = owner.split('/').filter(Boolean);
  if (ownerParts.length < 2) return null;
  return parseSegments([...ownerParts, name]);
};

export type ParsedRemote = { coords: Coords; protocol: 'http:' | 'https:' | 'ssh:' };

const decodePath = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** Reads a Git remote address and returns the Azure DevOps coordinates when it lives on this instance. */
export const parseRemote = (raw: string, instance: string): ParsedRemote | null => {
  let origin: URL;
  try {
    origin = new URL(instance);
  } catch {
    return null;
  }
  const value = raw.trim();
  if (!value) return null;
  let path: string;
  let protocol: ParsedRemote['protocol'];
  const scp = value.includes('://') ? null : /^(?:[^@\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(value);
  if (scp) {
    if (scp[1].toLowerCase() !== origin.hostname.toLowerCase()) return null;
    path = scp[2];
    protocol = 'ssh:';
  } else {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      if (url.host.toLowerCase() !== origin.host.toLowerCase()) return null;
      protocol = url.protocol;
    } else if (url.protocol === 'ssh:' || url.protocol === 'git:') {
      if (url.hostname.toLowerCase() !== origin.hostname.toLowerCase()) return null;
      protocol = 'ssh:';
    } else {
      return null;
    }
    path = decodePath(url.pathname);
  }
  const trimmed = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  if (!trimmed) return null;
  const coords = parseSegments(trimmed.split('/'));
  return coords ? { coords, protocol } : null;
};

const encoded = (parts: readonly string[]): string => parts.map(encodeURIComponent).join('/');

/** REST base below which a project sits, e.g. `/MyProject/_apis`. */
export const projectApiPath = (coords: Coords): string => `/${encoded([...coords.prefix, coords.project])}/_apis`;

/** REST base below which a repository's Git APIs live, e.g. `/MyProject/_apis/git/repositories/Repo`. */
export const repoApiPath = (coords: Coords): string => `${projectApiPath(coords)}/git/repositories/${encodeURIComponent(coords.repo)}`;

/** Collection-level REST base (`/_apis`, or `/{prefix}/_apis` when the remote carries a collection prefix). */
export const collectionApiPath = (coords: Coords): string => (
  coords.prefix.length ? `/${encoded(coords.prefix)}/_apis` : '/_apis'
);

export const webRepoUrl = (instance: string, coords: Coords): string => (
  `${instance.replace(/\/+$/, '')}/${encoded(coords.segments)}`
);
