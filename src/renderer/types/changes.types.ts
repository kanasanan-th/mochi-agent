import type { SlimeAPI } from '../../shared/types/slime-api';

export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface ChangedFile {
  path: string;
  status: ChangeStatus;
  added?: number | null;
  removed?: number | null;
  reverted?: boolean;
  revertible?: boolean;
  /* The project policy protects this file (the pattern that matched). */
  blockedBy?: string;
}

export interface ChangeSet {
  files: ChangedFile[];
  total?: number;
  /* The job's own branch and folder, when it ran in a worktree. */
  worktree?: { branch: string; path: string };
}

export interface ChangesMessage {
  id: string | number;
  changes?: ChangeSet;
  /** Files (or 'all') whose next Undo click forces an overwrite. */
  _armed?: Set<string>;
  /** Page-only: how far the job's own branch has got (kept so a redraw of the card does not forget it). */
  _job?: { committed: boolean; pushed: boolean; prOpened: boolean; hasRemote: boolean | null; compareUrl: string };
}

export type DiffFileResult = { error: string } | { error?: undefined; diff: string };

export type RevertResult =
  | { error: string }
  | {
      error?: undefined;
      changes: ChangeSet;
      conflicts: string[];
      errors: { path: string; message: string }[];
    };

/** The slice of window.slimeAPI this widget uses. */
export interface ChangesApi {
  diffFile: (messageId: string | number, path: string) => Promise<DiffFileResult>;
  revertChanges: (messageId: string | number, keys: 'all' | string[], force: boolean) => Promise<RevertResult>;
  commitJobFiles: SlimeAPI['commitJobFiles'];
  pushJobBranch: SlimeAPI['pushJobBranch'];
  getJobRemote: SlimeAPI['getJobRemote'];
  discardJobBranch: SlimeAPI['discardJobBranch'];
  getJobFolderInfo: SlimeAPI['getJobFolderInfo'];
  installJobDependencies: SlimeAPI['installJobDependencies'];
  runJobChecks: SlimeAPI['runJobChecks'];
  cancelJobOperation: SlimeAPI['cancelJobOperation'];
}

export interface ChangesUiOptions {
  api: ChangesApi;
  panel: HTMLElement;
  onSound?: () => void;
  onNotice?: (text: string) => void;
  /* Opens a web page (the pull request page) in the right-hand browser. */
  onOpenUrl?: (url: string) => void;
}

export interface ChangesUI {
  card: (msg: ChangesMessage) => HTMLElement;
  closeView: () => void;
  isOpen: () => boolean;
}
