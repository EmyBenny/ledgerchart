import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CloudOff, Download, Printer, X } from 'lucide-react';
import { exportReceiptPdf } from '../lib/exportReports';
import { formatCurrency, formatTimestamp, type Sale, type Store } from '../types';

interface ReceiptModalProps {
  sale: Sale;
  store: Store;
  queuedOffline?: boolean;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  store,
  queuedOffline,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const c = store.currency || '$';

  useEffect(() => {
    const payload = `LEDGERCART|${store.id}|${sale.receiptNumber}|${sale.totalAmount.toFixed(2)}|${sale.saleDate}`;
    QRCode.toDataURL(payload, { width: 120, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [sale.receiptNumber, sale.saleDate, sale.totalAmount, store.id]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Digital Receipt · {sale.receiptNumber}
            </h3>
            {queuedOffline && (
              <p className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                <CloudOff className="w-3 h-3" />
                Saved offline — queued for cloud sync
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Close receipt"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Thermal Receipt Body */}
        <div className="p-5 max-h-[70vh] overflow-y-auto bg-slate-50 dark:bg-slate-950">
          <div
            id="printable-receipt"
            className="mx-auto max-w-xs rounded-lg border border-slate-200 bg-white p-5 text-slate-900 space-y-4"
          >
            <div className="text-center space-y-1 border-b border-dashed border-slate-300 pb-3">
              <h4 className="text-base font-bold tracking-tight">{store.name}</h4>
              <p className="text-xs text-slate-600">{sale.branchName}</p>
              <p className="text-xs font-mono text-slate-600">{sale.receiptNumber}</p>
              <p className="text-[11px] text-slate-500">{formatTimestamp(sale.createdAt)}</p>
              <p className="text-[11px] text-slate-500">
                Cashier: {sale.cashierName} · Customer: {sale.customerName}
              </p>
              {sale.status === 'voided' && (
                <p className="text-xs font-bold text-red-600 uppercase pt-1">VOIDED RECEIPT</p>
              )}
            </div>

            <div className="space-y-2 border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                <span>Item</span>
                <span>Amount</span>
              </div>
              {sale.items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="flex justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {item.quantity} {item.unit} × {formatCurrency(item.unitPrice, c)}
                    </p>
                  </div>
                  <span className="font-mono font-medium shrink-0 tabular-nums">
                    {formatCurrency(item.lineTotal, c)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-xs border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(sale.subtotal, c)}</span>
              </div>
              {sale.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatCurrency(sale.discountAmount, c)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Tax ({store.taxRate}%)</span>
                <span className="font-mono tabular-nums">{formatCurrency(sale.taxAmount, c)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                <span>Total Paid</span>
                <span className="font-mono tabular-nums">{formatCurrency(sale.totalAmount, c)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                <span>Method: {sale.paymentMethod.toUpperCase()}</span>
                <span className="font-mono tabular-nums">
                  Tendered {formatCurrency(sale.amountTendered, c)} · Change {formatCurrency(sale.changeDue, c)}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2 text-center">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Receipt verification QR code"
                  className="w-20 h-20"
                />
              )}
              <p className="text-[11px] text-slate-500 leading-snug">
                {store.receiptFooter || 'Thank you for shopping with us!'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Receipt
          </button>
          <button
            type="button"
            onClick={() => exportReceiptPdf(store, sale)}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Save PDF
          </button>
        </div>
      </div>
    </div>
  );
};
