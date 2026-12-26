import type { ChoreTask, FamilyState } from '../types.ts';

export interface TodayItem {
  task: ChoreTask;
  status: 'todo' | 'pending' | 'done';
  doneByNames: string[];
  /** Membre suggéré par la rotation (celui qui l'a fait le moins récemment). */
  suggestedMemberId: string | null;
  lastDoneDate: string | null;
  /** Nombre de fois où la mission a été effectuée (validées + en attente). */
  usageCount: number;
  lastUsageTimestamp: number;
}

export type TodaySortMode = 'frequency' | 'points' | 'alpha';

/**
 * Classe les missions du jour comme dans l'onglet Missions :
 * 'frequency' = les plus effectuées d'abord (puis les plus récentes),
 * 'points' = plus gros points d'abord, 'alpha' = ordre alphabétique.
 */
export function sortTodayItems(items: TodayItem[], mode: TodaySortMode): TodayItem[] {
  return [...items].sort((a, b) => {
    if (mode === 'points') {
      if (b.task.points !== a.task.points) return b.task.points - a.task.points;
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
      return a.task.title.localeCompare(b.task.title, 'fr', { sensitivity: 'base' });
    }
    if (mode === 'alpha') {
      return a.task.title.localeCompare(b.task.title, 'fr', { sensitivity: 'base' });
    }
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    if (b.lastUsageTimestamp !== a.lastUsageTimestamp) return b.lastUsageTimestamp - a.lastUsageTimestamp;
    return a.task.title.localeCompare(b.task.title, 'fr', { sensitivity: 'base' });
  });
}

export interface TodayPlan {
  daily: TodayItem[];
  weekly: TodayItem[];
  dailyDone: number;
  dailyTotal: number;
}

const dateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Lundi de la semaine contenant `now`, au format YYYY-MM-DD. */
export function weekStart(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = (d.getDay() + 6) % 7; // lundi = 0
  d.setDate(d.getDate() - shift);
  return dateStr(d);
}

/**
 * Plan du jour : missions quotidiennes à faire aujourd'hui et missions
 * hebdomadaires pas encore faites cette semaine. La rotation suggère,
 * pour chaque mission, l'enfant qui l'a accomplie le moins récemment
 * (à égalité, celui qui a le moins de missions cette semaine).
 */
export function getTodayPlan(state: FamilyState, now = new Date()): TodayPlan {
  const today = dateStr(now);
  const monday = weekStart(now);
  const kids = state.members.filter((m) => m.role === 'joueur');
  const pool = kids.length > 0 ? kids : state.members;

  const weekCount = new Map<string, number>();
  state.submissions
    .filter((s) => s.status !== 'rejetee' && (s.completedDate || '') >= monday)
    .forEach((s) => {
      const ids = s.participantIds && s.participantIds.length > 0 ? s.participantIds : [s.submittedBy];
      ids.forEach((id) => weekCount.set(id, (weekCount.get(id) || 0) + 1));
    });

  const build = (task: ChoreTask, since: string): TodayItem => {
    const subs = state.submissions.filter(
      (s) => s.taskId === task.id && s.status !== 'rejetee' && (s.completedDate || '') >= since
    );
    const done = subs.filter((s) => s.status === 'validee');
    const status: TodayItem['status'] = done.length > 0 ? 'done' : subs.length > 0 ? 'pending' : 'todo';
    const doneByNames = Array.from(
      new Set(subs.flatMap((s) => s.participantNames?.length ? s.participantNames : [s.submittedByName]))
    );
    const history = state.submissions
      .filter((s) => s.taskId === task.id && s.status === 'validee')
      .sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || ''));
    const lastDoneDate = history[0]?.completedDate || null;

    let suggestedMemberId: string | null = null;
    if (status === 'todo' && pool.length > 0) {
      const lastByMember = new Map<string, string>();
      history.forEach((s) => {
        const ids = s.participantIds && s.participantIds.length > 0 ? s.participantIds : [s.submittedBy];
        ids.forEach((id) => {
          if (!lastByMember.has(id)) lastByMember.set(id, s.completedDate || '');
        });
      });
      suggestedMemberId = [...pool].sort((a, b) => {
        const la = lastByMember.get(a.id) || '';
        const lb = lastByMember.get(b.id) || '';
        if (la !== lb) return la.localeCompare(lb); // jamais fait ('') d'abord
        return (weekCount.get(a.id) || 0) - (weekCount.get(b.id) || 0);
      })[0].id;
    }
    const usage = state.submissions.filter(
      (x) => x.taskId === task.id && (x.status === 'validee' || x.status === 'en_attente')
    );
    const lastUsageTimestamp = usage.reduce(
      (max, x) => Math.max(max, new Date(x.submittedAt || x.completedDate || 0).getTime() || 0),
      0
    );
    return {
      task,
      status,
      doneByNames,
      suggestedMemberId,
      lastDoneDate,
      usageCount: usage.length,
      lastUsageTimestamp,
    };
  };

  const usable = state.tasks.filter((t) => t.category !== 'bonus' && t.category !== 'malus');
  const daily = usable.filter((t) => t.frequency === 'quotidien').map((t) => build(t, today));
  const weekly = usable.filter((t) => t.frequency === 'hebdo').map((t) => build(t, monday));
  const sortItems = (items: TodayItem[]) => sortTodayItems(items, 'frequency');

  return {
    daily: sortItems(daily),
    weekly: sortItems(weekly),
    dailyDone: daily.filter((i) => i.status !== 'todo').length,
    dailyTotal: daily.length,
  };
}
