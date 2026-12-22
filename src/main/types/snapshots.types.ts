export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface ChangedFile {
  status: ChangeStatus;
  path: string;
  revertible: boolean;
  added?: number | null;
  removed?: number | null;
  /* The project policy protects this file: the change was put back (reverted) or could not be (blockedBy only). */
  blockedBy?: string;
  reverted?: boolean;
}

export interface RevertOptions {
  force?: boolean;
}

export type RevertResult = { reverted: true } | { conflict: true };
