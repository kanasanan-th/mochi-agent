/* Shared contracts for Mochi Plugin Studio (Skills, MCP, Instructions, Plugin Bundles). */

export type SkillScope = 'project' | 'user';

export interface SkillAuditCheck {
  id: string;
  severity: 'pass' | 'info' | 'warn' | 'error';
  title: string;
  detail: string;
}

export interface SkillAuditReport {
  score: number;
  grade: 'pass' | 'warn' | 'fail';
  lineCount: number;
  estimatedFrontmatterTokens: number;
  subdirectories: string[];
  checks: SkillAuditCheck[];
}

export interface SkillRecord {
  name: string;
  description: string;
  body: string;
  scope: SkillScope;
  sourceLabel: string;
  filePath: string;
  valid: boolean;
  validationIssue: string | null;
}

export interface SkillDraft {
  name: string;
  description: string;
  body: string;
  scope: SkillScope;
  license?: string;
  compatibility?: string;
  allowedTools?: string;
}

export type McpTransport = 'stdio' | 'http';

export interface McpConfigEntry {
  name: string;
  transport: McpTransport;
  command: string;
  args: string[];
  url: string;
  env: Record<string, string>;
  source: 'project';
}

export interface McpServerDraft {
  name: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
}

export type InstructionScope = 'global' | 'project';

export interface InstructionRule {
  id: string;
  title: string;
  content: string;
  scope: InstructionScope;
  projectPath: string | null;
  enabled: boolean;
  createdAt: number;
}

export interface InstructionRuleDraft {
  id?: string;
  title: string;
  content: string;
  scope: InstructionScope;
  enabled?: boolean;
}

export interface PluginBundle {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  skills: string[];
  mcps: string[];
  instructionIds: string[];
  updatedAt: number;
}

export interface PluginBundleDraft {
  id: string;
  name: string;
  description: string;
  enabled?: boolean;
  skills: string[];
  mcps: string[];
  instructionIds: string[];
}

export interface ProjectInstructionFile {
  relativePath: string;
  label: string;
  exists: boolean;
  pointsToAgents: boolean;
  sizeBytes: number;
}

export interface PluginStudioState {
  projectPath: string | null;
  skills: SkillRecord[];
  mcps: McpConfigEntry[];
  instructions: InstructionRule[];
  projectInstructionFiles: ProjectInstructionFile[];
  agentsMd: string;
  agentsMdExists: boolean;
  bundles: PluginBundle[];
}

export type PluginActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
