import { api } from '../libs/api';
import { soundEngine } from '../libs/sound';
import { els } from '../store/elements';
import { slime } from '../store/slime';
import { state } from '../store/state';
import { showNotice } from '../components/notice';
import { updateWorkPill } from '../components/work-pill';
import { showInsight } from './companion';
import { applyProgression } from './progression';
import {
  PHASE_PRESETS_MIN,
  createPomodoro,
  formatClock,
  pausePomodoro,
  progressRatio,
  resetPomodoro,
  startPomodoro,
  switchPhase,
  tickPomodoro,
  type PomodoroState
} from '../logic/pomodoro';
import type { PomodoroPhase, ProductivitySnapshot } from '../../shared/types/productivity';

type SubView = 'timer' | 'tasks' | 'habits' | 'notes' | 'stats';
type TaskFilter = 'all' | 'active' | 'done';

let snapshot: ProductivitySnapshot | null = null;
let loading = false;
let loadError: string | null = null;
let activeView: SubView = 'timer';
let taskFilter: TaskFilter = 'all';
let taskDraftGoal = false;
let reminderMinutes = 15;
let noteSearch = '';
let pomodoro: PomodoroState = createPomodoro('focus');
let ticker: ReturnType<typeof setInterval> | null = null;
let reminderTicker: ReturnType<typeof setInterval> | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

const PHASE_LABEL: Record<PomodoroPhase, string> = {
  focus: 'Focus',
  short_break: 'Short Break',
  long_break: 'Long Break'
};

export function isFocusModeActive(): boolean {
  return Boolean(snapshot?.focusMode) || (pomodoro.running && pomodoro.phase === 'focus');
}

export function focusPillText(): string | null {
  if (!pomodoro.running) return null;
  const tag = pomodoro.phase === 'focus' ? 'Focus' : 'Break';
  return `${tag} · ${formatClock(pomodoro.remainingSec)}`;
}

function syncFocusIndicators(): void {
  const badge = els.drawerFocusBadge;
  if (pomodoro.running) {
    badge.textContent = formatClock(pomodoro.remainingSec);
    badge.classList.remove('hidden');
  } else if (snapshot?.focusMode) {
    badge.textContent = 'ON';
    badge.classList.remove('hidden');
  } else {
    badge.textContent = '';
    badge.classList.add('hidden');
  }
  updateWorkPill();
}

function stopTicker(): void {
  if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

async function handlePhaseComplete(phase: PomodoroPhase, minutes: number): Promise<void> {
  soundEngine.playFocusChime();
  slime.forceFidget('stretch');
  slime.emitParticles('sparkles', 5);

  if (phase === 'focus') {
    try {
      const res = await api.completeFocusSession(minutes);
      if (res.ok) {
        snapshot = res.snapshot;
        if (res.progression) applyProgression(res.progression);
        showNotice(`Focus complete (+${res.xpGain} XP) — time for a break!`);
      }
    } catch {
      showNotice('Focus finished, but could not save session');
    }
  } else {
    showNotice('Break finished — ready for your next Focus session!');
  }
  syncFocusIndicators();
  if (state.activeTab === 'productivity') renderProductivity();
}

function ensureTicker(): void {
  if (ticker || !pomodoro.running) return;
  ticker = setInterval(() => {
    const res = tickPomodoro(pomodoro, 1);
    pomodoro = res.state;
    if (!pomodoro.running) stopTicker();
    syncFocusIndicators();
    if (res.completedPhase) {
      void handlePhaseComplete(res.completedPhase, res.completedMinutes);
    } else if (state.activeTab === 'productivity' && activeView === 'timer') {
      updateTimerDigitsInPlace();
    }
  }, 1000);
}

/* Lightweight DOM update every second so typing or focus inside the panel is never disrupted. */
function updateTimerDigitsInPlace(): void {
  const digits = els.prodRoot.querySelector<HTMLElement>('.prod-digits');
  const bar = els.prodRoot.querySelector<HTMLElement>('.prod-ring-fill');
  if (digits) digits.textContent = formatClock(pomodoro.remainingSec);
  if (bar) bar.style.width = `${Math.round(progressRatio(pomodoro) * 100)}%`;
}

export function startQuickFocus(): void {
  activeView = 'timer';
  if (pomodoro.phase !== 'focus') pomodoro = switchPhase(pomodoro, 'focus');
  pomodoro = startPomodoro(pomodoro);
  ensureTicker();
  syncFocusIndicators();
  if (state.activeTab === 'productivity') renderProductivity();
  showNotice(`Focus started (${formatClock(pomodoro.remainingSec)})`);
}

function stopReminderTicker(): void {
  if (reminderTicker) {
    clearInterval(reminderTicker);
    reminderTicker = null;
  }
}

async function checkDueReminders(): Promise<void> {
  if (!snapshot) return;
  const now = Date.now();
  const due = snapshot.reminders.filter((r) => !r.fired && r.dueAt <= now);
  if (due.length === 0) {
    if (!snapshot.reminders.some((r) => !r.fired)) stopReminderTicker();
    return;
  }
  for (const r of due) {
    try {
      const res = await api.fireProductivityReminder(r.id);
      if (res.ok) snapshot = res.snapshot;
    } catch {
      /* keep going */
    }
    soundEngine.playFocusChime();
    slime.triggerBounce(0.3, 2.0);
    slime.emitParticles('sparkles', 5);
    showNotice(`⏰ Reminder: ${r.text}`);
    if (!state.settings.chat_open) {
      showInsight({ text: `⏰ Reminder: ${r.text}`, mood: 'excited' }, { quick: true });
    }
  }
  if (!snapshot.reminders.some((r) => !r.fired)) stopReminderTicker();
  if (state.activeTab === 'productivity' && activeView === 'habits') renderProductivity();
}

function syncReminderTicker(): void {
  const hasPending = Boolean(snapshot?.reminders.some((r) => !r.fired));
  if (!hasPending) {
    stopReminderTicker();
    return;
  }
  if (!reminderTicker) {
    reminderTicker = setInterval(() => void checkDueReminders(), 15_000);
  }
}

async function loadSnapshot(): Promise<void> {
  loading = true;
  loadError = null;
  if (state.activeTab === 'productivity') renderProductivity();
  try {
    snapshot = await api.getProductivity();
  } catch {
    loadError = 'Could not load productivity data from local storage.';
  } finally {
    loading = false;
    syncFocusIndicators();
    syncReminderTicker();
    void checkDueReminders();
    if (state.activeTab === 'productivity') renderProductivity();
  }
}

async function toggleFocusMode(): Promise<void> {
  const next = !(snapshot?.focusMode ?? false);
  soundEngine.playClick();
  try {
    const res = await api.setFocusMode(next);
    if (res.ok) {
      snapshot = res.snapshot;
      syncFocusIndicators();
      renderProductivity();
    }
  } catch {
    showNotice('Could not update Focus Mode');
  }
}

function renderHeader(): HTMLElement {
  const head = el('div', 'prod-head');
  const left = el('div', 'prod-head-left');
  left.append(el('span', 'prod-title', 'Focus & Productivity'));

  const quietOn = isFocusModeActive();
  const pill = el('span', `prod-pill${quietOn ? ' on' : ''}`, quietOn ? 'Focus Mode: ON' : 'Focus Mode: OFF');
  left.append(pill);

  const toggleBtn = el('button', 'btn mini', snapshot?.focusMode ? 'Disable Quiet' : 'Quiet Mode');
  toggleBtn.type = 'button';
  toggleBtn.title = 'Suppress idle companion bubbles while focusing';
  toggleBtn.addEventListener('click', () => void toggleFocusMode());

  head.append(left, toggleBtn);
  return head;
}

function renderSubTabs(): HTMLElement {
  const nav = el('div', 'prod-subtabs');
  nav.setAttribute('role', 'tablist');
  const tabs: { id: SubView; label: string }[] = [
    { id: 'timer', label: 'Pomodoro' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'habits', label: 'Habits' },
    { id: 'notes', label: 'Notes' },
    { id: 'stats', label: 'Stats' }
  ];
  for (const t of tabs) {
    const btn = el('button', `prod-subtab${activeView === t.id ? ' active' : ''}`, t.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(activeView === t.id));
    btn.addEventListener('click', () => {
      soundEngine.playClick();
      activeView = t.id;
      renderProductivity();
    });
    nav.append(btn);
  }
  return nav;
}

function renderTimerView(snap: ProductivitySnapshot): HTMLElement {
  const wrap = el('div', 'prod-stack');

  const card = el('section', 'prod-card');
  const ch = el('div', 'prod-card-head');
  ch.append(
    el('span', 'prod-card-title', PHASE_LABEL[pomodoro.phase]),
    el('span', 'muted', pomodoro.phase === 'focus' ? '+25 XP on finish' : 'Stretch & rest')
  );
  card.append(ch);

  const box = el('div', 'prod-timer-box');
  box.append(el('div', 'prod-digits', formatClock(pomodoro.remainingSec)));
  box.append(el('div', 'muted', `Today: ${snap.stats.todayPomodoros} pomodoros · ${snap.stats.todayFocusMinutes}m`));

  const track = el('div', 'prod-ring-track');
  const fill = el('i', 'prod-ring-fill');
  fill.style.width = `${Math.round(progressRatio(pomodoro) * 100)}%`;
  track.append(fill);
  box.append(track);

  const controls = el('div', 'prod-row');
  const playBtn = el('button', 'btn mini primary', pomodoro.running ? 'Pause' : 'Start');
  playBtn.type = 'button';
  playBtn.addEventListener('click', () => {
    soundEngine.playClick();
    if (pomodoro.running) {
      pomodoro = pausePomodoro(pomodoro);
      stopTicker();
    } else {
      pomodoro = startPomodoro(pomodoro);
      ensureTicker();
    }
    syncFocusIndicators();
    renderProductivity();
  });

  const resetBtn = el('button', 'btn mini', 'Reset');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    soundEngine.playClick();
    pomodoro = resetPomodoro(pomodoro);
    stopTicker();
    syncFocusIndicators();
    renderProductivity();
  });

  const skipBtn = el('button', 'btn mini ghost', pomodoro.phase === 'focus' ? 'Break' : 'Focus');
  skipBtn.type = 'button';
  skipBtn.addEventListener('click', () => {
    soundEngine.playClick();
    stopTicker();
    pomodoro = switchPhase(pomodoro, pomodoro.phase === 'focus' ? 'short_break' : 'focus');
    syncFocusIndicators();
    renderProductivity();
  });

  controls.append(playBtn, resetBtn, skipBtn);
  box.append(controls);

  const presets = el('div', 'prod-row');
  const phases: { phase: PomodoroPhase; label: string }[] = [
    { phase: 'focus', label: `${PHASE_PRESETS_MIN.focus}m Focus` },
    { phase: 'short_break', label: `${PHASE_PRESETS_MIN.short_break}m Break` },
    { phase: 'long_break', label: `${PHASE_PRESETS_MIN.long_break}m Long` }
  ];
  for (const p of phases) {
    const pb = el('button', `prod-chip${pomodoro.phase === p.phase ? ' active' : ''}`, p.label);
    pb.type = 'button';
    pb.addEventListener('click', () => {
      soundEngine.playClick();
      stopTicker();
      pomodoro = switchPhase(pomodoro, p.phase);
      syncFocusIndicators();
      renderProductivity();
    });
    presets.append(pb);
  }
  box.append(presets);
  card.append(box);
  wrap.append(card);

  /* Daily Goals Summary Card */
  const goalsCard = el('section', 'prod-card');
  const gh = el('div', 'prod-card-head');
  gh.append(
    el('span', 'prod-card-title', 'Daily Goals'),
    el('span', 'muted', `${snap.stats.dailyGoalsDone} / ${snap.stats.dailyGoalsTotal} done`)
  );
  goalsCard.append(gh);
  const goals = snap.tasks.filter((t) => t.isDailyGoal);
  if (goals.length === 0) {
    goalsCard.append(el('p', 'muted', 'Star any task in Tasks to pin it here as a daily goal.'));
  } else {
    const list = el('div', 'prod-list');
    for (const g of goals.slice(0, 5)) {
      const item = el('div', `prod-goal-line${g.done ? ' done' : ''}`);
      item.textContent = `${g.done ? '✓' : '○'} ${g.title}`;
      list.append(item);
    }
    goalsCard.append(list);
  }
  wrap.append(goalsCard);
  return wrap;
}

function renderTasksView(snap: ProductivitySnapshot): HTMLElement {
  const wrap = el('div', 'prod-stack');
  const card = el('section', 'prod-card');

  const ch = el('div', 'prod-card-head');
  ch.append(el('span', 'prod-card-title', 'Tasks & Daily Goals'), el('span', 'muted', '+10 XP per task'));
  card.append(ch);

  const form = el('form', 'prod-input-row');
  const input = el('input', 'prod-input');
  input.type = 'text';
  input.maxLength = 200;
  input.placeholder = 'Add a task...';
  input.setAttribute('aria-label', 'New task title');

  const goalBtn = el('button', `prod-chip${taskDraftGoal ? ' active' : ''}`, '★ Goal');
  goalBtn.type = 'button';
  goalBtn.title = 'Mark as Daily Goal';
  goalBtn.setAttribute('aria-pressed', String(taskDraftGoal));
  goalBtn.addEventListener('click', () => {
    taskDraftGoal = !taskDraftGoal;
    goalBtn.classList.toggle('active', taskDraftGoal);
    goalBtn.setAttribute('aria-pressed', String(taskDraftGoal));
  });

  const addBtn = el('button', 'btn mini primary', 'Add');
  addBtn.type = 'submit';
  form.append(input, goalBtn, addBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    soundEngine.playClick();
    try {
      const res = await api.addProductivityTask({ title, isDailyGoal: taskDraftGoal });
      if (!res.ok) {
        showNotice(res.error);
        return;
      }
      snapshot = res.snapshot;
      taskDraftGoal = false;
      renderProductivity();
    } catch {
      showNotice('Could not add task');
    }
  });
  card.append(form);

  /* Filter pills */
  const filters = el('div', 'prod-row prod-filters');
  for (const f of ['all', 'active', 'done'] as const) {
    const fb = el('button', `prod-chip${taskFilter === f ? ' active' : ''}`, f[0].toUpperCase() + f.slice(1));
    fb.type = 'button';
    fb.addEventListener('click', () => {
      taskFilter = f;
      renderProductivity();
    });
    filters.append(fb);
  }
  card.append(filters);

  const visible = snap.tasks.filter((t) => (taskFilter === 'active' ? !t.done : taskFilter === 'done' ? t.done : true));

  if (snap.tasks.length === 0) {
    const empty = el('div', 'prod-empty');
    empty.append(
      el('strong', '', 'No tasks yet'),
      el('p', 'muted', 'Add a task above and check it off to earn Slime XP.')
    );
    card.append(empty);
  } else if (visible.length === 0) {
    const nf = el('div', 'prod-empty');
    nf.append(el('strong', '', 'No tasks in this filter'), el('p', 'muted', 'Switch filter to All to see all tasks.'));
    const clearBtn = el('button', 'btn mini', 'Show All');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      taskFilter = 'all';
      renderProductivity();
    });
    nf.append(clearBtn);
    card.append(nf);
  } else {
    const list = el('div', 'prod-list');
    for (const task of visible) {
      const row = el('div', `prod-item${task.done ? ' done' : ''}`);
      const left = el('label', 'prod-item-left');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = task.done;
      cb.setAttribute('aria-label', `Toggle ${task.title}`);
      cb.addEventListener('change', async () => {
        soundEngine.playClick();
        try {
          const res = await api.toggleProductivityTask(task.id);
          if (!res.ok) {
            showNotice(res.error);
            return;
          }
          snapshot = res.snapshot;
          if (res.progression) applyProgression(res.progression);
          if (res.xpGain > 0) {
            soundEngine.playHerbEat();
            slime.emitParticles('sparkles', 4);
            showNotice(`Task completed (+${res.xpGain} XP)`);
          }
          renderProductivity();
        } catch {
          showNotice('Could not update task');
        }
      });

      left.append(cb, el('span', 'prod-item-text', task.title));
      if (task.isDailyGoal) left.append(el('span', 'prod-goal-tag', 'Goal'));

      const actions = el('div', 'prod-item-actions');
      const starBtn = el('button', `prod-icon-btn${task.isDailyGoal ? ' active' : ''}`, '★');
      starBtn.type = 'button';
      starBtn.title = task.isDailyGoal ? 'Remove from daily goals' : 'Pin as daily goal';
      starBtn.setAttribute('aria-label', starBtn.title);
      starBtn.addEventListener('click', async () => {
        const res = await api.toggleProductivityGoal(task.id);
        if (res.ok) {
          snapshot = res.snapshot;
          renderProductivity();
        }
      });

      const delBtn = el('button', 'prod-icon-btn', '×');
      delBtn.type = 'button';
      delBtn.title = 'Delete task';
      delBtn.setAttribute('aria-label', `Delete ${task.title}`);
      delBtn.addEventListener('click', async () => {
        const res = await api.deleteProductivityTask(task.id);
        if (res.ok) {
          snapshot = res.snapshot;
          renderProductivity();
        } else {
          showNotice(res.error);
        }
      });

      actions.append(starBtn, delBtn);
      row.append(left, actions);
      list.append(row);
    }
    card.append(list);
  }

  wrap.append(card);
  return wrap;
}

function formatDueLabel(dueAt: number, fired: boolean): string {
  if (fired) return 'Done';
  const diffMin = Math.ceil((dueAt - Date.now()) / 60_000);
  if (diffMin <= 0) return 'Due now';
  if (diffMin < 60) return `in ${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return rem ? `in ${hrs}h ${rem}m` : `in ${hrs}h`;
}

function renderHabitsView(snap: ProductivitySnapshot): HTMLElement {
  const wrap = el('div', 'prod-stack');

  /* Daily Habits Card */
  const habitCard = el('section', 'prod-card');
  const hh = el('div', 'prod-card-head');
  hh.append(el('span', 'prod-card-title', 'Daily Habits'), el('span', 'muted', '+10 XP per daily check-in'));
  habitCard.append(hh);

  const habitForm = el('form', 'prod-input-row');
  const habitInput = el('input', 'prod-input');
  habitInput.type = 'text';
  habitInput.maxLength = 120;
  habitInput.placeholder = 'Add a daily habit (e.g. Drink water)...';
  habitInput.setAttribute('aria-label', 'New habit title');
  const addHabitBtn = el('button', 'btn mini primary', 'Add');
  addHabitBtn.type = 'submit';
  habitForm.append(habitInput, addHabitBtn);
  habitForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = habitInput.value.trim();
    if (!title) return;
    soundEngine.playClick();
    try {
      const res = await api.addProductivityHabit({ title });
      if (!res.ok) {
        showNotice(res.error);
        return;
      }
      snapshot = res.snapshot;
      renderProductivity();
    } catch {
      showNotice('Could not add habit');
    }
  });
  habitCard.append(habitForm);

  if (snap.habits.length === 0) {
    const empty = el('div', 'prod-empty');
    empty.append(
      el('strong', '', 'No daily habits yet'),
      el('p', 'muted', 'Add a habit above and check in daily to build streaks and earn XP.')
    );
    habitCard.append(empty);
  } else {
    const list = el('div', 'prod-list');
    for (const h of snap.habits) {
      const row = el('div', `prod-item${h.doneToday ? ' done' : ''}`);
      const left = el('label', 'prod-item-left');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = h.doneToday;
      cb.setAttribute('aria-label', `Check in ${h.title}`);
      cb.addEventListener('change', async () => {
        soundEngine.playClick();
        try {
          const res = await api.toggleProductivityHabit(h.id);
          if (!res.ok) {
            showNotice(res.error);
            return;
          }
          snapshot = res.snapshot;
          if (res.progression) applyProgression(res.progression);
          if (res.xpGain > 0) {
            soundEngine.playHerbEat();
            slime.emitParticles('sparkles', 4);
            showNotice(`Habit check-in (+${res.xpGain} XP)`);
          }
          renderProductivity();
        } catch {
          showNotice('Could not update habit');
        }
      });

      const dots = el('span', 'prod-habit-dots');
      dots.title = 'Last 7 days';
      for (const done of h.last7Days) {
        dots.append(el('i', done ? 'on' : ''));
      }
      left.append(cb, el('span', 'prod-item-text', h.title), dots);

      const actions = el('div', 'prod-item-actions');
      actions.append(el('span', 'prod-goal-tag', `${h.streak}d`));
      const delBtn = el('button', 'prod-icon-btn', '×');
      delBtn.type = 'button';
      delBtn.title = 'Delete habit';
      delBtn.setAttribute('aria-label', `Delete habit ${h.title}`);
      delBtn.addEventListener('click', async () => {
        const res = await api.deleteProductivityHabit(h.id);
        if (res.ok) {
          snapshot = res.snapshot;
          renderProductivity();
        } else {
          showNotice(res.error);
        }
      });
      actions.append(delBtn);
      row.append(left, actions);
      list.append(row);
    }
    habitCard.append(list);
  }
  wrap.append(habitCard);

  /* Timed Reminders Card */
  const remCard = el('section', 'prod-card');
  const rh = el('div', 'prod-card-head');
  rh.append(el('span', 'prod-card-title', 'Timed Reminders'), el('span', 'muted', 'Mochi chimes when due'));
  remCard.append(rh);

  const remForm = el('form', 'prod-note-form');
  const remInput = el('input', 'prod-input');
  remInput.type = 'text';
  remInput.maxLength = 160;
  remInput.placeholder = 'Remind me to...';
  remInput.setAttribute('aria-label', 'Reminder message');

  const remControls = el('div', 'prod-row');
  for (const mins of [15, 30, 60] as const) {
    const chip = el('button', `prod-chip${reminderMinutes === mins ? ' active' : ''}`, `${mins}m`);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      reminderMinutes = mins;
      renderProductivity();
    });
    remControls.append(chip);
  }
  const setRemBtn = el('button', 'btn mini primary', 'Set');
  setRemBtn.type = 'submit';
  remControls.append(setRemBtn);
  remForm.append(remInput, remControls);

  remForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = remInput.value.trim();
    if (!text) return;
    soundEngine.playClick();
    try {
      const res = await api.addProductivityReminder({ text, minutes: reminderMinutes });
      if (!res.ok) {
        showNotice(res.error);
        return;
      }
      snapshot = res.snapshot;
      syncReminderTicker();
      showNotice(`Reminder set for ${reminderMinutes}m`);
      renderProductivity();
    } catch {
      showNotice('Could not save reminder');
    }
  });
  remCard.append(remForm);

  if (snap.reminders.length === 0) {
    const empty = el('div', 'prod-empty');
    empty.append(
      el('strong', '', 'No reminders set'),
      el('p', 'muted', 'Set a quick 15m, 30m, or 60m reminder above.')
    );
    remCard.append(empty);
  } else {
    const list = el('div', 'prod-list');
    for (const r of snap.reminders) {
      const row = el('div', `prod-item${r.fired ? ' done' : ''}`);
      const left = el('div', 'prod-item-left');
      left.append(el('span', 'prod-item-text', r.text));

      const actions = el('div', 'prod-item-actions');
      actions.append(el('span', 'prod-time-tag', formatDueLabel(r.dueAt, r.fired)));
      const delBtn = el('button', 'prod-icon-btn', '×');
      delBtn.type = 'button';
      delBtn.title = 'Delete reminder';
      delBtn.setAttribute('aria-label', `Delete reminder ${r.text}`);
      delBtn.addEventListener('click', async () => {
        const res = await api.deleteProductivityReminder(r.id);
        if (res.ok) {
          snapshot = res.snapshot;
          syncReminderTicker();
          renderProductivity();
        } else {
          showNotice(res.error);
        }
      });
      actions.append(delBtn);
      row.append(left, actions);
      list.append(row);
    }
    remCard.append(list);
  }
  wrap.append(remCard);

  return wrap;
}

function renderNotesView(snap: ProductivitySnapshot): HTMLElement {
  const wrap = el('div', 'prod-stack');
  const card = el('section', 'prod-card');

  const ch = el('div', 'prod-card-head');
  ch.append(el('span', 'prod-card-title', 'Quick Notes'), el('span', 'muted', 'Saved locally'));
  card.append(ch);

  const form = el('form', 'prod-note-form');
  const titleInput = el('input', 'prod-input');
  titleInput.type = 'text';
  titleInput.maxLength = 120;
  titleInput.placeholder = 'Note title (optional)';
  titleInput.setAttribute('aria-label', 'Note title');

  const bodyInput = el('textarea', 'prod-textarea');
  bodyInput.rows = 2;
  bodyInput.maxLength = 2000;
  bodyInput.placeholder = 'Jot down a quick idea, reminder, or snippet...';
  bodyInput.setAttribute('aria-label', 'Note body');

  const submitRow = el('div', 'prod-row prod-end');
  const addBtn = el('button', 'btn mini primary', 'Save Note');
  addBtn.type = 'submit';
  submitRow.append(addBtn);
  form.append(titleInput, bodyInput, submitRow);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    const body = bodyInput.value.trim();
    if (!title && !body) return;
    soundEngine.playClick();
    try {
      const res = await api.addProductivityNote({ title, body });
      if (!res.ok) {
        showNotice(res.error);
        return;
      }
      snapshot = res.snapshot;
      renderProductivity();
    } catch {
      showNotice('Could not save note');
    }
  });
  card.append(form);

  /* Search box */
  const searchInput = el('input', 'prod-input prod-search');
  searchInput.type = 'search';
  searchInput.value = noteSearch;
  searchInput.placeholder = 'Search notes...';
  searchInput.setAttribute('aria-label', 'Search quick notes');
  searchInput.addEventListener('input', () => {
    noteSearch = searchInput.value;
    renderNotesListOnly(card, snap);
  });
  card.append(searchInput);

  const listWrap = el('div', 'prod-notes-wrap');
  card.append(listWrap);
  renderNotesListOnly(card, snap);

  wrap.append(card);
  return wrap;
}

function renderNotesListOnly(card: HTMLElement, snap: ProductivitySnapshot): void {
  const wrap = card.querySelector<HTMLElement>('.prod-notes-wrap');
  if (!wrap) return;
  wrap.innerHTML = '';

  const q = noteSearch.trim().toLowerCase();
  const filtered = q
    ? snap.notes.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
    : snap.notes;

  if (snap.notes.length === 0) {
    const empty = el('div', 'prod-empty');
    empty.append(el('strong', '', 'No quick notes yet'), el('p', 'muted', 'Save notes above for instant recall.'));
    wrap.append(empty);
    return;
  }

  if (filtered.length === 0) {
    const nf = el('div', 'prod-empty');
    nf.append(el('strong', '', 'No matching notes'), el('p', 'muted', 'Try a different keyword or clear search.'));
    const clear = el('button', 'btn mini', 'Clear search');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      noteSearch = '';
      renderProductivity();
    });
    nf.append(clear);
    wrap.append(nf);
    return;
  }

  const list = el('div', 'prod-list');
  for (const note of filtered) {
    const item = el('div', 'prod-note-item');
    const content = el('div', 'prod-note-content');
    content.append(el('div', 'prod-note-title', note.title));
    if (note.body) content.append(el('div', 'prod-note-body muted', note.body));

    const delBtn = el('button', 'prod-icon-btn', '×');
    delBtn.type = 'button';
    delBtn.title = 'Delete note';
    delBtn.setAttribute('aria-label', `Delete note ${note.title}`);
    delBtn.addEventListener('click', async () => {
      const res = await api.deleteProductivityNote(note.id);
      if (res.ok) {
        snapshot = res.snapshot;
        renderProductivity();
      } else {
        showNotice(res.error);
      }
    });

    item.append(content, delBtn);
    list.append(item);
  }
  wrap.append(list);
}

function renderStatsView(snap: ProductivitySnapshot): HTMLElement {
  const wrap = el('div', 'prod-stack');
  const grid = el('div', 'prod-stat-grid');

  const stats: { label: string; value: string }[] = [
    { label: 'Focus Today', value: `${snap.stats.todayFocusMinutes}m` },
    { label: 'Pomodoros', value: String(snap.stats.todayPomodoros) },
    { label: 'Tasks Done', value: String(snap.stats.todayTasksDone) }
  ];
  for (const s of stats) {
    const box = el('div', 'prod-stat');
    box.append(el('div', 'muted', s.label), el('div', 'prod-stat-val', s.value));
    grid.append(box);
  }
  wrap.append(grid);

  const chartCard = el('section', 'prod-card');
  const ch = el('div', 'prod-card-head');
  ch.append(
    el('span', 'prod-card-title', 'Last 7 Days (Focus Minutes)'),
    el('span', 'muted', `Streak: ${snap.stats.focusStreak}d`)
  );
  chartCard.append(ch);

  const maxMin = Math.max(25, ...snap.stats.last7Days.map((d) => d.focusMinutes));
  const bars = el('div', 'prod-bars');
  for (const d of snap.stats.last7Days) {
    const col = el('div', 'prod-bar-col');
    col.title = `${d.day}: ${d.focusMinutes}m (${d.pomodoros} pomodoros, ${d.tasksDone} tasks)`;
    const fill = el('div', 'prod-bar-fill');
    const pct = d.focusMinutes > 0 ? Math.max(8, Math.round((d.focusMinutes / maxMin) * 100)) : 3;
    fill.style.height = `${pct}%`;
    fill.classList.toggle('empty', d.focusMinutes === 0);
    col.append(fill, el('span', 'prod-bar-label muted', d.label));
    bars.append(col);
  }
  chartCard.append(bars);
  wrap.append(chartCard);

  return wrap;
}

export function renderProductivity(): void {
  const root = els.prodRoot;
  root.innerHTML = '';
  root.append(renderHeader(), renderSubTabs());

  if (loading && !snapshot) {
    const skel = el('div', 'prod-card');
    skel.append(el('div', 'prod-skel'), el('div', 'prod-skel short'), el('div', 'prod-skel'));
    root.append(skel);
    return;
  }

  if (loadError && !snapshot) {
    const err = el('div', 'prod-empty error');
    err.append(el('strong', '', 'Could not load productivity data'), el('p', '', loadError));
    const retry = el('button', 'btn mini', 'Retry');
    retry.type = 'button';
    retry.addEventListener('click', () => void loadSnapshot());
    err.append(retry);
    root.append(err);
    return;
  }

  if (!snapshot) return;

  if (activeView === 'timer') root.append(renderTimerView(snapshot));
  else if (activeView === 'tasks') root.append(renderTasksView(snapshot));
  else if (activeView === 'habits') root.append(renderHabitsView(snapshot));
  else if (activeView === 'notes') root.append(renderNotesView(snapshot));
  else root.append(renderStatsView(snapshot));
}

export function bindProductivity(): void {
  /* Productivity UI binds its controls on render; nothing global needed before init. */
}

export async function initProductivity(): Promise<void> {
  await loadSnapshot();
}
