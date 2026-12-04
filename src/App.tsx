import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  FileSpreadsheet,
  LogOut,
  Menu,
  Moon,
  Package,
  Receipt,
  ShoppingCart,
  SlidersHorizontal,
  Store as StoreIcon,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AdminPortalView } from './components/AdminPortalView';
import { AnalyticsView } from './components/AnalyticsView';
import {
  AuthSignInScreen,
  EmailVerificationScreen,
  MfaChallengeScreen,
  StaffRevokedScreen,
  WorkspaceOnboardingScreen,
} from './components/AuthGate';
import { BranchesView } from './components/BranchesView';
import { CustomerStorefrontPage } from './components/CustomerStorefrontPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventoryView } from './components/InventoryView';
import { MovementsView } from './components/MovementsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { POSBillingView } from './components/POSBillingView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReceiptModal } from './components/ReceiptModal';
import { ReceiptsView } from './components/ReceiptsView';
import { ReportsView } from './components/ReportsView';
import {
  StoreLoadingCinematic,
  type StoreLoadStage,
} from './components/StoreLoadingCinematic';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  auth,
  db,
  firebaseConfigDiagnostic,
  firebaseInitError,
  handleFirestoreError,
  invalidFirebaseEnvVars,
  isFirebaseConfigured,
  missingFirebaseEnvVars,
  OperationType,
  usingDefaultFirebaseEnvVars,
} from './lib/firebase';
import {
  dispatchOrderEmailAlert,
  playOrderAlertChime,
  sendNewOrderPushNotification,
} from './lib/notifications';
import { hashStaffEmail } from './lib/staffAuth';
import {
  ensureUserDocuments,
  syncAllInventoryToStorefrontBestEffort,
  syncMemberUidsAcrossStore,
  updateActiveWorkspace,
} from './lib/storeOperations';
import {
  ID_REGEX,
  type AppPortal,
  type Branch,
  type LowStockAlert,
  type NavTab,
  type OnlineOrder,
  type Product,
  type Sale,
  type StaffDirectoryEntry,
  type StaffInvite,
  type StaffMember,
  type StockMovement,
  type Store,
  type StorefrontConfig,
  type StoreNotificationSettings,
  type UserPrivateSecurity,
  type UserPublicProfile,
  type UserRole,
} from './types';

function readInitialRoute(): { portal: AppPortal; shopStoreId: string | null } {
  if (typeof window === 'undefined') {
    return { portal: 'store', shopStoreId: null };
  }
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const params = new URLSearchParams(window.location.search);
  const rawShop = params.get('shop')?.trim() || '';
  const validShop = rawShop && ID_REGEX.test(rawShop) && rawShop.length <= 128 ? rawShop : null;
  if (validShop) {
    return { portal: 'store', shopStoreId: validShop };
  }
  if (path === '/adminportal' || path === '/admin') {
    return { portal: 'admin', shopStoreId: null };
  }
  if (path === '/ladgercartportal' || path === '/ledgercartportal' || path === '/ledgercart') {
    return { portal: 'ledgercart', shopStoreId: null };
  }
  const rawPortal = params.get('portal')?.trim().toLowerCase();
  if (rawPortal === 'admin') {
    return { portal: 'admin', shopStoreId: null };
  }
  if (rawPortal === 'ledgercart' || rawPortal === 'ladgercart') {
    return { portal: 'ledgercart', shopStoreId: null };
  }
  return { portal: 'store', shopStoreId: null };
}

function WorkspaceApp() {
  const prefersReducedMotion = useReducedMotion();
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [securityLoaded, setSecurityLoaded] = useState(false);
  const [staffDirEntry, setStaffDirEntry] = useState<StaffDirectoryEntry | null>(null);
  const [staffCheckDone, setStaffCheckDone] = useState(false);

  const [profile, setProfile] = useState<UserPublicProfile | null>(null);
  const [security, setSecurity] = useState<UserPrivateSecurity | null>(null);
  const [mfaVerifiedSession, setMfaVerifiedSession] = useState(false);

  const [stores, setStores] = useState<Store[]>([]);
  const [storesLoaded, setStoresLoaded] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<StaffInvite[]>([]);
  const [introComplete, setIntroComplete] = useState(false);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [sales, setSales] = useState<Sale[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [alerts, setAlerts] = useState<LowStockAlert[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [storeInvites, setStoreInvites] = useState<StaffInvite[]>([]);
  const [storefront, setStorefront] = useState<StorefrontConfig | null>(null);
  const [onlineOrders, setOnlineOrders] = useState<OnlineOrder[]>([]);
  const [notificationSettings, setNotificationSettings] = useState<StoreNotificationSettings | null>(null);
  const [unseenOrderIds, setUnseenOrderIds] = useState<string[]>([]);
  const [latestOrderBanner, setLatestOrderBanner] = useState<OnlineOrder | null>(null);

  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersInitializedStoreRef = useRef<string | null>(null);
  const notificationSettingsRef = useRef<StoreNotificationSettings | null>(null);
  const currentRoleRef = useRef<UserRole>('cashier');
  const activeStoreRef = useRef<Store | null>(null);
  const userRef = useRef<User | null>(null);

  const [initialRoute] = useState(readInitialRoute);
  const [activePortal, setActivePortal] = useState<AppPortal>(initialRoute.portal);
  const [shopStoreId, setShopStoreId] = useState<string | null>(initialRoute.shopStoreId);
  const [previewStorefront, setPreviewStorefront] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<{ sale: Sale; queuedOffline?: boolean } | null>(null);

  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ledgercart_theme') === 'dark';
    }
    return false;
  });

  const { isOnline, pendingSyncCount, registerPendingWrite } = useOnlineStatus();

  const navigateToPortal = useCallback((nextPortal: AppPortal, nextShopId?: string | null) => {
    setPreviewStorefront(false);
    setMobileMenuOpen(false);
    setActivePortal(nextPortal);

    const resolvedShop =
      nextPortal === 'store' && nextShopId && ID_REGEX.test(nextShopId) ? nextShopId : null;
    setShopStoreId(resolvedShop);

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('shop');
      url.searchParams.delete('portal');
      if (nextPortal === 'admin') {
        url.pathname = '/adminportal';
      } else if (nextPortal === 'ledgercart') {
        url.pathname = '/ladgercartportal';
      } else {
        url.pathname = '/';
        if (resolvedShop) {
          url.searchParams.set('shop', resolvedShop);
        }
      }
      window.history.pushState({}, '', url.toString());
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = readInitialRoute();
      setActivePortal(next.portal);
      setShopStoreId(next.shopStoreId);
      setPreviewStorefront(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const reportAsyncFirestoreError = useCallback(
    (err: unknown, op: OperationType, path: string | null) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (thrown) {
        setFatalError(thrown instanceof Error ? thrown : new Error(String(thrown)));
      }
    },
    []
  );

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('ledgercart_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('ledgercart_theme', 'light');
    }
  }, [darkMode]);

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setMfaVerifiedSession(false);
      setIntroComplete(false);

      if (!nextUser) {
        setUser(null);
        setEmailVerified(false);
        setProfile(null);
        setSecurity(null);
        setSecurityLoaded(false);
        setStaffDirEntry(null);
        setStaffCheckDone(true);
        setStores([]);
        setStoresLoaded(false);
        setPreviewStorefront(false);
        setAuthChecked(true);
        return;
      }

      setSecurityLoaded(false);
      setStoresLoaded(false);
      setStaffDirEntry(null);
      setStaffCheckDone(false);
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser.emailVerified));
      setAuthChecked(true);
    });
    return () => unsub();
  }, []);

  // 1b. Resolve whether signed-in user is an owner-appointed staff member
  useEffect(() => {
    if (!user || !user.email) {
      setStaffDirEntry(null);
      setStaffCheckDone(true);
      return;
    }

    let active = true;
    setStaffCheckDone(false);
    void hashStaffEmail(user.email)
      .then((emailHash) => getDoc(doc(db, 'staffDirectory', emailHash)))
      .then((snap) => {
        if (!active) return;
        setStaffDirEntry(snap.exists() ? (snap.data() as StaffDirectoryEntry) : null);
        setStaffCheckDone(true);
      })
      .catch(() => {
        if (!active) return;
        setStaffDirEntry(null);
        setStaffCheckDone(true);
      });

    return () => {
      active = false;
    };
  }, [user]);

  const isAppointedStaff = Boolean(
    staffDirEntry && (staffDirEntry.status === 'active' || staffDirEntry.staffUid === user?.uid)
  );
  const isStaffRevoked = Boolean(staffDirEntry && staffDirEntry.status === 'revoked');
  const canAccessWorkspace = Boolean(
    user && (emailVerified || (staffCheckDone && isAppointedStaff && !isStaffRevoked))
  );

  // 2. Ensure User Documents & Attach Real-time Listeners
  useEffect(() => {
    if (!user || !canAccessWorkspace) return;

    let active = true;
    void ensureUserDocuments(user, { skipPrivateSecurity: !emailVerified })
      .then((docs) => {
        if (!active) return;
        setProfile((prev) => prev ?? docs.profile);
        setSecurity((prev) => prev ?? docs.security);
        setSecurityLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid, 'public', 'profile'),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserPublicProfile);
        }
      },
      (err) => reportAsyncFirestoreError(err, OperationType.GET, `users/${user.uid}/public/profile`)
    );

    let unsubSecurity = () => {};
    if (emailVerified) {
      unsubSecurity = onSnapshot(
        doc(db, 'users', user.uid, 'private', 'security'),
        (snap) => {
          if (snap.exists()) {
            setSecurity(snap.data() as UserPrivateSecurity);
            setSecurityLoaded(true);
          }
        },
        (err) => reportAsyncFirestoreError(err, OperationType.GET, `users/${user.uid}/private/security`)
      );
    } else {
      setSecurity(null);
      setSecurityLoaded(true);
    }

    const storesQuery = query(
      collection(db, 'stores'),
      where('memberUids', 'array-contains', user.uid)
    );
    const unsubStores = onSnapshot(
      storesQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Store);
        setStores(list);
        setStoresLoaded(true);
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, 'stores')
    );

    let unsubInvites = () => {};
    if (emailVerified && user.email) {
      const invQuery = query(
        collectionGroup(db, 'invites'),
        where('email', '==', user.email.toLowerCase()),
        where('status', '==', 'pending')
      );
      unsubInvites = onSnapshot(
        invQuery,
        (snap) => {
          setPendingInvites(snap.docs.map((d) => d.data() as StaffInvite));
        },
        () => {
          setPendingInvites([]);
        }
      );
    } else {
      setPendingInvites([]);
    }

    return () => {
      active = false;
      unsubProfile();
      unsubSecurity();
      unsubStores();
      unsubInvites();
    };
  }, [user, canAccessWorkspace, emailVerified, reportAsyncFirestoreError]);

  const activeStore = useMemo(() => {
    if (stores.length === 0) return null;
    if (profile?.activeStoreId) {
      const matched = stores.find((s) => s.id === profile.activeStoreId);
      if (matched) return matched;
    }
    return stores[0];
  }, [stores, profile?.activeStoreId]);

  const mfaRequired = Boolean(security?.mfaEnabled && !mfaVerifiedSession);

  // 3. Real-time Store Subcollections (Only after security & MFA passed)
  useEffect(() => {
    if (!securityLoaded || !user || !activeStore || mfaRequired) {
      setBranches([]);
      setBranchesLoaded(false);
      setProducts([]);
      setProductsLoaded(false);
      setSales([]);
      setMovements([]);
      setAlerts([]);
      setStaff([]);
      setStoreInvites([]);
      setStorefront(null);
      setOnlineOrders([]);
      return;
    }

    const sid = activeStore.id;
    const uid = user.uid;
    setBranchesLoaded(false);
    setProductsLoaded(false);

    const unsubBranches = onSnapshot(
      query(collection(db, 'stores', sid, 'branches'), where('memberUids', 'array-contains', uid)),
      (snap) => {
        setBranches(snap.docs.map((d) => d.data() as Branch));
        setBranchesLoaded(true);
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/branches`)
    );

    const unsubProducts = onSnapshot(
      query(collection(db, 'stores', sid, 'products'), where('memberUids', 'array-contains', uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Product);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setProducts(list);
        setProductsLoaded(true);
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/products`)
    );

    const unsubSales = onSnapshot(
      query(collection(db, 'stores', sid, 'sales'), where('memberUids', 'array-contains', uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Sale);
        list.sort((a, b) => b.receiptNumber.localeCompare(a.receiptNumber));
        setSales(list);
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/sales`)
    );

    const unsubMovements = onSnapshot(
      query(collection(db, 'stores', sid, 'movements'), where('memberUids', 'array-contains', uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StockMovement);
        list.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setMovements(list);
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/movements`)
    );

    const unsubAlerts = onSnapshot(
      query(collection(db, 'stores', sid, 'alerts'), where('memberUids', 'array-contains', uid)),
      (snap) => setAlerts(snap.docs.map((d) => d.data() as LowStockAlert)),
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/alerts`)
    );

    const unsubStaff =
      activeStore.ownerId === uid
        ? onSnapshot(
            query(collection(db, 'stores', sid, 'staff'), where('ownerId', '==', uid)),
            (snap) => setStaff(snap.docs.map((d) => d.data() as StaffMember)),
            (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/staff`)
          )
        : onSnapshot(
            doc(db, 'stores', sid, 'staff', uid),
            (snap) => setStaff(snap.exists() ? [snap.data() as StaffMember] : []),
            (err) => reportAsyncFirestoreError(err, OperationType.GET, `stores/${sid}/staff/${uid}`)
          );

    let unsubInvites = () => {};
    if (activeStore.ownerId === uid) {
      unsubInvites = onSnapshot(
        query(collection(db, 'stores', sid, 'invites'), where('ownerId', '==', uid)),
        (snap) => setStoreInvites(snap.docs.map((d) => d.data() as StaffInvite)),
        (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/invites`)
      );
    }

    const unsubStorefront = onSnapshot(
      doc(db, 'storefronts', sid),
      (snap) => setStorefront(snap.exists() ? (snap.data() as StorefrontConfig) : null),
      (err) => reportAsyncFirestoreError(err, OperationType.GET, `storefronts/${sid}`)
    );

    const onlineOrdersQuery =
      activeStore.ownerId === uid
        ? query(collection(db, 'stores', sid, 'onlineOrders'), where('ownerId', '==', uid))
        : query(collection(db, 'stores', sid, 'onlineOrders'), where('memberUids', 'array-contains', uid));

    seenOrderIdsRef.current = new Set();
    ordersInitializedStoreRef.current = null;
    setUnseenOrderIds([]);
    setLatestOrderBanner(null);

    const unsubOnlineOrders = onSnapshot(
      onlineOrdersQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as OnlineOrder);
        list.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setOnlineOrders(list);

        if (ordersInitializedStoreRef.current !== sid) {
          seenOrderIdsRef.current = new Set(list.map((o) => o.id));
          ordersInitializedStoreRef.current = sid;
          return;
        }

        const newlyArrived = list.filter(
          (o) => !seenOrderIdsRef.current.has(o.id) && o.status === 'pending'
        );
        list.forEach((o) => seenOrderIdsRef.current.add(o.id));

        if (newlyArrived.length > 0 && currentRoleRef.current !== 'cashier') {
          const newest = newlyArrived[0];
          setLatestOrderBanner(newest);
          setUnseenOrderIds((prev) => Array.from(new Set([...newlyArrived.map((o) => o.id), ...prev])));

          const notifCfg = notificationSettingsRef.current;
          const storeObj = activeStoreRef.current;
          const currentUser = userRef.current;

          if (notifCfg?.pushAlertsEnabled ?? true) {
            void sendNewOrderPushNotification(
              newest,
              storeObj?.name || 'LedgerCart Store',
              storeObj?.currency || '$'
            );
          }
          if (notifCfg?.soundAlertsEnabled ?? true) {
            playOrderAlertChime();
          }
          if ((notifCfg?.emailAlertsEnabled ?? true) && storeObj && currentUser) {
            const recipientEmail = notifCfg?.adminAlertEmail?.trim() || currentUser.email || '';
            if (recipientEmail) {
              for (const ord of newlyArrived) {
                void dispatchOrderEmailAlert({
                  mode: 'admin_resend',
                  storeId: storeObj.id,
                  storeName: storeObj.name,
                  currency: storeObj.currency || '$',
                  order: ord,
                  recipientEmail,
                  user: currentUser,
                });
              }
            }
          }
        }
      },
      (err) => reportAsyncFirestoreError(err, OperationType.LIST, `stores/${sid}/onlineOrders`)
    );

    return () => {
      unsubBranches();
      unsubProducts();
      unsubSales();
      unsubMovements();
      unsubAlerts();
      unsubStaff();
      unsubInvites();
      unsubStorefront();
      unsubOnlineOrders();
    };
  }, [securityLoaded, user, activeStore, mfaRequired, reportAsyncFirestoreError]);

  // Sync memberUids to existing branches/products when owner sees newly joined staff
  useEffect(() => {
    if (!user || !activeStore || activeStore.ownerId !== user.uid) return;
    if (activeStore.memberUids.length > 1) {
      void syncMemberUidsAcrossStore(activeStore);
    }
  }, [user, activeStore]);

  // Automatically sync all active in-stock Inventory/Admin goods into the Online Store catalog
  useEffect(() => {
    if (!user || !activeStore || !securityLoaded || mfaRequired) return;
    if (!branchesLoaded || !productsLoaded || branches.length === 0) return;
    const isOwner = activeStore.ownerId === user.uid;
    const staffEntry = staff.find((s) => s.uid === user.uid);
    const isManager =
      (staffEntry?.status === 'active' && staffEntry.role === 'manager') ||
      (staffDirEntry?.storeId === activeStore.id &&
        staffDirEntry?.status === 'active' &&
        staffDirEntry.role === 'manager');
    if (isOwner || isManager) {
      void syncAllInventoryToStorefrontBestEffort(activeStore, branches, products);
    }
  }, [
    user,
    activeStore,
    securityLoaded,
    mfaRequired,
    branchesLoaded,
    productsLoaded,
    branches,
    products,
    staff,
    staffDirEntry,
  ]);

  const currentStaffRecord = useMemo(() => {
    if (!user) return null;
    return staff.find((s) => s.uid === user.uid) || null;
  }, [staff, user]);

  const currentRole: UserRole = useMemo(() => {
    if (!user || !activeStore) return 'cashier';
    if (activeStore.ownerId === user.uid) return 'owner';
    if (currentStaffRecord && currentStaffRecord.status === 'active') {
      return currentStaffRecord.role;
    }
    if (staffDirEntry && staffDirEntry.storeId === activeStore.id && staffDirEntry.status === 'active') {
      return staffDirEntry.role;
    }
    return 'cashier';
  }, [user, activeStore, currentStaffRecord, staffDirEntry]);

  useEffect(() => {
    notificationSettingsRef.current = notificationSettings;
  }, [notificationSettings]);

  useEffect(() => {
    currentRoleRef.current = currentRole;
  }, [currentRole]);

  useEffect(() => {
    activeStoreRef.current = activeStore;
  }, [activeStore]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    if (!securityLoaded || !user || !activeStore || mfaRequired || currentRole === 'cashier') {
      setNotificationSettings(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'stores', activeStore.id, 'settings', 'notifications'),
      (snap) => {
        setNotificationSettings(snap.exists() ? (snap.data() as StoreNotificationSettings) : null);
      },
      () => {
        setNotificationSettings(null);
      }
    );
    return () => unsub();
  }, [securityLoaded, user, activeStore, mfaRequired, currentRole]);

  const isMemberRevoked = Boolean(
    activeStore &&
      user &&
      activeStore.ownerId !== user.uid &&
      (currentStaffRecord?.status === 'revoked' ||
        (staffDirEntry?.storeId === activeStore.id && staffDirEntry?.status === 'revoked'))
  );

  const assignedBranchScope = useMemo(() => {
    if (currentRole === 'owner') return 'all';
    if (currentStaffRecord?.assignedBranchId) return currentStaffRecord.assignedBranchId;
    if (staffDirEntry && staffDirEntry.storeId === activeStore?.id && staffDirEntry.assignedBranchId) {
      return staffDirEntry.assignedBranchId;
    }
    return 'all';
  }, [currentRole, currentStaffRecord, staffDirEntry, activeStore?.id]);

  const availableBranches = useMemo(() => {
    if (assignedBranchScope && assignedBranchScope !== 'all') {
      const scoped = branches.filter((b) => b.id === assignedBranchScope);
      return scoped.length > 0 ? scoped : branches;
    }
    return branches;
  }, [branches, assignedBranchScope]);

  const activeBranchId = useMemo(() => {
    if (assignedBranchScope && assignedBranchScope !== 'all') {
      return availableBranches[0]?.id || assignedBranchScope;
    }
    if (profile?.activeBranchId) {
      if (profile.activeBranchId === 'all') return 'all';
      if (availableBranches.some((b) => b.id === profile.activeBranchId)) {
        return profile.activeBranchId;
      }
    }
    return availableBranches[0]?.id || 'all';
  }, [assignedBranchScope, availableBranches, profile?.activeBranchId]);

  const unackAlertCount = useMemo(
    () => alerts.filter((a) => !a.acknowledged).length,
    [alerts]
  );

  const activeOnlineOrderCount = useMemo(
    () =>
      onlineOrders.filter(
        (o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready'
      ).length,
    [onlineOrders]
  );

  const navItems: { id: NavTab; label: string; Icon: React.FC<{ className?: string }>; roles: UserRole[] }[] = [
    { id: 'pos', label: 'Sell (Goods Out)', Icon: ShoppingCart, roles: ['owner', 'manager', 'cashier'] },
    { id: 'receipts', label: 'Receipts', Icon: Receipt, roles: ['owner', 'manager', 'cashier'] },
    { id: 'inventory', label: 'Inventory & Goods In', Icon: Package, roles: ['owner', 'manager'] },
    { id: 'movements', label: 'Stock History', Icon: ArrowLeftRight, roles: ['owner', 'manager'] },
    { id: 'analytics', label: 'Analytics', Icon: BarChart3, roles: ['owner', 'manager'] },
    { id: 'reports', label: 'Reports & Export', Icon: FileSpreadsheet, roles: ['owner', 'manager'] },
    { id: 'branches', label: 'Branches', Icon: Building2, roles: ['owner', 'manager'] },
  ];

  const allowedNavItems = useMemo(
    () => navItems.filter((item) => item.roles.includes(currentRole)),
    [currentRole]
  );

  useEffect(() => {
    if (!allowedNavItems.some((i) => i.id === activeTab)) {
      setActiveTab('pos');
    }
  }, [activeTab, allowedNavItems]);

  // Trigger cinematic store-door opening beat once auth & stores are resolved
  const readyForOpening =
    authChecked && Boolean(user) && canAccessWorkspace && securityLoaded && !mfaRequired && storesLoaded;

  useEffect(() => {
    if (!readyForOpening || introComplete) return;
    const delayMs = prefersReducedMotion ? 180 : 680;
    const timer = window.setTimeout(() => {
      setIntroComplete(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [readyForOpening, introComplete, prefersReducedMotion]);

  // PORTAL 1: Online Store (Dedicated Public Storefront at /)
  if (activePortal === 'store' && !previewStorefront) {
    return (
      <CustomerStorefrontPage
        storeId={shopStoreId}
        preferredStoreId={activeStore?.id || null}
        isMerchantPreview={false}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      />
    );
  }

  // Merchant draft preview overlay from Admin Portal
  if (previewStorefront && readyForOpening && activeStore) {
    return (
      <CustomerStorefrontPage
        storeId={activeStore.id}
        isMerchantPreview
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onGoToAdminPortal={() => {
          setPreviewStorefront(false);
          navigateToPortal('admin');
        }}
        onGoToLedgerCartPortal={() => {
          setPreviewStorefront(false);
          navigateToPortal('ledgercart');
        }}
        onExitToApp={() => setPreviewStorefront(false)}
      />
    );
  }

  if (authChecked && !user) {
    return (
      <AuthSignInScreen
        portalTarget={activePortal === 'admin' ? 'admin' : 'ledgercart'}
        onBackToStore={() => navigateToPortal('store')}
        onSwitchTargetPortal={(next) => navigateToPortal(next)}
      />
    );
  }

  if (authChecked && user && !emailVerified && staffCheckDone && isStaffRevoked) {
    return <StaffRevokedScreen email={user.email} status="revoked" />;
  }

  if (authChecked && user && !emailVerified && staffCheckDone && !isAppointedStaff) {
    return (
      <EmailVerificationScreen
        user={user}
        onVerified={() => {
          setEmailVerified(Boolean(auth.currentUser?.emailVerified));
        }}
      />
    );
  }

  if (user && securityLoaded && mfaRequired && security) {
    return (
      <MfaChallengeScreen
        user={user}
        security={security}
        onVerified={() => setMfaVerifiedSession(true)}
      />
    );
  }

  const showCinematicLoader =
    !authChecked || (!emailVerified && !staffCheckDone) || !securityLoaded || !storesLoaded || !introComplete;
  const cinematicStage: StoreLoadStage =
    !authChecked || !staffCheckDone || !securityLoaded
      ? 'auth'
      : !storesLoaded
        ? 'stores'
        : 'opening';

  if (readyForOpening && introComplete && !activeStore && user) {
    if (staffDirEntry && (!emailVerified || isStaffRevoked || staffDirEntry.status === 'pending')) {
      return <StaffRevokedScreen email={user.email} status={staffDirEntry.status} />;
    }
    return (
      <WorkspaceOnboardingScreen
        user={user}
        pendingInvites={pendingInvites}
        onWorkspaceReady={(storeId, branchId) => {
          void updateActiveWorkspace(user.uid, storeId, branchId);
        }}
      />
    );
  }

  if (readyForOpening && introComplete && activeStore && isMemberRevoked && user) {
    return <StaffRevokedScreen email={user.email} status="revoked" />;
  }

  const activeNavMeta = allowedNavItems.find((i) => i.id === activeTab) || allowedNavItems[0];
  const activeBranchName =
    activeBranchId === 'all'
      ? 'All Branches'
      : branches.find((b) => b.id === activeBranchId)?.name || 'Main Branch';

  const handleSelectBranch = (branchId: string) => {
    if (!user || !activeStore) return;
    void updateActiveWorkspace(user.uid, activeStore.id, branchId);
  };

  const handleSelectStore = (storeId: string) => {
    if (!user) return;
    void updateActiveWorkspace(user.uid, storeId, '');
  };

  // PORTAL 3: Admin Portal (Controls the Online Store + Owner-only Team & MFA)
  if (readyForOpening && introComplete && activeStore && user && activePortal === 'admin') {
    return (
      <>
        <AdminPortalView
          stores={stores}
          activeStore={activeStore}
          branches={branches}
          products={products}
          inventoryReady={branchesLoaded && productsLoaded}
          storefront={storefront}
          onlineOrders={onlineOrders}
          notificationSettings={notificationSettings}
          unseenOrderIds={unseenOrderIds}
          latestOrderBanner={latestOrderBanner}
          onDismissOrderBanner={() => setLatestOrderBanner(null)}
          onMarkOrdersSeen={() => {
            setUnseenOrderIds([]);
            setLatestOrderBanner(null);
          }}
          staff={staff}
          invites={storeInvites}
          user={user}
          role={currentRole}
          security={security}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onSelectStore={handleSelectStore}
          onGoToOnlineStore={() => navigateToPortal('store')}
          onOpenStorePreview={() => setPreviewStorefront(true)}
          onGoToLedgerCartPortal={() => navigateToPortal('ledgercart')}
          onOrderFulfilled={(sale, queuedOffline) =>
            setActiveReceipt({ sale, queuedOffline })
          }
          onOfflineQueued={registerPendingWrite}
        />

        {activeReceipt && (
          <ReceiptModal
            sale={activeReceipt.sale}
            store={activeStore}
            queuedOffline={activeReceipt.queuedOffline}
            onClose={() => setActiveReceipt(null)}
          />
        )}

        <OfflineIndicator isOnline={isOnline} pendingSyncCount={pendingSyncCount} />
      </>
    );
  }

  // PORTAL 2: LedgerCart Portal (POS, Receipts, Inventory, Analytics, Reports, Branches)
  return (
    <>
      <AnimatePresence>
        {showCinematicLoader && (
          <StoreLoadingCinematic
            stage={cinematicStage}
            storeName={activeStore?.name}
            branchCount={branches.length}
          />
        )}
      </AnimatePresence>

      {readyForOpening && activeStore && user && (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation (256px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            LedgerCart
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1 text-slate-400 hover:text-slate-700 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Store & Branch Selector */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          {stores.length > 1 ? (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Business
              </label>
              <select
                value={activeStore.id}
                onChange={(e) => handleSelectStore(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeStore.name}
            </p>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Active Location
            </label>
            {assignedBranchScope !== 'all' ? (
              <div className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {availableBranches[0]
                  ? `${availableBranches[0].name} (${availableBranches[0].code})`
                  : 'Assigned Branch'}
              </div>
            ) : (
              <select
                value={activeBranchId}
                onChange={(e) => handleSelectBranch(e.target.value)}
                aria-label="Active location"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Branches ({availableBranches.length})</option>
                {availableBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {allowedNavItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </span>
                {id === 'analytics' && unackAlertCount > 0 && (
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      active ? 'text-teal-100' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {unackAlertCount}
                  </span>
                )}
              </button>
            );
          })}

          {/* Cross-Portal Links */}
          <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-1">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Other Portals
            </p>
            <button
              type="button"
              onClick={() => navigateToPortal('store')}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap transition-colors cursor-pointer"
            >
              <StoreIcon className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <span>Online Store</span>
            </button>

            {currentRole !== 'cashier' && (
              <button
                type="button"
                onClick={() => navigateToPortal('admin')}
                className="w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-4 h-4 shrink-0 text-slate-700 dark:text-slate-300" />
                  <span>Admin Portal</span>
                </span>
                {activeOnlineOrderCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-400">
                    {activeOnlineOrderCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </nav>

        {/* Bottom User Profile */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentStaffRecord?.displayName || profile?.displayName || user.displayName || user.email}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              <span className="capitalize">{currentRole}</span>
              <span aria-hidden="true"> · </span>
              <span>
                {currentRole === 'owner'
                  ? security?.mfaEnabled
                    ? 'MFA Protected'
                    : 'Owner Access'
                  : 'Staff Verified'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (1-row, clean breadcrumbs + functional controls) */}
        <header className="h-14 sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">{activeStore.name} / </span>
              <span className="hidden md:inline">{activeBranchName} / </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                isOnline
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'Synced' : 'Offline'}
            </span>

            {allowedNavItems.some((i) => i.id === 'analytics') && (
              <button
                type="button"
                onClick={() => setActiveTab('analytics')}
                className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="View low stock alerts"
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{unackAlertCount}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigateToPortal('store')}
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <StoreIcon className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              Online Store
            </button>

            {currentRole !== 'cashier' && (
              <button
                type="button"
                onClick={() => navigateToPortal('admin')}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Admin Portal
                {activeOnlineOrderCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px]">({activeOnlineOrderCount})</span>
                )}
              </button>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Live New Online Order Alert Banner in LedgerCart Portal (Owner/Manager) */}
        {currentRole !== 'cashier' && latestOrderBanner && (
          <div className="bg-emerald-700 text-white px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="w-4 h-4 shrink-0 animate-bounce" />
              <span className="font-semibold">
                New Online Order {latestOrderBanner.orderNumber} from {latestOrderBanner.customerName} ({latestOrderBanner.customerPhone})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigateToPortal('admin')}
                className="rounded-md bg-white text-emerald-800 px-3 py-1 font-semibold hover:bg-emerald-50 cursor-pointer"
              >
                View in Admin Portal
              </button>
              <button
                type="button"
                onClick={() => setLatestOrderBanner(null)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
                aria-label="Dismiss order alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active View Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={activeTab}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeTab === 'pos' && (
              <POSBillingView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                onSelectBranch={handleSelectBranch}
                products={products}
                user={user}
                role={currentRole}
                onSaleCompleted={(sale, queuedOffline) =>
                  setActiveReceipt({ sale, queuedOffline })
                }
                onOfflineQueued={registerPendingWrite}
              />
            )}

            {activeTab === 'inventory' && currentRole !== 'cashier' && (
              <InventoryView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                products={products}
                user={user}
                role={currentRole}
                onOfflineQueued={registerPendingWrite}
              />
            )}

            {activeTab === 'movements' && currentRole !== 'cashier' && (
              <MovementsView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                products={products}
                movements={movements}
                user={user}
                role={currentRole}
                onOfflineQueued={registerPendingWrite}
                onGoToSell={() => setActiveTab('pos')}
              />
            )}

            {activeTab === 'analytics' && currentRole !== 'cashier' && (
              <AnalyticsView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                products={products}
                sales={sales}
                movements={movements}
                alerts={alerts}
                user={user}
                security={security}
                onNavigateToInventory={() => setActiveTab('inventory')}
              />
            )}

            {activeTab === 'receipts' && (
              <ReceiptsView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                sales={sales}
                role={currentRole}
                onViewReceipt={(sale) => setActiveReceipt({ sale })}
              />
            )}

            {activeTab === 'reports' && currentRole !== 'cashier' && (
              <ReportsView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                products={products}
                sales={sales}
                movements={movements}
              />
            )}

            {activeTab === 'branches' && currentRole !== 'cashier' && (
              <BranchesView
                store={activeStore}
                branches={availableBranches}
                activeBranchId={activeBranchId}
                onSelectBranch={handleSelectBranch}
                products={products}
                sales={sales}
                user={user}
                role={currentRole}
                onOfflineQueued={registerPendingWrite}
              />
            )}
          </motion.div>
        </main>
      </div>

      {/* Digital Receipt Modal */}
      {activeReceipt && (
        <ReceiptModal
          sale={activeReceipt.sale}
          store={activeStore}
          queuedOffline={activeReceipt.queuedOffline}
          onClose={() => setActiveReceipt(null)}
        />
      )}

      {/* Offline Sync Status Indicator */}
      <OfflineIndicator isOnline={isOnline} pendingSyncCount={pendingSyncCount} />
        </motion.div>
      )}
    </>
  );
}

const ENV_VARS_GUIDE = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_FIRESTORE_DATABASE_ID',
] as const;

function FirebaseSetupNotice({
  missingVars,
  invalidVars,
  usingDefaultVars,
  diagnostic,
  errorMessage,
}: {
  missingVars: string[];
  invalidVars: string[];
  usingDefaultVars: string[];
  diagnostic: string | null;
  errorMessage: string | null;
}) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
            LedgerCart · Deployment Setup
          </p>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Connect Firebase Environment Variables
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            This deployment does not have a bundled{' '}
            <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
              firebase-applet-config.json
            </code>{' '}
            file yet, so it needs your Firebase Web App environment variables configured on your hosting provider.
          </p>
        </div>

        {(errorMessage || diagnostic) && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 space-y-1.5 break-words">
            {errorMessage && <p className="font-mono">{errorMessage}</p>}
            {diagnostic && <p className="font-sans font-medium">{diagnostic}</p>}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Required Environment Variables (
            {missingVars.length > 0
              ? `${missingVars.length} missing`
              : invalidVars.length > 0
                ? `${invalidVars.length} invalid`
                : 'Check values'}
            ):
          </p>
          <ul className="grid grid-cols-1 gap-1.5 text-xs font-mono">
            {ENV_VARS_GUIDE.map((envKey) => {
              const isMissing = missingVars.includes(envKey);
              const isInvalid = invalidVars.includes(envKey);
              const isUsingDefault = !isMissing && !isInvalid && usingDefaultVars.includes(envKey);
              const statusLabel = isMissing
                ? 'Missing'
                : isInvalid
                  ? 'Invalid value'
                  : isUsingDefault
                    ? 'Using default'
                    : 'Set';
              const statusColor = isMissing
                ? 'text-amber-700 dark:text-amber-400'
                : isInvalid
                  ? 'text-rose-700 dark:text-rose-400'
                  : isUsingDefault
                    ? 'text-slate-600 dark:text-slate-400'
                    : 'text-emerald-700 dark:text-emerald-400';

              return (
                <li
                  key={envKey}
                  className="flex items-center justify-between rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <span className="truncate">{envKey}</span>
                  <span className={`text-[11px] font-sans font-semibold ml-2 shrink-0 ${statusColor}`}>
                    {statusLabel}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            Copy your Web App SDK values from <strong>Firebase Console → Project settings → General → Your apps</strong> (and your Firestore database ID from <strong>Firestore Database</strong>).
          </li>
          <li>
            In <strong>Vercel → Project → Settings → Environment Variables</strong>, add the variables above (without wrapping quotes).
          </li>
          <li>
            Redeploy in Vercel so Vite bundles the new values, and add your Vercel domain under <strong>Firebase Console → Authentication → Settings → Authorized domains</strong>.
          </li>
        </ol>
      </div>
    </div>
  );
}

export default function App() {
  if (!isFirebaseConfigured || firebaseInitError || invalidFirebaseEnvVars.length > 0) {
    return (
      <ErrorBoundary>
        <FirebaseSetupNotice
          missingVars={missingFirebaseEnvVars}
          invalidVars={invalidFirebaseEnvVars}
          usingDefaultVars={usingDefaultFirebaseEnvVars}
          diagnostic={firebaseConfigDiagnostic}
          errorMessage={firebaseInitError}
        />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
