import type { FamilyState } from '../types.ts';
import { INITIAL_STATE, applyLocalAction } from './defaultState.ts';
import { reconcileWithIncoming } from './reconcile.ts';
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
