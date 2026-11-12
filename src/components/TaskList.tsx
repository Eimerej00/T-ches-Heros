import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Plus,
  Users,
  UserCheck,
  Sparkles,
  Filter,
  Search,
  MoreVertical,
  Edit2,
  Trash2,
  CheckCircle,
  ArrowUpDown,
} from 'lucide-react';
import type { ChoreTask, FamilyMember, FamilyState, TaskCategory } from '../types.ts';
import { api } from '../services/api.ts';
import { sounds } from '../services/audio.ts';
import { formatRelativeCompletedDate } from '../utils/dateUtils.ts';

interface TaskListProps {
  state: FamilyState;
  activeMember: FamilyMember | null;
  onOpenCreateTask: (taskToEdit?: ChoreTask) => void;
  onOpenSubmitTask: (task: ChoreTask, initialMemberId?: string, forceCoop?: boolean) => void;
}

export const TaskList: React.FC<TaskListProps> = ({
  state,
  activeMember,
  onOpenCreateTask,
  onOpenSubmitTask,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'mine' | 'general' | 'category'>('all');
  const [selectedCategory, setSelectedCategory] = useState<TaskCategory | 'all'>('all');
  const [sortMode, setSortMode] = useState<'frequency' | 'points' | 'alpha'>('frequency');
  const [searchQuery, setSearchQuery] = useState('');
  const [taskMenuOpenId, setTaskMenuOpenId] = useState<string | null>(null);

  const isGuardian = activeMember?.role === 'tuteur';

  // Aggregate global family completion frequency (validated + pending submissions) per task
  const taskUsageMap = useMemo(() => {
    const map = new Map<string, { count: number; lastTimestamp: number }>();
    state.submissions.forEach((sub) => {
      if (sub.status !== 'validee' && sub.status !== 'en_attente') return;
      if (!sub.taskId) return;
      const ts = new Date(sub.submittedAt || sub.completedDate || 0).getTime() || 0;
      const prev = map.get(sub.taskId);
      if (prev) {
        prev.count += 1;
        if (ts > prev.lastTimestamp) prev.lastTimestamp = ts;
      } else {
        map.set(sub.taskId, { count: 1, lastTimestamp: ts });
      }
    });
    return map;
  }, [state.submissions]);

  // Filter and sort tasks
  const filteredTasks = useMemo(() => {
    const originalIndexMap = new Map<string, number>();
    state.tasks.forEach((t, idx) => originalIndexMap.set(t.id, idx));

    const filtered = state.tasks.filter((task) => {
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = task.title.toLowerCase().includes(q);
        const matchDesc = task.description?.toLowerCase().includes(q) || false;
        if (!matchTitle && !matchDesc) return false;
      }

      // Filter mode
      if (filterMode === 'mine' && activeMember) {
        if (task.targetType === 'general') return true;
        return task.assignedTo.includes(activeMember.id);
      }
      if (filterMode === 'general') {
        return task.targetType === 'general';
      }
      if (filterMode === 'category' && selectedCategory !== 'all') {
        return task.category === selectedCategory;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const idxA = originalIndexMap.get(a.id) ?? 0;
      const idxB = originalIndexMap.get(b.id) ?? 0;

      if (sortMode === 'points') {
        if (b.points !== a.points) return b.points - a.points;
        const countA = taskUsageMap.get(a.id)?.count ?? 0;
        const countB = taskUsageMap.get(b.id)?.count ?? 0;
        if (countB !== countA) return countB - countA;
        return idxA - idxB;
      }

      if (sortMode === 'alpha') {
        const cmp = a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
        return cmp !== 0 ? cmp : idxA - idxB;
      }

      // Default: 'frequency' (most used by the family first, then most recent, then catalog order)
      const usageA = taskUsageMap.get(a.id);
      const usageB = taskUsageMap.get(b.id);
      const countA = usageA?.count ?? 0;
      const countB = usageB?.count ?? 0;
      if (countB !== countA) return countB - countA;

      const tsA = usageA?.lastTimestamp ?? 0;
      const tsB = usageB?.lastTimestamp ?? 0;
      if (tsB !== tsA) return tsB - tsA;

      return idxA - idxB;
    });
  }, [state.tasks, searchQuery, filterMode, selectedCategory, activeMember, sortMode, taskUsageMap]);

  const handleDeleteTask = async (taskId: string, title: string) => {
    if (!confirm(`Supprimer la tâche « ${title} » ?`)) return;
    const res = await api.dispatchAction('DELETE_TASK', { taskId });
    if (res.success) {
      sounds.playPop();
    } else {
      alert(res.error || 'Erreur lors de la suppression');
    }
  };

  const getAssigneeNames = (assignedIds: string[]) => {
    return assignedIds
      .map((id) => state.members.find((m) => m.id === id))
      .filter(Boolean) as FamilyMember[];
  };

  return (
    <div className="space-y-5">
      {/* Header & New Task button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <span>Tableau des Missions</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
              {filteredTasks.length} disponibles
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Choisissez la mission que vous avez réalisée pour gagner vos points !
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isGuardian && (
            <button
              onClick={() => onOpenCreateTask()}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 active:scale-95 text-white rounded-2xl text-xs sm:text-sm font-extrabold shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Créer une mission</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter pills */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher une mission (table, chambre, vaisselle...)"
            className="w-full text-xs sm:text-sm pl-9 pr-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-hidden transition shadow-xs"
          />
        </div>

        {/* Filter modes & Sort selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
              }`}
            >
              Toutes
            </button>

            {activeMember && (
              <button
                onClick={() => setFilterMode('mine')}
                className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'mine'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                }`}
              >
                <span>Pour moi ({activeMember.name})</span>
              </button>
            )}

            <button
              onClick={() => setFilterMode('general')}
              className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'general'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Générales (Tous)</span>
            </button>

            <button
              onClick={() => setFilterMode('category')}
              className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'category'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Par Catégorie</span>
            </button>
          </div>

          {/* Sort mode segmented selector */}
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 self-start sm:self-auto"
            role="group"
            aria-label="Trier les missions"
          >
            <span className="pl-2 pr-1 text-[11px] font-semibold text-slate-500 flex items-center gap-1 whitespace-nowrap shrink-0">
              <ArrowUpDown className="w-3 h-3" />
              <span className="hidden md:inline">Tri :</span>
            </span>
            {[
              { id: 'frequency' as const, label: 'Plus fréquentes' },
              { id: 'points' as const, label: 'Points' },
              { id: 'alpha' as const, label: 'A–Z' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  sounds.playPop();
                  setSortMode(opt.id);
                }}
                className={`px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  sortMode === opt.id
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category sub-selector */}
        {filterMode === 'category' && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {[
              { id: 'all', label: 'Toutes', icon: '✨' },
              { id: 'cuisine', label: 'Cuisine', icon: '🍽️' },
              { id: 'chambre', label: 'Chambre', icon: '🛏️' },
              { id: 'menage', label: 'Ménage', icon: '🧹' },
              { id: 'animaux', label: 'Animaux', icon: '🐾' },
              { id: 'ecole', label: 'École', icon: '📚' },
              { id: 'jardin', label: 'Jardin', icon: '🌱' },
              { id: 'quotidien', label: 'Quotidien', icon: '⭐' },
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id as TaskCategory | 'all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition flex items-center gap-1 ${
                  selectedCategory === cat.id
                    ? 'bg-slate-800 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Task Cards Grid */}
      {filteredTasks.length === 0 ? (
        <div className="py-16 text-center rounded-3xl bg-white border border-slate-200 shadow-xs">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-50 flex items-center justify-center text-3xl mb-3">
            🔍
          </div>
          <h3 className="text-base font-bold text-slate-800">Aucune tâche trouvée</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
            Changez les filtres de recherche ou créez une nouvelle tâche familiale !
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredTasks.map((task) => {
            const assignees = getAssigneeNames(task.assignedTo);
            const isGeneral = task.targetType === 'general';
            const usageCount = taskUsageMap.get(task.id)?.count ?? 0;

            return (
              <div
                key={task.id}
                className="p-4 sm:p-5 rounded-3xl bg-white border border-slate-200/90 hover:border-indigo-300 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group relative"
              >
                <div>
                  {/* Top Header of Card */}
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex items-center justify-center text-2xl shadow-xs group-hover:scale-105 transition-transform">
                        {task.icon}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isGeneral ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Users className="w-2.5 h-2.5" />
                              Générale
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                              <UserCheck className="w-2.5 h-2.5" />
                              Personnelle
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400 capitalize">{task.category}</span>
                          <span className="text-[11px] text-slate-300" aria-hidden="true">·</span>
                          <span
                            className={`text-[11px] tabular-nums ${
                              usageCount > 0 ? 'font-semibold text-indigo-600' : 'text-slate-400'
                            }`}
                            title="Nombre total de réalisations dans la famille (validées et en attente)"
                          >
                            {usageCount > 0 ? `Fait ${usageCount}×` : '0×'}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 mt-0.5 leading-snug">{task.title}</h3>
                      </div>
                    </div>

                    {/* Points Badge */}
                    <div className="text-right flex-shrink-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-black text-sm shadow-2xs">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                        +{task.points} pts
                      </span>
                    </div>
                  </div>

                  {/* Description */}
                  {task.description && (
                    <p className="text-xs text-slate-500 mb-3 pl-1">{task.description}</p>
                  )}

                  {/* Assignees badges if personal */}
                  {!isGeneral && assignees.length > 0 && (
                    <div className="mb-3.5 p-2 rounded-xl bg-purple-50/50 border border-purple-100 flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-purple-800">Affectée à :</span>
                      {assignees.map((mem) => (
                        <span
                          key={mem.id}
                          className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-lg bg-white border border-purple-200 text-purple-900 font-medium shadow-2xs"
                        >
                          <span>{mem.avatar}</span>
                          <span>{mem.name}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Pending validation badge across all family phones */}
                  {(() => {
                    const pendingSubs = state.submissions.filter(
                      (s) => s.taskId === task.id && s.status === 'en_attente'
                    );
                    if (pendingSubs.length === 0) return null;
                    const sub = pendingSubs[0];
                    const isCoop = sub.isCoop || (sub.participantIds && sub.participantIds.length > 1);
                    const isMine =
                      activeMember &&
                      (sub.submittedBy === activeMember.id ||
                        (sub.participantIds && sub.participantIds.includes(activeMember.id)));

                    const performerText = isCoop
                      ? `En équipe (${sub.participantNames && sub.participantNames.length > 0 ? sub.participantNames.join(' & ') : sub.submittedByName})`
                      : isMine
                      ? `Par vous (${activeMember?.name})`
                      : `Par ${sub.submittedByName}`;

                    return (
                      <div className="mb-3 p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2 font-medium shadow-2xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base flex-shrink-0">⏳</span>
                          <span className="truncate">
                            {performerText} • {formatRelativeCompletedDate(sub.completedDate, sub.completedDateLabel, sub.submittedAt)}
                            {' '}— En attente de validation
                          </span>
                        </div>
                        {isCoop && (
                          <span className="flex-shrink-0 inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-2xs">
                            <Users className="w-2.5 h-2.5" />
                            Coop
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Card Action Buttons */}
                <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                  <button
                    onClick={() => {
                      sounds.playPop();
                      onOpenSubmitTask(task, activeMember?.id, false);
                    }}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 active:scale-95 text-white font-bold text-xs sm:text-sm shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle className="w-4 h-4 text-indigo-200" />
                    <span>J'ai fait cette mission ! ✨</span>
                  </button>

                  {/* Guardian Options Menu */}
                  {isGuardian && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onOpenCreateTask(task)}
                        className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                        title="Modifier la tâche"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteTask(task.id, task.title)}
                        className="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                        title="Supprimer la tâche"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
