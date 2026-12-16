export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface ChangedFile {
  path: string;
  status: ChangeStatus;
  added?: number | null;
  removed?: number | null;
  reverted?: boolean;
  revertible?: boolean;
}

export interface ChangeSet {
  files: ChangedFile[];
  total?: number;
}

export interface ChangesMessage {
  id: string | number;
  changes?: ChangeSet;
  /** Files (or 'all') whose next Undo click forces an overwrite. */
  _armed?: Set<string>;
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
}

export interface ChangesUiOptions {
  api: ChangesApi;
  panel: HTMLElement;
  onSound?: () => void;
  onNotice?: (text: string) => void;
}

export interface ChangesUI {
  card: (msg: ChangesMessage) => HTMLElement;
  closeView: () => void;
  isOpen: () => boolean;
}
