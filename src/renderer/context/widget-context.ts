import { advance, phasePrompt } from '../logic/playbook';
import { state } from '../store/state';
import { showNotice } from '../components/notice';
import { queueEvent } from '../pages/progression';
import { submitPromptText } from '../pages/chat';
import { activePlaybook, playbookKey, savePlaybooks } from '../pages/playbook';
import { openFileInInspector } from '../components/right-inspector';
import { activeStep, approveStep } from '../components/step-bar';
import type { WidgetContext } from '../types/ui';

// What the interactive blocks in a reply can do.
export const widgetContext: WidgetContext = {
  send: (text: string) => {
    if (state.isBusy) {
      showNotice('รอ Mochi ตอบเสร็จก่อน แล้วค่อยกดอีกครั้ง');
      return false;
    }
    queueEvent({ type: 'insight' });
    submitPromptText(text);
    return true;
  },
  openFile: (href: string) => void openFileInInspector(href),
  // Approving a plan (step 2) or a mock-up (step 3) moves the Playbook on and asks for the next step in the same message.
  sendApproved: (kind: string, text: string) => {
    if (state.isBusy) return widgetContext.send(text);
    if (activeStep()) return approveStep(kind, text) || widgetContext.send(text);
    const pb = activePlaybook();
    const want = kind === 'plan' ? 2 : 3;
    if (!pb || pb.phase !== want) return widgetContext.send(text);
    if (state.isBusy) return widgetContext.send(text);
    state.playbooks[playbookKey()] = advance(pb);
    savePlaybooks();
    const next = state.playbooks[playbookKey()];
    return widgetContext.send(`${text}\n\n${phasePrompt(next.phase, { title: next.title })}`);
  }
};
