import path from 'path';
import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import type { StepsView } from '../../shared/types/steps';
import { getJobsSnapshot } from '../services/cli-runner.service';
import { missingDocs } from '../services/playbook/scaffold.service';
import { applyStepsChange, sameRoot, stepsEnabled, toggleProject } from '../services/steps.service';
import { asId, isUsableDir } from '../validation/ipc-input';
import { parseStepsChange } from '../validation/steps.validation';

/* "Follow the steps": the switch per project and the step a chat's task is in. */
export function registerStepsIpc({ db }: IpcDeps): void {
  const view = (sessionId: number, root: string): StepsView => {
    if (!stepsEnabled(db.getSetting('steps_projects', null), root)) return { enabled: false, state: null, missing: [] };
    const known = db.getSteps(sessionId);
    const state = known && sameRoot(known.root, root) ? known : null;
    return { enabled: true, state, missing: state ? [] : missingDocs(root) };
  };

  ipcMain.handle('steps:get', (_event, sessionId: unknown, projectPath: unknown): StepsView => {
    const id = asId(sessionId);
    if (id === null || !isUsableDir(projectPath)) return { enabled: false, state: null, missing: [] };
    return view(id, path.resolve(projectPath));
  });

  ipcMain.handle('steps:change', (_event, payload: unknown): StepsView | { error: string } => {
    const change = parseStepsChange(payload);
    if (!change || !db.hasSession(change.sessionId) || !isUsableDir(change.projectPath))
      return { error: 'เลือกโฟลเดอร์โปรเจกต์ก่อน' };
    const { sessionId, action } = change;
    const root = path.resolve(change.projectPath);
    if (getJobsSnapshot().some((j) => j.status === 'running' && Number(j.sessionId) === sessionId))
      return { error: 'รอ Mochi ตอบเสร็จก่อน แล้วลองอีกครั้ง' };
    if (action === 'enable' || action === 'disable') {
      db.setSetting('steps_projects', toggleProject(db.getSetting('steps_projects', null), root, action === 'enable'));
      if (action === 'disable') db.setSteps(sessionId, null);
      return view(sessionId, root);
    }
    const state = view(sessionId, root).state;
    if (!state) return { error: 'ยังไม่มีงานที่ทำตามขั้นตอนในแชทนี้' };
    const result = applyStepsChange(state, change);
    if ('error' in result) return result;
    db.setSteps(sessionId, result.state);
    return view(sessionId, root);
  });
}
