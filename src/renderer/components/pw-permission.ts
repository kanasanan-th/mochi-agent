import { api } from '../libs/api';
import { els } from '../store/elements';
import { appendChatPermissionCard } from './playbook-ui';
import { showNotice } from './notice';

/* The agent asked (through the Mochi Playwright MCP) to run the whole test suite: the user decides in the chat.
   "No" is the recommended answer, because a feature should be tested on its own first. No answer within two minutes
   counts as no. */
export function bindPwPermission(): void {
  api.onPwEvent((ev) => {
    if (ev.type !== 'permission') return;
    showNotice('Agent ขออนุญาตรันเทสทั้งชุด — ตอบในแชท');
    appendChatPermissionCard({
      container: els.chatMessages,
      title: ev.title,
      question: 'Agent ต้องการรันเทสทั้งชุดแทนการเทสเฉพาะฟีเจอร์ อนุญาตไหมครับ?',
      detail: ev.detail,
      options: [
        { value: 'deny', label: 'ไม่อนุญาต — ให้เทสเฉพาะฟีเจอร์', recommended: true },
        { value: 'allow', label: 'อนุญาตให้รันทั้งชุด' }
      ],
      submitLabel: 'ยืนยัน',
      onDecide: (choice) => void api.pwAnswerPermission(ev.id, choice === 'allow')
    });
  });
}
