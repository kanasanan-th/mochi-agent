import { api } from '../libs/api';
import { soundEngine } from '../libs/sound';
import { els } from '../store/elements';
import { state } from '../store/state';
import { showNotice } from '../components/notice';
import { openFileInInspector } from '../components/right-inspector';
import { refreshTools } from './tools';
import { MCP_AGENTS, MCP_AGENT_CAPS, type McpAgent } from '../../shared/types/mcp-global';
import {
  agentMcpNote,
  agentOfProvider,
  buildAgentMcpDraft,
  emptyAgentMcpForm,
  joinArgs,
  type AgentMcpForm
} from '../logic/mcp-form';
import type { McpEntry } from '../../shared/types/slime-api';
import { switchTab } from './shell';
import type {
  InstructionRule,
  InstructionScope,
  McpConfigEntry,
  McpTransport,
  PluginBundle,
  PluginStudioState,
  SkillAuditReport,
  SkillRecord,
  SkillScope
} from '../../shared/types/slime-api';

type PluginSubTab = 'bundles' | 'skills' | 'mcp' | 'instructions' | 'builtin';

const SKILL_TEMPLATES: Record<string, { name: string; description: string; body: string }> = {
  reviewer: {
    name: 'api-reviewer',
    description:
      'Review REST/IPC handlers for input validation, error handling, and OWASP issues. Use when adding or auditing endpoints.',
    body: '# API Reviewer\n1. Validate every input parameter and reject malformed payloads.\n2. Ensure errors do not leak stack traces or secrets.\n3. Confirm unit tests cover happy, edge, and error paths.'
  },
  tester: {
    name: 'unit-tester',
    description:
      'Write structured unit tests with happy, edge, error, and perf tags. Use when implementing or modifying logic.',
    body: '# Unit Tester\n1. Cover [happy], [edge], [error], [notfound], and [perf] cases.\n2. Run the test suite and verify all assertions pass.'
  },
  doc: {
    name: 'doc-sync',
    description:
      'Update README, specs, and CHANGELOG to match code changes. Use when behavior, CLI flags, or APIs change.',
    body: '# Doc Sync\n1. Check affected docs and update paths or commands.\n2. Add a concise entry to CHANGELOG.md.'
  },
  custom: {
    name: 'my-skill',
    description: 'Describe what this skill helps with. Use when the user asks for ...',
    body: '# My Skill\n1. First step\n2. Second step'
  }
};

const SECRET_HINT_RE =
  /(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|AIza[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,})/;

let activeSubTab: PluginSubTab = 'bundles';
let studioState: PluginStudioState | null = null;
let loading = false;
let loadError: string | null = null;
let builtinQuery = '';
let selectedBuiltinSkillKey = '';

/* Local draft state so edits survive list refreshes without losing cursor context. */
let skillDraft: { name: string; scope: SkillScope; description: string; body: string } = {
  ...SKILL_TEMPLATES.reviewer,
  scope: 'project'
};
let skillAuditReport: SkillAuditReport | null = null;
/* Adding a server to an agent's own configuration (global): the form, the command shown for confirmation, the list of
   that agent's servers (read on demand) and the one being removed (asked twice). */
let agentForm: AgentMcpForm | null = null;
let agentPreview: { command: string; cwd: string } | null = null;
let agentList: { agent: McpAgent; items: McpEntry[]; loading: boolean } | null = null;
let agentRemoving = '';
/* The result of the last action, shown inside the card: a notice goes to the chat, which is hidden on this page. */
let agentMessage: { text: string; ok: boolean } | null = null;
let mcpDraft: {
  name: string;
  transport: McpTransport;
  command: string;
  argsText: string;
  url: string;
  envText: string;
} = {
  name: '',
  transport: 'stdio',
  command: 'npx',
  argsText: '',
  url: '',
  envText: ''
};
let ruleDraft: { id?: string; title: string; scope: InstructionScope; content: string } = {
  title: '',
  scope: 'project',
  content: ''
};
let bundleDraft: {
  id: string;
  name: string;
  description: string;
  skills: Set<string>;
  mcps: Set<string>;
  instructionIds: Set<string>;
} = {
  id: '',
  name: '',
  description: '',
  skills: new Set(),
  mcps: new Set(),
  instructionIds: new Set()
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

function parseEnvLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  return out;
}

function formatEnvLines(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export async function refreshPluginStudio(): Promise<void> {
  const prevProj = studioState?.projectPath ?? null;
  loading = true;
  loadError = null;
  if (state.activeTab === 'plugins') renderPlugins();
  try {
    const next = await api.getPluginStudioState(state.settings.project_path || null);
    studioState = next;
    /* When switching projects, reset project-bound drafts so stale data never carries over. */
    if (prevProj !== next.projectPath) {
      mcpDraft = { name: '', transport: 'stdio', command: 'npx', argsText: '', url: '', envText: '' };
      bundleDraft = {
        id: '',
        name: '',
        description: '',
        skills: new Set(),
        mcps: new Set(),
        instructionIds: new Set()
      };
      ruleDraft = { title: '', scope: next.projectPath ? 'project' : 'global', content: '' };
    }
  } catch {
    loadError = 'Could not load Plugin Studio state.';
  } finally {
    loading = false;
    if (state.activeTab === 'plugins') renderPlugins();
  }
}

function renderHeader(data: PluginStudioState): HTMLElement {
  const wrap = el('div', 'plug-top');
  const hd = el('div', 'plug-hd');
  const titleWrap = el('div', 'plug-hd-title');
  titleWrap.append(
    el('h2', '', 'Plugin Studio'),
    el('p', 'muted', 'สร้างและจัดการ Plugin Bundles, Skills, MCP Servers และ Instructions')
  );
  const scope = el(
    'span',
    'plug-scope mono',
    data.projectPath ? data.projectPath : 'No project selected (Global only)'
  );
  hd.append(titleWrap, scope);

  const tabs = el('div', 'plug-tabs');
  tabs.setAttribute('role', 'tablist');
  const builtinCount =
    data.skills.length +
    (state.toolsData.skills?.length || 0) +
    (state.toolsData.commands?.length || 0) +
    (state.toolsData.mcp?.length || 0);
  const defs: Array<{ id: PluginSubTab; label: string; count: number }> = [
    { id: 'bundles', label: 'Bundles', count: data.bundles.length },
    { id: 'skills', label: 'Skills', count: data.skills.length },
    { id: 'mcp', label: 'MCP', count: data.mcps.length },
    { id: 'instructions', label: 'Instructions', count: data.instructions.length },
    { id: 'builtin', label: 'Built-in', count: builtinCount }
  ];
  for (const d of defs) {
    const b = el('button', `plug-tab${activeSubTab === d.id ? ' active' : ''}`);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(activeSubTab === d.id));
    b.append(document.createTextNode(d.label), el('span', 'plug-badge', String(d.count)));
    b.addEventListener('click', () => {
      soundEngine.playClick();
      activeSubTab = d.id;
      renderPlugins();
    });
    tabs.appendChild(b);
  }
  wrap.append(hd, tabs);
  return wrap;
}

/* ---- Tab 1: Plugin Bundles ---- */
function renderBundlesTab(data: PluginStudioState): HTMLElement {
  const grid = el('div', 'plug-split');

  const left = el('div', 'plug-card');
  const lhd = el('div', 'plug-card-hd');
  lhd.append(el('h3', '', 'Installed Bundles'));
  const newBtn = el('button', 'btn mini primary', '+ New');
  newBtn.type = 'button';
  newBtn.addEventListener('click', () => {
    soundEngine.playClick();
    bundleDraft = { id: '', name: '', description: '', skills: new Set(), mcps: new Set(), instructionIds: new Set() };
    renderPlugins();
  });
  lhd.appendChild(newBtn);
  left.appendChild(lhd);
  left.appendChild(el('p', 'muted', 'การเปิด/ปิด bundle มีผลกับกฎ Instructions ของ bundle เท่านั้น ไม่ได้เปิด/ปิด Skill หรือ MCP'));

  if (!data.projectPath) {
    left.appendChild(el('p', 'muted', 'เลือกโฟลเดอร์โปรเจกต์ก่อนเพื่อสร้างและจัดการ Plugin Bundle (.mochi/plugins/)'));
  } else if (!data.bundles.length) {
    left.appendChild(el('p', 'muted', 'ยังไม่มี Plugin Bundle — สร้างชุดแรกทางด้านขวาได้เลย'));
  } else {
    const list = el('div', 'plug-list');
    for (const b of data.bundles) {
      const row = el('div', `plug-item${bundleDraft.id === b.id ? ' selected' : ''}`);
      const meta = el('div', 'plug-item-meta');
      const t = el('div', 'plug-item-title');
      t.append(el('span', '', b.name), el('span', `plug-pill ${b.enabled ? 'ok' : ''}`, b.enabled ? 'on' : 'off'));
      meta.append(
        t,
        el(
          'div',
          'plug-item-desc',
          `${b.skills.length} skills · ${b.mcps.length} MCP · ${b.instructionIds.length} rules`
        )
      );
      meta.addEventListener('click', () => {
        soundEngine.playClick();
        bundleDraft = {
          id: b.id,
          name: b.name,
          description: b.description,
          skills: new Set(b.skills),
          mcps: new Set(b.mcps),
          instructionIds: new Set(b.instructionIds)
        };
        renderPlugins();
      });
      const sw = el('button', 'sw');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(b.enabled));
      sw.setAttribute('aria-label', `Toggle ${b.name}`);
      sw.addEventListener('click', async (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        const res = await api.togglePluginBundle(b.id, !b.enabled, data.projectPath);
        if (!res.ok) showNotice(res.error);
        else {
          showNotice(`${!b.enabled ? 'เปิด' : 'ปิด'} bundle "${b.name}" แล้ว`);
          await refreshPluginStudio();
        }
      });
      row.append(meta, sw);
      list.appendChild(row);
    }
    left.appendChild(list);
  }

  const ioRow = el('div', 'plug-actions');
  const exportBtn = el('button', 'btn mini', 'Copy JSON');
  exportBtn.type = 'button';
  exportBtn.disabled = !bundleDraft.id;
  exportBtn.addEventListener('click', async () => {
    const hit = data.bundles.find((x) => x.id === bundleDraft.id);
    if (!hit) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(hit, null, 2));
      showNotice(`คัดลอก JSON ของ "${hit.name}" แล้ว`);
    } catch {
      showNotice('คัดลอกไม่สำเร็จ');
    }
  });
  const importBtn = el('button', 'btn mini', 'Import JSON');
  importBtn.type = 'button';
  importBtn.disabled = !data.projectPath;
  importBtn.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      const parsed = JSON.parse(clip) as Partial<PluginBundle>;
      const res = await api.savePluginBundle(
        {
          id: String(parsed.id || ''),
          name: String(parsed.name || parsed.id || ''),
          description: String(parsed.description || ''),
          enabled: parsed.enabled !== false,
          skills: Array.isArray(parsed.skills) ? parsed.skills.map(String) : [],
          mcps: Array.isArray(parsed.mcps) ? parsed.mcps.map(String) : [],
          instructionIds: Array.isArray(parsed.instructionIds) ? parsed.instructionIds.map(String) : []
        },
        data.projectPath
      );
      if (!res.ok) showNotice(res.error);
      else {
        showNotice(`นำเข้า bundle "${res.bundle.name}" แล้ว`);
        await refreshPluginStudio();
      }
    } catch {
      showNotice('วาง JSON ของ Plugin Bundle ไว้ในคลิปบอร์ดก่อนกด Import');
    }
  });
  ioRow.append(importBtn, exportBtn);
  left.appendChild(ioRow);

  /* Bundle editor */
  const right = el('form', 'plug-card plug-form');
  right.appendChild(el('h3', '', bundleDraft.id ? `Edit Bundle · ${bundleDraft.id}` : 'Create Plugin Bundle'));

  const row2 = el('div', 'plug-row2');
  const idLabel = el('label', 'plug-field', 'Bundle ID (a-z, 0-9, -)');
  const idInput = el('input', 'plug-input mono');
  idInput.value = bundleDraft.id;
  idInput.placeholder = 'frontend-kit';
  idInput.addEventListener('input', () => {
    bundleDraft.id = idInput.value;
  });
  idLabel.appendChild(idInput);

  const nameLabel = el('label', 'plug-field', 'Display Name');
  const nameInput = el('input', 'plug-input');
  nameInput.value = bundleDraft.name;
  nameInput.placeholder = 'Frontend Kit';
  nameInput.addEventListener('input', () => {
    bundleDraft.name = nameInput.value;
  });
  nameLabel.appendChild(nameInput);
  row2.append(idLabel, nameLabel);
  right.appendChild(row2);

  const descLabel = el('label', 'plug-field', 'Description');
  const descInput = el('input', 'plug-input');
  descInput.value = bundleDraft.description;
  descInput.placeholder = 'มัดรวม Skill, MCP และ Rule สำหรับงานเฉพาะทาง';
  descInput.addEventListener('input', () => {
    bundleDraft.description = descInput.value;
  });
  descLabel.appendChild(descInput);
  right.appendChild(descLabel);

  const makeChecklist = (title: string, items: Array<{ id: string; label: string }>, selected: Set<string>) => {
    const sec = el('div', 'plug-check-sec');
    sec.appendChild(el('div', 'plug-sublabel', title));
    if (!items.length) {
      sec.appendChild(el('span', 'muted', 'ยังไม่มีรายการ'));
      return sec;
    }
    const wrap = el('div', 'plug-chips');
    for (const it of items) {
      const chip = el('button', `plug-chip${selected.has(it.id) ? ' active' : ''}`, it.label);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        if (selected.has(it.id)) selected.delete(it.id);
        else selected.add(it.id);
        chip.classList.toggle('active', selected.has(it.id));
      });
      wrap.appendChild(chip);
    }
    sec.appendChild(wrap);
    return sec;
  };

  right.append(
    makeChecklist(
      'Included Skills',
      data.skills.map((s) => ({ id: s.name, label: `/${s.name}` })),
      bundleDraft.skills
    ),
    makeChecklist(
      'Included MCP Servers',
      data.mcps.map((m) => ({ id: m.name, label: m.name })),
      bundleDraft.mcps
    ),
    makeChecklist(
      'Included Instruction Rules',
      data.instructions.map((r) => ({ id: r.id, label: r.title })),
      bundleDraft.instructionIds
    )
  );

  const acts = el('div', 'plug-actions');
  if (bundleDraft.id && data.bundles.some((x) => x.id === bundleDraft.id)) {
    const delBtn = el('button', 'btn mini danger', 'Delete Bundle');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const res = await api.deletePluginBundle(bundleDraft.id, data.projectPath);
      if (!res.ok) showNotice(res.error);
      else {
        showNotice(`ลบ bundle "${bundleDraft.id}" แล้ว`);
        bundleDraft = {
          id: '',
          name: '',
          description: '',
          skills: new Set(),
          mcps: new Set(),
          instructionIds: new Set()
        };
        await refreshPluginStudio();
      }
    });
    acts.appendChild(delBtn);
  }
  const saveBtn = el('button', 'btn mini primary', 'Save Bundle');
  saveBtn.type = 'submit';
  saveBtn.disabled = !data.projectPath;
  acts.appendChild(saveBtn);
  right.appendChild(acts);

  right.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api.savePluginBundle(
      {
        id: bundleDraft.id,
        name: bundleDraft.name || bundleDraft.id,
        description: bundleDraft.description,
        skills: [...bundleDraft.skills],
        mcps: [...bundleDraft.mcps],
        instructionIds: [...bundleDraft.instructionIds]
      },
      data.projectPath
    );
    if (!res.ok) showNotice(res.error);
    else {
      showNotice(`บันทึก Plugin Bundle "${res.bundle.name}" แล้ว`);
      await refreshPluginStudio();
    }
  });

  grid.append(left, right);
  return grid;
}

/* ---- Tab 2: Skills Builder ---- */
function renderSkillsTab(data: PluginStudioState): HTMLElement {
  const grid = el('div', 'plug-split');

  const left = el('div', 'plug-card');
  const lhd = el('div', 'plug-card-hd');
  lhd.append(el('h3', '', 'Skills'));
  const newBtn = el('button', 'btn mini primary', '+ New Skill');
  newBtn.type = 'button';
  newBtn.addEventListener('click', () => {
    soundEngine.playClick();
    skillDraft = { ...SKILL_TEMPLATES.custom, scope: data.projectPath ? 'project' : 'user' };
    renderPlugins();
  });
  lhd.appendChild(newBtn);
  left.appendChild(lhd);

  const tplLabel = el('label', 'plug-field', 'Quick Template');
  const tplSel = el('select', 'plug-input');
  for (const [k, label] of [
    ['reviewer', 'Code & API Reviewer'],
    ['tester', 'Test Matrix Writer'],
    ['doc', 'Doc & Changelog Sync'],
    ['custom', 'Blank Skill']
  ]) {
    const opt = el('option', '', label);
    opt.value = k;
    tplSel.appendChild(opt);
  }
  tplSel.addEventListener('change', () => {
    const tpl = SKILL_TEMPLATES[tplSel.value] || SKILL_TEMPLATES.custom;
    skillDraft = { ...tpl, scope: skillDraft.scope };
    renderPlugins();
  });
  tplLabel.appendChild(tplSel);
  left.appendChild(tplLabel);

  const list = el('div', 'plug-list');
  if (!data.skills.length) {
    list.appendChild(el('p', 'muted', 'ยังไม่มี Skill ในโปรเจกต์นี้'));
  } else {
    for (const sk of data.skills) {
      const row = el(
        'div',
        `plug-item${skillDraft.name === sk.name && skillDraft.scope === sk.scope ? ' selected' : ''}`
      );
      const meta = el('div', 'plug-item-meta');
      const t = el('div', 'plug-item-title');
      t.append(
        el('span', 'plug-pill skill', `/${sk.name}`),
        el('span', 'plug-pill', sk.sourceLabel || sk.scope),
        el('span', `plug-pill ${sk.valid ? 'ok' : 'warn'}`, sk.valid ? 'valid' : 'fix')
      );
      meta.append(t, el('div', 'plug-item-desc', sk.description || sk.validationIssue || ''));
      row.appendChild(meta);
      row.addEventListener('click', () => {
        soundEngine.playClick();
        skillDraft = { name: sk.name, scope: sk.scope, description: sk.description, body: sk.body };
        skillAuditReport = null;
        renderPlugins();
      });
      list.appendChild(row);
    }
  }
  left.appendChild(list);

  const right = el('form', 'plug-card plug-form');
  right.appendChild(el('h3', '', 'Skill Editor (SKILL.md)'));

  const row2 = el('div', 'plug-row2');
  const nameLabel = el('label', 'plug-field', 'Skill Name (a-z, 0-9, -)');
  const nameInput = el('input', 'plug-input mono');
  nameInput.value = skillDraft.name;
  nameInput.addEventListener('input', () => {
    skillDraft.name = nameInput.value;
    updateHint();
  });
  nameLabel.appendChild(nameInput);

  const scopeLabel = el('label', 'plug-field', 'Scope');
  const scopeSel = el('select', 'plug-input');
  for (const [val, txt] of [
    ['project', 'Project (.agents/skills/)'],
    ['user', 'Global (~/.agents/skills/)']
  ]) {
    const opt = el('option', '', txt);
    opt.value = val;
    if (skillDraft.scope === val) opt.selected = true;
    scopeSel.appendChild(opt);
  }
  scopeSel.addEventListener('change', () => {
    skillDraft.scope = scopeSel.value === 'user' ? 'user' : 'project';
  });
  scopeLabel.appendChild(scopeSel);
  row2.append(nameLabel, scopeLabel);
  right.appendChild(row2);

  const descLabel = el('label', 'plug-field', 'Description');
  const descInput = el('input', 'plug-input');
  descInput.value = skillDraft.description;
  descInput.placeholder = 'อธิบายสั้นๆ ว่า skill นี้ทำอะไรและเหมาะกับงานแบบไหน';
  descInput.addEventListener('input', () => {
    skillDraft.description = descInput.value;
    skillAuditReport = null;
    updateHint();
  });
  descLabel.appendChild(descInput);
  right.appendChild(descLabel);

  const bodyLabel = el('label', 'plug-field', 'Instructions (Markdown)');
  const bodyArea = el('textarea', 'plug-input mono');
  bodyArea.rows = 7;
  bodyArea.value = skillDraft.body;
  bodyArea.addEventListener('input', () => {
    skillDraft.body = bodyArea.value;
    skillAuditReport = null;
    updateHint();
  });
  bodyLabel.appendChild(bodyArea);
  right.appendChild(bodyLabel);

  const hint = el('div', 'plug-alert');
  const updateHint = () => {
    const cleanName = skillDraft.name.trim();
    const okName = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(cleanName) && !cleanName.includes('--');
    const hasSecret = SECRET_HINT_RE.test(skillDraft.description) || SECRET_HINT_RE.test(skillDraft.body);
    if (hasSecret) {
      hint.className = 'plug-alert warn';
      hint.textContent = 'คำเตือน: พบข้อความคล้าย API key/secret กรุณาลบออกก่อนบันทึก';
    } else if (!okName) {
      hint.className = 'plug-alert warn';
      hint.textContent = 'ชื่อ Skill ต้องเป็นตัวพิมพ์เล็ก a-z, 0-9 หรือขีดเดี่ยว (-) ความยาว 1–64 ตัวอักษร';
    } else if (!skillDraft.description.trim()) {
      hint.className = 'plug-alert warn';
      hint.textContent = 'กรุณาใส่คำอธิบายสั้นๆ ของ Skill';
    } else {
      hint.className = 'plug-alert ok';
      hint.textContent = 'พร้อมบันทึกเป็น SKILL.md (กด Audit Skill เพื่อตรวจมาตรฐาน agentskills.io ได้)';
    }
  };
  updateHint();
  right.appendChild(hint);

  if (skillAuditReport) {
    const report = skillAuditReport;
    const box = el('div', 'plug-audit');
    const hd = el('div', 'plug-audit-hd');
    hd.append(
      el('strong', '', `agentskills.io Audit · ${report.score}/100`),
      el(
        'span',
        `plug-pill ${report.grade === 'pass' ? 'ok' : report.grade === 'warn' ? 'rule' : 'warn'}`,
        `${report.lineCount} lines · ~${report.estimatedFrontmatterTokens} tok`
      )
    );
    box.appendChild(hd);
    const listWrap = el('div', 'plug-audit-list');
    for (const c of report.checks) {
      const row = el('div', 'plug-audit-row');
      const badgeCls =
        c.severity === 'pass' ? 'ok' : c.severity === 'error' ? 'warn' : c.severity === 'warn' ? 'rule' : 'mcp';
      row.append(
        el('span', `plug-pill ${badgeCls}`, c.severity.toUpperCase()),
        el('div', 'plug-audit-txt', `${c.title} — ${c.detail}`)
      );
      listWrap.appendChild(row);
    }
    box.appendChild(listWrap);
    right.appendChild(box);
  }

  const acts = el('div', 'plug-actions');
  const existingSkill = data.skills.find(
    (s: SkillRecord) => s.name === skillDraft.name && s.scope === skillDraft.scope
  );
  if (existingSkill) {
    const delBtn = el('button', 'btn mini danger', 'Delete');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const res = await api.deletePluginSkill(existingSkill.name, existingSkill.scope, data.projectPath);
      if (!res.ok) showNotice(res.error);
      else {
        showNotice(`ลบ skill /${existingSkill.name} แล้ว`);
        skillAuditReport = null;
        await refreshTools();
        await refreshPluginStudio();
      }
    });
    acts.appendChild(delBtn);

    if (existingSkill.scope === 'project') {
      const ideBtn = el('button', 'btn mini', 'Open in IDE');
      ideBtn.type = 'button';
      ideBtn.addEventListener('click', () => {
        switchTab('chat');
        void openFileInInspector(`${existingSkill.sourceLabel || '.agents/skills'}/${existingSkill.name}/SKILL.md`);
      });
      acts.appendChild(ideBtn);
    }
  }
  const auditBtn = el('button', 'btn mini', 'Audit Skill');
  auditBtn.type = 'button';
  auditBtn.title = 'ตรวจความถูกต้องและคำแนะนำตามมาตรฐาน agentskills.io';
  auditBtn.addEventListener('click', async () => {
    soundEngine.playClick();
    skillAuditReport = await api.auditPluginSkill(skillDraft, data.projectPath);
    renderPlugins();
  });
  acts.appendChild(auditBtn);

  const saveBtn = el('button', 'btn mini primary', 'Save Skill');
  saveBtn.type = 'submit';
  acts.appendChild(saveBtn);
  right.appendChild(acts);

  right.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api.savePluginSkill(skillDraft, data.projectPath);
    if (!res.ok) showNotice(res.error);
    else {
      showNotice(`บันทึก /${skillDraft.name} เรียบร้อย`);
      await refreshTools();
      await refreshPluginStudio();
    }
  });

  grid.append(left, right);
  return grid;
}

/* ---- Tab 3: MCP Servers (.mcp.json) ---- */
function renderMcpTab(data: PluginStudioState): HTMLElement {
  const grid = el('div', 'plug-split');

  const left = el('div', 'plug-card');
  const lhd = el('div', 'plug-card-hd');
  lhd.append(el('h3', '', 'Project MCP (.mcp.json)'));
  const newBtn = el('button', 'btn mini primary', '+ Add MCP');
  newBtn.type = 'button';
  newBtn.addEventListener('click', () => {
    soundEngine.playClick();
    mcpDraft = { name: '', transport: 'stdio', command: 'npx', argsText: '', url: '', envText: '' };
    renderPlugins();
  });
  lhd.appendChild(newBtn);
  left.appendChild(lhd);

  if (!data.projectPath) {
    left.appendChild(el('p', 'muted', 'เลือกโฟลเดอร์โปรเจกต์ก่อนเพื่อสร้างหรือแก้ .mcp.json'));
  } else if (!data.mcps.length) {
    left.appendChild(el('p', 'muted', 'ยังไม่มี MCP server ใน .mcp.json ของโปรเจกต์นี้'));
  } else {
    const list = el('div', 'plug-list');
    for (const m of data.mcps) {
      const row = el('div', `plug-item${mcpDraft.name === m.name ? ' selected' : ''}`);
      const meta = el('div', 'plug-item-meta');
      const t = el('div', 'plug-item-title');
      t.append(el('span', 'plug-pill mcp', m.transport), el('span', '', m.name));
      meta.append(
        t,
        el('div', 'plug-item-desc mono', m.transport === 'http' ? m.url : `${m.command} ${m.args.join(' ')}`)
      );
      row.appendChild(meta);
      row.addEventListener('click', () => {
        soundEngine.playClick();
        mcpDraft = {
          name: m.name,
          transport: m.transport,
          command: m.command,
          argsText: m.args.join(' '),
          url: m.url,
          envText: formatEnvLines(m.env)
        };
        renderPlugins();
      });
      list.appendChild(row);
    }
    left.appendChild(list);
  }

  const right = el('form', 'plug-card plug-form');
  right.appendChild(el('h3', '', 'MCP Server Config'));

  const row2 = el('div', 'plug-row2');
  const nameLabel = el('label', 'plug-field', 'Server Name (a-z, 0-9, -)');
  const nameInput = el('input', 'plug-input mono');
  nameInput.value = mcpDraft.name;
  nameInput.placeholder = 'postgres-local';
  nameInput.addEventListener('input', () => {
    mcpDraft.name = nameInput.value;
  });
  nameLabel.appendChild(nameInput);

  const trLabel = el('label', 'plug-field', 'Transport');
  const trSel = el('select', 'plug-input');
  for (const [val, txt] of [
    ['stdio', 'Stdio (Local Command)'],
    ['http', 'HTTP / SSE (Remote URL)']
  ]) {
    const opt = el('option', '', txt);
    opt.value = val;
    if (mcpDraft.transport === val) opt.selected = true;
    trSel.appendChild(opt);
  }
  trSel.addEventListener('change', () => {
    mcpDraft.transport = trSel.value === 'http' ? 'http' : 'stdio';
    renderPlugins();
  });
  trLabel.appendChild(trSel);
  row2.append(nameLabel, trLabel);
  right.appendChild(row2);

  if (mcpDraft.transport === 'http') {
    const urlLabel = el('label', 'plug-field', 'Server URL (http:// or https://)');
    const urlInput = el('input', 'plug-input mono');
    urlInput.value = mcpDraft.url;
    urlInput.placeholder = 'https://learn.microsoft.com/api/mcp';
    urlInput.addEventListener('input', () => {
      mcpDraft.url = urlInput.value;
    });
    urlLabel.appendChild(urlInput);
    right.appendChild(urlLabel);
  } else {
    const cmdRow = el('div', 'plug-row2');
    const cmdLabel = el('label', 'plug-field', 'Command');
    const cmdInput = el('input', 'plug-input mono');
    cmdInput.value = mcpDraft.command;
    cmdInput.placeholder = 'npx';
    cmdInput.addEventListener('input', () => {
      mcpDraft.command = cmdInput.value;
    });
    cmdLabel.appendChild(cmdInput);

    const argsLabel = el('label', 'plug-field', 'Args (space-separated)');
    const argsInput = el('input', 'plug-input mono');
    argsInput.value = mcpDraft.argsText;
    argsInput.placeholder = '-y @modelcontextprotocol/server-filesystem .';
    argsInput.addEventListener('input', () => {
      mcpDraft.argsText = argsInput.value;
    });
    argsLabel.appendChild(argsInput);
    cmdRow.append(cmdLabel, argsLabel);
    right.appendChild(cmdRow);
  }

  const envLabel = el('label', 'plug-field', 'Env Vars (KEY=${ENV_VAR} ทีละบรรทัด — ห้ามวาง secret จริง)');
  const envArea = el('textarea', 'plug-input mono');
  envArea.rows = 3;
  envArea.value = mcpDraft.envText;
  envArea.placeholder = 'API_TOKEN=${MY_API_TOKEN}';
  const secAlert = el('div', 'plug-alert ok');
  const syncSecretAlert = () => {
    if (
      SECRET_HINT_RE.test(mcpDraft.envText) ||
      SECRET_HINT_RE.test(mcpDraft.url) ||
      SECRET_HINT_RE.test(mcpDraft.argsText)
    ) {
      secAlert.className = 'plug-alert warn';
      secAlert.textContent = 'คำเตือนความปลอดภัย: พบข้อความคล้าย secret จริง กรุณาเปลี่ยนเป็นตัวแปร ${ENV_VAR} แทน';
    } else {
      secAlert.className = 'plug-alert ok';
      secAlert.textContent = 'ปลอดภัย: ไม่พบ API key หรือ token จริงในค่าตั้งค่า';
    }
  };
  envArea.addEventListener('input', () => {
    mcpDraft.envText = envArea.value;
    syncSecretAlert();
  });
  syncSecretAlert();
  envLabel.appendChild(envArea);
  right.append(envLabel, secAlert);

  const acts = el('div', 'plug-actions');
  const existingMcp = data.mcps.find((m: McpConfigEntry) => m.name === mcpDraft.name);
  if (existingMcp) {
    const delBtn = el('button', 'btn mini danger', 'Delete MCP');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const res = await api.deletePluginMcp(existingMcp.name, data.projectPath);
      if (!res.ok) showNotice(res.error);
      else {
        showNotice(`ลบ MCP "${existingMcp.name}" แล้ว`);
        mcpDraft = { name: '', transport: 'stdio', command: 'npx', argsText: '', url: '', envText: '' };
        await refreshTools();
        await refreshPluginStudio();
      }
    });
    acts.appendChild(delBtn);
  }
  const saveBtn = el('button', 'btn mini primary', 'Save to .mcp.json');
  saveBtn.type = 'submit';
  saveBtn.disabled = !data.projectPath;
  acts.appendChild(saveBtn);
  right.appendChild(acts);

  right.addEventListener('submit', async (e) => {
    e.preventDefault();
    const args = mcpDraft.argsText
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await api.savePluginMcp(
      {
        name: mcpDraft.name,
        transport: mcpDraft.transport,
        command: mcpDraft.command,
        args,
        url: mcpDraft.url,
        env: parseEnvLines(mcpDraft.envText)
      },
      data.projectPath
    );
    if (!res.ok) showNotice(res.error);
    else {
      showNotice(`บันทึก MCP "${mcpDraft.name}" ลง .mcp.json แล้ว`);
      await refreshTools();
      await refreshPluginStudio();
    }
  });

  grid.append(left, right);
  const stack = el('div', 'plug-stack');
  stack.append(grid, renderAgentMcpCard(data));
  return stack;
}

/* `silent` is for calls made while the page is being drawn: it must not draw again before the list has arrived. */
async function loadAgentList(agent: McpAgent, projectPath: string | null, silent = false): Promise<void> {
  agentList = { agent, items: [], loading: true };
  if (!silent) renderPlugins();
  const res = await api.listTools(agent, projectPath || '').catch(() => null);
  agentList = { agent, items: res?.mcp ?? [], loading: false };
  renderPlugins();
}

/* ---- MCP servers in an agent's own configuration (global) ---- */
function renderAgentMcpCard(data: PluginStudioState): HTMLElement {
  const card = el('div', 'plug-card');
  if (!agentForm) agentForm = emptyAgentMcpForm(agentOfProvider(state.settings.provider) ?? 'agy');
  const form = agentForm;
  const caps = MCP_AGENT_CAPS[form.agent];

  const hd = el('div', 'plug-card-hd');
  hd.append(el('h3', '', 'MCP ของ Agent (Global)'), el('span', 'plug-badge', 'เพิ่มผ่านคำสั่ง mcp ของ CLI'));
  card.appendChild(hd);
  card.appendChild(
    el(
      'p',
      'muted',
      'เพิ่ม ลบ หรือเปิด/ปิด MCP ในการตั้งค่าของ Agent เอง (ใช้ได้ทุกโปรเจกต์) Mochi รันคำสั่ง mcp ของ CLI นั้นให้ ไม่แก้ไฟล์ตั้งค่าเอง และแสดงคำสั่งเต็มให้ยืนยันก่อนทุกครั้ง'
    )
  );

  /* The bundled web tools: the form is filled in, and the person still sees the command and confirms it. */
  const web = el('div', 'plug-row2');
  const webBtn = el('button', 'btn mini', 'ติดตั้ง mochi-web (ค้นเว็บ) ให้ Agent นี้');
  webBtn.type = 'button';
  webBtn.title =
    'web_search และ web_fetch ไม่ต้องมี API key: ข้อความค้นหาและ URL ที่ Agent สั่งจะถูกส่งออกไปยังเว็บ (DuckDuckGo, Wikipedia ฯลฯ)';
  webBtn.addEventListener('click', async () => {
    const p = await api.getMochiWebPreset();
    if (!p.ok) {
      agentMessage = { ok: false, text: p.error };
    } else {
      agentForm = {
        ...form,
        scope: 'global',
        name: p.name,
        transport: 'stdio',
        command: p.command,
        argsText: joinArgs(p.args),
        envText: '',
        headersText: ''
      };
      agentPreview = null;
      agentMessage = {
        ok: p.nodeFound,
        text: p.nodeFound
          ? 'เตรียมค่า mochi-web ให้แล้ว กด "ดูคำสั่งก่อนเพิ่ม" เพื่อตรวจก่อนติดตั้ง'
          : 'ไม่พบ node ใน PATH: Agent จะเริ่ม mochi-web ไม่ได้จนกว่าจะติดตั้ง Node.js'
      };
    }
    renderPlugins();
  });
  web.append(webBtn, el('span', 'muted', 'ให้ Agent ค้นเว็บและอ่านหน้าเว็บได้ (ไม่ต้องมี API key)'));
  card.appendChild(web);

  const pick = el('div', 'plug-row2');
  const agentLabel = el('label', 'plug-field', 'Agent');
  const agentSel = el('select', 'plug-input');
  for (const a of MCP_AGENTS) {
    const opt = el('option', '', MCP_AGENT_CAPS[a].label);
    opt.value = a;
    if (form.agent === a) opt.selected = true;
    agentSel.appendChild(opt);
  }
  agentSel.addEventListener('change', () => {
    const next = MCP_AGENTS.find((a) => a === agentSel.value) ?? 'agy';
    agentForm = { ...form, agent: next, scope: 'global' };
    agentPreview = null;
    agentRemoving = '';
    agentMessage = null;
    void loadAgentList(next, data.projectPath);
  });
  agentLabel.appendChild(agentSel);
  const scopeLabel = el('label', 'plug-field', 'ขอบเขต');
  const scopeSel = el('select', 'plug-input');
  for (const s of caps.scopes) {
    const opt = el('option', '', s === 'global' ? 'Global (ทุกโปรเจกต์)' : 'Project (โฟลเดอร์ที่เลือก)');
    opt.value = s;
    if (form.scope === s) opt.selected = true;
    scopeSel.appendChild(opt);
  }
  scopeSel.addEventListener('change', () => {
    form.scope = scopeSel.value === 'project' ? 'project' : 'global';
    agentPreview = null;
    renderPlugins();
  });
  scopeLabel.appendChild(scopeSel);
  pick.append(agentLabel, scopeLabel);
  card.appendChild(pick);

  /* The servers that agent already has. */
  if (!agentList || agentList.agent !== form.agent) void loadAgentList(form.agent, data.projectPath, true);
  const list = el('div', 'plug-list');
  if (!agentList || agentList.loading) list.appendChild(el('p', 'muted', 'กำลังอ่านรายการ…'));
  else if (!agentList.items.length) list.appendChild(el('p', 'muted', `ยังไม่พบ MCP server ของ ${caps.label}`));
  for (const m of agentList?.items ?? []) {
    const row = el('div', 'plug-item');
    const meta = el('div', 'plug-item-meta');
    const t = el('div', 'plug-item-title');
    t.append(
      el('span', 'plug-pill mcp', m.source),
      el('span', '', m.name),
      el('span', `plug-pill ${m.configuredOff ? '' : 'ok'}`, m.configuredOff ? 'off' : 'on')
    );
    meta.append(t, el('div', 'plug-item-desc mono', m.detail || ''));
    row.appendChild(meta);
    /* Only servers in the agent's own user or project settings can be changed here. */
    const own = m.source === 'user' || (form.agent === 'gemini' && m.source === 'project file');
    if (own) {
      if (caps.toggle) {
        const tog = el('button', 'btn mini', m.configuredOff ? 'Enable' : 'Disable');
        tog.type = 'button';
        tog.title = `${form.agent} mcp ${m.configuredOff ? 'enable' : 'disable'} ${m.name}`;
        tog.addEventListener('click', async () => {
          const res = await api.toggleMcpInAgent(form.agent, m.name, Boolean(m.configuredOff));
          agentMessage = { ok: res.ok, text: res.ok ? `${m.configuredOff ? 'เปิด' : 'ปิด'} "${m.name}" แล้ว` : res.error };
          await afterAgentChange(data);
        });
        row.appendChild(tog);
      }
      const confirming = agentRemoving === `${form.agent}:${m.name}`;
      const del = el('button', `btn mini ${confirming ? 'danger' : ''}`, confirming ? 'ยืนยันลบ' : 'Remove');
      del.type = 'button';
      del.title = `${form.agent} mcp remove ${m.name}`;
      del.addEventListener('click', async () => {
        if (!confirming) {
          agentRemoving = `${form.agent}:${m.name}`;
          renderPlugins();
          return;
        }
        agentRemoving = '';
        const scope = form.agent === 'gemini' && m.source === 'project file' ? 'project' : 'global';
        const res = await api.removeMcpFromAgent(form.agent, scope, m.name, data.projectPath);
        agentMessage = { ok: res.ok, text: res.ok ? `ลบ "${m.name}" แล้ว` : res.error };
        await afterAgentChange(data);
      });
      row.appendChild(del);
    }
    list.appendChild(row);
  }
  card.appendChild(list);

  /* The form. */
  const f = el('form', 'plug-form');
  /* Editing a field makes the shown command stale: the confirm button is switched off until it is previewed again. */
  const staleCheck = (): void => {
    if (!agentPreview) return;
    agentPreview = null;
    f.querySelector('.plug-cmd')?.classList.add('stale');
    f.querySelectorAll<HTMLButtonElement>('button[data-confirm]').forEach((b) => {
      b.disabled = true;
      b.title = 'แก้ไขแล้ว: กดดูคำสั่งใหม่ก่อน';
    });
  };
  const row = el('div', 'plug-row2');
  const nameLabel = el('label', 'plug-field', 'Server Name (a-z, 0-9, -)');
  const nameInput = el('input', 'plug-input mono');
  nameInput.value = form.name;
  nameInput.placeholder = 'filesystem';
  nameInput.addEventListener('input', () => {
    form.name = nameInput.value;
    staleCheck();
  });
  nameLabel.appendChild(nameInput);
  const trLabel = el('label', 'plug-field', 'Transport');
  const trSel = el('select', 'plug-input');
  for (const [val, txt] of [
    ['stdio', 'Stdio (Local Command)'],
    ['http', 'HTTP (Remote URL)']
  ]) {
    const opt = el('option', '', txt);
    opt.value = val;
    if (form.transport === val) opt.selected = true;
    trSel.appendChild(opt);
  }
  trSel.addEventListener('change', () => {
    form.transport = trSel.value === 'http' ? 'http' : 'stdio';
    agentPreview = null;
    renderPlugins();
  });
  trLabel.appendChild(trSel);
  row.append(nameLabel, trLabel);
  f.appendChild(row);

  const field = (label: string, key: keyof AgentMcpForm, placeholder: string, area = false): HTMLElement => {
    const wrap = el('label', 'plug-field', label);
    const input = area ? el('textarea', 'plug-input mono') : el('input', 'plug-input mono');
    input.value = String(form[key] ?? '');
    input.placeholder = placeholder;
    input.addEventListener('input', () => {
      (form as unknown as Record<string, string>)[key] = input.value;
      staleCheck();
    });
    if (input instanceof HTMLTextAreaElement) input.rows = 3;
    wrap.appendChild(input);
    return wrap;
  };
  if (form.transport === 'http') {
    f.appendChild(field('Server URL (http:// or https://)', 'url', 'https://learn.microsoft.com/api/mcp'));
    if (caps.headers) f.appendChild(field('Headers (Key: value ทีละบรรทัด)', 'headersText', 'X-Team: platform', true));
    else f.appendChild(field('Bearer token variable (ชื่อตัวแปร ไม่ใช่ token)', 'bearerTokenEnvVar', 'API_TOKEN'));
  } else {
    const cmd = el('div', 'plug-row2');
    cmd.append(
      field('Command', 'command', 'npx'),
      field('Args (space-separated)', 'argsText', '-y @modelcontextprotocol/server-filesystem .')
    );
    f.appendChild(cmd);
    f.appendChild(
      field(
        'Env Vars (KEY=value ทีละบรรทัด)',
        'envText',
        caps.envReferences ? 'API_TOKEN=${MY_API_TOKEN}' : 'LOG_LEVEL=info',
        true
      )
    );
  }
  f.appendChild(el('div', 'plug-alert ok', agentMcpNote(form.agent)));
  if (agentMessage) f.appendChild(el('div', `plug-alert ${agentMessage.ok ? 'ok' : 'warn'}`, agentMessage.text));

  if (agentPreview) {
    f.appendChild(el('div', 'plug-field', 'คำสั่งที่จะรัน (ตรวจให้แน่ใจก่อนยืนยัน)'));
    f.appendChild(el('pre', 'plug-cmd mono', agentPreview.command));
  }

  const acts = el('div', 'plug-actions');
  if (!agentPreview) {
    const prev = el('button', 'btn mini primary', 'ดูคำสั่งก่อนเพิ่ม');
    prev.type = 'submit';
    acts.appendChild(prev);
  } else {
    const ok = el('button', 'btn mini primary', 'ยืนยันและเพิ่ม');
    ok.type = 'button';
    ok.dataset.confirm = '1';
    const shown = agentPreview.command;
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      const res = await api.addMcpToAgent(buildAgentMcpDraft(form), data.projectPath, shown);
      if (res.ok) {
        agentMessage = { ok: true, text: `เพิ่ม "${form.name.trim()}" ให้ ${caps.label} แล้ว` };
        agentForm = emptyAgentMcpForm(form.agent);
        agentPreview = null;
        await afterAgentChange(data);
      } else {
        agentMessage = { ok: false, text: res.error };
        agentPreview = null;
        renderPlugins();
      }
    });
    const cancel = el('button', 'btn mini', 'ยกเลิก');
    cancel.type = 'button';
    cancel.addEventListener('click', () => {
      agentPreview = null;
      renderPlugins();
    });
    acts.append(ok, cancel);
  }
  f.appendChild(acts);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    agentMessage = null;
    const res = await api.previewMcpAdd(buildAgentMcpDraft(form), data.projectPath);
    if (res.ok) agentPreview = { command: res.command, cwd: res.cwd };
    else agentMessage = { ok: false, text: res.error };
    renderPlugins();
  });
  card.appendChild(f);
  return card;
}

async function afterAgentChange(data: PluginStudioState): Promise<void> {
  await refreshTools();
  if (agentForm) await loadAgentList(agentForm.agent, data.projectPath);
}

/* ---- Tab 4: Instructions & AGENTS.md ---- */
function renderInstructionsTab(data: PluginStudioState): HTMLElement {
  const grid = el('div', 'plug-split');

  /* Left: Custom Instruction Rules injected into Mochi prompt */
  const left = el('div', 'plug-card');
  const lhd = el('div', 'plug-card-hd');
  lhd.append(el('h3', '', 'Custom Instruction Rules'));
  const newBtn = el('button', 'btn mini primary', '+ New Rule');
  newBtn.type = 'button';
  newBtn.addEventListener('click', () => {
    soundEngine.playClick();
    ruleDraft = { title: '', scope: data.projectPath ? 'project' : 'global', content: '' };
    renderPlugins();
  });
  lhd.appendChild(newBtn);
  left.appendChild(lhd);

  if (!data.instructions.length) {
    left.appendChild(el('p', 'muted', 'ยังไม่มี Custom Rule — กฎที่เปิดใช้งานจะถูกส่งให้ Agent ทุกข้อความอัตโนมัติ'));
  } else {
    const list = el('div', 'plug-list');
    for (const r of data.instructions) {
      const row = el('div', `plug-item${ruleDraft.id === r.id ? ' selected' : ''}`);
      const meta = el('div', 'plug-item-meta');
      const t = el('div', 'plug-item-title');
      t.append(el('span', 'plug-pill rule', r.scope), el('span', '', r.title));
      meta.append(t, el('div', 'plug-item-desc', r.content));
      meta.addEventListener('click', () => {
        soundEngine.playClick();
        ruleDraft = { id: r.id, title: r.title, scope: r.scope, content: r.content };
        renderPlugins();
      });
      const sw = el('button', 'sw');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(r.enabled));
      sw.setAttribute('aria-label', `Toggle rule ${r.title}`);
      sw.addEventListener('click', async (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        const res = await api.togglePluginInstruction(r.id, !r.enabled);
        if (!res.ok) showNotice(res.error);
        else await refreshPluginStudio();
      });
      row.append(meta, sw);
      list.appendChild(row);
    }
    left.appendChild(list);
  }

  /* Inline rule editor form */
  const ruleForm = el('form', 'plug-form plug-subcard');
  const row2 = el('div', 'plug-row2');
  const titleIn = el('input', 'plug-input');
  titleIn.placeholder = 'ชื่อกฎ (เช่น ตอบภาษาไทยกระชับ)';
  titleIn.value = ruleDraft.title;
  titleIn.addEventListener('input', () => {
    ruleDraft.title = titleIn.value;
  });

  const scSel = el('select', 'plug-input');
  for (const [val, txt] of [
    ['global', 'Global (ทุกโปรเจกต์)'],
    ['project', 'Project (เฉพาะโปรเจกต์นี้)']
  ]) {
    const opt = el('option', '', txt);
    opt.value = val;
    if (ruleDraft.scope === val) opt.selected = true;
    scSel.appendChild(opt);
  }
  scSel.addEventListener('change', () => {
    ruleDraft.scope = scSel.value === 'project' ? 'project' : 'global';
  });
  row2.append(titleIn, scSel);

  const contentArea = el('textarea', 'plug-input');
  contentArea.rows = 3;
  contentArea.placeholder = 'รายละเอียดกฎที่ต้องการให้ Agent ปฏิบัติตาม...';
  contentArea.value = ruleDraft.content;
  contentArea.addEventListener('input', () => {
    ruleDraft.content = contentArea.value;
  });

  const rActs = el('div', 'plug-actions');
  if (ruleDraft.id) {
    const delBtn = el('button', 'btn mini danger', 'Delete Rule');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const id = ruleDraft.id;
      if (!id) return;
      const res = await api.deletePluginInstruction(id);
      if (!res.ok) showNotice(res.error);
      else {
        showNotice('ลบกฎแล้ว');
        ruleDraft = { title: '', scope: data.projectPath ? 'project' : 'global', content: '' };
        await refreshPluginStudio();
      }
    });
    rActs.appendChild(delBtn);
  }
  const saveRuleBtn = el('button', 'btn mini primary', ruleDraft.id ? 'Update Rule' : 'Add Rule');
  saveRuleBtn.type = 'submit';
  rActs.appendChild(saveRuleBtn);

  ruleForm.append(row2, contentArea, rActs);
  ruleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api.savePluginInstruction(ruleDraft, data.projectPath);
    if (!res.ok) showNotice(res.error);
    else {
      const saved: InstructionRule = res.rule;
      showNotice(`บันทึกกฎ "${saved.title}" แล้ว`);
      ruleDraft = { title: '', scope: data.projectPath ? 'project' : 'global', content: '' };
      await refreshPluginStudio();
    }
  });
  left.appendChild(ruleForm);

  /* Right: Project Instruction Files sync status + AGENTS.md editor */
  const right = el('form', 'plug-card plug-form');
  const rhd = el('div', 'plug-card-hd');
  rhd.append(el('h3', '', 'Project Instructions & AGENTS.md'));
  const syncBtn = el('button', 'btn mini', 'Sync CLAUDE / GEMINI / Copilot');
  syncBtn.type = 'button';
  syncBtn.disabled = !data.projectPath;
  syncBtn.addEventListener('click', async () => {
    const res = await api.syncPluginCliPointers(data.projectPath);
    if (!res.ok) showNotice(res.error);
    else {
      showNotice(`ซิงก์ ${res.files.join(', ')} ชี้ไปที่ AGENTS.md แล้ว`);
      await refreshPluginStudio();
    }
  });
  rhd.appendChild(syncBtn);
  right.appendChild(rhd);

  if (data.projectInstructionFiles.length) {
    const fileStrip = el('div', 'plug-chips');
    for (const f of data.projectInstructionFiles) {
      const pill = el(
        'button',
        `plug-chip${f.exists ? ' active' : ''}`,
        `${f.relativePath} · ${!f.exists ? 'missing' : f.pointsToAgents ? 'synced' : 'custom'}`
      );
      pill.type = 'button';
      pill.disabled = !f.exists;
      pill.title = f.exists ? `เปิด ${f.relativePath} ใน IDE File Viewer` : `${f.relativePath} ยังไม่มีในโปรเจกต์`;
      pill.addEventListener('click', () => {
        if (!f.exists) return;
        switchTab('chat');
        void openFileInInspector(f.relativePath);
      });
      fileStrip.appendChild(pill);
    }
    right.appendChild(fileStrip);
  }

  const agentsArea = el('textarea', 'plug-input mono');
  agentsArea.rows = 12;
  agentsArea.placeholder = '# AGENTS.md\nกฎและแนวทางการทำงานสำหรับ AI Agent ทุกตัวในโปรเจกต์นี้...';
  agentsArea.value = data.agentsMd;
  agentsArea.disabled = !data.projectPath;
  right.appendChild(agentsArea);

  const aActs = el('div', 'plug-actions');
  aActs.appendChild(
    el(
      'span',
      'muted',
      data.projectPath
        ? data.agentsMdExists
          ? 'พบ AGENTS.md ในโปรเจกต์'
          : 'ยังไม่มี AGENTS.md — กด Save เพื่อสร้างใหม่'
        : 'เลือกโฟลเดอร์โปรเจกต์ก่อน'
    )
  );
  const saveAgentsBtn = el('button', 'btn mini primary', 'Save AGENTS.md');
  saveAgentsBtn.type = 'submit';
  saveAgentsBtn.disabled = !data.projectPath;
  aActs.appendChild(saveAgentsBtn);
  right.appendChild(aActs);

  right.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api.savePluginAgentsMd(agentsArea.value, data.projectPath);
    if (!res.ok) showNotice(res.error);
    else {
      showNotice('บันทึก AGENTS.md เรียบร้อย');
      await refreshPluginStudio();
    }
  });

  grid.append(left, right);
  return grid;
}

/* ---- Tab 5: Built-in Skills & MCP (responsive 3-col card grid with inline SKILL.md detail) ---- */
function renderBuiltinTab(data: PluginStudioState): HTMLElement {
  const wrap = el('div', 'plug-builtin');
  const qBar = el('div', 'plug-builtin-bar');
  const search = el('input', 'plug-input');
  search.type = 'search';
  search.value = builtinQuery;
  search.placeholder = 'ค้นหา Built-in skill, command หรือ MCP...';
  search.setAttribute('aria-label', 'Filter built-in skills and MCP servers');
  search.addEventListener('input', () => {
    builtinQuery = search.value;
    renderPlugins();
    const next = els.pluginsRoot?.querySelector<HTMLInputElement>('input[type="search"]');
    if (next) {
      next.focus();
      next.setSelectionRange(builtinQuery.length, builtinQuery.length);
    }
  });
  qBar.appendChild(search);
  wrap.appendChild(qBar);

  const q = builtinQuery.trim().toLowerCase();
  const match = (...parts: Array<string | undefined | null>) =>
    !q || parts.some((p) => (p || '').toLowerCase().includes(q));

  /* Collect unique skills & commands */
  const seenSkills = new Set<string>();
  const skillRows: Array<{
    key: string;
    name: string;
    description: string;
    body: string;
    source: string;
    filePath?: string;
    kind: 'skill' | 'command';
  }> = [];

  for (const sk of data.skills) {
    const key = sk.name.toLowerCase();
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    skillRows.push({
      key,
      name: sk.name,
      description: sk.description || '',
      body: sk.body || '',
      source: sk.name === 'mochi-capabilities' ? 'mochi' : sk.sourceLabel || sk.scope,
      filePath: sk.filePath,
      kind: 'skill'
    });
  }
  for (const sk of state.toolsData.skills || []) {
    const key = sk.name.toLowerCase();
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    skillRows.push({
      key,
      name: sk.name,
      description: sk.description || '',
      body: '',
      source: sk.source || 'cli',
      kind: 'skill'
    });
  }
  for (const cmd of state.toolsData.commands || []) {
    const key = `cmd:${cmd.name.toLowerCase()}`;
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    skillRows.push({
      key,
      name: `/${cmd.name}`,
      description: cmd.description || '',
      body: '',
      source: cmd.source || 'cli',
      kind: 'command'
    });
  }
  const filteredSkills = skillRows.filter((s) => match(s.name, s.description, s.source));

  /* Inline SKILL.md detail viewer when a card is clicked */
  const selectedSkill = selectedBuiltinSkillKey ? skillRows.find((s) => s.key === selectedBuiltinSkillKey) : null;
  if (selectedSkill) {
    const detail = el('div', 'plug-card plug-builtin-detail');
    const dhd = el('div', 'plug-card-hd');
    const titleGroup = el('div', 'plug-item-title');
    titleGroup.append(
      el('h3', 'mono', selectedSkill.name),
      el('span', 'plug-tag', selectedSkill.source),
      el('span', 'plug-badge', selectedSkill.kind)
    );
    const acts = el('div', 'plug-actions');
    if (selectedSkill.filePath && data.projectPath) {
      const openBtn = el('button', 'btn mini', 'Open in File Viewer');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        switchTab('chat');
        void openFileInInspector(selectedSkill.filePath || '');
      });
      acts.appendChild(openBtn);
    }
    const closeBtn = el('button', 'btn mini', 'Close');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => {
      soundEngine.playClick();
      selectedBuiltinSkillKey = '';
      renderPlugins();
    });
    acts.appendChild(closeBtn);
    dhd.append(titleGroup, acts);
    detail.appendChild(dhd);

    if (selectedSkill.description) {
      detail.appendChild(el('p', 'plug-detail-desc', selectedSkill.description));
    }
    if (selectedSkill.filePath) {
      detail.appendChild(el('div', 'plug-detail-path mono', selectedSkill.filePath));
    }
    if (selectedSkill.body) {
      const pre = el('pre', 'plug-detail-body mono', selectedSkill.body);
      detail.appendChild(pre);
    } else {
      detail.appendChild(el('div', 'insp-empty', 'Skill นี้มาจาก CLI หรือยังไม่มีเนื้อหา SKILL.md ให้แสดงโดยตรง'));
    }
    wrap.appendChild(detail);
  }

  /* Skills & Commands section — responsive 3-column card grid */
  const skillSec = el('div', 'plug-builtin-sec');
  const lhd = el('div', 'plug-card-hd');
  lhd.append(
    el('h3', '', `Built-in Skills & Commands (${filteredSkills.length})`),
    el('span', 'plug-badge', 'read-only')
  );
  skillSec.appendChild(lhd);

  if (!filteredSkills.length) {
    skillSec.appendChild(
      el('div', 'insp-empty', q ? 'ไม่พบ Skill หรือ Command ที่ตรงกับคำค้น' : 'ไม่พบ Built-in Skill ในระบบ')
    );
  } else {
    const grid = el('div', 'plug-builtin-grid');
    for (const sk of filteredSkills) {
      const active = selectedBuiltinSkillKey === sk.key;
      const card = el('button', `plug-skill-card${active ? ' active' : ''}`);
      card.type = 'button';
      card.setAttribute('aria-pressed', String(active));
      const top = el('div', 'plug-skill-card-top');
      top.append(el('strong', 'mono plug-skill-name', sk.name), el('span', 'plug-tag', sk.source));
      card.appendChild(top);
      card.appendChild(el('div', 'plug-skill-desc', sk.description || 'คลิกเพื่อดูรายละเอียด'));
      card.addEventListener('click', () => {
        soundEngine.playClick();
        selectedBuiltinSkillKey = active ? '' : sk.key;
        renderPlugins();
      });
      grid.appendChild(card);
    }
    skillSec.appendChild(grid);
  }
  wrap.appendChild(skillSec);

  /* MCP Servers section — responsive 3-column card grid */
  const mcpSec = el('div', 'plug-builtin-sec');
  const mcpMap = state.settings.mcp_on?.[state.settings.provider] || {};
  const cliMcps = state.toolsData.mcp || [];
  const filteredMcps = cliMcps.filter((m) => match(m.name, m.detail, m.source));

  const rhd = el('div', 'plug-card-hd');
  rhd.append(el('h3', '', `Built-in MCP Servers (${filteredMcps.length})`), el('span', 'plug-badge', 'read-only'));
  mcpSec.appendChild(rhd);

  if (!filteredMcps.length) {
    mcpSec.appendChild(
      el(
        'div',
        'insp-empty',
        q
          ? 'ไม่พบ MCP ที่ตรงกับคำค้น'
          : state.toolsData.mcpSupported === false
            ? 'Mochi อ่านรายการ MCP ของ CLI นี้ไม่ได้ (CLI จัดการเอง)'
            : 'ไม่พบ MCP server ของ CLI ในขณะนี้'
      )
    );
  } else {
    const grid = el('div', 'plug-builtin-grid');
    for (const m of filteredMcps) {
      const isOn = !m.configuredOff && mcpMap[m.name] !== false;
      const card = el('div', 'plug-skill-card static');
      const top = el('div', 'plug-skill-card-top');
      top.append(
        el('strong', 'mono plug-skill-name', m.name),
        el('span', `plug-badge${isOn ? ' active' : ''}`, m.configuredOff ? 'off' : isOn ? 'on' : 'off')
      );
      card.appendChild(top);
      if (m.source) card.appendChild(el('span', 'plug-tag', m.source));
      if (m.detail) card.appendChild(el('div', 'plug-skill-desc mono', m.detail));
      grid.appendChild(card);
    }
    mcpSec.appendChild(grid);
  }
  wrap.appendChild(mcpSec);

  for (const w of state.toolsData.warnings || []) wrap.appendChild(el('div', 'insp-empty', `⚠ ${w}`));

  return wrap;
}

export function renderPlugins(): void {
  const root = els.pluginsRoot;
  if (!root) return;
  root.replaceChildren();

  if (loading && !studioState) {
    root.appendChild(el('div', 'insp-empty', 'Loading Plugin Studio...'));
    return;
  }
  if (loadError && !studioState) {
    const box = el('div', 'insp-empty', loadError);
    root.appendChild(box);
    return;
  }
  const data = studioState;
  if (!data) {
    void refreshPluginStudio();
    return;
  }

  root.appendChild(renderHeader(data));
  if (activeSubTab === 'bundles') root.appendChild(renderBundlesTab(data));
  else if (activeSubTab === 'skills') root.appendChild(renderSkillsTab(data));
  else if (activeSubTab === 'mcp') root.appendChild(renderMcpTab(data));
  else if (activeSubTab === 'builtin') root.appendChild(renderBuiltinTab(data));
  else root.appendChild(renderInstructionsTab(data));
}

export function bindPlugins(): void {
  /* Plugin Studio binds controls dynamically per render. */
}
