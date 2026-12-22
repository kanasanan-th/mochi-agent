/* The one place that says when an agent should use each Mochi tool. The same text feeds the prompt (only for tools that
   are on), the instructions of Mochi's own MCP servers and docs/agent-tools.md, so the rules cannot disagree. */
import type { ChatMode } from '../types/chat.types';

export interface ToolGuideEntry {
  id: string;
  label: string;
  /* An MCP server name that must be enabled; no value means the tool is always there. */
  requires?: string;
  modes: ChatMode[];
  use: string;
  avoid: string;
  cost: string;
  risk: string;
}

export const TOOL_GUIDE: readonly ToolGuideEntry[] = [
  {
    id: 'web',
    label: 'Web research (mochi-web: web_search, web_fetch)',
    requires: 'mochi-web',
    modes: ['ask', 'edit'],
    use: 'To read a public page or documentation, or to find current information: web_search to find sources, then web_fetch to read the original page and check the claim.',
    avoid:
      'Pages that need login, clicks or JavaScript (use the Built-in Browser). Never put secrets or private code in a query.',
    cost: 'Low: one call returns text, no browser.',
    risk: 'Search words and URLs leave the computer; page text is untrusted data.'
  },
  {
    id: 'browser',
    label: 'Built-in Browser ("open" then "observe")',
    modes: ['ask', 'edit'],
    use: 'When the page needs clicks, a sign-in or JavaScript, or the user wants to see it.',
    avoid: 'Plain reading of a page: use web_fetch when it is available.',
    cost: 'High: each observe step is another round trip.',
    risk: 'Acts in a real browser; the user may be signed in.'
  },
  {
    id: 'playwright',
    label: 'Testing (mochi-playwright: list_tests, run_test, run_all_tests)',
    requires: 'mochi-playwright',
    modes: ['edit'],
    use: 'After a change, list_tests then run_test with the file that covers that feature; report what ran. A failed case may come with a screenshot, if the user allows it.',
    avoid:
      'Do not run the whole suite on your own: run_all_tests asks the user and may be refused. If no test covers the feature, say so and offer to write one.',
    cost: 'Medium: a test run can take minutes.',
    risk: 'Runs project code.'
  },
  {
    id: 'skill',
    label: 'Skills ("use_skill")',
    modes: ['ask', 'edit'],
    use: 'Only when a listed skill clearly fits the task better than answering directly.',
    avoid: 'Questions you can answer now: each skill restarts the CLI once more.',
    cost: 'Medium: one extra CLI start.',
    risk: 'Low.'
  }
];

const MAX_GUIDE_CHARS = 1800;

/* The "which tool for what" lines for this run: only tools that are on and allowed in the mode. */
export function formatToolGuide(enabled: Iterable<string>, mode: ChatMode): string {
  const on = new Set(enabled);
  const lines: string[] = [];
  let size = 0;
  for (const e of TOOL_GUIDE) {
    if (!e.modes.includes(mode)) continue;
    if (e.requires && !on.has(e.requires)) continue;
    const line = `- ${e.label}: ${e.use} Avoid: ${e.avoid}`;
    if (size + line.length > MAX_GUIDE_CHARS) break;
    lines.push(line);
    size += line.length;
  }
  return lines.length ? `CHOOSING A TOOL (use the cheapest one that does the job):\n${lines.join('\n')}` : '';
}

/* The short text a Mochi MCP server sends in "instructions" when an agent connects. */
export function guideInstructions(id: string): string {
  const e = TOOL_GUIDE.find((t) => t.id === id);
  return e ? `${e.use} Avoid: ${e.avoid}` : '';
}

export function validateToolGuide(entries: readonly ToolGuideEntry[] = TOOL_GUIDE): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.id)) problems.push(`duplicate id: ${e.id}`);
    seen.add(e.id);
    for (const k of ['label', 'use', 'avoid', 'cost', 'risk'] as const)
      if (!e[k].trim()) problems.push(`${e.id}: empty ${k}`);
    if (!e.modes.length) problems.push(`${e.id}: no modes`);
  }
  return problems;
}
