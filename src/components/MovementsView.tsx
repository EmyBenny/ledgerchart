import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Download,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { exportMovementsCsv } from '../lib/exportReports';
import { recordGoodsIn, recordStockAdjustment } from '../lib/storeOperations';
import {
  formatTimestamp,
  getTodayDateString,
  type Branch,
  type MovementType,
  type Product,
  type StockMovement,
  type Store,
  type UserRole,
} from '../types';

interface MovementsViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  products: Product[];
  movements: StockMovement[];
  user: User;
  role: UserRole;
  onOfflineQueued: () => void;
  onGoToSell?: () => void;
}

export const MovementsView: React.FC<MovementsViewProps> = ({
  store,
  branches,
  activeBranchId,
  products,
  movements,
  user,
  role,
  onOfflineQueued,
  onGoToSell,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all');
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'all');

  // Quick Entry Form State (Goods In / Goods Out)
  const [mode, setMode] = useState<'goods_in' | 'write_off'>('goods_in');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [qtyInput, setQtyInput] = useState('10');
  const [costInput, setCostInput] = useState('');
  const [referenceInput, setReferenceInput] = useState(`PO-${Date.now().toString().slice(-5)}`);
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canManage = role === 'owner' || role === 'manager';
  const c = store.currency || '$';
  const today = getTodayDateString();
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const selectableProducts = useMemo(
    () =>
      products.filter(
        (p) => branchFilter === 'all' || p.branchId === branchFilter
      ),
    [products, branchFilter]
  );

  const selectedProduct = useMemo(
    () => selectableProducts.find((p) => p.id === selectedProductId) || selectableProducts[0],
    [selectableProducts, selectedProductId]
  );

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (branchFilter !== 'all' && m.branchId !== branchFilter) return false;
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (!q) return true;
      return (
        m.productName.toLowerCase().includes(q) ||
        m.sku.toLowerCase().includes(q) ||
        m.reference.toLowerCase().includes(q) ||
        m.supplierOrNote.toLowerCase().includes(q)
      );
    });
  }, [movements, branchFilter, typeFilter, search]);

  const handleQuickRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    const branch = branchMap.get(selectedProduct.branchId) || branches[0];
    if (!branch) return;

    setSubmitting(true);
    try {
      const qty = parseInt(qtyInput, 10) || 1;
      if (mode === 'goods_in') {
        await recordGoodsIn(
          store,
          branch,
          selectedProduct,
          user,
          {
            quantity: qty,
            unitCost: costInput ? parseFloat(costInput) : selectedProduct.costPrice,
            reference: referenceInput,
            supplierOrNote: noteInput || selectedProduct.supplier || 'Restock delivery',
          },
          onOfflineQueued
        );
      } else {
        await recordStockAdjustment(
          store,
          branch,
          selectedProduct,
          user,
          {
            direction: 'out',
            quantity: qty,
            reference: referenceInput || `OUT-${Date.now().toString().slice(-5)}`,
            note: noteInput || 'Manual goods out',
          },
          onOfflineQueued
        );
      }
      setQtyInput('10');
      setNoteInput('');
      setReferenceInput(`PO-${Date.now().toString().slice(-5)}`);
    } finally {
      setSubmitting(false);
    }
  };

    const todayStats = useMemo(() => {
    return movements.reduce(
      (acc, m) => {
        if (branchFilter !== 'all' && m.branchId !== branchFilter) return acc;
        if (m.movementDate !== today) return acc;
        if (m.type === 'goods_in') acc.goodsIn += m.quantity;
        if (m.type === 'sale_out') acc.soldOut += m.quantity;
        return acc;
      },
      { goodsIn: 0, soldOut: 0 }
    );
  }, [movements, branchFilter, today]);

  const movementLabel = (t: MovementType) => {
    switch (t) {
      case 'goods_in':
        return { text: 'Restocked (Goods In)', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'sale_out':
        return { text: 'Sold (Goods Out)', cls: 'text-slate-800 dark:text-slate-200' };
      case 'adjustment_in':
        return { text: 'Count Fix (+)', cls: 'text-teal-700 dark:text-teal-400' };
      case 'adjustment_out':
        return { text: 'Damaged / Write-off', cls: 'text-amber-600 dark:text-amber-400' };
      case 'transfer_in':
        return { text: 'Branch Transfer In', cls: 'text-teal-700 dark:text-teal-400' };
      case 'transfer_out':
        return { text: 'Branch Transfer Out', cls: 'text-amber-600 dark:text-amber-400' };
    }
  };

  return (
    <div className="space-y-6">
      {/* Friendly Daily Goods In vs Goods Out Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Goods In Today (Restocked)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            +{todayStats.goodsIn.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            New stock received into shop
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Goods Out Today (Sold)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            -{todayStats.soldOut.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Automatically recorded when items sell
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Selling Items?</p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Shop sales record Goods Out &amp; create a receipt automatically.
            </p>
          </div>
          {onGoToSell && (
            <button
              type="button"
              onClick={onGoToSell}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer w-fit"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Go to Sell Counter
            </button>
          )}
        </div>
      </div>

      {/* Quick Goods In / Write-off Panel */}
      {canManage && selectableProducts.length > 0 && (
        <form
          onSubmit={(e) => void handleQuickRecord(e)}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {mode === 'goods_in'
                  ? 'Receive New Stock (Goods In)'
                  : 'Remove Damaged or Expired Items'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mode === 'goods_in'
                  ? 'Quickly add newly delivered goods to your shop inventory.'
                  : 'Deduct broken, expired, or lost items without creating a customer sale.'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setMode('goods_in')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  mode === 'goods_in'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                Goods In (Restock)
              </button>
              <button
                type="button"
                onClick={() => setMode('write_off')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  mode === 'write_off'
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                Damaged / Lost
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Quick qty:</span>
            {[5, 10, 25, 50, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQtyInput(String(preset))}
                className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer ${
                  Number(qtyInput) === preset
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Product &amp; Branch
              </label>
              <select
                value={selectedProduct?.id || ''}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {selectableProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({branchMap.get(p.branchId)?.code || p.branchId} · {p.stockQty} {p.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quantity ({selectedProduct?.unit || 'units'})
              </label>
              <input
                type="number"
                min="1"
                required
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                {mode === 'goods_in' ? `Unit Cost (${c})` : 'Reference'}
              </label>
              {mode === 'goods_in' ? (
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={selectedProduct?.costPrice.toFixed(2)}
                  value={costInput}
                  onChange={(e) => setCostInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              ) : (
                <input
                  type="text"
                  value={referenceInput}
                  onChange={(e) => setReferenceInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                {mode === 'goods_in' ? 'Supplier / Delivery Note' : 'Reason'}
              </label>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder={mode === 'goods_in' ? 'Distributor invoice...' : 'Damage / shrinkage...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {selectedProduct &&
                `Current stock: ${selectedProduct.stockQty} ${selectedProduct.unit} → After update: ${
                  mode === 'goods_in'
                    ? selectedProduct.stockQty + (parseInt(qtyInput, 10) || 0)
                    : Math.max(0, selectedProduct.stockQty - (parseInt(qtyInput, 10) || 0))
                } ${selectedProduct.unit}`}
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Saving...' : mode === 'goods_in' ? 'Add Goods In' : 'Record Write-off'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Export Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter movements by product, SKU, receipt #, or supplier..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | MovementType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Stock Activity</option>
            <option value="sale_out">Sold (Goods Out)</option>
            <option value="goods_in">Restocked (Goods In)</option>
            <option value="adjustment_in">Count Fix (+)</option>
            <option value="adjustment_out">Damaged / Write-off</option>
            <option value="transfer_in">Branch Transfer In</option>
            <option value="transfer_out">Branch Transfer Out</option>
          </select>

          <button
            type="button"
            onClick={() => exportMovementsCsv(filteredMovements, branches)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Audit Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filteredMovements.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No stock movements recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Branch</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Qty Change</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">Reference / Note</th>
                  <th className="py-3 px-4">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredMovements.slice(0, 150).map((m) => {
                  const lbl = movementLabel(m.type);
                  const isIncoming =
                    m.type === 'goods_in' || m.type === 'adjustment_in' || m.type === 'transfer_in';

                  return (
                    <tr key={m.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTimestamp(m.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {m.productName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {m.sku}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {m.branchName}
                      </td>
                      <td className={`py-3 px-4 font-medium whitespace-nowrap ${lbl.cls}`}>
                        {lbl.text}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                          isIncoming
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {isIncoming ? `+${m.quantity}` : `-${m.quantity}`}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {m.previousQty} → <span className="font-semibold text-slate-900 dark:text-slate-100">{m.newQty}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span className="font-mono text-[11px]">{m.reference}</span>
                        {m.supplierOrNote && (
                          <span className="text-slate-500 dark:text-slate-400"> · {m.supplierOrNote}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {m.actorName}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
