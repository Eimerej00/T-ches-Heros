import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  CalendarCheck,
  ShieldCheck,
  Gift,
  Trophy,
  Sparkles,
  Users,
  Plus,
  Clock,
  CloudOff,
  RefreshCw,
} from 'lucide-react';
import type { ChoreTask, FamilyMember, FamilyState } from './types.ts';
import { api } from './services/api.ts';
import { authService, type AuthState } from './services/auth.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { Header } from './components/Header.tsx';
import { TaskList } from './components/TaskList.tsx';
import { TodayScreen } from './components/TodayScreen.tsx';
import { notifyLocal, setAppBadgeCount } from './services/notifications.ts';
import { ValidationScreen } from './components/ValidationScreen.tsx';
import { RewardsShop } from './components/RewardsShop.tsx';
import { Leaderboard } from './components/Leaderboard.tsx';
import { FamilyMembersModal } from './components/FamilyMembersModal.tsx';
import { CreateTaskModal } from './components/CreateTaskModal.tsx';
import { SubmitTaskModal } from './components/SubmitTaskModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { PinModal } from './components/PinModal.tsx';
import { sounds } from './services/audio.ts';

type NavigationTab = 'aujourdhui' | 'corvees' | 'validation' | 'recompenses' | 'classement';

export default function App() {
  const [authState, setAuthState] = useState<AuthState>(authService.getState());
  const [state, setState] = useState<FamilyState | null>(api.getState());
  const [activeTab, setActiveTab] = useState<NavigationTab>('aujourdhui');
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);

  // Modals state
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [taskToEdit, setTaskToEdit] = useState<ChoreTask | null>(null);
  const [taskSubmitConfig, setTaskSubmitConfig] = useState<{
    task: ChoreTask;
    initialMemberId?: string;
    forceCoop?: boolean;
  } | null>(null);
  const [pendingGuardianMember, setPendingGuardianMember] = useState<FamilyMember | null>(null);

  // Sync state
  const [syncStatus, setSyncStatus] = useState(api.getSyncStatus());

  useEffect(() => {
    const unsubAuth = authService.subscribe((newAuthState) => {
      setAuthState(newAuthState);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsubscribe = api.subscribe((newState) => {
      setState(newState);
      setSyncStatus(api.getSyncStatus());

      // If active member not set or deleted, default to parent or first available
      const savedId = api.getActiveMemberId();
      if (savedId && newState.members.some((m) => m.id === savedId)) {
        setActiveMemberId(savedId);
      } else if (newState.members.length > 0) {
        const defaultMember = newState.members.find((m) => m.role === 'joueur') || newState.members[0];
        setActiveMemberId(defaultMember.id);
        api.setActiveMemberId(defaultMember.id);
      }
    });

    return () => unsubscribe();
  }, []);

  // Badge d'icône (missions en attente) et notifications locales
  const prevSubmissionsRef = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!state) return;
    const pending = state.submissions.filter((x) => x.status === 'en_attente');
    setAppBadgeCount(pending.length);
    const prev = prevSubmissionsRef.current;
    if (prev) {
      const me = state.members.find((m) => m.id === activeMemberId);
      pending
        .filter((x) => !prev.has(x.id))
        .forEach((x) => {
          if (me?.role === 'tuteur') {
            notifyLocal('Mission à valider', `${x.submittedByName} a déclaré « ${x.taskTitle} » (+${x.points} pts)`);
          }
        });
      state.submissions
        .filter((x) => x.status === 'validee' && prev.get(x.id) === 'en_attente')
        .forEach((x) => {
          const ids = x.participantIds?.length ? x.participantIds : [x.submittedBy];
          if (me && ids.includes(me.id)) {
            notifyLocal('Mission validée 🎉', `« ${x.taskTitle} » t'a rapporté ${x.pointsPerParticipant ?? x.points} pts`);
          }
        });
    }
    prevSubmissionsRef.current = new Map(state.submissions.map((x) => [x.id, x.status]));
  }, [state, activeMemberId]);

  const handleSelectActiveMember = (id: string) => {
    setActiveMemberId(id);
    api.setActiveMemberId(id);
  };

  const handleRequestSelectActiveMember = (id: string) => {
    if (!state) return;
    const target = state.members.find((m) => m.id === id);
    if (!target) return;

    if (activeMemberId === id) return;

    const currentMember = state.members.find((m) => m.id === activeMemberId) || activeMember;

    // Require PIN if target is a guardian (tuteur) AND (current is a child/joueur, or PIN required by settings)
    const isTargetGuardian = target.role === 'tuteur';
    const isCurrentGuardian = currentMember?.role === 'tuteur';
    const requiresPin = isTargetGuardian && (!isCurrentGuardian || state.settings?.requirePinForValidation);

    if (requiresPin) {
      setPendingGuardianMember(target);
    } else {
      handleSelectActiveMember(id);
    }
  };

  const handleOpenCreateTask = (task?: ChoreTask) => {
    setTaskToEdit(task || null);
    setIsCreateTaskOpen(true);
  };

  const handleOpenSubmitTask = (task: ChoreTask, initialMemberId?: string, forceCoop?: boolean) => {
    setTaskSubmitConfig({ task, initialMemberId, forceCoop });
  };

  // 1. Check Auth Loading
  if (authState.isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-900 text-white">
        <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-3xl shadow-lg animate-bounce mb-3">
          ⚡
        </div>
        <h1 className="text-xl font-bold">Tâches & Héros</h1>
        <p className="text-xs text-indigo-200 mt-2 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>Vérification de l'accès sécurisé...</span>
        </p>
      </div>
    );
  }

  // 2. Connexion Google obligatoire (le PIN ne sert qu'à basculer en mode tuteur)
  if (!authState.user) {
    return <AuthScreen authState={authState} />;
  }

  // 3. Family State loading
  if (!state) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 text-slate-700">
        <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-3xl shadow-lg animate-bounce mb-3">
          ⚡
        </div>
        <h1 className="text-xl font-bold text-slate-900">Tâches & Héros</h1>
        <p className="text-xs text-slate-500 mt-1">Connexion à la base familiale en cours...</p>
      </div>
    );
  }

  const activeMember = state.members.find((m) => m.id === activeMemberId) || state.members[0] || null;
  const pendingCount = state.submissions.filter((s) => s.status === 'en_attente').length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans pb-20 sm:pb-8">
      {/* Sync error banner (ex. compte Google non autorisé par les règles Firestore) */}
      {syncStatus.syncError && (
        <div className="bg-rose-600 text-white text-xs font-bold py-1.5 px-4 text-center flex items-center justify-center gap-2 shadow-xs">
          <span>{syncStatus.syncError}</span>
        </div>
      )}

      {/* Offline Toast Notification */}
      {!syncStatus.isOnline && (
        <div className="bg-amber-500 text-white text-xs font-bold py-1.5 px-4 text-center flex items-center justify-center gap-2 shadow-xs">
          <CloudOff className="w-3.5 h-3.5" />
          <span>Mode Hors-Ligne — Vos missions enregistrées seront synchronisées automatiquement dès le retour de votre connexion.</span>
        </div>
      )}

      {/* Main Header */}
      <Header
        state={state}
        activeMember={activeMember}
        onSelectActiveMember={handleRequestSelectActiveMember}
        onOpenMembersModal={() => setIsMembersModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        isOnline={syncStatus.isOnline}
        isSyncing={syncStatus.isSyncing}
        onManualRefresh={() => api.fetchState()}
      />

      {/* Hero Family Ribbon for quick glance */}
      <section className="bg-gradient-to-r from-indigo-700 via-indigo-600 to-purple-700 text-white shadow-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Active Player Card */}
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-2xl shadow-inner cursor-pointer hover:scale-105 transition"
              onClick={() => setIsMembersModalOpen(true)}
              title="Changer de profil"
            >
              {activeMember?.avatar || '🌟'}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-indigo-200 font-medium">Connecté(e) sur ce téléphone :</span>
                <span className="text-[10px] uppercase font-black px-1.5 py-0.5 rounded-md bg-white/20 text-white">
                  {activeMember?.role === 'tuteur' ? 'Tuteur 🛡️' : 'Joueur 🎮'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base sm:text-lg">{activeMember?.name || 'Famille'}</span>
                <span className="text-xs text-indigo-200">• Niv. {activeMember?.level} ({activeMember?.title})</span>
              </div>
            </div>
          </div>

          {/* Quick Points Card */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/20 flex items-center gap-2 shadow-inner">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <div className="text-left">
                <div className="text-[10px] text-indigo-200 leading-none">Points disponibles</div>
                <div className="text-sm font-black text-amber-300 leading-none mt-0.5">
                  {activeMember?.points || 0} pts
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Navigation Tabs */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 hidden sm:flex gap-2 pt-1 pb-2">
          <button
            onClick={() => {
              sounds.playPop();
              setActiveTab('aujourdhui');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'aujourdhui'
                ? 'bg-white text-indigo-900 shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <CalendarCheck className="w-4 h-4" />
            <span>Aujourd'hui</span>
          </button>

          <button
            onClick={() => {
              sounds.playPop();
              setActiveTab('corvees');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'corvees'
                ? 'bg-white text-indigo-900 shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            <span>Tâches & Missions</span>
          </button>

          <button
            onClick={() => {
              sounds.playPop();
              setActiveTab('validation');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 relative ${
              activeTab === 'validation'
                ? 'bg-white text-indigo-900 shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Validation Tuteur</span>
            {pendingCount > 0 && (
              <span className="w-5 h-5 rounded-full bg-rose-500 text-white text-[11px] font-black flex items-center justify-center animate-pulse">
                {pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              sounds.playPop();
              setActiveTab('recompenses');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'recompenses'
                ? 'bg-white text-indigo-900 shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Gift className="w-4 h-4" />
            <span>Boutique Cadeaux</span>
          </button>

          <button
            onClick={() => {
              sounds.playPop();
              setActiveTab('classement');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'classement'
                ? 'bg-white text-indigo-900 shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Classement & Niveaux</span>
          </button>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
        {activeTab === 'aujourdhui' && (
          <TodayScreen
            state={state}
            activeMember={activeMember}
            onOpenSubmitTask={handleOpenSubmitTask}
          />
        )}

        {activeTab === 'corvees' && (
          <TaskList
            state={state}
            activeMember={activeMember}
            onOpenCreateTask={handleOpenCreateTask}
            onOpenSubmitTask={handleOpenSubmitTask}
          />
        )}

        {activeTab === 'validation' && (
          <ValidationScreen
            state={state}
            activeMember={activeMember}
            onSelectActiveMember={handleRequestSelectActiveMember}
          />
        )}

        {activeTab === 'recompenses' && (
          <RewardsShop state={state} activeMember={activeMember} />
        )}

        {activeTab === 'classement' && (
          <Leaderboard state={state} activeMember={activeMember} />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (App-like feel on smartphones) */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-lg">
        <button
          onClick={() => {
            sounds.playPop();
            setActiveTab('aujourdhui');
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition ${
            activeTab === 'aujourdhui' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <CalendarCheck className="w-5 h-5 mb-0.5" />
          <span>Aujourd'hui</span>
        </button>

        <button
          onClick={() => {
            sounds.playPop();
            setActiveTab('corvees');
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition ${
            activeTab === 'corvees' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <CheckSquare className="w-5 h-5 mb-0.5" />
          <span>Missions</span>
        </button>

        <button
          onClick={() => {
            sounds.playPop();
            setActiveTab('validation');
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition relative ${
            activeTab === 'validation' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <div className="relative">
            <ShieldCheck className="w-5 h-5 mb-0.5" />
            {pendingCount > 0 && (
              <span className="absolute -top-1 -right-2.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center animate-bounce">
                {pendingCount}
              </span>
            )}
          </div>
          <span>Validation</span>
        </button>

        <button
          onClick={() => {
            sounds.playPop();
            setActiveTab('recompenses');
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition ${
            activeTab === 'recompenses' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <Gift className="w-5 h-5 mb-0.5" />
          <span>Boutique</span>
        </button>

        <button
          onClick={() => {
            sounds.playPop();
            setActiveTab('classement');
          }}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition ${
            activeTab === 'classement' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <Trophy className="w-5 h-5 mb-0.5" />
          <span>Héros</span>
        </button>
      </nav>

      {/* Modals */}
      <FamilyMembersModal
        isOpen={isMembersModalOpen}
        onClose={() => setIsMembersModalOpen(false)}
        members={state.members}
        activeMemberId={activeMemberId}
        onSelectActiveMember={handleRequestSelectActiveMember}
      />

      <CreateTaskModal
        isOpen={isCreateTaskOpen}
        onClose={() => {
          setIsCreateTaskOpen(false);
          setTaskToEdit(null);
        }}
        members={state.members}
        taskToEdit={taskToEdit}
        currentUserId={activeMember?.id || 'tuteur'}
      />

      <SubmitTaskModal
        isOpen={!!taskSubmitConfig}
        onClose={() => setTaskSubmitConfig(null)}
        task={taskSubmitConfig?.task || null}
        members={state.members}
        activeMemberId={activeMemberId}
        initialMemberId={taskSubmitConfig?.initialMemberId}
        initialCoop={taskSubmitConfig?.forceCoop}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        state={state}
      />

      <PinModal
        isOpen={!!pendingGuardianMember}
        targetMember={pendingGuardianMember}
        correctPin={state.settings.guardianPin || ''}
        onSuccess={() => {
          if (pendingGuardianMember) {
            handleSelectActiveMember(pendingGuardianMember.id);
            setPendingGuardianMember(null);
          }
        }}
        onClose={() => setPendingGuardianMember(null)}
      />
    </div>
  );
}
