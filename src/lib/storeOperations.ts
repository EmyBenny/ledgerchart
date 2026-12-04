import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { dispatchOrderEmailAlert, sendLowStockPushNotification } from './notifications';
import {
  hashStaffEmail,
  hashStaffNameAnswer,
  normalizeStaffEmail,
  provisionStaffAuthAccount,
} from './staffAuth';
import {
  DEFAULT_BANK_TRANSFER_INSTRUCTIONS,
  resolveProductImage,
  sanitizeHeroImages,
  STOREFRONT_HERO_IMAGE,
} from './storefrontMedia';
import {
  clampStr,
  createSafeId,
  getTodayDateString,
  LIMITS,
  type Branch,
  type OnlineOrder,
  type OnlineOrderItem,
  type OnlineOrderStatus,
  type OnlinePaymentMethod,
  type PaymentMethod,
  type Product,
  type Sale,
  type SaleLineItem,
  type StaffInvite,
  type StaffMember,
  type Store,
  type StorefrontConfig,
  type StorefrontPickupBranch,
  type StorefrontProduct,
  type StoreNotificationSettings,
  type UserPrivateSecurity,
  type UserPublicProfile,
} from '../types';

async function ensureDefaultStorefrontBestEffort(
  store: Store,
  branches: Branch[] = []
): Promise<boolean> {
  try {
    const sfRef = doc(db, 'storefronts', store.id);
    const sfSnap = await getDoc(sfRef);
    if (sfSnap.exists()) return true;

    const pickupBranches: StorefrontPickupBranch[] = branches
      .filter((b) => b.status === 'active')
      .slice(0, LIMITS.MAX_MEMBERS)
      .map((b) => ({
        id: b.id,
        name: clampStr(b.name, LIMITS.NAME_MAX),
        code: clampStr(b.code, LIMITS.CODE_MAX),
        address: clampStr(b.address, LIMITS.ADDRESS_MAX),
        phone: clampStr(b.phone, LIMITS.PHONE_MAX),
      }));

    await setDoc(sfRef, {
      id: store.id,
      storeId: store.id,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      storeName: clampStr(store.name || 'My Store', LIMITS.NAME_MAX),
      tagline: 'Fresh everyday groceries & retail',
      heroHeadline: clampStr(`Shop fresh everyday essentials from ${store.name}`, 160),
      heroSubtitle:
        'Browse live branch stock online, order in seconds, and choose doorstep delivery or same-day store pickup.',
      heroCtaText: 'Browse Catalog',
      heroImages: [STOREFRONT_HERO_IMAGE],
      currency: clampStr(store.currency || '$', LIMITS.CURRENCY_MAX),
      taxRate: Math.max(0, Math.min(50, Number(store.taxRate) || 0)),
      deliveryFee: 5,
      freeDeliveryThreshold: 50,
      pickupEnabled: true,
      deliveryEnabled: true,
      bankTransferInstructions: DEFAULT_BANK_TRANSFER_INSTRUCTIONS,
      featuredBranchId: 'all',
      isPublished: true,
      pickupBranches,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

async function upsertStorefrontProductBestEffort(
  store: Store,
  branchName: string,
  product: Pick<
    Product,
    | 'id'
    | 'storeId'
    | 'branchId'
    | 'ownerId'
    | 'sku'
    | 'name'
    | 'category'
    | 'unit'
    | 'sellingPrice'
    | 'stockQty'
    | 'isActive'
  >,
  overrides?: { description?: string; featured?: boolean; branches?: Branch[] }
): Promise<void> {
  try {
    const sfReady = await ensureDefaultStorefrontBestEffort(store, overrides?.branches);
    if (!sfReady) return;

    const catRef = doc(db, 'storefronts', store.id, 'catalog', product.id);
    const catSnap = await getDoc(catRef);
    const safeBranchName = clampStr(branchName || 'Main Branch', LIMITS.NAME_MAX);
    const safeSku = clampStr(product.sku || product.id, LIMITS.SKU_MAX);
    const safeName = clampStr(product.name || 'Store Item', LIMITS.PRODUCT_NAME_MAX);
    const safeCat = clampStr(product.category || 'General', LIMITS.CATEGORY_MAX);
    const safeUnit = clampStr(product.unit || 'pcs', LIMITS.UNIT_MAX);
    const safeStockQty = Math.max(0, Number(product.stockQty) || 0);
    const shouldShowOnline = Boolean(product.isActive) && safeStockQty > 0;
    const imageUrl = clampStr(resolveProductImage(safeCat, safeName), 400);

    if (catSnap.exists()) {
      const prev = catSnap.data() as StorefrontProduct;
      await updateDoc(catRef, {
        branchName: safeBranchName,
        sku: safeSku,
        name: safeName,
        category: safeCat,
        unit: safeUnit,
        sellingPrice: Math.max(0, Number(product.sellingPrice) || 0),
        stockQty: safeStockQty,
        description: clampStr(
          overrides?.description !== undefined ? overrides.description : prev.description,
          300
        ),
        imageUrl: clampStr(prev.imageUrl || imageUrl, 400),
        featured: overrides?.featured !== undefined ? overrides.featured : Boolean(prev.featured),
        isActive: shouldShowOnline,
        updatedAt: serverTimestamp(),
      });
    } else if (shouldShowOnline) {
      const catDoc: StorefrontProduct = {
        id: product.id,
        storeId: store.id,
        branchId: product.branchId,
        branchName: safeBranchName,
        ownerId: store.ownerId,
        sku: safeSku,
        name: safeName,
        category: safeCat,
        unit: safeUnit,
        sellingPrice: Math.max(0, Number(product.sellingPrice) || 0),
        stockQty: safeStockQty,
        description: clampStr(
          overrides?.description || `${safeCat} · ${safeUnit} (${safeBranchName})`,
          300
        ),
        imageUrl,
        featured: overrides?.featured ?? true,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(catRef, catDoc);
    }
  } catch {
    // Storefront sync is best-effort so POS/inventory operations never block
  }
}

async function syncCatalogStockBestEffort(
  storeId: string,
  updates: Array<{ productId: string; stockQty: number; isActive?: boolean }>
): Promise<void> {
  if (updates.length === 0) return;
  try {
    const sfSnap = await getDoc(doc(db, 'storefronts', storeId));
    if (!sfSnap.exists()) return;
    await Promise.all(
      updates.map(async ({ productId, stockQty, isActive }) => {
        const catRef = doc(db, 'storefronts', storeId, 'catalog', productId);
        const catSnap = await getDoc(catRef);
        if (!catSnap.exists()) return;
        const safeQty = Math.max(0, stockQty);
        const payload: Record<string, unknown> = {
          stockQty: safeQty,
          updatedAt: serverTimestamp(),
        };
        if (safeQty === 0) {
          payload.isActive = false;
        } else if (isActive !== undefined) {
          payload.isActive = isActive;
        }
        await updateDoc(catRef, payload);
      })
    );
  } catch {
    // Storefront sync is best-effort so POS/inventory operations never block
  }
}

const inFlightCatalogSyncs = new Map<string, Promise<void>>();
const completedCatalogSyncSignatures = new Map<string, string>();
const latestCatalogSyncRequests = new Map<
  string,
  { store: Store; branches: Branch[]; products: Product[]; sig: string }
>();

export async function syncAllInventoryToStorefrontBestEffort(
  store: Store,
  branches: Branch[],
  products: Product[]
): Promise<void> {
  const sig = `${store.id}:${store.name}:${store.currency}:${store.taxRate}:${products
    .map((p) => `${p.id}=${p.stockQty}:${p.sellingPrice}:${p.name}:${p.category}:${p.unit}:${p.sku}:${p.isActive}`)
    .join('|')}`;

  if (completedCatalogSyncSignatures.get(store.id) === sig && !inFlightCatalogSyncs.has(store.id)) {
    return;
  }

  latestCatalogSyncRequests.set(store.id, { store, branches, products, sig });

  const existing = inFlightCatalogSyncs.get(store.id);
  if (existing) {
    return existing;
  }

  const runSync = (async () => {
    try {
      while (true) {
        const req = latestCatalogSyncRequests.get(store.id);
        if (!req) break;
        if (completedCatalogSyncSignatures.get(store.id) === req.sig) break;

        const { store: reqStore, branches: reqBranches, products: reqProducts, sig: reqSig } = req;
        const sfReady = await ensureDefaultStorefrontBestEffort(reqStore, reqBranches);
        if (!sfReady) break;

        const branchNameById = new Map(reqBranches.map((b) => [b.id, b.name]));
        const existingCatSnap = await getDocs(
          query(collection(db, 'storefronts', reqStore.id, 'catalog'), where('storeId', '==', reqStore.id))
        ).catch(() => null);
        const existingCatMap = new Map<string, StorefrontProduct>();
        existingCatSnap?.forEach((d) => {
          existingCatMap.set(d.id, d.data() as StorefrontProduct);
        });

        const activeProducts = reqProducts.filter((p) => p.isActive && p.stockQty > 0);
        const allProductIds = new Set(reqProducts.map((p) => p.id));
        const productsToWrite: Product[] = [];

        for (const p of activeProducts) {
          const branchName = clampStr(branchNameById.get(p.branchId) || 'Main Branch', LIMITS.NAME_MAX);
          const safeSku = clampStr(p.sku || p.id, LIMITS.SKU_MAX);
          const safeName = clampStr(p.name || 'Store Item', LIMITS.PRODUCT_NAME_MAX);
          const safeCat = clampStr(p.category || 'General', LIMITS.CATEGORY_MAX);
          const safeUnit = clampStr(p.unit || 'pcs', LIMITS.UNIT_MAX);
          const safePrice = Math.max(0, Number(p.sellingPrice) || 0);
          const safeQty = Math.max(0, Number(p.stockQty) || 0);
          const cat = existingCatMap.get(p.id);
          if (
            !cat ||
            cat.name !== safeName ||
            cat.sku !== safeSku ||
            cat.category !== safeCat ||
            cat.unit !== safeUnit ||
            cat.branchName !== branchName ||
            cat.sellingPrice !== safePrice ||
            cat.stockQty !== safeQty ||
            !cat.isActive
          ) {
            productsToWrite.push(p);
          }
        }

        for (let i = 0; i < productsToWrite.length; i += 350) {
          const chunk = productsToWrite.slice(i, i + 350);
          const batch = writeBatch(db);
          chunk.forEach((p, idx) => {
            const catRef = doc(db, 'storefronts', reqStore.id, 'catalog', p.id);
            const prev = existingCatMap.get(p.id);
            const branchName = clampStr(branchNameById.get(p.branchId) || 'Main Branch', LIMITS.NAME_MAX);
            const safeSku = clampStr(p.sku || p.id, LIMITS.SKU_MAX);
            const safeName = clampStr(p.name || 'Store Item', LIMITS.PRODUCT_NAME_MAX);
            const safeCat = clampStr(p.category || 'General', LIMITS.CATEGORY_MAX);
            const safeUnit = clampStr(p.unit || 'pcs', LIMITS.UNIT_MAX);
            const imageUrl = clampStr(prev?.imageUrl || resolveProductImage(safeCat, safeName), 400);
            const description = clampStr(
              prev?.description || `${safeCat} · ${safeUnit} (${branchName})`,
              300
            );

            if (prev) {
              batch.update(catRef, {
                branchName,
                sku: safeSku,
                name: safeName,
                category: safeCat,
                unit: safeUnit,
                sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
                stockQty: Math.max(0, Number(p.stockQty) || 0),
                description,
                imageUrl,
                featured: prev.featured,
                isActive: true,
                updatedAt: serverTimestamp(),
              });
            } else {
              const catDoc: StorefrontProduct = {
                id: p.id,
                storeId: reqStore.id,
                branchId: p.branchId,
                branchName,
                ownerId: reqStore.ownerId,
                sku: safeSku,
                name: safeName,
                category: safeCat,
                unit: safeUnit,
                sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
                stockQty: Math.max(0, Number(p.stockQty) || 0),
                description,
                imageUrl,
                featured: i + idx < 6,
                isActive: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              batch.set(catRef, catDoc);
            }
          });
          try {
            await batch.commit();
          } catch {
            await Promise.all(
              chunk.map((p) => {
                const branchName = clampStr(
                  branchNameById.get(p.branchId) || 'Main Branch',
                  LIMITS.NAME_MAX
                );
                return upsertStorefrontProductBestEffort(reqStore, branchName, p, {
                  branches: reqBranches,
                });
              })
            );
          }
        }

        const activeIds = new Set(activeProducts.map((p) => p.id));
        const staleIds = Array.from(existingCatMap.entries())
          .filter(([id, cat]) => !activeIds.has(id) && (!allProductIds.has(id) || cat.isActive || cat.stockQty > 0))
          .map(([id]) => id);
        for (let i = 0; i < staleIds.length; i += 350) {
          const batch = writeBatch(db);
          staleIds.slice(i, i + 350).forEach((staleId) => {
            const catDocRef = doc(db, 'storefronts', reqStore.id, 'catalog', staleId);
            if (allProductIds.has(staleId)) {
              batch.update(catDocRef, {
                stockQty: 0,
                isActive: false,
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.delete(catDocRef);
            }
          });
          await batch.commit();
        }

        completedCatalogSyncSignatures.set(reqStore.id, reqSig);

        const newest = latestCatalogSyncRequests.get(reqStore.id);
        if (!newest || newest.sig === reqSig) {
          break;
        }
      }
    } catch {
      // Best-effort automatic background sync
    }
  })().finally(() => {
    inFlightCatalogSyncs.delete(store.id);
  });

  inFlightCatalogSyncs.set(store.id, runSync);
  return runSync;
}

async function commitWithOfflineSupport(
  commitFn: () => Promise<void>,
  op: OperationType,
  path: string,
  onOfflineQueued?: () => void
): Promise<{ queuedOffline: boolean }> {
  const promise = commitFn();
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    onOfflineQueued?.();
    promise.catch((err) => {
      console.error('Deferred offline write failed on sync:', err);
    });
    return { queuedOffline: true };
  }
  try {
    await promise;
    return { queuedOffline: false };
  } catch (err) {
    handleFirestoreError(err, op, path);
  }
}

export async function ensureUserDocuments(
  user: User,
  options?: { skipPrivateSecurity?: boolean }
): Promise<{
  profile: UserPublicProfile;
  security: UserPrivateSecurity | null;
}> {
  const profileRef = doc(db, 'users', user.uid, 'public', 'profile');
  const shouldLoadSecurity = Boolean(user.emailVerified) && !options?.skipPrivateSecurity;
  const securityRef = doc(db, 'users', user.uid, 'private', 'security');
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Store User', LIMITS.NAME_MAX);
  const email = clampStr(user.email || 'user@example.com', LIMITS.EMAIL_MAX);

  const [profileSnap, securitySnap] = await Promise.all([
    getDoc(profileRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}/public/profile`)
    ),
    shouldLoadSecurity
      ? getDoc(securityRef).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/security`)
        )
      : Promise.resolve(null),
  ]);

  let profile: UserPublicProfile;
  let security: UserPrivateSecurity | null = null;
  const writes: Promise<void>[] = [];

  if (profileSnap.exists()) {
    profile = profileSnap.data() as UserPublicProfile;
  } else {
    const payload: UserPublicProfile = {
      uid: user.uid,
      displayName,
      activeStoreId: '',
      activeBranchId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    profile = payload;
    writes.push(
      setDoc(profileRef, payload).catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/public/profile`)
      )
    );
  }

  if (shouldLoadSecurity && securitySnap) {
    if (securitySnap.exists()) {
      security = securitySnap.data() as UserPrivateSecurity;
    } else {
      const payload: UserPrivateSecurity = {
        uid: user.uid,
        email,
        mfaEnabled: false,
        totpSecret: '',
        backupCodes: [],
        pushNotificationsEnabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      security = payload;
      writes.push(
        setDoc(securityRef, payload).catch((err) =>
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/private/security`)
        )
      );
    }
  }

  if (writes.length > 0) {
    await Promise.all(writes);
  }

  return { profile, security };
}

export async function updateActiveWorkspace(
  uid: string,
  activeStoreId: string,
  activeBranchId: string
): Promise<void> {
  const ref = doc(db, 'users', uid, 'public', 'profile');
  try {
    await updateDoc(ref, {
      activeStoreId: clampStr(activeStoreId, LIMITS.ID_MAX),
      activeBranchId: clampStr(activeBranchId, LIMITS.ID_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/public/profile`);
  }
}

export async function createStoreWorkspace(
  user: User,
  params: {
    storeName: string;
    branchName: string;
    branchCode: string;
    branchAddress: string;
    currency: string;
    taxRate: number;
  }
): Promise<{ storeId: string; branchId: string }> {
  const storeId = createSafeId('store');
  const branchId = createSafeId('br');
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Owner', LIMITS.NAME_MAX);

  const storePayload: Store = {
    id: storeId,
    name: clampStr(params.storeName || 'My Supermarket', LIMITS.NAME_MAX),
    currency: clampStr(params.currency || '$', LIMITS.CURRENCY_MAX),
    taxRate: Math.max(0, Math.min(50, Number(params.taxRate) || 0)),
    receiptFooter: 'Thank you for shopping with us! Goods sold in good condition are appreciated.',
    ownerId: user.uid,
    memberUids: [user.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'stores', storeId), storePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${storeId}`);
  }

  const branchPayload: Branch = {
    id: branchId,
    storeId,
    ownerId: user.uid,
    memberUids: [user.uid],
    name: clampStr(params.branchName || 'Main Flagship Store', LIMITS.NAME_MAX),
    code: clampStr(params.branchCode || 'HQ-01', LIMITS.CODE_MAX),
    address: clampStr(params.branchAddress || '100 Market Street', LIMITS.ADDRESS_MAX),
    phone: '',
    managerName: displayName,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const staffPayload: StaffMember = {
    uid: user.uid,
    storeId,
    ownerId: user.uid,
    memberUids: [user.uid],
    displayName,
    role: 'owner',
    assignedBranchId: 'all',
    status: 'active',
    inviteId: 'owner_root',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId, 'branches', branchId), branchPayload);
    batch.set(doc(db, 'stores', storeId, 'staff', user.uid), staffPayload);
    batch.update(doc(db, 'users', user.uid, 'public', 'profile'), {
      activeStoreId: storeId,
      activeBranchId: branchId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${storeId}/branches/${branchId}`);
  }

  void ensureDefaultStorefrontBestEffort(storePayload, [branchPayload]);
  return { storeId, branchId };
}

export async function createBranch(
  store: Store,
  params: {
    name: string;
    code: string;
    address: string;
    phone: string;
    managerName: string;
  }
): Promise<string> {
  const branchId = createSafeId('br');
  const payload: Branch = {
    id: branchId,
    storeId: store.id,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    name: clampStr(params.name, LIMITS.NAME_MAX),
    code: clampStr(params.code, LIMITS.CODE_MAX),
    address: clampStr(params.address, LIMITS.ADDRESS_MAX),
    phone: clampStr(params.phone, LIMITS.PHONE_MAX),
    managerName: clampStr(params.managerName, LIMITS.NAME_MAX),
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'stores', store.id, 'branches', branchId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/branches/${branchId}`);
  }
  return branchId;
}

export async function updateBranchDetails(
  storeId: string,
  branchId: string,
  updates: Partial<Pick<Branch, 'name' | 'code' | 'address' | 'phone' | 'managerName' | 'status'>>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.name !== undefined) payload.name = clampStr(updates.name, LIMITS.NAME_MAX);
  if (updates.code !== undefined) payload.code = clampStr(updates.code, LIMITS.CODE_MAX);
  if (updates.address !== undefined) payload.address = clampStr(updates.address, LIMITS.ADDRESS_MAX);
  if (updates.phone !== undefined) payload.phone = clampStr(updates.phone, LIMITS.PHONE_MAX);
  if (updates.managerName !== undefined) payload.managerName = clampStr(updates.managerName, LIMITS.NAME_MAX);
  if (updates.status !== undefined) payload.status = updates.status;

  try {
    await updateDoc(doc(db, 'stores', storeId, 'branches', branchId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/branches/${branchId}`);
  }
}

export async function createProductWithInitialStock(
  store: Store,
  branch: Branch,
  user: User,
  input: {
    sku: string;
    barcode: string;
    name: string;
    category: string;
    unit: string;
    costPrice: number;
    sellingPrice: number;
    stockQty: number;
    reorderLevel: number;
    supplier: string;
  },
  onOfflineQueued?: () => void
): Promise<string> {
  const productId = createSafeId('prd');
  const today = getTodayDateString();
  const initialQty = Math.max(0, Number(input.stockQty) || 0);
  const reorderLevel = Math.max(0, Number(input.reorderLevel) || 0);
  const costPrice = Math.max(0, Number(input.costPrice) || 0);
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const actorName = clampStr(user.displayName || user.email || 'Staff', LIMITS.NAME_MAX);

  const product: Product = {
    id: productId,
    storeId: store.id,
    branchId: branch.id,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    sku: clampStr(input.sku, LIMITS.SKU_MAX),
    barcode: clampStr(input.barcode, LIMITS.BARCODE_MAX),
    name: clampStr(input.name, LIMITS.PRODUCT_NAME_MAX),
    category: clampStr(input.category || 'General', LIMITS.CATEGORY_MAX),
    unit: clampStr(input.unit || 'pcs', LIMITS.UNIT_MAX),
    costPrice,
    sellingPrice,
    stockQty: initialQty,
    reorderLevel,
    openingStockToday: 0,
    goodsInToday: initialQty,
    goodsOutToday: 0,
    lastResetDate: today,
    supplier: clampStr(input.supplier, LIMITS.SUPPLIER_MAX),
    isActive: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'stores', store.id, 'products', productId), product);

  if (initialQty > 0) {
    const movId = createSafeId('mov');
    batch.set(doc(db, 'stores', store.id, 'movements', movId), {
      id: movId,
      storeId: store.id,
      branchId: branch.id,
      branchName: clampStr(branch.name, LIMITS.NAME_MAX),
      productId,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      type: 'goods_in',
      quantity: initialQty,
      previousQty: 0,
      newQty: initialQty,
      unitCost: costPrice,
      reference: 'INITIAL-STOCK',
      supplierOrNote: clampStr(input.supplier || 'Initial inventory setup', LIMITS.NOTE_MAX),
      actorUid: user.uid,
      actorName,
      movementDate: today,
      createdAt: serverTimestamp(),
    });
  }

  if (initialQty <= reorderLevel) {
    const alertId = `alert_${productId}`;
    batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
      id: alertId,
      storeId: store.id,
      branchId: branch.id,
      branchName: clampStr(branch.name, LIMITS.NAME_MAX),
      productId,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      currentQty: initialQty,
      reorderLevel,
      severity: initialQty === 0 ? 'critical' : 'low',
      acknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.CREATE,
    `stores/${store.id}/products/${productId}`,
    onOfflineQueued
  );

  void upsertStorefrontProductBestEffort(store, branch.name, product, {
    branches: [branch],
  });
  return productId;
}

export async function updateProductDetails(
  storeId: string,
  productId: string,
  input: {
    sku: string;
    barcode: string;
    name: string;
    category: string;
    unit: string;
    costPrice: number;
    sellingPrice: number;
    reorderLevel: number;
    supplier: string;
    isActive: boolean;
  },
  onOfflineQueued?: () => void,
  syncMeta?: {
    store: Store;
    branchName?: string;
    branchId?: string;
    stockQty?: number;
    description?: string;
    featured?: boolean;
  }
): Promise<void> {
  await commitWithOfflineSupport(
    () =>
      updateDoc(doc(db, 'stores', storeId, 'products', productId), {
        sku: clampStr(input.sku, LIMITS.SKU_MAX),
        barcode: clampStr(input.barcode, LIMITS.BARCODE_MAX),
        name: clampStr(input.name, LIMITS.PRODUCT_NAME_MAX),
        category: clampStr(input.category, LIMITS.CATEGORY_MAX),
        unit: clampStr(input.unit, LIMITS.UNIT_MAX),
        costPrice: Math.max(0, Number(input.costPrice) || 0),
        sellingPrice: Math.max(0, Number(input.sellingPrice) || 0),
        reorderLevel: Math.max(0, Number(input.reorderLevel) || 0),
        supplier: clampStr(input.supplier, LIMITS.SUPPLIER_MAX),
        isActive: input.isActive,
        updatedAt: serverTimestamp(),
      }),
    OperationType.UPDATE,
    `stores/${storeId}/products/${productId}`,
    onOfflineQueued
  );

  try {
    if (syncMeta?.store) {
      await upsertStorefrontProductBestEffort(
        syncMeta.store,
        syncMeta.branchName || 'Main Branch',
        {
          id: productId,
          storeId,
          branchId: syncMeta.branchId || 'main',
          ownerId: syncMeta.store.ownerId,
          sku: input.sku,
          name: input.name,
          category: input.category,
          unit: input.unit,
          sellingPrice: input.sellingPrice,
          stockQty: syncMeta.stockQty ?? 0,
          isActive: input.isActive,
        },
        { description: syncMeta.description, featured: syncMeta.featured }
      );
      return;
    }

    const catRef = doc(db, 'storefronts', storeId, 'catalog', productId);
    const catSnap = await getDoc(catRef);
    if (catSnap.exists()) {
      const prev = catSnap.data() as StorefrontProduct;
      const prevQty = Math.max(0, Number(prev.stockQty) || 0);
      await updateDoc(catRef, {
        sku: clampStr(input.sku, LIMITS.SKU_MAX),
        name: clampStr(input.name, LIMITS.PRODUCT_NAME_MAX),
        category: clampStr(input.category, LIMITS.CATEGORY_MAX),
        unit: clampStr(input.unit, LIMITS.UNIT_MAX),
        sellingPrice: Math.max(0, Number(input.sellingPrice) || 0),
        imageUrl: clampStr(prev.imageUrl || resolveProductImage(input.category, input.name), 400),
        isActive: input.isActive && prevQty > 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      const [storeSnap, prodSnap] = await Promise.all([
        getDoc(doc(db, 'stores', storeId)),
        getDoc(doc(db, 'stores', storeId, 'products', productId)),
      ]);
      if (storeSnap.exists() && prodSnap.exists()) {
        const storeData = storeSnap.data() as Store;
        const prodData = prodSnap.data() as Product;
        const branchSnap = await getDoc(doc(db, 'stores', storeId, 'branches', prodData.branchId));
        const bName = branchSnap.exists()
          ? ((branchSnap.data() as Branch).name || 'Main Branch')
          : 'Main Branch';
        await upsertStorefrontProductBestEffort(storeData, bName, prodData);
      }
    }
  } catch {
    // Best-effort catalog mirror
  }
}

export async function deleteProduct(storeId: string, productId: string): Promise<void> {
  try {
    completedCatalogSyncSignatures.delete(storeId);
    await deleteDoc(doc(db, 'stores', storeId, 'products', productId));
    await Promise.all([
      deleteDoc(doc(db, 'storefronts', storeId, 'catalog', productId)).catch(() => undefined),
      deleteDoc(doc(db, 'stores', storeId, 'alerts', `alert_${productId}`)).catch(() => undefined),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${storeId}/products/${productId}`);
  }
}

function normalizeDailyCounters(product: Product, today: string) {
  if (product.lastResetDate === today) {
    return {
      openingStockToday: product.openingStockToday,
      goodsInToday: product.goodsInToday,
      goodsOutToday: product.goodsOutToday,
    };
  }
  return {
    openingStockToday: product.stockQty,
    goodsInToday: 0,
    goodsOutToday: 0,
  };
}

export async function recordGoodsIn(
  store: Store,
  branch: Branch,
  product: Product,
  user: User,
  params: {
    quantity: number;
    unitCost?: number;
    reference: string;
    supplierOrNote: string;
  },
  onOfflineQueued?: () => void
): Promise<void> {
  const qty = Math.max(1, Number(params.quantity) || 0);
  const today = getTodayDateString();
  const counters = normalizeDailyCounters(product, today);
  const newQty = product.stockQty + qty;
  const unitCost = params.unitCost !== undefined && params.unitCost >= 0 ? params.unitCost : product.costPrice;
  const actorName = clampStr(user.displayName || user.email || 'Staff', LIMITS.NAME_MAX);

  const batch = writeBatch(db);
  batch.update(doc(db, 'stores', store.id, 'products', product.id), {
    stockQty: newQty,
    costPrice: unitCost,
    openingStockToday: counters.openingStockToday,
    goodsInToday: counters.goodsInToday + qty,
    goodsOutToday: counters.goodsOutToday,
    lastResetDate: today,
    updatedAt: serverTimestamp(),
  });

  const movId = createSafeId('mov');
  batch.set(doc(db, 'stores', store.id, 'movements', movId), {
    id: movId,
    storeId: store.id,
    branchId: branch.id,
    branchName: clampStr(branch.name, LIMITS.NAME_MAX),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    type: 'goods_in',
    quantity: qty,
    previousQty: product.stockQty,
    newQty,
    unitCost,
    reference: clampStr(params.reference || `PO-${Date.now().toString().slice(-6)}`, LIMITS.REFERENCE_MAX),
    supplierOrNote: clampStr(params.supplierOrNote || product.supplier || 'Restock delivery', LIMITS.NOTE_MAX),
    actorUid: user.uid,
    actorName,
    movementDate: today,
    createdAt: serverTimestamp(),
  });

  if (newQty > product.reorderLevel) {
    batch.delete(doc(db, 'stores', store.id, 'alerts', `alert_${product.id}`));
  } else {
    const alertId = `alert_${product.id}`;
    batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
      id: alertId,
      storeId: store.id,
      branchId: branch.id,
      branchName: clampStr(branch.name, LIMITS.NAME_MAX),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      currentQty: newQty,
      reorderLevel: product.reorderLevel,
      severity: newQty === 0 ? 'critical' : 'low',
      acknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.WRITE,
    `stores/${store.id}/products/${product.id}`,
    onOfflineQueued
  );

  void upsertStorefrontProductBestEffort(store, branch.name, {
    ...product,
    stockQty: newQty,
  });
}

export async function recordStockAdjustment(
  store: Store,
  branch: Branch,
  product: Product,
  user: User,
  params: {
    direction: 'in' | 'out';
    quantity: number;
    reference: string;
    note: string;
  },
  onOfflineQueued?: () => void
): Promise<void> {
  const qty = Math.max(1, Number(params.quantity) || 0);
  const today = getTodayDateString();
  const counters = normalizeDailyCounters(product, today);
  const newQty =
    params.direction === 'in'
      ? product.stockQty + qty
      : Math.max(0, product.stockQty - qty);
  const actualDelta = Math.abs(newQty - product.stockQty);
  if (actualDelta === 0) return;

  const actorName = clampStr(user.displayName || user.email || 'Staff', LIMITS.NAME_MAX);
  const batch = writeBatch(db);

  batch.update(doc(db, 'stores', store.id, 'products', product.id), {
    stockQty: newQty,
    openingStockToday: counters.openingStockToday,
    goodsInToday: params.direction === 'in' ? counters.goodsInToday + actualDelta : counters.goodsInToday,
    goodsOutToday: params.direction === 'out' ? counters.goodsOutToday + actualDelta : counters.goodsOutToday,
    lastResetDate: today,
    updatedAt: serverTimestamp(),
  });

  const movId = createSafeId('mov');
  batch.set(doc(db, 'stores', store.id, 'movements', movId), {
    id: movId,
    storeId: store.id,
    branchId: branch.id,
    branchName: clampStr(branch.name, LIMITS.NAME_MAX),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    type: params.direction === 'in' ? 'adjustment_in' : 'adjustment_out',
    quantity: actualDelta,
    previousQty: product.stockQty,
    newQty,
    unitCost: product.costPrice,
    reference: clampStr(params.reference || 'ADJ', LIMITS.REFERENCE_MAX),
    supplierOrNote: clampStr(params.note || 'Stock audit adjustment', LIMITS.NOTE_MAX),
    actorUid: user.uid,
    actorName,
    movementDate: today,
    createdAt: serverTimestamp(),
  });

  if (newQty <= product.reorderLevel) {
    const alertId = `alert_${product.id}`;
    batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
      id: alertId,
      storeId: store.id,
      branchId: branch.id,
      branchName: clampStr(branch.name, LIMITS.NAME_MAX),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      currentQty: newQty,
      reorderLevel: product.reorderLevel,
      severity: newQty === 0 ? 'critical' : 'low',
      acknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void sendLowStockPushNotification(product.name, branch.name, newQty, product.unit, product.reorderLevel);
  } else {
    batch.delete(doc(db, 'stores', store.id, 'alerts', `alert_${product.id}`));
  }

  await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.WRITE,
    `stores/${store.id}/products/${product.id}`,
    onOfflineQueued
  );

  void upsertStorefrontProductBestEffort(store, branch.name, {
    ...product,
    stockQty: newQty,
  });
}

export async function transferStockBetweenBranches(
  store: Store,
  sourceBranch: Branch,
  targetBranch: Branch,
  sourceProduct: Product,
  existingTargetProduct: Product | undefined,
  user: User,
  quantity: number,
  note: string,
  onOfflineQueued?: () => void
): Promise<void> {
  const qty = Math.min(sourceProduct.stockQty, Math.max(1, Number(quantity) || 0));
  if (qty <= 0) return;

  const today = getTodayDateString();
  const srcCounters = normalizeDailyCounters(sourceProduct, today);
  const srcNewQty = sourceProduct.stockQty - qty;
  const actorName = clampStr(user.displayName || user.email || 'Staff', LIMITS.NAME_MAX);
  const refCode = `TRF-${Date.now().toString().slice(-6)}`;

  const batch = writeBatch(db);

  // Deduct from source product
  batch.update(doc(db, 'stores', store.id, 'products', sourceProduct.id), {
    stockQty: srcNewQty,
    openingStockToday: srcCounters.openingStockToday,
    goodsInToday: srcCounters.goodsInToday,
    goodsOutToday: srcCounters.goodsOutToday + qty,
    lastResetDate: today,
    updatedAt: serverTimestamp(),
  });

  const movOutId = createSafeId('mov');
  batch.set(doc(db, 'stores', store.id, 'movements', movOutId), {
    id: movOutId,
    storeId: store.id,
    branchId: sourceBranch.id,
    branchName: clampStr(sourceBranch.name, LIMITS.NAME_MAX),
    productId: sourceProduct.id,
    productName: sourceProduct.name,
    sku: sourceProduct.sku,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    type: 'transfer_out',
    quantity: qty,
    previousQty: sourceProduct.stockQty,
    newQty: srcNewQty,
    unitCost: sourceProduct.costPrice,
    reference: refCode,
    supplierOrNote: clampStr(`Transfer to ${targetBranch.name}${note ? `: ${note}` : ''}`, LIMITS.NOTE_MAX),
    actorUid: user.uid,
    actorName,
    movementDate: today,
    createdAt: serverTimestamp(),
  });

  // Add to target branch product (create if SKU doesn't exist in target branch)
  let targetProductId = existingTargetProduct?.id || createSafeId('prd');
  let targetPrevQty = existingTargetProduct?.stockQty ?? 0;
  let targetNewQty = targetPrevQty + qty;

  if (existingTargetProduct) {
    const tgtCounters = normalizeDailyCounters(existingTargetProduct, today);
    batch.update(doc(db, 'stores', store.id, 'products', existingTargetProduct.id), {
      stockQty: targetNewQty,
      openingStockToday: tgtCounters.openingStockToday,
      goodsInToday: tgtCounters.goodsInToday + qty,
      goodsOutToday: tgtCounters.goodsOutToday,
      lastResetDate: today,
      updatedAt: serverTimestamp(),
    });
  } else {
    const newProd: Product = {
      id: targetProductId,
      storeId: store.id,
      branchId: targetBranch.id,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      sku: sourceProduct.sku,
      barcode: sourceProduct.barcode,
      name: sourceProduct.name,
      category: sourceProduct.category,
      unit: sourceProduct.unit,
      costPrice: sourceProduct.costPrice,
      sellingPrice: sourceProduct.sellingPrice,
      stockQty: targetNewQty,
      reorderLevel: sourceProduct.reorderLevel,
      openingStockToday: 0,
      goodsInToday: qty,
      goodsOutToday: 0,
      lastResetDate: today,
      supplier: sourceProduct.supplier,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'stores', store.id, 'products', targetProductId), newProd);
  }

  const movInId = createSafeId('mov');
  batch.set(doc(db, 'stores', store.id, 'movements', movInId), {
    id: movInId,
    storeId: store.id,
    branchId: targetBranch.id,
    branchName: clampStr(targetBranch.name, LIMITS.NAME_MAX),
    productId: targetProductId,
    productName: sourceProduct.name,
    sku: sourceProduct.sku,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    type: 'transfer_in',
    quantity: qty,
    previousQty: targetPrevQty,
    newQty: targetNewQty,
    unitCost: sourceProduct.costPrice,
    reference: refCode,
    supplierOrNote: clampStr(`Transfer from ${sourceBranch.name}${note ? `: ${note}` : ''}`, LIMITS.NOTE_MAX),
    actorUid: user.uid,
    actorName,
    movementDate: today,
    createdAt: serverTimestamp(),
  });

  if (srcNewQty <= sourceProduct.reorderLevel) {
    const alertId = `alert_${sourceProduct.id}`;
    batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
      id: alertId,
      storeId: store.id,
      branchId: sourceBranch.id,
      branchName: clampStr(sourceBranch.name, LIMITS.NAME_MAX),
      productId: sourceProduct.id,
      productName: sourceProduct.name,
      sku: sourceProduct.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      currentQty: srcNewQty,
      reorderLevel: sourceProduct.reorderLevel,
      severity: srcNewQty === 0 ? 'critical' : 'low',
      acknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.WRITE,
    `stores/${store.id}/movements/${movOutId}`,
    onOfflineQueued
  );

  void upsertStorefrontProductBestEffort(store, sourceBranch.name, {
    ...sourceProduct,
    stockQty: srcNewQty,
  });
  void upsertStorefrontProductBestEffort(store, targetBranch.name, {
    ...(existingTargetProduct || {
      id: targetProductId,
      storeId: store.id,
      branchId: targetBranch.id,
      ownerId: store.ownerId,
      sku: sourceProduct.sku,
      name: sourceProduct.name,
      category: sourceProduct.category,
      unit: sourceProduct.unit,
      sellingPrice: sourceProduct.sellingPrice,
      isActive: true,
    }),
    stockQty: targetNewQty,
  });
}

export async function completePosCheckout(
  store: Store,
  branch: Branch,
  user: User,
  cart: { product: Product; quantity: number }[],
  params: {
    customerName: string;
    paymentMethod: PaymentMethod;
    discountAmount: number;
    amountTendered: number;
  },
  onOfflineQueued?: () => void
): Promise<{ sale: Sale; queuedOffline: boolean }> {
  const today = getTodayDateString();
  const saleId = createSafeId('sale');
  const receiptNumber = `RCP-${branch.code.toUpperCase()}-${Date.now().toString().slice(-6)}`;
  const actorName = clampStr(user.displayName || user.email || 'Cashier', LIMITS.NAME_MAX);

  const items: SaleLineItem[] = cart.slice(0, LIMITS.MAX_SALE_ITEMS).map(({ product, quantity }) => ({
    productId: product.id,
    sku: product.sku,
    name: product.name,
    unit: product.unit,
    quantity,
    unitPrice: product.sellingPrice,
    unitCost: product.costPrice,
    lineTotal: Number((product.sellingPrice * quantity).toFixed(2)),
  }));

  const subtotal = Number(items.reduce((acc, i) => acc + i.lineTotal, 0).toFixed(2));
  const totalCost = Number(items.reduce((acc, i) => acc + i.unitCost * i.quantity, 0).toFixed(2));
  const discountAmount = Math.min(subtotal, Math.max(0, Number(params.discountAmount) || 0));
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const taxAmount = Number(((taxableBase * (store.taxRate || 0)) / 100).toFixed(2));
  const totalAmount = Number((taxableBase + taxAmount).toFixed(2));
  const amountTendered = Math.max(totalAmount, Number(params.amountTendered) || totalAmount);
  const changeDue = Number(Math.max(0, amountTendered - totalAmount).toFixed(2));
  const itemCount = items.reduce((acc, i) => acc + i.quantity, 0);

  const saleDoc: Sale = {
    id: saleId,
    receiptNumber,
    storeId: store.id,
    branchId: branch.id,
    branchName: clampStr(branch.name, LIMITS.NAME_MAX),
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    cashierUid: user.uid,
    cashierName: actorName,
    customerName: clampStr(params.customerName || 'Walk-in Customer', LIMITS.NAME_MAX),
    paymentMethod: params.paymentMethod,
    subtotal,
    discountAmount,
    taxAmount,
    totalAmount,
    totalCost,
    amountTendered,
    changeDue,
    itemCount,
    items,
    status: 'completed',
    saleDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'stores', store.id, 'sales', saleId), saleDoc);

  const lowStockNotifications: Array<{ name: string; qty: number; unit: string; reorder: number }> = [];

  for (const { product, quantity } of cart.slice(0, LIMITS.MAX_SALE_ITEMS)) {
    const counters = normalizeDailyCounters(product, today);
    const newQty = Math.max(0, product.stockQty - quantity);

    // Strictly updates the 6 Tier-2 Cashier-allowed keys so both cashiers and owners succeed
    batch.update(doc(db, 'stores', store.id, 'products', product.id), {
      stockQty: newQty,
      openingStockToday: counters.openingStockToday,
      goodsInToday: counters.goodsInToday,
      goodsOutToday: counters.goodsOutToday + quantity,
      lastResetDate: today,
      updatedAt: serverTimestamp(),
    });

    const movId = createSafeId('mov');
    batch.set(doc(db, 'stores', store.id, 'movements', movId), {
      id: movId,
      storeId: store.id,
      branchId: branch.id,
      branchName: clampStr(branch.name, LIMITS.NAME_MAX),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      type: 'sale_out',
      quantity,
      previousQty: product.stockQty,
      newQty,
      unitCost: product.costPrice,
      reference: receiptNumber,
      supplierOrNote: `POS Sale (${params.paymentMethod.toUpperCase()})`,
      actorUid: user.uid,
      actorName,
      movementDate: today,
      createdAt: serverTimestamp(),
    });

    if (newQty <= product.reorderLevel) {
      const alertId = `alert_${product.id}`;
      batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
        id: alertId,
        storeId: store.id,
        branchId: branch.id,
        branchName: clampStr(branch.name, LIMITS.NAME_MAX),
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        ownerId: store.ownerId,
        memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
        currentQty: newQty,
        reorderLevel: product.reorderLevel,
        severity: newQty === 0 ? 'critical' : 'low',
        acknowledged: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      lowStockNotifications.push({
        name: product.name,
        qty: newQty,
        unit: product.unit,
        reorder: product.reorderLevel,
      });
    }
  }

  const { queuedOffline } = await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.WRITE,
    `stores/${store.id}/sales/${saleId}`,
    onOfflineQueued
  );

  completedCatalogSyncSignatures.delete(store.id);
  void syncCatalogStockBestEffort(
    store.id,
    cart.slice(0, LIMITS.MAX_SALE_ITEMS).map(({ product, quantity }) => {
      const nextQty = Math.max(0, product.stockQty - quantity);
      return {
        productId: product.id,
        stockQty: nextQty,
        isActive: nextQty === 0 ? false : undefined,
      };
    })
  );

  for (const item of lowStockNotifications) {
    void sendLowStockPushNotification(item.name, branch.name, item.qty, item.unit, item.reorder);
  }

  return {
    sale: {
      ...saleDoc,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    queuedOffline,
  };
}

export async function voidSale(storeId: string, saleId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stores', storeId, 'sales', saleId), {
      status: 'voided',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/sales/${saleId}`);
  }
}

export async function acknowledgeAlert(storeId: string, alertId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stores', storeId, 'alerts', alertId), {
      acknowledged: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/alerts/${alertId}`);
  }
}

export async function appointStaffMember(
  store: Store,
  params: {
    staffName: string;
    email: string;
    role: 'manager' | 'cashier';
    assignedBranchId: string;
  }
): Promise<{ inviteId: string; staffUid: string | null; status: 'active' | 'pending' }> {
  const inviteId = createSafeId('inv');
  const cleanName = clampStr(params.staffName, LIMITS.NAME_MAX);
  const cleanEmail = clampStr(normalizeStaffEmail(params.email), LIMITS.EMAIL_MAX);
  const branchId = clampStr(params.assignedBranchId || 'all', LIMITS.ID_MAX);

  const [emailHash, nameHash, authRes] = await Promise.all([
    hashStaffEmail(cleanEmail),
    hashStaffNameAnswer(cleanEmail, cleanName),
    provisionStaffAuthAccount(cleanEmail, cleanName, inviteId),
  ]);

  const batch = writeBatch(db);

  if (authRes.uid) {
    const staffUid = authRes.uid;
    const nextMembers = store.memberUids.includes(staffUid)
      ? store.memberUids
      : [...store.memberUids, staffUid].slice(0, LIMITS.MAX_MEMBERS);

    const invitePayload: StaffInvite = {
      id: inviteId,
      storeId: store.id,
      ownerId: store.ownerId,
      email: cleanEmail,
      role: params.role,
      assignedBranchId: branchId,
      status: 'accepted',
      staffName: cleanName,
      staffUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const staffPayload: StaffMember = {
      uid: staffUid,
      storeId: store.id,
      ownerId: store.ownerId,
      memberUids: nextMembers,
      displayName: cleanName,
      role: params.role,
      assignedBranchId: branchId,
      status: 'active',
      inviteId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'stores', store.id, 'invites', inviteId), invitePayload);
    batch.set(doc(db, 'stores', store.id, 'staff', staffUid), staffPayload);
    batch.set(doc(db, 'staffDirectory', emailHash), {
      id: emailHash,
      storeId: store.id,
      inviteId,
      ownerId: store.ownerId,
      staffUid,
      role: params.role,
      assignedBranchId: branchId,
      nameHash,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'stores', store.id), {
      memberUids: nextMembers,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/staff/${staffUid}`);
    }

    await syncMemberUidsAcrossStore({ ...store, memberUids: nextMembers });
    return { inviteId, staffUid, status: 'active' };
  }

  const pendingInvite: StaffInvite = {
    id: inviteId,
    storeId: store.id,
    ownerId: store.ownerId,
    email: cleanEmail,
    role: params.role,
    assignedBranchId: branchId,
    status: 'pending',
    staffName: cleanName,
    staffUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'stores', store.id, 'invites', inviteId), pendingInvite);
  batch.set(doc(db, 'staffDirectory', emailHash), {
    id: emailHash,
    storeId: store.id,
    inviteId,
    ownerId: store.ownerId,
    staffUid: '',
    role: params.role,
    assignedBranchId: branchId,
    nameHash,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/invites/${inviteId}`);
  }
  return { inviteId, staffUid: null, status: 'pending' };
}

export async function inviteStaffMember(
  store: Store,
  email: string,
  role: 'manager' | 'cashier',
  assignedBranchId: string,
  staffName = ''
): Promise<string> {
  const res = await appointStaffMember(store, {
    staffName: staffName || email.split('@')[0] || 'Staff Member',
    email,
    role,
    assignedBranchId,
  });
  return res.inviteId;
}

export async function acceptStaffInvite(
  user: User,
  invite: StaffInvite
): Promise<void> {
  const storeRef = doc(db, 'stores', invite.storeId);
  const storeSnap = await getDoc(storeRef);
  if (!storeSnap.exists()) {
    throw new Error('Target store no longer exists.');
  }
  const storeData = storeSnap.data() as Store;
  const nextMembers = storeData.memberUids.includes(user.uid)
    ? storeData.memberUids
    : [...storeData.memberUids, user.uid].slice(0, LIMITS.MAX_MEMBERS);

  const displayName = clampStr(
    invite.staffName || user.displayName || user.email?.split('@')[0] || 'Staff',
    LIMITS.NAME_MAX
  );
  const batch = writeBatch(db);

  batch.set(doc(db, 'stores', invite.storeId, 'staff', user.uid), {
    uid: user.uid,
    storeId: invite.storeId,
    ownerId: storeData.ownerId,
    memberUids: nextMembers,
    displayName,
    role: invite.role,
    assignedBranchId: invite.assignedBranchId,
    status: 'active',
    inviteId: invite.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (!storeData.memberUids.includes(user.uid)) {
    batch.update(storeRef, {
      memberUids: nextMembers,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'stores', invite.storeId, 'invites', invite.id), {
    status: 'accepted',
    staffUid: user.uid,
    updatedAt: serverTimestamp(),
  });

  if (invite.email) {
    const emailHash = await hashStaffEmail(invite.email);
    const dirSnap = await getDoc(doc(db, 'staffDirectory', emailHash));
    if (dirSnap.exists() && dirSnap.data()?.inviteId === invite.id) {
      batch.update(doc(db, 'staffDirectory', emailHash), {
        staffUid: user.uid,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.update(doc(db, 'users', user.uid, 'public', 'profile'), {
    activeStoreId: invite.storeId,
    activeBranchId: invite.assignedBranchId === 'all' ? '' : invite.assignedBranchId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${invite.storeId}/invites/${invite.id}`);
  }
}

const inFlightMemberSyncs = new Map<string, Promise<void>>();

export async function syncMemberUidsAcrossStore(store: Store): Promise<void> {
  const targetMembers = store.memberUids.slice(0, LIMITS.MAX_MEMBERS);
  const syncKey = `${store.id}:${targetMembers.join(',')}`;
  const existingSync = inFlightMemberSyncs.get(syncKey);
  if (existingSync) {
    return existingSync;
  }

  const runSync = (async () => {
    const subcollections = [
      'branches',
      'products',
      'sales',
      'alerts',
      'movements',
      'onlineOrders',
      'staff',
    ] as const;

    await Promise.all([
      ...subcollections.map(async (colName) => {
        const listQuery =
          colName === 'staff'
            ? query(collection(db, 'stores', store.id, colName), where('ownerId', '==', store.ownerId))
            : query(
                collection(db, 'stores', store.id, colName),
                where('memberUids', 'array-contains', store.ownerId)
              );

        const snap = await getDocs(listQuery).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, `stores/${store.id}/${colName}`)
        );

        const docsToUpdate: typeof snap.docs = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as { memberUids?: string[] };
          const current = data.memberUids || [];
          const missing = targetMembers.some((uid) => !current.includes(uid));
          if (missing) {
            docsToUpdate.push(docSnap);
          }
        });

        for (let i = 0; i < docsToUpdate.length; i += 400) {
          const chunk = docsToUpdate.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((docSnap) => {
            const payload =
              colName === 'movements'
                ? { memberUids: targetMembers }
                : { memberUids: targetMembers, updatedAt: serverTimestamp() };
            batch.update(docSnap.ref, payload);
          });
          await batch
            .commit()
            .catch((err) =>
              handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/${colName}`)
            );
        }
      }),
      (async () => {
        const sfRef = doc(db, 'storefronts', store.id);
        const sfSnap = await getDoc(sfRef).catch(() => null);
        if (sfSnap?.exists()) {
          const sfData = sfSnap.data() as { memberUids?: string[] };
          const current = sfData.memberUids || [];
          const missing = targetMembers.some((uid) => !current.includes(uid));
          if (missing) {
            await updateDoc(sfRef, {
              memberUids: targetMembers,
              updatedAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.UPDATE, `storefronts/${store.id}`)
            );
          }
        }
      })(),
    ]);
  })().finally(() => {
    inFlightMemberSyncs.delete(syncKey);
  });

  inFlightMemberSyncs.set(syncKey, runSync);
  return runSync;
}

export async function updateStaffMemberRole(
  storeId: string,
  staffUid: string,
  updates: { role?: 'owner' | 'manager' | 'cashier'; assignedBranchId?: string; status?: 'active' | 'revoked' },
  staffEmail?: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'staff', staffUid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });

    if (staffEmail) {
      const emailHash = await hashStaffEmail(staffEmail);
      const dirRef = doc(db, 'staffDirectory', emailHash);
      const dirSnap = await getDoc(dirRef);
      if (dirSnap.exists() && dirSnap.data()?.storeId === storeId) {
        const dirUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (updates.role === 'manager' || updates.role === 'cashier') {
          dirUpdates.role = updates.role;
        }
        if (updates.assignedBranchId !== undefined) {
          dirUpdates.assignedBranchId = updates.assignedBranchId;
        }
        if (updates.status !== undefined) {
          dirUpdates.status = updates.status;
        }
        batch.update(dirRef, dirUpdates);
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/staff/${staffUid}`);
  }
}

export async function updateStoreSettings(
  storeId: string,
  updates: { name: string; currency: string; taxRate: number; receiptFooter: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'stores', storeId), {
      name: clampStr(updates.name, LIMITS.NAME_MAX),
      currency: clampStr(updates.currency, LIMITS.CURRENCY_MAX),
      taxRate: Math.max(0, Math.min(50, Number(updates.taxRate) || 0)),
      receiptFooter: clampStr(updates.receiptFooter, LIMITS.RECEIPT_FOOTER_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}`);
  }
}

export async function updateUserSecuritySettings(
  uid: string,
  updates: Partial<Pick<UserPrivateSecurity, 'mfaEnabled' | 'totpSecret' | 'backupCodes' | 'pushNotificationsEnabled'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'security'), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/private/security`);
  }
}

export async function seedStarterSupermarketCatalog(
  store: Store,
  branch: Branch,
  user: User
): Promise<void> {
  const starterItems = [
    { sku: 'GRO-1001', barcode: '890100100001', name: 'Basmati Long Grain Rice 5kg', category: 'Grains & Staples', unit: 'bag', costPrice: 9.5, sellingPrice: 13.99, stockQty: 42, reorderLevel: 10, supplier: 'Harvest Mills Ltd' },
    { sku: 'DRY-1002', barcode: '890100100002', name: 'Organic Whole Milk 1L', category: 'Dairy & Chilled', unit: 'btl', costPrice: 1.6, sellingPrice: 2.49, stockQty: 8, reorderLevel: 12, supplier: 'Valley Creamery' },
    { sku: 'BEV-1003', barcode: '890100100003', name: 'Cold Pressed Orange Juice 1L', category: 'Beverages', unit: 'btl', costPrice: 2.2, sellingPrice: 3.79, stockQty: 26, reorderLevel: 8, supplier: 'Citrus Co' },
    { sku: 'BAK-1004', barcode: '890100100004', name: 'Artisan Sourdough Loaf', category: 'Bakery', unit: 'loaf', costPrice: 1.8, sellingPrice: 3.5, stockQty: 18, reorderLevel: 6, supplier: 'hearthstone Bakehouse' },
    { sku: 'OIL-1005', barcode: '890100100005', name: 'Extra Virgin Olive Oil 750ml', category: 'Pantry', unit: 'btl', costPrice: 6.8, sellingPrice: 10.99, stockQty: 5, reorderLevel: 8, supplier: 'Mediterranean Imports' },
    { sku: 'PRD-1006', barcode: '890100100006', name: 'Hass Avocados (Pack of 4)', category: 'Fresh Produce', unit: 'pack', costPrice: 2.4, sellingPrice: 4.25, stockQty: 30, reorderLevel: 10, supplier: 'GreenValley Farms' },
    { sku: 'HSE-1007', barcode: '890100100007', name: 'Concentrated Laundry Detergent 2L', category: 'Household', unit: 'btl', costPrice: 4.9, sellingPrice: 7.99, stockQty: 22, reorderLevel: 6, supplier: 'CleanHome Supply' },
    { sku: 'SNK-1008', barcode: '890100100008', name: 'Roasted Sea Salt Almonds 250g', category: 'Snacks', unit: 'pack', costPrice: 3.1, sellingPrice: 5.49, stockQty: 0, reorderLevel: 5, supplier: 'Orchard Nuts' },
  ];

  for (const item of starterItems) {
    await createProductWithInitialStock(store, branch, user, item);
  }
}

export async function saveStorefrontHeroSettings(
  store: Store,
  branches: Branch[],
  existingStorefront: StorefrontConfig | null,
  params: {
    tagline: string;
    heroHeadline: string;
    heroSubtitle: string;
    heroCtaText: string;
    heroImages: string[];
  }
): Promise<void> {
  const sfRef = doc(db, 'storefronts', store.id);
  const safeImages = sanitizeHeroImages(params.heroImages);
  const safeHeadline = clampStr(
    params.heroHeadline || `Shop fresh everyday essentials from ${store.name}`,
    160
  );
  const safeTagline = clampStr(params.tagline, 180);
  const safeSubtitle = clampStr(params.heroSubtitle, 320);
  const safeCta = clampStr(params.heroCtaText || 'Browse Catalog', LIMITS.HERO_CTA_MAX);

  try {
    if (existingStorefront) {
      await updateDoc(sfRef, {
        tagline: safeTagline,
        heroHeadline: safeHeadline,
        heroSubtitle: safeSubtitle,
        heroCtaText: safeCta,
        heroImages: safeImages,
        memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
        updatedAt: serverTimestamp(),
      });
    } else {
      const pickupBranches: StorefrontPickupBranch[] = branches
        .filter((b) => b.status === 'active')
        .slice(0, LIMITS.MAX_MEMBERS)
        .map((b) => ({
          id: b.id,
          name: clampStr(b.name, LIMITS.NAME_MAX),
          code: clampStr(b.code, LIMITS.CODE_MAX),
          address: clampStr(b.address, LIMITS.ADDRESS_MAX),
          phone: clampStr(b.phone, LIMITS.PHONE_MAX),
        }));

      const sfPayload: StorefrontConfig = {
        id: store.id,
        storeId: store.id,
        ownerId: store.ownerId,
        memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
        storeName: clampStr(store.name || 'My Store', LIMITS.NAME_MAX),
        tagline: safeTagline,
        heroHeadline: safeHeadline,
        heroSubtitle: safeSubtitle,
        heroCtaText: safeCta,
        heroImages: safeImages,
        currency: clampStr(store.currency || '$', LIMITS.CURRENCY_MAX),
        taxRate: Math.max(0, Math.min(50, Number(store.taxRate) || 0)),
        deliveryFee: 5,
        freeDeliveryThreshold: 50,
        pickupEnabled: true,
        deliveryEnabled: true,
        bankTransferInstructions: DEFAULT_BANK_TRANSFER_INSTRUCTIONS,
        featuredBranchId: 'all',
        isPublished: true,
        pickupBranches,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(sfRef, sfPayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `storefronts/${store.id}`);
  }
}

export async function saveStorefrontAndSyncCatalog(
  store: Store,
  branches: Branch[],
  products: Product[],
  existingStorefront: StorefrontConfig | null,
  params: {
    storeName: string;
    tagline: string;
    heroHeadline: string;
    heroSubtitle: string;
    heroCtaText?: string;
    heroImages?: string[];
    deliveryFee: number;
    freeDeliveryThreshold: number;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    bankTransferInstructions: string;
    featuredBranchId: string;
    isPublished: boolean;
  }
): Promise<void> {
  const sfRef = doc(db, 'storefronts', store.id);
  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
  const pickupBranches: StorefrontPickupBranch[] = branches
    .filter((b) => b.status === 'active')
    .slice(0, LIMITS.MAX_MEMBERS)
    .map((b) => ({
      id: b.id,
      name: clampStr(b.name, LIMITS.NAME_MAX),
      code: clampStr(b.code, LIMITS.CODE_MAX),
      address: clampStr(b.address, LIMITS.ADDRESS_MAX),
      phone: clampStr(b.phone, LIMITS.PHONE_MAX),
    }));

  const safeImages = sanitizeHeroImages(
    params.heroImages !== undefined ? params.heroImages : existingStorefront?.heroImages
  );
  const safeCta = clampStr(
    params.heroCtaText !== undefined
      ? params.heroCtaText || 'Browse Catalog'
      : existingStorefront?.heroCtaText || 'Browse Catalog',
    LIMITS.HERO_CTA_MAX
  );

  const sfPayload: Omit<StorefrontConfig, 'createdAt' | 'updatedAt'> & {
    createdAt?: unknown;
    updatedAt: unknown;
  } = {
    id: store.id,
    storeId: store.id,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    storeName: clampStr(params.storeName || store.name, LIMITS.NAME_MAX),
    tagline: clampStr(params.tagline, 180),
    heroHeadline: clampStr(params.heroHeadline || `Shop fresh everyday essentials from ${store.name}`, 160),
    heroSubtitle: clampStr(params.heroSubtitle, 320),
    heroCtaText: safeCta,
    heroImages: safeImages,
    currency: clampStr(store.currency || '$', LIMITS.CURRENCY_MAX),
    taxRate: Math.max(0, Math.min(50, Number(store.taxRate) || 0)),
    deliveryFee: Math.max(0, Math.min(100000, Number(params.deliveryFee) || 0)),
    freeDeliveryThreshold: Math.max(0, Math.min(10000000, Number(params.freeDeliveryThreshold) || 0)),
    pickupEnabled: Boolean(params.pickupEnabled),
    deliveryEnabled: Boolean(params.deliveryEnabled),
    bankTransferInstructions: clampStr(params.bankTransferInstructions, 240),
    featuredBranchId: clampStr(params.featuredBranchId || 'all', LIMITS.ID_MAX),
    isPublished: Boolean(params.isPublished),
    pickupBranches,
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingStorefront) {
      await updateDoc(sfRef, {
        storeName: sfPayload.storeName,
        tagline: sfPayload.tagline,
        heroHeadline: sfPayload.heroHeadline,
        heroSubtitle: sfPayload.heroSubtitle,
        heroCtaText: sfPayload.heroCtaText,
        heroImages: sfPayload.heroImages,
        currency: sfPayload.currency,
        taxRate: sfPayload.taxRate,
        deliveryFee: sfPayload.deliveryFee,
        freeDeliveryThreshold: sfPayload.freeDeliveryThreshold,
        pickupEnabled: sfPayload.pickupEnabled,
        deliveryEnabled: sfPayload.deliveryEnabled,
        bankTransferInstructions: sfPayload.bankTransferInstructions,
        featuredBranchId: sfPayload.featuredBranchId,
        isPublished: sfPayload.isPublished,
        pickupBranches: sfPayload.pickupBranches,
        memberUids: sfPayload.memberUids,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(sfRef, {
        ...sfPayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `storefronts/${store.id}`);
  }

  // Sync all store products to the public storefront catalog projection
  const existingCatalogSnap = await getDocs(
    query(collection(db, 'storefronts', store.id, 'catalog'), where('storeId', '==', store.id))
  ).catch(() => null);
  const existingCatMap = new Map<string, StorefrontProduct>();
  existingCatalogSnap?.forEach((d) => {
    existingCatMap.set(d.id, d.data() as StorefrontProduct);
  });

  completedCatalogSyncSignatures.delete(store.id);
  const activeProducts = products.filter((p) => p.isActive && p.stockQty > 0);
  const allProductIds = new Set(products.map((p) => p.id));
  for (let i = 0; i < activeProducts.length; i += 350) {
    const chunk = activeProducts.slice(i, i + 350);
    const batch = writeBatch(db);
    chunk.forEach((p, idx) => {
      const catRef = doc(db, 'storefronts', store.id, 'catalog', p.id);
      const prev = existingCatMap.get(p.id);
      const branchName = clampStr(
        branchNameById.get(p.branchId) || 'Main Branch',
        LIMITS.NAME_MAX
      );
      const imageUrl = clampStr(
        prev?.imageUrl || resolveProductImage(p.category, p.name),
        400
      );
      const description = clampStr(
        prev?.description || `${p.category} · ${p.unit} (${branchName})`,
        300
      );

      if (prev) {
        batch.update(catRef, {
          branchName,
          sku: clampStr(p.sku, LIMITS.SKU_MAX),
          name: clampStr(p.name, LIMITS.PRODUCT_NAME_MAX),
          category: clampStr(p.category, LIMITS.CATEGORY_MAX),
          unit: clampStr(p.unit, LIMITS.UNIT_MAX),
          sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
          stockQty: Math.max(0, Number(p.stockQty) || 0),
          description,
          imageUrl,
          featured: prev.featured ?? idx < 6,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        const catDoc: StorefrontProduct = {
          id: p.id,
          storeId: store.id,
          branchId: p.branchId,
          branchName,
          ownerId: store.ownerId,
          sku: clampStr(p.sku, LIMITS.SKU_MAX),
          name: clampStr(p.name, LIMITS.PRODUCT_NAME_MAX),
          category: clampStr(p.category, LIMITS.CATEGORY_MAX),
          unit: clampStr(p.unit, LIMITS.UNIT_MAX),
          sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
          stockQty: Math.max(0, Number(p.stockQty) || 0),
          description,
          imageUrl,
          featured: i + idx < 6,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(catRef, catDoc);
      }
    });

    await batch
      .commit()
      .catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `storefronts/${store.id}/catalog`)
      );
  }

  const activeIds = new Set(activeProducts.map((p) => p.id));
  const staleIds = Array.from(existingCatMap.entries())
    .filter(([id, cat]) => !activeIds.has(id) && (!allProductIds.has(id) || cat.isActive || cat.stockQty > 0))
    .map(([id]) => id);
  for (let i = 0; i < staleIds.length; i += 350) {
    const batch = writeBatch(db);
    staleIds.slice(i, i + 350).forEach((staleId) => {
      const catDocRef = doc(db, 'storefronts', store.id, 'catalog', staleId);
      if (allProductIds.has(staleId)) {
        batch.update(catDocRef, {
          stockQty: 0,
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(catDocRef);
      }
    });
    await batch
      .commit()
      .catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `storefronts/${store.id}/catalog`)
      );
  }
}

export async function updateStorefrontCatalogItem(
  storeId: string,
  productId: string,
  updates: Partial<Pick<StorefrontProduct, 'featured' | 'isActive' | 'description'>>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.featured !== undefined) payload.featured = updates.featured;
  if (updates.isActive !== undefined) payload.isActive = updates.isActive;
  if (updates.description !== undefined) payload.description = clampStr(updates.description, 300);
  try {
    await updateDoc(doc(db, 'storefronts', storeId, 'catalog', productId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `storefronts/${storeId}/catalog/${productId}`);
  }
}

export async function submitOnlineOrder(
  storefront: StorefrontConfig,
  cart: { item: StorefrontProduct; quantity: number }[],
  params: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    fulfillmentType: 'delivery' | 'pickup';
    branchId: string;
    branchName: string;
    deliveryAddress: string;
    orderNote: string;
    paymentMethod: OnlinePaymentMethod;
  }
): Promise<OnlineOrder> {
  const orderId = createSafeId('ord');
  const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
  const today = getTodayDateString();

  const items: OnlineOrderItem[] = cart.slice(0, 50).map(({ item, quantity }) => ({
    productId: item.id,
    branchId: item.branchId,
    sku: item.sku,
    name: item.name,
    unit: item.unit,
    quantity: Math.max(1, Math.min(item.stockQty || 999, quantity)),
    unitPrice: item.sellingPrice,
    lineTotal: Number((item.sellingPrice * quantity).toFixed(2)),
  }));

  const subtotal = Number(items.reduce((acc, i) => acc + i.lineTotal, 0).toFixed(2));
  const qualifiesFreeDelivery =
    storefront.freeDeliveryThreshold > 0 && subtotal >= storefront.freeDeliveryThreshold;
  const deliveryFee =
    params.fulfillmentType === 'delivery' && !qualifiesFreeDelivery
      ? Math.max(0, storefront.deliveryFee || 0)
      : 0;
  const taxAmount = Number(((subtotal * (storefront.taxRate || 0)) / 100).toFixed(2));
  const totalAmount = Number((subtotal + deliveryFee + taxAmount).toFixed(2));
  const itemCount = items.reduce((acc, i) => acc + i.quantity, 0);

  const payload: OnlineOrder = {
    id: orderId,
    orderNumber,
    storeId: storefront.storeId,
    branchId: clampStr(params.branchId || storefront.pickupBranches[0]?.id || 'main', LIMITS.ID_MAX),
    branchName: clampStr(params.branchName || storefront.storeName, LIMITS.NAME_MAX),
    ownerId: storefront.ownerId,
    memberUids: storefront.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    customerName: clampStr(params.customerName, LIMITS.NAME_MAX),
    customerPhone: clampStr(params.customerPhone, LIMITS.PHONE_MAX),
    customerEmail: clampStr(params.customerEmail, LIMITS.EMAIL_MAX),
    fulfillmentType: params.fulfillmentType,
    deliveryAddress:
      params.fulfillmentType === 'delivery'
        ? clampStr(params.deliveryAddress, LIMITS.ADDRESS_MAX)
        : clampStr(`Pickup at ${params.branchName}`, LIMITS.ADDRESS_MAX),
    orderNote: clampStr(params.orderNote, LIMITS.NOTE_MAX),
    paymentMethod: params.paymentMethod,
    subtotal,
    deliveryFee,
    taxAmount,
    totalAmount,
    itemCount,
    items,
    status: 'pending',
    saleId: '',
    receiptNumber: '',
    orderDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'stores', storefront.storeId, 'onlineOrders', orderId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${storefront.storeId}/onlineOrders/${orderId}`);
  }

  const createdOrder: OnlineOrder = {
    ...payload,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // Best-effort instant server email / webhook alert for the store admin
  void dispatchOrderEmailAlert({
    mode: 'checkout',
    storeId: storefront.storeId,
    storeName: storefront.storeName,
    currency: storefront.currency || '$',
    order: createdOrder,
  });

  return createdOrder;
}

export async function saveStoreNotificationSettings(
  store: Store,
  params: {
    adminAlertEmail: string;
    emailAlertsEnabled: boolean;
    pushAlertsEnabled: boolean;
    soundAlertsEnabled: boolean;
  }
): Promise<void> {
  const ref = doc(db, 'stores', store.id, 'settings', 'notifications');
  try {
    const existing = await getDoc(ref);
    const cleanEmail = clampStr(params.adminAlertEmail.toLowerCase(), LIMITS.EMAIL_MAX);
    if (existing.exists()) {
      await updateDoc(ref, {
        adminAlertEmail: cleanEmail,
        emailAlertsEnabled: Boolean(params.emailAlertsEnabled),
        pushAlertsEnabled: Boolean(params.pushAlertsEnabled),
        soundAlertsEnabled: Boolean(params.soundAlertsEnabled),
        updatedAt: serverTimestamp(),
      });
    } else {
      const docPayload: StoreNotificationSettings = {
        id: 'notifications',
        storeId: store.id,
        ownerId: store.ownerId,
        adminAlertEmail: cleanEmail,
        emailAlertsEnabled: Boolean(params.emailAlertsEnabled),
        pushAlertsEnabled: Boolean(params.pushAlertsEnabled),
        soundAlertsEnabled: Boolean(params.soundAlertsEnabled),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, docPayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/settings/notifications`);
  }
}

export async function updateOnlineOrderStatus(
  storeId: string,
  orderId: string,
  status: Extract<OnlineOrderStatus, 'preparing' | 'ready' | 'cancelled'>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'stores', storeId, 'onlineOrders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/onlineOrders/${orderId}`);
  }
}

export async function fulfillOnlineOrder(
  store: Store,
  branches: Branch[],
  products: Product[],
  order: OnlineOrder,
  user: User,
  onOfflineQueued?: () => void
): Promise<{ sale: Sale; queuedOffline: boolean }> {
  const today = getTodayDateString();
  const saleId = createSafeId('sale');
  const branch = branches.find((b) => b.id === order.branchId) || branches[0];
  const branchCode = branch?.code || 'WEB';
  const branchName = clampStr(branch?.name || order.branchName || 'Online Store', LIMITS.NAME_MAX);
  const branchId = branch?.id || order.branchId;
  const receiptNumber = `WEB-${branchCode.toUpperCase()}-${Date.now().toString().slice(-6)}`;
  const actorName = clampStr(user.displayName || user.email || 'Manager', LIMITS.NAME_MAX);
  const productById = new Map(products.map((p) => [p.id, p]));

  const saleItems: SaleLineItem[] = order.items.slice(0, LIMITS.MAX_SALE_ITEMS).map((item) => {
    const inv = productById.get(item.productId);
    return {
      productId: item.productId,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      unitCost: inv?.costPrice ?? 0,
      lineTotal: item.lineTotal,
    };
  });

  const totalCost = Number(saleItems.reduce((acc, i) => acc + i.unitCost * i.quantity, 0).toFixed(2));
  const posPaymentMethod: PaymentMethod =
    order.paymentMethod === 'transfer' ? 'transfer' : 'cash';

  const saleDoc: Sale = {
    id: saleId,
    receiptNumber,
    storeId: store.id,
    branchId,
    branchName,
    ownerId: store.ownerId,
    memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
    cashierUid: user.uid,
    cashierName: actorName,
    customerName: clampStr(`${order.customerName} (${order.orderNumber})`, LIMITS.NAME_MAX),
    paymentMethod: posPaymentMethod,
    subtotal: order.subtotal,
    discountAmount: 0,
    taxAmount: order.taxAmount + order.deliveryFee,
    totalAmount: order.totalAmount,
    totalCost,
    amountTendered: order.totalAmount,
    changeDue: 0,
    itemCount: order.itemCount,
    items: saleItems,
    status: 'completed',
    saleDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'stores', store.id, 'sales', saleId), saleDoc);
  batch.update(doc(db, 'stores', store.id, 'onlineOrders', order.id), {
    status: 'fulfilled',
    saleId,
    receiptNumber,
    updatedAt: serverTimestamp(),
  });

  const catalogUpdates: Array<{ productId: string; stockQty: number; isActive: boolean }> = [];

  for (const item of order.items) {
    const product = productById.get(item.productId);
    if (!product) continue;
    const counters = normalizeDailyCounters(product, today);
    const newQty = Math.max(0, product.stockQty - item.quantity);

    batch.update(doc(db, 'stores', store.id, 'products', product.id), {
      stockQty: newQty,
      openingStockToday: counters.openingStockToday,
      goodsInToday: counters.goodsInToday,
      goodsOutToday: counters.goodsOutToday + item.quantity,
      lastResetDate: today,
      updatedAt: serverTimestamp(),
    });

    catalogUpdates.push({ productId: product.id, stockQty: newQty, isActive: newQty > 0 });

    const movId = createSafeId('mov');
    batch.set(doc(db, 'stores', store.id, 'movements', movId), {
      id: movId,
      storeId: store.id,
      branchId: product.branchId,
      branchName: clampStr(
        branches.find((b) => b.id === product.branchId)?.name || branchName,
        LIMITS.NAME_MAX
      ),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      ownerId: store.ownerId,
      memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
      type: 'sale_out',
      quantity: item.quantity,
      previousQty: product.stockQty,
      newQty,
      unitCost: product.costPrice,
      reference: receiptNumber,
      supplierOrNote: clampStr(`Online Order ${order.orderNumber} (${order.fulfillmentType})`, LIMITS.NOTE_MAX),
      actorUid: user.uid,
      actorName,
      movementDate: today,
      createdAt: serverTimestamp(),
    });

    if (newQty <= product.reorderLevel) {
      const alertId = `alert_${product.id}`;
      batch.set(doc(db, 'stores', store.id, 'alerts', alertId), {
        id: alertId,
        storeId: store.id,
        branchId: product.branchId,
        branchName: clampStr(
          branches.find((b) => b.id === product.branchId)?.name || branchName,
          LIMITS.NAME_MAX
        ),
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        ownerId: store.ownerId,
        memberUids: store.memberUids.slice(0, LIMITS.MAX_MEMBERS),
        currentQty: newQty,
        reorderLevel: product.reorderLevel,
        severity: newQty === 0 ? 'critical' : 'low',
        acknowledged: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const { queuedOffline } = await commitWithOfflineSupport(
    () => batch.commit(),
    OperationType.WRITE,
    `stores/${store.id}/onlineOrders/${order.id}`,
    onOfflineQueued
  );

  completedCatalogSyncSignatures.delete(store.id);
  void syncCatalogStockBestEffort(store.id, catalogUpdates);

  return {
    sale: {
      ...saleDoc,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    queuedOffline,
  };
}
