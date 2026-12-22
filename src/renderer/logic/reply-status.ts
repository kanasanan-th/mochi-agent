/* Did the task fail? Only a reply Mochi wrote about a failure counts: the main process writes "<cli> failed: ...",
   the page writes "Error: ...", and an empty CLI answer becomes "No response came back...". A question to the user
   (a mochi-ask card) or a "confused" mood is not a failure: the agent is waiting for an answer. */

/* The provider id is lowercase ("agy failed: ..."), so a sentence like "Tests failed: 2" is not taken for one. */
const PROVIDER_FAILED = /^\s*[a-z][a-z0-9_-]{1,15} failed: /;
const FAILURE_START = /^\s*(?:Error:|No response came back)/i;
const MOCHI_BLOCK = /```mochi-(?:ask|plan|canvas)\b/i;

export function isErrorReply(msg: { content?: string | null } | null | undefined): boolean {
  const content = String(msg?.content ?? '');
  if (MOCHI_BLOCK.test(content)) return false;
  return PROVIDER_FAILED.test(content) || FAILURE_START.test(content);
}
