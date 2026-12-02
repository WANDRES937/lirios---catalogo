import type { Order } from '../types';
import { formatCurrency } from './format';

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg)
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export function playOrderNotificationSound(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 pleasant boutique chime

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.11;
      const duration = idx === notes.length - 1 ? 0.35 : 0.16;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return window.Notification?.permission || 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    await ensureNotificationServiceWorker();
    return await window.Notification.requestPermission();
  } catch {
    return getNotificationPermissionState();
  }
}

export async function showBrowserOrderNotification(order: Order, currency: string): Promise<void> {
  if (getNotificationPermissionState() !== 'granted') return;

  const itemsText = order.items.map((i) => `${i.qty}x ${i.name}`).join(', ');
  const channelLabel =
    order.paymentChannel === 'pse'
      ? 'Pago PSE en página (por verificar)'
      : order.paymentChannel === 'bre_b'
        ? 'Pago Bre-B en página (por verificar)'
        : 'Pedido WhatsApp';
  const title = `Nuevo pedido de Lirios · ${order.orderCode}`;
  const body = `${channelLabel} · ${order.customerName} (${formatCurrency(
    order.total,
    currency
  )}): ${itemsText}`;

  try {
    const reg = await ensureNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        icon: '/lirio-icon.jpg',
        badge: '/lirio-icon.jpg',
        tag: `lirios-order-${order.id}`,
        requireInteraction: true,
      });
      return;
    }
  } catch {
    // Fallback to Window Notification API below
  }

  try {
    const notification = new window.Notification(title, {
      body,
      icon: '/lirio-icon.jpg',
      tag: `lirios-order-${order.id}`,
      requireInteraction: true,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Some embedded frames disallow direct Notification constructor
  }
}
