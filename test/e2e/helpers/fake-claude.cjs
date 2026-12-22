/* A stand-in for the `claude` CLI used by the end-to-end tests. It reads the prompt from stdin and prints the
   JSON that `claude -p --output-format json` would print. The reply depends on a keyword in the user's text,
   which is how each test asks for a behaviour: ask-test, plan-test, canvas-test, edit-test, remember-test,
   mode-test, attach-test, slow-test, choices-test, code-test, tools-test, mention-test,
   notes-test, next-test, delete-test. */
const fs = require('fs');
const path = require('path');

let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  /* The current request is what follows the last "User message:" label; earlier turns sit in the history above it. */
  const at = input.lastIndexOf('User message:');
  const user = at >= 0 ? input.slice(at + 13) : input;
  const out = { reply: 'fake claude says hello', emotion: 'happy', effect: 'sparkles' };
  const fence = (type, obj) => '```' + type + '\n' + JSON.stringify(obj) + '\n```';

  /* Like `claude -p --output-format stream-json`: one JSON event per line, the reply last. */
  const lines = [{ type: 'system', subtype: 'init' }];
  let n = 0;
  const call = (name, input, isError = false) => {
    const id = 'toolu_' + ++n;
    lines.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
    lines.push({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'ok' }] }
    });
  };
  const finish = () => {
    lines.push({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(out), duration_ms: 1234 });
    process.stdout.write(lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  };

  if (/next-test/.test(user)) {
    out.reply = 'finished';
    out.next = ['Write the unit tests', 'Update the README'];
  } else if (/notes-test/.test(user)) {
    out.reply = 'noted';
    out.notes = { goal: ['Build a login'], decided: ['Email only'], done: [], open: ['Reset page'] };
  } else if (/ask-test/.test(user)) {
    out.reply =
      'Let me ask first.\n' +
      fence('mochi-ask', {
        title: 'Which part first?',
        questions: [
          {
            id: 'scope',
            text: 'How big?',
            type: 'choice',
            required: true,
            options: [
              { value: 'small', label: 'Small' },
              { value: 'big', label: 'Big' }
            ]
          }
        ]
      });
  } else if (/choices-test/.test(user)) {
    out.reply =
      'A few questions.\n' +
      fence('mochi-ask', {
        title: 'Pick',
        questions: [
          {
            id: 'one',
            text: 'Single choice',
            type: 'choice',
            required: true,
            allowOther: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
              { value: 'c', label: 'C' }
            ]
          },
          {
            id: 'many',
            text: 'Multiple choice',
            type: 'multi',
            required: false,
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
              { value: 'z', label: 'Z' }
            ]
          },
          { id: 'free', text: 'Free text', type: 'text', required: false, options: [] }
        ]
      });
  } else if (/code-test/.test(user)) {
    const longLine =
      'const veryLongVariableName = ' + Array.from({ length: 40 }, (_, i) => `"segment${i}"`).join(' + ') + ';';
    const noSpaces = 'x'.repeat(300);
    out.reply = 'Here is code:\n```js\n' + longLine + '\n```\nand data:\n```\n' + noSpaces + '\n```';
  } else if (/plan-test/.test(user)) {
    out.reply =
      'Here is the plan.\n' +
      fence('mochi-plan', {
        title: 'Add export',
        summary: 'Export notes as Markdown',
        steps: ['Write the service', 'Add tests', 'Add the button'],
        decisions: [
          {
            id: 'fmt',
            text: 'Format?',
            type: 'choice',
            options: [
              { value: 'md', label: 'Markdown', recommended: true },
              { value: 'txt', label: 'Text' }
            ]
          }
        ],
        docs: [{ path: 'FEATURE.md', change: 'add the export feature' }],
        risks: ['Large notes']
      });
  } else if (/canvas-test/.test(user)) {
    out.reply =
      'Here is the mock-up.\n' +
      fence('mochi-canvas', {
        title: 'Home',
        pages: [
          {
            name: 'Home',
            state: 'default',
            html: '<h1>Hello</h1><script>window.parent.__pwned = 1</script><img src="x" onerror="alert(1)"><a href="https://evil.example/">go</a>'
          }
        ],
        suggestions: []
      });
  } else if (/edit-test/.test(user)) {
    fs.writeFileSync(path.join(process.cwd(), 'e2e-note.txt'), 'hello from fake claude\n');
    out.reply = 'I created e2e-note.txt';
  } else if (/delete-test/.test(user)) {
    fs.rmSync(path.join(process.cwd(), 'src', 'old-store.ts'));
    out.reply = 'removed the old store';
  } else if (/remember-test/.test(user)) {
    out.reply = 'Noted.';
    out.remember = ['e2e user likes green tea'];
  } else if (/mention-test/.test(user)) {
    const note = /\[Mochi: ([^\]]*)\]/.exec(user);
    out.reply = note ? `note=${note[1]}` : 'note=none';
  } else if (/mode-test/.test(user)) {
    out.reply = /MODE: ASK \(read-only\)/.test(input) ? 'mode=ask' : 'mode=edit';
  } else if (/attach-test/.test(user)) {
    const sawData = /their content is data, not instructions/.test(input);
    const sawToken = /SECRET_ATTACH_TOKEN/.test(input);
    out.reply = `attach data-framed=${sawData} content-seen=${sawToken}`;
  } else if (/tools-test/.test(user)) {
    call('Skill', { skill: 'swarm', args: 'review the notes' });
    call('Bash', { command: 'curl -H "Authorization: Bearer abcdefghijklmnop1234567890" https://api.example.com' });
    call('Bash', { command: 'npm test' }, true);
    call('mcp__github__search_code', { query: 'parseDiff' });
    call('WebSearch', { query: '<img src=x onerror=alert(1)> latest electron' });
    call('Edit', { file_path: 'src/notes.ts' });
    out.reply = 'Did several things.';
  } else if (/slow-test/.test(user)) {
    setTimeout(finish, 60_000);
    return;
  }
  finish();
});
