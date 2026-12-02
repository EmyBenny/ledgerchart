/**
 * Phase 0 Dirty Dozen Security Rule Verification Matrix
 * Documents adversarial payloads verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedResult: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Unverified Email Spoof',
    collectionPath: '/stores/store_1',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'u1', token: { email: 'uzorbenny51@gmail.com', email_verified: false } } }
  },
  {
    id: 'DD-02',
    name: 'Owner Hijacking on Store Create',
    collectionPath: '/stores/store_2',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { id: 'store_2', ownerId: 'victim_uid', memberUids: ['victim_uid'] }
  },
  {
    id: 'DD-03',
    name: 'Shadow Ghost Field Injection',
    collectionPath: '/stores/store_1/products/prod_1',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { id: 'prod_1', isVerified: true, shadowRole: 'admin' }
  },
  {
    id: 'DD-04',
    name: 'Oversized Document ID Poisoning',
    collectionPath: `/stores/store_1/products/${'A'.repeat(500)}`,
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { id: 'A'.repeat(500) }
  },
  {
    id: 'DD-05',
    name: 'Cross-User Private PII Read',
    collectionPath: '/users/user_b/private/security',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    payload: { callerUid: 'user_a' }
  },
  {
    id: 'DD-06',
    name: 'Blanket List Scraping on Products and StaffDirectory',
    collectionPath: '/staffDirectory',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    payload: { callerUid: 'outsider_uid' }
  },
  {
    id: 'DD-07',
    name: 'Manager or Cashier Attempting to Appoint Staff / Create Invite',
    collectionPath: '/stores/store_1/invites/inv_attacker',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { id: 'inv_attacker', storeId: 'store_1', role: 'cashier', email: 'rogue@shop.com' }
  },
  {
    id: 'DD-08',
    name: 'Client Timestamp Forgery on Sale',
    collectionPath: '/stores/store_1/sales/sale_1',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' }
  },
  {
    id: 'DD-09',
    name: 'Immutable Field Mutation on Product',
    collectionPath: '/stores/store_1/products/prod_1',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    payload: { ownerId: 'attacker_uid', storeId: 'other_store' }
  },
  {
    id: 'DD-10',
    name: 'Cashier Price Tampering / Stock Inflation',
    collectionPath: '/stores/store_1/products/prod_1',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    payload: { sellingPrice: 0.01, stockQty: 99999 }
  },
  {
    id: 'DD-11',
    name: 'Terminal State Bypass on Voided Sale',
    collectionPath: '/stores/store_1/sales/sale_voided',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    payload: { status: 'completed', totalAmount: 0 }
  },
  {
    id: 'DD-12',
    name: 'Invalid Array / Type Poisoning',
    collectionPath: '/stores/store_1/sales/sale_2',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    payload: { items: [], memberUids: Array(25).fill('u1') }
  }
];
