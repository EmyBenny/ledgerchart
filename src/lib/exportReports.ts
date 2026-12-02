import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatTimestamp,
  type Branch,
  type Product,
  type Sale,
  type StockMovement,
  type Store,
} from '../types';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface MonthlyAccountingSummary {
  periodLabel: string;
  branchScopeLabel: string;
  totalReceipts: number;
  voidedReceipts: number;
  grossSubtotal: number;
  totalDiscounts: number;
  netRevenue: number;
  taxCollected: number;
  totalCogs: number;
  grossProfit: number;
  grossMarginPct: number;
  goodsInSpend: number;
  goodsInUnits: number;
  goodsOutUnits: number;
  closingStockUnits: number;
  closingStockCostValue: number;
  closingStockRetailValue: number;
}

export function exportMonthlyAccountingPdf(
  store: Store,
  summary: MonthlyAccountingSummary,
  sales: Sale[],
  products: Product[],
  branches: Branch[]
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const c = store.currency || '$';
  const fmt = (n: number) => `${c}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 118, 110);
  doc.text(store.name, 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.text('End-of-Month Accounting & Inventory Valuation Report', 14, 25);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Period: ${summary.periodLabel}  |  Location Scope: ${summary.branchScopeLabel}`, 14, 31);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 36);

  // Executive Financial Summary Table
  autoTable(doc, {
    startY: 42,
    head: [['Accounting Metric', 'Value', 'Inventory & Stock Metric', 'Value']],
    body: [
      ['Completed Receipts', String(summary.totalReceipts), 'Goods In (Restock Units)', String(summary.goodsInUnits)],
      ['Voided Receipts', String(summary.voidedReceipts), 'Goods Out (Sold / Adjusted)', String(summary.goodsOutUnits)],
      ['Gross Sales Subtotal', fmt(summary.grossSubtotal), 'Restock Purchase Spend', fmt(summary.goodsInSpend)],
      ['Total Discounts Given', fmt(summary.totalDiscounts), 'Remaining Stock Units', String(summary.closingStockUnits)],
      ['Net Sales Revenue (incl. Tax)', fmt(summary.netRevenue), 'Stock Valuation (Cost)', fmt(summary.closingStockCostValue)],
      ['Tax Collected', fmt(summary.taxCollected), 'Stock Valuation (Retail)', fmt(summary.closingStockRetailValue)],
      ['Cost of Goods Sold (COGS)', fmt(summary.totalCogs), 'Active Branches', String(branches.length)],
      ['Gross Profit', fmt(summary.grossProfit), 'Gross Margin', `${summary.grossMarginPct.toFixed(1)}%`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
  });

  // Daily Sales Summary
  const dailyMap = new Map<string, { count: number; revenue: number; tax: number; cost: number }>();
  for (const s of sales) {
    if (s.status === 'voided') continue;
    const prev = dailyMap.get(s.saleDate) || { count: 0, revenue: 0, tax: 0, cost: 0 };
    prev.count += 1;
    prev.revenue += s.totalAmount;
    prev.tax += s.taxAmount;
    prev.cost += s.totalCost;
    dailyMap.set(s.saleDate, prev);
  }
  const dailyRows = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, d]) => [
      date,
      String(d.count),
      fmt(d.revenue),
      fmt(d.tax),
      fmt(d.cost),
      fmt(d.revenue - d.tax - d.cost),
    ]);

  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Daily Revenue & Profit Breakdown', 14, afterSummaryY + 10);

  autoTable(doc, {
    startY: afterSummaryY + 14,
    head: [['Date', 'Receipts', 'Revenue', 'Tax', 'COGS', 'Gross Profit']],
    body: dailyRows.length > 0 ? dailyRows : [['No completed sales in selected period', '-', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 2 },
  });

  // Closing Inventory Remaining Snapshot
  const afterDailyY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;
  if (afterDailyY > 235) {
    doc.addPage();
  }
  const invStartY = afterDailyY > 235 ? 20 : afterDailyY + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Remaining Inventory & Valuation Snapshot', 14, invStartY);

  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
  const invRows = products.slice(0, 150).map((p) => [
    p.sku,
    p.name,
    branchNameById.get(p.branchId) || p.branchId,
    `${p.stockQty} ${p.unit}`,
    fmt(p.costPrice),
    fmt(p.stockQty * p.costPrice),
    p.stockQty <= p.reorderLevel ? 'LOW' : 'OK',
  ]);

  autoTable(doc, {
    startY: invStartY + 4,
    head: [['SKU', 'Item', 'Branch', 'Remaining', 'Unit Cost', 'Stock Value', 'Status']],
    body: invRows.length > 0 ? invRows : [['-', 'No products found', '-', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
  });

  const safePeriod = summary.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${store.name.replace(/\s+/g, '_')}_Accounting_${safePeriod}.pdf`);
}

export function exportInventoryPdf(
  store: Store,
  products: Product[],
  branches: Branch[],
  scopeLabel: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const c = store.currency || '$';
  const fmt = (n: number) => `${c}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text(`${store.name} — Remaining Stock & Daily Ledger`, 14, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Scope: ${scopeLabel}  |  Generated: ${new Date().toLocaleString()}`, 14, 22);

  autoTable(doc, {
    startY: 27,
    head: [['SKU', 'Product', 'Category', 'Branch', 'Opening Today', 'Goods In', 'Goods Out', 'Remaining', 'Cost Value', 'Retail Value', 'Status']],
    body: products.map((p) => [
      p.sku,
      p.name,
      p.category,
      branchNameById.get(p.branchId) || p.branchId,
      String(p.openingStockToday),
      `+${p.goodsInToday}`,
      `-${p.goodsOutToday}`,
      `${p.stockQty} ${p.unit}`,
      fmt(p.stockQty * p.costPrice),
      fmt(p.stockQty * p.sellingPrice),
      p.stockQty === 0 ? 'OUT' : p.stockQty <= p.reorderLevel ? 'LOW' : 'IN STOCK',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
  });

  doc.save(`${store.name.replace(/\s+/g, '_')}_Inventory_Remaining.pdf`);
}

export function exportReceiptPdf(store: Store, sale: Sale): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, 210] });
  const c = store.currency || '$';
  const fmt = (n: number) => `${c}${n.toFixed(2)}`;

  let y = 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(store.name, 40, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(sale.branchName, 40, y, { align: 'center' });
  y += 4;
  doc.text(`Receipt: ${sale.receiptNumber}`, 40, y, { align: 'center' });
  y += 4;
  doc.text(`Date: ${formatTimestamp(sale.createdAt)}`, 40, y, { align: 'center' });
  y += 4;
  doc.text(`Cashier: ${sale.cashierName}`, 40, y, { align: 'center' });
  y += 4;
  if (sale.customerName) {
    doc.text(`Customer: ${sale.customerName}`, 40, y, { align: 'center' });
    y += 4;
  }

  doc.line(5, y, 75, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 4, right: 4 },
    head: [['Item', 'Qty', 'Total']],
    body: sale.items.map((item) => [
      item.name.slice(0, 24),
      `${item.quantity}x${item.unitPrice.toFixed(2)}`,
      fmt(item.lineTotal),
    ]),
    theme: 'plain',
    styles: { fontSize: 7.5, cellPadding: 1 },
    headStyles: { fontStyle: 'bold', fontSize: 7.5 },
  });

  const endY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20) + 4;
  doc.line(5, endY, 75, endY);
  let fy = endY + 5;
  doc.setFontSize(8);
  doc.text('Subtotal:', 6, fy);
  doc.text(fmt(sale.subtotal), 74, fy, { align: 'right' });
  fy += 4;
  if (sale.discountAmount > 0) {
    doc.text('Discount:', 6, fy);
    doc.text(`-${fmt(sale.discountAmount)}`, 74, fy, { align: 'right' });
    fy += 4;
  }
  doc.text('Tax:', 6, fy);
  doc.text(fmt(sale.taxAmount), 74, fy, { align: 'right' });
  fy += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('TOTAL:', 6, fy);
  doc.text(fmt(sale.totalAmount), 74, fy, { align: 'right' });
  fy += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Paid (${sale.paymentMethod.toUpperCase()}):`, 6, fy);
  doc.text(fmt(sale.amountTendered), 74, fy, { align: 'right' });
  fy += 4;
  doc.text('Change:', 6, fy);
  doc.text(fmt(sale.changeDue), 74, fy, { align: 'right' });
  fy += 7;

  if (store.receiptFooter) {
    doc.setFontSize(7.5);
    doc.text(store.receiptFooter, 40, fy, { align: 'center', maxWidth: 68 });
  }

  doc.save(`Receipt_${sale.receiptNumber}.pdf`);
}

export function exportMovementsCsv(movements: StockMovement[], branches: Branch[]): void {
  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
  exportToCsv(
    `stock_movements_${new Date().toISOString().slice(0, 10)}.csv`,
    ['Date', 'Branch', 'SKU', 'Product', 'Type', 'Quantity', 'Previous Qty', 'New Qty', 'Unit Cost', 'Reference', 'Supplier / Note', 'Recorded By'],
    movements.map((m) => [
      m.movementDate,
      branchNameById.get(m.branchId) || m.branchName,
      m.sku,
      m.productName,
      m.type,
      m.quantity,
      m.previousQty,
      m.newQty,
      m.unitCost.toFixed(2),
      m.reference,
      m.supplierOrNote,
      m.actorName,
    ])
  );
}
