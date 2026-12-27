import type { SourceControlJsonObject, SourceControlProviderSession } from '@openchamber/sdk';

export class CallError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type Identity = { provider: string; instance: string };

export type Call = {
  session: SourceControlProviderSession;
  identity: Identity;
  /** Per-request memo, so one call never reads the same metadata twice. */
  memo: Map<string, Promise<unknown>>;
};

export type Input = SourceControlJsonObject;

export const text = (input: Input, key: string): string => {
  const value = input[key];
  return String(value) === value ? value : '';
};

export const integer = (input: Input, key: string): number => {
  const value = input[key];
  return Number.isSafeInteger(value) ? Number(value) : 0;
};

export const objectOf = (input: Input, key: string): Input => {
  const value = input[key];
  return Object(value) === value && !Array.isArray(value) && value !== null ? Object(value) : {};
};

export const selectorOf = (input: Input, key: string): { owner: string; name: string } | undefined => {
  const value = input[key];
  if (Object(value) !== value || Array.isArray(value) || value === null) return undefined;
  const object: Input = Object(value);
  const owner = text(object, 'owner');
  const name = text(object, 'name') || text(object, 'repo');
  return owner && name ? { owner, name } : undefined;
};

export type AdoIdentityRef = {
  id?: string;
  displayName?: string;
  providerDisplayName?: string;
  customDisplayName?: string;
  uniqueName?: string;
  imageUrl?: string;
  isContainer?: boolean;
  properties?: { Account?: { $value?: string } };
};

export type AdoConnectionData = {
  authenticatedUser?: AdoIdentityRef;
};

export const isSystemCommentType = (value: unknown): boolean => (
  value === 'system' || value === 'codeChange' || value === 2 || value === 3
);

/**
 * The user DTO OpenChamber stores for an account. `login` is what the UI shows
 * and what our mappings compare against, so prefer the email-style unique name.
 */
export const forgeUserOf = (raw: AdoIdentityRef | undefined): ForgeUser | null => {
  if (!raw || !raw.id) return null;
  const account = raw.properties?.Account?.$value;
  const unique = raw.uniqueName && !raw.uniqueName.startsWith('vstfs://') ? raw.uniqueName : undefined;
  const email = [account, unique].find((value): value is string => typeof value === 'string' && value.includes('@'));
  const name = raw.customDisplayName || raw.providerDisplayName || raw.displayName;
  const login = unique ?? account ?? name ?? String(raw.id);
  const user: ForgeUser = { id: String(raw.id), login };
  if (name) user.name = name;
  if (email) user.email = email;
  return user;
};

export const stripRef = (ref: string | undefined): string => (ref ?? '').replace(/^refs\/heads\//, '');

export const headRef = (branch: string): string => (branch.startsWith('refs/') ? branch : `refs/heads/${branch}`);

/** Normalizes an ADO path (leading slash) to the repository-relative path OpenChamber uses. */
export const relPath = (value: string | undefined): string => (value ?? '').replace(/^\/+/, '');

export type ForgeUser = { id: string; login: string; name?: string; email?: string };
