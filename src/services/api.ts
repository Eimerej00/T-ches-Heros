import type { FamilyState } from '../types.ts';
import { INITIAL_STATE, applyLocalAction } from './defaultState.ts';
import { reconcileWithIncoming } from './reconcile.ts';
import { planArchive, archiveCutoff } from './archive.ts';
import { db, doc, onSnapshot, setDoc, getDoc } from './firebase.ts';
import { authService } from './auth.ts';

const LOCAL_STORAGE_KEY = 'taches_heros_state_v1';
const ACTIVE_MEMBER_KEY = 'taches_heros_active_member_id';
const FIRESTORE_FAMILY_DOC = 'main';
const FIRESTORE_HISTORY_DOC = 'main-history';

class ApiService {
  private state: FamilyState | null = null;
  private listeners: Set<(state: FamilyState) => void> = new Set();
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private syncError: string | null = null;
  private isFirestoreConnected: boolean = false;
  private firestoreUnsubscribe: (() => void) | null = null;
  // Anti-corruption : aucune écriture cloud tant qu'une lecture cloud
  // réussie n'a pas confirmé que le document familial existe.
  private hasCloudState: boolean = false;
  private lastCloudState: FamilyState | null = null;

  constructor() {
    this.loadLocalCache();
    this.setupNetworkListeners();
    this.setupAuthSync();
  }

  private isAuthorizedSession(): boolean {
    // Seule une session Google peut synchroniser : les règles Firestore
    // n'autorisent que les comptes de la famille. Le PIN ne déverrouille
    // que l'interface locale, il ne donne aucun accès à la base.
    return Boolean(authService.getState().user);
  }

  /**
   * Écrit l'état complet dans Firestore après avoir copié l'état cloud
   * précédent dans le document d'historique (filet de sécurité en cas
   * d'écrasement accidentel). Refuse d'écrire si aucune lecture cloud
   * réussie n'a eu lieu : on ne recrée jamais le document familial
   * depuis le cache local ou les données d'exemple.
   */
  private async writeCloudState(next: FamilyState, previous?: FamilyState | null): Promise<boolean> {
    if (!this.isAuthorizedSession()) return false;
    if (!this.hasCloudState) {
      this.syncError = 'Synchronisation en pause : lecture cloud non confirmée, aucune donnée écrasée.';
      this.notify();
      return false;
    }
    const familyRef = doc(db, 'families', FIRESTORE_FAMILY_DOC);
    const prev = previous ?? this.lastCloudState;
    if (prev && JSON.stringify(prev) !== JSON.stringify(next)) {
      const historyRef = doc(db, 'families', FIRESTORE_HISTORY_DOC);
      await setDoc(historyRef, {
        savedAt: Date.now(),
        state: JSON.parse(JSON.stringify(prev)),
      });
    }
    await setDoc(familyRef, JSON.parse(JSON.stringify(next)));
    this.lastCloudState = JSON.parse(JSON.stringify(next));
    return true;
  }

  private setupAuthSync() {
    if (typeof window === 'undefined') return;

    authService.subscribe((authState) => {
      const authorized = Boolean(authState.user);
      if (authorized) {
        if (!this.firestoreUnsubscribe) {
          this.initFirestoreSync();
        }
      } else {
        if (this.firestoreUnsubscribe) {
          this.firestoreUnsubscribe();
          this.firestoreUnsubscribe = null;
        }
        this.isFirestoreConnected = false;
      }
    });
  }

  private loadLocalCache() {
    let loadedState: FamilyState | null = null;
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        loadedState = JSON.parse(saved);
      }
    } catch {
      // Ignore
    }

    if (!loadedState) {
      loadedState = JSON.parse(JSON.stringify(INITIAL_STATE));
    }
    this.saveLocalCache(loadedState!);
  }

  private saveLocalCache(state: FamilyState) {
    this.state = state;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore
    }
    this.notify();
  }

  private initFirestoreSync() {
    if (typeof window === 'undefined') return;
    if (!this.isAuthorizedSession()) return;

    try {
      const familyRef = doc(db, 'families', FIRESTORE_FAMILY_DOC);

      // Listen to real-time changes across all family devices
      this.firestoreUnsubscribe = onSnapshot(
        familyRef,
        (snapshot) => {
          this.isFirestoreConnected = true;
          this.isOnline = true;
          this.syncError = null;

          if (snapshot.exists()) {
            const data = snapshot.data() as FamilyState;
            if (data && Array.isArray(data.members) && Array.isArray(data.tasks)) {
              this.hasCloudState = true;
              this.lastCloudState = JSON.parse(JSON.stringify(data));
              const { state: reconciled, needsCloudWriteback } = reconcileWithIncoming(this.state, data);
              this.saveLocalCache(reconciled);

              // If local had submissions that cloud was missing, push merged state back to cloud immediately
              if (needsCloudWriteback) {
                this.writeCloudState(reconciled, data).catch((err) => {
                  console.warn('Firestore writeback notice:', err);
                });
              }
            }
          } else {
            // Document absent : on ne le recrée JAMAIS automatiquement
            // depuis le cache ou les données d'exemple (risque d'écraser
            // l'historique familial). La restauration passe par l'import
            // explicite d'une sauvegarde dans les paramètres.
            this.hasCloudState = false;
            this.syncError = 'Document familial introuvable dans le cloud : aucune recréation automatique, importez une sauvegarde depuis les paramètres si besoin.';
            this.notify();
          }
        },
        (error) => {
          console.warn('Firestore real-time sync notice:', error.message);
          this.isFirestoreConnected = false;
          if ((error as { code?: string }).code === 'permission-denied') {
            this.syncError = "Ce compte Google n'est pas autorisé pour l'espace familial : aucune donnée synchronisée.";
            this.notify();
          }
        }
      );
    } catch (err) {
      console.warn('Could not initialize Firestore sync:', err);
    }
  }

  private setupNetworkListeners() {
    if (typeof window === 'undefined') return;

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.fetchState();
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.notify();
    });

    // Also sync on tab visibility change
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.fetchState();
      }
    });
  }

  public subscribe(cb: (state: FamilyState) => void): () => void {
    this.listeners.add(cb);
    if (this.state) {
      cb(this.state);
    }
    return () => this.listeners.delete(cb);
  }

  private notify() {
    if (this.state) {
      this.listeners.forEach((cb) => cb(this.state!));
    }
  }

  public getState(): FamilyState | null {
    return this.state;
  }

  public getSyncStatus(): { isOnline: boolean; isSyncing: boolean; syncError: string | null } {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      syncError: this.syncError,
    };
  }

  public async fetchState(): Promise<FamilyState | null> {
    if (this.isSyncing) return this.state;
    this.isSyncing = true;

    try {
      let fetchedState: FamilyState | null = null;

      // Synchronisation Firestore si session Google (l'écoute temps réel
      // onSnapshot fait le reste, pas de polling)
      if (this.isAuthorizedSession()) {
        try {
          const familyRef = doc(db, 'families', FIRESTORE_FAMILY_DOC);
          const snap = await getDoc(familyRef);
          if (snap.exists()) {
            const cloudData = snap.data() as FamilyState;
            if (cloudData && Array.isArray(cloudData.members)) {
              this.hasCloudState = true;
              this.lastCloudState = JSON.parse(JSON.stringify(cloudData));
              fetchedState = cloudData;
            }
          }
        } catch (e) {
          console.warn('Firestore fetch notice:', e);
        }
      }


      if (fetchedState) {
        const { state: reconciled, needsCloudWriteback } = reconcileWithIncoming(this.state, fetchedState);
        this.syncError = null;
        this.saveLocalCache(reconciled);

        if (needsCloudWriteback && this.isAuthorizedSession()) {
          try {
            await this.writeCloudState(reconciled);
          } catch {
            // Ignore
          }
        }

        return reconciled;
      }
    } catch (err: unknown) {
      this.syncError = (err as Error).message || 'Échec de synchronisation';
    } finally {
      this.isSyncing = false;
    }
    return this.state;
  }

  public async dispatchAction(type: string, payload: unknown): Promise<{ success: boolean; state?: FamilyState; error?: string }> {
    this.isSyncing = true;

    try {
      // 1. Calculate new state with local action reducer
      if (this.state) {
        const localResult = applyLocalAction(this.state, type, payload);
        if (!localResult.success) {
          return { success: false, error: localResult.error || 'Action impossible' };
        }

        // Reconcile and recalculate exact member scores
        const { state: updatedState } = reconcileWithIncoming(this.state, localResult.state);
        this.saveLocalCache(updatedState);

        // 2. Broadcast immediately and reliably to Firebase Firestore so all family devices receive update
        // (copie d'historique de l'état précédent incluse, écriture refusée
        // si aucune lecture cloud réussie n'a confirmé le document)
        if (this.isAuthorizedSession()) {
          try {
            await this.writeCloudState(updatedState);
          } catch (e) {
            console.warn('Firestore dispatch notice:', e);
          }
        }


        return { success: true, state: updatedState };
      }
    } finally {
      this.isSyncing = false;
    }

    return { success: false, error: 'État introuvable' };
  }

  public async getNetworkInfo(): Promise<{
    primaryUrl: string;
    familyCode: string;
    familyName: string;
  }> {
    const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
    const proto = typeof window !== 'undefined' ? window.location.protocol : 'http:';
    const currentFullUrl = typeof window !== 'undefined' ? window.location.href.split('#')[0] : `${proto}//${host}`;

    return {
      primaryUrl: currentFullUrl,
      familyCode: this.state?.settings.familyCode || 'TRIBU-42',
      familyName: this.state?.settings.familyName || 'La Famille',
    };
  }

  /** État courant, pour l'export de sauvegarde JSON depuis les paramètres. */
  public exportState(): FamilyState | null {
    return this.state ? JSON.parse(JSON.stringify(this.state)) : null;
  }

  /**
   * Restauration explicite d'une sauvegarde JSON (action volontaire dans
   * les paramètres). C'est la seule voie qui peut recréer le document
   * familial s'il a disparu du cloud. L'état cloud précédent est copié
   * dans l'historique avant remplacement quand il existe.
   */
  public async importState(imported: unknown): Promise<{ success: boolean; error?: string }> {
    const candidate = imported as FamilyState | null;
    if (
      !candidate ||
      !Array.isArray(candidate.members) ||
      !Array.isArray(candidate.tasks) ||
      !Array.isArray(candidate.submissions) ||
      !candidate.settings ||
      typeof candidate.settings !== 'object'
    ) {
      return { success: false, error: 'Fichier de sauvegarde invalide : structure familiale non reconnue.' };
    }
    const clean: FamilyState = {
      settings: candidate.settings,
      members: candidate.members,
      tasks: candidate.tasks,
      submissions: candidate.submissions,
      rewards: Array.isArray(candidate.rewards) ? candidate.rewards : [],
      rewardClaims: Array.isArray(candidate.rewardClaims) ? candidate.rewardClaims : [],
      lastUpdated: Date.now(),
      archivedSubmissionIds: Array.isArray(candidate.archivedSubmissionIds)
        ? candidate.archivedSubmissionIds
        : [],
      archives: Array.isArray(candidate.archives) ? candidate.archives : [],
    };
    if (this.isAuthorizedSession()) {
      try {
        if (this.hasCloudState && this.lastCloudState) {
          const historyRef = doc(db, 'families', FIRESTORE_HISTORY_DOC);
          await setDoc(historyRef, {
            savedAt: Date.now(),
            state: JSON.parse(JSON.stringify(this.lastCloudState)),
          });
        }
        const familyRef = doc(db, 'families', FIRESTORE_FAMILY_DOC);
        await setDoc(familyRef, JSON.parse(JSON.stringify(clean)));
        this.hasCloudState = true;
        this.lastCloudState = JSON.parse(JSON.stringify(clean));
      } catch (e) {
        return { success: false, error: `Écriture cloud refusée : ${(e as Error).message}` };
      }
    }
    this.saveLocalCache(clean);
    return { success: true };
  }

  /**
   * Archive les soumissions de plus de `days` jours dans des documents
   * mensuels families/archive-YYYY-MM, puis allège le document principal.
   * Déclenché manuellement depuis les paramètres, une fois tous les
   * appareils à jour. Les documents d'archive sont écrits et relus
   * (comptage vérifié) avant toute modification du document principal ;
   * en cas d'échec, rien n'est retiré de l'historique principal.
   */
  public async archiveOldSubmissions(
    days = 60
  ): Promise<{ success: boolean; archived?: number; error?: string }> {
    if (!this.isAuthorizedSession()) {
      return { success: false, error: 'Session Google requise pour archiver.' };
    }
    if (!this.hasCloudState || !this.state) {
      return { success: false, error: 'Lecture cloud non confirmée : archivage reporté.' };
    }
    const plan = planArchive(this.state, archiveCutoff(days));
    if (plan.archivedSubmissions === 0 && plan.archivedClaims === 0) {
      return { success: true, archived: 0 };
    }
    try {
      for (const chunk of plan.chunks) {
        const ref = doc(db, 'families', `archive-${chunk.month}`);
        const existing = await getDoc(ref);
        const prev = existing.exists()
          ? (existing.data() as { submissions?: unknown[]; rewardClaims?: unknown[] })
          : { submissions: [], rewardClaims: [] };
        const mergedSubs = new Map<string, unknown>();
        (prev.submissions || []).forEach((x) => mergedSubs.set((x as { id: string }).id, x));
        chunk.submissions.forEach((x) => mergedSubs.set(x.id, x));
        const mergedClaims = new Map<string, unknown>();
        (prev.rewardClaims || []).forEach((x) => mergedClaims.set((x as { id: string }).id, x));
        chunk.rewardClaims.forEach((x) => mergedClaims.set(x.id, x));
        await setDoc(ref, {
          month: chunk.month,
          archivedAt: Date.now(),
          submissions: Array.from(mergedSubs.values()),
          rewardClaims: Array.from(mergedClaims.values()),
        });
        const check = await getDoc(ref);
        const written = check.exists()
          ? ((check.data() as { submissions?: unknown[] }).submissions || []).length
          : 0;
        if (written !== mergedSubs.size) {
          return {
            success: false,
            error: `Vérification d'archive ${chunk.month} incohérente (${written}/${mergedSubs.size}) : document principal inchangé.`,
          };
        }
      }
    } catch (e) {
      return { success: false, error: `Écriture d'archive refusée : ${(e as Error).message}` };
    }
    const { state: reconciled } = reconcileWithIncoming(this.state, plan.newState);
    try {
      const written = await this.writeCloudState(reconciled);
      if (!written) {
        return { success: false, error: 'Écriture du document principal refusée : archives écrites mais rien retiré.' };
      }
    } catch (e) {
      return { success: false, error: `Écriture principale refusée : ${(e as Error).message}` };
    }
    this.saveLocalCache(reconciled);
    return { success: true, archived: plan.archivedSubmissions };
  }

  /** Export complet : état principal + soumissions des documents d'archive. */
  public async exportFullState(): Promise<FamilyState | null> {
    const base = this.exportState();
    if (!base) return null;
    if (!this.isAuthorizedSession() || !base.archives || base.archives.length === 0) return base;
    try {
      const byId = new Map(base.submissions.map((s) => [s.id, s]));
      const claimsById = new Map((base.rewardClaims || []).map((c) => [c.id, c]));
      for (const month of base.archives) {
        const snap = await getDoc(doc(db, 'families', `archive-${month}`));
        if (!snap.exists()) continue;
        const data = snap.data() as {
          submissions?: FamilyState['submissions'];
          rewardClaims?: FamilyState['rewardClaims'];
        };
        (data.submissions || []).forEach((s) => byId.set(s.id, s));
        (data.rewardClaims || []).forEach((c) => claimsById.set(c.id, c));
      }
      return {
        ...base,
        submissions: Array.from(byId.values()),
        rewardClaims: Array.from(claimsById.values()),
        // L'export contient tout : les soldes figés feraient double compte
        // si le fichier était réimporté tel quel.
        members: base.members.map((m) => ({
          ...m,
          baselineEarned: 0,
          baselineSpent: 0,
          baselineMissions: 0,
          baselineClaims: 0,
          baselineCoop: 0,
          baselineCategories: {},
        })),
        archivedSubmissionIds: [],
        archives: [],
      };
    } catch {
      return base;
    }
  }

  public getActiveMemberId(): string | null {
    try {
      return localStorage.getItem(ACTIVE_MEMBER_KEY);
    } catch {
      return null;
    }
  }

  public setActiveMemberId(id: string) {
    try {
      localStorage.setItem(ACTIVE_MEMBER_KEY, id);
    } catch {
      // Ignore
    }
  }
}

export const api = new ApiService();
