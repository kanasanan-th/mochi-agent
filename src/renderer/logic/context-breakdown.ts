import type { AttachedFile, ChatMessage } from '../../shared/types/slime-api';
import { contextShare, summarizeReplies } from './usage-format';

export type ContextBucketKey = 'messages' | 'tools' | 'mcp' | 'skills' | 'files' | 'system';

export interface ContextBucket {
  key: ContextBucketKey;
  label: string;
  tokens: number;
  count: number;
  pct: number;
}

export interface ContextBreakdown {
  used: number;
  window: number | null;
  pct: number | null;
  free: number | null;
  reported: boolean;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number;
  buckets: ContextBucket[];
}

export interface ContextBreakdownInput {
  messages?: readonly ChatMessage[] | null;
  attached?: readonly AttachedFile[] | null;
  enabledMcpCount?: number;
  skillsCount?: number;
  memoriesCount?: number;
}

/* Rough token estimate (~4 chars/token) used to split a chat's context window
   into readable categories when CLIs only report a single total. */
const estTokens = (text: unknown): number => {
  if (typeof text !== 'string' || !text.length) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
};

export function buildContextBreakdown(input: ContextBreakdownInput | null | undefined): ContextBreakdown {
  const safe = input && typeof input === 'object' ? input : {};
  const messages = Array.isArray(safe.messages) ? safe.messages : [];
  const attached = Array.isArray(safe.attached) ? safe.attached : [];
  const enabledMcp = Math.max(0, Math.floor(Number(safe.enabledMcpCount) || 0));
  const skillsLoaded = Math.max(0, Math.floor(Number(safe.skillsCount) || 0));
  const memories = Math.max(0, Math.floor(Number(safe.memoriesCount) || 0));

  let msgTokens = 0;
  let msgCount = 0;
  let toolTokens = 0;
  let toolCount = 0;
  let mcpTokens = enabledMcp * 320;
  let mcpCount = enabledMcp;
  let skillTokens = skillsLoaded * 140;
  let skillCount = skillsLoaded;
  let fileTokens = 0;
  let fileCount = 0;

  for (const f of attached) {
    if (!f || typeof f !== 'object') continue;
    fileCount += 1;
    fileTokens += f.thumb ? 1200 : Math.min(8000, Math.max(120, Math.ceil((Number(f.size) || 0) / 4)));
  }

  const replies: ChatMessage[] = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    msgCount += 1;
    msgTokens += estTokens(m.content);
    if (m.role === 'assistant') replies.push(m);
    const items = m.activity?.items;
    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const callEst = 90 + estTokens(item.name) + estTokens(item.detail);
        if (item.kind === 'mcp') {
          mcpCount += 1;
          mcpTokens += callEst;
        } else if (item.kind === 'skill') {
          skillCount += 1;
          skillTokens += callEst + 180;
        } else if (item.kind === 'file') {
          fileCount += 1;
          fileTokens += callEst + 140;
        } else {
          toolCount += 1;
          toolTokens += callEst;
        }
      }
    }
  }

  const { last, totals } = summarizeReplies(replies);
  const share = contextShare(last);
  const reported = Boolean(share);
  const estSubTotal = msgTokens + toolTokens + mcpTokens + skillTokens + fileTokens;
  const baseSystem = memories * 60 + (msgCount > 0 ? 450 : 0);

  let used: number;
  let systemTokens: number;
  if (share) {
    used = share.used;
    if (estSubTotal > used && estSubTotal > 0) {
      const scale = used / estSubTotal;
      msgTokens = Math.round(msgTokens * scale);
      toolTokens = Math.round(toolTokens * scale);
      mcpTokens = Math.round(mcpTokens * scale);
      skillTokens = Math.round(skillTokens * scale);
      fileTokens = Math.round(fileTokens * scale);
      systemTokens = Math.max(0, used - (msgTokens + toolTokens + mcpTokens + skillTokens + fileTokens));
    } else {
      systemTokens = Math.max(0, used - estSubTotal);
    }
  } else {
    systemTokens = baseSystem;
    used = estSubTotal + systemTokens;
  }

  const window = share?.window ?? null;
  const pct = share?.pct ?? null;
  const free = window !== null ? Math.max(0, window - used) : null;
  const denom = window ?? (used > 0 ? used : 1);

  const mk = (key: ContextBucketKey, label: string, tokens: number, count: number): ContextBucket => ({
    key,
    label,
    tokens,
    count,
    pct: used > 0 ? Math.round((tokens / denom) * 1000) / 10 : 0
  });

  const buckets: ContextBucket[] = [
    mk('messages', 'messages', msgTokens, msgCount),
    mk('tools', 'tools', toolTokens, toolCount),
    mk('mcp', 'mcp', mcpTokens, mcpCount),
    mk('skills', 'skills', skillTokens, skillCount),
    mk('files', 'files', fileTokens, fileCount),
    mk('system', 'system / other', systemTokens, memories)
  ];

  return {
    used,
    window,
    pct,
    free,
    reported,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    costUsd: totals.costUsd,
    buckets
  };
}
