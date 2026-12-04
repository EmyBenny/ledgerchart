import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Landmark,
  MapPin,
  MessageCircle,
  Minus,
  Moon,
  Package,
  Plus,
  Search,
  Send,
  ShoppingBag,
  Store as StoreIcon,
  Sun,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { db, isUsingDefaultFirestoreDb } from '../lib/firebase';
import { submitOnlineOrder } from '../lib/storeOperations';
import {
  buildPublicShopUrl,
  buildWhatsAppChatUrl,
  DEFAULT_BANK_ACCOUNT,
  DEFAULT_BANK_TRANSFER_INSTRUCTIONS,
  isLegacyOrDefaultBankInstructions,
  resolveHeroImages,
  resolveProductImage,
  STORE_WHATSAPP_NUMBER_DISPLAY,
  STOREFRONT_HERO_IMAGE,
} from '../lib/storefrontMedia';
import {
  formatCurrency,
  type OnlineOrder,
  type OnlinePaymentMethod,
  type StorefrontConfig,
  type StorefrontProduct,
} from '../types';

interface CustomerStorefrontPageProps {
  storeId?: string | null;
  preferredStoreId?: string | null;
  isMerchantPreview?: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onGoToAdminPortal?: () => void;
  onGoToLedgerCartPortal?: () => void;
  onExitToApp?: () => void;
}

interface CatalogImageProps {
  src: string;
  alt: string;
  category: string;
  className?: string;
}

const CatalogImage: React.FC<CatalogImageProps> = ({
  src,
  alt,
  category,
  className = '',
}) => {
  const [errored, setErrored] = useState(false);

  if (errored || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 p-4 text-center ${className}`}
      >
        <Package className="w-8 h-8 mb-2 opacity-70" />
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 line-clamp-1">
          {category || 'Store Item'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
};

interface HeroMediaCarouselProps {
  images: string[];
  altPrefix: string;
}

const HeroMediaCarousel: React.FC<HeroMediaCarouselProps> = ({ images, altPrefix }) => {
  const safeImages = images.length > 0 ? images : [STOREFRONT_HERO_IMAGE];
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedSrcs, setFailedSrcs] = useState<Record<string, true>>({});

  useEffect(() => {
    setActiveIndex(0);
  }, [safeImages.length]);

  useEffect(() => {
    if (safeImages.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % safeImages.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [safeImages.length, paused]);

  const currentIdx = activeIndex >= safeImages.length ? 0 : activeIndex;
  const rawSrc = safeImages[currentIdx] || STOREFRONT_HERO_IMAGE;
  const displaySrc = failedSrcs[rawSrc] ? STOREFRONT_HERO_IMAGE : rawSrc;

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative aspect-[16/10] lg:aspect-auto lg:h-full min-h-[260px] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 group"
    >
      <img
        key={`${currentIdx}-${displaySrc.slice(0, 64)}`}
        src={displaySrc}
        alt={`${altPrefix} showcase ${currentIdx + 1}`}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrcs((prev) => ({ ...prev, [rawSrc]: true }))}
        className="w-full h-full object-cover transition-opacity duration-300"
      />

      {safeImages.length > 1 && (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 via-black/15 to-transparent" />

          <button
            type="button"
            onClick={() =>
              setActiveIndex((prev) => (prev - 1 + safeImages.length) % safeImages.length)
            }
            aria-label="Previous hero image"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 shadow-md flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-white cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev + 1) % safeImages.length)}
            aria-label="Next hero image"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 shadow-md flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-white cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
            {safeImages.map((img, idx) => (
              <button
                key={`${idx}-${img.slice(0, 24)}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`View hero image ${idx + 1}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === currentIdx
                    ? 'w-6 bg-white'
                    : 'w-2 bg-white/60 hover:bg-white/90'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export const CustomerStorefrontPage: React.FC<CustomerStorefrontPageProps> = ({
  storeId = null,
  preferredStoreId = null,
  isMerchantPreview = false,
  darkMode,
  onToggleDarkMode,
  onGoToAdminPortal,
  onGoToLedgerCartPortal,
  onExitToApp,
}) => {
  const [publishedStores, setPublishedStores] = useState<StorefrontConfig[]>([]);
  const [selectedPublicStoreId, setSelectedPublicStoreId] = useState<string>('');
  const [discoveryLoaded, setDiscoveryLoaded] = useState(Boolean(storeId));

  const [storefront, setStorefront] = useState<StorefrontConfig | null>(null);
  const [catalog, setCatalog] = useState<StorefrontProduct[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedBranchId, setSelectedBranchId] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState<StorefrontProduct | null>(null);
  const [modalQty, setModalQty] = useState(1);

  const [cart, setCart] = useState<{ item: StorefrontProduct; quantity: number }[]>([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [whatsAppChatOpen, setWhatsAppChatOpen] = useState(false);
  const [whatsAppMessage, setWhatsAppMessage] = useState('');

  // Checkout State
  const [fulfillmentType, setFulfillmentType] = useState<'delivery' | 'pickup'>('delivery');
  const [pickupBranchId, setPickupBranchId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OnlinePaymentMethod>('transfer');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<OnlineOrder | null>(null);

  // 1. Discover published storefronts automatically when landing on /
  useEffect(() => {
    if (storeId) {
      setPublishedStores([]);
      setDiscoveryLoaded(true);
      return;
    }

    setDiscoveryLoaded(false);
    const q = query(collection(db, 'storefronts'), where('isPublished', '==', true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StorefrontConfig);
        list.sort((a, b) => a.storeName.localeCompare(b.storeName));
        setPublishedStores(list);
        setLoadError(null);
        setDiscoveryLoaded(true);
      },
      (err) => {
        const msg = err.message || '';
        setPublishedStores([]);
        if (msg.includes('not-found') || msg.includes('offline') || isUsingDefaultFirestoreDb) {
          setLoadError(
            isUsingDefaultFirestoreDb
              ? 'Could not reach your Firestore database. Verify VITE_FIREBASE_FIRESTORE_DATABASE_ID is set to ai-studio-b20f2b0c-9bbe-4904-8c34-81547ff670a9 in Vercel and redeploy.'
              : `Could not load storefronts from Firestore: ${msg}`
          );
        } else {
          setLoadError(`Could not load storefronts: ${msg}`);
        }
        setDiscoveryLoaded(true);
      }
    );
    return () => unsub();
  }, [storeId]);

  const resolvedStoreId = useMemo(() => {
    if (storeId) return storeId;
    if (selectedPublicStoreId && publishedStores.some((s) => s.id === selectedPublicStoreId)) {
      return selectedPublicStoreId;
    }
    if (preferredStoreId && publishedStores.some((s) => s.id === preferredStoreId)) {
      return preferredStoreId;
    }
    return publishedStores[0]?.id || null;
  }, [storeId, selectedPublicStoreId, preferredStoreId, publishedStores]);

  // Sync cart from localStorage for the active store
  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedStoreId) {
      setCart([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`ledgercart_shop_bag_${resolvedStoreId}`);
      setCart(raw ? (JSON.parse(raw) as { item: StorefrontProduct; quantity: number }[]) : []);
    } catch {
      setCart([]);
    }
  }, [resolvedStoreId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedStoreId) return;
    try {
      localStorage.setItem(`ledgercart_shop_bag_${resolvedStoreId}`, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, resolvedStoreId]);

  // 2. Subscribe to the resolved storefront document & live catalog
  useEffect(() => {
    if (!discoveryLoaded) return;

    if (!resolvedStoreId) {
      setStorefront(null);
      setCatalog([]);
      setCatalogLoaded(true);
      setLoadError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setCatalogLoaded(false);
    setLoadError(null);

    const unsubStorefront = onSnapshot(
      doc(db, 'storefronts', resolvedStoreId),
      (snap) => {
        if (!snap.exists()) {
          setStorefront(null);
          setLoading(false);
          return;
        }
        setStorefront(snap.data() as StorefrontConfig);
        setLoading(false);
      },
      (err) => {
        setLoadError(
          err.message.includes('permission')
            ? 'This online storefront is not published yet.'
            : err.message
        );
        setLoading(false);
      }
    );

    const catalogQuery = query(
      collection(db, 'storefronts', resolvedStoreId, 'catalog'),
      where('storeId', '==', resolvedStoreId),
      where('isActive', '==', true)
    );
    const unsubCatalog = onSnapshot(
      catalogQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => d.data() as StorefrontProduct)
          .filter((item) => item.isActive && item.stockQty > 0);
        items.sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));
        setCatalog(items);
        setCatalogLoaded(true);
      },
      (err) => {
        setCatalog([]);
        setLoadError(
          isUsingDefaultFirestoreDb
            ? 'Could not load catalog because VITE_FIREBASE_FIRESTORE_DATABASE_ID is not set in your deployment environment variables.'
            : `Could not load online store catalog: ${err.message}`
        );
        setCatalogLoaded(true);
      }
    );

    return () => {
      unsubStorefront();
      unsubCatalog();
    };
  }, [discoveryLoaded, resolvedStoreId]);

  useEffect(() => {
    if (!catalogLoaded) return;
    const liveMap = new Map(catalog.map((p) => [p.id, p]));
    setCart((prev) => {
      let changed = false;
      const next: { item: StorefrontProduct; quantity: number }[] = [];
      for (const entry of prev) {
        const live = liveMap.get(entry.item.id);
        if (!live || live.stockQty <= 0) {
          changed = true;
          continue;
        }
        const clampedQty = Math.min(entry.quantity, live.stockQty);
        if (clampedQty !== entry.quantity || live.sellingPrice !== entry.item.sellingPrice || live.stockQty !== entry.item.stockQty) {
          changed = true;
        }
        next.push({ item: live, quantity: clampedQty });
      }
      return changed ? next : prev;
    });
    setSelectedProduct((prev) => {
      if (!prev) return null;
      const live = liveMap.get(prev.id);
      return live && live.stockQty > 0 ? live : null;
    });
  }, [catalog, catalogLoaded]);

  useEffect(() => {
    if (!storefront) return;
    if (!storefront.deliveryEnabled && storefront.pickupEnabled) {
      setFulfillmentType('pickup');
    } else if (storefront.deliveryEnabled && !storefront.pickupEnabled) {
      setFulfillmentType('delivery');
      setPaymentMethod('transfer');
    }
    if (!pickupBranchId && storefront.pickupBranches.length > 0) {
      setPickupBranchId(storefront.pickupBranches[0].id);
    }
  }, [storefront, pickupBranchId]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    catalog.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['All', ...Array.from(set).sort()];
  }, [catalog]);

  const branchOptions = useMemo(() => {
    const map = new Map<string, string>();
    catalog.forEach((p) => {
      if (p.branchId) map.set(p.branchId, p.branchName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (selectedBranchId !== 'all' && item.branchId !== selectedBranchId) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.branchName.toLowerCase().includes(q)
      );
    });
  }, [catalog, search, selectedCategory, selectedBranchId]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((c) => map.set(c.item.id, c.quantity));
    return map;
  }, [cart]);

  const bagCount = useMemo(() => cart.reduce((acc, c) => acc + c.quantity, 0), [cart]);
  const subtotal = useMemo(
    () => Number(cart.reduce((acc, c) => acc + c.item.sellingPrice * c.quantity, 0).toFixed(2)),
    [cart]
  );

  const qualifiesFreeDelivery = Boolean(
    storefront &&
      storefront.freeDeliveryThreshold > 0 &&
      subtotal >= storefront.freeDeliveryThreshold
  );
  const deliveryFee =
    storefront && fulfillmentType === 'delivery' && !qualifiesFreeDelivery && cart.length > 0
      ? storefront.deliveryFee
      : 0;
  const taxAmount = storefront
    ? Number(((subtotal * (storefront.taxRate || 0)) / 100).toFixed(2))
    : 0;
  const totalAmount = Number((subtotal + deliveryFee + taxAmount).toFixed(2));

  const addToBag = (product: StorefrontProduct, qtyToAdd = 1) => {
    if (product.stockQty <= 0) return;
    setConfirmedOrder(null);
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.stockQty, existing.quantity + qtyToAdd);
        return prev.map((c) => (c.item.id === product.id ? { ...c, item: product, quantity: nextQty } : c));
      }
      return [...prev, { item: product, quantity: Math.min(product.stockQty, qtyToAdd) }];
    });
  };

  const setBagQty = (productId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.item.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((c) =>
        c.item.id === productId
          ? { ...c, quantity: Math.min(c.item.stockQty || 999, nextQty) }
          : c
      )
    );
  };

  const handleCopyShopLink = async () => {
    if (!resolvedStoreId) return;
    const url = buildPublicShopUrl(resolvedStoreId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyAccountNumber = async () => {
    try {
      await navigator.clipboard.writeText(DEFAULT_BANK_ACCOUNT.accountNumber);
      setCopiedAccount(true);
      window.setTimeout(() => setCopiedAccount(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const usesDefaultBankAccount = isLegacyOrDefaultBankInstructions(
    storefront?.bankTransferInstructions
  );
  const effectiveBankInstructions = usesDefaultBankAccount
    ? DEFAULT_BANK_TRANSFER_INSTRUCTIONS
    : storefront!.bankTransferInstructions.trim();

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storefront || cart.length === 0) return;
    if (!customerName.trim() || customerPhone.trim().length < 4) {
      setCheckoutError('Please enter your full name and a valid phone number.');
      return;
    }
    if (fulfillmentType === 'delivery' && !deliveryAddress.trim()) {
      setCheckoutError('Please enter your delivery address.');
      return;
    }

    setSubmittingOrder(true);
    setCheckoutError(null);
    try {
      const selectedPickup =
        storefront.pickupBranches.find((b) => b.id === pickupBranchId) ||
        storefront.pickupBranches[0];
      const fallbackBranchId = selectedPickup?.id || cart[0].item.branchId;
      const fallbackBranchName = selectedPickup?.name || cart[0].item.branchName;

      const created = await submitOnlineOrder(storefront, cart, {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        fulfillmentType,
        branchId: fallbackBranchId,
        branchName: fallbackBranchName,
        deliveryAddress: deliveryAddress.trim(),
        orderNote: orderNote.trim(),
        paymentMethod: fulfillmentType === 'delivery' ? 'transfer' : paymentMethod,
      });

      setConfirmedOrder(created);
      setCart([]);
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : 'Could not place your order. Please try again.'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  const headerTitle = storefront?.storeName || 'LedgerCart Online Store';
  const showPublishedStore = Boolean(storefront && (storefront.isPublished || isMerchantPreview) && !loadError);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Slim Merchant Preview Bar (when previewing draft from Admin Portal) */}
      {isMerchantPreview && resolvedStoreId && (
        <div className="bg-slate-900 text-white px-4 sm:px-6 h-9 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitToApp || onGoToAdminPortal}
              className="inline-flex items-center gap-1.5 font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Admin Portal
            </button>
            <span className="hidden sm:inline text-slate-400" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-slate-300 truncate">
              {storefront?.isPublished ? 'Live Customer Storefront' : 'Draft Preview (Visible to staff only)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyShopLink()}
            className="inline-flex items-center gap-1.5 text-teal-300 hover:text-teal-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {copiedLink ? 'Link Copied' : 'Copy Shop Link'}
          </button>
        </div>
      )}

      {/* Top Bar: Brand + Store Nav + Portal Redirect Buttons + Bag */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="#top"
              className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate"
            >
              {headerTitle}
            </a>

            {!storeId && publishedStores.length > 1 && (
              <select
                value={resolvedStoreId || ''}
                onChange={(e) => setSelectedPublicStoreId(e.target.value)}
                aria-label="Select store"
                className="hidden sm:block rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {publishedStores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.storeName}
                  </option>
                ))}
              </select>
            )}
          </div>

          {showPublishedStore && (
            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
              <a
                href="#catalog"
                className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Shop All
              </a>
              <a
                href="#categories"
                className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Categories
              </a>
              <a
                href="#locations"
                className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Locations
              </a>
              <a
                href="#fulfillment"
                className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Delivery
              </a>
            </nav>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {showPublishedStore && (
              <button
                type="button"
                onClick={() => setBagOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span className="tabular-nums">Bag ({bagCount})</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {loading ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-center space-y-3">
            <div className="w-10 h-10 rounded-full border-2 border-teal-700 border-t-transparent animate-spin mx-auto" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              Loading online store catalog...
            </p>
          </div>
        </main>
      ) : !showPublishedStore ? (
        <main id="top" className="flex-1">
          <section className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-6 space-y-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Online Storefront
                </p>

                <h1
                  className="font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.12] max-w-xl"
                  style={{ fontSize: 'clamp(2rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
                >
                  {loadError
                    ? 'Storefront catalog is currently offline'
                    : storefront
                      ? `${storefront.storeName} is opening soon`
                      : 'Fresh retail goods, synced directly from store shelves'}
                </h1>

                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
                  {loadError ||
                    'Our online store is getting stocked. Check back shortly to browse live branch inventory and place orders for delivery or pickup.'}
                </p>
              </div>

              <div className="lg:col-span-6">
                <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={STOREFRONT_HERO_IMAGE}
                    alt="Modern retail storefront shelves"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </section>
        </main>
      ) : (
        <main id="top" className="flex-1">
          {/* Section 1: Editorial Split Hero */}
          <section className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span>{storefront!.tagline || 'Online Storefront'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{catalog.length} active items</span>
                  {storefront!.pickupBranches.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{storefront!.pickupBranches.length} branch locations</span>
                    </>
                  )}
                </div>

                <h1
                  className="font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.12] max-w-xl"
                  style={{ fontSize: 'clamp(2rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
                >
                  {storefront!.heroHeadline}
                </h1>

                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
                  {storefront!.heroSubtitle ||
                    'Order fresh stock directly from our branches with live inventory availability, store pickup, and doorstep delivery.'}
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <a
                    href="#catalog"
                    className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {storefront!.heroCtaText?.trim() || 'Browse Catalog'}
                  </a>
                  <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    {storefront!.deliveryEnabled && storefront!.freeDeliveryThreshold > 0
                      ? `Free delivery over ${formatCurrency(storefront!.freeDeliveryThreshold, storefront!.currency || '$')}`
                      : storefront!.pickupEnabled
                        ? 'Same-day branch pickup available'
                        : 'Direct storefront ordering'}
                  </span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <HeroMediaCarousel
                  images={resolveHeroImages(storefront)}
                  altPrefix={storefront!.storeName}
                />
              </div>
            </div>
          </section>

          {/* Section 2: Search, Categories & Featured Product Grid */}
          <section id="catalog" className="max-w-[1280px] mx-auto px-4 sm:px-8 py-10 lg:py-14 space-y-8">
            <div id="categories" className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {categories.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-teal-700 dark:text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {branchOptions.length > 1 && (
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    aria-label="Filter by store branch"
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <option value="all">All Locations</option>
                    {branchOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}

                <div className="relative min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search items or SKU..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                  />
                </div>
              </div>
            </div>

            {filteredCatalog.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 sm:p-12 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {catalog.length === 0 ? 'No in-stock items available right now' : 'No matching products found'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                  {catalog.length === 0
                    ? 'Store inventory updates automatically as items are stocked. Please check back shortly.'
                    : 'Try clearing your search or switching category filters.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
                {filteredCatalog.map((item) => {
                  const inBagQty = cartQtyMap.get(item.id) || 0;
                  const outOfStock = item.stockQty <= 0;
                  const imgSrc = resolveProductImage(item.category, item.name, item.imageUrl);
                  const currency = storefront!.currency || '$';

                  return (
                    <article
                      key={item.id}
                      className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProduct(item);
                          setModalQty(1);
                        }}
                        className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden cursor-pointer text-left"
                      >
                        <CatalogImage
                          src={imgSrc}
                          alt={item.name}
                          category={item.category}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </button>

                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            <span className="truncate">{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                outOfStock
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {outOfStock ? 'Out of stock' : `${item.stockQty} ${item.unit} available`}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedProduct(item);
                              setModalQty(1);
                            }}
                            className="block text-left text-base font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer"
                          >
                            {item.name}
                          </button>

                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {item.branchName}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="tabular-nums">
                            <span className="text-base font-bold text-slate-900 dark:text-slate-100">
                              {formatCurrency(item.sellingPrice, currency)}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {' '}
                              / {item.unit}
                            </span>
                          </div>

                          {inBagQty > 0 ? (
                            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                              <button
                                type="button"
                                onClick={() => setBagQty(item.id, inBagQty - 1)}
                                aria-label={`Decrease ${item.name} quantity`}
                                className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2.5 text-xs font-semibold tabular-nums">
                                {inBagQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => setBagQty(item.id, inBagQty + 1)}
                                disabled={inBagQty >= item.stockQty}
                                aria-label={`Increase ${item.name} quantity`}
                                className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={outOfStock}
                              onClick={() => addToBag(item, 1)}
                              className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {outOfStock ? 'Sold Out' : 'Add to Bag'}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 3: Store Locations & Fulfillment Terms */}
          <section
            id="locations"
            className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <div
              id="fulfillment"
              className="max-w-[1280px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-3 gap-8"
            >
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pickup Branches
                </h2>
                {storefront!.pickupBranches.length > 0 ? (
                  <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                    {storefront!.pickupBranches.map((b) => (
                      <li key={b.id} className="flex items-start gap-2">
                        <MapPin className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-slate-800 dark:text-slate-200">{b.name}</strong>
                          {b.address ? ` — ${b.address}` : ''}
                          {b.phone ? ` (${b.phone})` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Direct order fulfillment from our active store inventory.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Delivery &amp; Pickup Terms
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {storefront!.deliveryEnabled
                    ? `Local delivery fee is ${formatCurrency(storefront!.deliveryFee, storefront!.currency || '$')}${
                        storefront!.freeDeliveryThreshold > 0
                          ? `, or free on orders of ${formatCurrency(storefront!.freeDeliveryThreshold, storefront!.currency || '$')} or more.`
                          : '.'
                      }`
                    : 'In-store pickup only.'}{' '}
                  {storefront!.pickupEnabled
                    ? 'Order online and collect your items packed and ready at your chosen branch.'
                    : ''}
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Bank Transfer &amp; Proof of Payment
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Pay via bank transfer to {DEFAULT_BANK_ACCOUNT.bankName} (
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {DEFAULT_BANK_ACCOUNT.accountNumber}
                  </span>{' '}
                  · {DEFAULT_BANK_ACCOUNT.accountName}). Company account details are shown immediately once you place your order — send your payment receipt on WhatsApp ({STORE_WHATSAPP_NUMBER_DISPLAY}).
                </p>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>
            © {new Date().getFullYear()} {headerTitle}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </div>
      </footer>

      {/* Product Detail Modal */}
      {selectedProduct && storefront && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden grid grid-cols-1 md:grid-cols-2">
            <div className="aspect-[4/3] md:aspect-auto md:h-full bg-slate-100 dark:bg-slate-800">
              <CatalogImage
                src={resolveProductImage(selectedProduct.category, selectedProduct.name, selectedProduct.imageUrl)}
                alt={selectedProduct.name}
                category={selectedProduct.category}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-6 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {selectedProduct.category} · {selectedProduct.sku}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(null)}
                    aria-label="Close product details"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {selectedProduct.name}
                </h2>

                <div className="text-xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                  {formatCurrency(selectedProduct.sellingPrice, storefront.currency || '$')}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    {' '}
                    / {selectedProduct.unit}
                  </span>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedProduct.description ||
                    `Freshly stocked at ${selectedProduct.branchName} and ready for immediate delivery or store pickup.`}
                </p>

                <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    Location: <strong className="text-slate-700 dark:text-slate-200">{selectedProduct.branchName}</strong>
                  </div>
                  <div>
                    Availability:{' '}
                    <strong
                      className={
                        selectedProduct.stockQty > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {selectedProduct.stockQty > 0
                        ? `${selectedProduct.stockQty} ${selectedProduct.unit} in stock`
                        : 'Currently out of stock'}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-slate-600 dark:text-slate-300 cursor-pointer"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-3 text-sm font-semibold tabular-nums">{modalQty}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setModalQty((q) => Math.min(Math.max(1, selectedProduct.stockQty), q + 1))
                    }
                    className="p-2.5 text-slate-600 dark:text-slate-300 cursor-pointer"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={selectedProduct.stockQty <= 0}
                  onClick={() => {
                    addToBag(selectedProduct, modalQty);
                    setSelectedProduct(null);
                    setBagOpen(true);
                  }}
                  className="flex-1 rounded-lg bg-teal-700 py-2.5 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 cursor-pointer"
                >
                  {selectedProduct.stockQty > 0 ? 'Add to Bag' : 'Out of Stock'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Shopping Bag & Checkout Drawer */}
      {bagOpen && storefront && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {confirmedOrder ? 'Order Confirmation' : `Your Bag (${bagCount})`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                aria-label="Close bag"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmedOrder ? (
              <div className="p-6 flex-1 overflow-y-auto space-y-5">
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    Order {confirmedOrder.orderNumber} Placed
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Thank you, {confirmedOrder.customerName}. Please transfer{' '}
                    <strong className="font-mono text-slate-900 dark:text-slate-100">
                      {formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}
                    </strong>{' '}
                    to the company bank account below to complete your{' '}
                    {confirmedOrder.fulfillmentType === 'delivery' ? 'delivery' : 'store pickup'} order.
                  </p>
                </div>

                {confirmedOrder.paymentMethod !== 'pickup_pay' && (
                  <div className="rounded-xl border-2 border-teal-500/40 dark:border-teal-700/60 bg-teal-50/80 dark:bg-teal-950/40 p-4 text-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                        <Landmark className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                        Company Account Details
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyAccountNumber()}
                        className="inline-flex items-center gap-1 rounded-md border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-900/40 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedAccount ? 'Copied!' : 'Copy Account No.'}
                      </button>
                    </div>

                    {usesDefaultBankAccount ? (
                      <div className="grid grid-cols-1 gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                        <div className="flex justify-between gap-2 items-center">
                          <span className="text-slate-500 dark:text-slate-400">Account Number</span>
                          <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 select-all">
                            {DEFAULT_BANK_ACCOUNT.accountNumber}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 items-center">
                          <span className="text-slate-500 dark:text-slate-400">Bank Name</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {DEFAULT_BANK_ACCOUNT.bankName}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 items-center">
                          <span className="text-slate-500 dark:text-slate-400">Account Name</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {DEFAULT_BANK_ACCOUNT.accountName}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 items-center pt-1.5 border-t border-slate-100 dark:border-slate-800">
                          <span className="text-slate-500 dark:text-slate-400">Amount to Pay</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 items-center">
                          <span className="text-slate-500 dark:text-slate-400">Payment Reference</span>
                          <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                            {confirmedOrder.orderNumber}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {effectiveBankInstructions} (Amount:{' '}
                        <strong className="font-mono">
                          {formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}
                        </strong>{' '}
                        · Reference: <strong className="font-mono">{confirmedOrder.orderNumber}</strong>)
                      </p>
                    )}

                    <a
                      href={buildWhatsAppChatUrl(
                        `Hello ${headerTitle}, I just placed Order ${confirmedOrder.orderNumber} (${formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}) via Bank Transfer to ${DEFAULT_BANK_ACCOUNT.bankName} (${DEFAULT_BANK_ACCOUNT.accountNumber} - ${DEFAULT_BANK_ACCOUNT.accountName}). Here is my proof of payment:`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Send Proof of Payment on WhatsApp ({STORE_WHATSAPP_NUMBER_DISPLAY})
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                    </a>
                  </div>
                )}

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Fulfillment</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100 capitalize">
                      {confirmedOrder.fulfillmentType} ({confirmedOrder.branchName})
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Destination</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100 text-right max-w-[220px]">
                      {confirmedOrder.deliveryAddress}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Payment Method</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {confirmedOrder.paymentMethod === 'pickup_pay'
                        ? 'Pay at Store Pickup'
                        : 'Bank Transfer'}
                    </span>
                  </div>
                </div>

                {confirmedOrder.paymentMethod === 'pickup_pay' && (
                  <a
                    href={buildWhatsAppChatUrl(
                      `Hello ${headerTitle}, I just placed Order ${confirmedOrder.orderNumber} (${formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}) for store pickup.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/50 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat with Store on WhatsApp ({STORE_WHATSAPP_NUMBER_DISPLAY})
                  </a>
                )}

                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                  {confirmedOrder.items.map((line) => (
                    <div
                      key={`${line.productId}-${line.sku}`}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-700 dark:text-slate-300">
                        {line.quantity} × {line.name}
                      </span>
                      <span className="font-mono font-medium tabular-nums">
                        {formatCurrency(line.lineTotal, storefront.currency || '$')}
                      </span>
                    </div>
                  ))}
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100">
                    <span>Total Due</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(confirmedOrder.totalAmount, storefront.currency || '$')}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setConfirmedOrder(null);
                    setBagOpen(false);
                  }}
                  className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  Continue Shopping
                </button>
              </div>
            ) : cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Your shopping bag is empty
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add items from the catalog to place an online order.
                </p>
              </div>
            ) : (
              <form onSubmit={(e) => void handlePlaceOrder(e)} className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  <div className="space-y-3">
                    {cart.map(({ item, quantity }) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800"
                      >
                        <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                          <CatalogImage
                            src={resolveProductImage(item.category, item.name, item.imageUrl)}
                            alt={item.name}
                            category={item.category}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatCurrency(item.sellingPrice, storefront.currency || '$')} / {item.unit}
                          </p>
                          <div className="mt-1.5 inline-flex items-center rounded border border-slate-200 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() => setBagQty(item.id, quantity - 1)}
                              className="px-2 py-1 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2 text-xs font-semibold tabular-nums">{quantity}</span>
                            <button
                              type="button"
                              onClick={() => setBagQty(item.id, quantity + 1)}
                              disabled={quantity >= item.stockQty}
                              className="px-2 py-1 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="text-right space-y-1 shrink-0">
                          <p className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatCurrency(item.sellingPrice * quantity, storefront.currency || '$')}
                          </p>
                          <button
                            type="button"
                            onClick={() => setBagQty(item.id, 0)}
                            aria-label={`Remove ${item.name}`}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 ml-auto" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {storefront.deliveryEnabled && storefront.pickupEnabled && (
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setFulfillmentType('delivery');
                          setPaymentMethod('transfer');
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                          fulfillmentType === 'delivery'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Delivery
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFulfillmentType('pickup');
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                          fulfillmentType === 'pickup'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <StoreIcon className="w-3.5 h-3.5" />
                        Store Pickup
                      </button>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Amaka Okafor"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Phone Number *
                        </label>
                        <input
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="+1 555 014 8890"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          value={customerEmail}
                          onChange={(e) => setCustomerEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    {fulfillmentType === 'pickup' && storefront.pickupBranches.length > 0 && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Pickup Branch
                        </label>
                        <select
                          value={pickupBranchId}
                          onChange={(e) => setPickupBranchId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        >
                          {storefront.pickupBranches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} {b.address ? `— ${b.address}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {fulfillmentType === 'delivery' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Delivery Street Address &amp; Landmark *
                        </label>
                        <input
                          type="text"
                          required
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Street, apartment/suite, city"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Payment Method
                      </label>
                      {fulfillmentType === 'delivery' ? (
                        <div className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <Landmark className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                            Bank Transfer
                          </span>
                          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            Account shown on order placement
                          </span>
                        </div>
                      ) : (
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as OnlinePaymentMethod)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        >
                          <option value="transfer">Bank Transfer (Company Account)</option>
                          <option value="pickup_pay">Pay at Store Pickup</option>
                        </select>
                      )}
                    </div>

                    {paymentMethod === 'transfer' && (
                      <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/30 p-3.5 text-xs space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <Landmark className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                            Bank Transfer Account
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyAccountNumber()}
                            className="inline-flex items-center gap-1 rounded-md border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedAccount ? 'Copied!' : 'Copy'}
                          </button>
                        </div>

                        {usesDefaultBankAccount ? (
                          <div className="space-y-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 text-[11px]">
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500 dark:text-slate-400">Account Number</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100 select-all">
                                {DEFAULT_BANK_ACCOUNT.accountNumber}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500 dark:text-slate-400">Bank Name</span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {DEFAULT_BANK_ACCOUNT.bankName}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500 dark:text-slate-400">Account Name</span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {DEFAULT_BANK_ACCOUNT.accountName}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                            {effectiveBankInstructions}
                          </p>
                        )}

                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          After payment, send your transfer receipt on WhatsApp Live Chat (
                          <a
                            href={buildWhatsAppChatUrl(
                              `Hello ${headerTitle}, I am making a bank transfer of ${formatCurrency(totalAmount, storefront.currency || '$')} to ${DEFAULT_BANK_ACCOUNT.bankName} (${DEFAULT_BANK_ACCOUNT.accountNumber}). Here is my proof of payment:`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-emerald-700 dark:text-emerald-400 underline underline-offset-2"
                          >
                            {STORE_WHATSAPP_NUMBER_DISPLAY}
                          </a>
                          ).
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Order Note (Optional)
                      </label>
                      <input
                        type="text"
                        value={orderNote}
                        onChange={(e) => setOrderNote(e.target.value)}
                        placeholder="Delivery instructions or preferences"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  {checkoutError && (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      {checkoutError}
                    </p>
                  )}
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 p-5 bg-slate-50 dark:bg-slate-950 space-y-3">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(subtotal, storefront.currency || '$')}
                      </span>
                    </div>
                    {fulfillmentType === 'delivery' && (
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Delivery Fee</span>
                        <span className="font-mono tabular-nums">
                          {deliveryFee === 0 ? 'Free' : formatCurrency(deliveryFee, storefront.currency || '$')}
                        </span>
                      </div>
                    )}
                    {taxAmount > 0 && (
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Tax ({storefront.taxRate}%)</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(taxAmount, storefront.currency || '$')}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span>Total</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(totalAmount, storefront.currency || '$')}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingOrder || !catalogLoaded}
                    className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {submittingOrder
                      ? 'Submitting Order...'
                      : `Place Order (${formatCurrency(totalAmount, storefront.currency || '$')})`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      {/* Floating WhatsApp Live Chat Widget */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 flex flex-col items-end gap-3">
        {whatsAppChatOpen && (
          <div className="w-[calc(100vw-2rem)] sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="bg-emerald-700 text-white px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">WhatsApp Live Chat</p>
                  <p className="text-[11px] text-emerald-100 truncate">
                    {STORE_WHATSAPP_NUMBER_DISPLAY} · Send Proof of Payment
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWhatsAppChatOpen(false)}
                aria-label="Close WhatsApp live chat"
                className="p-1 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Bank Transfer Details
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyAccountNumber()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedAccount ? 'Copied!' : 'Copy No.'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {usesDefaultBankAccount ? (
                    <>
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {DEFAULT_BANK_ACCOUNT.accountNumber}
                      </span>{' '}
                      · {DEFAULT_BANK_ACCOUNT.bankName} · {DEFAULT_BANK_ACCOUNT.accountName}
                    </>
                  ) : (
                    effectiveBankInstructions
                  )}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Quick message or attach payment receipt on WhatsApp:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setWhatsAppMessage(
                        confirmedOrder
                          ? `Hello ${headerTitle}, I just paid for Order ${confirmedOrder.orderNumber} (${formatCurrency(confirmedOrder.totalAmount, storefront?.currency || '$')}) via Zenith Bank (1234567890). Sending my proof of payment now.`
                          : `Hello ${headerTitle}, I just made a bank transfer to Zenith Bank (1234567890 - Benny Access). Sending my proof of payment now.`
                      )
                    }
                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Send Proof of Payment
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWhatsAppMessage(
                        `Hello ${headerTitle}, I have a question about an item or delivery.`
                      )
                    }
                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Order Inquiry
                  </button>
                </div>
              </div>

              <div>
                <textarea
                  rows={3}
                  value={whatsAppMessage}
                  onChange={(e) => setWhatsAppMessage(e.target.value)}
                  placeholder="Type your order number or message (you can attach your transfer screenshot directly inside WhatsApp)..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
              </div>

              <a
                href={buildWhatsAppChatUrl(
                  whatsAppMessage ||
                    (confirmedOrder
                      ? `Hello ${headerTitle}, sending proof of payment for Order ${confirmedOrder.orderNumber}.`
                      : `Hello ${headerTitle}, I would like to send proof of payment / inquire about an order.`)
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                Open WhatsApp Chat ({STORE_WHATSAPP_NUMBER_DISPLAY})
              </a>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setWhatsAppChatOpen((prev) => !prev)}
          aria-label="WhatsApp Live Chat"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-semibold text-white shadow-lg hover:bg-emerald-700 transition-colors cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp Live Chat</span>
        </button>
      </div>
    </div>
  );
};
