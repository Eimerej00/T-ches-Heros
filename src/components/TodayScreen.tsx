import React from 'react';
import { CalendarCheck, Check, Clock, Sparkles } from 'lucide-react';
import type { ChoreTask, FamilyMember, FamilyState } from '../types.ts';
import { getTodayPlan, type TodayItem } from '../services/today.ts';
import { getFamilyGoalProgress } from '../services/familyGoal.ts';

interface TodayScreenProps {
  state: FamilyState;
  activeMember: FamilyMember | null;
  onOpenSubmitTask: (task: ChoreTask, initialMemberId?: string, forceCoop?: boolean) => void;
}

export const TodayScreen: React.FC<TodayScreenProps> = ({ state, onOpenSubmitTask }) => {
  const plan = getTodayPlan(state);
  const familyGoal = getFamilyGoalProgress(state);
  const memberById = new Map(state.members.map((m) => [m.id, m]));
  const todayLabel = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const renderItem = (item: TodayItem) => {
    const suggested = item.suggestedMemberId ? memberById.get(item.suggestedMemberId) : null;
    return (
      <div
        key={item.task.id}
        className={`flex items-center gap-3 p-3.5 rounded-2xl border transition ${
          item.status === 'done'
            ? 'bg-emerald-50 border-emerald-200 opacity-80'
            : item.status === 'pending'
              ? 'bg-amber-50 border-amber-200'
              : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center text-xl flex-shrink-0">
          {item.task.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className={`font-bold text-sm text-slate-800 truncate ${item.status === 'done' ? 'line-through' : ''}`}>
            {item.task.title}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap mt-0.5">
            <span className="font-bold text-amber-600">+{item.task.points} pts</span>
            {item.status === 'done' && (
              <span className="text-emerald-700 font-semibold flex items-center gap-0.5">
                <Check className="w-3 h-3" /> Fait par {item.doneByNames.join(', ')}
              </span>
            )}
            {item.status === 'pending' && (
              <span className="text-amber-700 font-semibold flex items-center gap-0.5">
                <Clock className="w-3 h-3" /> En attente de validation ({item.doneByNames.join(', ')})
              </span>
            )}
            {item.status === 'todo' && suggested && (
              <span>
                Au tour de <strong>{suggested.avatar} {suggested.name}</strong>
                {item.lastDoneDate ? ` · fait le ${item.lastDoneDate.slice(8, 10)}/${item.lastDoneDate.slice(5, 7)}` : ' · jamais fait'}
              </span>
            )}
          </div>
        </div>
        {item.status === 'todo' && (
          <button
            onClick={() => onOpenSubmitTask(item.task, item.suggestedMemberId || undefined, false)}
            className="flex-shrink-0 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-bold transition cursor-pointer"
          >
            C'est fait !
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
          <span>Aujourd'hui</span>
          <CalendarCheck className="w-6 h-6 text-indigo-600" />
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5 capitalize">
          {todayLabel} · {plan.dailyDone}/{plan.dailyTotal} missions quotidiennes déclarées
          {familyGoal && (
            <>
              {' '}· <Sparkles className="w-3.5 h-3.5 inline text-amber-500" /> objectif du mois : {familyGoal.percent} %
            </>
          )}
        </p>
        {plan.dailyTotal > 0 && (
          <div className="mt-3 h-2.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${Math.round((plan.dailyDone / plan.dailyTotal) * 100)}%` }}
            />
          </div>
        )}
      </div>

      <section className="space-y-2.5">
        <h2 className="text-sm font-black text-slate-800">Missions du jour</h2>
        {plan.daily.length === 0 ? (
          <p className="text-xs text-slate-500">Aucune mission quotidienne définie. Réglez la fréquence d'une tâche sur « quotidien » pour la voir ici.</p>
        ) : plan.daily.every((i) => i.status !== 'todo') ? (
          <>
            <p className="text-sm font-bold text-emerald-700">Tout est fait pour aujourd'hui, bravo la tribu ! 🎉</p>
            {plan.daily.map(renderItem)}
          </>
        ) : (
          plan.daily.map(renderItem)
        )}
      </section>

      {plan.weekly.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-black text-slate-800">Cette semaine</h2>
          {plan.weekly.map(renderItem)}
        </section>
      )}
    </div>
  );
};
