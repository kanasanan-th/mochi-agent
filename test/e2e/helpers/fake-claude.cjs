/* A stand-in for the `claude` CLI used by the end-to-end tests. It reads the prompt from stdin and prints the
   JSON that `claude -p --output-format json` would print, with a reply chosen by a keyword in the user's text. */
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const user = input
    .split('\n')
    .filter((l) => l.trim())
    .slice(-8)
    .join('\n');
  let reply = 'fake claude says hello';
  if (/ask-test/.test(user)) {
    const block = {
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
    };
    reply = 'Let me ask first.\n```mochi-ask\n' + JSON.stringify(block) + '\n```';
  }
  const inner = JSON.stringify({ reply, emotion: 'happy', effect: 'sparkles' });
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: inner }));
});
