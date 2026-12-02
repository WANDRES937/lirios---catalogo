import type { Timestamp } from 'firebase/firestore';

export type ProductCategory = 'Perfumes' | 'Accesorios';
export type ProductGender = 'Mujer' | 'Hombre' | 'Unisex';
export type OrderStatus = 'pending' | 'closed' | 'cancelled';
export type OrderChannel = 'catalogo' | 'whatsapp_directo';
export type OrderPaymentChannel = 'whatsapp' | 'pse' | 'bre_b';
export type OrderPaymentStatus = 'pendiente_whatsapp' | 'por_verificar' | 'verificado';
export type PaymentMethod = 'Pendiente' | 'Transferencia / Nequi' | 'Efectivo' | 'Tarjeta';
export type PaidPaymentMethod = 'Transferencia / Nequi' | 'Efectivo' | 'Tarjeta';
export type OrderPaymentPlan = 'contado' | 'dos_contados';
export type CheckoutMode = 'whatsapp' | 'web' | 'both';
export type ComboType = 'dos_lociones' | 'locion_accesorio' | 'personalizado';
export type SeasonTheme = 'navidad' | 'boutique' | 'san_valentin' | 'madres' | 'dorado';
export type ProductVariantMode = 'nombre' | 'color';
export type ShippingStatus =
  | 'recibido'
  | 'preparando'
  | 'empacando'
  | 'enviado'
  | 'en_camino'
  | 'entregado'
  | 'cancelado';

export interface ProductVariant {
  id: string;
  label: string;
  colorHex?: string;
}

export type ExpenseCategory =
  | 'Inventario / Reposición'
  | 'Empaques y Frascos'
  | 'Envíos y Mensajería'
  | 'Publicidad'
  | 'Otros Gastos';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  gender?: ProductGender;
  subtitle: string;
  description: string;
  occasionTag?: string;
  isBestSeller?: boolean;
  variantMode?: ProductVariantMode;
  variants?: ProductVariant[];
  price: number;
  compareAtPrice?: number;
  promoActive?: boolean;
  promoTrigger?: string;
  cost: number;
  stock: number;
  minStock: number;
  imageUrl: string;
  driveFileId: string;
  galleryUrls?: string[];
  active: boolean;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface Combo {
  id: string;
  title: string;
  subtitle: string;
  comboType: ComboType;
  productIds: string[];
  regularPrice: number;
  comboPrice: number;
  active: boolean;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface OrderItem {
  productId: string;
  name: string;
  category: ProductCategory;
  qty: number;
  unitPrice: number;
  unitCost: number;
}

export interface Order {
  id: string;
  orderCode: string;
  channel: OrderChannel;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  notes: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  shippingCost: number;
  total: number;
  totalCost: number;
  netProfit: number;
  isGift?: boolean;
  giftWrapFee?: number;
  giftWrapStyle?: string;
  giftMessage?: string;
  paymentMethod: PaymentMethod;
  paymentPlan?: OrderPaymentPlan;
  paidAmount?: number;
  balanceDue?: number;
  firstInstallmentDate?: string;
  nextInstallmentDate?: string;
  installmentReminderSentDate?: string;
  refundedAmount?: number;
  stockRestored?: boolean;
  paymentChannel?: OrderPaymentChannel;
  paymentStatus?: OrderPaymentStatus;
  paymentReference?: string;
  shippingStatus?: ShippingStatus;
  trackingCarrier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  trackingNote?: string;
  receivedByName?: string;
  sheetsSynced: boolean;
  gmailSent: boolean;
  closedAt?: Timestamp | Date | null;
  cancelledAt?: Timestamp | Date | null;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface OrderTracking {
  orderCode: string;
  shippingStatus: ShippingStatus;
  carrier: string;
  trackingNumber: string;
  trackingUrl: string;
  destinationCity: string;
  statusNote: string;
  receivedByName?: string;
  paymentPlan?: OrderPaymentPlan;
  nextPaymentDate?: string;
  updatedAt?: Timestamp | Date | null;
}

export interface OfferSubscriber {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  createdAt?: Timestamp | Date | null;
}

export interface Expense {
  id: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  paymentMethod: PaidPaymentMethod;
  sheetsSynced: boolean;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface PublicStoreConfig {
  storeName: string;
  whatsappPhone: string;
  currency: string;
  tagline: string;
  caliDeliveryFee?: number;
  caliFreeDelivery?: boolean;
  nationalFreeShippingEnabled?: boolean;
  nationalFreeShippingMinAmount?: number;
  choiceSectionEnabled?: boolean;
  choiceSectionTitle?: string;
  featuredProductIds?: string[];
  combosEnabled?: boolean;
  combosTitle?: string;
  cartShippingBarEnabled?: boolean;
  occasionTagsEnabled?: boolean;
  bestSellersEnabled?: boolean;
  giftOptionEnabled?: boolean;
  giftWrapFee?: number;
  giftOptionLabel?: string;
  giftPaperEnabled?: boolean;
  giftPaperOptions?: string[];
  giftPaperImages?: string[];
  autoHideOutOfStock?: boolean;
  seasonCampaignEnabled?: boolean;
  seasonName?: string;
  seasonTheme?: SeasonTheme;
  seasonBannerText?: string;
  seasonBadgeText?: string;
  checkoutMode?: CheckoutMode;
  pseEnabled?: boolean;
  psePaymentUrl?: string;
  pseWompiPublicKey?: string;
  breBEnabled?: boolean;
  breBKey?: string;
  breBHolderName?: string;
  breBEntity?: string;
  nequiEnabled?: boolean;
  hideAccountNumbersFromCustomer?: boolean;
  updatedAt?: Timestamp | Date | null;
}

export interface OwnerWorkspaceConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  driveFolderId: string;
  driveFolderName: string;
  autoEmailReceipt: boolean;
  ownerEmail: string;
  authorizedEmails: string[];
  privateBreBNequiKey?: string;
  privateAvVillasAccount?: string;
  updatedAt?: Timestamp | Date | null;
}

export interface CartItem {
  product: Product;
  qty: number;
  selectedVariant?: string;
  comboId?: string;
  comboTitle?: string;
  unitPriceOverride?: number;
}
