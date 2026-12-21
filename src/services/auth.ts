import {
  auth,
  googleProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from './firebase.ts';

// L'autorisation réelle est appliquée par les règles Firestore
// (comptes Google de la famille uniquement), jamais par le code client :
// aucun e-mail personnel ne doit figurer dans ce dépôt public.

export interface AuthState {
  user: User | null;
  isLoading: boolean;
  isSignedIn: boolean;
  isPinUnlocked: boolean;
  error: string | null;
  errorCode: string | null;
  unauthorizedDomain: string | null;
}

const PIN_STORAGE_KEY = 'taches_heros_parent_pin_unlocked';

class AuthService {
  private user: User | null = null;
  private isLoading: boolean = true;
  private isPinUnlocked: boolean = false;
  private listeners: Set<(state: AuthState) => void> = new Set();
  private lastError: string | null = null;
  private lastErrorCode: string | null = null;
  private unauthorizedDomain: string | null = null;

  constructor() {
    this.checkSavedPinUnlock();
    this.init();
  }

  private checkSavedPinUnlock() {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(PIN_STORAGE_KEY);
      if (saved === 'true') {
        this.isPinUnlocked = true;
      }
    } catch {
      // Ignore
    }
  }

  private init() {
    if (typeof window === 'undefined') return;

    onAuthStateChanged(
      auth,
      (user) => {
        this.user = user;
        this.isLoading = false;
        this.lastError = null;
        this.lastErrorCode = null;
        this.notify();
      },
      (error) => {
        console.error('Firebase Auth error:', error);
        this.isLoading = false;
        this.lastError = error.message;
        this.lastErrorCode = (error as { code?: string })?.code || null;
        this.notify();
      }
    );
  }

  public subscribe(callback: (state: AuthState) => void): () => void {
    this.listeners.add(callback);
    callback(this.getState());
    return () => {
      this.listeners.delete(callback);
    };
  }

  private notify() {
    const currentState = this.getState();
    this.listeners.forEach((cb) => cb(currentState));
  }

  public getState(): AuthState {
    const isSignedIn = Boolean(this.user);
    return {
      user: this.user,
      isLoading: this.isLoading,
      isSignedIn,
      isPinUnlocked: this.isPinUnlocked,
      error: this.lastError,
      errorCode: this.lastErrorCode,
      unauthorizedDomain: this.unauthorizedDomain,
    };
  }

  public unlockWithPin(enteredPin: string, correctPin?: string): boolean {
    // Aucun PIN par défaut : seul le PIN réglé dans les paramètres familiaux
    // (protégés par les règles Firestore) peut déverrouiller l'interface.
    if (enteredPin && correctPin && enteredPin.trim() === correctPin.trim()) {
      this.isPinUnlocked = true;
      this.lastError = null;
      this.lastErrorCode = null;
      try {
        localStorage.setItem(PIN_STORAGE_KEY, 'true');
      } catch {
        // Ignore
      }
      this.notify();
      return true;
    }
    return false;
  }

  public async loginWithGoogle(): Promise<{ success: boolean; error?: string; errorCode?: string }> {
    this.lastError = null;
    this.lastErrorCode = null;
    this.unauthorizedDomain = null;

    try {
      googleProvider.setCustomParameters({
        prompt: 'select_account',
      });
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;

      // Tout compte Google peut se connecter ; l'accès aux données
      // est refusé par les règles Firestore si le compte n'est pas
      // l'un des comptes de la famille.

      this.notify();
      return { success: true };
    } catch (err: unknown) {
      console.warn('Google sign-in error:', err);
      const errorObj = err as { code?: string; message?: string };
      const code = errorObj?.code || 'auth/unknown';
      let message = 'Erreur lors de la connexion avec Google.';

      if (code === 'auth/unauthorized-domain') {
        const domain = typeof window !== 'undefined' ? window.location.hostname : 'votre domaine';
        this.unauthorizedDomain = domain;
        message = `Le domaine "${domain}" n'est pas encore autorisé dans la console Firebase.`;
      } else if (code === 'auth/popup-closed-by-user') {
        message = 'La fenêtre de connexion a été fermée avant la finalisation.';
      } else if (code === 'auth/popup-blocked') {
        message = 'La fenêtre contextuelle a été bloquée par votre navigateur. Autorisez les popups pour vous connecter.';
      } else if (code === 'auth/network-request-failed') {
        message = 'Erreur réseau. Veuillez vérifier votre connexion internet.';
      } else if (errorObj?.message) {
        message = errorObj.message;
      }

      this.lastError = message;
      this.lastErrorCode = code;
      this.notify();
      return { success: false, error: message, errorCode: code };
    }
  }

  public async logout(): Promise<void> {
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Error during logout:', err);
    } finally {
      this.user = null;
      this.isPinUnlocked = false;
      this.lastError = null;
      this.lastErrorCode = null;
      this.unauthorizedDomain = null;
      try {
        localStorage.removeItem(PIN_STORAGE_KEY);
      } catch {
        // Ignore
      }
      this.notify();
    }
  }

}

export const authService = new AuthService();
