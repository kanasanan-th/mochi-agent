/* Turns `git diff` output for one file into rows with old/new line numbers.
   Pure, so it can be tested without a browser. */
//
/* Row shapes:
     { type: 'hunk', text }
     { type: 'add' | 'del' | 'ctx', oldNo, newNo, text }   (missing number = '') */

import type { DiffRow, ParsedDiff } from '../types/diff.types';

export function parseDiff(text: unknown): ParsedDiff {
  const lines = String(text || '').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();

  // Skip git's header lines (diff --git, index, ---, +++).
  const start = lines.findIndex((l) => l.startsWith('@@'));
  if (start === -1) return { rows: [], hasText: false };

  const rows: DiffRow[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const line of lines.slice(start)) {
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    if (line.startsWith('@@')) {
      const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      oldNo = m ? Number(m[1]) : 0;
      newNo = m ? Number(m[2]) : 0;
      rows.push({ type: 'hunk', text: line });
    } else if (line[0] === '+') {
      rows.push({ type: 'add', oldNo: '', newNo: newNo++, text: line.slice(1) });
    } else if (line[0] === '-') {
      rows.push({ type: 'del', oldNo: oldNo++, newNo: '', text: line.slice(1) });
    } else {
      rows.push({ type: 'ctx', oldNo: oldNo++, newNo: newNo++, text: line.slice(1) });
    }
  }
  return { rows, hasText: true };
}
