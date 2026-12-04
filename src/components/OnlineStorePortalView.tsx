import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  ImagePlus,
  Images,
  Link2,
  Mail,
  PackageCheck,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  buildOrderMailtoUrl,
  dispatchOrderEmailAlert,
  fetchOrderAlertServerStatus,
  getPushPermission,
  playOrderAlertChime,
  requestPushPermission,
  sendNewOrderPushNotification,
  type OrderAlertServerStatus,
  type PushPermissionState,
} from '../lib/notifications';
import {
  deleteProduct,
  fulfillOnlineOrder,
  saveStorefrontAndSyncCatalog,
  saveStorefrontHeroSettings,
  saveStoreNotificationSettings,
  seedStarterSupermarketCatalog,
  syncAllInventoryToStorefrontBestEffort,
  updateOnlineOrderStatus,
  updateStorefrontCatalogItem,
  updateUserSecuritySettings,
} from '../lib/storeOperations';
import {
  buildPublicShopUrl,
  compressHeroImageFile,
  DEFAULT_BANK_TRANSFER_INSTRUCTIONS,
  HERO_PRESET_IMAGES,
  isLegacyOrDefaultBankInstructions,
  isSafeImageSrc,
  MAX_HERO_IMAGES,
  resolveHeroImages,
  resolveProductImage,
  STOREFRONT_HERO_IMAGE,
} from '../lib/storefrontMedia';
import { ProductFormModal, RestockModal } from './InventoryView';
import {
  formatCurrency,
  formatTimestamp,
  type Branch,
  type OnlineOrder,
  type OnlineOrderStatus,
  type Product,
  type Sale,
  type Store,
  type StorefrontConfig,
  type StorefrontProduct,
  type StoreNotificationSettings,
} from '../types';

interface OnlineStorePortalViewProps {
  store: Store;
  branches: Branch[];
  products: Product[];
  inventoryReady?: boolean;
  storefront: StorefrontConfig | null;
  onlineOrders: OnlineOrder[];
  notificationSettings?: StoreNotificationSettings | null;
  unseenOrderIds?: string[];
  onMarkOrdersSeen?: () => void;
  user: User;
  onOpenLivePreview: () => void;
  onOrderFulfilled: (sale: Sale, queuedOffline?: boolean) => void;
  onOfflineQueued?: () => void;
}

export const OnlineStorePortalView: React.FC<OnlineStorePortalViewProps> = ({
  store,
  branches,
  products,
  inventoryReady = true,
  storefront,
  onlineOrders,
  notificationSettings = null,
  unseenOrderIds = [],
  onMarkOrdersSeen,
  user,
  onOpenLivePreview,
  onOrderFulfilled,
  onOfflineQueued,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'hero' | 'builder'>('orders');
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'active' | 'fulfilled' | 'cancelled'>('all');
  const [catalogItems, setCatalogItems] = useState<StorefrontProduct[]>([]);

  const [storeName, setStoreName] = useState(storefront?.storeName || store.name);
  const [tagline, setTagline] = useState(storefront?.tagline || 'Fresh everyday groceries & retail');
  const [heroHeadline, setHeroHeadline] = useState(
    storefront?.heroHeadline || `Shop fresh everyday essentials from ${store.name}`
  );
  const [heroSubtitle, setHeroSubtitle] = useState(
    storefront?.heroSubtitle ||
      'Browse live branch stock online, order in seconds, and choose doorstep delivery or same-day store pickup.'
  );
  const [heroCtaText, setHeroCtaText] = useState(
    storefront?.heroCtaText || 'Browse Catalog'
  );
  const [heroImages, setHeroImages] = useState<string[]>(() => resolveHeroImages(storefront));
  const [heroImageUrlInput, setHeroImageUrlInput] = useState('');
  const [uploadingHeroImages, setUploadingHeroImages] = useState(false);
  const [savingHero, setSavingHero] = useState(false);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);

  const [deliveryFee, setDeliveryFee] = useState(String(storefront?.deliveryFee ?? 5));
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState(
    String(storefront?.freeDeliveryThreshold ?? 50)
  );
  const [pickupEnabled, setPickupEnabled] = useState(storefront?.pickupEnabled ?? true);
  const [deliveryEnabled, setDeliveryEnabled] = useState(storefront?.deliveryEnabled ?? true);
  const [bankTransferInstructions, setBankTransferInstructions] = useState(
    isLegacyOrDefaultBankInstructions(storefront?.bankTransferInstructions)
      ? DEFAULT_BANK_TRANSFER_INSTRUCTIONS
      : storefront!.bankTransferInstructions
  );
  const [isPublished, setIsPublished] = useState(storefront?.isPublished ?? true);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [restockingProduct, setRestockingProduct] = useState<Product | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [alertsConfigOpen, setAlertsConfigOpen] = useState(false);
  const [pushPerm, setPushPerm] = useState<PushPermissionState>(getPushPermission);
  const [serverAlertStatus, setServerAlertStatus] = useState<OrderAlertServerStatus | null>(null);
  const [adminAlertEmail, setAdminAlertEmail] = useState(
    notificationSettings?.adminAlertEmail || user.email || ''
  );
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(
    notificationSettings?.emailAlertsEnabled ?? true
  );
  const [pushAlertsEnabled, setPushAlertsEnabled] = useState(
    notificationSettings?.pushAlertsEnabled ?? true
  );
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState(
    notificationSettings?.soundAlertsEnabled ?? true
  );
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [emailOrderBusyId, setEmailOrderBusyId] = useState<string | null>(null);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const publicShopUrl = useMemo(() => buildPublicShopUrl(store.id), [store.id]);

  useEffect(() => {
    if (!storefront) return;
    setStoreName(storefront.storeName);
    setTagline(storefront.tagline);
    setHeroHeadline(storefront.heroHeadline);
    setHeroSubtitle(storefront.heroSubtitle);
    setHeroCtaText(storefront.heroCtaText || 'Browse Catalog');
    setHeroImages(resolveHeroImages(storefront));
    setDeliveryFee(String(storefront.deliveryFee));
    setFreeDeliveryThreshold(String(storefront.freeDeliveryThreshold));
    setPickupEnabled(storefront.pickupEnabled);
    setDeliveryEnabled(storefront.deliveryEnabled);
    setBankTransferInstructions(
      isLegacyOrDefaultBankInstructions(storefront.bankTransferInstructions)
        ? DEFAULT_BANK_TRANSFER_INSTRUCTIONS
        : storefront.bankTransferInstructions
    );
    setIsPublished(storefront.isPublished);
  }, [storefront]);

  useEffect(() => {
    if (notificationSettings) {
      setAdminAlertEmail(notificationSettings.adminAlertEmail || user.email || '');
      setEmailAlertsEnabled(notificationSettings.emailAlertsEnabled);
      setPushAlertsEnabled(notificationSettings.pushAlertsEnabled);
      setSoundAlertsEnabled(notificationSettings.soundAlertsEnabled);
    } else if (user.email) {
      setAdminAlertEmail((prev) => prev || user.email || '');
    }
  }, [notificationSettings, user.email]);

  useEffect(() => {
    void fetchOrderAlertServerStatus().then((status) => setServerAlertStatus(status));
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'storefronts', store.id, 'catalog'),
      where('storeId', '==', store.id),
      where('isActive', '==', true)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as StorefrontProduct)
          .filter((item) => item.isActive && item.stockQty > 0);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setCatalogItems(list);
      },
      () => setCatalogItems([])
    );
    return () => unsub();
  }, [store.id]);

  // Automatically ensure every in-stock inventory item is mirrored into the Online Store catalog
  useEffect(() => {
    if (!inventoryReady || branches.length === 0) return;
    void syncAllInventoryToStorefrontBestEffort(store, branches, products);
  }, [store, branches, products, inventoryReady]);

  const pendingOrdersCount = useMemo(
    () => onlineOrders.filter((o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready').length,
    [onlineOrders]
  );

  const filteredOrders = useMemo(() => {
    return onlineOrders.filter((o) => {
      if (orderFilter === 'pending') return o.status === 'pending';
      if (orderFilter === 'active') return o.status === 'preparing' || o.status === 'ready';
      if (orderFilter === 'fulfilled') return o.status === 'fulfilled';
      if (orderFilter === 'cancelled') return o.status === 'cancelled';
      return true;
    });
  }, [onlineOrders, orderFilter]);

  const handleSaveHero = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSavingHero(true);
    setSaveNotice(null);
    setActionError(null);
    const imagesToSave = heroImages.length > 0 ? heroImages : [STOREFRONT_HERO_IMAGE];

    try {
      await saveStorefrontHeroSettings(store, branches, storefront, {
        tagline: tagline.trim(),
        heroHeadline: heroHeadline.trim() || `Shop ${store.name} Online`,
        heroSubtitle: heroSubtitle.trim(),
        heroCtaText: heroCtaText.trim() || 'Browse Catalog',
        heroImages: imagesToSave,
      });
      setSaveNotice(
        `Saved hero section & ${imagesToSave.length} hero image${imagesToSave.length === 1 ? '' : 's'} to your live online storefront.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save hero section.');
    } finally {
      setSavingHero(false);
    }
  };

  const handleUploadHeroFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setActionError(null);
    setSaveNotice(null);

    const remainingSlots = MAX_HERO_IMAGES - heroImages.length;
    if (remainingSlots <= 0) {
      setActionError(`You can attach up to ${MAX_HERO_IMAGES} hero images. Remove one before adding another.`);
      return;
    }

    setUploadingHeroImages(true);
    try {
      const selectedFiles = Array.from(files).slice(0, remainingSlots);
      const uploaded: string[] = [];
      for (const file of selectedFiles) {
        const compressed = await compressHeroImageFile(file);
        uploaded.push(compressed);
      }
      setHeroImages((prev) => {
        const merged = [...prev];
        for (const img of uploaded) {
          if (!merged.includes(img) && merged.length < MAX_HERO_IMAGES) {
            merged.push(img);
          }
        }
        return merged;
      });
      setPreviewSlideIdx(heroImages.length);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process uploaded image.');
    } finally {
      setUploadingHeroImages(false);
    }
  };

  const handleAddHeroImageUrl = () => {
    const clean = heroImageUrlInput.trim();
    setActionError(null);
    if (!clean) return;
    if (heroImages.length >= MAX_HERO_IMAGES) {
      setActionError(`Maximum of ${MAX_HERO_IMAGES} hero images reached. Remove one first.`);
      return;
    }
    if (!isSafeImageSrc(clean)) {
      setActionError('Enter a valid https:// or http:// image URL.');
      return;
    }
    if (heroImages.includes(clean)) {
      setHeroImageUrlInput('');
      return;
    }
    setHeroImages((prev) => [...prev, clean]);
    setPreviewSlideIdx(heroImages.length);
    setHeroImageUrlInput('');
  };

  const handleTogglePresetImage = (url: string) => {
    setActionError(null);
    if (heroImages.includes(url)) {
      if (heroImages.length <= 1) {
        setActionError('Keep at least 1 hero image on the storefront.');
        return;
      }
      setHeroImages((prev) => prev.filter((item) => item !== url));
      setPreviewSlideIdx(0);
      return;
    }
    if (heroImages.length >= MAX_HERO_IMAGES) {
      setActionError(`Maximum of ${MAX_HERO_IMAGES} hero images reached. Remove one first.`);
      return;
    }
    setHeroImages((prev) => [...prev, url]);
    setPreviewSlideIdx(heroImages.length);
  };

  const handleMoveHeroImage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= heroImages.length) return;
    setHeroImages((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy;
    });
    setPreviewSlideIdx(target);
  };

  const handleRemoveHeroImage = (index: number) => {
    setActionError(null);
    setHeroImages((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : [STOREFRONT_HERO_IMAGE];
    });
    setPreviewSlideIdx(0);
  };

  const handleSaveAndSync = async (overridePublish?: boolean) => {
    setSaving(true);
    setSaveNotice(null);
    setActionError(null);
    const nextPublish = overridePublish !== undefined ? overridePublish : isPublished;
    if (overridePublish !== undefined) setIsPublished(overridePublish);

    try {
      await saveStorefrontAndSyncCatalog(store, branches, products, storefront, {
        storeName: storeName.trim() || store.name,
        tagline: tagline.trim(),
        heroHeadline: heroHeadline.trim() || `Shop ${store.name} Online`,
        heroSubtitle: heroSubtitle.trim(),
        heroCtaText: heroCtaText.trim() || 'Browse Catalog',
        heroImages: heroImages.length > 0 ? heroImages : [STOREFRONT_HERO_IMAGE],
        deliveryFee: parseFloat(deliveryFee) || 0,
        freeDeliveryThreshold: parseFloat(freeDeliveryThreshold) || 0,
        pickupEnabled: pickupEnabled || !deliveryEnabled,
        deliveryEnabled,
        bankTransferInstructions: bankTransferInstructions.trim(),
        featuredBranchId: 'all',
        isPublished: nextPublish,
      });
      setSaveNotice(
        `Saved storefront settings and synced ${products.filter((p) => p.isActive && p.stockQty > 0).length} in-stock items to your online shop.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save storefront settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicShopUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleStatusChange = async (
    order: OnlineOrder,
    nextStatus: Extract<OnlineOrderStatus, 'preparing' | 'ready' | 'cancelled'>
  ) => {
    setBusyOrderId(order.id);
    setActionError(null);
    try {
      await updateOnlineOrderStatus(store.id, order.id, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update order status.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleFulfillOrder = async (order: OnlineOrder) => {
    setBusyOrderId(order.id);
    setActionError(null);
    try {
      const { sale, queuedOffline } = await fulfillOnlineOrder(
        store,
        branches,
        products,
        order,
        user,
        onOfflineQueued
      );
      onOrderFulfilled(sale, queuedOffline);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to fulfill order.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleEnablePushAlerts = async () => {
    const res = await requestPushPermission();
    setPushPerm(res);
    if (res === 'granted') {
      setPushAlertsEnabled(true);
      await Promise.all([
        updateUserSecuritySettings(user.uid, { pushNotificationsEnabled: true }).catch(() => {}),
        saveStoreNotificationSettings(store, {
          adminAlertEmail: adminAlertEmail.trim() || user.email || '',
          emailAlertsEnabled,
          pushAlertsEnabled: true,
          soundAlertsEnabled,
        }).catch(() => {}),
      ]);
      setAlertNotice('Push notifications enabled for incoming online orders.');
    } else if (res === 'denied') {
      setAlertNotice('Browser notifications are blocked. Allow notifications for this site in your browser settings.');
    }
  };

  const handleSaveAlertSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAlerts(true);
    setAlertNotice(null);
    setActionError(null);
    try {
      await saveStoreNotificationSettings(store, {
        adminAlertEmail: adminAlertEmail.trim() || user.email || '',
        emailAlertsEnabled,
        pushAlertsEnabled,
        soundAlertsEnabled,
      });
      setAlertNotice('Saved admin email, push, and sound alert settings.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save alert settings.');
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleSendTestPush = async () => {
    const perm = pushPerm === 'granted' ? 'granted' : await requestPushPermission();
    setPushPerm(perm);
    if (soundAlertsEnabled) {
      playOrderAlertChime();
    }
    if (perm === 'granted') {
      await sendNewOrderPushNotification(
        {
          id: 'test_push',
          orderNumber: 'ORD-TEST',
          customerName: 'Sample Customer',
          customerPhone: '+234 806 665 7244',
          totalAmount: 42.5,
          itemCount: 3,
          fulfillmentType: 'delivery',
        },
        store.name,
        store.currency || '$'
      );
      setAlertNotice('Test push notification sent to your device.');
    } else {
      setAlertNotice('Please allow browser notifications when prompted to receive push alerts.');
    }
  };

  const handleSendTestEmail = async () => {
    const target = adminAlertEmail.trim() || user.email || '';
    if (!target) {
      setActionError('Enter an admin email address first.');
      return;
    }
    setSendingTestEmail(true);
    setAlertNotice(null);
    setActionError(null);
    try {
      const res = await dispatchOrderEmailAlert({
        mode: 'admin_test',
        storeId: store.id,
        storeName: store.name,
        currency: store.currency || '$',
        recipientEmail: target,
        user,
        order: {
          id: 'test_order',
          orderNumber: 'ORD-TEST',
          customerName: 'Test Customer',
          customerPhone: '+234 806 665 7244',
          customerEmail: target,
          fulfillmentType: 'delivery',
          branchName: branches[0]?.name || 'Main Branch',
          deliveryAddress: 'Test Order Notification Check',
          orderNote: 'Testing automatic email alerts from Admin Portal',
          paymentMethod: 'transfer',
          totalAmount: 25,
          items: [
            {
              productId: 'sample',
              branchId: branches[0]?.id || 'main',
              sku: 'TEST-01',
              name: 'Sample Store Item',
              unit: 'pcs',
              quantity: 1,
              unitPrice: 25,
              lineTotal: 25,
            },
          ],
        },
      });
      if (res.emailSent || res.webhookSent) {
        setAlertNotice(`Test email alert delivered to ${target}.`);
      } else {
        setActionError(
          res.error ||
            'Email delivery requires RESEND_API_KEY and ADMIN_ALERT_EMAIL set in your Vercel environment variables.'
        );
      }
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleEmailOrderCopy = async (order: OnlineOrder) => {
    const target = adminAlertEmail.trim() || user.email || '';
    setEmailOrderBusyId(order.id);
    setActionError(null);
    setAlertNotice(null);
    try {
      const res = await dispatchOrderEmailAlert({
        mode: 'admin_resend',
        storeId: store.id,
        storeName: store.name,
        currency: store.currency || '$',
        recipientEmail: target,
        user,
        order,
      });
      if (res.emailSent || res.webhookSent) {
        setAlertNotice(`Order ${order.orderNumber} emailed to ${target || 'admin'}.`);
      } else {
        setActionError(
          res.error ||
            'Automatic server email requires RESEND_API_KEY in Vercel. Use "Open in Email App" to send manually now.'
        );
      }
    } finally {
      setEmailOrderBusyId(null);
    }
  };

  const currency = store.currency || '$';

  return (
    <div className="space-y-6">
      {/* Top Storefront Status & Share Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Globe className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {storefront?.isPublished ? 'Online Storefront Live' : 'Online Storefront Ready to Publish'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{catalogItems.length} items online</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{pendingOrdersCount} active orders</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
            {publicShopUrl}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!storefront?.isPublished && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAndSync(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {saving ? 'Publishing...' : 'Publish & Sync All Items'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyUrl()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {copiedUrl ? 'Copied Link' : 'Copy Shop Link'}
          </button>

          <button
            type="button"
            onClick={async () => {
              if (!storefront) {
                await handleSaveAndSync(true);
              }
              onOpenLivePreview();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Preview Online Store
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {actionError}
        </div>
      )}

      {saveNotice && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          {saveNotice}
        </div>
      )}

      {/* Segmented Workspace Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'orders'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Online Orders ({onlineOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('hero')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'hero'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Images className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
          Hero Section &amp; Images ({heroImages.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('builder')}
          className={`px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'builder'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Storefront &amp; Catalog ({products.filter((p) => p.isActive && p.stockQty > 0).length})
        </button>
      </div>

      {subTab === 'orders' && (
        <div className="space-y-4">
          {/* Email & Push Notification Control Card */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Order Email &amp; Push Alerts
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        pushPerm === 'granted'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      Push: {pushPerm === 'granted' ? 'Active' : pushPerm === 'denied' ? 'Blocked' : 'Off'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        serverAlertStatus?.emailConfigured || serverAlertStatus?.webhookConfigured
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      Email API:{' '}
                      {serverAlertStatus?.emailConfigured
                        ? 'Configured'
                        : serverAlertStatus?.webhookConfigured
                          ? 'Webhook Ready'
                          : 'Needs Vercel Key'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Alert email: <strong className="text-slate-700 dark:text-slate-200">{adminAlertEmail || user.email}</strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {pushPerm !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => void handleEnablePushAlerts()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Enable Push Alerts
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSendTestPush()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Test Push
                </button>
                <button
                  type="button"
                  onClick={() => setAlertsConfigOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {alertsConfigOpen ? 'Hide Email Settings' : 'Configure Email & Alerts'}
                </button>
              </div>
            </div>

            {alertNotice && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                {alertNotice}
              </div>
            )}

            {alertsConfigOpen && (
              <form
                onSubmit={(e) => void handleSaveAlertSettings(e)}
                className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Admin Notification Email
                    </label>
                    <input
                      type="email"
                      required
                      value={adminAlertEmail}
                      onChange={(e) => setAdminAlertEmail(e.target.value)}
                      placeholder="owner@store.com"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={emailAlertsEnabled}
                        onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Email Alerts
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pushAlertsEnabled}
                        onChange={(e) => setPushAlertsEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Push Alerts
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={soundAlertsEnabled}
                        onChange={(e) => setSoundAlertsEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Sound Chime
                    </label>
                  </div>
                </div>

                {!serverAlertStatus?.emailConfigured && !serverAlertStatus?.webhookConfigured && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2 leading-relaxed">
                    To receive background emails when the Admin Portal is closed, add{' '}
                    <code className="font-mono font-semibold">RESEND_API_KEY</code> and{' '}
                    <code className="font-mono font-semibold">ADMIN_ALERT_EMAIL</code> ({adminAlertEmail || user.email}) in Vercel → Settings → Environment Variables and redeploy.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingAlerts}
                    className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingAlerts ? 'Saving...' : 'Save Alert Settings'}
                  </button>
                  <button
                    type="button"
                    disabled={sendingTestEmail}
                    onClick={() => void handleSendTestEmail()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {sendingTestEmail ? 'Sending Test...' : 'Send Test Email'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Orders' },
                  { id: 'pending', label: 'New / Pending' },
                  { id: 'active', label: 'Preparing & Ready' },
                  { id: 'fulfilled', label: 'Fulfilled' },
                  { id: 'cancelled', label: 'Cancelled' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    orderFilter === f.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {unseenOrderIds.length > 0 && onMarkOrdersSeen && (
              <button
                type="button"
                onClick={() => onMarkOrdersSeen()}
                className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Mark {unseenOrderIds.length} new order{unseenOrderIds.length === 1 ? '' : 's'} as seen
              </button>
            )}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No online orders yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Publish your online storefront and share your shop link. Customer orders placed
                online appear here instantly for fulfillment and receipt issuance.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const isBusy = busyOrderId === order.id;
                const isDone = order.status === 'fulfilled' || order.status === 'cancelled';
                const isUnseen = unseenOrderIds.includes(order.id);
                return (
                  <div
                    key={order.id}
                    className={`rounded-xl border bg-white dark:bg-slate-900 p-5 space-y-4 ${
                      isUnseen
                        ? 'border-emerald-400 dark:border-emerald-700 ring-1 ring-emerald-400/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {order.orderNumber}
                          </span>
                          {isUnseen && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wide">
                              New
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="capitalize font-semibold text-teal-700 dark:text-teal-400">
                            {order.status}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {formatTimestamp(order.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {order.customerName}{' '}
                          <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                            ({order.customerPhone}
                            {order.customerEmail ? ` · ${order.customerEmail}` : ''})
                          </span>
                        </p>
                      </div>

                      <div className="text-left md:text-right">
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatCurrency(order.totalAmount, currency)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {order.fulfillmentType === 'delivery' ? 'Delivery' : 'Store Pickup'} ·{' '}
                          {order.paymentMethod === 'cod'
                            ? 'Cash on Delivery'
                            : order.paymentMethod === 'transfer'
                              ? 'Bank Transfer'
                              : 'Pay at Pickup'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
                      <div className="md:col-span-7 space-y-1.5">
                        {order.items.map((line) => (
                          <div
                            key={`${line.productId}-${line.sku}`}
                            className="flex items-center justify-between text-slate-700 dark:text-slate-300"
                          >
                            <span>
                              <strong className="tabular-nums">{line.quantity}×</strong> {line.name}{' '}
                              <span className="text-slate-400">({line.sku})</span>
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatCurrency(line.lineTotal, currency)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="md:col-span-5 text-slate-600 dark:text-slate-400 space-y-1 border-t md:border-t-0 md:border-l border-slate-100 dark:border-slate-800 pt-3 md:pt-0 md:pl-4">
                        <p>
                          <strong className="text-slate-800 dark:text-slate-200">Branch:</strong>{' '}
                          {order.branchName}
                        </p>
                        <p>
                          <strong className="text-slate-800 dark:text-slate-200">Address:</strong>{' '}
                          {order.deliveryAddress}
                        </p>
                        {order.orderNote && (
                          <p>
                            <strong className="text-slate-800 dark:text-slate-200">Note:</strong>{' '}
                            {order.orderNote}
                          </p>
                        )}
                        {order.receiptNumber && (
                          <p className="font-mono text-emerald-700 dark:text-emerald-400">
                            Receipt: {order.receiptNumber}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {!isDone && order.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(order, 'preparing')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Start Preparing
                        </button>
                      )}
                      {!isDone && (order.status === 'pending' || order.status === 'preparing') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(order, 'ready')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Mark Ready
                        </button>
                      )}
                      {!isDone && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleFulfillOrder(order)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isBusy ? 'Processing...' : 'Fulfill & Issue Receipt'}
                        </button>
                      )}
                      {(serverAlertStatus?.emailConfigured || serverAlertStatus?.webhookConfigured) ? (
                        <button
                          type="button"
                          disabled={emailOrderBusyId === order.id}
                          onClick={() => void handleEmailOrderCopy(order)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {emailOrderBusyId === order.id ? 'Emailing...' : 'Email Alert Copy'}
                        </button>
                      ) : (
                        <a
                          href={buildOrderMailtoUrl(adminAlertEmail || user.email || '', order, store.name, currency)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Open in Email App
                        </a>
                      )}
                      {!isDone && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(order, 'cancelled')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer ml-auto"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'hero' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left: Hero Copy & Images Editor */}
          <form
            onSubmit={(e) => void handleSaveHero(e)}
            className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Edit Online Store Hero Section
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Customize the banner headline, subtitle, button label, and up to {MAX_HERO_IMAGES} hero images.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingHero || uploadingHeroImages}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {savingHero ? 'Saving Hero...' : 'Save Hero Section'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Top Tagline / Eyebrow
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Fresh everyday groceries & retail"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Button Label (CTA)
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={heroCtaText}
                  onChange={(e) => setHeroCtaText(e.target.value)}
                  placeholder="Browse Catalog"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hero Headline
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={heroHeadline}
                onChange={(e) => setHeroHeadline(e.target.value)}
                placeholder={`Shop fresh everyday essentials from ${store.name}`}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hero Subtitle
              </label>
              <textarea
                rows={2}
                maxLength={320}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder="Browse live branch stock online, order in seconds, and choose doorstep delivery or same-day store pickup."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Hero Images Manager */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Hero Images ({heroImages.length}/{MAX_HERO_IMAGES})
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Add 1 image for a static hero or multiple images for an automatic storefront slider.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingHeroImages ? 'Optimizing...' : 'Upload Image(s)'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingHeroImages || heroImages.length >= MAX_HERO_IMAGES}
                      onChange={(e) => {
                        void handleUploadHeroFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setHeroImages([STOREFRONT_HERO_IMAGE]);
                      setPreviewSlideIdx(0);
                    }}
                    title="Reset to default hero image"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Default
                  </button>
                </div>
              </div>

              {/* Paste external image URL */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="url"
                    value={heroImageUrlInput}
                    onChange={(e) => setHeroImageUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddHeroImageUrl();
                      }
                    }}
                    placeholder="Or paste image URL (https://...)"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  disabled={!heroImageUrlInput.trim() || heroImages.length >= MAX_HERO_IMAGES}
                  onClick={handleAddHeroImageUrl}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Add URL
                </button>
              </div>

              {/* Active Hero Images Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {heroImages.map((imgSrc, idx) => (
                  <div
                    key={`${idx}-${imgSrc.slice(0, 28)}`}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden flex flex-col"
                  >
                    <div
                      onClick={() => setPreviewSlideIdx(idx)}
                      className="relative aspect-[16/10] bg-slate-200 dark:bg-slate-800 cursor-pointer"
                    >
                      <img
                        src={imgSrc}
                        alt={`Hero slide ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 rounded-md bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {idx === 0 ? 'Primary Slide' : `Slide ${idx + 1}`}
                      </span>
                    </div>

                    <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveHeroImage(idx, -1)}
                          aria-label="Move slide left"
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === heroImages.length - 1}
                          onClick={() => handleMoveHeroImage(idx, 1)}
                          aria-label="Move slide right"
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveHeroImage(idx)}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Built-in Gallery Presets */}
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Quick-pick from built-in store gallery:
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {HERO_PRESET_IMAGES.map((preset) => {
                    const selected = heroImages.includes(preset.url);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleTogglePresetImage(preset.url)}
                        className={`group rounded-lg overflow-hidden border text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-teal-600 ring-2 ring-teal-600/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <div className="aspect-[16/10] bg-slate-100 dark:bg-slate-800 relative">
                          <img
                            src={preset.url}
                            alt={preset.label}
                            className="w-full h-full object-cover"
                          />
                          {selected && (
                            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-teal-600 text-white flex items-center justify-center text-[10px] font-bold">
                              ✓
                            </span>
                          )}
                        </div>
                        <p className="px-1.5 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 truncate bg-white dark:bg-slate-900">
                          {preset.label}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </form>

          {/* Right: Live Storefront Hero Preview */}
          <div className="xl:col-span-6 space-y-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Live Storefront Hero Preview
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Preview of how visitors see your hero section at the top of the online store.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveHero()}
                  disabled={savingHero || uploadingHeroImages}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  {savingHero ? 'Saving...' : 'Publish Changes'}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-6 space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <span>{tagline.trim() || 'Online Storefront'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{catalogItems.length} active items</span>
                  </div>

                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                    {heroHeadline.trim() || `Shop fresh everyday essentials from ${store.name}`}
                  </h2>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {heroSubtitle.trim() ||
                      'Order fresh stock directly from our branches with live inventory availability, store pickup, and doorstep delivery.'}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <span className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                      {heroCtaText.trim() || 'Browse Catalog'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {deliveryEnabled && Number(freeDeliveryThreshold) > 0
                        ? `Free delivery over ${formatCurrency(Number(freeDeliveryThreshold), currency)}`
                        : pickupEnabled
                          ? 'Same-day branch pickup available'
                          : 'Direct storefront ordering'}
                    </span>
                  </div>
                </div>

                <div className="md:col-span-6">
                  <div className="relative aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <img
                      src={heroImages[previewSlideIdx] || heroImages[0] || STOREFRONT_HERO_IMAGE}
                      alt="Hero section preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {heroImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSlideIdx((prev) => (prev - 1 + heroImages.length) % heroImages.length)
                          }
                          aria-label="Previous preview image"
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-slate-900 shadow flex items-center justify-center cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewSlideIdx((prev) => (prev + 1) % heroImages.length)}
                          aria-label="Next preview image"
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-slate-900 shadow flex items-center justify-center cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1">
                          {heroImages.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setPreviewSlideIdx(i)}
                              aria-label={`Select slide ${i + 1}`}
                              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                i === (previewSlideIdx >= heroImages.length ? 0 : previewSlideIdx)
                                  ? 'w-4 bg-white'
                                  : 'w-1.5 bg-white/60'
                              }`}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Storefront Configuration Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveAndSync();
            }}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Storefront Settings
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                Published Online
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Public Storefront Name
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tagline
              </label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hero Headline
              </label>
              <input
                type="text"
                required
                value={heroHeadline}
                onChange={(e) => setHeroHeadline(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Hero Subtitle
              </label>
              <textarea
                rows={2}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={heroImages[0] || STOREFRONT_HERO_IMAGE}
                  alt="Primary hero slide"
                  referrerPolicy="no-referrer"
                  className="w-14 h-9 rounded object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Hero Images ({heroImages.length})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    CTA: {heroCtaText || 'Browse Catalog'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('hero')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Edit Hero &amp; Images
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Delivery Fee ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Free Delivery Over ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={freeDeliveryThreshold}
                  onChange={(e) => setFreeDeliveryThreshold(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deliveryEnabled}
                  onChange={(e) => setDeliveryEnabled(e.target.checked)}
                />
                Local Delivery
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pickupEnabled}
                  onChange={(e) => setPickupEnabled(e.target.checked)}
                />
                Branch Pickup
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bank Transfer Instructions (Optional)
              </label>
              <input
                type="text"
                value={bankTransferInstructions}
                onChange={(e) => setBankTransferInstructions(e.target.value)}
                placeholder="Bank name, account number, account name"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
              {saving ? 'Syncing Catalog...' : 'Save & Sync All Inventory Items'}
            </button>
          </form>

          {/* Online Catalog & Inventory Synced List */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Synced Online Catalog &amp; Inventory ({catalogItems.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adding, editing, or restocking here automatically updates both Inventory and the Online Store.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddProductModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  Add Item
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveAndSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
                  Sync All Now
                </button>
              </div>
            </div>

            {catalogItems.length === 0 && products.filter((p) => p.isActive && p.stockQty > 0).length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center space-y-3">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {products.length > 0
                    ? 'All inventory items are currently out of stock (0 remaining).'
                    : 'No products in inventory or online store yet.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {products.length > 0
                    ? 'Only in-stock items are displayed on the Online Store and POS shelf. Add a new item or restock existing items in Items & Inventory.'
                    : 'Add your first item or load sample supermarket stock — it will automatically appear in Inventory, Admin, POS, and Online Store.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddProductModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    {products.length > 0 ? 'Add In-Stock Item' : 'Add First Item'}
                  </button>
                  {products.length === 0 && branches[0] && (
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={async () => {
                        setSeeding(true);
                        try {
                          await seedStarterSupermarketCatalog(store, branches[0], user);
                        } finally {
                          setSeeding(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {seeding ? 'Loading...' : 'Load Sample Catalog'}
                    </button>
                  )}
                </div>
              </div>
            ) : catalogItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Syncing {products.filter((p) => p.isActive && p.stockQty > 0).length} in-stock inventory items to your online catalog...
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {catalogItems.map((item) => {
                  const invProduct = productById.get(item.id);
                  return (
                    <div
                      key={item.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <img
                          src={resolveProductImage(item.category, item.name, item.imageUrl)}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-lg object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.category} · {item.branchName} ·{' '}
                            <span className="font-mono tabular-nums">
                              {item.stockQty} {item.unit}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mr-1">
                          {formatCurrency(item.sellingPrice, currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateStorefrontCatalogItem(store.id, item.id, {
                              featured: !item.featured,
                            })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                            item.featured
                              ? 'bg-teal-700/10 text-teal-700 dark:text-teal-400'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {item.featured ? 'Featured' : 'Standard'}
                        </button>
                        {invProduct && (
                          <>
                            <button
                              type="button"
                              onClick={() => setRestockingProduct(invProduct)}
                              title="Restock (updates Inventory & Online Store)"
                              className="p-1.5 rounded-md text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                            >
                              <ArrowDownToLine className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProduct(invProduct)}
                              title="Edit item (updates Inventory & Online Store)"
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteProduct(store.id, item.id)}
                          title="Delete from Inventory & Online Store"
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {(showAddProductModal || editingProduct) && (
        <ProductFormModal
          store={store}
          branches={branches}
          defaultBranchId={branches[0]?.id || ''}
          product={editingProduct}
          user={user}
          onClose={() => {
            setShowAddProductModal(false);
            setEditingProduct(null);
          }}
          onOfflineQueued={onOfflineQueued}
        />
      )}

      {restockingProduct && (
        <RestockModal
          store={store}
          branch={branchMap.get(restockingProduct.branchId) || branches[0]}
          product={restockingProduct}
          user={user}
          onClose={() => setRestockingProduct(null)}
          onOfflineQueued={onOfflineQueued}
        />
      )}
    </div>
  );
};
