/* A project document that may no longer be true after a run changed code. */
export interface DocHint {
  doc: string;
  /* deleted: it names a file that is gone; changed: it names a file that changed a lot; log: nothing was written down. */
  reason: 'deleted' | 'changed' | 'log';
  files: string[];
}
