/* Creates the project documents the Playbook relies on (AGENTS.md, WORKFLOW.md,
   SECURITY.md, ...) from templates, plus the small files other agents load
   (CLAUDE.md, GEMINI.md, ...) that only point at AGENTS.md. */
//
/* It never overwrites: a file that already exists is left alone and reported
   as skipped. Targets are fixed relative paths, resolved and checked to stay
   inside the project folder (no symlink escapes). */
import fs from 'fs';
import path from 'path';
import type { DetectedCommands, DocsStatus, ScaffoldOptions, ScaffoldResult } from '../../types/scaffold.types';

const DOC_FILES = [
  'AGENTS.md',
  'WORKFLOW.md',
  'SECURITY.md',
  'CODE_STYLE.md',
  'ARCHITECTURE.md',
  'DESIGN.md',
  'FEATURE.md',
  'ROADMAP.md',
  'CHANGELOG.md'
];

const POINT_AT_AGENTS = 'เอกสารทั้งหมดของโปรเจกต์อยู่ใน AGENTS.md และไฟล์ที่ AGENTS.md อ้างถึง ไม่เก็บกฎซ้ำที่นี่เพื่อไม่ให้ขัดแย้งกัน';

// Files that other agents load into their context. They only point at AGENTS.md.
const POINTER_FILES: Record<string, string> = {
  'CLAUDE.md': `# CLAUDE.md\n\n@AGENTS.md\n\n${POINT_AT_AGENTS}\n`,
  'GEMINI.md': `# GEMINI.md\n\n@AGENTS.md\n\n${POINT_AT_AGENTS}\n`,
  '.github/copilot-instructions.md': `# Copilot instructions\n\nอ่านและทำตาม AGENTS.md ที่รากโปรเจกต์ก่อนทำงานทุกครั้ง ก่อน implement ให้อ่าน WORKFLOW.md และ SECURITY.md\n\n${POINT_AT_AGENTS}\n`,
  '.cursor/rules/project.mdc': `---\ndescription: กฎของโปรเจกต์ (ชี้ไปที่ AGENTS.md)\nalwaysApply: true\n---\n\nอ่านและทำตาม @AGENTS.md ก่อนทำงานทุกครั้ง ก่อน implement ให้อ่าน WORKFLOW.md และ SECURITY.md\n`
};

const DOCS_README =
  '# docs/\n\nเอกสารเสริมของ [ARCHITECTURE.md](../ARCHITECTURE.md) เช่น การไหลของข้อมูลทางธุรกิจของแต่ละฟีเจอร์ (หนึ่งไฟล์ต่อฟีเจอร์) และ mock-up ที่ตกลงกันแล้ว\n';

function detectCommands(projectPath: string): DetectedCommands {
  let scripts: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(path.join(projectPath, 'package.json'), 'utf8').replace(/^\uFEFF/, '')
    );
    const found = typeof parsed === 'object' && parsed !== null ? (parsed as { scripts?: unknown }).scripts : undefined;
    if (typeof found === 'object' && found !== null) scripts = found as Record<string, unknown>;
  } catch {
    /* not a Node project */
  }
  const isNode = fs.existsSync(path.join(projectPath, 'package.json'));
  return {
    INSTALL_COMMAND: isNode ? 'npm install' : '{{INSTALL_COMMAND}}',
    RUN_COMMAND: scripts.dev ? 'npm run dev' : scripts.start ? 'npm start' : '{{RUN_COMMAND}}',
    TEST_COMMAND: scripts.test ? 'npm test' : '{{TEST_COMMAND}}',
    CHECK_COMMAND: scripts.check ? 'npm run check' : scripts.test ? 'npm test' : '{{CHECK_COMMAND}}'
  };
}

// Fills the placeholders we can know; the rest stay as {{...}} for the agent to fill (Playbook step 4).
function fill(text: string, vars: Record<string, string | undefined>): string {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (m: string, key: string) => (vars[key] !== undefined ? vars[key] : m));
}

function safeTarget(root: string, rel: string): string {
  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep))
    throw new Error(`refusing to write outside the project: ${rel}`);
  // Create the folders one by one and make sure none of them is a link that leads elsewhere.
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  const realDir = fs.realpathSync(dir);
  if (realDir !== root && !realDir.startsWith(root + path.sep))
    throw new Error(`refusing to write through a link outside the project: ${rel}`);
  return target;
}

function writeIfMissing(root: string, rel: string, content: string): boolean {
  const target = safeTarget(root, rel);
  try {
    fs.writeFileSync(target, content, { flag: 'wx', encoding: 'utf8' });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  }
}

// Which of the Playbook files exist in the project.
function docsStatus(projectPath: string): DocsStatus {
  const have = (rel: string): boolean => fs.existsSync(path.join(projectPath, rel));
  return {
    docs: DOC_FILES.map((f) => ({ file: f, exists: have(f) })),
    pointers: Object.keys(POINTER_FILES).map((f) => ({ file: f, exists: have(f) }))
  };
}

function scaffoldDocs(projectPath: string, { templatesDir, name }: ScaffoldOptions = {}): ScaffoldResult {
  if (!projectPath || !fs.existsSync(projectPath) || !fs.statSync(projectPath).isDirectory())
    throw new Error('project folder not found');
  if (!templatesDir || !fs.existsSync(templatesDir)) throw new Error('templates folder not found');
  const root = fs.realpathSync(projectPath);
  const vars = { PROJECT_NAME: name || path.basename(root), ...detectCommands(root) };
  const created: string[] = [];
  const skipped: string[] = [];
  const track = (rel: string, wrote: boolean): number => (wrote ? created : skipped).push(rel);
  for (const f of DOC_FILES) {
    const src = path.join(templatesDir, f);
    if (!fs.existsSync(src)) continue;
    track(f, writeIfMissing(root, f, fill(fs.readFileSync(src, 'utf8'), vars)));
  }
  for (const [rel, content] of Object.entries(POINTER_FILES)) track(rel, writeIfMissing(root, rel, content));
  track('docs/README.md', writeIfMissing(root, 'docs/README.md', DOCS_README));
  return { created, skipped };
}

/* Everything scaffoldDocs would create in this project now. */
function missingDocs(projectPath: string): string[] {
  return [...DOC_FILES, ...Object.keys(POINTER_FILES), 'docs/README.md'].filter(
    (rel) => !fs.existsSync(path.join(projectPath, rel))
  );
}

export { missingDocs, DOC_FILES, POINTER_FILES, scaffoldDocs, docsStatus, detectCommands, fill };
