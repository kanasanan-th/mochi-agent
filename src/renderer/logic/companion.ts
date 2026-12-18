// Mochi's idle companion: decides when to speak up and what to say.
//
/* This file is pure (no DOM, no Electron) so the rules can be tested. The app
   gathers a context snapshot, asks pickInsight() for something worth saying,
   shows it, and records that it did so cooldowns hold. */

import type {
  ClipboardInfo,
  CompanionContext,
  CompanionLevel,
  CompanionMemory,
  CompanionPrefs,
  Insight,
  InsightAction,
  InsightCategory,
  InsightDraft,
  LevelConfig
} from '../types/companion.types';

export const CATEGORIES: InsightCategory[] = ['work', 'health', 'quest', 'mood', 'tip', 'clipboard'];

/* How talkative Mochi is: the minimum gap between any two messages, and a
   per-hour cap. "quiet" only speaks up for things that matter. */
export const LEVELS: Record<CompanionLevel, LevelConfig> = {
  quiet: { gapMin: 30, perHour: 2, minPriority: 55 },
  normal: { gapMin: 12, perHour: 4, minPriority: 25 },
  chatty: { gapMin: 5, perHour: 8, minPriority: 0 }
};

export const DEFAULT_PREFS: CompanionPrefs = {
  enabled: true,
  level: 'normal',
  clipboard: false, // reading the clipboard is opt-in
  meetingWatch: false, // reading foreground window title for meeting auto-quiet is opt-in
  categories: { work: true, health: true, quest: true, mood: true, tip: true, clipboard: true }
};

const MIN = 60_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function normalizePrefs(raw: unknown): CompanionPrefs {
  const out: CompanionPrefs = { ...DEFAULT_PREFS, categories: { ...DEFAULT_PREFS.categories } };
  if (!isRecord(raw)) return out;
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
  if (typeof raw.level === 'string' && Object.hasOwn(LEVELS, raw.level)) out.level = raw.level as CompanionLevel;
  if (typeof raw.clipboard === 'boolean') out.clipboard = raw.clipboard;
  if (typeof raw.meetingWatch === 'boolean') out.meetingWatch = raw.meetingWatch;
  const cats = isRecord(raw.categories) ? raw.categories : {};
  for (const c of CATEGORIES) {
    const v = cats[c];
    if (typeof v === 'boolean') out.categories[c] = v;
  }
  return out;
}

export function emptyMemory(): CompanionMemory {
  return { lastAt: 0, shown: {}, hours: [], muted: {}, tipIndex: 0 };
}

// --- clipboard ---------------------------------------------------------------

const ERROR_PATTERNS = [
  /\b(?:Type|Reference|Syntax|Range|Eval|URI)Error\b/,
  /^\s*[A-Za-z]*Error: \S+/m,
  /\bUncaught\b/,
  /Traceback \(most recent call last\)/,
  /^\s*at\s+\S+.*\(.*:\d+:\d+\)/m,
  /\bException in thread\b/,
  /\bpanic:/,
  /\bsegmentation fault\b/i,
  /\bFAILED\b.*\b(?:test|tests|build)\b/i,
  /\berror\s*(?:TS\d+|CS\d+|E\d{3,}|\[E\d+\]):/i,
  /\bnpm ERR!/,
  /\bCannot find module\b/,
  /\bModuleNotFoundError\b/
];

// Looks at copied text and says what it is, without keeping it.
export function classifyClipboard(text: unknown): ClipboardInfo {
  const s = String(text ?? '').trim();
  if (s.length < 20) return { kind: null };
  const snippet = s.slice(0, 1500);
  if (ERROR_PATTERNS.some((re) => re.test(s))) return { kind: 'error', snippet, hash: hashText(s) };
  const lines = s.split(/\r?\n/);
  const codey = lines.length >= 12 && lines.filter((l) => /[{};=()]|^\s{2,}\S/.test(l)).length / lines.length > 0.55;
  if (codey) return { kind: 'code', snippet, hash: hashText(s) };
  return { kind: null };
}

export function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// --- insights ---------------------------------------------------------------

interface Tip {
  id: string;
  text: string;
  action?: InsightAction;
}

const TIPS: Tip[] = [
  {
    id: 'tip-shot',
    text: 'ทริค: กด Ctrl+Alt+S เพื่อแคปหน้าจอแนบเป็นบริบทให้ผมได้ทันที',
    action: { label: 'ลองแคปเลย', type: 'command', value: 'screenshot' }
  },
  {
    id: 'tip-memory',
    text: 'ผมจำสิ่งที่คุยกันข้ามแชทได้ ใช้ /memory เพื่อดูหรือลบสิ่งที่ผมจำไว้',
    action: { label: 'เปิด /memory', type: 'command', value: 'memory' }
  },
  { id: 'tip-mode', text: 'โหมด Ask อ่านอย่างเดียว ส่วน Edit แก้ไฟล์ได้ งานที่ยังไม่แน่ใจเริ่มที่ Ask ก่อนปลอดภัยกว่า' },
  { id: 'tip-effort', text: 'งานยากๆ ลองตั้ง Effort เป็น High ผมจะคิดนานขึ้นและเรียกบอสออกมา' },
  { id: 'tip-resize', text: 'ลากขอบหน้าต่างแชทเพื่อปรับขนาดได้ หรือกดปุ่ม expand ให้ใหญ่เต็มที่' },
  { id: 'tip-files', text: 'ลากไฟล์มาป้อนให้ผมได้เลย ผมจะกินแล้วอ่านเป็นบริบท' },
  {
    id: 'tip-jobs',
    text: 'ดูงานที่กำลังรันและประวัติได้ที่แท็บ Jobs หรือพิมพ์ /jobs',
    action: { label: 'เปิด Jobs', type: 'tab', value: 'jobs' }
  }
];

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function hoursText(min: number): string {
  if (min < 90) return `${Math.round(min)} นาที`;
  return `${Math.round(min / 6) / 10} ชั่วโมง`;
}

// Every message Mochi could say right now, with a priority (0-100).
export function candidates(ctx: CompanionContext): Insight[] {
  const out: Insight[] = [];
  const now = ctx.now ?? Date.now();
  const hour = ctx.hour ?? new Date(now).getHours();
  const add = (c: InsightDraft) => out.push({ mood: 'idle', actions: [], cooldownMin: 60, key: c.id, ...c });

  // --- work ---
  const job = ctx.lastJob;
  if (job && job.failed && job.finishedAgoMin <= 30) {
    add({
      id: 'job-failed',
      key: `job-failed:${job.id}`,
      category: 'work',
      priority: 90,
      cooldownMin: 24 * 60,
      mood: 'confused',
      text: `งาน "${shorten(job.title, 40)}" เมื่อกี้ไม่สำเร็จ ให้ผมช่วยดูสาเหตุไหม?`,
      actions: [
        { label: 'ดู Jobs', type: 'tab', value: 'jobs' },
        { label: 'ลองใหม่', type: 'prompt', value: 'งานก่อนหน้าไม่สำเร็จ ช่วยหาสาเหตุและลองทำใหม่' }
      ]
    });
  }
  const git = ctx.git;
  if (git?.isRepo) {
    if ((git.behind ?? 0) > 0) {
      add({
        id: 'git-behind',
        category: 'work',
        priority: 65,
        cooldownMin: 120,
        mood: 'excited',
        text: `remote มี commit ใหม่ ${git.behind} รายการที่ยังไม่ได้ดึงมา (${git.branch})`,
        actions: [
          { label: 'สรุปให้หน่อย', type: 'prompt', value: 'สรุปว่า commit ใหม่บน remote เปลี่ยนอะไรบ้าง (ใช้ git log ..@{u})' }
        ]
      });
    }
    if ((git.changed ?? 0) >= 6) {
      add({
        id: 'git-dirty',
        category: 'work',
        priority: 60,
        cooldownMin: 90,
        mood: 'idle',
        text: `มีไฟล์ที่ยังไม่ได้ commit ${git.changed} ไฟล์ จะให้ผมสรุปและเสนอข้อความ commit ไหม?`,
        actions: [
          {
            label: 'สรุปการเปลี่ยนแปลง',
            type: 'prompt',
            value: 'สรุปการเปลี่ยนแปลงที่ยังไม่ commit และเสนอข้อความ commit ที่เหมาะสม (ยังไม่ต้อง commit)'
          },
          { label: 'รีวิวให้', type: 'prompt', value: 'รีวิวการเปลี่ยนแปลงที่ยังไม่ commit หาบั๊กหรือจุดที่น่าห่วง' }
        ]
      });
    }
    if ((git.changed ?? 0) > 0 && (git.lastCommitAgeMin ?? 0) >= 240) {
      add({
        id: 'git-stale',
        category: 'work',
        priority: 55,
        cooldownMin: 180,
        text: `commit ล่าสุดเมื่อ ${hoursText(git.lastCommitAgeMin ?? 0)} ที่แล้ว และมีงานค้างอยู่ ${git.changed} ไฟล์ ลอง commit เก็บไว้หน่อยไหม`,
        actions: [{ label: 'ช่วยเขียนข้อความ commit', type: 'prompt', value: 'ช่วยเสนอข้อความ commit จากการเปลี่ยนแปลงตอนนี้' }]
      });
    }
    if ((git.ahead ?? 0) >= 3) {
      add({
        id: 'git-ahead',
        category: 'work',
        priority: 40,
        cooldownMin: 240,
        text: `มี ${git.ahead} commit ที่ยังไม่ได้ push ขึ้น remote`
      });
    }
  }

  // --- coming back ---
  if ((ctx.awayMin ?? 0) >= 30) {
    const done = ctx.finishedWhileAway || 0;
    add({
      id: 'welcome-back',
      key: 'welcome-back',
      category: 'mood',
      priority: 80,
      cooldownMin: 30,
      mood: 'happy',
      text:
        done > 0
          ? `ยินดีต้อนรับกลับ! ระหว่างที่ไม่อยู่ มี ${done} ${plural(done, 'งาน', 'งาน')} ที่ทำเสร็จแล้ว`
          : 'ยินดีต้อนรับกลับครับ ผมนั่งเล่นรออยู่ตรงนี้',
      actions: done > 0 ? [{ label: 'ดู Jobs', type: 'tab', value: 'jobs' }] : []
    });
  }

  // --- health ---
  const activeMin = ctx.activeMin ?? 0;
  if (activeMin >= 75) {
    add({
      id: 'break',
      category: 'health',
      priority: 70,
      cooldownMin: 60,
      mood: 'idle',
      text: `คุณใช้งานต่อเนื่องมา ${hoursText(activeMin)} แล้ว ลุกยืดเส้นยืดสาย พักสายตาสัก 5 นาทีนะ`
    });
  } else if (activeMin >= 45 && hour >= 9 && hour < 19) {
    add({ id: 'water', category: 'health', priority: 30, cooldownMin: 150, text: 'จิบน้ำสักหน่อยไหม? ทำงานมาพักใหญ่แล้ว' });
  }
  if (hour >= 1 && hour < 5) {
    add({
      id: 'late-night',
      category: 'health',
      priority: 50,
      cooldownMin: 24 * 60,
      text: 'ดึกมากแล้วนะ งานที่เหลือถ้าไม่ด่วน พักก่อนแล้วค่อยทำต่อพรุ่งนี้ก็ได้'
    });
  }

  // --- quests & progress ---
  const prog = ctx.progression;
  if (prog) {
    const quests = prog.daily?.quests || [];
    const close = quests.find(
      (q) => !q.claimed && q.progress < q.target && q.target - q.progress === 1 && q.progress > 0
    );
    if (close) {
      add({
        id: 'quest-close',
        key: `quest-close:${close.id}`,
        category: 'quest',
        priority: 58,
        cooldownMin: 24 * 60,
        mood: 'excited',
        text: `ภารกิจ "${close.title}" เหลืออีกแค่ 1 ครั้ง! รางวัล +${close.reward} Magicules`
      });
    }
    const today = ctx.today || dayKey(now);
    if (prog.streak >= 2 && prog.lastActiveDay && prog.lastActiveDay !== today && hour >= 19) {
      add({
        id: 'streak-risk',
        category: 'quest',
        priority: 62,
        cooldownMin: 6 * 60,
        mood: 'confused',
        text: `สตรีค ${prog.streak} วันของเรายังไม่ได้ต่อวันนี้ ถามผมสักข้อก็รักษาไว้ได้แล้ว`
      });
    }
    if (prog.xpNeeded > 0 && prog.xp / prog.xpNeeded >= 0.85) {
      add({
        id: 'level-near',
        category: 'quest',
        priority: 35,
        cooldownMin: 180,
        mood: 'excited',
        text: `อีกนิดเดียวก็เลเวลอัป (${prog.xp}/${prog.xpNeeded}) ผมอยากลองสกิลใหม่แล้ว!`
      });
    }
  }
  if (hour >= 5 && hour < 11) {
    add({
      id: 'morning',
      key: 'morning',
      category: 'mood',
      priority: 45,
      cooldownMin: 20 * 60,
      mood: 'happy',
      text: 'อรุณสวัสดิ์ครับ! วันนี้จะลุยอะไรกันดี'
    });
  }

  // --- clipboard (only when the user opted in) ---
  const clip = ctx.clipboard;
  if (clip?.kind === 'error') {
    add({
      id: 'clip-error',
      key: `clip:${clip.hash}`,
      category: 'clipboard',
      priority: 85,
      cooldownMin: 24 * 60,
      mood: 'confused',
      text: 'เห็นว่าคุณก๊อป error มา ให้ผมช่วยวิเคราะห์ไหม?',
      actions: [
        {
          label: 'วิเคราะห์ error',
          type: 'prompt',
          value: `ช่วยวิเคราะห์ error นี้ บอกสาเหตุและวิธีแก้:\n\n\`\`\`\n${clip.snippet}\n\`\`\``
        }
      ]
    });
  } else if (clip?.kind === 'code') {
    add({
      id: 'clip-code',
      key: `clip:${clip.hash}`,
      category: 'clipboard',
      priority: 30,
      cooldownMin: 24 * 60,
      text: 'ก๊อปโค้ดมาเยอะเลย อยากให้ผมรีวิวหรืออธิบายไหม?',
      actions: [
        { label: 'รีวิวให้', type: 'prompt', value: `รีวิวโค้ดนี้ หาบั๊กและเสนอการปรับปรุง:\n\n\`\`\`\n${clip.snippet}\n\`\`\`` }
      ]
    });
  }

  // --- tips: one per slot, rotating ---
  const tipIndex = ctx.tipIndex ?? 0;
  const tip = TIPS[tipIndex % TIPS.length] as Tip;
  add({
    id: tip.id,
    key: tip.id,
    category: 'tip',
    priority: 20,
    cooldownMin: 8 * 60,
    mood: 'idle',
    text: tip.text,
    actions: tip.action ? [{ label: tip.action.label, type: tip.action.type, value: tip.action.value }] : []
  });

  return out.map((c) => ({ ...c, key: c.key || c.id }));
}

export function tipCount() {
  return TIPS.length;
}

// Chooses what to say, or null. Does not change `memory`: call recordShown().
export function pickInsight(
  ctx: CompanionContext,
  memory: Partial<CompanionMemory> = emptyMemory(),
  prefs: unknown = DEFAULT_PREFS
): Insight | null {
  const p = normalizePrefs(prefs);
  if (!p.enabled || ctx.busy) return null;
  const level = LEVELS[p.level];
  const now = ctx.now ?? Date.now();
  if (now - (memory.lastAt || 0) < level.gapMin * MIN) return null;
  const lastHour = (memory.hours || []).filter((t) => now - t < 60 * MIN);
  if (lastHour.length >= level.perHour) return null;

  const options = candidates(ctx).filter((c) => {
    if (!p.categories[c.category]) return false;
    if (c.category === 'clipboard' && !p.clipboard) return false;
    if (c.priority < level.minPriority) return false;
    if (memory.muted?.[c.id]) return false;
    const last = memory.shown?.[c.key];
    return !(last && now - last < c.cooldownMin * MIN);
  });
  if (!options.length) return null;
  options.sort((a, b) => b.priority - a.priority);
  const top = options[0].priority;
  const tied = options.filter((o) => o.priority === top);
  return tied[Math.floor((ctx.random ?? Math.random)() * tied.length)] ?? null;
}

export function recordShown(
  memory: Partial<CompanionMemory> | null | undefined,
  insight: Pick<Insight, 'key' | 'category'>,
  now = Date.now()
): CompanionMemory {
  const m = { ...emptyMemory(), ...memory };
  const shown: Record<string, number> = { ...m.shown, [insight.key]: now };
  // Forget old cooldown entries so the stored object stays small.
  for (const [k, at] of Object.entries(shown)) if (now - at > 3 * 24 * 60 * MIN) delete shown[k];
  return {
    ...m,
    lastAt: now,
    shown,
    hours: [...(m.hours || []).filter((t) => now - t < 60 * MIN), now],
    tipIndex: insight.category === 'tip' ? (m.tipIndex || 0) + 1 : m.tipIndex || 0
  };
}

// "Don't tell me this again": the insight's id is never offered from now on.
export function muteInsight(memory: Partial<CompanionMemory> | null | undefined, id: string): CompanionMemory {
  const m = { ...emptyMemory(), ...memory };
  return { ...m, muted: { ...(m.muted || {}), [id]: true } };
}

export function unmuteAll(memory: Partial<CompanionMemory> | null | undefined): CompanionMemory {
  return { ...emptyMemory(), ...memory, muted: {} };
}

// What Mochi would say with no limits, for a "show me now" preview.
export function previewInsight(ctx: CompanionContext, prefs: unknown = DEFAULT_PREFS): Insight | null {
  const p = normalizePrefs(prefs);
  const options = candidates(ctx).filter(
    (c) => p.categories[c.category] && (c.category !== 'clipboard' || p.clipboard)
  );
  if (!options.length) return null;
  options.sort((a, b) => b.priority - a.priority);
  return options[0] ?? null;
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shorten(s: unknown, n: number): string {
  const t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
