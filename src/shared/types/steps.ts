/* "Follow the steps": the six steps of WORKFLOW.md with the rights that belong to each. Main keeps the state and
   decides; the page only shows it and passes the user's clicks on. */

export type StepRights = 'read' | 'docs' | 'full';

export interface StepsState {
  phase: number;
  title: string;
  /* The project folder the task belongs to. */
  root: string;
  /* The agent answered in this step, so there is something to agree to. */
  replied: boolean;
  /* Why the agent thinks the task is too small for all steps (empty: it does not). */
  small: string;
  /* Steps the user left out. */
  skipped: number[];
  /* Files put back after the last run because the step does not allow changing them. */
  undone: string[];
  /* Such files that could not be put back: the user has to look at them before the next step. */
  unresolved: string[];
}

export interface StepsView {
  enabled: boolean;
  state: StepsState | null;
  /* Start-up documents the project lacks; only filled while no task is running. */
  missing: string[];
}

export type StepsAction = 'enable' | 'disable' | 'next' | 'skipMockup' | 'small' | 'full' | 'back' | 'accept' | 'close';

export interface StepsChange {
  sessionId: number;
  projectPath: string;
  action: StepsAction;
  /* The step the user was looking at; for "back" the step to return to. */
  phase: number;
}

/* demo and ollama never change files, and Ask is read-only anyway. */
export const stepsApply = (provider: string, mode: string): boolean =>
  mode === 'edit' && provider !== 'demo' && provider !== 'ollama';

export const rightsOf = (phase: number): StepRights =>
  phase === 5 ? 'full' : phase === 4 || phase === 6 ? 'docs' : 'read';
