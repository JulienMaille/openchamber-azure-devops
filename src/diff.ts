import { structuredPatch } from 'diff';

export type FileStatus = 'added' | 'removed' | 'renamed' | 'modified';

export type FileChange = {
  path: string;
  previousPath?: string;
  status: FileStatus;
  original: string;
  modified: string;
  binary?: boolean;
};

export type BuiltPatch = { patch: string; additions: number; deletions: number };

/**
 * Formats one file change as a git-style unified diff, the shape OpenChamber's
 * Changes view splits on (`diff --git` header per file).
 */
export const buildFilePatch = (change: FileChange): BuiltPatch => {
  const oldPath = change.previousPath ?? change.path;
  const newPath = change.path;
  const lines: string[] = [`diff --git a/${oldPath} b/${newPath}`];
  if (change.status === 'added') lines.push('new file mode 100644');
  if (change.status === 'removed') lines.push('deleted file mode 100644');
  if (change.status === 'renamed') {
    lines.push(`rename from ${oldPath}`, `rename to ${newPath}`);
  }
  if (change.binary) {
    const from = change.status === 'added' ? '/dev/null' : `a/${oldPath}`;
    const to = change.status === 'removed' ? '/dev/null' : `b/${newPath}`;
    lines.push(`Binary files ${from} and ${to} differ`);
    return { patch: `${lines.join('\n')}\n`, additions: 0, deletions: 0 };
  }
  const original = change.status === 'added' ? '' : change.original;
  const modified = change.status === 'removed' ? '' : change.modified;
  const { hunks } = structuredPatch(oldPath, newPath, original, modified, undefined, undefined, { context: 3 });
  let additions = 0;
  let deletions = 0;
  if (hunks.length > 0) {
    lines.push(change.status === 'added' ? '--- /dev/null' : `--- a/${oldPath}`);
    lines.push(change.status === 'removed' ? '+++ /dev/null' : `+++ b/${newPath}`);
    for (const hunk of hunks) {
      lines.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`);
      for (const line of hunk.lines) {
        lines.push(line);
        if (line.startsWith('+')) additions += 1;
        else if (line.startsWith('-')) deletions += 1;
      }
    }
  }
  return { patch: `${lines.join('\n')}\n`, additions, deletions };
};
