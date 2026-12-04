export const STOREFRONT_HERO_IMAGE = '/src/assets/images/hero_modern_grocer_1796211905465.jpg';

export const HERO_PRESET_IMAGES: ReadonlyArray<{ id: string; label: string; url: string }> = [
  {
    id: 'modern_grocer',
    label: 'Modern Storefront',
    url: '/src/assets/images/hero_modern_grocer_1796211905465.jpg',
  },
  {
    id: 'store_showcase',
    label: 'Retail Showcase',
    url: '/src/assets/images/login_store_showcase_1796202223940.jpg',
  },
  {
    id: 'fresh_produce',
    label: 'Fresh Produce',
    url: '/src/assets/images/cat_fresh_produce_1796211905722.jpg',
  },
  {
    id: 'dairy_bakery',
    label: 'Dairy & Bakery',
    url: '/src/assets/images/cat_dairy_bakery_1796211906929.jpg',
  },
  {
    id: 'beverages_snacks',
    label: 'Drinks & Snacks',
    url: '/src/assets/images/cat_beverages_snacks_1796211907027.jpg',
  },
  {
    id: 'grains_pantry',
    label: 'Grains & Pantry',
    url: '/src/assets/images/cat_grains_pantry_1796211905465.jpg',
  },
  {
    id: 'household',
    label: 'Household Goods',
    url: '/src/assets/images/cat_household_essentials_1796211908485.jpg',
  },
];

const CATEGORY_IMAGES = {
  grains: '/src/assets/images/cat_grains_pantry_1796211905465.jpg',
  produce: '/src/assets/images/cat_fresh_produce_1796211905722.jpg',
  dairyBakery: '/src/assets/images/cat_dairy_bakery_1796211906929.jpg',
  beveragesSnacks: '/src/assets/images/cat_beverages_snacks_1796211907027.jpg',
  household: '/src/assets/images/cat_household_essentials_1796211908485.jpg',
} as const;

const SAFE_RASTER_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
export const MAX_HERO_IMAGE_LENGTH = 160000;
export const MAX_HERO_IMAGES = 5;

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
  if (!trimmed || trimmed.length > MAX_HERO_IMAGE_LENGTH) return false;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) return true;
  if (SAFE_RASTER_DATA_URL_REGEX.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeHeroImages(images?: string[] | null): string[] {
  if (!Array.isArray(images)) return [];
  const unique: string[] = [];
  for (const raw of images) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!isSafeImageSrc(trimmed)) continue;
    if (!unique.includes(trimmed)) {
      unique.push(trimmed);
    }
    if (unique.length >= MAX_HERO_IMAGES) break;
  }
  return unique;
}

export function resolveHeroImages(storefront?: { heroImages?: string[] } | null): string[] {
  const clean = sanitizeHeroImages(storefront?.heroImages);
  return clean.length > 0 ? clean : [STOREFRONT_HERO_IMAGE];
}

export async function compressHeroImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not load "${file.name}".`));
      el.src = objectUrl;
    });

    const maxWidths = [1280, 960, 760];
    const qualities = [0.82, 0.72, 0.6, 0.48];
    const mimeTypes = ['image/webp', 'image/jpeg'];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not supported in this browser.');
    }

    for (const maxWidth of maxWidths) {
      const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 500) * scale));
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const mime of mimeTypes) {
        for (const q of qualities) {
          const dataUrl = canvas.toDataURL(mime, q);
          if (SAFE_RASTER_DATA_URL_REGEX.test(dataUrl) && dataUrl.length <= 135000) {
            return dataUrl;
          }
        }
      }
    }

    throw new Error(`"${file.name}" is too large even after compression. Try a smaller image or an image URL.`);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const DEFAULT_BANK_ACCOUNT = {
  bankName: 'Zenith Bank',
  accountNumber: '1234567890',
  accountName: 'Benny Access',
} as const;

export const DEFAULT_BANK_TRANSFER_INSTRUCTIONS =
  `${DEFAULT_BANK_ACCOUNT.bankName} · Account No: ${DEFAULT_BANK_ACCOUNT.accountNumber} · Account Name: ${DEFAULT_BANK_ACCOUNT.accountName}`;

export function isLegacyOrDefaultBankInstructions(instructions?: string | null): boolean {
  const trimmed = instructions?.trim() || '';
  if (!trimmed) return true;
  if (trimmed === DEFAULT_BANK_TRANSFER_INSTRUCTIONS) return true;
  return /cash on delivery|pay on delivery|ask cashier|bank transfer details/i.test(trimmed);
}

export const STORE_WHATSAPP_NUMBER_DISPLAY = '+234 806 665 7244';
export const STORE_WHATSAPP_DIGITS = '2348066657244';

export function buildWhatsAppChatUrl(message: string): string {
  const clean = message.trim() || 'Hello, I would like to send proof of payment for my store order.';
  return `https://wa.me/${STORE_WHATSAPP_DIGITS}?text=${encodeURIComponent(clean)}`;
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
