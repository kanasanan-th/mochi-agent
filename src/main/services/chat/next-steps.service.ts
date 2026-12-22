/* "What next" buttons under a reply: Mochi writes them as a block, from labels the model sent and the parser checked. */

/* The reply already waits for the user's answer in its own card, or has the buttons of the helper report. */
const HAS_CHOICES = /```mochi-(?:ask|plan|canvas)\b|```mochi-helpers\n\{[^\n]*"helpers":\[\{/;

/* `continues` is true when Mochi itself sends the next message (the browser loop). */
export function appendNextSteps(reply: string, next: string[] | undefined, continues: boolean): string {
  if (!next?.length || continues || HAS_CHOICES.test(reply)) return reply;
  return `${reply}\n\n\`\`\`mochi-next\n${JSON.stringify({ next })}\n\`\`\``;
}
