import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowDownToLine,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  PackageCheck,
  PackagePlus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  deleteProduct,
  fulfillOnlineOrder,
  saveStorefrontAndSyncCatalog,
  seedStarterSupermarketCatalog,
  syncAllInventoryToStorefrontBestEffort,
  updateOnlineOrderStatus,
  updateStorefrontCatalogItem,
} from '../lib/storeOperations';
import { buildPublicShopUrl, resolveProductImage } from '../lib/storefrontMedia';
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
} from '../types';

interface OnlineStorePortalViewProps {
  store: Store;
  branches: Branch[];
  products: Product[];
  inventoryReady?: boolean;
  storefront: StorefrontConfig | null;
  onlineOrders: OnlineOrder[];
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
  user,
  onOpenLivePreview,
  onOrderFulfilled,
  onOfflineQueued,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'builder'>('orders');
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
  const [deliveryFee, setDeliveryFee] = useState(String(storefront?.deliveryFee ?? 5));
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState(
    String(storefront?.freeDeliveryThreshold ?? 50)
  );
  const [pickupEnabled, setPickupEnabled] = useState(storefront?.pickupEnabled ?? true);
  const [deliveryEnabled, setDeliveryEnabled] = useState(storefront?.deliveryEnabled ?? true);
  const [bankTransferInstructions, setBankTransferInstructions] = useState(
    storefront?.bankTransferInstructions || ''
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

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const publicShopUrl = useMemo(() => buildPublicShopUrl(store.id), [store.id]);

  useEffect(() => {
    if (!storefront) return;
    setStoreName(storefront.storeName);
    setTagline(storefront.tagline);
    setHeroHeadline(storefront.heroHeadline);
    setHeroSubtitle(storefront.heroSubtitle);
    setDeliveryFee(String(storefront.deliveryFee));
    setFreeDeliveryThreshold(String(storefront.freeDeliveryThreshold));
    setPickupEnabled(storefront.pickupEnabled);
    setDeliveryEnabled(storefront.deliveryEnabled);
    setBankTransferInstructions(storefront.bankTransferInstructions);
    setIsPublished(storefront.isPublished);
  }, [storefront]);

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
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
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
                return (
                  <div
                    key={order.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {order.orderNumber}
                          </span>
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
                            ({order.customerPhone})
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

                    {!isDone && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        {order.status === 'pending' && (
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
                        {(order.status === 'pending' || order.status === 'preparing') && (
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
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleFulfillOrder(order)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isBusy ? 'Processing...' : 'Fulfill & Issue Receipt'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(order, 'cancelled')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer ml-auto"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
