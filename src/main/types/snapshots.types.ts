export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface ChangedFile {
  status: ChangeStatus;
  path: string;
  revertible: boolean;
  added?: number | null;
  removed?: number | null;
}

export interface RevertOptions {
  force?: boolean;
}

export type RevertResult = { reverted: true } | { conflict: true };
