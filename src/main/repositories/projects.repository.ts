import path from 'path';
import type { SettingsRepository } from './settings.repository';

export class ProjectsRepository {
  constructor(private readonly settings: SettingsRepository) {}

  getRecent(): string[] {
    const list = this.settings.get<unknown>('recent_projects', []);
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && p.trim() !== '') : [];
  }

  addRecent(projectPath: string): string[] {
    if (!projectPath || typeof projectPath !== 'string') return this.getRecent();
    const norm = path.resolve(projectPath);
    const current = this.getRecent().filter((p) => p.toLowerCase() !== norm.toLowerCase());
    const updated = [norm, ...current].slice(0, 12);
    this.settings.set('recent_projects', updated);
    this.settings.set('project_path', norm);
    return updated;
  }
}
