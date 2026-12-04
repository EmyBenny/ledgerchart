import fs from 'fs';
import path from 'path';

export interface OrderAlertLineItem {
  name?: string;
  sku?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  lineTotal?: number;
}

export interface ApiRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RECENT_SENT_CACHE = new Map<string, number>();
const CACHE_TTL_MS = 60 * 60 * 1000;

function readLocalAppletConfig(): {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
} {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      return JSON.parse(raw) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
    }
  } catch {
    // Ignore missing/invalid local config file
  }
  return {};
}

function getFirebaseServerConfig() {
  const local = readLocalAppletConfig();
  return {
    apiKey:
      process.env.FIREBASE_API_KEY?.trim() ||
      process.env.VITE_FIREBASE_API_KEY?.trim() ||
      local.apiKey ||
      '',
    projectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      local.projectId ||
      '',
    databaseId:
      process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      local.firestoreDatabaseId ||
      '(default)',
  };
}

function clampText(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getHeader(req: ApiRequest, key: string): string {
  const raw = req.headers?.[key] ?? req.headers?.[key.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || '';
  return typeof raw === 'string' ? raw : '';
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function verifyFirebaseIdToken(
  idToken: string,
  apiKey: string
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  if (!idToken || !apiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: u.localId,
      email: u.email || '',
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

async function verifyPublishedStorefront(
  storeId: string,
  projectId: string,
  databaseId: string
): Promise<{ valid: boolean; storeName?: string }> {
  if (!projectId) return { valid: true };
  try {
    const encodedDb = encodeURIComponent(databaseId || '(default)');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodedDb}/documents/storefronts/${encodeURIComponent(storeId)}`;
    const resp = await fetch(url);
    if (!resp.ok) return { valid: false };
    const doc = (await resp.json()) as {
      fields?: {
        isPublished?: { booleanValue?: boolean };
        storeName?: { stringValue?: string };
      };
    };
    const published = Boolean(doc.fields?.isPublished?.booleanValue);
    return {
      valid: published,
      storeName: doc.fields?.storeName?.stringValue || undefined,
    };
  } catch {
    return { valid: false };
  }
}

function pruneSentCache() {
  const now = Date.now();
  for (const [k, ts] of RECENT_SENT_CACHE.entries()) {
    if (now - ts > CACHE_TTL_MS) {
      RECENT_SENT_CACHE.delete(k);
    }
  }
}

export async function handleOrderAlertRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  const resendApiKey = process.env.RESEND_API_KEY?.trim() || '';
  const resendFromEmail =
    process.env.RESEND_FROM_EMAIL?.trim() || 'LedgerCart Orders <onboarding@resend.dev>';
  const defaultAdminEmail = process.env.ADMIN_ALERT_EMAIL?.trim() || '';
  const webhookUrl = process.env.ORDER_ALERT_WEBHOOK_URL?.trim() || '';

  if (req.method === 'GET') {
    const emailConfigured = Boolean(resendApiKey);
    const webhookConfigured = Boolean(webhookUrl && isAllowedWebhookUrl(webhookUrl));
    res.status(200).json({
      emailConfigured,
      webhookConfigured,
      hasDefaultAdminEmail: Boolean(defaultAdminEmail && EMAIL_RE.test(defaultAdminEmail)),
      provider: emailConfigured ? 'resend' : webhookConfigured ? 'webhook' : 'none',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const mode = clampText(body.mode, 32) || 'checkout';
  const storeId = clampText(body.storeId, 128);
  const orderId = clampText(body.orderId, 128);
  const orderNumber = clampText(body.orderNumber, 64) || 'ORDER';

  if (!ID_RE.test(storeId) || (!ID_RE.test(orderId) && mode !== 'admin_test')) {
    res.status(400).json({ ok: false, error: 'Invalid storeId or orderId' });
    return;
  }

  const fbCfg = getFirebaseServerConfig();
  const authHeader = getHeader(req, 'authorization');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const authedUser = bearerToken
    ? await verifyFirebaseIdToken(bearerToken, fbCfg.apiKey)
    : null;

  if ((mode === 'admin_test' || mode === 'admin_resend') && !authedUser) {
    res.status(401).json({ ok: false, error: 'Authentication required' });
    return;
  }

  // Only allow recipientEmail override from an authenticated user; guest checkout strictly uses ADMIN_ALERT_EMAIL
  const requestedRecipient = authedUser ? clampText(body.recipientEmail, 254) : '';
  const targetEmail =
    (requestedRecipient && EMAIL_RE.test(requestedRecipient) ? requestedRecipient : '') ||
    (defaultAdminEmail && EMAIL_RE.test(defaultAdminEmail) ? defaultAdminEmail : '') ||
    (authedUser?.email && EMAIL_RE.test(authedUser.email) ? authedUser.email : '');

  if (mode === 'checkout') {
    const sfCheck = await verifyPublishedStorefront(storeId, fbCfg.projectId, fbCfg.databaseId);
    if (!sfCheck.valid) {
      res.status(403).json({ ok: false, error: 'Storefront is not published or unavailable' });
      return;
    }
  }

  pruneSentCache();
  const dedupeKey = `${storeId}:${orderId}:${targetEmail || 'webhook'}`;
  if (mode === 'checkout' && orderId && RECENT_SENT_CACHE.has(dedupeKey)) {
    res.status(200).json({ ok: true, deduplicated: true, emailSent: true });
    return;
  }

  const storeName = clampText(body.storeName, 120) || 'LedgerCart Store';
  const customerName = clampText(body.customerName, 120) || 'Store Customer';
  const customerPhone = clampText(body.customerPhone, 40) || 'N/A';
  const customerEmail = clampText(body.customerEmail, 254);
  const fulfillmentType = clampText(body.fulfillmentType, 24) === 'pickup' ? 'Store Pickup' : 'Delivery';
  const branchName = clampText(body.branchName, 120) || 'Main Branch';
  const deliveryAddress = clampText(body.deliveryAddress, 240) || 'N/A';
  const orderNote = clampText(body.orderNote, 240);
  const paymentMethodRaw = clampText(body.paymentMethod, 24);
  const paymentLabel =
    paymentMethodRaw === 'pickup_pay'
      ? 'Pay at Store Pickup'
      : paymentMethodRaw === 'cod'
        ? 'Cash on Delivery'
        : 'Bank Transfer (Zenith Bank · 1234567890 · Benny Access)';
  const currency = clampText(body.currency, 10) || '$';
  const rawTotal = Number(body.totalAmount);
  const totalAmount = Number.isFinite(rawTotal) && rawTotal >= 0 && rawTotal <= 10000000 ? rawTotal : 0;

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
  const items: Array<{ name: string; sku: string; qty: number; unit: string; lineTotal: number }> =
    rawItems.map((entry) => {
      const item = (entry && typeof entry === 'object' ? entry : {}) as OrderAlertLineItem;
      const qtyNum = Number(item.quantity);
      const lineNum = Number(item.lineTotal);
      return {
        name: clampText(item.name, 140) || 'Item',
        sku: clampText(item.sku, 64),
        qty: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
        unit: clampText(item.unit, 24) || 'pcs',
        lineTotal: Number.isFinite(lineNum) && lineNum >= 0 ? lineNum : 0,
      };
    });

  const formattedTotal = `${currency}${totalAmount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const subject =
    mode === 'admin_test'
      ? `[${storeName}] Test Order Email Alert`
      : `New Online Order ${orderNumber} (${formattedTotal}) — ${storeName}`;

  const itemsHtml =
    items.length > 0
      ? items
          .map(
            (i) =>
              `<tr>
                <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">${escapeHtml(String(i.qty))} × ${escapeHtml(i.name)}${i.sku ? ` <span style="color:#64748b;">(${escapeHtml(i.sku)})</span>` : ''}</td>
                <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;text-align:right;font-family:monospace;">${escapeHtml(currency)}${i.lineTotal.toFixed(2)}</td>
              </tr>`
          )
          .join('')
      : `<tr><td colspan="2" style="padding:8px 0;font-size:13px;color:#475569;">${
          mode === 'admin_test' ? 'Test notification check from Admin Portal' : 'Order items recorded in Admin Portal'
        }</td></tr>`;

  const html = `
    <div style="font-family:Inter,system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;">
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="background:#0f766e;color:#ffffff;padding:18px 22px;">
          <div style="font-size:12px;opacity:0.9;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(storeName)} · Admin Order Alert</div>
          <div style="font-size:20px;font-weight:700;margin-top:4px;">${escapeHtml(
            mode === 'admin_test' ? 'Test Order Notification' : `Order ${orderNumber} · ${formattedTotal}`
          )}</div>
        </div>
        <div style="padding:20px 22px;">
          <p style="margin:0 0 14px;font-size:13px;color:#334155;">
            <strong>Customer:</strong> ${escapeHtml(customerName)} (${escapeHtml(customerPhone)})${
              customerEmail ? ` · ${escapeHtml(customerEmail)}` : ''
            }<br/>
            <strong>Fulfillment:</strong> ${escapeHtml(fulfillmentType)} (${escapeHtml(branchName)})<br/>
            <strong>Destination:</strong> ${escapeHtml(deliveryAddress)}<br/>
            <strong>Payment:</strong> ${escapeHtml(paymentLabel)}
            ${orderNote ? `<br/><strong>Note:</strong> ${escapeHtml(orderNote)}` : ''}
          </p>
          <table style="width:100%;border-collapse:collapse;margin-top:10px;">
            <thead>
              <tr>
                <th style="text-align:left;font-size:11px;text-transform:uppercase;color:#64748b;padding-bottom:6px;border-bottom:2px solid #e2e8f0;">Items</th>
                <th style="text-align:right;font-size:11px;text-transform:uppercase;color:#64748b;padding-bottom:6px;border-bottom:2px solid #e2e8f0;">Amount</th>
              </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
          </table>
          <div style="margin-top:14px;padding-top:12px;border-top:2px solid #e2e8f0;display:flex;justify-content:space-between;font-size:15px;font-weight:700;">
            <span>Total</span>
            <span style="font-family:monospace;">${escapeHtml(formattedTotal)}</span>
          </div>
          <p style="margin:18px 0 0;font-size:12px;color:#64748b;">
            Sign in to your LedgerCart Admin Portal (/adminportal) to confirm payment and fulfill this order.
          </p>
        </div>
      </div>
    </div>
  `;

  let emailSent = false;
  let webhookSent = false;
  let emailError = '';

  if (resendApiKey && targetEmail) {
    try {
      const mailResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFromEmail,
          to: [targetEmail],
          subject,
          html,
        }),
      });
      if (mailResp.ok) {
        emailSent = true;
      } else {
        const errText = await mailResp.text().catch(() => '');
        emailError = `Email provider returned ${mailResp.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`;
      }
    } catch (err) {
      emailError = err instanceof Error ? err.message : 'Email request failed';
    }
  } else if (!resendApiKey) {
    emailError = 'RESEND_API_KEY is not configured on the server.';
  } else if (!targetEmail) {
    emailError = 'ADMIN_ALERT_EMAIL is not configured on the server.';
  }

  if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    try {
      const hookResp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: mode === 'admin_test' ? 'order.alert.test' : 'order.created',
          storeId,
          storeName,
          orderId,
          orderNumber,
          customerName,
          customerPhone,
          customerEmail,
          fulfillmentType,
          branchName,
          deliveryAddress,
          paymentMethod: paymentMethodRaw || 'transfer',
          totalAmount,
          currency,
          items,
        }),
      });
      webhookSent = hookResp.ok;
    } catch {
      webhookSent = false;
    }
  }

  if ((emailSent || webhookSent) && orderId) {
    RECENT_SENT_CACHE.set(dedupeKey, Date.now());
  }

  res.status(200).json({
    ok: emailSent || webhookSent,
    emailSent,
    webhookSent,
    recipientConfigured: Boolean(targetEmail),
    providerConfigured: Boolean(resendApiKey || webhookUrl),
    error: emailSent || webhookSent ? undefined : emailError,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleOrderAlertRequest(req, res);
}
