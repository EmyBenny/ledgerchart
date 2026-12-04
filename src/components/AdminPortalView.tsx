import React, { useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import {
  ExternalLink,
  LogOut,
  Moon,
  Package,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Store as StoreIcon,
  Sun,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { InventoryView } from './InventoryView';
import { OnlineStorePortalView } from './OnlineStorePortalView';
import { TeamAndSecurityView } from './TeamAndSecurityView';
import type {
  Branch,
  OnlineOrder,
  Product,
  Sale,
  StaffInvite,
  StaffMember,
  Store,
  StorefrontConfig,
  UserPrivateSecurity,
  UserRole,
} from '../types';

interface AdminPortalViewProps {
  stores: Store[];
  activeStore: Store;
  branches: Branch[];
  products: Product[];
  inventoryReady?: boolean;
  storefront: StorefrontConfig | null;
  onlineOrders: OnlineOrder[];
  staff: StaffMember[];
  invites: StaffInvite[];
  user: User;
  role: UserRole;
  security: UserPrivateSecurity | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSelectStore: (storeId: string) => void;
  onGoToOnlineStore: () => void;
  onOpenStorePreview: () => void;
  onGoToLedgerCartPortal: () => void;
  onOrderFulfilled: (sale: Sale, queuedOffline?: boolean) => void;
  onOfflineQueued?: () => void;
}

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  stores,
  activeStore,
  branches,
  products,
  inventoryReady = true,
  storefront,
  onlineOrders,
  staff,
  invites,
  user,
  role,
  security,
  darkMode,
  onToggleDarkMode,
  onSelectStore,
  onGoToOnlineStore,
  onOpenStorePreview,
  onGoToLedgerCartPortal,
  onOrderFulfilled,
  onOfflineQueued,
}) => {
  const [adminSection, setAdminSection] = useState<'storefront' | 'inventory' | 'team'>('storefront');

  if (role === 'cashier') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Admin Portal Restricted
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Cashier accounts operate inside the LedgerCart Portal for POS selling and receipt
            issuance. Only Store Owners and Managers can administer the Online Store.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={onGoToLedgerCartPortal}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              Open LedgerCart Portal
            </button>
            <button
              type="button"
              onClick={onGoToOnlineStore}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <StoreIcon className="w-4 h-4" />
              View Online Store
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeOrdersCount = onlineOrders.filter(
    (o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready'
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Dedicated Admin Portal Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <SlidersHorizontal className="w-4 h-4 text-teal-400 shrink-0" />
              <span className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap">
                Admin Portal
              </span>
              <span className="hidden sm:inline text-slate-500" aria-hidden="true">
                ·
              </span>
              {stores.length > 1 ? (
                <select
                  value={activeStore.id}
                  onChange={(e) => onSelectStore(e.target.value)}
                  aria-label="Select store"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-100"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="hidden sm:inline text-xs font-medium text-slate-300 truncate">
                  {activeStore.name}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToOnlineStore}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Online Store</span>
              <span className="sm:hidden">Store</span>
            </button>

            <button
              type="button"
              onClick={onGoToLedgerCartPortal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden sm:inline">LedgerCart Portal</span>
              <span className="sm:hidden">LedgerCart</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Admin Portal Section Navigation */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-8 h-12 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAdminSection('storefront')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminSection === 'storefront'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <StoreIcon className="w-3.5 h-3.5" />
              <span>Online Store Control</span>
              {activeOrdersCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-bold">
                  ({activeOrdersCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setAdminSection('inventory')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                adminSection === 'inventory'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Items &amp; Inventory ({products.filter((p) => p.isActive).length})</span>
            </button>

            {role === 'owner' && (
              <button
                type="button"
                onClick={() => setAdminSection('team')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  adminSection === 'team'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Team &amp; MFA</span>
              </button>
            )}
          </div>

          <p className="hidden lg:block text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Signed in as{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200 capitalize">{role}</span>
            {' · '}
            Items sync automatically across Admin, Inventory &amp; Online Store
          </p>
        </div>
      </div>

      {/* Active Admin Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto p-4 lg:p-8">
        {adminSection === 'storefront' && (
          <OnlineStorePortalView
            store={activeStore}
            branches={branches}
            products={products}
            inventoryReady={inventoryReady}
            storefront={storefront}
            onlineOrders={onlineOrders}
            user={user}
            onOpenLivePreview={onOpenStorePreview}
            onOrderFulfilled={onOrderFulfilled}
            onOfflineQueued={onOfflineQueued}
          />
        )}

        {adminSection === 'inventory' && (
          <InventoryView
            store={activeStore}
            branches={branches}
            activeBranchId={branches[0]?.id || 'all'}
            products={products}
            user={user}
            role={role}
            onOfflineQueued={onOfflineQueued || (() => {})}
          />
        )}

        {adminSection === 'team' && role === 'owner' && (
          <TeamAndSecurityView
            store={activeStore}
            branches={branches}
            staff={staff}
            invites={invites}
            user={user}
            role={role}
            security={security}
          />
        )}
      </main>
    </div>
  );
};
