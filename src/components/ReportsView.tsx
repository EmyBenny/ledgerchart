import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import {
  exportInventoryPdf,
  exportMonthlyAccountingPdf,
  exportMovementsCsv,
  exportToCsv,
  type MonthlyAccountingSummary,
} from '../lib/exportReports';
import {
  formatCurrency,
  type Branch,
  type Product,
  type Sale,
  type StockMovement,
  type Store,
} from '../types';

interface ReportsViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  products: Product[];
  sales: Sale[];
  movements: StockMovement[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  store,
  branches,
  activeBranchId,
  products,
  sales,
  movements,
}) => {
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'all');

  const c = store.currency || '$';
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const branchScopeLabel =
    branchFilter === 'all'
      ? 'All Branches'
      : branchMap.get(branchFilter)?.name || branchFilter;

  const periodSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          s.saleDate.startsWith(selectedMonth) &&
          (branchFilter === 'all' || s.branchId === branchFilter)
      ),
    [sales, selectedMonth, branchFilter]
  );

  const periodMovements = useMemo(
    () =>
      movements.filter(
        (m) =>
          m.movementDate.startsWith(selectedMonth) &&
          (branchFilter === 'all' || m.branchId === branchFilter)
      ),
    [movements, selectedMonth, branchFilter]
  );

  const scopedProducts = useMemo(
    () => products.filter((p) => branchFilter === 'all' || p.branchId === branchFilter),
    [products, branchFilter]
  );

  const summary: MonthlyAccountingSummary = useMemo(() => {
    const completed = periodSales.filter((s) => s.status === 'completed');
    const voided = periodSales.filter((s) => s.status === 'voided');
    const grossSubtotal = completed.reduce((acc, s) => acc + s.subtotal, 0);
    const totalDiscounts = completed.reduce((acc, s) => acc + s.discountAmount, 0);
    const netRevenue = completed.reduce((acc, s) => acc + s.totalAmount, 0);
    const taxCollected = completed.reduce((acc, s) => acc + s.taxAmount, 0);
    const totalCogs = completed.reduce((acc, s) => acc + s.totalCost, 0);
    const grossProfit = netRevenue - taxCollected - totalCogs;
    const netExTax = netRevenue - taxCollected;
    const grossMarginPct = netExTax > 0 ? (grossProfit / netExTax) * 100 : 0;

    const goodsInMovs = periodMovements.filter((m) => m.type === 'goods_in');
    const goodsInUnits = goodsInMovs.reduce((acc, m) => acc + m.quantity, 0);
    const goodsInSpend = goodsInMovs.reduce((acc, m) => acc + m.quantity * m.unitCost, 0);

    const goodsOutUnits = periodMovements
      .filter((m) => m.type === 'sale_out' || m.type === 'adjustment_out')
      .reduce((acc, m) => acc + m.quantity, 0);

    const closingStockUnits = scopedProducts.reduce((acc, p) => acc + p.stockQty, 0);
    const closingStockCostValue = scopedProducts.reduce(
      (acc, p) => acc + p.stockQty * p.costPrice,
      0
    );
    const closingStockRetailValue = scopedProducts.reduce(
      (acc, p) => acc + p.stockQty * p.sellingPrice,
      0
    );

    return {
      periodLabel: selectedMonth,
      branchScopeLabel,
      totalReceipts: completed.length,
      voidedReceipts: voided.length,
      grossSubtotal,
      totalDiscounts,
      netRevenue,
      taxCollected,
      totalCogs,
      grossProfit,
      grossMarginPct,
      goodsInSpend,
      goodsInUnits,
      goodsOutUnits,
      closingStockUnits,
      closingStockCostValue,
      closingStockRetailValue,
    };
  }, [periodSales, periodMovements, scopedProducts, selectedMonth, branchScopeLabel]);

  const handleExportSalesCsv = () => {
    exportToCsv(
      `${store.name.replace(/\s+/g, '_')}_Sales_${selectedMonth}.csv`,
      [
        'Receipt #',
        'Date',
        'Branch',
        'Customer',
        'Cashier',
        'Payment Method',
        'Items',
        'Subtotal',
        'Discount',
        'Tax',
        'Total Paid',
        'COGS',
        'Status',
      ],
      periodSales.map((s) => [
        s.receiptNumber,
        s.saleDate,
        s.branchName,
        s.customerName,
        s.cashierName,
        s.paymentMethod,
        s.itemCount,
        s.subtotal.toFixed(2),
        s.discountAmount.toFixed(2),
        s.taxAmount.toFixed(2),
        s.totalAmount.toFixed(2),
        s.totalCost.toFixed(2),
        s.status,
      ])
    );
  };

  const handleExportInventoryCsv = () => {
    exportToCsv(
      `${store.name.replace(/\s+/g, '_')}_Inventory_Valuation_${selectedMonth}.csv`,
      [
        'SKU',
        'Barcode',
        'Product Name',
        'Category',
        'Branch',
        'Unit',
        'Remaining Stock',
        'Reorder Level',
        'Cost Price',
        'Selling Price',
        'Total Cost Value',
        'Total Retail Value',
        'Supplier',
      ],
      scopedProducts.map((p) => [
        p.sku,
        p.barcode,
        p.name,
        p.category,
        branchMap.get(p.branchId)?.name || p.branchId,
        p.unit,
        p.stockQty,
        p.reorderLevel,
        p.costPrice.toFixed(2),
        p.sellingPrice.toFixed(2),
        (p.stockQty * p.costPrice).toFixed(2),
        (p.stockQty * p.sellingPrice).toFixed(2),
        p.supplier,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Period & Location Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            End-of-Month Accounting &amp; Tax Exports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Generate audit-ready PDF statements and CSV ledgers for bookkeeping across branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="sr-only" htmlFor="report-month">
              Accounting Month
            </label>
            <input
              id="report-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="Report branch scope"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Branches Consolidated</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Statement Preview Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monthly Statement Preview · {selectedMonth}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Scope: {branchScopeLabel} · {summary.totalReceipts} completed receipts ({summary.voidedReceipts} voided)
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportMonthlyAccountingPdf(store, summary, periodSales, scopedProducts, branches)
            }
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Download Monthly Accounting PDF
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Revenue & Margin Column */}
          <div className="space-y-2.5 text-xs">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100 pb-1 border-b border-slate-100 dark:border-slate-800">
              Income &amp; Cost of Goods Sold
            </h4>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Gross Sales Subtotal</span>
              <span className="font-mono font-medium tabular-nums">{formatCurrency(summary.grossSubtotal, c)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Discounts Granted</span>
              <span className="font-mono font-medium text-amber-600 tabular-nums">-{formatCurrency(summary.totalDiscounts, c)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Tax / VAT Collected</span>
              <span className="font-mono font-medium tabular-nums">{formatCurrency(summary.taxCollected, c)}</span>
            </div>
            <div className="flex justify-between py-1 font-semibold text-slate-900 dark:text-slate-100 border-t border-slate-100 dark:border-slate-800 pt-2">
              <span>Total Cash &amp; Digital Collected</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.netRevenue, c)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Cost of Goods Sold (COGS)</span>
              <span className="font-mono font-medium tabular-nums">{formatCurrency(summary.totalCogs, c)}</span>
            </div>
            <div className="flex justify-between py-1.5 font-bold text-emerald-700 dark:text-emerald-400 border-t border-slate-200 dark:border-slate-800 pt-2">
              <span>Gross Profit ({summary.grossMarginPct.toFixed(1)}% Margin)</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.grossProfit, c)}</span>
            </div>
          </div>

          {/* Stock & Restock Valuation Column */}
          <div className="space-y-2.5 text-xs">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100 pb-1 border-b border-slate-100 dark:border-slate-800">
              Restocking &amp; Closing Inventory Valuation
            </h4>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Goods In (Units Restocked)</span>
              <span className="font-mono font-medium tabular-nums">+{summary.goodsInUnits.toLocaleString()}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Goods Out (Units Sold / Adjusted)</span>
              <span className="font-mono font-medium tabular-nums">-{summary.goodsOutUnits.toLocaleString()}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Restock Purchase Spend</span>
              <span className="font-mono font-medium tabular-nums">{formatCurrency(summary.goodsInSpend, c)}</span>
            </div>
            <div className="flex justify-between py-1 font-semibold text-slate-900 dark:text-slate-100 border-t border-slate-100 dark:border-slate-800 pt-2">
              <span>Closing Remaining Units</span>
              <span className="font-mono tabular-nums">{summary.closingStockUnits.toLocaleString()}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600 dark:text-slate-400">Closing Stock Valuation (At Cost)</span>
              <span className="font-mono font-medium tabular-nums">{formatCurrency(summary.closingStockCostValue, c)}</span>
            </div>
            <div className="flex justify-between py-1.5 font-semibold text-slate-900 dark:text-slate-100 border-t border-slate-200 dark:border-slate-800 pt-2">
              <span>Closing Stock Valuation (Retail)</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.closingStockRetailValue, c)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Export Actions Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() =>
            exportMonthlyAccountingPdf(store, summary, periodSales, scopedProducts, branches)
          }
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-teal-600 transition-colors space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
            <FileText className="w-5 h-5" />
            <Download className="w-4 h-4" />
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Accounting Statement (PDF)
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Revenue, COGS, tax summary, daily breakdown &amp; stock valuation.
          </p>
        </button>

        <button
          type="button"
          onClick={handleExportSalesCsv}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-teal-600 transition-colors space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
            <FileSpreadsheet className="w-5 h-5" />
            <Download className="w-4 h-4" />
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Monthly Sales Ledger (CSV)
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Itemized receipt totals, payment methods, tax, and COGS for Excel.
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            exportInventoryPdf(store, scopedProducts, branches, branchScopeLabel)
          }
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-teal-600 transition-colors space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
            <FileText className="w-5 h-5" />
            <Download className="w-4 h-4" />
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Remaining Stock Sheet (PDF)
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Printable branch inventory snapshot with daily open, in, out &amp; remaining.
          </p>
        </button>

        <button
          type="button"
          onClick={handleExportInventoryCsv}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-teal-600 transition-colors space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
            <FileSpreadsheet className="w-5 h-5" />
            <Download className="w-4 h-4" />
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Inventory Valuation (CSV)
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            All SKUs, remaining quantities, cost &amp; retail values across branches.
          </p>
        </button>
      </div>

      {/* Movements CSV Quick Link */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => exportMovementsCsv(periodMovements, branches)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export {selectedMonth} Goods In &amp; Goods Out Movements (CSV)
        </button>
      </div>
    </div>
  );
};
