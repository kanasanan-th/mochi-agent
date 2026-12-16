export interface DiffHunkRow {
  type: 'hunk';
  text: string;
}

export interface DiffLineRow {
  type: 'add' | 'del' | 'ctx';
  oldNo: number | '';
  newNo: number | '';
  text: string;
}

export type DiffRow = DiffHunkRow | DiffLineRow;

export interface ParsedDiff {
  rows: DiffRow[];
  hasText: boolean;
}
