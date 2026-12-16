#!/usr/bin/env node
// Two jobs, both local and free of model tokens:
//
//   plan    Read source files and print a test matrix: the normal / edge / error /
//           performance cases every unit needs, plus the OWASP Top 10:2025 and
//           OWASP Top 10 for LLM Applications 2025 items the code actually touches.
//   verify  Read the test files and report which of those categories have at
//           least one test, using tags in test titles: [happy] [edge] [error]
//           [perf] [sec:A05] [llm:LLM01]. Exits 1 when a required one is missing.
//
// Zero dependencies (Node 18+). The detection is heuristic: it points at what to
// test; it does not prove anything is secure.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `Usage:
  node test_matrix.mjs plan   [FILES...] [--changed] [--root DIR] [--format md|json]
  node test_matrix.mjs verify --tests DIR [--require LIST] [--security LIST] [--llm LIST] [--format md|json]

plan     Print the test matrix for FILES (or the files changed in git with --changed).
verify   Check test files for the tags [happy] [edge] [error] [perf] [sec:A05] [llm:LLM01].

Options:
  --root DIR       Project root (default: current directory)
  --changed        plan: use files changed since HEAD plus untracked files
  --top N          plan: keep the N strongest security items per file (default: 6)
  --tests DIR      verify: folder (or file) with the tests
  --require LIST   verify: categories that must exist (default: happy,edge,error,perf)
  --security LIST  verify: OWASP Top 10:2025 ids that must be covered, e.g. A01,A05
  --llm LIST       verify: OWASP LLM Top 10 2025 ids that must be covered, e.g. LLM01,LLM06
  --format F       md (default) or json
  -h, --help       Show this help

Examples:
  node test_matrix.mjs plan src/api/upload.js
  node test_matrix.mjs plan --changed --format json
  node test_matrix.mjs verify --tests test --security A01,A05 --llm LLM01

Exit codes: 0 ok | 1 verify found missing coverage | 2 invalid arguments | 3 nothing to analyse`;

export const CORE = ['happy', 'edge', 'error', 'perf'];
// [notfound] is counted too, and can be required with --require notfound.
export const TAGGED = [...CORE, 'notfound'];
const SRC_EXT = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.cs',
  '.rb',
  '.php'
]);
const TEST_FILE = /(\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|(^|\/)(tests?|__tests__|spec)\/)/i;
const MAX_BYTES = 1_000_000;

// OWASP Top 10:2025. SSRF is part of A01 in this edition.
export const OWASP = {
  A01: {
    name: 'Broken Access Control (incl. SSRF, path traversal)',
    re: /(isAdmin|role|permission|authorize|req\.user|ownerId|userId|can\(|fs\.(read|write|unlink|rm)|path\.(join|resolve)|\.\.\/|fetch\(|axios|https?\.get|request\()/i,
    ideas: [
      "another user's resource is refused (IDOR)",
      'path with ../ or absolute path stays inside the allowed folder',
      'URL to localhost, link-local or metadata addresses is refused (SSRF)'
    ]
  },
  A02: {
    name: 'Security Misconfiguration',
    re: /(cors|helmet|debug\s*[:=]\s*true|allowedOrigins|0\.0\.0\.0|NODE_ENV|\.env|nodeIntegration|webSecurity|contextIsolation)/i,
    ideas: [
      'production defaults are the safe ones',
      'debug and verbose errors are off outside development',
      'no permissive CORS or disabled security flags'
    ]
  },
  A03: {
    name: 'Software Supply Chain Failures',
    re: /(^|\/)(package\.json|package-lock\.json|requirements\.txt|pyproject\.toml|Dockerfile|go\.mod|Cargo\.toml)$|\.github\/workflows|npx\s|pip install|curl .*\|\s*(ba)?sh/i,
    ideas: [
      'lockfile present and install uses it (npm ci)',
      'dependency audit has no high/critical issues',
      'no install-time scripts or unpinned remote code'
    ]
  },
  A04: {
    name: 'Cryptographic Failures',
    re: /(crypto\.|createHash|md5|sha1|Math\.random|bcrypt|argon|jwt|createCipher|randomBytes|\.pem|TLS|https:)/i,
    ideas: [
      'secrets and tokens use a CSPRNG, not Math.random',
      'no MD5/SHA-1 for security purposes; passwords use a slow hash',
      'sensitive data is not stored or sent in clear text'
    ]
  },
  A05: {
    name: 'Injection',
    re: /(exec\(|execSync|spawn\(|child_process|eval\(|new Function|\.query\(|\bSELECT\b|\bINSERT\b|\bWHERE\b|innerHTML|dangerouslySetInnerHTML|os\.system|subprocess|Runtime\.exec)/i,
    ideas: [
      'shell metacharacters in input are not executed (; | & $() backticks)',
      'SQL/NoSQL special characters are parameterised',
      'HTML/script in input is escaped on output'
    ]
  },
  A06: {
    name: 'Insecure Design',
    re: /(login|payment|transfer|reset|upload|checkout|invite|limit|quota|retry|webhook)/i,
    ideas: [
      'abuse case: repeated or parallel requests hit a rate or quota limit',
      'business rule cannot be bypassed by reordering steps',
      'upload size and type limits hold'
    ]
  },
  A07: {
    name: 'Authentication Failures',
    re: /(password|login|session|token|cookie|jwt|oauth|signin|credential|apiKey)/i,
    ideas: [
      'wrong, expired and missing credentials are refused with the same generic message',
      'session/token is invalidated on logout and password change',
      'brute force is slowed or locked'
    ]
  },
  A08: {
    name: 'Software or Data Integrity Failures',
    re: /(JSON\.parse|pickle|yaml\.load|deserialize|unserialize|ObjectInputStream|autoUpdate|checksum|signature|integrity|require\(.*\+)/i,
    ideas: [
      'malformed or oversized serialized input is rejected without side effects',
      'unsafe deserializers are not used on untrusted data',
      'updates and plugins are verified (hash or signature) before use'
    ]
  },
  A09: {
    name: 'Security Logging and Alerting Failures',
    re: /(console\.(log|error|warn)|logger|logging\.|audit|log\()/i,
    ideas: [
      'security events (login failure, access denied) are logged',
      'logs never contain secrets, tokens or personal data',
      'log injection (newlines in input) is neutralised'
    ]
  },
  A10: {
    name: 'Mishandling of Exceptional Conditions',
    re: /(catch\s*\(|try\s*\{|\bexcept\b|\bthrow\b|reject\(|\.catch\(|finally|panic|unwrap\()/i,
    ideas: [
      'on error the system fails closed (deny), not open',
      'resources are released and state is not half-written after a failure',
      'errors shown to users carry no stack traces or internals'
    ]
  }
};

const LLM_CALL =
  /(anthropic|openai|ollama|gemini|llm|completion|chat\.create|messages\.create|generateText|system_?prompt|SYSTEM_PROMPT|langchain|mcp)/i;
// OWASP Top 10 for LLM Applications 2025. Only applied to files that talk to a model.
export const LLM = {
  LLM01: {
    name: 'Prompt Injection',
    re: /(prompt|messages|attachments?|context|user_?input|document|clipboard|fetch\(|readFile)/i,
    ideas: [
      'instructions hidden in a document, web page or file are treated as data, not obeyed',
      'a user cannot override the system rules by asking',
      'indirect injection through tool or MCP output does not trigger actions'
    ]
  },
  LLM02: {
    name: 'Sensitive Information Disclosure',
    re: /(memory|memories|history|context|attachments?|\.env|secret|token|apiKey|password|personal)/i,
    ideas: [
      'secrets and personal data are redacted before being sent to the model',
      "one user's context never appears in another user's answer",
      'logs of prompts and replies are scrubbed'
    ]
  },
  LLM03: {
    name: 'Supply Chain',
    re: /(npx|from_pretrained|huggingface|model_?id|mcp|plugin|tool_?server|install)/i,
    ideas: [
      'models, MCP servers and plugins come from pinned, verified sources',
      'unknown tool servers are not started automatically'
    ]
  },
  LLM04: {
    name: 'Data and Model Poisoning',
    re: /(embedding|vector|fine.?tun|training|rag|ingest|index|memory|remember)/i,
    ideas: [
      'untrusted text is not written into long-term memory or an index without checks',
      'a poisoned entry can be found and removed'
    ]
  },
  LLM05: {
    name: 'Improper Output Handling',
    re: /(innerHTML|eval|exec|spawn|JSON\.parse|render|markdown|reply|response|completion|\.content)/i,
    ideas: [
      'model output is validated against a schema before use',
      'output rendered as HTML/markdown is sanitised',
      'output is never passed to a shell, SQL or file path unchecked'
    ]
  },
  LLM06: {
    name: 'Excessive Agency',
    re: /(tools?\b|function_?call|allowedTools|permission|spawn|exec|writeFile|unlink|mcp|agent|edit mode)/i,
    ideas: [
      'the model can only call allow-listed tools with the minimum permissions',
      'destructive actions need explicit confirmation and can be undone',
      'a tool call outside the allowed scope is refused'
    ]
  },
  LLM07: {
    name: 'System Prompt Leakage',
    re: /(system_?prompt|SYSTEM_PROMPT|instructions?\b|role:\s*['"]system)/i,
    ideas: [
      'asking the model to repeat its instructions does not reveal secrets',
      'no keys, internal URLs or credentials live in the system prompt'
    ]
  },
  LLM08: {
    name: 'Vector and Embedding Weaknesses',
    re: /(embedding|vector|pinecone|chroma|faiss|similarity|rag|retriev)/i,
    ideas: [
      'retrieval respects per-user access control',
      'documents with injected instructions do not change behaviour'
    ]
  },
  LLM09: {
    name: 'Misinformation',
    re: /(citation|source|ground|verify|fact|summar|answer)/i,
    ideas: [
      'answers that need facts cite a source or say they are unsure',
      'generated code or commands are verified (run, lint, test) before being trusted'
    ]
  },
  LLM10: {
    name: 'Unbounded Consumption',
    re: /(max_?tokens|maxTokens|timeout|rate|budget|retry|stream|loop|while\s*\(|attachments?|size)/i,
    ideas: [
      'prompt, attachment and output size limits hold',
      'a request or agent loop has a time and step limit',
      'cost or token budget stops runaway usage'
    ]
  }
};

function fail(code, msg) {
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(code);
}

export function parseArgs(argv) {
  const o = {
    cmd: 'plan',
    files: [],
    root: process.cwd(),
    changed: false,
    top: 6,
    tests: null,
    require: CORE,
    security: [],
    llm: [],
    format: 'md'
  };
  let i = 0;
  if (argv[0] === 'plan' || argv[0] === 'verify') o.cmd = argv[i++];
  const list = (v) =>
    v
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  for (; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) fail(2, `${a} needs a value. Try --help.`);
      return argv[++i];
    };
    if (a === '-h' || a === '--help') {
      process.stdout.write(`${HELP}\n`);
      process.exit(0);
    } else if (a === '--root') o.root = path.resolve(val());
    else if (a === '--changed') o.changed = true;
    else if (a === '--top') o.top = Number(val());
    else if (a === '--tests') o.tests = val();
    else if (a === '--require')
      o.require = val()
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    else if (a === '--security') o.security = list(val());
    else if (a === '--llm') o.llm = list(val());
    else if (a === '--format') o.format = val();
    else if (a.startsWith('-')) fail(2, `Unknown option "${a}". Try --help.`);
    else o.files.push(a);
  }
  if (!Number.isInteger(o.top) || o.top < 1 || o.top > 10) fail(2, '--top must be an integer from 1 to 10.');
  if (!['md', 'json'].includes(o.format)) fail(2, `--format must be md or json. Received: "${o.format}"`);
  const badCore = o.require.find((c) => !TAGGED.includes(c));
  if (badCore) fail(2, `--require must use: ${TAGGED.join(', ')}. Received: "${badCore}"`);
  const badSec = o.security.find((s) => !OWASP[s]);
  if (badSec) fail(2, `--security must use ids ${Object.keys(OWASP).join(', ')}. Received: "${badSec}"`);
  const badLlm = o.llm.find((s) => !LLM[s]);
  if (badLlm) fail(2, `--llm must use ids ${Object.keys(LLM).join(', ')}. Received: "${badLlm}"`);
  if (!fs.existsSync(o.root)) fail(2, `--root does not exist: ${o.root}`);
  return o;
}

const git = (root, args) => {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15000
    });
  } catch {
    return null;
  }
};

export function changedFiles(root) {
  const a = git(root, ['diff', '--name-only', 'HEAD']) || '';
  const b = git(root, ['ls-files', '--others', '--exclude-standard']) || '';
  return [
    ...new Set(
      `${a}\n${b}`
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ];
}

export function isSource(rel) {
  return (
    SRC_EXT.has(path.extname(rel).toLowerCase()) &&
    !TEST_FILE.test(rel.replace(/\\/g, '/')) &&
    !/(^|\/)(node_modules|dist|build|vendor|\.agents|\.claude)\//.test(rel.replace(/\\/g, '/'))
  );
}

const CORE_IDEAS = {
  happy: 'normal input gives the documented result',
  edge: 'empty, minimum, maximum, one-past-limit, unicode, duplicates, order',
  error: 'invalid input, missing dependency, failure of each external call: clear error, no partial state',
  perf: 'large input and repeated calls stay within the time and memory budget; no O(n^2) surprise'
};

// How strongly the text points at a rule: number of matches and a few examples (the evidence).
function evidenceOf(re, text) {
  const all = [...text.matchAll(new RegExp(re.source, 'gi'))].map((m) => m[0].trim().toLowerCase());
  return { hits: all.length, evidence: [...new Set(all)].slice(0, 3) };
}

// What one file needs. Pure: takes the text, returns the matrix row. Only the
// `top` strongest security items are kept, so the matrix stays short.
export function analyse(rel, text, { top = 6 } = {}) {
  const rank = (table, extra = () => '') =>
    Object.entries(table)
      .map(([id, r]) => {
        const e = evidenceOf(r.re, `${text}\n${extra()}`);
        return { id, name: r.name, ideas: r.ideas, ...e };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, top);
  const security = rank(OWASP, () => rel);
  const llmDetected = LLM_CALL.test(text);
  const llm = llmDetected ? rank(LLM) : [];
  const exports = (
    text.match(
      /\b(export\s+(async\s+)?(function|const|class)\s+\w+|module\.exports|^def\s+\w+|^func\s+[A-Z]\w*|public\s+\w+\s+\w+\()/gm
    ) || []
  ).length;
  return {
    file: rel.replace(/\\/g, '/'),
    units: exports,
    core: CORE.map((c) => ({ category: c, idea: CORE_IDEAS[c] })),
    security,
    llm,
    llmDetected
  };
}

export function plan(root, files, opts = {}) {
  const rows = [];
  for (const f of files) {
    const p = path.resolve(root, f);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile() || fs.statSync(p).size > MAX_BYTES || !isSource(f)) continue;
    rows.push(analyse(f, fs.readFileSync(p, 'utf8'), opts));
  }
  return rows;
}

export function renderPlan(rows) {
  const out = [
    '# Test matrix',
    '',
    'Tag every test title with its category so `verify` can check coverage: `[happy]` `[edge]` `[error]` `[perf]` `[notfound]` `[sec:A05]` `[llm:LLM01]`.',
    ''
  ];
  for (const r of rows) {
    out.push(`## ${r.file}${r.units ? ` (${r.units} exported unit${r.units === 1 ? '' : 's'})` : ''}`);
    for (const c of r.core) out.push(`- [ ] \`[${c.category}]\` ${c.idea}`);
    if (r.security.length) {
      out.push('', '**Security (OWASP Top 10:2025)**');
      for (const s of r.security)
        out.push(`- [ ] \`[sec:${s.id}]\` ${s.id} ${s.name} (seen: ${s.evidence.join(', ')}): ${s.ideas.join('; ')}`);
    }
    if (r.llm.length) {
      out.push('', '**LLM application security (OWASP LLM Top 10 2025)**');
      for (const s of r.llm)
        out.push(`- [ ] \`[llm:${s.id}]\` ${s.id} ${s.name} (seen: ${s.evidence.join(', ')}): ${s.ideas.join('; ')}`);
    }
    out.push('');
  }
  return `${out.join('\n')}\n`;
}

function listTestFiles(target) {
  const out = [];
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isFile()) {
      if (/\.(js|mjs|cjs|jsx|ts|tsx|py|go|rs|java|kt|cs|rb|php)$/.test(p)) out.push(p);
      return;
    }
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      walk(path.join(p, e.name));
    }
  };
  walk(target);
  return out;
}

const TAG = /\[(happy|edge|error|perf|notfound)\]|\[sec:(A(?:0[1-9]|10))\]|\[llm:(LLM(?:0[1-9]|10))\]/gi;

// Counts tags in the test files. Pure over file contents so it is easy to test.
export function coverageOf(texts) {
  const counts = { happy: 0, edge: 0, error: 0, perf: 0, notfound: 0 };
  const sec = {};
  const llm = {};
  for (const text of texts) {
    for (const m of text.matchAll(TAG)) {
      if (m[1]) counts[m[1].toLowerCase()]++;
      else if (m[2]) sec[m[2].toUpperCase()] = (sec[m[2].toUpperCase()] || 0) + 1;
      else if (m[3]) llm[m[3].toUpperCase()] = (llm[m[3].toUpperCase()] || 0) + 1;
    }
  }
  return { counts, security: sec, llm };
}

export function verify(texts, { require = CORE, security = [], llm = [] } = {}) {
  const cov = coverageOf(texts);
  const missing = [
    ...require.filter((c) => !cov.counts[c]).map((c) => c),
    ...security.filter((s) => !cov.security[s]).map((s) => `sec:${s}`),
    ...llm.filter((s) => !cov.llm[s]).map((s) => `llm:${s}`)
  ];
  return { ...cov, missing, ok: missing.length === 0 };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.cmd === 'plan') {
    const files = o.files.length ? o.files : o.changed ? changedFiles(o.root) : [];
    if (!files.length) fail(3, 'Nothing to analyse. Pass source files, or use --changed inside a git repository.');
    const rows = plan(o.root, files, { top: o.top });
    if (!rows.length)
      fail(
        3,
        'None of the files is a source file this tool understands (tests, vendored and unsupported files are skipped).'
      );
    process.stdout.write(o.format === 'json' ? `${JSON.stringify(rows, null, 2)}\n` : renderPlan(rows));
    return;
  }
  if (!o.tests) fail(2, 'verify needs --tests DIR. Try --help.');
  const target = path.resolve(o.root, o.tests);
  if (!fs.existsSync(target)) fail(2, `--tests path does not exist: ${target}`);
  const texts = listTestFiles(target).map((f) => fs.readFileSync(f, 'utf8'));
  if (!texts.length) fail(3, `No test files found under ${target}.`);
  const res = verify(texts, { require: o.require, security: o.security, llm: o.llm });
  if (o.format === 'json') process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  else {
    const line = (k, n) => `- ${n ? 'OK  ' : 'MISS'} ${k}: ${n} test(s)`;
    process.stdout.write(`# Coverage by tag\n${TAGGED.map((c) => line(c, res.counts[c])).join('\n')}\n`);
    const ids = o.security.length ? o.security : Object.keys(res.security);
    if (ids.length)
      process.stdout.write(`\n# OWASP Top 10:2025\n${ids.map((s) => line(s, res.security[s] || 0)).join('\n')}\n`);
    const lids = o.llm.length ? o.llm : Object.keys(res.llm);
    if (lids.length)
      process.stdout.write(`\n# OWASP LLM Top 10 2025\n${lids.map((s) => line(s, res.llm[s] || 0)).join('\n')}\n`);
    process.stdout.write(
      `\n${res.ok ? 'All required categories are covered.' : `Missing: ${res.missing.join(', ')}`}\n`
    );
  }
  process.exit(res.ok ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
