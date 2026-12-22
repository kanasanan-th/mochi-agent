import type { Database } from 'sql.js';
import { SqliteStore } from '../libs/sqlite-store';
import type {
  AddMemoriesOptions,
  Memory,
  Message,
  MessageChanges,
  NewMessageInput,
  NewSessionInput,
  Session,
  SessionListItem,
  SessionPatch
} from '../types/database.types';
import type { StepsState } from '../../shared/types/steps';
import { parseStoredSteps } from '../validation/steps.validation';
import type { ChatNotes } from '../../shared/types/chat-notes';
import { parseStoredNotes } from '../validation/chat-notes.validation';
import { MemoriesRepository } from './memories.repository';
import { MessagesRepository } from './messages.repository';
import { ProjectsRepository } from './projects.repository';
import { SessionsRepository } from './sessions.repository';
import { SettingsRepository } from './settings.repository';

/* Facade over the sql.js store and the per-table repositories. */
class SlimeDatabase {
  private readonly store = new SqliteStore();
  private readonly settings = new SettingsRepository(this.store);
  private readonly sessions = new SessionsRepository(this.store);
  private readonly messages = new MessagesRepository(this.store);
  private readonly memories = new MemoriesRepository(this.store);
  private readonly projects = new ProjectsRepository(this.settings);

  /** Raw sql.js handle, kept for callers that run ad-hoc SQL. */
  get db(): Database | null {
    return this.store.raw;
  }

  async init(dbPath: string): Promise<void> {
    await this.store.open(dbPath);

    // Ensure any orphaned messages belong to a default session
    if (this.messages.countOrphans() > 0) {
      const existingSessions = this.listSessions(1);
      let targetId: number;
      if (existingSessions.length > 0) {
        targetId = existingSessions[0].id;
      } else {
        targetId = this.createSession({ title: 'บันทึกการผจญภัยเดิม' }).id;
      }
      this.messages.adoptOrphans(targetId);
    }

    this.save();
  }

  save(): void {
    this.store.save();
  }

  getSetting<T = unknown>(key: string, defaultValue: T | null = null): T | null {
    return this.settings.get<T>(key, defaultValue);
  }

  setSetting(key: string, value: unknown): void {
    this.settings.set(key, value);
  }

  getAllSettings(): Record<string, unknown> {
    return this.settings.getAll();
  }

  // Recent projects list
  getRecentProjects(): string[] {
    return this.projects.getRecent();
  }

  addRecentProject(projectPath: string): string[] {
    return this.projects.addRecent(projectPath);
  }

  // Sessions
  createSession(input: NewSessionInput = {}): Session {
    return this.sessions.create(input);
  }

  listSessions(limit = 40): SessionListItem[] {
    return this.sessions.list(limit);
  }

  updateSession(id: number, patch: SessionPatch = {}): void {
    this.sessions.update(id, patch);
  }

  deleteSession(id: number): void {
    this.sessions.delete(id);
  }

  // Messages
  addMessage(input: NewMessageInput): Message | null {
    return this.messages.add(input);
  }

  getMessage(id: number): Message | null {
    return this.messages.get(id);
  }

  updateMessageChanges(id: number, changes: MessageChanges | null): void {
    this.messages.updateChanges(id, changes);
  }

  getMessages(sessionId: number | null = null, limit = 80): Message[] {
    return this.messages.list(sessionId, limit);
  }

  usageRowsSince(since: number): string[] {
    return this.messages.usageRowsSince(since);
  }

  clearMessages(sessionId: number | null = null): void {
    this.messages.clear(sessionId);
  }

  // Notes of a chat
  getChatNotes(sessionId: number): ChatNotes | null {
    return parseStoredNotes(this.sessions.getNotes(sessionId));
  }

  setChatNotes(sessionId: number, notes: ChatNotes | null): void {
    this.sessions.setNotes(sessionId, notes ? JSON.stringify(notes) : null);
  }

  // The step a chat's task is in
  getSteps(sessionId: number): StepsState | null {
    return parseStoredSteps(this.sessions.getSteps(sessionId));
  }

  setSteps(sessionId: number, steps: StepsState | null): void {
    this.sessions.setSteps(sessionId, steps ? JSON.stringify(steps) : null);
  }

  hasSession(id: number): boolean {
    return this.sessions.exists(id);
  }

  olderUserMessages(sessionId: number, skip: number): { role: string; content: string }[] {
    return this.messages.olderFromUser(sessionId, skip);
  }

  // Long-term memory
  listMemories(projectPath: string | null = null): Memory[] {
    return this.memories.list(projectPath);
  }

  listAllMemories(): Memory[] {
    return this.memories.listAll();
  }

  addMemories(
    texts: readonly unknown[] | null | undefined,
    projectPath: string | null = null,
    options: AddMemoriesOptions = {}
  ): string[] {
    return this.memories.add(texts, projectPath, options);
  }

  deleteMemory(id: number): void {
    this.memories.delete(id);
  }

  clearMemories(): void {
    this.memories.clear();
  }
}

export { SlimeDatabase };
