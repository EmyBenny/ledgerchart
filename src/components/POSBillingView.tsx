import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Banknote,
  Building2,
  CreditCard,
  Minus,
  PackagePlus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Smartphone,
  Split,
  Trash2,
} from 'lucide-react';
import {
  completePosCheckout,
  seedStarterSupermarketCatalog,
} from '../lib/storeOperations';
import {
  formatCurrency,
  type Branch,
  type PaymentMethod,
  type Product,
  type Sale,
  type Store,
  type UserRole,
} from '../types';

interface POSBillingViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  onSelectBranch: (branchId: string) => void;
  products: Product[];
  user: User;
  role: UserRole;
  onSaleCompleted: (sale: Sale, queuedOffline: boolean) => void;
  onOfflineQueued: () => void;
}

export const POSBillingView: React.FC<POSBillingViewProps> = ({
  store,
  branches,
  activeBranchId,
  onSelectBranch,
  products,
  user,
  role,
  onSaleCompleted,
  onOfflineQueued,
}) => {
  const activeBranches = useMemo(
    () => branches.filter((b) => b.status === 'active'),
    [branches]
  );

  const registerBranch = useMemo(() => {
    if (activeBranchId && activeBranchId !== 'all') {
      const found = activeBranches.find((b) => b.id === activeBranchId);
      if (found) return found;
    }
    return activeBranches[0] || branches[0];
  }, [activeBranchId, activeBranches, branches]);

  const allBranchProducts = useMemo(
    () =>
      products.filter(
        (p) => p.isActive && (!registerBranch || p.branchId === registerBranch.id)
      ),
    [products, registerBranch]
  );

  // Physical store POS only displays items currently in stock
  const branchProducts = useMemo(
    () => allBranchProducts.filter((p) => p.stockQty > 0),
    [allBranchProducts]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    branchProducts.forEach((p) => set.add(p.category));
    return ['All', ...Array.from(set).sort()];
  }, [branchProducts]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [cart, setCart] = useState<{ product: Product; quantity: number }[]>([]);
  const [showExtras, setShowExtras] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [discountInput, setDiscountInput] = useState('0');
  const [tenderedInput, setTenderedInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const c = store.currency || '$';

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchProducts.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [branchProducts, searchQuery, selectedCategory]);

  // Keep cart product references synced with live in-stock inventory (drop sold-out or deleted items)
  const liveCart = useMemo(() => {
    const prodMap = new Map(branchProducts.map((p) => [p.id, p]));
    return cart
      .map((item) => {
        const live = prodMap.get(item.product.id);
        if (!live || live.stockQty <= 0) return null;
        return { product: live, quantity: Math.min(item.quantity, live.stockQty) };
      })
      .filter((item): item is { product: Product; quantity: number } => Boolean(item && item.quantity > 0));
  }, [cart, branchProducts]);

  const subtotal = useMemo(
    () => liveCart.reduce((sum, item) => sum + item.product.sellingPrice * item.quantity, 0),
    [liveCart]
  );
  const discountAmount = Math.min(subtotal, Math.max(0, parseFloat(discountInput) || 0));
  const taxable = Math.max(0, subtotal - discountAmount);
  const taxAmount = Number(((taxable * (store.taxRate || 0)) / 100).toFixed(2));
  const totalAmount = Number((taxable + taxAmount).toFixed(2));
  const parsedTendered = tenderedInput ? parseFloat(tenderedInput) || 0 : totalAmount;
  const changeDue = Math.max(0, parsedTendered - totalAmount);

  const quickCashOptions = useMemo(() => {
    if (totalAmount <= 0) return [];
    const rounded = [
      totalAmount,
      Math.ceil(totalAmount / 5) * 5,
      Math.ceil(totalAmount / 10) * 10,
      Math.ceil(totalAmount / 20) * 20,
      Math.ceil(totalAmount / 50) * 50,
    ].map((v) => Number(v.toFixed(2)));
    return Array.from(new Set(rounded)).slice(0, 4);
  }, [totalAmount]);

  const addToCart = (product: Product) => {
    setFeedbackError(null);
    if (product.stockQty <= 0) {
      setFeedbackError(`${product.name} is currently out of stock at ${registerBranch?.name || 'this branch'}.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const currentQty = prev[idx].quantity;
        if (currentQty >= product.stockQty) {
          setFeedbackError(`Only ${product.stockQty} ${product.unit} available in stock for ${product.name}.`);
          return prev;
        }
        const next = [...prev];
        next[idx] = { product, quantity: currentQty + 1 };
        return next;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateCartQty = (productId: string, nextQty: number) => {
    setFeedbackError(null);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const clamped = Math.min(item.product.stockQty, Math.max(0, nextQty));
          return { ...item, quantity: clamped };
        })
        .filter((item) => item.quantity > 0)
    );
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const exactMatch = branchProducts.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (exactMatch) {
      addToCart(exactMatch);
      setSearchQuery('');
      return;
    }
    if (filteredProducts.length === 1) {
      addToCart(filteredProducts[0]);
      setSearchQuery('');
    }
  };

  const handleCheckout = async () => {
    if (!registerBranch) {
      setFeedbackError('Select an active store branch before billing.');
      return;
    }
    if (liveCart.length === 0) {
      setFeedbackError('Add at least one item to the bill.');
      return;
    }
    if (paymentMethod === 'cash' && tenderedInput && parsedTendered < totalAmount) {
      setFeedbackError(`Amount tendered (${formatCurrency(parsedTendered, c)}) is less than total (${formatCurrency(totalAmount, c)}).`);
      return;
    }

    setProcessing(true);
    setFeedbackError(null);
    try {
      const { sale, queuedOffline } = await completePosCheckout(
        store,
        registerBranch,
        user,
        liveCart,
        {
          customerName,
          paymentMethod,
          discountAmount,
          amountTendered: paymentMethod === 'cash' ? parsedTendered : totalAmount,
        },
        onOfflineQueued
      );
      setCart([]);
      setCustomerName('');
      setDiscountInput('0');
      setTenderedInput('');
      onSaleCompleted(sale, queuedOffline);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleSeedCatalog = async () => {
    if (!registerBranch) return;
    setSeeding(true);
    try {
      await seedStarterSupermarketCatalog(store, registerBranch, user);
    } finally {
      setSeeding(false);
    }
  };

  if (!registerBranch) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Create an active branch in Branch Management to start POS billing.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Product Scanner & Catalog */}
      <div className="xl:col-span-7 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Sell Items (Goods Out)
            </span>
            <span>Tap an item or scan barcode — stock deducts automatically on sale</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Search item name, barcode, or SKU..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
              />
            </div>

            {branches.length > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <Building2 className="w-4 h-4 text-slate-400" />
                <select
                  value={registerBranch.id}
                  onChange={(e) => onSelectBranch(e.target.value)}
                  aria-label="Register branch"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
                >
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Interactive Category Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Selection Grid */}
        {branchProducts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
            <div className="mx-auto h-11 w-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {allBranchProducts.length > 0
                  ? `All items in ${registerBranch.name} are sold out`
                  : `No products in ${registerBranch.name} yet`}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {allBranchProducts.length > 0
                  ? 'Sold-out items are automatically removed from the POS shelf and Online Store. Restock them in Inventory & Goods In or Admin Portal to bring them back.'
                  : 'Add items in the Inventory tab or Admin Portal to start billing right away — every stocked item also syncs to the Online Store.'}
              </p>
            </div>
            {allBranchProducts.length === 0 && (role === 'owner' || role === 'manager') && (
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedCatalog()}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                {seeding ? 'Loading Starter Catalog...' : 'Load 8 Sample Supermarket Items'}
              </button>
            )}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No items match &ldquo;{searchQuery}&rdquo; in {selectedCategory}.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredProducts.map((product) => {
              const outOfStock = product.stockQty <= 0;
              const isLow = product.stockQty > 0 && product.stockQty <= product.reorderLevel;
              const inCart = liveCart.find((i) => i.product.id === product.id)?.quantity || 0;

              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addToCart(product)}
                  className={`text-left rounded-xl border p-4 transition-colors flex flex-col justify-between gap-3 ${
                    outOfStock
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 opacity-60 cursor-not-allowed'
                      : inCart > 0
                        ? 'border-teal-600 bg-teal-50/40 dark:bg-teal-950/20 cursor-pointer'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-600 dark:hover:border-teal-500 cursor-pointer'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {product.name}
                      </h4>
                      {inCart > 0 && (
                        <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400 shrink-0">
                          ×{inCart}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span>{product.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{product.sku}</span>
                    </p>
                  </div>

                  <div className="flex items-end justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatCurrency(product.sellingPrice, c)}
                    </span>
                    <span
                      className={`text-xs font-medium tabular-nums ${
                        outOfStock
                          ? 'text-red-600 dark:text-red-400'
                          : isLow
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {outOfStock
                        ? 'Out of stock'
                        : `${product.stockQty} ${product.unit} left`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Checkout Register & Digital Bill */}
      <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden sticky top-20">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShoppingCart className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Customer Sale · {registerBranch.code}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {liveCart.reduce((s, i) => s + i.quantity, 0)} items · Deducts stock &amp; prints receipt
              </p>
            </div>
          </div>
          {liveCart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {feedbackError && (
            <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {feedbackError}
            </div>
          )}

          {/* Cart Items */}
          {liveCart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              Tap items on the left to start ringing up a sale.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {liveCart.map(({ product, quantity }) => (
                <div key={product.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {product.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatCurrency(product.sellingPrice, c)} / {product.unit} · {product.stockQty} avail
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(product.id, quantity - 1)}
                      className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label={`Decrease ${product.name} quantity`}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={product.stockQty}
                      value={quantity}
                      onChange={(e) => updateCartQty(product.id, parseInt(e.target.value, 10) || 1)}
                      aria-label={`${product.name} quantity`}
                      className="w-11 text-center font-mono text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-1 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => updateCartQty(product.id, quantity + 1)}
                      className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label={`Increase ${product.name} quantity`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="w-20 text-right shrink-0">
                    <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatCurrency(product.sellingPrice * quantity, c)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => updateCartQty(product.id, 0)}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Remove ${product.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Optional Customer & Discount Toggle */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowExtras(!showExtras)}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {showExtras ? 'Hide customer & discount' : '+ Add customer name or discount'}
            </button>

            {showExtras && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Walk-in Customer"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Discount ({c})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Payment Method */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Payment Method
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'cash', label: 'Cash', Icon: Banknote },
                  { id: 'card', label: 'Card', Icon: CreditCard },
                  { id: 'transfer', label: 'Transfer', Icon: Smartphone },
                  { id: 'split', label: 'Split', Icon: Split },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 px-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    paymentMethod === id
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'cash' && (
            <div className="space-y-2.5">
              {quickCashOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                    Quick cash:
                  </span>
                  {quickCashOptions.map((amt, idx) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setTenderedInput(amt.toFixed(2))}
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        Number(tenderedInput) === amt
                          ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {idx === 0 ? `Exact (${formatCurrency(amt, c)})` : formatCurrency(amt, c)}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Cash Received ({c})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={tenderedInput}
                    onChange={(e) => setTenderedInput(e.target.value)}
                    placeholder={totalAmount.toFixed(2)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Change Due</span>
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(changeDue, c)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Totals Breakdown */}
          <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatCurrency(subtotal, c)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Discount</span>
                <span className="font-mono tabular-nums">-{formatCurrency(discountAmount, c)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Tax ({store.taxRate}%)</span>
              <span className="font-mono tabular-nums">{formatCurrency(taxAmount, c)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-200 dark:border-slate-800">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatCurrency(totalAmount, c)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={processing || liveCart.length === 0}
            onClick={() => void handleCheckout()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Receipt className="w-4 h-4" />
            {processing ? 'Completing Sale...' : `Complete Sale · ${formatCurrency(totalAmount, c)}`}
          </button>
        </div>
      </div>
    </div>
  );
};
