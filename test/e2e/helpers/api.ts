import type { Page } from 'playwright';
import type { SendMessagePayload, SendMessageResult } from '../../../src/shared/types/slime-api';

/* Sends a chat message through the real IPC channel, the same call the UI makes. */
export function send(page: Page, text: string, over: Partial<SendMessagePayload> = {}): Promise<SendMessageResult> {
  const payload: SendMessagePayload = {
    text,
    provider: 'claude',
    model: 'default',
    effort: 'medium',
    mode: 'edit',
    attachments: [],
    mcpOn: [],
    mcpAll: [],
    projectPath: '',
    scopePath: '',
    sessionId: null,
    ...over
  };
  return page.evaluate((p) => window.slimeAPI.sendMessage(p), payload);
}
