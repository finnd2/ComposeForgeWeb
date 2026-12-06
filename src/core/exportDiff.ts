/**
 * Pure diff & selective export engine for ComposeForge (P3).
 * Computes file status (new / modified / unchanged / protected) against the last
 * exported baseline and produces readable line-level diffs so user-owned files
 * like AppLogic.kt and MainActivity.kt stay strictly protected on re-export.
 */

import type { ExportFile } from './kotlinExporter';

export type FileDiffStatus = 'new' | 'modified' | 'unchanged' | 'protected';

export interface DiffLine {
  kind: 'context' | 'add' | 'remove';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface FileDiffSummary {
  path: string;
  status: FileDiffStatus;
  userOwned: boolean;
  binary: boolean;
  addedCount: number;
  removedCount: number;
  lines: DiffLine[];
  file: ExportFile;
}

export type BaselineSnapshot = Record<string, string>;

const BASELINE_STORAGE_PREFIX = 'composeforge_export_baseline_v1::';

export function fileFingerprint(file: ExportFile): string {
  return file.binaryBase64 ? `b64:${file.binaryBase64.length}:${file.binaryBase64.slice(0, 64)}` : file.code;
}

export function buildBaselineSnapshot(files: ExportFile[]): BaselineSnapshot {
  const snap: BaselineSnapshot = {};
  for (const f of files) {
    snap[f.path] = fileFingerprint(f);
  }
  return snap;
}

export function loadBaselineSnapshot(projectKey: string): BaselineSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${BASELINE_STORAGE_PREFIX}${projectKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as BaselineSnapshot) : null;
  } catch {
    return null;
  }
}

export function saveBaselineSnapshot(projectKey: string, files: ExportFile[]): BaselineSnapshot {
  const snap = buildBaselineSnapshot(files);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`${BASELINE_STORAGE_PREFIX}${projectKey}`, JSON.stringify(snap));
    } catch {
      // Ignore quota errors
    }
  }
  return snap;
}

/**
 * Lightweight LCS line diff suitable for Kotlin / Gradle source files.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText === '' ? [] : oldText.split('\n');
  const b = newText === '' ? [] : newText.split('\n');

  // Guard against extremely large generated files
  if (a.length * b.length > 400_000) {
    return [
      ...a.map((text, idx) => ({ kind: 'remove' as const, text, oldLine: idx + 1 })),
      ...b.map((text, idx) => ({ kind: 'add' as const, text, newLine: idx + 1 })),
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ kind: 'context', text: a[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ kind: 'remove', text: a[i], oldLine: i + 1 });
      i++;
    } else {
      result.push({ kind: 'add', text: b[j], newLine: j + 1 });
      j++;
    }
  }
  while (i < m) {
    result.push({ kind: 'remove', text: a[i], oldLine: i + 1 });
    i++;
  }
  while (j < n) {
    result.push({ kind: 'add', text: b[j], newLine: j + 1 });
    j++;
  }
  return result;
}

export function computeFileDiffs(
  files: ExportFile[],
  baseline: BaselineSnapshot | null,
): FileDiffSummary[] {
  return [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file) => {
      const binary = Boolean(file.binaryBase64);
      const userOwned = Boolean(file.userOwned);
      const prev = baseline ? baseline[file.path] : undefined;
      const curr = fileFingerprint(file);

      if (userOwned && baseline) {
        return {
          path: file.path,
          status: 'protected',
          userOwned,
          binary,
          addedCount: 0,
          removedCount: 0,
          lines: [],
          file,
        };
      }

      if (prev === undefined) {
        const lines: DiffLine[] = binary
          ? []
          : file.code.split('\n').map((text, idx) => ({
              kind: 'add',
              text,
              newLine: idx + 1,
            }));
        return {
          path: file.path,
          status: userOwned ? 'protected' : 'new',
          userOwned,
          binary,
          addedCount: lines.length,
          removedCount: 0,
          lines,
          file,
        };
      }

      if (prev === curr) {
        return {
          path: file.path,
          status: 'unchanged',
          userOwned,
          binary,
          addedCount: 0,
          removedCount: 0,
          lines: [],
          file,
        };
      }

      const lines = binary ? [] : computeLineDiff(prev, file.code);
      let addedCount = 0;
      let removedCount = 0;
      for (const l of lines) {
        if (l.kind === 'add') addedCount++;
        else if (l.kind === 'remove') removedCount++;
      }

      return {
        path: file.path,
        status: 'modified',
        userOwned,
        binary,
        addedCount,
        removedCount,
        lines,
        file,
      };
    });
}

/**
 * Selects files for an Update-Only Re-Export:
 * Never includes user-owned files (`AppLogic.kt`, `MainActivity.kt`), and when a baseline
 * exists, includes only new or modified files.
 */
export function selectUpdateExportFiles(diffs: FileDiffSummary[]): ExportFile[] {
  return diffs
    .filter((d) => !d.userOwned && (d.status === 'new' || d.status === 'modified'))
    .map((d) => d.file);
}
