import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeftRight,
  Building2,
  MapPin,
  Plus,
  X,
} from 'lucide-react';
import {
  createBranch,
  transferStockBetweenBranches,
  updateBranchDetails,
} from '../lib/storeOperations';
import {
  formatCurrency,
  getTodayDateString,
  type Branch,
  type Product,
  type Sale,
  type Store,
  type UserRole,
} from '../types';

interface BranchesViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  onSelectBranch: (branchId: string) => void;
  products: Product[];
  sales: Sale[];
  user: User;
  role: UserRole;
  onOfflineQueued: () => void;
}

export const BranchesView: React.FC<BranchesViewProps> = ({
  store,
  branches,
  activeBranchId,
  onSelectBranch,
  products,
  sales,
  user,
  role,
  onOfflineQueued,
}) => {
  const [showNewBranch, setShowNewBranch] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);

  // New Branch Form
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [managerName, setManagerName] = useState('');
  const [saving, setSaving] = useState(false);

  // Inter-Branch Transfer Form
  const [srcBranchId, setSrcBranchId] = useState(branches[0]?.id || '');
  const [tgtBranchId, setTgtBranchId] = useState(branches[1]?.id || '');
  const [transferProductId, setTransferProductId] = useState('');
  const [transferQty, setTransferQty] = useState('5');
  const [transferNote, setTransferNote] = useState('');
  const [transferring, setTransferring] = useState(false);

  const c = store.currency || '$';
  const today = getTodayDateString();
  const isManagerOrOwner = role === 'owner' || role === 'manager';
  const canTransfer = role === 'owner' || role === 'manager';

  const sourceProducts = useMemo(
    () => products.filter((p) => p.branchId === (srcBranchId || branches[0]?.id) && p.stockQty > 0),
    [products, srcBranchId, branches]
  );

  const selectedSourceProduct = useMemo(
    () => sourceProducts.find((p) => p.id === transferProductId) || sourceProducts[0],
    [sourceProducts, transferProductId]
  );

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const id = await createBranch(store, {
        name,
        code: code || `BR-${branches.length + 1}`,
        address,
        phone,
        managerName,
      });
      setShowNewBranch(false);
      setName('');
      setCode('');
      setAddress('');
      setPhone('');
      setManagerName('');
      onSelectBranch(id);
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const srcBranch = branches.find((b) => b.id === (srcBranchId || branches[0]?.id));
    const tgtBranch = branches.find((b) => b.id === tgtBranchId);
    if (!srcBranch || !tgtBranch || !selectedSourceProduct || srcBranch.id === tgtBranch.id) return;

    const existingTarget = products.find(
      (p) => p.branchId === tgtBranch.id && p.sku === selectedSourceProduct.sku
    );

    setTransferring(true);
    try {
      await transferStockBetweenBranches(
        store,
        srcBranch,
        tgtBranch,
        selectedSourceProduct,
        existingTarget,
        user,
        parseInt(transferQty, 10) || 1,
        transferNote,
        onOfflineQueued
      );
      setShowTransfer(false);
      setTransferNote('');
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Multi-Location Shop &amp; Branch Management
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track stock levels, revenue, and inter-branch stock transfers across all supermarket locations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canTransfer && branches.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setSrcBranchId(branches[0]?.id || '');
                setTgtBranchId(branches[1]?.id || '');
                setShowTransfer(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Transfer Stock
            </button>
          )}
          {isManagerOrOwner && (
            <button
              type="button"
              onClick={() => setShowNewBranch(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Branch
            </button>
          )}
        </div>
      </div>

      {/* Branches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {branches.map((b) => {
          const bProducts = products.filter((p) => p.branchId === b.id);
          const remainingUnits = bProducts.reduce((acc, p) => acc + p.stockQty, 0);
          const stockCostVal = bProducts.reduce((acc, p) => acc + p.stockQty * p.costPrice, 0);
          const lowCount = bProducts.filter((p) => p.stockQty <= p.reorderLevel).length;
          const todayRev = sales
            .filter((s) => s.branchId === b.id && s.status !== 'voided' && s.saleDate === today)
            .reduce((acc, s) => acc + s.totalAmount, 0);
          const isCurrent = activeBranchId === b.id;

          return (
            <div
              key={b.id}
              className={`rounded-xl border bg-white dark:bg-slate-900 p-5 space-y-4 ${
                isCurrent
                  ? 'border-teal-600 dark:border-teal-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {b.name}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{b.code}</span>
                    <span aria-hidden="true"> · </span>
                    <span className={b.status === 'active' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-500'}>
                      {b.status === 'active' ? 'Active' : 'Inactive'}
                    </span>
                    {isCurrent && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="text-teal-700 dark:text-teal-400 font-semibold">Current View</span>
                      </>
                    )}
                  </p>
                </div>

                {isManagerOrOwner && (
                  <button
                    type="button"
                    onClick={() =>
                      void updateBranchDetails(store.id, b.id, {
                        status: b.status === 'active' ? 'inactive' : 'active',
                      })
                    }
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {b.status === 'active' ? 'Pause' : 'Activate'}
                  </button>
                )}
              </div>

              {(b.address || b.managerName) && (
                <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                  {b.address && (
                    <p className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{b.address}</span>
                    </p>
                  )}
                  {b.managerName && (
                    <p className="text-[11px] text-slate-500">Manager: {b.managerName}</p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Remaining Stock</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {remainingUnits.toLocaleString()} units
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {bProducts.length} SKUs · {lowCount} low
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Today&apos;s Revenue</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(todayRev, c)}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Val: {formatCurrency(stockCostVal, c)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectBranch(b.id)}
                className={`w-full rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-teal-700/10 text-teal-800 dark:text-teal-300'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {isCurrent ? 'Selected as Active Branch' : 'Switch to Branch'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Add Branch Modal */}
      {showNewBranch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Add New Shop / Branch
              </h3>
              <button type="button" onClick={() => setShowNewBranch(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateBranch(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Branch Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Westside Express Mart"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch Code
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="WST-02"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch Manager
                  </label>
                  <input
                    type="text"
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    placeholder="Manager name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="42 Oakwood Plaza"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 555 0199"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewBranch(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  {saving ? 'Creating...' : 'Create Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inter-Branch Transfer Modal */}
      {showTransfer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Transfer Stock Between Branches
              </h3>
              <button type="button" onClick={() => setShowTransfer(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleTransfer(e)} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    From Branch
                  </label>
                  <select
                    value={srcBranchId}
                    onChange={(e) => setSrcBranchId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    To Branch
                  </label>
                  <select
                    value={tgtBranchId}
                    onChange={(e) => setTgtBranchId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Item to Transfer
                </label>
                <select
                  value={selectedSourceProduct?.id || ''}
                  onChange={(e) => setTransferProductId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  {sourceProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stockQty} {p.unit} available)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Quantity
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedSourceProduct?.stockQty || 1}
                  required
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Transfer Note
                </label>
                <input
                  type="text"
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  placeholder="Weekend stock rebalance"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTransfer(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferring || !selectedSourceProduct || srcBranchId === tgtBranchId}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {transferring ? 'Transferring...' : 'Execute Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
