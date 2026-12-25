/**
 * Notifications locales et badge d'icône PWA.
 * Sans serveur, pas de vrai Web Push : les notifications partent quand
 * l'app est ouverte ou en arrière-plan sur l'appareil, et le badge
 * d'icône affiche le nombre de missions en attente de validation.
 */

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function notifyLocal(title: string, body: string): void {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: 'pwa-192x192.png', tag: 'taches-heros' });
  } catch {
    // Certains navigateurs exigent le service worker : échec silencieux.
  }
}

export function setAppBadgeCount(count: number): void {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0) void nav.setAppBadge?.(count);
    else void nav.clearAppBadge?.();
  } catch {
    // Badge non pris en charge sur cet appareil.
  }
}
