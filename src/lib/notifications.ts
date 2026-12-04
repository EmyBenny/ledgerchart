import type { User } from 'firebase/auth';
import { formatCurrency, type OnlineOrder } from '../types';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface OrderAlertServerStatus {
  emailConfigured: boolean;
  webhookConfigured: boolean;
  hasDefaultAdminEmail: boolean;
  provider: 'resend' | 'webhook' | 'none';
}

export function getPushPermission(): PushPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestPushPermission(): Promise<PushPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  return await Notification.requestPermission();
}

export function playOrderAlertChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.25);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Browser autoplay policy may block audio before interaction
  }
}

export async function sendLowStockPushNotification(
  productName: string,
  branchName: string,
  remainingQty: number,
  unit: string,
  reorderLevel: number
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title =
    remainingQty === 0
      ? `Out of Stock: ${productName}`
      : `Low Stock Alert: ${productName}`;
  const body = `${branchName} has ${remainingQty} ${unit} remaining (reorder threshold: ${reorderLevel} ${unit}).`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `low-stock-${productName}-${branchName}`,
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
    });
  } catch {
    // Gracefully ignore notification errors in restricted browser contexts
  }
}

export async function sendNewOrderPushNotification(
  order: Pick<
    OnlineOrder,
    'id' | 'orderNumber' | 'customerName' | 'customerPhone' | 'totalAmount' | 'itemCount' | 'fulfillmentType'
  >,
  storeName: string,
  currency = '$'
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const title = `New Order ${order.orderNumber} · ${formatCurrency(order.totalAmount, currency)}`;
  const fulfillment = order.fulfillmentType === 'pickup' ? 'Store Pickup' : 'Delivery';
  const body = `${order.customerName} (${order.customerPhone}) ordered ${order.itemCount} item${
    order.itemCount === 1 ? '' : 's'
  } for ${fulfillment} at ${storeName}.`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `new-order-${order.id}`,
          data: { url: '/adminportal' },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `new-order-${order.id}`,
    });
    return true;
  } catch {
    return false;
  }
}

export function buildOrderMailtoUrl(
  adminEmail: string,
  order: OnlineOrder,
  storeName: string,
  currency = '$'
): string {
  const safeEmail = adminEmail.trim();
  const subject = `New Order ${order.orderNumber} (${formatCurrency(order.totalAmount, currency)}) — ${storeName}`;
  const itemsText = order.items
    .map((line) => `- ${line.quantity}x ${line.name} (${line.sku}): ${formatCurrency(line.lineTotal, currency)}`)
    .join('\n');
  const body = [
    `Store: ${storeName}`,
    `Order Number: ${order.orderNumber}`,
    `Status: ${order.status.toUpperCase()}`,
    `Customer: ${order.customerName} (${order.customerPhone})${order.customerEmail ? ` · ${order.customerEmail}` : ''}`,
    `Fulfillment: ${order.fulfillmentType === 'pickup' ? 'Store Pickup' : 'Delivery'} (${order.branchName})`,
    `Address: ${order.deliveryAddress}`,
    `Payment: ${order.paymentMethod === 'pickup_pay' ? 'Pay at Store Pickup' : 'Bank Transfer (Zenith Bank · 1234567890 · Benny Access)'}`,
    order.orderNote ? `Note: ${order.orderNote}` : '',
    '',
    'Items:',
    itemsText,
    '',
    `Total: ${formatCurrency(order.totalAmount, currency)}`,
  ]
    .filter(Boolean)
    .join('\n');

  return `mailto:${encodeURIComponent(safeEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function fetchOrderAlertServerStatus(): Promise<OrderAlertServerStatus> {
  try {
    const resp = await fetch('/api/order-alert', { method: 'GET' });
    if (!resp.ok) {
      return {
        emailConfigured: false,
        webhookConfigured: false,
        hasDefaultAdminEmail: false,
        provider: 'none',
      };
    }
    return (await resp.json()) as OrderAlertServerStatus;
  } catch {
    return {
      emailConfigured: false,
      webhookConfigured: false,
      hasDefaultAdminEmail: false,
      provider: 'none',
    };
  }
}

export async function dispatchOrderEmailAlert(params: {
  mode: 'checkout' | 'admin_resend' | 'admin_test';
  storeId: string;
  storeName: string;
  currency: string;
  order: Pick<
    OnlineOrder,
    | 'id'
    | 'orderNumber'
    | 'customerName'
    | 'customerPhone'
    | 'customerEmail'
    | 'fulfillmentType'
    | 'branchName'
    | 'deliveryAddress'
    | 'orderNote'
    | 'paymentMethod'
    | 'totalAmount'
    | 'items'
  >;
  recipientEmail?: string;
  user?: User | null;
}): Promise<{ ok: boolean; emailSent: boolean; webhookSent: boolean; error?: string }> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params.user) {
      const token = await params.user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    const resp = await fetch('/api/order-alert', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode: params.mode,
        storeId: params.storeId,
        storeName: params.storeName,
        currency: params.currency,
        orderId: params.order.id,
        orderNumber: params.order.orderNumber,
        customerName: params.order.customerName,
        customerPhone: params.order.customerPhone,
        customerEmail: params.order.customerEmail,
        fulfillmentType: params.order.fulfillmentType,
        branchName: params.order.branchName,
        deliveryAddress: params.order.deliveryAddress,
        orderNote: params.order.orderNote,
        paymentMethod: params.order.paymentMethod,
        totalAmount: params.order.totalAmount,
        items: params.order.items,
        recipientEmail: params.recipientEmail,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      emailSent?: boolean;
      webhookSent?: boolean;
      error?: string;
    };
    return {
      ok: Boolean(data.ok),
      emailSent: Boolean(data.emailSent),
      webhookSent: Boolean(data.webhookSent),
      error: data.error,
    };
  } catch (err) {
    return {
      ok: false,
      emailSent: false,
      webhookSent: false,
      error: err instanceof Error ? err.message : 'Network error sending alert',
    };
  }
}
