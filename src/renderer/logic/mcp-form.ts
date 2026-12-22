/* The form that adds an MCP server to an agent's own configuration (Plugin Studio). Pure, so it can be tested. */
import {
  MCP_AGENT_CAPS,
  MCP_AGENTS,
  type McpAgent,
  type McpGlobalDraft,
  type McpScope
} from '../../shared/types/mcp-global';

export interface AgentMcpForm {
  agent: McpAgent;
  scope: McpScope;
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  argsText: string;
  url: string;
  envText: string;
  headersText: string;
  bearerTokenEnvVar: string;
}

export const emptyAgentMcpForm = (agent: McpAgent = 'agy'): AgentMcpForm => ({
  agent,
  scope: 'global',
  name: '',
  transport: 'stdio',
  command: 'npx',
  argsText: '',
  url: '',
  envText: '',
  headersText: '',
  bearerTokenEnvVar: ''
});

/* The agent a provider id stands for, when Mochi can add servers to it. */
export const agentOfProvider = (provider: string | null | undefined): McpAgent | null =>
  MCP_AGENTS.find((a) => a === provider) ?? null;

/* "KEY=value" or "Key: value" lines -> an object. Blank lines are skipped; a line without the separator is ignored. */
export function parsePairLines(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const at = line.indexOf(sep);
    if (!line || at < 1) continue;
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

/* Arguments split on spaces; "double quotes" keep a path with spaces in one piece. */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text || '').matchAll(/"([^"]*)"|(\S+)/g)) out.push(m[1] ?? m[2]);
  return out.filter((a) => a !== '');
}

/* An argument that has a space goes back into the text in quotes. */
export const joinArgs = (args: string[]): string => args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');

export function buildAgentMcpDraft(form: AgentMcpForm): McpGlobalDraft {
  const caps = MCP_AGENT_CAPS[form.agent];
  const scope: McpScope = caps.scopes.includes(form.scope) ? form.scope : 'global';
  const base = { agent: form.agent, scope, name: form.name.trim(), transport: form.transport };
  if (form.transport === 'http') {
    return {
      ...base,
      url: form.url.trim(),
      headers: parsePairLines(form.headersText, ':'),
      ...(form.bearerTokenEnvVar.trim() ? { bearerTokenEnvVar: form.bearerTokenEnvVar.trim() } : {})
    };
  }
  return {
    ...base,
    command: form.command.trim(),
    args: splitArgs(form.argsText),
    env: parsePairLines(form.envText, '=')
  };
}

/* A short note under the form that tells what this agent does with the values. */
export function agentMcpNote(agent: McpAgent): string {
  switch (agent) {
    case 'agy':
      return 'agy เก็บค่าตามที่ใส่และไม่แทนค่า ${VAR} จึงใส่ token จริงไม่ได้จากที่นี่ — ถ้าต้องใช้ token ให้เพิ่มเองในเทอร์มินัลด้วย agy mcp add เปิด/ปิดใช้งานด้วยปุ่มด้านล่างจะเปลี่ยนค่าจริงของ agy (กระทบการใช้ agy นอก Mochi ด้วย)';
    case 'claude':
      return 'เพิ่มเป็น user scope ของ Claude Code (ทุกโปรเจกต์) ใช้ ${NAME} อ้างตัวแปรสภาพแวดล้อมได้ ส่วน server เฉพาะโปรเจกต์ใช้รายการ .mcp.json ด้านบน';
    case 'codex':
      return 'บันทึกใน ~/.codex/config.toml ใช้ชื่อตัวแปรสภาพแวดล้อมของ token (bearer token variable) แทนการใส่ token และถ้า server ต้อง OAuth ให้รัน codex mcp login ในเทอร์มินัล';
    case 'gemini':
      return 'Gemini CLI ตั้งค่าเริ่มต้นเป็น project ฟอร์มนี้ระบุขอบเขตให้ชัดเสมอ เลือก Global (ทุกโปรเจกต์) หรือ Project (โฟลเดอร์ที่เลือก)';
  }
}
