/*
 * Pure Pomodoro timer state machine (no DOM, no setInterval side effects).
 * The UI page drives ticks on a 1-second interval and reacts to phase completions.
 */

import type { PomodoroPhase } from '../../shared/types/productivity';

export const PHASE_PRESETS_MIN: Record<PomodoroPhase, number> = {
  focus: 25,
  short_break: 5,
  long_break: 15
};

export interface PomodoroState {
  phase: PomodoroPhase;
  durationSec: number;
  remainingSec: number;
  running: boolean;
  completedFocusCount: number;
}

export interface TickResult {
  state: PomodoroState;
  completedPhase: PomodoroPhase | null;
  completedMinutes: number;
}

export function createPomodoro(phase: PomodoroPhase = 'focus', minutes?: number): PomodoroState {
  const mins =
    typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 1 && minutes <= 120
      ? Math.round(minutes)
      : PHASE_PRESETS_MIN[phase];
  const durationSec = mins * 60;
  return {
    phase,
    durationSec,
    remainingSec: durationSec,
    running: false,
    completedFocusCount: 0
  };
}

export function startPomodoro(state: PomodoroState): PomodoroState {
  if (state.remainingSec <= 0) {
    return { ...state, remainingSec: state.durationSec, running: true };
  }
  return { ...state, running: true };
}

export function pausePomodoro(state: PomodoroState): PomodoroState {
  return { ...state, running: false };
}

export function resetPomodoro(state: PomodoroState): PomodoroState {
  return { ...state, remainingSec: state.durationSec, running: false };
}

export function switchPhase(state: PomodoroState, phase: PomodoroPhase, minutes?: number): PomodoroState {
  const mins =
    typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 1 && minutes <= 120
      ? Math.round(minutes)
      : PHASE_PRESETS_MIN[phase];
  const durationSec = mins * 60;
  return {
    ...state,
    phase,
    durationSec,
    remainingSec: durationSec,
    running: false
  };
}

/*
 * Advances the timer by `elapsedSec` (clamped to >= 0).
 * When a focus phase finishes, automatically transitions to short_break (or long_break every 4th focus).
 * When a break finishes, returns to focus (paused so the user chooses when to start the next sprint).
 */
export function tickPomodoro(state: PomodoroState, elapsedSec = 1): TickResult {
  if (!state.running) return { state, completedPhase: null, completedMinutes: 0 };
  const step =
    typeof elapsedSec === 'number' && Number.isFinite(elapsedSec) && elapsedSec > 0 ? Math.floor(elapsedSec) : 0;
  if (step <= 0) return { state, completedPhase: null, completedMinutes: 0 };

  const nextRemaining = state.remainingSec - step;
  if (nextRemaining > 0) {
    return { state: { ...state, remainingSec: nextRemaining }, completedPhase: null, completedMinutes: 0 };
  }

  const completedPhase = state.phase;
  const completedMinutes = Math.max(1, Math.round(state.durationSec / 60));
  if (completedPhase === 'focus') {
    const nextCount = state.completedFocusCount + 1;
    const nextPhase: PomodoroPhase = nextCount % 4 === 0 ? 'long_break' : 'short_break';
    const nextDur = PHASE_PRESETS_MIN[nextPhase] * 60;
    return {
      state: {
        phase: nextPhase,
        durationSec: nextDur,
        remainingSec: nextDur,
        running: false,
        completedFocusCount: nextCount
      },
      completedPhase,
      completedMinutes
    };
  }

  const focusDur = PHASE_PRESETS_MIN.focus * 60;
  return {
    state: {
      ...state,
      phase: 'focus',
      durationSec: focusDur,
      remainingSec: focusDur,
      running: false
    },
    completedPhase,
    completedMinutes
  };
}

export function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function progressRatio(state: PomodoroState): number {
  if (state.durationSec <= 0) return 0;
  const elapsed = state.durationSec - state.remainingSec;
  return Math.min(1, Math.max(0, elapsed / state.durationSec));
}
