export const STOREFRONT_HERO_IMAGE = '/src/assets/images/hero_modern_grocer_1796211905465.jpg';

const CATEGORY_IMAGES = {
  grains: '/src/assets/images/cat_grains_pantry_1796211905465.jpg',
  produce: '/src/assets/images/cat_fresh_produce_1796211905722.jpg',
  dairyBakery: '/src/assets/images/cat_dairy_bakery_1796211906929.jpg',
  beveragesSnacks: '/src/assets/images/cat_beverages_snacks_1796211907027.jpg',
  household: '/src/assets/images/cat_household_essentials_1796211908485.jpg',
} as const;

export function resolveProductImage(category: string, name = '', customUrl = ''): string {
  if (customUrl && isSafeImageSrc(customUrl)) {
    return customUrl;
  }
  const key = `${category} ${name}`.toLowerCase();

  if (/(produce|fruit|veg|avocado|tomato|salad|apple|banana|onion|fresh)/.test(key)) {
    return CATEGORY_IMAGES.produce;
  }
  if (/(dairy|milk|cheese|yogurt|butter|egg|bakery|bread|sourdough|loaf|pastry)/.test(key)) {
    return CATEGORY_IMAGES.dairyBakery;
  }
  if (/(beverage|drink|juice|water|soda|coffee|tea|snack|almond|nut|chip|biscuit)/.test(key)) {
    return CATEGORY_IMAGES.beveragesSnacks;
  }
  if (/(household|clean|detergent|soap|towel|paper|wash|care|hygiene)/.test(key)) {
    return CATEGORY_IMAGES.household;
  }
  return CATEGORY_IMAGES.grains;
}

export function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildPublicShopUrl(storeId: string): string {
  if (typeof window === 'undefined') return `/?shop=${encodeURIComponent(storeId)}`;
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('shop', storeId);
  return url.toString();
}
