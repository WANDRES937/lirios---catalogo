import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bell,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  Images,
  Landmark,
  MapPin,
  Minus,
  Package,
  PackageCheck,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  X,
  ZoomIn,
} from 'lucide-react';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildCustomerWhatsAppLinks,
  buildGoogleMapsDirectionsUrl,
  buildWhatsAppDirectUrl,
  buildWompiCheckoutUrl,
  formatCurrency,
  formatDateShort,
  formatIsoDateFriendly,
  generateOrderCode,
  getDueDateStatus,
  getPublicAppOrigin,
  isLocalDeliveryCarrier,
  isValidWompiPublicKey,
  normalizeCarrierDisplay,
  resolveCarrierTrackingUrl,
  sanitizeHttpsUrl,
  sanitizeId,
  SHIPPING_STATUS_LABELS,
  SHIPPING_TIMELINE_STEPS,
} from '../lib/format';
import { HERO_IMAGE_PATH } from '../lib/seedData';
import type {
  CartItem,
  Combo,
  OrderItem,
  OrderPaymentChannel,
  OrderTracking,
  Product,
  ProductGender,
  PublicStoreConfig,
  SeasonTheme,
} from '../types';
import { ProductImage } from './ProductImage';
import {
  GoogleMapsAddressField,
  type MapsVerifiedLocation,
} from './GoogleMapsAddressField';

interface CustomerStorefrontProps {
  products: Product[];
  combos: Combo[];
  loading: boolean;
  storeConfig: PublicStoreConfig;
  selectedCategory: 'Todos' | 'Perfumes' | 'Accesorios';
  onCategoryChange: (cat: 'Todos' | 'Perfumes' | 'Accesorios') => void;
  cart: CartItem[];
  onAddToCart: (product: Product, qty?: number, selectedVariant?: string) => void;
  onAddComboToCart: (combo: Combo, productA: Product, productB: Product) => void;
  onUpdateCartQty: (cartKey: string, qty: number) => void;
  onClearCart: () => void;
  cartOpen: boolean;
  onSetCartOpen: (open: boolean) => void;
  openTrackingNonce?: number;
  mapsAvailable?: boolean;
  mapsQuotaExceeded?: boolean;
}

type DeliveryZone = 'cali_urbana' | 'cali_rural' | 'otra_ciudad';
type PaymentFlowChoice = 'web' | 'whatsapp';
type WebPayMethod = 'pse' | 'bre_b' | 'nequi';

const OUTSIDE_CALI_PLACES: { pattern: RegExp; label: string }[] = [
  { pattern: /\bjamundi\b/i, label: 'Jamundí' },
  { pattern: /\balfaguara\b/i, label: 'Jamundí (Alfaguara)' },
  { pattern: /\bpotrerito\b/i, label: 'Jamundí (Potrerito)' },
  { pattern: /\bterranova\b/i, label: 'Jamundí (Terranova)' },
  { pattern: /\bpalmira\b/i, label: 'Palmira' },
  { pattern: /\brozo\b/i, label: 'Palmira (Rozo)' },
  { pattern: /\bamaime\b/i, label: 'Palmira (Amaime)' },
  { pattern: /\byumbo\b/i, label: 'Yumbo' },
  { pattern: /\bdapa\b/i, label: 'Yumbo (Dapa)' },
  { pattern: /\bcandelaria\b/i, label: 'Candelaria' },
  { pattern: /\bjuanchito\b/i, label: 'Candelaria (Juanchito)' },
  { pattern: /\bvilla gorgona\b/i, label: 'Candelaria (Villa Gorgona)' },
  { pattern: /\bdagua\b/i, label: 'Dagua' },
  { pattern: /\bflorida\b/i, label: 'Florida' },
  { pattern: /\bpradera\b/i, label: 'Pradera' },
  { pattern: /\bcerrito\b/i, label: 'El Cerrito' },
  { pattern: /\bginebra\b/i, label: 'Ginebra' },
  { pattern: /\bguacari\b/i, label: 'Guacarí' },
  { pattern: /\bbuga\b/i, label: 'Buga' },
  { pattern: /\btulua\b/i, label: 'Tuluá' },
  { pattern: /\bvijes\b/i, label: 'Vijes' },
  { pattern: /\brestrepo\b/i, label: 'Restrepo' },
  { pattern: /\bcalima\b/i, label: 'Calima Darién' },
  { pattern: /\bpuerto tejada\b/i, label: 'Puerto Tejada' },
  { pattern: /\bvilla rica\b/i, label: 'Villa Rica' },
  { pattern: /\bsantander de quilichao\b/i, label: 'Santander de Quilichao' },
  { pattern: /\bpopayan\b/i, label: 'Popayán' },
  { pattern: /\bbogota\b/i, label: 'Bogotá' },
  { pattern: /\bmedellin\b/i, label: 'Medellín' },
  { pattern: /\bbarranquilla\b/i, label: 'Barranquilla' },
  { pattern: /\bcartagena\b/i, label: 'Cartagena' },
  { pattern: /\bpereira\b/i, label: 'Pereira' },
  { pattern: /\barmenia\b/i, label: 'Armenia' },
  { pattern: /\bmanizales\b/i, label: 'Manizales' },
  { pattern: /\bpasto\b/i, label: 'Pasto' },
  { pattern: /\bneiva\b/i, label: 'Neiva' },
  { pattern: /\bibague\b/i, label: 'Ibagué' },
  { pattern: /\bbucaramanga\b/i, label: 'Bucaramanga' },
  { pattern: /\bcucuta\b/i, label: 'Cúcuta' },
  { pattern: /\bvillavicencio\b/i, label: 'Villavicencio' },
  { pattern: /\bsanta marta\b/i, label: 'Santa Marta' },
  { pattern: /\bmonteria\b/i, label: 'Montería' },
];

const CALI_RURAL_PLACES: { pattern: RegExp; label: string }[] = [
  { pattern: /\bla buitrera\b|\bbuitrera\b/i, label: 'La Buitrera' },
  { pattern: /\bel hormiguero\b|\bhormiguero\b/i, label: 'El Hormiguero' },
  { pattern: /\bmontebello\b/i, label: 'Montebello' },
  { pattern: /\bfelidia\b/i, label: 'Felidia' },
  { pattern: /\bgolondrinas\b/i, label: 'Golondrinas' },
  { pattern: /\bla leonera\b|\bleonera\b/i, label: 'La Leonera' },
  { pattern: /\bpichinde\b/i, label: 'Pichindé' },
  { pattern: /\bvillacarmelo\b|\bvilla carmelo\b/i, label: 'Villacarmelo' },
  { pattern: /\bsaladillo\b|\bsaladito\b/i, label: 'El Saladito / Saladillo' },
  { pattern: /\bnavarro\b/i, label: 'Navarro' },
  { pattern: /\bvoragine\b/i, label: 'La Vorágine' },
  { pattern: /\byanaconas\b/i, label: 'Yanaconas' },
  { pattern: /\bla elvira\b/i, label: 'La Elvira' },
  { pattern: /\bvereda pance\b|\bpance rural\b|\brio pance\b/i, label: 'Pance Rural' },
  { pattern: /\bcorregimiento\b|\bvereda\b|\bparcelacion\b|\bfinca\b|\bkilometro\b|\bkm\s*\d/i, label: 'Zona rural' },
];

function normalizeLocationText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isUrbanCaliCityText(rawCity: string): boolean {
  const norm = normalizeLocationText(rawCity).trim();
  if (!norm) return true;
  return (
    norm === 'cali' ||
    norm === 'santiago de cali' ||
    norm === 'cali valle' ||
    norm === 'cali valle del cauca' ||
    norm === 'santiago de cali valle del cauca'
  );
}

function detectLocationOverride(params: {
  city: string;
  neighborhood: string;
  address: string;
  mapsLocation: MapsVerifiedLocation | null;
}): { zone: 'otra_ciudad' | 'cali_rural'; label: string } | null {
  const { city, neighborhood, address, mapsLocation } = params;

  // 1. If Google Maps explicitly resolved a city outside Santiago de Cali, override immediately
  if (mapsLocation?.city) {
    const normMapsCity = normalizeLocationText(mapsLocation.city).trim();
    if (normMapsCity && !isUrbanCaliCityText(normMapsCity)) {
      return { zone: 'otra_ciudad', label: mapsLocation.city.trim() };
    }
  }

  // 2. Check explicit City / Municipality field typed by the customer
  const trimmedCity = city.trim();
  if (trimmedCity) {
    const normCity = normalizeLocationText(trimmedCity);
    for (const item of CALI_RURAL_PLACES) {
      if (item.pattern.test(normCity)) {
        return { zone: 'cali_rural', label: item.label };
      }
    }
    for (const item of OUTSIDE_CALI_PLACES) {
      if (item.pattern.test(normCity)) {
        return { zone: 'otra_ciudad', label: item.label };
      }
    }
    // Any complete municipality name (3+ chars) that isn't a prefix of "cali" / "santiago de cali"
    if (
      normCity.length >= 3 &&
      !'santiago de cali'.startsWith(normCity) &&
      !'cali'.startsWith(normCity) &&
      !isUrbanCaliCityText(normCity)
    ) {
      return { zone: 'otra_ciudad', label: trimmedCity };
    }
  }

  // 3. Check barrio, address, and Google Maps formatted address / neighborhood keywords
  const combined = normalizeLocationText(
    `${neighborhood} ${address} ${mapsLocation?.neighborhood || ''} ${mapsLocation?.formattedAddress || ''}`
  );
  if (!combined.trim()) return null;
  for (const item of OUTSIDE_CALI_PLACES) {
    if (item.pattern.test(combined)) {
      return { zone: 'otra_ciudad', label: item.label };
    }
  }
  for (const item of CALI_RURAL_PLACES) {
    if (item.pattern.test(combined)) {
      return { zone: 'cali_rural', label: item.label };
    }
  }
  return null;
}

interface SubmittedOrderConfirmation {
  orderCode: string;
  customerName: string;
  customerAddress: string;
  subtotal: number;
  shippingCost: number;
  shippingIncluded: boolean;
  shippingStatusLabel: string;
  isGift: boolean;
  giftWrapFee: number;
  giftWrapStyle: string;
  giftMessage: string;
  total: number;
  paymentChannel: OrderPaymentChannel;
  paymentReference: string;
  pseGatewayUrl: string;
  whatsappUrl: string;
  appUrl: string;
  fallbackUrl: string;
  items: OrderItem[];
}

const SEASON_THEME_STYLES: Record<
  SeasonTheme,
  { container: string; badge: string; button: string; subtext: string }
> = {
  navidad: {
    container: 'bg-gradient-to-r from-[#123726] via-[#1B4B35] to-[#123726] text-white border-b border-amber-300/30',
    badge: 'bg-amber-300 text-stone-950',
    button: 'bg-amber-300 text-stone-950 hover:bg-amber-200',
    subtext: 'text-emerald-100',
  },
  dorado: {
    container: 'bg-gradient-to-r from-stone-900 via-[#2E2418] to-stone-900 text-white border-b border-amber-400/30',
    badge: 'bg-amber-300 text-stone-950',
    button: 'bg-amber-300 text-stone-950 hover:bg-amber-200',
    subtext: 'text-amber-100/90',
  },
  san_valentin: {
    container: 'bg-gradient-to-r from-[#7A1C3D] via-[#9E2A52] to-[#B5446E] text-white border-b border-rose-200/30',
    badge: 'bg-rose-100 text-[#7A1C3D]',
    button: 'bg-white text-[#7A1C3D] hover:bg-rose-50',
    subtext: 'text-rose-100',
  },
  madres: {
    container: 'bg-gradient-to-r from-[#FDF2F6] via-[#F9E2EB] to-[#FDF2F6] text-stone-900 border-b border-[#E7C2D1]',
    badge: 'bg-[#B5446E] text-white',
    button: 'bg-[#B5446E] text-white hover:bg-[#99345A]',
    subtext: 'text-stone-700',
  },
  boutique: {
    container: 'bg-gradient-to-r from-[#FDF2F6] via-[#F8E4EC] to-[#FDF2F6] text-stone-900 border-b border-[#E7C2D1]',
    badge: 'bg-stone-900 text-white',
    button: 'bg-stone-900 text-white hover:bg-stone-800',
    subtext: 'text-stone-700',
  },
};

function getProductPhotos(product: Product): string[] {
  const raw = [product.imageUrl, ...(product.galleryUrls || [])]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function getPromoInfo(product: Product): {
  isPromo: boolean;
  discountPct: number;
  triggerText: string;
  compareAt: number;
} {
  const isPromo = Boolean(product.promoActive);
  const compareAt = isPromo ? Math.max(0, Number(product.compareAtPrice || 0)) : 0;
  const discountPct =
    isPromo && compareAt > product.price && product.price > 0
      ? Math.round(((compareAt - product.price) / compareAt) * 100)
      : 0;
  const triggerText = isPromo ? product.promoTrigger?.trim() || 'Oferta especial' : '';
  return { isPromo, discountPct, triggerText, compareAt };
}

export function CustomerStorefront({
  products,
  combos,
  loading,
  storeConfig,
  selectedCategory,
  onCategoryChange,
  cart,
  onAddToCart,
  onAddComboToCart,
  onUpdateCartQty,
  onClearCart,
  cartOpen,
  onSetCartOpen,
  openTrackingNonce = 0,
  mapsAvailable = false,
  mapsQuotaExceeded = false,
}: CustomerStorefrontProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGender, setSelectedGender] = useState<'Todos' | ProductGender>('Todos');
  const [selectedOccasion, setSelectedOccasion] = useState<string>('Todas');
  const [onlyBestSellers, setOnlyBestSellers] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailPhotoIndex, setDetailPhotoIndex] = useState(0);
  const [cardPhotoIndex, setCardPhotoIndex] = useState<Record<string, number>>({});
  const [detailQty, setDetailQty] = useState(1);
  const [detailVariantQtys, setDetailVariantQtys] = useState<Record<string, number>>({});

  // Checkout form state
  const [deliveryZone, setDeliveryZone] = useState<DeliveryZone | null>(null);
  const [otherCity, setOtherCity] = useState('');
  const [mapsVerifiedLocation, setMapsVerifiedLocation] =
    useState<MapsVerifiedLocation | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerNeighborhood, setCustomerNeighborhood] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [giftWrapStyle, setGiftWrapStyle] = useState('');
  const [previewPaper, setPreviewPaper] = useState<{ label: string; imageUrl: string } | null>(null);
  const [giftMessage, setGiftMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentFlowChoice, setPaymentFlowChoice] = useState<PaymentFlowChoice>(() =>
    storeConfig.checkoutMode === 'web' ? 'web' : 'whatsapp'
  );
  const [webPayMethod, setWebPayMethod] = useState<WebPayMethod>(() =>
    storeConfig.pseEnabled === false && storeConfig.breBEnabled !== false ? 'bre_b' : 'pse'
  );
  const [pseBank, setPseBank] = useState('Banco AV Villas');
  const [paymentReference, setPaymentReference] = useState('');
  const [copiedBreBKey, setCopiedBreBKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<SubmittedOrderConfirmation | null>(null);

  // Order & Shipping Guide Tracking state
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [trackingQuery, setTrackingQuery] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingResult, setTrackingResult] = useState<OrderTracking | null>(null);
  const [copiedTrackingNumber, setCopiedTrackingNumber] = useState(false);

  // Customer Offer Subscription state
  const [subName, setSubName] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [subEmail, setSubEmail] = useState('');
  const [subCity, setSubCity] = useState('');
  const [subSaving, setSubSaving] = useState(false);
  const [subFeedback, setSubFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const checkoutMode = storeConfig.checkoutMode || 'both';
  const pseAvailable = storeConfig.pseEnabled !== false;
  const breBAvailable = storeConfig.breBEnabled !== false;
  const nequiAvailable = storeConfig.nequiEnabled !== false;
  const hideAccountNumbers = storeConfig.hideAccountNumbersFromCustomer !== false;
  const hasReadyWebGateway = Boolean(
    isValidWompiPublicKey(storeConfig.pseWompiPublicKey) ||
      sanitizeHttpsUrl(storeConfig.psePaymentUrl)
  );
  const hasWorkingManualTransfer = !hideAccountNumbers && Boolean(storeConfig.breBKey);
  const hasAnyWorkingWebPayment = hasReadyWebGateway || hasWorkingManualTransfer;

  const effectiveFlowChoice: PaymentFlowChoice =
    checkoutMode === 'whatsapp'
      ? 'whatsapp'
      : checkoutMode === 'web'
        ? hasAnyWorkingWebPayment
          ? 'web'
          : 'whatsapp'
        : hasAnyWorkingWebPayment
          ? paymentFlowChoice
          : 'whatsapp';
  const effectiveWebMethod: WebPayMethod = (() => {
    if (webPayMethod === 'pse' && pseAvailable) return 'pse';
    if (webPayMethod === 'bre_b' && breBAvailable) return 'bre_b';
    if (webPayMethod === 'nequi' && nequiAvailable) return 'nequi';
    if (pseAvailable) return 'pse';
    if (breBAvailable) return 'bre_b';
    if (nequiAvailable) return 'nequi';
    return 'pse';
  })();

  const occasionTagsEnabled = storeConfig.occasionTagsEnabled !== false;
  const bestSellersEnabled = storeConfig.bestSellersEnabled !== false;
  const cartShippingBarEnabled = storeConfig.cartShippingBarEnabled !== false;
  const giftOptionEnabled = storeConfig.giftOptionEnabled !== false;
  const giftPaperEnabled = storeConfig.giftPaperEnabled !== false;
  const giftPaperOptions = useMemo(() => {
    const raw = storeConfig.giftPaperOptions;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map((x) => x.trim()).filter(Boolean).slice(0, 6);
    }
    return [
      'Papel Rosa Boutique (Mujer)',
      'Papel Clásico Negro/Dorado (Hombre)',
      'Papel Dorado Lujo',
      'Papel Blanco Minimalista',
    ];
  }, [storeConfig.giftPaperOptions]);
  const giftPaperItems = useMemo(() => {
    const rawImgs = Array.isArray(storeConfig.giftPaperImages) ? storeConfig.giftPaperImages : [];
    const usingCustomOptions =
      Array.isArray(storeConfig.giftPaperOptions) && storeConfig.giftPaperOptions.length > 0;
    return giftPaperOptions.map((label, idx) => ({
      label,
      imageUrl: usingCustomOptions && typeof rawImgs[idx] === 'string' ? rawImgs[idx].trim() : '',
    }));
  }, [giftPaperOptions, storeConfig.giftPaperOptions, storeConfig.giftPaperImages]);
  const configuredGiftWrapFee = Math.max(0, Number(storeConfig.giftWrapFee ?? 0));
  const autoHideOutOfStock = Boolean(storeConfig.autoHideOutOfStock);

  const isCatalogProductVisible = (p: Product) =>
    Boolean(p.active) && (!autoHideOutOfStock || p.stock > 0);

  const availableOccasions = useMemo(() => {
    if (!occasionTagsEnabled) return [];
    const set = new Set<string>();
    products.forEach((p) => {
      if (isCatalogProductVisible(p) && p.occasionTag && p.occasionTag.trim()) {
        set.add(p.occasionTag.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products, occasionTagsEnabled, autoHideOutOfStock]);

  const hasBestSellers = useMemo(
    () =>
      bestSellersEnabled &&
      products.some((p) => isCatalogProductVisible(p) && p.isBestSeller),
    [products, bestSellersEnabled, autoHideOutOfStock]
  );

  const visibleProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (!isCatalogProductVisible(p)) return false;
      if (selectedCategory !== 'Todos' && p.category !== selectedCategory) return false;
      if (selectedGender !== 'Todos' && (p.gender || 'Unisex') !== selectedGender) return false;
      if (
        occasionTagsEnabled &&
        selectedOccasion !== 'Todas' &&
        (p.occasionTag || '').trim() !== selectedOccasion
      ) {
        return false;
      }
      if (bestSellersEnabled && onlyBestSellers && !p.isBestSeller) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.occasionTag || '').toLowerCase().includes(q) ||
        (p.variants || []).some((v) => v.label.toLowerCase().includes(q))
      );
    });
  }, [
    products,
    autoHideOutOfStock,
    selectedCategory,
    selectedGender,
    selectedOccasion,
    onlyBestSellers,
    occasionTagsEnabled,
    bestSellersEnabled,
    searchTerm,
  ]);

  const resolvedCombos = useMemo(() => {
    if (!storeConfig.combosEnabled) return [];
    return combos
      .filter((c) => c.active && Array.isArray(c.productIds) && c.productIds.length === 2)
      .map((combo) => {
        const productA = products.find((p) => p.id === combo.productIds[0] && isCatalogProductVisible(p));
        const productB = products.find((p) => p.id === combo.productIds[1] && isCatalogProductVisible(p));
        if (!productA || !productB) return null;
        return { combo, productA, productB };
      })
      .filter(
        (entry): entry is { combo: Combo; productA: Product; productB: Product } =>
          Boolean(entry)
      );
  }, [combos, products, storeConfig.combosEnabled, autoHideOutOfStock]);

  const choiceFeaturedProducts = useMemo(() => {
    if (!storeConfig.choiceSectionEnabled) return [];
    const ids = storeConfig.featuredProductIds || [];
    const byId = ids
      .map((id) => products.find((p) => p.id === id && isCatalogProductVisible(p)))
      .filter((p): p is Product => Boolean(p));
    if (byId.length > 0) return byId.slice(0, 3);
    return [];
  }, [products, storeConfig.choiceSectionEnabled, storeConfig.featuredProductIds, autoHideOutOfStock]);

  const getCartEntryKey = (entry: CartItem) =>
    `${entry.comboId ? `${entry.comboId}__` : ''}${entry.product.id}${
      entry.selectedVariant ? `__${entry.selectedVariant}` : ''
    }`;

  const getCartEntryUnitPrice = (entry: CartItem) =>
    typeof entry.unitPriceOverride === 'number' && entry.unitPriceOverride > 0
      ? entry.unitPriceOverride
      : entry.product.price;

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, entry) => sum + getCartEntryUnitPrice(entry) * entry.qty, 0),
    [cart]
  );

  const caliFreeActive =
    Boolean(storeConfig.caliFreeDelivery) || Number(storeConfig.caliDeliveryFee ?? 10000) === 0;
  const caliFee = caliFreeActive ? 0 : Math.max(0, Number(storeConfig.caliDeliveryFee ?? 10000));
  const natFreeEnabled = Boolean(storeConfig.nationalFreeShippingEnabled ?? true);
  const natMin = Math.max(0, Number(storeConfig.nationalFreeShippingMinAmount ?? 200000));
  const qualifiesNationalFree = natFreeEnabled && natMin > 0 && cartSubtotal >= natMin;
  const remainingForNationalFree = Math.max(0, natMin - cartSubtotal);
  const nationalShippingPct =
    natMin > 0 ? Math.min(100, Math.round((cartSubtotal / natMin) * 100)) : 100;

  const locationOverride = useMemo(
    () =>
      detectLocationOverride({
        city: otherCity,
        neighborhood: customerNeighborhood,
        address: customerAddress,
        mapsLocation: mapsVerifiedLocation,
      }),
    [otherCity, customerNeighborhood, customerAddress, mapsVerifiedLocation]
  );

  const effectiveZone: DeliveryZone | null = locationOverride
    ? locationOverride.zone
    : deliveryZone;

  const autoOverriddenFromCali =
    deliveryZone === 'cali_urbana' && locationOverride !== null;

  const resolvedOutsideCity =
    locationOverride?.zone === 'otra_ciudad'
      ? locationOverride.label
      : otherCity.trim();

  const calculatedShipping = effectiveZone === 'cali_urbana' ? caliFee : 0;
  const shippingIncluded =
    effectiveZone === 'cali_urbana' ||
    (effectiveZone === 'otra_ciudad' && qualifiesNationalFree);
  const calculatedGiftFee =
    giftOptionEnabled && isGift ? configuredGiftWrapFee : 0;
  const estimatedTotal = cartSubtotal + calculatedShipping + calculatedGiftFee;

  const previewPseUrl = useMemo(() => {
    const wompiUrl = buildWompiCheckoutUrl({
      publicKey: storeConfig.pseWompiPublicKey,
      amountCop: estimatedTotal,
      currency: storeConfig.currency,
      orderCode: 'PED-VISTA-PREVIA',
      customerEmail,
      customerName,
      customerPhone,
      redirectUrl: getPublicAppOrigin(),
    });
    if (wompiUrl) return wompiUrl;
    return sanitizeHttpsUrl(storeConfig.psePaymentUrl);
  }, [
    storeConfig.pseWompiPublicKey,
    storeConfig.psePaymentUrl,
    storeConfig.currency,
    estimatedTotal,
    customerEmail,
    customerName,
    customerPhone,
  ]);

  const handleOpenDetail = (product: Product, initialIdx = 0) => {
    setDetailProduct(product);
    setDetailPhotoIndex(initialIdx);
    setDetailQty(1);
    if (product.variants && product.variants.length > 0) {
      setDetailVariantQtys({ [product.variants[0].id]: 1 });
    } else {
      setDetailVariantQtys({});
    }
  };

  const normalizeTrackingCode = (raw: string) => {
    const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleaned) return '';
    if (/^[0-9]{4,8}$/.test(cleaned)) return `PED-${cleaned}`;
    return cleaned;
  };

  const handleLookupTracking = async (rawCode?: string) => {
    const code = normalizeTrackingCode(rawCode ?? trackingQuery);
    setTrackingQuery(code || (rawCode ?? trackingQuery).trim().toUpperCase());
    setTrackingError(null);
    if (!/^PED-[0-9]{4,8}$/.test(code)) {
      setTrackingResult(null);
      setTrackingError('Ingresa un código de pedido válido (ej. PED-123456 o solo los números).');
      return;
    }
    setTrackingLoading(true);
    try {
      const snap = await getDoc(doc(db, 'orderTracking', code));
      if (!snap.exists()) {
        setTrackingResult(null);
        setTrackingError(
          `No encontramos seguimiento para "${code}". Verifica tu código o escríbenos por WhatsApp si tu pedido es anterior.`
        );
      } else {
        setTrackingResult(snap.data() as OrderTracking);
      }
    } catch (err) {
      console.warn(`Error consultando seguimiento ${code}:`, err);
      setTrackingResult(null);
      setTrackingError('No pudimos consultar la guía en este momento. Intenta de nuevo.');
    } finally {
      setTrackingLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const seguir = params.get('seguir');
    if (seguir && seguir.trim()) {
      const normalized = normalizeTrackingCode(seguir);
      setTrackingOpen(true);
      setTrackingQuery(normalized);
      void handleLookupTracking(normalized);
    }
  }, []);

  useEffect(() => {
    if (openTrackingNonce > 0) {
      setTrackingOpen(true);
      setTrackingError(null);
    }
  }, [openTrackingNonce]);

  useEffect(() => {
    const activeCode = trackingOpen ? trackingResult?.orderCode : '';
    if (!activeCode || !/^PED-[0-9]{4,8}$/.test(activeCode)) return;
    const unsub = onSnapshot(
      doc(db, 'orderTracking', activeCode),
      (snap) => {
        if (snap.exists()) {
          setTrackingResult(snap.data() as OrderTracking);
        }
      },
      () => {
        // Silent fallback to manual lookup if live listener drops
      }
    );
    return () => unsub();
  }, [trackingOpen, trackingResult?.orderCode]);

  const handleSaveOfferSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubFeedback(null);
    const cleanName = subName.trim();
    const cleanPhone = subPhone.trim();
    const cleanEmail = subEmail.trim();
    const cleanCity = subCity.trim();
    if (cleanName.length < 2) {
      setSubFeedback({ type: 'err', text: 'Ingresa tu nombre para registrarte.' });
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 4) {
      setSubFeedback({ type: 'err', text: 'Ingresa un número de WhatsApp válido.' });
      return;
    }
    setSubSaving(true);
    try {
      const subId = sanitizeId('sub');
      await setDoc(doc(db, 'offerSubscribers', subId), {
        name: cleanName.slice(0, 120),
        phone: cleanPhone.slice(0, 40),
        email: cleanEmail.slice(0, 160),
        city: cleanCity.slice(0, 80),
        createdAt: serverTimestamp(),
      });
      setSubName('');
      setSubPhone('');
      setSubEmail('');
      setSubCity('');
      setSubFeedback({
        type: 'ok',
        text: '¡Listo! Tu contacto quedó guardado para avisarte cuando lancemos promociones y nuevos aromas.',
      });
    } catch (err) {
      setSubFeedback({
        type: 'err',
        text: 'No pudimos guardar tu registro en este momento. Intenta nuevamente.',
      });
      handleFirestoreError(err, OperationType.CREATE, 'offerSubscribers');
    } finally {
      setSubSaving(false);
    }
  };

  useEffect(() => {
    if (!detailProduct && !cartOpen && !trackingOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [detailProduct, cartOpen, trackingOpen]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);

    if (cart.length === 0) {
      setCheckoutError('Agrega al menos un producto a tu bolsa antes de enviar.');
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanCity = otherCity.trim();
    const cleanNeighborhood = customerNeighborhood.trim();
    const cleanAddress = customerAddress.trim();
    const cleanOtherCity = resolvedOutsideCity.trim();
    if (cleanName.length < 2) {
      setCheckoutError('Ingresa tu nombre completo.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 6) {
      setCheckoutError('Ingresa un número de WhatsApp válido para confirmar tu pedido.');
      return;
    }
    if (!effectiveZone) {
      setCheckoutError(
        'Selecciona primero tu Zona de entrega (Cali Casco Urbano, Cali Zona Rural u Otro Municipio).'
      );
      return;
    }
    if (cleanCity.length < 2 && cleanOtherCity.length < 2) {
      setCheckoutError('Escribe tu ciudad o municipio de entrega (ej. Cali, Jamundí, Palmira...).');
      return;
    }
    if (effectiveZone === 'otra_ciudad' && cleanOtherCity.length < 2) {
      setCheckoutError('Escribe el nombre del municipio o ciudad de destino (ej. Jamundí, Palmira, Popayán...).');
      return;
    }
    if (cleanNeighborhood.length < 2) {
      setCheckoutError('Ingresa el barrio, vereda o sector de entrega.');
      return;
    }
    if (cleanAddress.length < 4) {
      setCheckoutError('Ingresa tu dirección exacta (calle, carrera, número, apto o casa).');
      return;
    }

    const isWebCheckout = effectiveFlowChoice === 'web';
    const hasPublicGateway = Boolean(previewPseUrl);
    const showManualBreBKey = !hideAccountNumbers && Boolean(storeConfig.breBKey);
    const selectedPaymentChannel: OrderPaymentChannel = isWebCheckout
      ? effectiveWebMethod === 'pse'
        ? 'pse'
        : effectiveWebMethod === 'nequi' && hasPublicGateway
          ? 'pse'
          : 'bre_b'
      : 'whatsapp';

    const cleanRef = paymentReference.trim().slice(0, 120);
    if (isWebCheckout && showManualBreBKey && effectiveWebMethod !== 'pse' && cleanRef.length < 2) {
      setCheckoutError(
        'Ingresa el número de comprobante o últimos dígitos de tu transferencia para verificar tu pago.'
      );
      return;
    }

    const cityLabel =
      effectiveZone === 'cali_urbana'
        ? 'Cali (Zona urbana)'
        : effectiveZone === 'cali_rural'
          ? `Cali (Zona rural${locationOverride?.label ? ` · ${locationOverride.label}` : ''})`
          : cleanOtherCity;

    const formattedAddress = [
      `Municipio/Ciudad: ${cityLabel}`,
      `Barrio/Sector: ${cleanNeighborhood}`,
      `Dirección: ${cleanAddress}`,
      mapsVerifiedLocation?.formattedAddress
        ? `Maps: ${mapsVerifiedLocation.formattedAddress}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 250);

    const shippingTag =
      effectiveZone === 'cali_rural'
        ? '[No incluye domicilio - Zona rural de Cali, confirmar valor]'
        : effectiveZone === 'otra_ciudad'
          ? qualifiesNationalFree
            ? `[Envío nacional GRATIS Servientrega a ${cleanOtherCity} por compra >= ${formatCurrency(natMin, storeConfig.currency)}]`
            : `[No incluye domicilio/envío - Otro municipio (${cleanOtherCity}), confirmar valor]`
          : caliFreeActive
            ? '[Domicilio Cali urbana GRATIS]'
            : '';
    const webPayTag = isWebCheckout
      ? effectiveWebMethod === 'pse'
        ? `[Pago en página PSE · Banco: ${pseBank}${cleanRef ? ` · Ref: ${cleanRef}` : ''}]`
        : effectiveWebMethod === 'nequi'
          ? `[Pago en página Nequi${cleanRef ? ` · Ref: ${cleanRef}` : ''}]`
          : `[Pago en página Bre-B / Llave${cleanRef ? ` · Ref: ${cleanRef}` : ''}]`
      : '';
    const userNote = notes.trim();
    const formattedNotes = [webPayTag, shippingTag, userNote].filter(Boolean).join(' · ').slice(0, 500);

    const shippingStatusLabel =
      effectiveZone === 'cali_urbana'
        ? caliFee > 0
          ? 'Domicilio Cali urbana incluido'
          : 'Domicilio Cali urbana (Gratis)'
        : effectiveZone === 'cali_rural'
          ? 'No incluido (Zona rural de Cali — se confirma por WhatsApp)'
          : qualifiesNationalFree
            ? `Envío nacional GRATIS a ${cleanOtherCity}`
            : `No incluido (Otro municipio: ${cleanOtherCity} — valor por confirmar)`;

    setSubmitting(true);
    try {
      const orderId = sanitizeId('ord');
      const orderCode = generateOrderCode();
      const items: OrderItem[] = cart.slice(0, 20).map((entry) => {
        const variantSuffix = entry.selectedVariant ? ` · Ref: ${entry.selectedVariant}` : '';
        const itemName = entry.comboTitle
          ? `${entry.product.name}${variantSuffix} (${entry.comboTitle})`
          : `${entry.product.name}${variantSuffix}`;
        return {
          productId: entry.product.id,
          name: itemName.slice(0, 120),
          category: entry.product.category,
          qty: Math.max(1, Math.min(100, Math.round(entry.qty))),
          unitPrice: getCartEntryUnitPrice(entry),
          unitCost: Number(entry.product.cost || 0),
        };
      });

      const subtotal = items.reduce((acc, i) => acc + i.unitPrice * i.qty, 0);
      const totalCost = items.reduce((acc, i) => acc + i.unitCost * i.qty, 0);
      const cleanGiftFlag = giftOptionEnabled && isGift;
      const cleanGiftFee = cleanGiftFlag ? calculatedGiftFee : 0;
      const cleanGiftStyle =
        cleanGiftFlag && giftPaperEnabled
          ? (giftWrapStyle || giftPaperOptions[0] || '').trim().slice(0, 60)
          : '';
      const cleanGiftMsg = cleanGiftFlag ? giftMessage.trim().slice(0, 250) : '';
      const total = subtotal + calculatedShipping + cleanGiftFee;
      const netProfit = subtotal + cleanGiftFee - totalCost;
      const orderPseGatewayUrl = isWebCheckout
        ? buildWompiCheckoutUrl({
            publicKey: storeConfig.pseWompiPublicKey,
            amountCop: total,
            currency: storeConfig.currency,
            orderCode,
            customerEmail: customerEmail.trim(),
            customerName: cleanName,
            customerPhone: cleanPhone,
            redirectUrl: getPublicAppOrigin(),
          }) || sanitizeHttpsUrl(storeConfig.psePaymentUrl)
        : '';

      const payload = {
        orderCode,
        channel: 'catalogo' as const,
        status: 'pending' as const,
        customerName: cleanName.slice(0, 120),
        customerPhone: cleanPhone.slice(0, 40),
        customerEmail: customerEmail.trim().slice(0, 160),
        customerAddress: formattedAddress,
        notes: formattedNotes,
        items,
        subtotal,
        discount: 0,
        shippingCost: calculatedShipping,
        total,
        totalCost,
        netProfit,
        isGift: cleanGiftFlag,
        giftWrapFee: cleanGiftFee,
        giftWrapStyle: cleanGiftStyle,
        giftMessage: cleanGiftMsg,
        paymentMethod: 'Pendiente' as const,
        paymentChannel: selectedPaymentChannel,
        paymentStatus: isWebCheckout ? ('por_verificar' as const) : ('pendiente_whatsapp' as const),
        paymentReference: isWebCheckout
          ? effectiveWebMethod === 'pse'
            ? cleanRef || `PSE - ${pseBank}`
            : effectiveWebMethod === 'nequi'
              ? cleanRef || 'Pago Nequi'
              : cleanRef || 'Pago Llave Bre-B'
          : '',
        shippingStatus: 'recibido' as const,
        trackingCarrier: '',
        trackingNumber: '',
        trackingUrl: '',
        trackingNote: '',
        sheetsSynced: false,
        gmailSent: false,
        closedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const trackingPayload = {
        orderCode,
        shippingStatus: 'recibido' as const,
        carrier: '',
        trackingNumber: '',
        trackingUrl: '',
        destinationCity: cityLabel.slice(0, 80),
        statusNote: 'Pedido recibido. En espera de confirmación y despacho.',
        updatedAt: serverTimestamp(),
      };

      const orderPath = `orders/${orderId}`;
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'orders', orderId), payload);
        batch.set(doc(db, 'orderTracking', orderCode), trackingPayload);
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, orderPath);
      }

      const waLinks = buildCustomerWhatsAppLinks({
        ownerWhatsappPhone: storeConfig.whatsappPhone,
        storeName: storeConfig.storeName,
        orderCode,
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerAddress: formattedAddress,
        notes: formattedNotes,
        items,
        subtotal,
        shippingCost: calculatedShipping,
        shippingStatusLabel,
        isGift: cleanGiftFlag,
        giftWrapFee: cleanGiftFee,
        giftWrapStyle: cleanGiftStyle,
        giftMessage: cleanGiftMsg,
        total,
        currency: storeConfig.currency,
      });

      setConfirmation({
        orderCode,
        customerName: cleanName,
        customerAddress: formattedAddress,
        subtotal,
        shippingCost: calculatedShipping,
        shippingIncluded,
        shippingStatusLabel,
        isGift: cleanGiftFlag,
        giftWrapFee: cleanGiftFee,
        giftWrapStyle: cleanGiftStyle,
        giftMessage: cleanGiftMsg,
        total,
        paymentChannel: selectedPaymentChannel,
        paymentReference: payload.paymentReference,
        pseGatewayUrl: orderPseGatewayUrl,
        whatsappUrl: waLinks.primaryUrl,
        appUrl: waLinks.appUrl,
        fallbackUrl: waLinks.fallbackUrl,
        items,
      });
      onClearCart();

      if (isWebCheckout && orderPseGatewayUrl) {
        try {
          const payLink = document.createElement('a');
          payLink.href = orderPseGatewayUrl;
          payLink.target = '_blank';
          payLink.rel = 'noopener noreferrer';
          payLink.style.display = 'none';
          document.body.appendChild(payLink);
          payLink.click();
          document.body.removeChild(payLink);
        } catch {
          // Confirmation button below remains visible if browser blocks auto-launch
        }
      } else if (!isWebCheckout) {
        // Auto-launch WhatsApp via HTTPS Universal Link (api.whatsapp.com on mobile, web.whatsapp.com on desktop)
        // Avoiding whatsapp:// auto-click prevents Safari iPhone "address is invalid" errors
        try {
          const autoLink = document.createElement('a');
          autoLink.href = waLinks.primaryUrl;
          autoLink.target = '_blank';
          autoLink.rel = 'noopener noreferrer';
          autoLink.style.display = 'none';
          document.body.appendChild(autoLink);
          autoLink.click();
          document.body.removeChild(autoLink);
        } catch {
          // Confirmation button below remains available if browser blocks auto-launch
        }
      }
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setCustomerNeighborhood('');
      setCustomerAddress('');
      setOtherCity('');
      setMapsVerifiedLocation(null);
      setDeliveryZone(null);
      setIsGift(false);
      setGiftWrapStyle('');
      setGiftMessage('');
      setNotes('');
      setPaymentReference('');
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'No se pudo registrar el pedido. Intenta nuevamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeSeasonTheme =
    SEASON_THEME_STYLES[storeConfig.seasonTheme || 'navidad'] ||
    SEASON_THEME_STYLES.navidad;

  return (
    <main className="min-h-[calc(100vh-4rem)]">
      {/* Owner-Configured Seasonal Campaign Banner */}
      {storeConfig.seasonCampaignEnabled && (
        <section className={activeSeasonTheme.container}>
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {storeConfig.seasonBadgeText && (
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide rounded-md shrink-0 ${activeSeasonTheme.badge}`}
                >
                  {storeConfig.seasonBadgeText}
                </span>
              )}
              <div className="text-xs sm:text-sm">
                <strong className="font-semibold">
                  {storeConfig.seasonName || 'Temporada Especial'}
                </strong>
                {storeConfig.seasonBannerText && (
                  <span className={`ml-2 ${activeSeasonTheme.subtext}`}>
                    · {storeConfig.seasonBannerText}
                  </span>
                )}
              </div>
            </div>
            <a
              href={resolvedCombos.length > 0 ? '#combos-especiales' : '#catalogo-boutique'}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 text-center transition-colors ${activeSeasonTheme.button}`}
            >
              {resolvedCombos.length > 0 ? 'Ver Combos y Catálogo' : 'Ver Colección'}
            </a>
          </div>
        </section>
      )}

      {/* Storefront Hero */}
      <section className="border-b border-stone-200/90 bg-gradient-to-br from-[#FFFDFD] via-[#FDF2F6] to-[#F8E4EC]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center">
            <p className="text-[clamp(1.75rem,3.2vw,2.65rem)] leading-tight font-display font-bold tracking-tight text-[#B5446E]">
              Lirios · Fragancia &amp; Accesorios
            </p>
            <h1 className="mt-3 text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.08] font-display font-semibold text-stone-900 [text-wrap:balance]">
              Aromas que permanecen, piezas diseñadas para durar
            </h1>
            <p className="mt-4 text-base text-stone-600 leading-relaxed max-w-md">
              {storeConfig.tagline ||
                'Detalles que enamoran desde el primer instante. Explora nuestros perfumes y accesorios, y coordina tu compra fácil por WhatsApp.'}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {caliFreeActive && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
                  <Truck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Domicilio GRATIS en Cali</span>
                </span>
              )}
              {natFreeEnabled && natMin > 0 && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B5446E] bg-white border border-[#E7C2D1] rounded-md">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    Envío nacional GRATIS desde {formatCurrency(natMin, storeConfig.currency)} o 2+ perfumes
                  </span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-200 rounded-md">
                <Truck className="w-3.5 h-3.5 text-[#B5446E]" />
                <span>Entregas de 1 a 6 días hábiles según tu ciudad</span>
              </span>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="#catalogo-boutique"
                className="inline-flex items-center justify-center px-6 py-3 text-sm font-medium text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] transition-colors whitespace-nowrap shrink-0"
              >
                Explorar Catálogo
              </a>
              <button
                type="button"
                onClick={() => onSetCartOpen(true)}
                className="inline-flex items-center justify-center px-5 py-3 text-sm font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver mi bolsa
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrackingOpen(true);
                  setTrackingError(null);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3 text-sm font-medium text-[#B5446E] bg-white border border-[#E7C2D1] rounded-lg hover:bg-[#FDF2F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Truck className="w-4 h-4 shrink-0" />
                <span>Seguir mi pedido</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border border-stone-200 bg-white p-1.5 flex items-center justify-center">
              <img
                src={HERO_IMAGE_PATH}
                alt="Colección de perfumes Shaheen Gold, Khamrah y Thank U Next con lirios y accesorios dorados"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain object-center rounded-lg"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Choice Paradox Spotlight (Optional Owner-Configured 3 Recommended Options) */}
      {choiceFeaturedProducts.length > 0 && (
        <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 pb-2">
          <div className="bg-[#FDF2F6] border border-[#E7C2D1] rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold tracking-wider text-[#B5446E] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>SELECCIÓN RECOMENDADA</span>
                </p>
                <h2 className="mt-1 text-2xl font-display font-semibold text-stone-900">
                  {storeConfig.choiceSectionTitle || 'Los 3 elegidos para decidir sin dudas'}
                </h2>
              </div>
              <span className="text-xs text-stone-600">
                Nuestras {choiceFeaturedProducts.length} opciones favoritas para regalar o estrenar hoy
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {choiceFeaturedProducts.map((product, idx) => {
                const promo = getPromoInfo(product);
                const outOfStock = product.stock <= 0;
                return (
                  <article
                    key={product.id}
                    className="bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col shadow-sm"
                  >
                    <div className="relative aspect-[4/3] bg-white p-2 border-b border-stone-100 flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => handleOpenDetail(product)}
                        className="w-full h-full flex items-center justify-center cursor-pointer"
                      >
                        <ProductImage
                          src={product.imageUrl}
                          alt={product.name}
                          category={product.category}
                          objectFit="contain"
                        />
                      </button>
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-1 text-[11px] font-semibold bg-stone-900 text-white rounded-md">
                        Opción #{idx + 1}
                      </span>
                      {promo.isPromo && promo.discountPct > 0 && (
                        <span className="absolute top-2.5 right-2.5 px-2 py-1 text-[11px] font-bold bg-[#B5446E] text-white rounded-md">
                          -{promo.discountPct}%
                        </span>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-medium text-[#B5446E]">
                          {promo.isPromo
                            ? promo.triggerText
                            : `${product.category} · ${product.gender || 'Unisex'}`}
                        </p>
                        <h3 className="mt-1 text-base font-display font-semibold text-stone-900">
                          {product.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-stone-600 line-clamp-2">
                          {product.subtitle || product.description}
                        </p>
                        {!outOfStock && caliFreeActive && (
                          <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                            <Truck className="w-3 h-3 text-emerald-700" />
                            <span>Disponible · Domicilio GRATIS Cali</span>
                          </p>
                        )}
                      </div>

                      <div className="pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2">
                        <div>
                          {promo.discountPct > 0 && (
                            <span className="block text-[11px] text-stone-400 line-through tabular-nums">
                              {formatCurrency(promo.compareAt, storeConfig.currency)}
                            </span>
                          )}
                          <span className="text-base font-semibold text-stone-900 tabular-nums">
                            {formatCurrency(product.price, storeConfig.currency)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(product)}
                            className="px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-200 rounded-lg hover:bg-stone-50 cursor-pointer"
                          >
                            Ver
                          </button>
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => {
                              if (product.variants && product.variants.length > 1) {
                                handleOpenDetail(product);
                              } else {
                                onAddToCart(product, 1, product.variants?.[0]?.label);
                                onSetCartOpen(true);
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-45 cursor-pointer"
                          >
                            {outOfStock ? 'Agotado' : 'Elegir'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Combos Especiales Section (2 Perfumes or 1 Perfume + 1 Accessory) */}
      {resolvedCombos.length > 0 && (
        <section id="combos-especiales" className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 pb-2">
          <div className="bg-white border border-[#E7C2D1] rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold tracking-wider text-[#B5446E] flex items-center gap-1.5">
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>COMBOS ARMADOS PARA TI</span>
                </p>
                <h2 className="mt-1 text-2xl font-display font-semibold text-stone-900">
                  {storeConfig.combosTitle || 'Combos Especiales'}
                </h2>
              </div>
              <span className="text-xs text-stone-600">
                Lleva 2 lociones o loción + accesorio con precio especial de combo
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {resolvedCombos.map(({ combo, productA, productB }) => {
                const liveSum = (productA.price || 0) + (productB.price || 0);
                const regularSum = liveSum > 0 ? liveSum : (combo.regularPrice || 0);
                const savings = Math.max(0, regularSum - combo.comboPrice);
                const discountPct =
                  regularSum > combo.comboPrice && regularSum > 0
                    ? Math.round((savings / regularSum) * 100)
                    : 0;
                const sameProduct = productA.id === productB.id;
                const comboOutOfStock = sameProduct
                  ? productA.stock < 2
                  : productA.stock <= 0 || productB.stock <= 0;

                return (
                  <article
                    key={combo.id}
                    className="bg-[#FFFDFD] border border-stone-200 rounded-xl overflow-hidden flex flex-col justify-between shadow-sm"
                  >
                    <div className="relative grid grid-cols-2 gap-0.5 bg-[#E7C2D1] aspect-[16/9]">
                      <div className="bg-white p-1.5 overflow-hidden flex items-center justify-center">
                        <ProductImage
                          src={productA.imageUrl}
                          alt={productA.name}
                          category={productA.category}
                          objectFit="contain"
                        />
                      </div>
                      <div className="bg-white p-1.5 overflow-hidden flex items-center justify-center">
                        <ProductImage
                          src={productB.imageUrl}
                          alt={productB.name}
                          category={productB.category}
                          objectFit="contain"
                        />
                      </div>
                      <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-stone-900/90 text-white rounded-md">
                        {combo.comboType === 'dos_lociones'
                          ? '2 Lociones'
                          : combo.comboType === 'locion_accesorio'
                            ? 'Loción + Accesorio'
                            : 'Combo Especial'}
                      </span>
                      {discountPct > 0 && (
                        <span className="absolute top-2 right-2 px-2 py-0.5 text-[11px] font-bold bg-[#B5446E] text-white rounded-md">
                          -{discountPct}%
                        </span>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <h3 className="text-base font-display font-semibold text-stone-900">
                          {combo.title}
                        </h3>
                        {combo.subtitle && (
                          <p className="text-xs text-stone-600">{combo.subtitle}</p>
                        )}
                        <p className="text-[11px] text-stone-700 bg-[#FDF2F6] border border-[#E7C2D1]/70 rounded-md px-2.5 py-1.5">
                          Incluye: <strong>{productA.name}</strong> + <strong>{productB.name}</strong>
                        </p>
                      </div>

                      <div className="pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2">
                        <div>
                          {savings > 0 && (
                            <span className="block text-[11px] text-stone-400 line-through tabular-nums">
                              {formatCurrency(regularSum, storeConfig.currency)}
                            </span>
                          )}
                          <span className="text-lg font-semibold text-stone-900 tabular-nums">
                            {formatCurrency(combo.comboPrice, storeConfig.currency)}
                          </span>
                          {savings > 0 && (
                            <span className="block text-[11px] font-semibold text-emerald-700 tabular-nums">
                              Ahorras {formatCurrency(savings, storeConfig.currency)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={comboOutOfStock}
                          onClick={() => {
                            onAddComboToCart(combo, productA, productB);
                            onSetCartOpen(true);
                          }}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {comboOutOfStock ? 'Agotado' : 'Agregar Combo'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Featured Catalog Section */}
      <section id="catalogo-boutique" className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
        <div className="flex flex-col gap-5 pb-8 border-b border-stone-200">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <h2 className="text-3xl font-display font-semibold text-stone-900">
                Catálogo
              </h2>
              <p className="mt-1.5 text-sm text-stone-600">
                Selecciona tus perfumes o accesorios y agrégalos a tu bolsa para finalizar tu compra.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {/* Search Input */}
              <div className="relative">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar aroma o pieza..."
                  className="w-full sm:w-56 pl-9 pr-3 py-2 text-sm bg-white border border-stone-300 rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                />
              </div>

              {/* Interactive Segmented Category Tabs */}
              <div className="inline-flex items-center gap-1 p-1 bg-[#F8E8EE] rounded-lg border border-stone-200/90">
                {(['Todos', 'Perfumes', 'Accesorios'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onCategoryChange(cat)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-white text-[#B5446E] shadow-sm'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Gender / Audience, Best Seller & Occasion Filters */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-stone-500">Para:</span>
                {(['Todos', 'Mujer', 'Hombre', 'Unisex'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGender(g)}
                    className={`px-3 py-1 rounded-md border transition-colors cursor-pointer ${
                      selectedGender === g
                        ? 'bg-[#B5446E] text-white border-[#B5446E] font-semibold'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    {g === 'Todos' ? 'Todos' : g}
                  </button>
                ))}
                {hasBestSellers && (
                  <button
                    type="button"
                    onClick={() => setOnlyBestSellers((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-md border transition-colors cursor-pointer ${
                      onlyBestSellers
                        ? 'bg-amber-400 text-stone-950 border-amber-500 font-semibold'
                        : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Más Vendidos</span>
                  </button>
                )}
              </div>
            </div>

            {availableOccasions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-stone-500">Ocasión:</span>
                <button
                  type="button"
                  onClick={() => setSelectedOccasion('Todas')}
                  className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                    selectedOccasion === 'Todas'
                      ? 'bg-stone-900 text-white border-stone-900 font-semibold'
                      : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                  }`}
                >
                  Todas
                </button>
                {availableOccasions.map((occ) => (
                  <button
                    key={occ}
                    type="button"
                    onClick={() => setSelectedOccasion(occ)}
                    className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                      selectedOccasion === occ
                        ? 'bg-stone-900 text-white border-stone-900 font-semibold'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    {occ}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Visible Catalog Shipping Offer Banner */}
          {(caliFreeActive || (natFreeEnabled && natMin > 0)) && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-emerald-950">
                {caliFreeActive && (
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Truck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Domicilio GRATIS en Cali</span>
                  </span>
                )}
                {natFreeEnabled && natMin > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
                    <Sparkles className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                    <span>
                      <strong>Envío nacional GRATIS</strong> en compras superiores a{' '}
                      <strong>{formatCurrency(natMin, storeConfig.currency)}</strong> o llevando{' '}
                      <strong>2 perfumes</strong> que superen ese valor
                    </span>
                  </span>
                )}
              </div>
              {natFreeEnabled && natMin > 0 && cartSubtotal > 0 && (
                <span className="text-[11px] font-semibold text-emerald-900 whitespace-nowrap shrink-0">
                  {qualifiesNationalFree
                    ? '¡Ya tienes envío nacional GRATIS!'
                    : `Te faltan ${formatCurrency(remainingForNationalFree, storeConfig.currency)} para envío gratis`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Product Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 pt-8">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-white border border-stone-200 rounded-xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-[#F7E2EA]" />
                <div className="p-5 space-y-3">
                  <div className="h-3 bg-stone-200 rounded w-1/3" />
                  <div className="h-5 bg-stone-200 rounded w-2/3" />
                  <div className="h-4 bg-stone-200 rounded w-1/4" />
                </div>
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="py-16 text-center bg-white border border-stone-200 rounded-xl mt-8 px-6 space-y-3">
            <p className="text-lg font-display font-semibold text-stone-900">
              Nuestro catálogo se está actualizando
            </p>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Muy pronto verás aquí nuestra colección de perfumes y accesorios disponibles. Mientras tanto, puedes consultarnos directamente por WhatsApp.
            </p>
            <a
              href={buildWhatsAppDirectUrl(
                storeConfig.whatsappPhone,
                `Hola! Quisiera consultar los perfumes y accesorios disponibles en ${storeConfig.storeName}.`
              )}
              target={
                buildWhatsAppDirectUrl(storeConfig.whatsappPhone, 'hola').startsWith('whatsapp://')
                  ? undefined
                  : 'lirios_whatsapp'
              }
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 mt-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1F7A4C] rounded-lg hover:bg-[#18633D] transition-colors"
            >
              <span>Consultar por WhatsApp</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="py-16 text-center bg-white border border-stone-200 rounded-xl mt-8 px-6">
            <p className="text-lg font-display font-semibold text-stone-900">
              No encontramos productos con ese filtro
            </p>
            <p className="mt-1 text-sm text-stone-600">
              Prueba limpiando el buscador o seleccionando otra categoría.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedGender('Todos');
                setSelectedOccasion('Todas');
                setOnlyBestSellers(false);
                onCategoryChange('Todos');
              }}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-stone-900 rounded-lg hover:bg-stone-800 transition-colors cursor-pointer"
            >
              Ver todo el catálogo
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 pt-8">
            {visibleProducts.map((product) => {
              const outOfStock = product.stock <= 0;
              const photos = getProductPhotos(product);
              const activeIdx = Math.min(cardPhotoIndex[product.id] || 0, Math.max(0, photos.length - 1));
              const activePhoto = photos[activeIdx] || '';
              const promo = getPromoInfo(product);

              return (
                <article
                  key={product.id}
                  className="group bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-white p-2.5 border-b border-stone-100 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(product, activeIdx)}
                      className="w-full h-full flex items-center justify-center cursor-pointer text-left"
                    >
                      <ProductImage
                        src={activePhoto}
                        alt={product.name}
                        category={product.category}
                        objectFit="contain"
                        className="transition-opacity duration-200 group-hover:opacity-95"
                      />
                    </button>

                    {(promo.isPromo || (bestSellersEnabled && product.isBestSeller)) && (
                      <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5 pointer-events-none">
                        {bestSellersEnabled && product.isBestSeller && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-amber-400 text-stone-950 rounded-md shadow-sm">
                            <Award className="w-3 h-3" />
                            <span>Más Vendido</span>
                          </span>
                        )}
                        {promo.isPromo && promo.discountPct > 0 && (
                          <span className="px-2 py-0.5 text-[11px] font-bold bg-[#B5446E] text-white rounded-md shadow-sm">
                            -{promo.discountPct}%
                          </span>
                        )}
                        {promo.isPromo && promo.triggerText && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold bg-stone-900/90 text-white rounded-md shadow-sm">
                            {promo.triggerText}
                          </span>
                        )}
                      </div>
                    )}

                    {photos.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="Foto anterior"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardPhotoIndex((prev) => ({
                              ...prev,
                              [product.id]: (activeIdx - 1 + photos.length) % photos.length,
                            }));
                          }}
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-stone-800 border border-stone-200 flex items-center justify-center shadow-sm hover:bg-white cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Siguiente foto"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardPhotoIndex((prev) => ({
                              ...prev,
                              [product.id]: (activeIdx + 1) % photos.length,
                            }));
                          }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-stone-800 border border-stone-200 flex items-center justify-center shadow-sm hover:bg-white cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-stone-900/75 text-white rounded-md tabular-nums pointer-events-none">
                          <Images className="w-3 h-3" />
                          <span>
                            {activeIdx + 1}/{photos.length}
                          </span>
                        </span>
                      </>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                        <span>{product.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{product.gender || 'Unisex'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            outOfStock
                              ? 'text-red-700 font-medium'
                              : 'text-emerald-800 font-medium'
                          }
                        >
                          {outOfStock ? 'Agotado' : 'Disponible'}
                        </span>
                        {!outOfStock && caliFreeActive && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
                              <Truck className="w-3 h-3 text-emerald-700" />
                              <span>Domicilio GRATIS Cali</span>
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="mt-1.5 text-lg font-display font-semibold text-stone-900 leading-snug">
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(product)}
                          className="hover:underline text-left cursor-pointer"
                        >
                          {product.name}
                        </button>
                      </h3>

                      <p className="mt-1 text-xs text-stone-600 line-clamp-2">
                        {product.subtitle || product.description}
                      </p>
                      {occasionTagsEnabled && product.occasionTag?.trim() && (
                        <p className="mt-1.5 text-[11px] font-medium text-stone-700">
                          Ocasión: <span className="text-[#B5446E] font-semibold">{product.occasionTag.trim()}</span>
                        </p>
                      )}
                      {product.variants && product.variants.length > 0 && (
                        <div className="mt-2 space-y-1 text-[11px] text-stone-600">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-stone-700">
                              {product.variants.length}{' '}
                              {product.variants.length === 1 ? 'ref:' : 'refs:'}
                            </span>
                            {product.variantMode === 'color' ? (
                              <div className="flex items-center gap-1">
                                {product.variants.slice(0, 6).map((v) => (
                                  <span
                                    key={v.id}
                                    title={v.label}
                                    className="w-3.5 h-3.5 rounded-full border border-stone-300 inline-block"
                                    style={{ backgroundColor: v.colorHex || '#B5446E' }}
                                  />
                                ))}
                              </div>
                            ) : (
                              <span className="truncate max-w-[200px]">
                                {product.variants.map((v) => v.label).join(' · ')}
                              </span>
                            )}
                          </div>
                          {product.variants.length > 1 && (
                            <p className="text-[11px] font-medium text-[#B5446E]">
                              Cualquier ref. vale {formatCurrency(product.price, storeConfig.currency)} c/u · Elige 1 o varias
                            </p>
                          )}
                        </div>
                      )}
                      {!outOfStock && natFreeEnabled && natMin > 0 && product.price >= natMin && (
                        <p className="mt-1.5 text-[11px] font-semibold text-[#B5446E]">
                          Incluye envío nacional GRATIS
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
                      <div>
                        {promo.discountPct > 0 && (
                          <span className="block text-[11px] text-stone-400 line-through tabular-nums">
                            {formatCurrency(promo.compareAt, storeConfig.currency)}
                          </span>
                        )}
                        <span className="text-base font-semibold text-stone-900 tabular-nums">
                          {formatCurrency(product.price, storeConfig.currency)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(product)}
                          className="px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFDFD] border border-stone-200 rounded-lg hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Detalle
                        </button>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => {
                            if (product.variants && product.variants.length > 1) {
                              handleOpenDetail(product, activeIdx);
                            } else {
                              onAddToCart(product, 1, product.variants?.[0]?.label);
                              onSetCartOpen(true);
                            }
                          }}
                          className="px-3.5 py-2 text-xs font-medium text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {outOfStock
                            ? 'Agotado'
                            : product.variants && product.variants.length > 1
                              ? 'Elegir ref.'
                              : 'Agregar'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Customer Offers Notification Opt-In Section */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-12">
        <div className="bg-[#FDF2F6] border border-[#E7C2D1] rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-md">
            <p className="text-xs font-semibold tracking-wider text-[#B5446E] flex items-center gap-1.5 uppercase">
              <Bell className="w-3.5 h-3.5" />
              <span>Club de Ofertas y Novedades</span>
            </p>
            <h2 className="text-xl sm:text-2xl font-display font-semibold text-stone-900">
              Recibe nuestras ofertas y lanzamientos primero
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Deja tu contacto para avisarte por WhatsApp o correo cuando activemos descuentos, combos o nuevas fragancias.
            </p>
          </div>

          <form
            onSubmit={handleSaveOfferSubscriber}
            className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-xl"
          >
            <input
              type="text"
              required
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="Tu nombre *"
              className="px-3 py-2 text-xs sm:text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25"
            />
            <input
              type="tel"
              required
              value={subPhone}
              onChange={(e) => setSubPhone(e.target.value)}
              placeholder="Tu WhatsApp (ej. 300...) *"
              className="px-3 py-2 text-xs sm:text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25"
            />
            <input
              type="email"
              value={subEmail}
              onChange={(e) => setSubEmail(e.target.value)}
              placeholder="Tu correo (opcional)"
              className="px-3 py-2 text-xs sm:text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25"
            />
            <input
              type="text"
              value={subCity}
              onChange={(e) => setSubCity(e.target.value)}
              placeholder="Ciudad (ej. Cali)"
              className="px-3 py-2 text-xs sm:text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25"
            />
            <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              <button
                type="submit"
                disabled={subSaving}
                className="px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#B5446E] hover:bg-[#99345A] rounded-lg transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                {subSaving ? 'Guardando...' : 'Quiero recibir ofertas'}
              </button>
              {subFeedback && (
                <p
                  className={`text-xs font-medium ${
                    subFeedback.type === 'ok' ? 'text-emerald-800' : 'text-red-700'
                  }`}
                >
                  {subFeedback.text}
                </p>
              )}
            </div>
          </form>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-stone-200 bg-[#FDF2F6] py-8">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-600">
          <span className="font-medium text-stone-800">{storeConfig.storeName}</span>
          <span>Entregas de 1 a 6 días hábiles según tu ciudad · Pedidos y seguimiento en línea</span>
        </div>
      </footer>

      {/* Product Detail Modal */}
      {detailProduct && (() => {
        const detailPhotos = getProductPhotos(detailProduct);
        const safeIdx = Math.min(detailPhotoIndex, Math.max(0, detailPhotos.length - 1));
        const currentPhoto = detailPhotos[safeIdx] || '';
        const detailPromo = getPromoInfo(detailProduct);
        const detailVariantsList = detailProduct.variants || [];
        const hasDetailVariants = detailVariantsList.length > 0;
        const selectedVariantUnits = hasDetailVariants
          ? detailVariantsList.reduce((acc, v) => acc + (detailVariantQtys[v.id] || 0), 0)
          : detailQty;
        const effectiveDetailUnits = hasDetailVariants ? selectedVariantUnits : detailQty;
        const computedDetailTotal =
          effectiveDetailUnits > 0
            ? effectiveDetailUnits * detailProduct.price
            : detailProduct.price;

        const handleToggleVariant = (variantId: string) => {
          setDetailVariantQtys((prev) => {
            const current = prev[variantId] || 0;
            if (current > 0) {
              const next = { ...prev };
              delete next[variantId];
              return next;
            }
            const usedStock = detailVariantsList.reduce(
              (acc, v) => acc + (prev[v.id] || 0),
              0
            );
            if (usedStock >= detailProduct.stock) return prev;
            return { ...prev, [variantId]: 1 };
          });
        };

        const handleAdjustVariantQty = (variantId: string, delta: number) => {
          setDetailVariantQtys((prev) => {
            const current = prev[variantId] || 0;
            const nextVal = current + delta;
            if (nextVal <= 0) {
              const next = { ...prev };
              delete next[variantId];
              return next;
            }
            const usedOtherStock = detailVariantsList.reduce(
              (acc, v) => (v.id === variantId ? acc : acc + (prev[v.id] || 0)),
              0
            );
            const maxAllowed = Math.max(0, detailProduct.stock - usedOtherStock);
            if (nextVal > maxAllowed) return prev;
            return { ...prev, [variantId]: nextVal };
          });
        };

        const handleAddDetailToCart = () => {
          if (hasDetailVariants) {
            const chosen = detailVariantsList.filter((v) => (detailVariantQtys[v.id] || 0) > 0);
            if (chosen.length === 0) return;
            chosen.forEach((v) => {
              onAddToCart(detailProduct, detailVariantQtys[v.id], v.label);
            });
          } else {
            onAddToCart(detailProduct, detailQty);
          }
          setDetailProduct(null);
          onSetCartOpen(true);
        };

        return (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/55 backdrop-blur-[2px] sm:p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdp-title"
          onClick={() => setDetailProduct(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-stone-200 rounded-t-2xl sm:rounded-xl max-w-3xl w-full h-[90dvh] md:h-auto md:max-h-[90dvh] overflow-hidden shadow-2xl flex flex-col md:grid md:grid-cols-2"
          >
            {/* Mobile Close Button (always reachable at top-right) */}
            <div className="md:hidden flex items-center justify-between px-4 py-2.5 border-b border-stone-200 bg-white shrink-0">
              <span className="text-xs font-medium text-stone-500 truncate pr-2">
                {detailProduct.category} · {detailProduct.gender || 'Unisex'} · {detailProduct.sku}
              </span>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                aria-label="Cerrar detalle"
                className="p-1.5 -mr-1 text-stone-500 hover:text-stone-900 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable container on mobile; transparent grid columns on desktop */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain md:contents">
              <div className="bg-white flex flex-col justify-between shrink-0">
                <div className="relative aspect-[4/3] max-h-[34dvh] md:max-h-none md:flex-1 bg-white p-3 flex items-center justify-center">
                  <ProductImage
                    src={currentPhoto}
                    alt={detailProduct.name}
                    category={detailProduct.category}
                    objectFit="contain"
                  />
                  {detailPhotos.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Foto anterior"
                        onClick={() =>
                          setDetailPhotoIndex(
                            (safeIdx - 1 + detailPhotos.length) % detailPhotos.length
                          )
                        }
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-stone-800 border border-stone-200 flex items-center justify-center shadow hover:bg-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Siguiente foto"
                        onClick={() =>
                          setDetailPhotoIndex((safeIdx + 1) % detailPhotos.length)
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-stone-800 border border-stone-200 flex items-center justify-center shadow hover:bg-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 text-[11px] font-medium bg-stone-900/75 text-white rounded-md tabular-nums">
                        {safeIdx + 1} / {detailPhotos.length}
                      </span>
                    </>
                  )}
                </div>

                {detailPhotos.length > 1 && (
                  <div className="p-2.5 bg-white border-t border-stone-200 flex items-center gap-2 overflow-x-auto">
                    {detailPhotos.map((photo, idx) => (
                      <button
                        key={`${photo}-${idx}`}
                        type="button"
                        onClick={() => setDetailPhotoIndex(idx)}
                        className={`w-14 h-14 shrink-0 rounded-md overflow-hidden border bg-white p-0.5 transition-all cursor-pointer ${
                          idx === safeIdx
                            ? 'border-[#B5446E] ring-2 ring-[#B5446E]/30'
                            : 'border-stone-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <ProductImage
                          src={photo}
                          alt={`${detailProduct.name} ${idx + 1}`}
                          category={detailProduct.category}
                          objectFit="contain"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 sm:p-8 flex flex-col justify-between md:min-h-0 md:max-h-[90dvh] md:overflow-y-auto">
                <div>
                  <div className="hidden md:flex items-start justify-between gap-4">
                    <p className="text-xs text-stone-500">
                      {detailProduct.category} · {detailProduct.gender || 'Unisex'} · {detailProduct.sku}
                    </p>
                    <button
                      type="button"
                      onClick={() => setDetailProduct(null)}
                      aria-label="Cerrar detalle"
                      className="p-1 text-stone-400 hover:text-stone-700 rounded-md cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {(detailPromo.isPromo ||
                    (bestSellersEnabled && detailProduct.isBestSeller) ||
                    (occasionTagsEnabled && detailProduct.occasionTag?.trim())) && (
                    <div className="mt-1 md:mt-2 flex flex-wrap items-center gap-1.5">
                      {bestSellersEnabled && detailProduct.isBestSeller && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-amber-400 text-stone-950 rounded-md">
                          <Award className="w-3 h-3" />
                          <span>Más Vendido</span>
                        </span>
                      )}
                      {detailPromo.isPromo && detailPromo.discountPct > 0 && (
                        <span className="px-2 py-0.5 text-[11px] font-bold bg-[#B5446E] text-white rounded-md">
                          -{detailPromo.discountPct}%
                        </span>
                      )}
                      {detailPromo.isPromo && detailPromo.triggerText && (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-stone-900 text-white rounded-md">
                          {detailPromo.triggerText}
                        </span>
                      )}
                      {occasionTagsEnabled && detailProduct.occasionTag?.trim() && (
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded-md">
                          Ocasión: {detailProduct.occasionTag.trim()}
                        </span>
                      )}
                    </div>
                  )}

                  <h3
                    id="pdp-title"
                    className="md:mt-2 text-2xl font-display font-semibold text-stone-900"
                  >
                    {detailProduct.name}
                  </h3>

                  <p className="mt-1 text-xs font-medium text-[#B5446E]">
                    {detailProduct.subtitle}
                  </p>

                  <p className="mt-4 text-sm text-stone-600 leading-relaxed whitespace-pre-line">
                    {detailProduct.description}
                  </p>

                  {hasDetailVariants && (
                    <div className="mt-4 p-3.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <p className="text-xs font-semibold text-stone-900">
                          {detailProduct.variantMode === 'color'
                            ? 'Elige 1 o varios colores / presentaciones *'
                            : 'Elige 1 o varias referencias *'}
                        </p>
                        <span className="text-[11px] font-semibold text-[#B5446E] tabular-nums">
                          Cualquiera vale {formatCurrency(detailProduct.price, storeConfig.currency)} c/u
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {detailVariantsList.map((variant) => {
                          const vQty = detailVariantQtys[variant.id] || 0;
                          const selected = vQty > 0;
                          const canIncrement =
                            detailProduct.stock > 0 && selectedVariantUnits < detailProduct.stock;
                          return (
                            <div
                              key={variant.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors ${
                                selected
                                  ? 'bg-white border-[#B5446E] ring-1 ring-[#B5446E]/25'
                                  : 'bg-white/80 border-stone-200 hover:border-stone-300'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleVariant(variant.id)}
                                className="flex-1 flex items-center gap-2 text-left min-w-0 cursor-pointer"
                              >
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                    selected
                                      ? 'bg-[#B5446E] border-[#B5446E] text-white'
                                      : 'bg-white border-stone-300'
                                  }`}
                                >
                                  {selected && <Check className="w-2.5 h-2.5" />}
                                </span>
                                {detailProduct.variantMode === 'color' && (
                                  <span
                                    className="w-3.5 h-3.5 rounded-full border border-stone-300 shrink-0"
                                    style={{ backgroundColor: variant.colorHex || '#B5446E' }}
                                  />
                                )}
                                <span className="text-xs font-semibold text-stone-900 truncate">
                                  {variant.label}
                                </span>
                                <span className="text-[11px] text-stone-500 tabular-nums shrink-0">
                                  · {formatCurrency(detailProduct.price, storeConfig.currency)}
                                </span>
                              </button>

                              {selected && (
                                <div className="inline-flex items-center border border-stone-200 rounded-md bg-stone-50 shrink-0">
                                  <button
                                    type="button"
                                    aria-label={`Quitar una unidad de ${variant.label}`}
                                    onClick={() => handleAdjustVariantQty(variant.id, -1)}
                                    className="px-2 py-1 text-stone-700 hover:text-stone-900 cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="px-2 text-xs font-semibold tabular-nums text-stone-900">
                                    {vQty}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={!canIncrement}
                                    aria-label={`Agregar otra unidad de ${variant.label}`}
                                    onClick={() => handleAdjustVariantQty(variant.id, 1)}
                                    className="px-2 py-1 text-stone-700 hover:text-stone-900 disabled:opacity-35 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[11px] font-medium text-stone-700 pt-1 border-t border-[#E7C2D1]/70">
                        {selectedVariantUnits === 0 ? (
                          <span className="text-amber-800">
                            Marca una o varias referencias para agregarlas (si eliges 2, se suma el total automáticamente).
                          </span>
                        ) : selectedVariantUnits === 1 ? (
                          <span>
                            1 producto elegido · Total:{' '}
                            <strong className="text-[#B5446E] tabular-nums">
                              {formatCurrency(computedDetailTotal, storeConfig.currency)}
                            </strong>
                            {' '}(marca otra referencia si deseas llevar 2 o más).
                          </span>
                        ) : (
                          <span className="text-[#B5446E] font-semibold">
                            {selectedVariantUnits} productos elegidos ×{' '}
                            {formatCurrency(detailProduct.price, storeConfig.currency)} = Total automático:{' '}
                            <span className="tabular-nums">
                              {formatCurrency(computedDetailTotal, storeConfig.currency)}
                            </span>
                          </span>
                        )}
                      </p>
                    </div>
                  )}

                  {detailProduct.stock > 0 && (caliFreeActive || (natFreeEnabled && natMin > 0)) && (
                    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 space-y-1 text-xs">
                      {caliFreeActive && (
                        <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>Domicilio GRATIS en Cali</span>
                        </p>
                      )}
                      {natFreeEnabled && natMin > 0 && (
                        <p className="text-stone-700 leading-snug">
                          {detailProduct.price >= natMin ? (
                            <span className="font-semibold text-[#B5446E]">
                              ¡Este producto supera {formatCurrency(natMin, storeConfig.currency)} y tiene envío nacional GRATIS!
                            </span>
                          ) : (
                            <>
                              Envío nacional GRATIS en compras superiores a{' '}
                              <strong>{formatCurrency(natMin, storeConfig.currency)}</strong> o llevando{' '}
                              <strong>2 perfumes</strong> que superen ese valor.
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Desktop Buy Box */}
                <div className="hidden md:block mt-6 pt-5 border-t border-stone-200 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-semibold text-stone-900 tabular-nums">
                          {formatCurrency(computedDetailTotal, storeConfig.currency)}
                        </span>
                        {detailPromo.discountPct > 0 && effectiveDetailUnits <= 1 && (
                          <span className="text-sm text-stone-400 line-through tabular-nums">
                            {formatCurrency(detailPromo.compareAt, storeConfig.currency)}
                          </span>
                        )}
                      </div>
                      {effectiveDetailUnits > 1 && (
                        <p className="text-[11px] font-medium text-[#B5446E] tabular-nums">
                          {effectiveDetailUnits} productos ×{' '}
                          {formatCurrency(detailProduct.price, storeConfig.currency)} c/u
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end">
                      <span
                        className={`text-xs font-medium ${
                          detailProduct.stock > 0 ? 'text-emerald-800' : 'text-red-700'
                        }`}
                      >
                        {detailProduct.stock > 0 ? 'Disponible' : 'Agotado'}
                      </span>
                      {detailProduct.stock > 0 && caliFreeActive && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <Truck className="w-3 h-3" />
                          <span>Domicilio GRATIS en Cali</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {detailProduct.stock > 0 && (
                    <div className="flex items-center gap-3">
                      {!hasDetailVariants && (
                        <div className="inline-flex items-center border border-stone-300 rounded-lg bg-[#FFFDFD]">
                          <button
                            type="button"
                            aria-label="Disminuir cantidad"
                            onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                            className="p-2.5 text-stone-700 hover:text-stone-900 cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-3 text-sm font-medium tabular-nums">
                            {detailQty}
                          </span>
                          <button
                            type="button"
                            aria-label="Aumentar cantidad"
                            onClick={() =>
                              setDetailQty((q) => Math.min(detailProduct.stock, q + 1))
                            }
                            className="p-2.5 text-stone-700 hover:text-stone-900 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={effectiveDetailUnits <= 0}
                        onClick={handleAddDetailToCart}
                        className="flex-1 py-2.5 px-4 text-sm font-medium text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        {effectiveDetailUnits <= 0
                          ? 'Elige al menos 1 referencia'
                          : effectiveDetailUnits > 1
                            ? `Agregar ${effectiveDetailUnits} productos (${formatCurrency(
                                computedDetailTotal,
                                storeConfig.currency
                              )})`
                            : 'Agregar a la bolsa'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile Pinned Buy Footer (always visible without closing modal) */}
            <div className="md:hidden shrink-0 border-t border-stone-200 bg-white px-4 py-3 space-y-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xl font-semibold text-stone-900 tabular-nums">
                      {formatCurrency(computedDetailTotal, storeConfig.currency)}
                    </span>
                    {detailPromo.discountPct > 0 && effectiveDetailUnits <= 1 && (
                      <span className="text-xs text-stone-400 line-through tabular-nums">
                        {formatCurrency(detailPromo.compareAt, storeConfig.currency)}
                      </span>
                    )}
                  </div>
                  {effectiveDetailUnits > 1 && (
                    <p className="text-[11px] font-medium text-[#B5446E] tabular-nums">
                      {effectiveDetailUnits} productos ×{' '}
                      {formatCurrency(detailProduct.price, storeConfig.currency)} c/u
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end">
                  <span
                    className={`text-xs font-medium ${
                      detailProduct.stock > 0 ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {detailProduct.stock > 0 ? 'Disponible' : 'Agotado'}
                  </span>
                  {detailProduct.stock > 0 && caliFreeActive && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <Truck className="w-3 h-3" />
                      <span>Domicilio GRATIS Cali</span>
                    </span>
                  )}
                </div>
              </div>

              {detailProduct.stock > 0 && (
                <div className="flex items-center gap-2.5">
                  {!hasDetailVariants && (
                    <div className="inline-flex items-center border border-stone-300 rounded-lg bg-[#FFFDFD] shrink-0">
                      <button
                        type="button"
                        aria-label="Disminuir cantidad"
                        onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                        className="p-2 text-stone-700 hover:text-stone-900 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="px-2.5 text-sm font-medium tabular-nums">
                        {detailQty}
                      </span>
                      <button
                        type="button"
                        aria-label="Aumentar cantidad"
                        onClick={() =>
                          setDetailQty((q) => Math.min(detailProduct.stock, q + 1))
                        }
                        className="p-2 text-stone-700 hover:text-stone-900 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={effectiveDetailUnits <= 0}
                    onClick={handleAddDetailToCart}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {effectiveDetailUnits <= 0
                      ? 'Elige al menos 1 referencia'
                      : effectiveDetailUnits > 1
                        ? `Agregar ${effectiveDetailUnits} (${formatCurrency(
                            computedDetailTotal,
                            storeConfig.currency
                          )})`
                        : 'Agregar a la bolsa'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* Slide-over Cart & WhatsApp Checkout Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-stone-950/45 backdrop-blur-[2px] overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="Bolsa de compra"
        >
          <div className="w-full max-w-md bg-white h-[100dvh] flex flex-col border-l border-stone-200 shadow-2xl">
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5 text-stone-800" />
                <h2 className="text-xl font-display font-semibold text-stone-900">
                  {confirmation ? 'Pedido Registrado' : 'Tu Bolsa de Compra'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSetCartOpen(false);
                  if (confirmation) setConfirmation(null);
                }}
                aria-label="Cerrar bolsa"
                className="p-1.5 text-stone-400 hover:text-stone-800 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {confirmation ? (
                <div className="space-y-5">
                  <div className="p-5 bg-[#FDF2F6] border border-stone-200 rounded-xl space-y-3">
                    <div className="flex items-center gap-2.5 text-emerald-800">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span className="text-sm font-semibold">
                        {confirmation.paymentChannel === 'whatsapp'
                          ? `Pedido ${confirmation.orderCode} registrado`
                          : `Compra ${confirmation.orderCode} recibida · Pago por verificar`}
                      </span>
                    </div>
                    <p className="text-sm text-stone-600 leading-relaxed">
                      {confirmation.paymentChannel === 'whatsapp' ? (
                        <>
                          Hola <strong>{confirmation.customerName}</strong>, tu pedido quedó guardado. Si tu WhatsApp no se abrió automáticamente con el mensaje listo, tócalo aquí abajo:
                        </>
                      ) : (
                        <>
                          ¡Gracias <strong>{confirmation.customerName}</strong>! Tu pedido con pago por{' '}
                          <strong>
                            {confirmation.paymentChannel === 'pse' ? 'PSE' : 'Llave Bre-B'}
                          </strong>{' '}
                          fue notificado automáticamente a la tienda para verificación y despacho.
                          {confirmation.paymentReference
                            ? ` Referencia registrada: ${confirmation.paymentReference}.`
                            : ''}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="border border-stone-200 rounded-xl p-4 space-y-2.5 text-sm">
                    <div className="flex justify-between text-xs text-stone-500 pb-2 border-b border-stone-100">
                      <span>Resumen del pedido</span>
                      <span className="font-mono">{confirmation.orderCode}</span>
                    </div>
                    {confirmation.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between gap-2 text-stone-800">
                        <span>
                          {item.qty} × {item.name}
                        </span>
                        <span className="tabular-nums font-medium">
                          {formatCurrency(item.unitPrice * item.qty, storeConfig.currency)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-2 border-t border-stone-100 space-y-1.5">
                      <div className="flex justify-between text-xs text-stone-600">
                        <span>Subtotal productos</span>
                        <span className="tabular-nums">
                          {formatCurrency(confirmation.subtotal, storeConfig.currency)}
                        </span>
                      </div>
                      {confirmation.isGift && (
                        <>
                          <div className="flex justify-between text-xs text-[#B5446E] font-medium">
                            <span>Empaque para regalo</span>
                            <span className="tabular-nums">
                              {confirmation.giftWrapFee > 0
                                ? `+ ${formatCurrency(confirmation.giftWrapFee, storeConfig.currency)}`
                                : 'Obsequio GRATIS'}
                            </span>
                          </div>
                          {confirmation.giftWrapStyle && (
                            <p className="text-[11px] text-stone-700 bg-[#FDF2F6] rounded px-2.5 py-1">
                              Papel elegido: <strong>{confirmation.giftWrapStyle}</strong>
                            </p>
                          )}
                        </>
                      )}
                      {confirmation.isGift && confirmation.giftMessage && (
                        <p className="text-[11px] text-stone-600 italic bg-[#FDF2F6] rounded px-2.5 py-1.5">
                          Dedicatoria: "{confirmation.giftMessage}"
                        </p>
                      )}
                      <div className="flex justify-between text-xs text-stone-600 gap-3">
                        <span>Domicilio / Envío</span>
                        <span className="tabular-nums text-right font-medium text-stone-800">
                          {confirmation.shippingIncluded
                            ? confirmation.shippingCost > 0
                              ? formatCurrency(confirmation.shippingCost, storeConfig.currency)
                              : 'Gratis'
                            : 'No incluido (por confirmar)'}
                        </span>
                      </div>
                      <div className="pt-1.5 border-t border-stone-100 flex justify-between font-semibold text-stone-900">
                        <span>
                          {confirmation.shippingIncluded
                            ? 'Total con envío'
                            : 'Total productos (no incluye envío)'}
                        </span>
                        <span className="tabular-nums">
                          {formatCurrency(confirmation.total, storeConfig.currency)}
                        </span>
                      </div>
                      {!confirmation.shippingIncluded && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                          {confirmation.shippingStatusLabel}
                        </p>
                      )}
                      {confirmation.customerAddress && (
                        <a
                          href={buildGoogleMapsDirectionsUrl(confirmation.customerAddress)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[#B5446E] bg-white border border-[#E7C2D1] rounded-md px-2.5 py-1.5 flex items-start gap-1.5 hover:bg-[#FDF2F6] transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="flex-1 leading-snug">
                            <strong className="text-stone-900">Entrega:</strong>{' '}
                            <span className="underline">{confirmation.customerAddress}</span>
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                        </a>
                      )}
                      <p className="text-[11px] text-stone-700 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md px-2.5 py-1.5 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                        <span>
                          <strong>Tiempo de entrega:</strong> se demora entre <strong>1 a 6 días hábiles</strong> dependiendo del lugar o ciudad.
                        </span>
                      </p>
                    </div>
                  </div>

                  {confirmation.paymentChannel !== 'whatsapp' && confirmation.pseGatewayUrl && (
                    <a
                      href={confirmation.pseGatewayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 transition-colors shadow-sm"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        Pagar {formatCurrency(confirmation.total, storeConfig.currency)} en Pasarela Segura ahora
                      </span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}

                  <a
                    href={confirmation.whatsappUrl}
                    target={confirmation.whatsappUrl.startsWith('whatsapp://') ? undefined : 'lirios_whatsapp'}
                    rel="noopener noreferrer"
                    className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-lg transition-colors shadow-sm ${
                      confirmation.paymentChannel === 'whatsapp'
                        ? 'text-white bg-[#1F7A4C] hover:bg-[#18633D]'
                        : 'text-[#1F7A4C] bg-white border border-emerald-300 hover:bg-emerald-50'
                    }`}
                  >
                    <span>
                      {confirmation.paymentChannel === 'whatsapp'
                        ? 'Enviar Pedido en WhatsApp'
                        : 'Enviar comprobante por WhatsApp (opcional)'}
                    </span>
                    <ExternalLink className="w-4 h-4" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      const code = confirmation.orderCode;
                      onSetCartOpen(false);
                      setConfirmation(null);
                      setTrackingOpen(true);
                      setTrackingQuery(code);
                      void handleLookupTracking(code);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] transition-colors cursor-pointer"
                  >
                    <Truck className="w-4 h-4 shrink-0" />
                    <span>Ver recorrido y guía de mi pedido ({confirmation.orderCode})</span>
                  </button>

                  {confirmation.paymentChannel === 'whatsapp' && (
                    <div className="flex items-center justify-center gap-4 text-xs">
                      <a
                        href={confirmation.appUrl}
                        className="text-[#B5446E] hover:underline font-medium"
                      >
                        Abrir en App de WhatsApp
                      </a>
                      <span className="text-stone-300">|</span>
                      <a
                        href={confirmation.fallbackUrl}
                        target="lirios_whatsapp"
                        rel="noopener noreferrer"
                        className="text-stone-600 hover:underline"
                      >
                        WhatsApp Web
                      </a>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setConfirmation(null);
                      onSetCartOpen(false);
                    }}
                    className="w-full py-2 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
                  >
                    Volver al catálogo
                  </button>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                  <ShoppingBag className="w-8 h-8 text-stone-300 mx-auto" />
                  <p className="text-base font-display font-semibold text-stone-900">
                    Tu bolsa está vacía
                  </p>
                  <p className="text-xs text-stone-500 max-w-xs mx-auto">
                    Agrega perfumes o accesorios desde el catálogo para armar tu pedido y enviarlo por WhatsApp.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Visible Free Shipping Progress Bar inside Cart Drawer */}
                  {cartShippingBarEnabled && natFreeEnabled && natMin > 0 && (
                    <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/80 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-emerald-950 flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>
                            {qualifiesNationalFree
                              ? '¡Ya tienes Envío Nacional GRATIS!'
                              : `Te faltan ${formatCurrency(remainingForNationalFree, storeConfig.currency)} para Envío Gratis`}
                          </span>
                        </span>
                        <span className="font-bold text-emerald-800 tabular-nums shrink-0">
                          {nationalShippingPct}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-white/90 border border-emerald-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all duration-300"
                          style={{ width: `${nationalShippingPct}%` }}
                        />
                      </div>
                      {caliFreeActive && (
                        <p className="text-[11px] text-emerald-800">
                          En Cali casco urbano tu domicilio ya es <strong>GRATIS</strong>.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Cart Items */}
                  <div className="divide-y divide-stone-100">
                    {cart.map((entry) => {
                      const entryKey = getCartEntryKey(entry);
                      const unitPrice = getCartEntryUnitPrice(entry);
                      return (
                        <div key={entryKey} className="py-3.5 flex gap-3.5 items-center">
                          <div className="w-16 h-16 rounded-lg overflow-hidden bg-white p-1 shrink-0 border border-stone-200 flex items-center justify-center">
                            <ProductImage
                              src={entry.product.imageUrl}
                              alt={entry.product.name}
                              category={entry.product.category}
                              objectFit="contain"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-stone-900 truncate">
                              {entry.product.name}
                            </p>
                            {entry.selectedVariant && (
                              <p className="text-[11px] font-medium text-[#B5446E] truncate">
                                Ref: {entry.selectedVariant}
                              </p>
                            )}
                            {entry.comboTitle && (
                              <p className="text-[11px] font-medium text-[#B5446E] truncate">
                                Combo: {entry.comboTitle}
                              </p>
                            )}
                            <p className="text-xs text-stone-500 tabular-nums">
                              {formatCurrency(unitPrice, storeConfig.currency)} c/u
                              {entry.unitPriceOverride && entry.unitPriceOverride < entry.product.price && (
                                <span className="ml-1.5 line-through text-stone-400">
                                  {formatCurrency(entry.product.price, storeConfig.currency)}
                                </span>
                              )}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              <div className="inline-flex items-center border border-stone-200 rounded-md">
                                <button
                                  type="button"
                                  aria-label="Menos"
                                  onClick={() => onUpdateCartQty(entryKey, entry.qty - 1)}
                                  className="p-1 text-stone-600 hover:text-stone-900 cursor-pointer"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="px-2 text-xs font-medium tabular-nums">
                                  {entry.qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Más"
                                  onClick={() =>
                                    onUpdateCartQty(
                                      entryKey,
                                      Math.min(entry.product.stock, entry.qty + 1)
                                    )
                                  }
                                  className="p-1 text-stone-600 hover:text-stone-900 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <button
                                type="button"
                                aria-label="Eliminar producto"
                                onClick={() => onUpdateCartQty(entryKey, 0)}
                                className="p-1 text-stone-400 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="text-sm font-semibold text-stone-900 tabular-nums">
                            {formatCurrency(unitPrice * entry.qty, storeConfig.currency)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Checkout Form with Mandatory Separated Municipio / Ciudad, Barrio & Dirección */}
                  <form onSubmit={handleSubmitOrder} className="space-y-4">
                    <h3 className="text-sm font-semibold text-stone-900">
                      Tus datos de entrega y pago
                    </h3>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Nombre completo *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej. Camila Restrepo"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Número de WhatsApp *
                      </label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Ej. +57 300 123 4567"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                      />
                    </div>

                    {/* Mandatory Separate Location Fields + Google Maps Auto-Detection */}
                    <div className="p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-3.5">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-stone-900">
                          1. Zona de entrega *
                        </label>
                        <p className="text-[11px] text-stone-600 leading-snug">
                          Elige si estás dentro de Cali urbana o en otro municipio. Si Google Maps o tu ciudad escrita corresponde a otro municipio (ej. Jamundí, Palmira, Yumbo), se marcará automáticamente que <strong>no incluye domicilio</strong>.
                        </p>
                        <div className="grid grid-cols-1 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setDeliveryZone('cali_urbana');
                              setCheckoutError(null);
                            }}
                            className={`w-full px-3 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              effectiveZone === 'cali_urbana'
                                ? 'bg-white border-[#B5446E] ring-2 ring-[#B5446E]/25'
                                : 'bg-white/80 border-stone-200 hover:bg-white'
                            }`}
                          >
                            <div>
                              <p className="text-xs font-semibold text-stone-900">
                                Cali — Casco Urbano
                              </p>
                              <p className="text-[11px] text-stone-500">
                                Solo barrios urbanos dentro de Santiago de Cali
                              </p>
                            </div>
                            <span className="text-xs font-semibold text-emerald-700 tabular-nums shrink-0">
                              {caliFee > 0
                                ? `+ ${formatCurrency(caliFee, storeConfig.currency)}`
                                : 'Domicilio GRATIS'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDeliveryZone('cali_rural');
                              setCheckoutError(null);
                            }}
                            className={`w-full px-3 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              effectiveZone === 'cali_rural'
                                ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-400/25'
                                : 'bg-white/80 border-stone-200 hover:bg-white'
                            }`}
                          >
                            <div>
                              <p className="text-xs font-semibold text-stone-900">
                                Cali — Zona Rural / Corregimiento
                              </p>
                              <p className="text-[11px] text-stone-500">
                                La Buitrera, Hormiguero, Montebello, Pance rural, veredas...
                              </p>
                            </div>
                            <span className="text-[11px] font-semibold text-amber-800 shrink-0">
                              No incluye domicilio
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDeliveryZone('otra_ciudad');
                              if (isUrbanCaliCityText(otherCity)) {
                                setOtherCity('');
                              }
                              setCheckoutError(null);
                            }}
                            className={`w-full px-3 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              effectiveZone === 'otra_ciudad'
                                ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-400/25'
                                : 'bg-white/80 border-stone-200 hover:bg-white'
                            }`}
                          >
                            <div>
                              <p className="text-xs font-semibold text-stone-900">
                                Otro Municipio o Ciudad
                              </p>
                              <p className="text-[11px] text-stone-500">
                                Jamundí, Palmira, Yumbo, Candelaria y resto del país
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                qualifiesNationalFree ? 'text-emerald-700' : 'text-amber-800'
                              }`}
                            >
                              {qualifiesNationalFree ? 'Envío GRATIS' : 'No incluye domicilio'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {mapsAvailable && (
                        <div className="pt-1 border-t border-[#E7C2D1]/70">
                          <GoogleMapsAddressField
                            verifiedLocation={mapsVerifiedLocation}
                            quotaExceeded={mapsQuotaExceeded}
                            onClearVerified={() => setMapsVerifiedLocation(null)}
                            onSelectLocation={(loc) => {
                              setMapsVerifiedLocation(loc);
                              if (loc.city) {
                                setOtherCity(loc.city);
                              }
                              if (loc.neighborhood) {
                                setCustomerNeighborhood(loc.neighborhood);
                              }
                              if (loc.streetAddress) {
                                setCustomerAddress(loc.streetAddress);
                              }
                              if (!deliveryZone) {
                                const detected = detectLocationOverride({
                                  city: loc.city,
                                  neighborhood: loc.neighborhood,
                                  address: loc.streetAddress,
                                  mapsLocation: loc,
                                });
                                setDeliveryZone(detected ? detected.zone : 'cali_urbana');
                              }
                              setCheckoutError(null);
                            }}
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-stone-800 mb-1">
                          2. Ciudad / Municipio real de entrega *
                        </label>
                        <input
                          type="text"
                          required
                          value={otherCity}
                          onChange={(e) => {
                            setOtherCity(e.target.value);
                            setMapsVerifiedLocation(null);
                          }}
                          placeholder="Ej. Cali, Jamundí, Palmira, Yumbo, Candelaria, Bogotá..."
                          className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                        />
                        <p className="mt-1 text-[11px] text-stone-500">
                          Si estás fuera de Cali urbana, escribe tu municipio aquí aunque arriba hayas tocado Cali.
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-stone-800 mb-1">
                          3. Barrio / Vereda / Sector *
                        </label>
                        <input
                          type="text"
                          required
                          value={customerNeighborhood}
                          onChange={(e) => setCustomerNeighborhood(e.target.value)}
                          placeholder={
                            effectiveZone === 'cali_rural'
                              ? 'Ej. La Buitrera / Pance / Vereda...'
                              : effectiveZone === 'otra_ciudad'
                                ? 'Ej. Alfaguara / Barrio Centro / Ciudadela...'
                                : 'Ej. El Ingenio / Ciudad Jardín / Valle del Lili...'
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-stone-800 mb-1">
                          4. Dirección exacta *
                        </label>
                        <input
                          type="text"
                          required
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          placeholder="Ej. Cra 83 # 14-20, Apto 302 / Casa 5"
                          className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                        />
                        {customerAddress.trim().length >= 4 && (
                          <a
                            href={buildGoogleMapsDirectionsUrl(
                              [
                                `Municipio/Ciudad: ${resolvedOutsideCity.trim() || otherCity.trim() || 'Cali'}`,
                                `Barrio/Sector: ${customerNeighborhood.trim()}`,
                                `Dirección: ${customerAddress.trim()}`,
                                mapsVerifiedLocation?.formattedAddress
                                  ? `Maps: ${mapsVerifiedLocation.formattedAddress}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B5446E] hover:underline"
                          >
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>Ver ubicación y recorrido en Google Maps</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                      </div>

                      {/* Automatic Municipality / Shipping Guardrail Notice */}
                      {autoOverriddenFromCali && locationOverride && (
                        <div className="p-3 bg-amber-100 border-2 border-amber-500 rounded-lg text-xs text-amber-950 font-medium leading-relaxed">
                          <strong>No incluye domicilio gratis:</strong> Detectamos{' '}
                          <strong>«{locationOverride.label}»</strong> en tu ciudad o dirección. Aunque arriba esté seleccionado Cali, el domicilio gratis aplica únicamente en{' '}
                          <strong>Cali casco urbano</strong>; para <strong>{locationOverride.label}</strong> el domicilio no está incluido
                          {qualifiesNationalFree && locationOverride.zone === 'otra_ciudad'
                            ? ' (aunque tu compra ya supera el mínimo de envío nacional gratis)'
                            : ' y se coordina aparte por WhatsApp'}.
                        </div>
                      )}

                      {!autoOverriddenFromCali && effectiveZone === 'cali_rural' && (
                        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                          <strong>No incluye domicilio:</strong> Para zona rural o corregimientos de Cali te confirmamos el valor del envío por WhatsApp antes de despachar.
                        </p>
                      )}

                      {!autoOverriddenFromCali && effectiveZone === 'otra_ciudad' && !qualifiesNationalFree && (
                        <div className="text-[11px] text-amber-950 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 leading-relaxed space-y-1">
                          <p>
                            <strong>No incluye domicilio / envío:</strong> El domicilio gratis aplica solo en Cali urbana{natFreeEnabled && natMin > 0 ? ` o en compras nacionales superiores a ${formatCurrency(natMin, storeConfig.currency)}` : ''}.
                          </p>
                          {natFreeEnabled && natMin > 0 && (
                            <p className="text-amber-900">
                              Te faltan <strong>{formatCurrency(remainingForNationalFree, storeConfig.currency)}</strong> para obtener envío nacional GRATIS.
                            </p>
                          )}
                        </div>
                      )}

                      {effectiveZone === 'otra_ciudad' && qualifiesNationalFree && (
                        <p className="text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-900 font-medium rounded-lg px-3 py-2 leading-relaxed">
                          ¡Envío nacional GRATIS aplicado por superar {formatCurrency(natMin, storeConfig.currency)}!
                        </p>
                      )}

                      {/* Owner-Enabled Gift Wrap + Wrapping Paper + Dedication Note Option */}
                      {giftOptionEnabled && (
                        <div className="p-3 bg-white border border-[#E7C2D1] rounded-lg space-y-2.5">
                          <label className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-900 cursor-pointer">
                            <span className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isGift}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setIsGift(checked);
                                  if (checked && !giftWrapStyle && giftPaperOptions.length > 0) {
                                    setGiftWrapStyle(giftPaperOptions[0]);
                                  }
                                }}
                                className="rounded border-stone-300"
                              />
                              <Gift className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                              <span>
                                {storeConfig.giftOptionLabel ||
                                  'Es para regalo (incluye empaque y tarjeta)'}
                              </span>
                            </span>
                            <span className="text-[11px] font-semibold text-[#B5446E] tabular-nums shrink-0">
                              {configuredGiftWrapFee > 0
                                ? `+ ${formatCurrency(configuredGiftWrapFee, storeConfig.currency)}`
                                : 'Obsequio GRATIS'}
                            </span>
                          </label>
                          {isGift && (
                            <div className="space-y-2.5 pt-1 border-t border-stone-100">
                              {giftPaperEnabled && giftPaperItems.length > 0 && (
                                <div className="space-y-2">
                                  <label className="block text-[11px] font-semibold text-stone-800">
                                    Elige el papel para envolver tu regalo *
                                  </label>
                                  <div className="grid grid-cols-2 gap-2">
                                    {giftPaperItems.map((paperItem) => {
                                      const activePaper =
                                        (giftWrapStyle || giftPaperItems[0].label) ===
                                        paperItem.label;
                                      return (
                                        <div
                                          key={paperItem.label}
                                          className={`relative rounded-lg border overflow-hidden transition-all ${
                                            activePaper
                                              ? 'bg-[#FDF2F6] border-[#B5446E] ring-2 ring-[#B5446E]/25'
                                              : 'bg-[#FFFDFD] border-stone-200 hover:border-stone-300'
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => setGiftWrapStyle(paperItem.label)}
                                            className="w-full text-left cursor-pointer"
                                          >
                                            {paperItem.imageUrl ? (
                                              <div className="aspect-[4/3] w-full bg-white p-1 overflow-hidden flex items-center justify-center">
                                                <ProductImage
                                                  src={paperItem.imageUrl}
                                                  alt={paperItem.label}
                                                  category="Papel regalo"
                                                  objectFit="contain"
                                                />
                                              </div>
                                            ) : (
                                              <div className="aspect-[4/3] w-full bg-gradient-to-br from-[#FDF2F6] to-stone-100 flex items-center justify-center">
                                                <Gift
                                                  className={`w-5 h-5 ${
                                                    activePaper
                                                      ? 'text-[#B5446E]'
                                                      : 'text-stone-400'
                                                  }`}
                                                />
                                              </div>
                                            )}
                                            <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                                              <span
                                                className={`text-[11px] leading-tight line-clamp-2 ${
                                                  activePaper
                                                    ? 'text-[#B5446E] font-semibold'
                                                    : 'text-stone-700 font-medium'
                                                }`}
                                              >
                                                {paperItem.label}
                                              </span>
                                              {activePaper && (
                                                <span className="w-4 h-4 rounded-full bg-[#B5446E] text-white flex items-center justify-center shrink-0">
                                                  <Check className="w-2.5 h-2.5" />
                                                </span>
                                              )}
                                            </div>
                                          </button>
                                          {paperItem.imageUrl && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setPreviewPaper(paperItem);
                                              }}
                                              className="absolute top-1.5 right-1.5 p-1 rounded-full bg-stone-900/75 text-white hover:bg-stone-900 cursor-pointer"
                                              title="Ver foto grande del papel"
                                              aria-label={`Ampliar foto de ${paperItem.label}`}
                                            >
                                              <ZoomIn className="w-3 h-3" />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                              <div>
                                <label className="block text-[11px] font-medium text-stone-600 mb-1">
                                  Dedicatoria / Nota para la tarjeta (opcional)
                                </label>
                                <textarea
                                  rows={2}
                                  maxLength={250}
                                  value={giftMessage}
                                  onChange={(e) => setGiftMessage(e.target.value)}
                                  placeholder="Ej. ¡Feliz cumpleaños! Que disfrutes este aroma..."
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#FFFDFD] border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Live Subtotal & Shipping Breakdown */}
                      <div className="pt-2.5 border-t border-stone-200/80 space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-stone-600">
                          <span>Subtotal productos</span>
                          <span className="tabular-nums font-medium text-stone-800">
                            {formatCurrency(cartSubtotal, storeConfig.currency)}
                          </span>
                        </div>
                        {giftOptionEnabled && isGift && (
                          <div className="flex items-center justify-between text-xs text-[#B5446E] font-medium">
                            <span>
                              Empaque para regalo
                              {giftPaperEnabled && (giftWrapStyle || giftPaperOptions[0])
                                ? ` (${giftWrapStyle || giftPaperOptions[0]})`
                                : ''}
                            </span>
                            <span className="tabular-nums">
                              {calculatedGiftFee > 0
                                ? `+ ${formatCurrency(calculatedGiftFee, storeConfig.currency)}`
                                : 'Obsequio GRATIS'}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-xs text-stone-600">
                          <span>
                            {effectiveZone === 'cali_urbana'
                              ? 'Domicilio Cali urbana'
                              : effectiveZone === 'cali_rural'
                                ? 'Domicilio zona rural'
                                : effectiveZone === 'otra_ciudad'
                                  ? `Envío a ${resolvedOutsideCity || 'otro municipio'}`
                                  : 'Domicilio / Envío'}
                          </span>
                          <span
                            className={`tabular-nums font-semibold ${
                              !effectiveZone
                                ? 'text-stone-500'
                                : shippingIncluded
                                  ? calculatedShipping === 0
                                    ? 'text-emerald-700'
                                    : 'text-stone-800'
                                  : 'text-amber-800'
                            }`}
                          >
                            {!effectiveZone
                              ? 'Elige municipio arriba'
                              : shippingIncluded
                                ? calculatedShipping > 0
                                  ? formatCurrency(calculatedShipping, storeConfig.currency)
                                  : 'Gratis'
                                : 'No incluido'}
                          </span>
                        </div>
                        <div className="pt-1.5 border-t border-stone-200/80 flex items-center justify-between">
                          <span className="text-sm font-medium text-stone-800">
                            {effectiveZone && shippingIncluded ? 'Total a pagar' : 'Total productos'}
                          </span>
                          <span className="text-lg font-semibold text-stone-900 tabular-nums">
                            {formatCurrency(estimatedTotal, storeConfig.currency)}
                          </span>
                        </div>
                        <p className="pt-1 text-[11px] text-stone-600 flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                          <span>
                            Tiempo de entrega estimado: <strong>1 a 6 días hábiles</strong> dependiendo del lugar o ciudad.
                          </span>
                        </p>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Correo electrónico (opcional, para recibo)
                      </label>
                      <input
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="cliente@correo.com"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Notas adicionales
                      </label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Ej. Punto de referencia (portería, frente al parque, piso o timbre)"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                      />
                    </div>

                    {/* Checkout Payment Method Step (PSE / Bre-B / Nequi appears when Web Payment is active) */}
                    {checkoutMode === 'both' && hasAnyWorkingWebPayment && (
                      <div className="space-y-2 pt-1">
                        <label className="block text-xs font-semibold text-stone-800">
                          ¿Cómo deseas finalizar tu compra?
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentFlowChoice('web');
                              setCheckoutError(null);
                            }}
                            className={`px-3 py-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                              effectiveFlowChoice === 'web'
                                ? 'bg-[#FDF2F6] border-[#B5446E] ring-1 ring-[#B5446E]'
                                : 'bg-white border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <p className="text-xs font-semibold text-stone-900">
                              Pagar en la página
                            </p>
                            <p className="text-[11px] text-stone-500">PSE o Llave Bre-B</p>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setPaymentFlowChoice('whatsapp');
                              setCheckoutError(null);
                            }}
                            className={`px-3 py-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                              effectiveFlowChoice === 'whatsapp'
                                ? 'bg-[#FDF2F6] border-[#B5446E] ring-1 ring-[#B5446E]'
                                : 'bg-white border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <p className="text-xs font-semibold text-stone-900">
                              Por WhatsApp
                            </p>
                            <p className="text-[11px] text-stone-500">Contraentrega o chat</p>
                          </button>
                        </div>
                      </div>
                    )}

                    {effectiveFlowChoice === 'web' && (
                      <div className="p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-stone-900">
                            Elige tu medio de pago digital
                          </p>
                          <span className="text-[11px] font-semibold text-[#B5446E] tabular-nums">
                            {formatCurrency(estimatedTotal, storeConfig.currency)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {pseAvailable && (
                            <button
                              type="button"
                              onClick={() => {
                                setWebPayMethod('pse');
                                setCheckoutError(null);
                              }}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                                effectiveWebMethod === 'pse'
                                  ? 'bg-white border-[#B5446E] text-[#B5446E] ring-1 ring-[#B5446E]'
                                  : 'bg-white/70 border-stone-200 text-stone-700 hover:bg-white'
                              }`}
                            >
                              <CreditCard className="w-4 h-4 shrink-0" />
                              <span>Pago PSE</span>
                            </button>
                          )}

                          {breBAvailable && (
                            <button
                              type="button"
                              onClick={() => {
                                setWebPayMethod('bre_b');
                                setCheckoutError(null);
                              }}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                                effectiveWebMethod === 'bre_b'
                                  ? 'bg-white border-[#B5446E] text-[#B5446E] ring-1 ring-[#B5446E]'
                                  : 'bg-white/70 border-stone-200 text-stone-700 hover:bg-white'
                              }`}
                            >
                              <Landmark className="w-4 h-4 shrink-0" />
                              <span>Bre-B / Llave</span>
                            </button>
                          )}

                          {nequiAvailable && (
                            <button
                              type="button"
                              onClick={() => {
                                setWebPayMethod('nequi');
                                setCheckoutError(null);
                              }}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                                effectiveWebMethod === 'nequi'
                                  ? 'bg-white border-[#B5446E] text-[#B5446E] ring-1 ring-[#B5446E]'
                                  : 'bg-white/70 border-stone-200 text-stone-700 hover:bg-white'
                              }`}
                            >
                              <CreditCard className="w-4 h-4 shrink-0" />
                              <span>Nequi</span>
                            </button>
                          )}
                        </div>

                        {effectiveWebMethod === 'pse' && pseAvailable && (
                          <div className="space-y-2.5 bg-white border border-stone-200 rounded-lg p-3">
                            <div>
                              <label className="block text-[11px] font-medium text-stone-700 mb-1">
                                Elige tu banco para pagar por PSE
                              </label>
                              <select
                                value={pseBank}
                                onChange={(e) => setPseBank(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-md"
                              >
                                <option value="Bancolombia">Bancolombia</option>
                                <option value="Nequi">Nequi</option>
                                <option value="Banco AV Villas">Banco AV Villas</option>
                                <option value="Davivienda">Davivienda</option>
                                <option value="BBVA Colombia">BBVA Colombia</option>
                                <option value="Banco de Bogotá">Banco de Bogotá</option>
                                <option value="Otro banco PSE">Otro banco PSE</option>
                              </select>
                            </div>

                            {previewPseUrl ? (
                              <p className="text-[11px] text-stone-700 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md px-2.5 py-2 leading-snug">
                                Al tocar <strong>«Confirmar Compra (PSE)»</strong> abajo, guardaremos tu código de pedido y se abrirá la pasarela segura para pagar <strong>{formatCurrency(estimatedTotal, storeConfig.currency)}</strong> directo desde <strong>{pseBank}</strong> sin ver cuentas privadas.
                              </p>
                            ) : (
                              <p className="text-[11px] text-stone-600 leading-snug">
                                El comercio recibirá tu pedido con pago seleccionado vía <strong>PSE ({pseBank})</strong> para acreditación directa.
                              </p>
                            )}

                            <div>
                              <label className="block text-[11px] font-medium text-stone-700 mb-1">
                                Código / Referencia de aprobación PSE (si ya pagaste)
                              </label>
                              <input
                                type="text"
                                value={paymentReference}
                                onChange={(e) => setPaymentReference(e.target.value)}
                                placeholder="Ej. CUS 9482710 o déjalo vacío para pagar ahora"
                                className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md"
                              />
                            </div>
                          </div>
                        )}

                        {(effectiveWebMethod === 'bre_b' || effectiveWebMethod === 'nequi') && (
                          <div className="space-y-2.5 bg-white border border-stone-200 rounded-lg p-3">
                            {hideAccountNumbers || !storeConfig.breBKey ? (
                              previewPseUrl ? (
                                <p className="text-[11px] text-stone-700 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md px-2.5 py-2 leading-snug">
                                  Al tocar <strong>«Confirmar Compra ({effectiveWebMethod === 'nequi' ? 'Nequi' : 'Bre-B'})»</strong> abajo, registraremos tu pedido y te llevaremos a la pasarela segura para pagar <strong>{formatCurrency(estimatedTotal, storeConfig.currency)}</strong> desde tu cuenta o billetera, sin exponer cuentas privadas.
                                </p>
                              ) : (
                                <p className="text-[11px] text-stone-600 leading-snug">
                                  Has seleccionado{' '}
                                  <strong>
                                    {effectiveWebMethod === 'nequi' ? 'Nequi' : 'Bre-B / Llave'}
                                  </strong>
                                  . Haz clic en <strong>«Confirmar Compra»</strong> abajo para registrar tu pedido y completar el pago sin mostrar datos bancarios en pantalla.
                                </p>
                              )
                            ) : (
                              <div className="p-2.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg space-y-1.5">
                                <p className="text-[11px] text-stone-600">
                                  Transfiere desde tu app bancaria usando esta{' '}
                                  <strong>Llave Bre-B / Nequi</strong>:
                                </p>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-sm font-mono font-bold text-stone-900 truncate">
                                      {storeConfig.breBKey}
                                    </p>
                                    {(storeConfig.breBHolderName || storeConfig.breBEntity) && (
                                      <p className="text-[11px] text-stone-600 truncate">
                                        {storeConfig.breBHolderName}
                                        {storeConfig.breBHolderName && storeConfig.breBEntity
                                          ? ' · '
                                          : ''}
                                        {storeConfig.breBEntity}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(
                                          storeConfig.breBKey || ''
                                        );
                                        setCopiedBreBKey(true);
                                        setTimeout(() => setCopiedBreBKey(false), 2000);
                                      } catch {
                                        // ignore clipboard fallback
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-stone-900 text-white rounded-md hover:bg-stone-800 shrink-0 cursor-pointer"
                                  >
                                    {copiedBreBKey ? (
                                      <>
                                        <Check className="w-3 h-3" />
                                        <span>Copiada</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copiar</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}

                            <div>
                              <label className="block text-[11px] font-medium text-stone-700 mb-1">
                                Referencia o comprobante de pago{' '}
                                {!hideAccountNumbers && storeConfig.breBKey ? '*' : '(opcional)'}
                              </label>
                              <input
                                type="text"
                                required={!hideAccountNumbers && Boolean(storeConfig.breBKey)}
                                value={paymentReference}
                                onChange={(e) => setPaymentReference(e.target.value)}
                                placeholder={
                                  hideAccountNumbers || !storeConfig.breBKey
                                    ? 'Opcional si ya realizaste el pago en pasarela'
                                    : 'Ej. Comprobante #4829 o últimos 4 dígitos'
                                }
                                className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {checkoutError && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {checkoutError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {submitting
                        ? 'Registrando compra...'
                        : effectiveFlowChoice === 'web'
                          ? `Confirmar Compra (${
                              effectiveWebMethod === 'pse'
                                ? 'PSE'
                                : effectiveWebMethod === 'nequi'
                                  ? 'Nequi'
                                  : 'Bre-B'
                            })`
                          : 'Registrar Pedido y Enviar a WhatsApp'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {previewPaper && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/70 backdrop-blur-xs p-4"
          onClick={() => setPreviewPaper(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl overflow-hidden shadow-2xl border border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Gift className="w-4 h-4 text-[#B5446E] shrink-0" />
                <p className="text-sm font-semibold text-stone-900 truncate">
                  {previewPaper.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPaper(null)}
                className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
                aria-label="Cerrar vista previa"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square bg-white p-2 overflow-hidden flex items-center justify-center">
              <ProductImage
                src={previewPaper.imageUrl}
                alt={previewPaper.label}
                category="Papel regalo"
                objectFit="contain"
              />
            </div>
            <div className="p-3 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewPaper(null)}
                className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setGiftWrapStyle(previewPaper.label);
                  setPreviewPaper(null);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] cursor-pointer"
              >
                Elegir este papel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Shipment Tracking & Guide Lookup Modal */}
      {trackingOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="Seguir mi pedido"
          onClick={() => setTrackingOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl overflow-hidden shadow-2xl border border-stone-200 max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-3 bg-[#FDF2F6]">
                <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#B5446E] text-white flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-display font-semibold text-stone-900">
                    Recorrido de tu Pedido y Guía
                  </h2>
                  <p className="text-xs text-stone-600">
                    Mira paso a paso desde la preparación hasta la entrega final o guía Servientrega
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTrackingOpen(false)}
                aria-label="Cerrar seguimiento"
                className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLookupTracking();
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={trackingQuery}
                  onChange={(e) => setTrackingQuery(e.target.value.toUpperCase())}
                  placeholder="Código de pedido (ej. PED-123456)"
                  className="flex-1 px-3 py-2.5 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
                />
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>{trackingLoading ? 'Buscando...' : 'Ver recorrido'}</span>
                </button>
              </form>

              {trackingError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  {trackingError}
                </p>
              )}

              {trackingResult && (() => {
                const displayCarrier = normalizeCarrierDisplay(trackingResult.carrier);
                const isLocalDelivery = isLocalDeliveryCarrier(displayCarrier);
                const stepIndex = SHIPPING_TIMELINE_STEPS.findIndex(
                  (s) => s.status === trackingResult.shippingStatus
                );
                const resolvedCarrierUrl = resolveCarrierTrackingUrl(
                  trackingResult.carrier,
                  trackingResult.trackingUrl
                );
                const stepIcons = [
                  ShoppingBag,
                  Sparkles,
                  Box,
                  Package,
                  Truck,
                  PackageCheck,
                ];

                return (
                  <div className="border border-stone-200 rounded-xl p-4 space-y-4 bg-[#FFFDFD]">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
                      <div>
                        <span className="text-[11px] text-stone-500 block">Pedido</span>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-mono font-bold text-stone-900">
                            {trackingResult.orderCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleLookupTracking(trackingResult.orderCode)}
                            title="Actualizar estado"
                            className="p-1 text-stone-500 hover:text-[#B5446E] rounded cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${trackingLoading ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 text-xs font-semibold rounded-md ${
                          trackingResult.shippingStatus === 'entregado'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : trackingResult.shippingStatus === 'cancelado'
                              ? 'bg-red-50 text-red-800 border border-red-200'
                              : 'bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1]'
                        }`}
                      >
                        {SHIPPING_STATUS_LABELS[trackingResult.shippingStatus] ||
                          trackingResult.shippingStatus}
                      </span>
                    </div>

                    {/* Modalidad de Entrega Banner */}
                    <div
                      className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                        isLocalDelivery
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                          : 'bg-[#FDF2F6] border-[#E7C2D1] text-stone-900'
                      }`}
                    >
                      {isLocalDelivery ? (
                        <UserCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      ) : (
                        <Truck className="w-4 h-4 text-[#B5446E] shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          {isLocalDelivery
                            ? `Modalidad: ${displayCarrier || 'Domiciliario'}`
                            : displayCarrier
                              ? `Envío Nacional · ${displayCarrier}`
                              : 'Modalidad de entrega por confirmar al despachar'}
                        </p>
                        <p className="text-[11px] opacity-85 leading-snug">
                          {isLocalDelivery
                            ? 'Entregado directamente en Cali por nuestro domiciliario de confianza.'
                            : displayCarrier
                              ? 'Envío a tu ciudad o municipio con guía de seguimiento.'
                              : 'Apenas salga tu pedido verás aquí si va por domiciliario en Cali o transportadora.'}
                        </p>
                      </div>
                    </div>

                    {/* Recorrido Paso a Paso (6 Steps) */}
                    {trackingResult.shippingStatus === 'cancelado' ? (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
                        Este pedido figura como <strong>Cancelado / Devuelto</strong>. Escríbenos por WhatsApp si necesitas ayuda.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                          Recorrido de tu pedido
                        </p>
                        <div className="relative pl-1 space-y-0">
                          {SHIPPING_TIMELINE_STEPS.map((step, idx) => {
                            const isCompleted = stepIndex > idx || (stepIndex === SHIPPING_TIMELINE_STEPS.length - 1 && idx === stepIndex);
                            const isCurrent = stepIndex === idx && stepIndex < SHIPPING_TIMELINE_STEPS.length - 1;
                            const isReached = stepIndex >= idx;
                            const StepIcon = stepIcons[idx] || Package;
                            const isLast = idx === SHIPPING_TIMELINE_STEPS.length - 1;

                            const desc =
                              step.status === 'entregado' && trackingResult.receivedByName
                                ? `¡Entrega final completada! Recibido por: ${trackingResult.receivedByName}`
                                : step.status === 'enviado' &&
                                    trackingResult.trackingNumber &&
                                    !isLocalDelivery
                                  ? `Despachado por ${displayCarrier || 'transportadora'} · Guía #${trackingResult.trackingNumber}`
                                  : isLocalDelivery
                                    ? step.localDescription
                                    : step.nationalDescription;

                            return (
                              <div key={step.status} className="relative flex gap-3 pb-3.5 last:pb-0">
                                {!isLast && (
                                  <div
                                    aria-hidden="true"
                                    className={`absolute left-[15px] top-8 bottom-0 w-0.5 ${
                                      stepIndex > idx ? 'bg-emerald-500' : 'bg-stone-200'
                                    }`}
                                  />
                                )}
                                <div
                                  className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 border-2 transition-colors ${
                                    isCompleted
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : isCurrent
                                        ? 'bg-[#B5446E] border-[#B5446E] text-white ring-4 ring-[#F8E4EC]'
                                        : 'bg-white border-stone-200 text-stone-400'
                                  }`}
                                >
                                  {isCompleted ? (
                                    <Check className="w-4 h-4" />
                                  ) : (
                                    <StepIcon className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 pt-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p
                                      className={`text-xs sm:text-sm leading-tight ${
                                        isReached
                                          ? 'font-semibold text-stone-900'
                                          : 'font-medium text-stone-400'
                                      }`}
                                    >
                                      {step.title}
                                    </p>
                                    {isCurrent && (
                                      <span className="px-2 py-0.5 text-[10px] font-bold bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded">
                                        Paso actual
                                      </span>
                                    )}
                                    {isCompleted && idx === SHIPPING_TIMELINE_STEPS.length - 1 && (
                                      <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                                        Completado
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    className={`text-[11px] mt-0.5 leading-snug ${
                                      isReached ? 'text-stone-600' : 'text-stone-400'
                                    }`}
                                  >
                                    {desc}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                      {trackingResult.destinationCity && (
                        <div className="p-2.5 bg-stone-50 border border-stone-200/80 rounded-lg flex items-start gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#B5446E] shrink-0 mt-0.5" />
                          <div>
                            <span className="text-[11px] text-stone-500 block">Destino</span>
                            <span className="font-semibold text-stone-900">
                              {trackingResult.destinationCity}
                            </span>
                          </div>
                        </div>
                      )}
                      <div className="p-2.5 bg-stone-50 border border-stone-200/80 rounded-lg flex items-start gap-2">
                        <Truck className="w-3.5 h-3.5 text-[#B5446E] shrink-0 mt-0.5" />
                        <div>
                          <span className="text-[11px] text-stone-500 block">
                            Entrega / Transportadora
                          </span>
                          <span className="font-semibold text-stone-900">
                            {displayCarrier || 'Por asignar al despachar'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {trackingResult.receivedByName && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2.5 text-xs">
                        <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                        <div>
                          <span className="text-[11px] text-emerald-800 block">
                            Entrega final · Recibido por
                          </span>
                          <span className="text-sm font-semibold text-emerald-950">
                            {trackingResult.receivedByName}
                          </span>
                        </div>
                      </div>
                    )}

                    {trackingResult.trackingNumber ? (
                      <div className="p-3 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[11px] text-stone-600 block">
                            Número de Guía del Envío
                          </span>
                          <span className="text-sm font-mono font-bold text-stone-900 break-all">
                            {trackingResult.trackingNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                trackingResult.trackingNumber
                              );
                              setCopiedTrackingNumber(true);
                              setTimeout(() => setCopiedTrackingNumber(false), 2000);
                            } catch {
                              // ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-stone-900 text-white rounded-md hover:bg-stone-800 shrink-0 cursor-pointer"
                        >
                          {copiedTrackingNumber ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Copiada</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copiar guía</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : (
                      <div className="p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-[11px] text-stone-600 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        <span>
                          {isLocalDelivery
                            ? 'Entrega directa en Cali (no requiere guía de transportadora nacional).'
                            : 'El número de guía (ej. Servientrega) aparecerá aquí apenas sea despachado.'}
                        </span>
                      </div>
                    )}

                    {trackingResult.statusNote && (
                      <p className="text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 leading-relaxed">
                        <strong>Nota de envío:</strong> {trackingResult.statusNote}
                      </p>
                    )}

                    {trackingResult.paymentPlan === 'dos_contados' && trackingResult.nextPaymentDate && (() => {
                      const dueStatus = getDueDateStatus(trackingResult.nextPaymentDate);
                      const isUrgent = dueStatus.kind === 'overdue' || dueStatus.kind === 'today';
                      return (
                        <div
                          className={`p-3 rounded-lg border text-xs space-y-1 ${
                            isUrgent
                              ? 'bg-amber-100 border-amber-400 text-amber-950'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold">
                              <Calendar className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span>Plan 2 Contados · Próxima cuota:</span>
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                                isUrgent
                                  ? 'bg-red-700 text-white'
                                  : 'bg-white border border-amber-300 text-amber-900'
                              }`}
                            >
                              {dueStatus.label}
                            </span>
                          </div>
                          <p className="font-medium">
                            Fecha programada: <strong>{formatIsoDateFriendly(trackingResult.nextPaymentDate)}</strong>
                          </p>
                        </div>
                      );
                    })()}

                    <p className="text-[11px] text-stone-500 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                      <span>Entrega estimada: de 1 a 6 días hábiles según ciudad o municipio.</span>
                    </p>

                    {resolvedCarrierUrl && (
                      <a
                        href={resolvedCarrierUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] transition-colors"
                      >
                        <PackageCheck className="w-4 h-4" />
                        <span>
                          Rastrear guía en {trackingResult.carrier || 'Transportadora'}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {trackingResult.updatedAt && (
                      <p className="text-[11px] text-stone-400 text-right">
                        Actualizado: {formatDateShort(trackingResult.updatedAt)}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
