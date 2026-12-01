/**
 * Browser + PWA Service Worker notification preferences and safe runtime dispatch.
 * Never throws when notifications are denied or unsupported by mobile browsers.
 */
import { detectTimeZone } from './schedule';

export interface NotificationPrefs {
  enabled: boolean;
  refillAlerts: boolean;
  expiryAlerts: boolean;
  expiryThresholdDays: number;
  timeZone: string;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

export interface NotificationSupport {
  permission: NotificationPermission | 'unsupported';
  hasServiceWorker: boolean;
  isStandalonePwa: boolean;
}

const prefKey = (uid?: string) => `mk:notif-prefs:${uid || 'anon'}`;

export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    enabled: true,
    refillAlerts: true,
    expiryAlerts: true,
    expiryThresholdDays: 30,
    timeZone: detectTimeZone() || 'Asia/Dhaka',
    quietHoursEnabled: false,
    quietStart: '22:00',
    quietEnd: '07:00',
  };
}

export function loadNotificationPrefs(uid?: string): NotificationPrefs {
  const base = defaultNotificationPrefs();
  try {
    const raw = localStorage.getItem(prefKey(uid));
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
      refillAlerts: typeof parsed.refillAlerts === 'boolean' ? parsed.refillAlerts : base.refillAlerts,
      expiryAlerts: typeof parsed.expiryAlerts === 'boolean' ? parsed.expiryAlerts : base.expiryAlerts,
      expiryThresholdDays:
        typeof parsed.expiryThresholdDays === 'number' && parsed.expiryThresholdDays >= 1
          ? parsed.expiryThresholdDays
          : base.expiryThresholdDays,
      timeZone: typeof parsed.timeZone === 'string' && parsed.timeZone ? parsed.timeZone : base.timeZone,
      quietHoursEnabled:
        typeof parsed.quietHoursEnabled === 'boolean' ? parsed.quietHoursEnabled : base.quietHoursEnabled,
      quietStart: typeof parsed.quietStart === 'string' && parsed.quietStart ? parsed.quietStart : base.quietStart,
      quietEnd: typeof parsed.quietEnd === 'string' && parsed.quietEnd ? parsed.quietEnd : base.quietEnd,
    };
  } catch {
    return base;
  }
}

export function saveNotificationPrefs(uid: string | undefined, prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(prefKey(uid), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function getNotificationSupport(): NotificationSupport {
  const hasNotif = typeof window !== 'undefined' && 'Notification' in window;
  const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  let isStandalone: boolean;
  try {
    isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((navigator as { standalone?: boolean }).standalone));
  } catch {
    isStandalone = false;
  }
  return {
    permission: hasNotif ? Notification.permission : 'unsupported',
    hasServiceWorker: hasSw,
    isStandalonePwa: isStandalone,
  };
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission ?? 'denied';
  }
}

export async function dispatchReminderNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  const notifTag = tag || `${title}:${body}`;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, { body, icon: '/favicon.svg', tag: notifTag });
      return true;
    }
  } catch {
    // fall through to window Notification
  }
  try {
    new Notification(title, { body, icon: '/favicon.svg', tag: notifTag });
    return true;
  } catch {
    return false;
  }
}

/**
 * Fires at most one browser/PWA expiry summary notification per user/day/alert counts
 * when enabled and granted, preventing duplicate popup spam on re-renders or tab switches.
 */
export async function dispatchExpiryAlertsOnce(
  uid: string,
  todayYmd: string,
  expiredCount: number,
  expiringCount: number,
  thresholdDays: number,
  prefs: Pick<NotificationPrefs, 'enabled' | 'expiryAlerts'>,
): Promise<boolean> {
  if (!prefs.enabled || !prefs.expiryAlerts || (expiredCount === 0 && expiringCount === 0)) return false;
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  const dedupeKey = `mk:expiry-notified:${uid}:${todayYmd}:${expiredCount}:${expiringCount}`;
  try {
    if (localStorage.getItem(dedupeKey)) return false;
  } catch {
    // ignore storage errors
  }

  const parts: string[] = [];
  if (expiredCount > 0) parts.push(`${expiredCount} expired`);
  if (expiringCount > 0) parts.push(`${expiringCount} expiring within ${thresholdDays} days`);
  const sent = await dispatchReminderNotification('MediExpiry Alert', parts.join(' · '), dedupeKey);
  if (sent) {
    try {
      localStorage.setItem(dedupeKey, '1');
    } catch {
      // ignore storage errors
    }
  }
  return sent;
}
