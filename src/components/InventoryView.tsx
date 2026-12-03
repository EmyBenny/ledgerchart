import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Edit3,
  PackagePlus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  createProductWithInitialStock,
  deleteProduct,
  recordGoodsIn,
  recordStockAdjustment,
  seedStarterSupermarketCatalog,
  updateProductDetails,
} from '../lib/storeOperations';
import {
  formatCurrency,
  getTodayDateString,
  type Branch,
  type Product,
  type Store,
  type UserRole,
} from '../types';

interface InventoryViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  products: Product[];
  user: User;
  role: UserRole;
  onOfflineQueued: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  store,
  branches,
  activeBranchId,
  products,
  user,
  role,
  onOfflineQueued,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'all');

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [restockTarget, setRestockTarget] = useState<Product | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [seeding, setSeeding] = useState(false);

  const canManageStock = role === 'owner' || role === 'manager';
  const canDelete = role === 'owner' || role === 'manager';
  const c = store.currency || '$';
  const today = getTodayDateString();
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const categories = useMemo(() => {
    const s = new Set<string>();
    products.forEach((p) => s.add(p.category));
    return ['All', ...Array.from(s).sort()];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (branchFilter !== 'all' && p.branchId !== branchFilter) return false;
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (statusFilter === 'in_stock' && p.stockQty <= p.reorderLevel) return false;
      if (statusFilter === 'low' && (p.stockQty === 0 || p.stockQty > p.reorderLevel)) return false;
      if (statusFilter === 'out' && p.stockQty !== 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, branchFilter, categoryFilter, statusFilter, search]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, p) => {
        const isToday = p.lastResetDate === today;
        acc.remainingUnits += p.stockQty;
        acc.costValue += p.stockQty * p.costPrice;
        acc.retailValue += p.stockQty * p.sellingPrice;
        acc.goodsInToday += isToday ? p.goodsInToday : 0;
        acc.goodsOutToday += isToday ? p.goodsOutToday : 0;
        if (p.stockQty <= p.reorderLevel) acc.lowCount += 1;
        return acc;
      },
      {
        remainingUnits: 0,
        costValue: 0,
        retailValue: 0,
        goodsInToday: 0,
        goodsOutToday: 0,
        lowCount: 0,
      }
    );
  }, [filtered, today]);

  const lowStockItems = useMemo(
    () =>
      filtered
        .filter((p) => p.stockQty <= p.reorderLevel)
        .sort((a, b) => a.stockQty - b.stockQty),
    [filtered]
  );

  const handleSeed = async () => {
    const targetBranch =
      (branchFilter !== 'all' ? branchMap.get(branchFilter) : undefined) || branches[0];
    if (!targetBranch) return;
    setSeeding(true);
    try {
      await seedStarterSupermarketCatalog(store, targetBranch, user);
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Daily Remaining Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Items Remaining</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {totals.remainingUnits.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Across {filtered.length} products
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Today&apos;s In &amp; Out</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            +{totals.goodsInToday} / -{totals.goodsOutToday}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Restocked in vs Sold out
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Stock Value</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(totals.costValue, c)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Selling worth: {formatCurrency(totals.retailValue, c)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Need Restocking</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              totals.lowCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {totals.lowCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Low or out of stock
          </p>
        </div>
      </div>

      {/* Smart Low-Stock Quick Restock Assistant */}
      {canManageStock && lowStockItems.length > 0 && statusFilter !== 'low' && statusFilter !== 'out' && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
              Smart Restock Assistant · {lowStockItems.length}{' '}
              {lowStockItems.length === 1 ? 'item is' : 'items are'} running low
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300/90">
              Click any item below to quickly add Goods In stock.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {lowStockItems.slice(0, 3).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRestockTarget(item)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-teal-600 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span className="truncate max-w-[150px]">{item.name}</span>
                <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                  ({item.stockQty} left)
                </span>
              </button>
            ))}
            {lowStockItems.length > 3 && (
              <button
                type="button"
                onClick={() => setStatusFilter('low')}
                className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline px-2 cursor-pointer"
              >
                View all {lowStockItems.length}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items by name, category, barcode, or supplier..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filter by branch"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Categories' : cat}
                </option>
              ))}
            </select>

            {canManageStock && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                Add New Item
              </button>
            )}
          </div>
        </div>

        {/* Status Segmented Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
          {(
            [
              { id: 'all', label: 'All Stock' },
              { id: 'in_stock', label: 'Healthy' },
              { id: 'low', label: 'Low Stock' },
              { id: 'out', label: 'Out of Stock' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {products.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Your inventory ledger is empty. Add your first product or load sample supermarket stock.
            </p>
            {canManageStock && (
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  Add First Product
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeed()}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {seeding ? 'Loading...' : 'Load Sample Catalog'}
                </button>
              </div>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No inventory items match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4 text-right">Selling Price</th>
                  <th className="py-3 px-4 text-right">Started</th>
                  <th className="py-3 px-4 text-right">Goods In</th>
                  <th className="py-3 px-4 text-right">Sold (Out)</th>
                  <th className="py-3 px-4 text-right">Remaining</th>
                  <th className="py-3 px-4">Status</th>
                  {canManageStock && <th className="py-3 px-4 text-right">Quick Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((p) => {
                  const isToday = p.lastResetDate === today;
                  const openToday = isToday ? p.openingStockToday : p.stockQty;
                  const inToday = isToday ? p.goodsInToday : 0;
                  const outToday = isToday ? p.goodsOutToday : 0;
                  const branchName = branchMap.get(p.branchId)?.name || p.branchId;
                  const isOut = p.stockQty === 0;
                  const isLow = p.stockQty > 0 && p.stockQty <= p.reorderLevel;

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{p.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{p.sku}</span>
                          {p.supplier && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{p.supplier}</span>
                            </>
                          )}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {branchName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatCurrency(p.sellingPrice, c)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {openToday}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        +{inToday}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        -{outToday}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {p.stockQty} {p.unit}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            isOut
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'In Stock'}
                        </span>
                      </td>
                      {canManageStock && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setRestockTarget(p)}
                              title="Receive new stock (Goods In)"
                              className="inline-flex items-center gap-1 rounded-md border border-teal-600/30 bg-teal-50/70 dark:bg-teal-950/40 px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer"
                            >
                              <ArrowDownToLine className="w-3 h-3" />
                              Restock
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdjustTarget(p)}
                              title="Record damaged, expired, or count fix"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <ArrowUpFromLine className="w-3 h-3" />
                              Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProduct(p)}
                              title="Edit item details"
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void deleteProduct(store.id, p.id)}
                                title="Delete item"
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {(showAddModal || editingProduct) && (
        <ProductFormModal
          store={store}
          branches={branches}
          defaultBranchId={branchFilter !== 'all' ? branchFilter : branches[0]?.id || ''}
          product={editingProduct}
          user={user}
          onClose={() => {
            setShowAddModal(false);
            setEditingProduct(null);
          }}
          onOfflineQueued={onOfflineQueued}
        />
      )}

      {/* Restock (Goods In) Modal */}
      {restockTarget && (
        <RestockModal
          store={store}
          branch={branchMap.get(restockTarget.branchId) || branches[0]}
          product={restockTarget}
          user={user}
          onClose={() => setRestockTarget(null)}
          onOfflineQueued={onOfflineQueued}
        />
      )}

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <AdjustmentModal
          store={store}
          branch={branchMap.get(adjustTarget.branchId) || branches[0]}
          product={adjustTarget}
          user={user}
          onClose={() => setAdjustTarget(null)}
          onOfflineQueued={onOfflineQueued}
        />
      )}
    </div>
  );
};

export interface ProductFormModalProps {
  store: Store;
  branches: Branch[];
  defaultBranchId: string;
  product: Product | null;
  user: User;
  onClose: () => void;
  onOfflineQueued?: () => void;
}

const QUICK_CATEGORIES = ['Groceries', 'Beverages', 'Dairy & Chilled', 'Bakery', 'Fresh Produce', 'Snacks', 'Household'];
const QUICK_UNITS = ['pcs', 'btl', 'bag', 'pack', 'kg', 'box'];

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  store,
  branches,
  defaultBranchId,
  product,
  user,
  onClose,
  onOfflineQueued,
}) => {
  const [branchId, setBranchId] = useState(product?.branchId || defaultBranchId);
  const [name, setName] = useState(product?.name || '');
  const [sku, setSku] = useState(product?.sku || `SKU-${Date.now().toString().slice(-5)}`);
  const [barcode, setBarcode] = useState(product?.barcode || '');
  const [category, setCategory] = useState(product?.category || 'Groceries');
  const [unit, setUnit] = useState(product?.unit || 'pcs');
  const [costPrice, setCostPrice] = useState(product ? String(product.costPrice) : '');
  const [sellingPrice, setSellingPrice] = useState(product ? String(product.sellingPrice) : '');
  const [stockQty, setStockQty] = useState(product ? String(product.stockQty) : '10');
  const [reorderLevel, setReorderLevel] = useState(String(product?.reorderLevel ?? 10));
  const [supplier, setSupplier] = useState(product?.supplier || '');
  const [showMore, setShowMore] = useState(Boolean(product));
  const [saving, setSaving] = useState(false);

  const parsedCost = parseFloat(costPrice) || 0;
  const parsedSell = parseFloat(sellingPrice) || 0;
  const profitPerUnit = parsedSell - parsedCost;
  const marginPct = parsedSell > 0 ? Math.round((profitPerUnit / parsedSell) * 100) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const safeSku = sku.trim() || `SKU-${Date.now().toString().slice(-5)}`;
      if (product) {
        const matchedBranch = branches.find((b) => b.id === product.branchId) || branches[0];
        await updateProductDetails(
          store.id,
          product.id,
          {
            sku: safeSku,
            barcode,
            name,
            category,
            unit,
            costPrice: parsedCost,
            sellingPrice: parsedSell,
            reorderLevel: parseFloat(reorderLevel) || 0,
            supplier,
            isActive: true,
          },
          onOfflineQueued,
          {
            store,
            branchName: matchedBranch?.name || 'Main Branch',
            branchId: product.branchId,
            stockQty: product.stockQty,
          }
        );
      } else {
        const branch = branches.find((b) => b.id === branchId) || branches[0];
        if (!branch) return;
        await createProductWithInitialStock(
          store,
          branch,
          user,
          {
            sku: safeSku,
            barcode,
            name,
            category,
            unit,
            costPrice: parsedCost,
            sellingPrice: parsedSell,
            stockQty: parseFloat(stockQty) || 0,
            reorderLevel: parseFloat(reorderLevel) || 0,
            supplier,
          },
          onOfflineQueued
        );
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {product ? 'Edit Item' : 'Add New Shop Item'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {product ? 'Update pricing or item details.' : 'Enter the basics — SKU and low-stock alert are filled automatically.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!product && branches.length > 1 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Shop Location
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Item Name
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Organic Whole Milk 1L"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Category
            </label>
            <input
              type="text"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {QUICK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    category === cat
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cost Price ({store.currency})
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Selling Price ({store.currency})
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {parsedSell > 0 && (
            <p
              className={`text-xs font-medium tabular-nums ${
                profitPerUnit >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              Estimated profit: {formatCurrency(profitPerUnit, store.currency)} per {unit || 'unit'} ({marginPct}% margin)
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            {!product && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Starting Quantity
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>
            )}

            <div className={product ? 'col-span-2' : ''}>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Unit
              </label>
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="pcs, kg, btl"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {QUICK_UNITS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      unit === u
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowMore(!showMore)}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {showMore ? 'Hide optional details' : '+ Optional details (SKU, barcode, supplier, low-stock alert)'}
            </button>

            {showMore && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SKU
                  </label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Barcode
                  </label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Optional EAN/UPC"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Low-Stock Alert Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={reorderLevel}
                    onChange={(e) => setReorderLevel(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supplier
                  </label>
                  <input
                    type="text"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="Wholesale distributor"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : product ? 'Save Changes' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface RestockModalProps {
  store: Store;
  branch: Branch;
  product: Product;
  user: User;
  onClose: () => void;
  onOfflineQueued?: () => void;
}

export const RestockModal: React.FC<RestockModalProps> = ({
  store,
  branch,
  product,
  user,
  onClose,
  onOfflineQueued,
}) => {
  const suggestedQty = Math.max(10, (product.reorderLevel || 10) * 2 - product.stockQty);
  const [quantity, setQuantity] = useState(String(suggestedQty));
  const [unitCost, setUnitCost] = useState(String(product.costPrice));
  const [reference, setReference] = useState(`PO-${Date.now().toString().slice(-5)}`);
  const [supplier, setSupplier] = useState(product.supplier || '');
  const [showDetails, setShowDetails] = useState(false);
  const [saving, setSaving] = useState(false);

  const qtyNum = Math.max(0, parseInt(quantity, 10) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await recordGoodsIn(
        store,
        branch,
        product,
        user,
        {
          quantity: qtyNum || 1,
          unitCost: parseFloat(unitCost) || product.costPrice,
          reference,
          supplierOrNote: supplier || 'Restock delivery',
        },
        onOfflineQueued
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Restock Item (Goods In)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {product.name} · Currently left:{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {product.stockQty} {product.unit}
              </span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              How many {product.unit} arrived?
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 25, 50, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQuantity(String(preset))}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium cursor-pointer ${
                    qtyNum === preset
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  +{preset}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="1"
              required
              autoFocus
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
              New remaining stock: {product.stockQty} → {product.stockQty + qtyNum} {product.unit}
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {showDetails ? 'Hide cost & supplier details' : '+ Edit cost price, supplier, or invoice #'}
            </button>

            {showDetails && (
              <div className="space-y-3 mt-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Unit Cost ({store.currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={unitCost}
                      onChange={(e) => setUnitCost(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Invoice / Ref #
                    </label>
                    <input
                      type="text"
                      required
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supplier / Note
                  </label>
                  <input
                    type="text"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="Supplier or delivery note"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : `Add +${qtyNum} Stock`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface AdjustmentModalProps {
  store: Store;
  branch: Branch;
  product: Product;
  user: User;
  onClose: () => void;
  onOfflineQueued?: () => void;
}

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({
  store,
  branch,
  product,
  user,
  onClose,
  onOfflineQueued,
}) => {
  const [direction, setDirection] = useState<'out' | 'in'>('out');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('Damaged or expired units');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await recordStockAdjustment(
        store,
        branch,
        product,
        user,
        {
          direction,
          quantity: parseInt(quantity, 10) || 1,
          reference: `ADJ-${Date.now().toString().slice(-5)}`,
          note,
        },
        onOfflineQueued
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Stock Adjustment
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {product.name} · Current: {product.stockQty} {product.unit}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('out')}
              className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                direction === 'out'
                  ? 'border-red-600 bg-red-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Goods Out (Deduct)
            </button>
            <button
              type="button"
              onClick={() => setDirection('in')}
              className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                direction === 'in'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Audit Count Add (+)
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Quantity
            </label>
            <input
              type="number"
              min="1"
              max={direction === 'out' ? Math.max(1, product.stockQty) : 100000}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Reason / Note
            </label>
            <input
              type="text"
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {saving ? 'Recording...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
