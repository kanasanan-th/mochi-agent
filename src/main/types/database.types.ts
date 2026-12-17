import type { Activity } from '../../shared/types/activity';

/** A file an agent changed during a turn (stored as JSON on the message). */
export interface FileChange {
  path?: string;
  reverted?: boolean;
  [key: string]: unknown;
}

/** Files an agent changed during the turn, kept for review and undo. */
export interface MessageChanges {
  files?: FileChange[];
  [key: string]: unknown;
}

export interface Session {
  id: number;
  title: string;
  project_path: string | null;
  provider: string | null;
  model: string | null;
  created_at: number;
  updated_at: number;
  message_count: number;
}

/** A session as returned by listSessions (adds the undone-aware file count). */
export interface SessionListItem extends Session {
  files_changed: number;
}

export interface NewSessionInput {
  title?: string;
  project_path?: string | null;
  provider?: string | null;
  model?: string | null;
}

export interface SessionPatch {
  title?: string;
  project_path?: string | null;
  provider?: string | null;
  model?: string | null;
}

export interface Message {
  id: number;
  session_id: number | null;
  role: string;
  content: string;
  emotion: string | null;
  effect: string | null;
  provider: string | null;
  model: string | null;
  effort: string | null;
  changes: MessageChanges | null;
  activity: Activity | null;
  created_at: number;
}

export interface NewMessageInput {
  session_id: number | null;
  role: string;
  content: string;
  emotion?: string | null;
  effect?: string | null;
  provider?: string | null;
  model?: string | null;
  effort?: string | null;
  changes?: MessageChanges | null;
  activity?: Activity | null;
}

export interface Memory {
  id: number;
  text: string;
  project_path: string | null;
  created_at: number;
}

export interface AddMemoriesOptions {
  max?: number;
}
