import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'owner' | 'manager' | 'cashier';

export type AppPortal = 'store' | 'ledgercart' | 'admin';

export type NavTab =
  | 'pos'
  | 'storefront'
  | 'inventory'
  | 'movements'
  | 'analytics'
  | 'receipts'
  | 'reports'
  | 'branches'
  | 'security';

export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'split';

export type MovementType =
  | 'goods_in'
  | 'sale_out'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'transfer_in'
  | 'transfer_out';

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const LIMITS = {
  ID_MAX: 128,
  NAME_MAX: 120,
  PRODUCT_NAME_MAX: 140,
  SKU_MAX: 64,
  BARCODE_MAX: 64,
  CATEGORY_MAX: 80,
  UNIT_MAX: 24,
  SUPPLIER_MAX: 120,
  NOTE_MAX: 200,
  REFERENCE_MAX: 100,
  ADDRESS_MAX: 240,
  PHONE_MAX: 40,
  CODE_MAX: 24,
  RECEIPT_FOOTER_MAX: 240,
  CURRENCY_MAX: 10,
  EMAIL_MAX: 254,
  MAX_SALE_ITEMS: 100,
  MAX_MEMBERS: 20,
  HERO_CTA_MAX: 40,
  HERO_IMAGES_MAX: 5,
  HERO_IMAGE_MAX_LEN: 160000,
} as const;

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  activeStoreId: string;
  activeBranchId: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface UserPrivateSecurity {
  uid: string;
  email: string;
  mfaEnabled: boolean;
  totpSecret: string;
  backupCodes: string[];
  pushNotificationsEnabled: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Store {
  id: string;
  name: string;
  currency: string;
  taxRate: number;
  receiptFooter: string;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StaffMember {
  uid: string;
  storeId: string;
  ownerId: string;
  memberUids: string[];
  displayName: string;
  role: UserRole;
  assignedBranchId: string;
  status: 'active' | 'revoked';
  inviteId: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StaffInvite {
  id: string;
  storeId: string;
  ownerId: string;
  email: string;
  role: 'manager' | 'cashier';
  assignedBranchId: string;
  status: 'pending' | 'accepted' | 'revoked';
  staffName?: string;
  staffUid?: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StaffDirectoryEntry {
  id: string;
  storeId: string;
  inviteId: string;
  ownerId: string;
  staffUid: string;
  role: 'manager' | 'cashier';
  assignedBranchId: string;
  nameHash: string;
  status: 'active' | 'pending' | 'revoked';
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Branch {
  id: string;
  storeId: string;
  ownerId: string;
  memberUids: string[];
  name: string;
  code: string;
  address: string;
  phone: string;
  managerName: string;
  status: 'active' | 'inactive';
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Product {
  id: string;
  storeId: string;
  branchId: string;
  ownerId: string;
  memberUids: string[];
  sku: string;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  stockQty: number;
  reorderLevel: number;
  openingStockToday: number;
  goodsInToday: number;
  goodsOutToday: number;
  lastResetDate: string;
  supplier: string;
  isActive: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface SaleLineItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
}

export interface Sale {
  id: string;
  receiptNumber: string;
  storeId: string;
  branchId: string;
  branchName: string;
  ownerId: string;
  memberUids: string[];
  cashierUid: string;
  cashierName: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  totalCost: number;
  amountTendered: number;
  changeDue: number;
  itemCount: number;
  items: SaleLineItem[];
  status: 'completed' | 'voided';
  saleDate: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StockMovement {
  id: string;
  storeId: string;
  branchId: string;
  branchName: string;
  productId: string;
  productName: string;
  sku: string;
  ownerId: string;
  memberUids: string[];
  type: MovementType;
  quantity: number;
  previousQty: number;
  newQty: number;
  unitCost: number;
  reference: string;
  supplierOrNote: string;
  actorUid: string;
  actorName: string;
  movementDate: string;
  createdAt?: Timestamp | unknown;
}

export interface LowStockAlert {
  id: string;
  storeId: string;
  branchId: string;
  branchName: string;
  productId: string;
  productName: string;
  sku: string;
  ownerId: string;
  memberUids: string[];
  currentQty: number;
  reorderLevel: number;
  severity: 'low' | 'critical';
  acknowledged: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StorefrontPickupBranch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
}

export interface StorefrontConfig {
  id: string;
  storeId: string;
  ownerId: string;
  memberUids: string[];
  storeName: string;
  tagline: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroCtaText?: string;
  heroImages?: string[];
  currency: string;
  taxRate: number;
  deliveryFee: number;
  freeDeliveryThreshold: number;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  bankTransferInstructions: string;
  featuredBranchId: string;
  isPublished: boolean;
  pickupBranches: StorefrontPickupBranch[];
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StorefrontProduct {
  id: string;
  storeId: string;
  branchId: string;
  branchName: string;
  ownerId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  sellingPrice: number;
  stockQty: number;
  description: string;
  imageUrl: string;
  featured: boolean;
  isActive: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export type OnlineOrderStatus = 'pending' | 'preparing' | 'ready' | 'fulfilled' | 'cancelled';
export type OnlinePaymentMethod = 'cod' | 'transfer' | 'pickup_pay';

export interface OnlineOrderItem {
  productId: string;
  branchId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OnlineOrder {
  id: string;
  orderNumber: string;
  storeId: string;
  branchId: string;
  branchName: string;
  ownerId: string;
  memberUids: string[];
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  fulfillmentType: 'delivery' | 'pickup';
  deliveryAddress: string;
  orderNote: string;
  paymentMethod: OnlinePaymentMethod;
  subtotal: number;
  deliveryFee: number;
  taxAmount: number;
  totalAmount: number;
  itemCount: number;
  items: OnlineOrderItem[];
  status: OnlineOrderStatus;
  saleId: string;
  receiptNumber: string;
  orderDate: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface StoreNotificationSettings {
  id: string;
  storeId: string;
  ownerId: string;
  adminAlertEmail: string;
  emailAlertsEnabled: boolean;
  pushAlertsEnabled: boolean;
  soundAlertsEnabled: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function getTodayDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCurrency(amount: number, currency = '$'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${currency}${safe.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Pending sync';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    const d = (ts as { toDate: () => Date }).toDate();
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (ts instanceof Date) {
    return ts.toLocaleString();
  }
  return String(ts);
}

export function createSafeId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
    : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}
