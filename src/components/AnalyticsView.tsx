import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  TrendingUp,
} from 'lucide-react';
import { getPushPermission, requestPushPermission } from '../lib/notifications';
import { acknowledgeAlert, updateUserSecuritySettings } from '../lib/storeOperations';
import {
  formatCurrency,
  getTodayDateString,
  type Branch,
  type LowStockAlert,
  type Product,
  type Sale,
  type StockMovement,
  type Store,
  type UserPrivateSecurity,
} from '../types';

interface AnalyticsViewProps {
  store: Store;
  branches: Branch[];
  activeBranchId: string;
  products: Product[];
  sales: Sale[];
  movements: StockMovement[];
  alerts: LowStockAlert[];
  user: User;
  security: UserPrivateSecurity | null;
  onNavigateToInventory: () => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  store,
  branches,
  activeBranchId,
  products,
  sales,
  movements,
  alerts,
  user,
  security,
  onNavigateToInventory,
}) => {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(14);
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pushPerm, setPushPerm] = useState(getPushPermission());

  const c = store.currency || '$';
  const today = getTodayDateString();

  const scopedSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          s.status !== 'voided' &&
          (branchFilter === 'all' || s.branchId === branchFilter)
      ),
    [sales, branchFilter]
  );

  const scopedProducts = useMemo(
    () =>
      products.filter((p) => branchFilter === 'all' || p.branchId === branchFilter),
    [products, branchFilter]
  );

  const scopedMovements = useMemo(
    () =>
      movements.filter((m) => branchFilter === 'all' || m.branchId === branchFilter),
    [movements, branchFilter]
  );

  const scopedAlerts = useMemo(
    () =>
      alerts.filter((a) => branchFilter === 'all' || a.branchId === branchFilter),
    [alerts, branchFilter]
  );

  const kpis = useMemo(() => {
    const todaySales = scopedSales.filter((s) => s.saleDate === today);
    const todayRevenue = todaySales.reduce((acc, s) => acc + s.totalAmount, 0);
    const todayCost = todaySales.reduce((acc, s) => acc + s.totalCost, 0);
    const todayTax = todaySales.reduce((acc, s) => acc + s.taxAmount, 0);
    const todayProfit = todayRevenue - todayTax - todayCost;

    const totalRevenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const stockValuation = scopedProducts.reduce(
      (acc, p) => acc + p.stockQty * p.costPrice,
      0
    );
    const unackAlerts = scopedAlerts.filter((a) => !a.acknowledged).length;

    return {
      todayRevenue,
      todayCount: todaySales.length,
      todayProfit,
      totalRevenue,
      stockValuation,
      remainingUnits: scopedProducts.reduce((acc, p) => acc + p.stockQty, 0),
      unackAlerts,
    };
  }, [scopedSales, scopedProducts, scopedAlerts, today]);

  // Historical Daily Time Series
  const dailySeries = useMemo(() => {
    const days: {
      date: string;
      shortLabel: string;
      revenue: number;
      profit: number;
      goodsIn: number;
      goodsOut: number;
    }[] = [];

    const salesByDate = new Map<string, { revenue: number; profit: number }>();
    for (const s of scopedSales) {
      const cur = salesByDate.get(s.saleDate) || { revenue: 0, profit: 0 };
      cur.revenue += s.totalAmount;
      cur.profit += s.totalAmount - s.taxAmount - s.totalCost;
      salesByDate.set(s.saleDate, cur);
    }

    const movByDate = new Map<string, { goodsIn: number; goodsOut: number }>();
    for (const m of scopedMovements) {
      const cur = movByDate.get(m.movementDate) || { goodsIn: 0, goodsOut: 0 };
      if (m.type === 'goods_in' || m.type === 'adjustment_in' || m.type === 'transfer_in') {
        cur.goodsIn += m.quantity;
      } else {
        cur.goodsOut += m.quantity;
      }
      movByDate.set(m.movementDate, cur);
    }

    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = getTodayDateString(d);
      const sData = salesByDate.get(dateStr) || { revenue: 0, profit: 0 };
      const mData = movByDate.get(dateStr) || { goodsIn: 0, goodsOut: 0 };
      days.push({
        date: dateStr,
        shortLabel: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        revenue: Number(sData.revenue.toFixed(2)),
        profit: Number(sData.profit.toFixed(2)),
        goodsIn: mData.goodsIn,
        goodsOut: mData.goodsOut,
      });
    }
    return days;
  }, [scopedSales, scopedMovements, rangeDays]);

  const maxRev = Math.max(10, ...dailySeries.map((d) => d.revenue));
  const maxFlow = Math.max(5, ...dailySeries.map((d) => Math.max(d.goodsIn, d.goodsOut)));

  const branchComparison = useMemo(() => {
    return branches.map((b) => {
      const bSales = sales.filter((s) => s.status !== 'voided' && s.branchId === b.id);
      const bProds = products.filter((p) => p.branchId === b.id);
      const rev = bSales.reduce((acc, s) => acc + s.totalAmount, 0);
      const stockVal = bProds.reduce((acc, p) => acc + p.stockQty * p.costPrice, 0);
      const lowCount = bProds.filter((p) => p.stockQty <= p.reorderLevel).length;
      return { branch: b, rev, stockVal, lowCount, skuCount: bProds.length };
    });
  }, [branches, sales, products]);

  const maxBranchRev = Math.max(10, ...branchComparison.map((x) => x.rev));

  const handleEnablePush = async () => {
    const res = await requestPushPermission();
    setPushPerm(res);
    if (res === 'granted' && security) {
      await updateUserSecuritySettings(user.uid, { pushNotificationsEnabled: true });
    }
  };

  // SVG Chart Geometry
  const chartW = 720;
  const chartH = 220;
  const padX = 36;
  const padY = 20;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const revenuePoints = dailySeries.map((d, idx) => {
    const x = padX + (dailySeries.length <= 1 ? plotW / 2 : (idx / (dailySeries.length - 1)) * plotW);
    const y = padY + plotH - (d.revenue / maxRev) * plotH;
    return { x, y, ...d };
  });

  const linePath = revenuePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    revenuePoints.length > 0
      ? `${linePath} L ${revenuePoints[revenuePoints.length - 1].x.toFixed(1)} ${(padY + plotH).toFixed(1)} L ${revenuePoints[0].x.toFixed(1)} ${(padY + plotH).toFixed(1)} Z`
      : '';

  return (
    <div className="space-y-6">
      {/* Scope Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Daily Revenue &amp; Inventory Analytics
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Historical sales trends, stock movement velocity, and real-time reorder alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="Analytics branch scope"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Branches Consolidated</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  rangeDays === days
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {days}D
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Today&apos;s Revenue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(kpis.todayRevenue, c)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.todayCount} completed receipts
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Today&apos;s Gross Profit</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatCurrency(kpis.todayProfit, c)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Net of tax &amp; item cost
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Inventory Cost Value</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(kpis.stockValuation, c)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.remainingUnits.toLocaleString()} units remaining
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Low-Stock Alerts</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              kpis.unackAlerts > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {kpis.unackAlerts}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Unacknowledged items
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Revenue Trend Area Chart */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Historical Daily Revenue ({rangeDays} Days)
              </h3>
            </div>
            {hoveredIdx !== null && dailySeries[hoveredIdx] && (
              <span className="font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                {dailySeries[hoveredIdx].shortLabel}: {formatCurrency(dailySeries[hoveredIdx].revenue, c)} (Profit {formatCurrency(dailySeries[hoveredIdx].profit, c)})
              </span>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-56 select-none"
              role="img"
              aria-label="Daily revenue trend chart"
            >
              <defs>
                <linearGradient id="revGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F766E" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padY + plotH - t * plotH;
                return (
                  <g key={t}>
                    <line
                      x1={padX}
                      y1={y}
                      x2={chartW - padX}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-100 dark:text-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padX - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      {Math.round(maxRev * t)}
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#revGradient)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#0F766E"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {revenuePoints.map((pt, idx) => (
                <g key={pt.date}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredIdx === idx ? 5 : 3}
                    fill="#0F766E"
                    className="cursor-pointer transition-all"
                  />
                  <rect
                    x={pt.x - 10}
                    y={padY}
                    width="20"
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                  {(idx === 0 || idx === revenuePoints.length - 1 || idx % Math.ceil(revenuePoints.length / 5) === 0) && (
                    <text
                      x={pt.x}
                      y={chartH - 4}
                      textAnchor="middle"
                      className="fill-slate-400 text-[9px]"
                    >
                      {pt.shortLabel}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>
        </div>

        {/* Goods In vs Goods Out Bar Flow */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Goods In vs Goods Out (Units)
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" /> In
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-600 inline-block" /> Out
              </span>
            </div>
          </div>

          <div className="h-56 flex items-end gap-1.5 pt-4 border-b border-slate-200 dark:border-slate-800 pb-2">
            {dailySeries.slice(-10).map((d) => {
              const inPct = Math.round((d.goodsIn / maxFlow) * 100);
              const outPct = Math.round((d.goodsOut / maxFlow) * 100);
              return (
                <div
                  key={d.date}
                  className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
                  title={`${d.shortLabel}: +${d.goodsIn} In / -${d.goodsOut} Out`}
                >
                  <div className="w-full flex items-end justify-center gap-0.5 h-40">
                    <div
                      style={{ height: `${Math.max(4, inPct)}%` }}
                      className="w-2.5 rounded-t-xs bg-teal-600 transition-all"
                    />
                    <div
                      style={{ height: `${Math.max(4, outPct)}%` }}
                      className="w-2.5 rounded-t-xs bg-slate-400 dark:bg-slate-600 transition-all"
                    />
                  </div>
                  <span className="text-[9px] text-slate-400 truncate max-w-full">
                    {d.shortLabel.split(' ')[1] || d.shortLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Multi-Branch Comparison + Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Branch Comparison */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Multi-Location Branch Performance
          </h3>
          {branchComparison.length === 0 ? (
            <p className="text-xs text-slate-500">No branches configured.</p>
          ) : (
            <div className="space-y-4">
              {branchComparison.map(({ branch, rev, stockVal, lowCount, skuCount }) => (
                <div key={branch.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {branch.name}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {' '}· {skuCount} SKUs · {lowCount} low
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatCurrency(rev, c)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(4, Math.round((rev / maxBranchRev) * 100))}%` }}
                      className="h-full rounded-full bg-teal-700"
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Stock valuation: {formatCurrency(stockVal, c)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Real-Time Low Stock Alerts & Push Notifications */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Low-Stock Alerts
              </h3>
            </div>

            {pushPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  pushPerm === 'granted'
                    ? 'border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {pushPerm === 'granted' ? (
                  <>
                    <BellRing className="w-3.5 h-3.5" />
                    Push Alerts Enabled
                  </>
                ) : (
                  <>
                    <Bell className="w-3.5 h-3.5" />
                    Enable Push Alerts
                  </>
                )}
              </button>
            )}
          </div>

          {scopedAlerts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              All products are above their reorder threshold.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {scopedAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {alert.productName}
                      <span
                        className={`ml-2 font-mono text-[11px] ${
                          alert.severity === 'critical'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {alert.currentQty === 0 ? 'OUT OF STOCK' : `${alert.currentQty} left`}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {alert.branchName} · SKU: <span className="font-mono">{alert.sku}</span> · Reorder threshold: {alert.reorderLevel}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onNavigateToInventory}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                    >
                      Restock
                    </button>
                    {!alert.acknowledged && (
                      <button
                        type="button"
                        onClick={() => void acknowledgeAlert(store.id, alert.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
