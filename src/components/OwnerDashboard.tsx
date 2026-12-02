import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  Bell,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  Gift,
  History,
  Images,
  Landmark,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquarePlus,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysToDateString,
  buildCustomerOfferWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  buildInstallmentReminderWhatsAppUrl,
  buildOwnerReplyWhatsAppUrl,
  buildOwnerTrackingWhatsAppUrl,
  buildStoreTrackingUrl,
  buildWhatsAppDirectUrl,
  cleanWhatsappPhone,
  formatCurrency,
  formatDateOnly,
  formatDateShort,
  formatIsoDateFriendly,
  formatTimeOnly,
  getDueDateStatus,
  getLocalDateInputString,
  getPublicAppOrigin,
  isLocalDeliveryCarrier,
  isMobileDevice,
  isValidWompiPublicKey,
  normalizeCarrierDisplay,
  parseMoneyInput,
  resolveCarrierTrackingUrl,
  sanitizeHttpsUrl,
  sanitizeId,
  SHIPPING_CARRIERS,
  SHIPPING_STATUS_LABELS,
  SHIPPING_TIMELINE_STEPS,
  toDateObj,
  type WhatsAppLaunchMode,
} from '../lib/format';
import { STARTER_PRODUCTS } from '../lib/seedData';
import {
  appendSaleToSheet,
  createSalesSpreadsheet,
  DriveFileItem,
  ensureDriveFolder,
  getSpreadsheetInfo,
  listDriveImages,
  listDriveSpreadsheets,
  sendCustomerOfferEmail,
  sendGmailReceipt,
  sendInstallmentReminderEmail,
  syncAllToSheets,
  uploadImageToDrive,
} from '../lib/workspace';
import {
  getNotificationPermissionState,
  playOrderNotificationSound,
  requestBrowserNotificationPermission,
} from '../lib/notifications';
import { useCurrentOriginLocation } from '../lib/originLocation';
import { CurrentOriginBar } from './CurrentOriginBar';
import type {
  CheckoutMode,
  Combo,
  ComboType,
  Expense,
  ExpenseCategory,
  OfferSubscriber,
  Order,
  OrderPaymentPlan,
  OwnerWorkspaceConfig,
  PaidPaymentMethod,
  Product,
  ProductGender,
  PublicStoreConfig,
  SeasonTheme,
  ShippingStatus,
} from '../types';
import { CloseSaleModal } from './CloseSaleModal';
import { ComparativeReportPanel } from './ComparativeReportPanel';
import { ConfirmActionModal } from './ConfirmActionModal';
import { DirectSaleModal } from './DirectSaleModal';
import { ProductEditorModal } from './ProductEditorModal';
import { ProductImage } from './ProductImage';
import { ReturnInstallmentModal } from './ReturnInstallmentModal';
import { SettleInstallmentModal } from './SettleInstallmentModal';

type OwnerTab =
  | 'whatsapp'
  | 'installments'
  | 'history'
  | 'shipping'
  | 'inventory'
  | 'marketing'
  | 'accounting'
  | 'settings';

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function getExpenseDateObj(exp: Expense): Date | null {
  if (exp.date && /^\d{4}-\d{2}-\d{2}/.test(exp.date)) {
    const [y, m, d] = exp.date.slice(0, 10).split('-').map(Number);
    if (y && m && d) return new Date(y, m - 1, d);
  }
  return toDateObj(exp.createdAt);
}

interface OwnerDashboardProps {
  user: User;
  hasWorkspaceToken: boolean;
  isLoggingIn?: boolean;
  authError?: string | null;
  getToken: () => Promise<string | null>;
  onReconnectGoogle: () => Promise<string | null> | void;
  onInvalidateWorkspaceToken?: () => void;
  onPreviewCustomerCatalog?: () => void;
  products: Product[];
  combos: Combo[];
  orders: Order[];
  offerSubscribers?: OfferSubscriber[];
  expenses: Expense[];
  storeConfig: PublicStoreConfig;
  workspaceConfig: OwnerWorkspaceConfig;
  pendingCloseCode: string | null;
  focusOrdersNonce?: number;
  onClearPendingCloseCode: () => void;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  destructive?: boolean;
  action: () => Promise<void>;
}

export function OwnerDashboard({
  user,
  hasWorkspaceToken,
  isLoggingIn = false,
  authError = null,
  getToken,
  onReconnectGoogle,
  onInvalidateWorkspaceToken,
  onPreviewCustomerCatalog,
  products,
  combos,
  orders,
  offerSubscribers = [],
  expenses,
  storeConfig,
  workspaceConfig,
  pendingCloseCode,
  focusOrdersNonce = 0,
  onClearPendingCloseCode,
}: OwnerDashboardProps) {
  const [activeTab, setActiveTab] = useState<OwnerTab>('whatsapp');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Modals
  const [closingOrder, setClosingOrder] = useState<Order | null>(null);
  const [closingInitialPlan, setClosingInitialPlan] = useState<OrderPaymentPlan>('contado');
  const [settlingOrder, setSettlingOrder] = useState<Order | null>(null);
  const [returningOrder, setReturningOrder] = useState<Order | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<Order | null>(null);
  const [trackStatus, setTrackStatus] = useState<ShippingStatus>('enviado');
  const [trackCarrier, setTrackCarrier] = useState('Servientrega');
  const [trackNumber, setTrackNumber] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [trackNote, setTrackNote] = useState('');
  const [trackReceivedBy, setTrackReceivedBy] = useState('');
  const [savingTracking, setSavingTracking] = useState(false);
  const [shippingFilter, setShippingFilter] = useState<'active' | 'delivered' | 'all'>('active');
  const [shippingSearch, setShippingSearch] = useState('');
  const [quickUpdatingOrderId, setQuickUpdatingOrderId] = useState<string | null>(null);
  const [justDeliveredIds, setJustDeliveredIds] = useState<Record<string, boolean>>({});
  const [shippingCardFeedback, setShippingCardFeedback] = useState<
    Record<string, { type: 'success' | 'error'; text: string }>
  >({});
  const [receivedByDrafts, setReceivedByDrafts] = useState<Record<string, string>>({});
  const [copiedTrackingLinkCode, setCopiedTrackingLinkCode] = useState<string | null>(null);
  const [directSaleOpen, setDirectSaleOpen] = useState(false);
  const [directSaleDefaultPlan, setDirectSaleDefaultPlan] = useState<OrderPaymentPlan>('contado');
  const [editingProduct, setEditingProduct] = useState<{
    product: Product | null;
    isNew: boolean;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Live current GPS / manual origin location for Google Maps directions
  const {
    origin: currentOrigin,
    originQuery,
    gpsLoading,
    gpsError,
    refreshGpsLocation,
    setManualOrigin,
    clearOrigin,
  } = useCurrentOriginLocation(true);

  // Filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<string>('Todos');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'paid' | 'cancelled'>('paid');
  const [inventoryGenderFilter, setInventoryGenderFilter] = useState<'Todos' | ProductGender>('Todos');
  const [inventoryVisibilityFilter, setInventoryVisibilityFilter] = useState<
    'todos' | 'visibles' | 'ocultos' | 'agotados'
  >('todos');

  // Expense form
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Inventario / Reposición');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expPayment, setExpPayment] = useState<PaidPaymentMethod>('Transferencia / Nequi');
  const [savingExpense, setSavingExpense] = useState(false);

  // Store & Workspace Settings form
  const [formStoreName, setFormStoreName] = useState(storeConfig.storeName);
  const [formWhatsapp, setFormWhatsapp] = useState(storeConfig.whatsappPhone);
  const [formCurrency, setFormCurrency] = useState(storeConfig.currency);
  const [formTagline, setFormTagline] = useState(storeConfig.tagline);
  const [formCaliDeliveryFee, setFormCaliDeliveryFee] = useState(
    String(storeConfig.caliDeliveryFee ?? 10000)
  );
  const [formCaliFreeDelivery, setFormCaliFreeDelivery] = useState<boolean>(
    Boolean(storeConfig.caliFreeDelivery)
  );
  const [formNatFreeEnabled, setFormNatFreeEnabled] = useState<boolean>(
    Boolean(storeConfig.nationalFreeShippingEnabled ?? true)
  );
  const [formNatFreeMin, setFormNatFreeMin] = useState<string>(
    String(storeConfig.nationalFreeShippingMinAmount ?? 200000)
  );
  const [formChoiceEnabled, setFormChoiceEnabled] = useState<boolean>(
    Boolean(storeConfig.choiceSectionEnabled)
  );
  const [formChoiceTitle, setFormChoiceTitle] = useState<string>(
    storeConfig.choiceSectionTitle || 'Los 3 elegidos para decidir sin dudas'
  );
  const [formFeaturedIds, setFormFeaturedIds] = useState<string[]>(
    storeConfig.featuredProductIds || []
  );
  const [formCombosEnabled, setFormCombosEnabled] = useState<boolean>(
    Boolean(storeConfig.combosEnabled)
  );
  const [formCombosTitle, setFormCombosTitle] = useState<string>(
    storeConfig.combosTitle || 'Combos Especiales · Ahorra al combinar'
  );
  const [formCartShippingBarEnabled, setFormCartShippingBarEnabled] = useState<boolean>(
    Boolean(storeConfig.cartShippingBarEnabled)
  );
  const [formOccasionTagsEnabled, setFormOccasionTagsEnabled] = useState<boolean>(
    Boolean(storeConfig.occasionTagsEnabled)
  );
  const [formBestSellersEnabled, setFormBestSellersEnabled] = useState<boolean>(
    Boolean(storeConfig.bestSellersEnabled)
  );
  const [formGiftOptionEnabled, setFormGiftOptionEnabled] = useState<boolean>(
    Boolean(storeConfig.giftOptionEnabled)
  );
  const [formGiftWrapFee, setFormGiftWrapFee] = useState<string>(
    String(storeConfig.giftWrapFee ?? 0)
  );
  const [formGiftOptionLabel, setFormGiftOptionLabel] = useState<string>(
    storeConfig.giftOptionLabel || 'Empaque de regalo con tarjeta dedicatoria'
  );
  const [formGiftPaperEnabled, setFormGiftPaperEnabled] = useState<boolean>(
    storeConfig.giftPaperEnabled !== false
  );
  const [formGiftPaperOptions, setFormGiftPaperOptions] = useState<string[]>(
    storeConfig.giftPaperOptions && storeConfig.giftPaperOptions.length > 0
      ? storeConfig.giftPaperOptions
      : [
          'Papel Rosa Boutique (Mujer)',
          'Papel Clásico Negro/Dorado (Hombre)',
          'Papel Dorado Lujo',
          'Papel Blanco Minimalista',
        ]
  );
  const [formGiftPaperImages, setFormGiftPaperImages] = useState<string[]>(() => {
    const optsLen =
      storeConfig.giftPaperOptions && storeConfig.giftPaperOptions.length > 0
        ? storeConfig.giftPaperOptions.length
        : 4;
    const raw = Array.isArray(storeConfig.giftPaperImages) ? storeConfig.giftPaperImages : [];
    return Array.from({ length: optsLen }, (_, i) => (typeof raw[i] === 'string' ? raw[i] : ''));
  });
  const [giftPaperDraft, setGiftPaperDraft] = useState<string>('');
  const [giftPaperImageDraft, setGiftPaperImageDraft] = useState<string>('');
  const [uploadingPaperIndex, setUploadingPaperIndex] = useState<number | 'draft' | null>(null);
  const [paperDrivePickerIdx, setPaperDrivePickerIdx] = useState<number | 'draft' | null>(null);
  const [paperDriveImages, setPaperDriveImages] = useState<DriveFileItem[]>([]);
  const [loadingPaperDrive, setLoadingPaperDrive] = useState(false);
  const [paperPhotoError, setPaperPhotoError] = useState<string | null>(null);
  const [formAutoHideOutOfStock, setFormAutoHideOutOfStock] = useState<boolean>(
    Boolean(storeConfig.autoHideOutOfStock)
  );
  const [formSeasonEnabled, setFormSeasonEnabled] = useState<boolean>(
    Boolean(storeConfig.seasonCampaignEnabled)
  );
  const [formSeasonName, setFormSeasonName] = useState<string>(
    storeConfig.seasonName || 'Temporada de Diciembre'
  );
  const [formSeasonTheme, setFormSeasonTheme] = useState<SeasonTheme>(
    storeConfig.seasonTheme || 'navidad'
  );
  const [formSeasonBadgeText, setFormSeasonBadgeText] = useState<string>(
    storeConfig.seasonBadgeText || 'Edición Especial Diciembre'
  );
  const [formSeasonBannerText, setFormSeasonBannerText] = useState<string>(
    storeConfig.seasonBannerText ||
      'Regala fragancias memorables esta temporada: combina lociones o accesorios y envía con dedicatoria.'
  );
  const [formCheckoutMode, setFormCheckoutMode] = useState<CheckoutMode>(
    storeConfig.checkoutMode || 'both'
  );
  const [formPseEnabled, setFormPseEnabled] = useState<boolean>(
    storeConfig.pseEnabled !== false
  );
  const [formPsePaymentUrl, setFormPsePaymentUrl] = useState<string>(
    storeConfig.psePaymentUrl || ''
  );
  const [formPseWompiPublicKey, setFormPseWompiPublicKey] = useState<string>(
    storeConfig.pseWompiPublicKey || ''
  );
  const [formBreBEnabled, setFormBreBEnabled] = useState<boolean>(
    storeConfig.breBEnabled !== false
  );
  const [formNequiEnabled, setFormNequiEnabled] = useState<boolean>(
    storeConfig.nequiEnabled !== false
  );
  const [formHideAccountNumbers, setFormHideAccountNumbers] = useState<boolean>(
    storeConfig.hideAccountNumbersFromCustomer !== false
  );
  const [formBreBKey, setFormBreBKey] = useState<string>(storeConfig.breBKey || '');
  const [formPrivateBreBNequiKey, setFormPrivateBreBNequiKey] = useState<string>(
    workspaceConfig.privateBreBNequiKey || storeConfig.breBKey || ''
  );
  const [formPrivateAvVillasAccount, setFormPrivateAvVillasAccount] = useState<string>(
    workspaceConfig.privateAvVillasAccount || ''
  );
  const [formBreBHolderName, setFormBreBHolderName] = useState<string>(
    storeConfig.breBHolderName || ''
  );
  const [formBreBEntity, setFormBreBEntity] = useState<string>(
    storeConfig.breBEntity || 'Banco AV Villas / Nequi'
  );
  const [savingMarketing, setSavingMarketing] = useState(false);
  const [savingGenderId, setSavingGenderId] = useState<string | null>(null);
  const [savingActiveId, setSavingActiveId] = useState<string | null>(null);
  const [hidingOutOfStockBulk, setHidingOutOfStockBulk] = useState(false);
  const [savingBestSellerId, setSavingBestSellerId] = useState<string | null>(null);
  const [savingOccasionId, setSavingOccasionId] = useState<string | null>(null);
  const [occasionDrafts, setOccasionDrafts] = useState<Record<string, string>>({});
  const [savingPromoId, setSavingPromoId] = useState<string | null>(null);
  const [promoDrafts, setPromoDrafts] = useState<
    Record<
      string,
      { promoActive: boolean; price: string; compareAtPrice: string; promoTrigger: string }
    >
  >({});
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [priceDraftValue, setPriceDraftValue] = useState<string>('');
  const [costDraftValue, setCostDraftValue] = useState<string>('');
  const [savingPriceId, setSavingPriceId] = useState<string | null>(null);
  const lastProductPricingSigRef = useRef<Record<string, string>>({});
  const lastComboRegPriceRef = useRef<number>(0);

  // Combo Builder state (Owner-only)
  const [comboEditingId, setComboEditingId] = useState<string | null>(null);
  const [comboType, setComboType] = useState<ComboType>('locion_accesorio');
  const [comboTitle, setComboTitle] = useState<string>('');
  const [comboSubtitle, setComboSubtitle] = useState<string>(
    'Combinación curada con ahorro especial para regalo o uso diario.'
  );
  const [comboProdAId, setComboProdAId] = useState<string>('');
  const [comboProdBId, setComboProdBId] = useState<string>('');
  const [comboDiscountPct, setComboDiscountPct] = useState<string>('12');
  const [comboPriceInput, setComboPriceInput] = useState<string>('');
  const [comboActive, setComboActive] = useState<boolean>(true);
  const [savingCombo, setSavingCombo] = useState<boolean>(false);

  const [formAutoEmail, setFormAutoEmail] = useState(workspaceConfig.autoEmailReceipt);
  const [manualSheetId, setManualSheetId] = useState(workspaceConfig.spreadsheetId);
  const [driveSheets, setDriveSheets] = useState<DriveFileItem[]>([]);
  const [loadingSheetsList, setLoadingSheetsList] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingDeliveryFee, setSavingDeliveryFee] = useState(false);
  const [deliveryFeeSavedBadge, setDeliveryFeeSavedBadge] = useState<string | null>(null);
  const [savingNatFree, setSavingNatFree] = useState(false);
  const [natFreeSavedBadge, setNatFreeSavedBadge] = useState<string | null>(null);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [whatsappSavedBadge, setWhatsappSavedBadge] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getNotificationPermissionState()
  );
  const [waLaunchMode, setWaLaunchMode] = useState<'app' | 'web'>(() => {
    try {
      const saved = localStorage.getItem('lirios_wa_mode');
      if (saved === 'app' || saved === 'web') return saved;
    } catch {
      // ignore storage errors
    }
    return isMobileDevice() ? 'app' : 'web';
  });
  const handleChangeWaLaunchMode = (nextMode: 'app' | 'web') => {
    setWaLaunchMode(nextMode);
    try {
      localStorage.setItem('lirios_wa_mode', nextMode);
    } catch {
      // ignore storage errors
    }
  };
  const waTarget = waLaunchMode === 'app' ? undefined : 'lirios_whatsapp';
  const [newOwnerEmailInput, setNewOwnerEmailInput] = useState('');
  const [loadingTestSale, setLoadingTestSale] = useState(false);
  const [copiedCatalogLink, setCopiedCatalogLink] = useState(false);
  const [copiedMainLink, setCopiedMainLink] = useState(false);

  // Installment dates & Customer offer notifications state
  const [installmentDateDrafts, setInstallmentDateDrafts] = useState<Record<string, string>>({});
  const [savingInstallmentDateId, setSavingInstallmentDateId] = useState<string | null>(null);
  const [sendingReminderOrderId, setSendingReminderOrderId] = useState<string | null>(null);
  const [autoRemindedKeys, setAutoRemindedKeys] = useState<Record<string, boolean>>({});
  const [offerTitleDraft, setOfferTitleDraft] = useState<string>(
    () =>
      storeConfig.seasonCampaignEnabled && storeConfig.seasonName
        ? `${storeConfig.seasonName} · Oferta Especial`
        : 'Nueva Promoción en Lirios'
  );
  const [offerMessageDraft, setOfferMessageDraft] = useState<string>(
    () =>
      storeConfig.seasonCampaignEnabled && storeConfig.seasonBannerText
        ? `${storeConfig.seasonBannerText}\nDescubre nuestras lociones y accesorios disponibles hoy.`
        : 'Tenemos nuevas referencias disponibles y promociones especiales en perfumería y accesorios. ¡Escríbenos o pide directo en nuestro catálogo!'
  );
  const [sendingOfferBatch, setSendingOfferBatch] = useState(false);

  // Accounting period filters
  const [accFilterMode, setAccFilterMode] = useState<'all' | 'date' | 'month' | 'year'>('all');
  const [accStartDate, setAccStartDate] = useState<string>(() => getLocalDateInputString());
  const [accEndDate, setAccEndDate] = useState<string>(() => getLocalDateInputString());
  const [accMonth, setAccMonth] = useState<number>(() => new Date().getMonth());
  const [accYear, setAccYear] = useState<number>(() => new Date().getFullYear());

  const ownerMainUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/` : '';

  const customerCatalogUrl =
    typeof window !== 'undefined' ? `${getPublicAppOrigin()}/?catalogo` : '';

  useEffect(() => {
    if (focusOrdersNonce > 0) {
      setActiveTab('whatsapp');
    }
  }, [focusOrdersNonce]);

  useEffect(() => {
    setFormStoreName(storeConfig.storeName);
    setFormWhatsapp(storeConfig.whatsappPhone);
    setFormCurrency(storeConfig.currency);
    setFormTagline(storeConfig.tagline);
    setFormCaliDeliveryFee(String(storeConfig.caliDeliveryFee ?? 10000));
    setFormCaliFreeDelivery(Boolean(storeConfig.caliFreeDelivery));
    setFormNatFreeEnabled(Boolean(storeConfig.nationalFreeShippingEnabled ?? true));
    setFormNatFreeMin(String(storeConfig.nationalFreeShippingMinAmount ?? 200000));
    setFormChoiceEnabled(Boolean(storeConfig.choiceSectionEnabled));
    setFormChoiceTitle(
      storeConfig.choiceSectionTitle || 'Los 3 elegidos para decidir sin dudas'
    );
    setFormFeaturedIds(storeConfig.featuredProductIds || []);
    setFormCombosEnabled(Boolean(storeConfig.combosEnabled));
    setFormCombosTitle(
      storeConfig.combosTitle || 'Combos Especiales · Ahorra al combinar'
    );
    setFormCartShippingBarEnabled(Boolean(storeConfig.cartShippingBarEnabled));
    setFormOccasionTagsEnabled(Boolean(storeConfig.occasionTagsEnabled));
    setFormBestSellersEnabled(Boolean(storeConfig.bestSellersEnabled));
    setFormGiftOptionEnabled(Boolean(storeConfig.giftOptionEnabled));
    setFormGiftWrapFee(String(storeConfig.giftWrapFee ?? 0));
    setFormGiftOptionLabel(
      storeConfig.giftOptionLabel || 'Empaque de regalo con tarjeta dedicatoria'
    );
    setFormGiftPaperEnabled(storeConfig.giftPaperEnabled !== false);
    const syncedPaperOptions =
      storeConfig.giftPaperOptions && storeConfig.giftPaperOptions.length > 0
        ? storeConfig.giftPaperOptions
        : [
            'Papel Rosa Boutique (Mujer)',
            'Papel Clásico Negro/Dorado (Hombre)',
            'Papel Dorado Lujo',
            'Papel Blanco Minimalista',
          ];
    setFormGiftPaperOptions(syncedPaperOptions);
    const syncedPaperImgs = Array.isArray(storeConfig.giftPaperImages)
      ? storeConfig.giftPaperImages
      : [];
    setFormGiftPaperImages(
      Array.from({ length: syncedPaperOptions.length }, (_, i) =>
        typeof syncedPaperImgs[i] === 'string' ? syncedPaperImgs[i] : ''
      )
    );
    setFormAutoHideOutOfStock(Boolean(storeConfig.autoHideOutOfStock));
    setFormSeasonEnabled(Boolean(storeConfig.seasonCampaignEnabled));
    setFormSeasonName(storeConfig.seasonName || 'Temporada de Diciembre');
    setFormSeasonTheme(storeConfig.seasonTheme || 'navidad');
    setFormSeasonBadgeText(storeConfig.seasonBadgeText || 'Edición Especial Diciembre');
    setFormSeasonBannerText(
      storeConfig.seasonBannerText ||
        'Regala fragancias memorables esta temporada: combina lociones o accesorios y envía con dedicatoria.'
    );
    setFormCheckoutMode(storeConfig.checkoutMode || 'both');
    setFormPseEnabled(storeConfig.pseEnabled !== false);
    setFormPsePaymentUrl(storeConfig.psePaymentUrl || '');
    setFormPseWompiPublicKey(storeConfig.pseWompiPublicKey || '');
    setFormBreBEnabled(storeConfig.breBEnabled !== false);
    setFormNequiEnabled(storeConfig.nequiEnabled !== false);
    setFormHideAccountNumbers(storeConfig.hideAccountNumbersFromCustomer !== false);
    setFormBreBKey(storeConfig.breBKey || '');
    setFormBreBHolderName(storeConfig.breBHolderName || '');
    setFormBreBEntity(storeConfig.breBEntity || 'Banco AV Villas / Nequi');
  }, [storeConfig]);

  useEffect(() => {
    if (products.length === 0) return;
    if (comboProdAId && comboProdBId) return;
    const perfumes = products.filter((p) => p.category === 'Perfumes');
    const accesorios = products.filter((p) => p.category === 'Accesorios');
    const defaultA = perfumes[0] || products[0];
    const defaultB =
      accesorios[0] || perfumes[1] || products.find((p) => p.id !== defaultA.id) || products[0];
    if (defaultA && defaultB) {
      setComboProdAId(defaultA.id);
      setComboProdBId(defaultB.id);
      const reg = (defaultA.price || 0) + (defaultB.price || 0);
      lastComboRegPriceRef.current = reg;
      const suggested = Math.max(1000, Math.round((reg * 0.88) / 1000) * 1000);
      setComboPriceInput(String(suggested));
      setComboDiscountPct('12');
    }
  }, [products, comboProdAId, comboProdBId]);

  // Keep Marketing -> Ofertas y Gatillos Mentales drafts automatically synchronized
  // whenever a product price or offer settings change in Inventario.
  useEffect(() => {
    const prevSigs = lastProductPricingSigRef.current;
    const changedIds: string[] = [];
    const nextSigs: Record<string, string> = {};
    for (const p of products) {
      const sig = `${p.price}|${p.compareAtPrice || 0}|${Boolean(p.promoActive)}|${p.promoTrigger || ''}`;
      nextSigs[p.id] = sig;
      if (prevSigs[p.id] !== undefined && prevSigs[p.id] !== sig) {
        changedIds.push(p.id);
      }
    }
    lastProductPricingSigRef.current = nextSigs;
    if (changedIds.length > 0) {
      setPromoDrafts((prev) => {
        let mutated = false;
        const next = { ...prev };
        for (const id of changedIds) {
          if (id in next) {
            delete next[id];
            mutated = true;
          }
        }
        return mutated ? next : prev;
      });
    }
  }, [products]);

  // Keep Combo Builder suggested price synchronized when Inventory prices change (when creating a new combo)
  useEffect(() => {
    if (comboEditingId || !comboProdAId || !comboProdBId) return;
    const pA = products.find((p) => p.id === comboProdAId);
    const pB = products.find((p) => p.id === comboProdBId);
    if (!pA || !pB) return;
    const reg = (pA.price || 0) + (pB.price || 0);
    if (lastComboRegPriceRef.current > 0 && reg !== lastComboRegPriceRef.current) {
      const pct = Math.max(0, Math.min(80, Number(comboDiscountPct) || 0));
      const nextPrice = Math.max(1000, Math.round((reg * (1 - pct / 100)) / 1000) * 1000);
      setComboPriceInput(String(nextPrice));
    }
    lastComboRegPriceRef.current = reg;
  }, [products, comboProdAId, comboProdBId, comboDiscountPct, comboEditingId]);

  useEffect(() => {
    setFormAutoEmail(workspaceConfig.autoEmailReceipt);
    setManualSheetId(workspaceConfig.spreadsheetId);
    setFormPrivateBreBNequiKey(workspaceConfig.privateBreBNequiKey || storeConfig.breBKey || '');
    setFormPrivateAvVillasAccount(workspaceConfig.privateAvVillasAccount || '');
  }, [workspaceConfig, storeConfig.breBKey]);

  // Handle ?cerrar=PED-XXXXXX deep link from WhatsApp
  useEffect(() => {
    if (!pendingCloseCode || orders.length === 0) return;
    const target = orders.find(
      (o) => o.orderCode.toUpperCase() === pendingCloseCode.toUpperCase()
    );
    if (target) {
      setActiveTab('whatsapp');
      if (target.status === 'pending') {
        openCloseSaleModal(target);
      } else {
        setStatusBanner({
          type: 'success',
          text: `El pedido ${target.orderCode} ya fue ${
            target.status === 'closed' ? 'cerrado y pagado' : 'cancelado'
          } anteriormente.`,
        });
      }
      onClearPendingCloseCode();
    }
  }, [pendingCloseCode, orders, onClearPendingCloseCode]);

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders]
  );

  const closedOrders = useMemo(
    () => orders.filter((o) => o.status === 'closed'),
    [orders]
  );

  const installmentPendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'closed' && (o.balanceDue ?? 0) > 0),
    [orders]
  );

  const paidClosedOrders = useMemo(
    () => orders.filter((o) => o.status === 'closed' && (o.balanceDue ?? 0) <= 0),
    [orders]
  );

  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.status === 'cancelled'),
    [orders]
  );

  const activeShipmentOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'cancelled' &&
          o.shippingStatus !== 'entregado' &&
          o.shippingStatus !== 'cancelado'
      ),
    [orders]
  );

  const filteredShippingOrders = useMemo(() => {
    const q = shippingSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (o.status === 'cancelled' || o.shippingStatus === 'cancelado') return false;
      const isDelivered = o.shippingStatus === 'entregado';
      if (shippingFilter === 'active' && isDelivered && !justDeliveredIds[o.id]) return false;
      if (shippingFilter === 'delivered' && !isDelivered) return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.customerAddress || '').toLowerCase().includes(q) ||
        (o.trackingNumber || '').toLowerCase().includes(q) ||
        (o.trackingCarrier || '').toLowerCase().includes(q)
      );
    });
  }, [orders, shippingFilter, shippingSearch]);

  const cancelledTotals = useMemo(() => {
    const refunded = cancelledOrders.reduce((acc, o) => acc + Number(o.refundedAmount ?? 0), 0);
    return { count: cancelledOrders.length, refunded };
  }, [cancelledOrders]);

  const installmentsTotals = useMemo(() => {
    const totalSale = installmentPendingOrders.reduce((acc, o) => acc + (o.total || 0), 0);
    const totalPaid = installmentPendingOrders.reduce(
      (acc, o) => acc + Math.max(0, Number(o.paidAmount ?? (o.total - Number(o.balanceDue ?? 0)))),
      0
    );
    const totalBalance = installmentPendingOrders.reduce(
      (acc, o) => acc + Math.max(0, Number(o.balanceDue ?? 0)),
      0
    );
    let overdueCount = 0;
    let todayCount = 0;
    installmentPendingOrders.forEach((o) => {
      const st = getDueDateStatus(o.nextInstallmentDate);
      if (st.kind === 'overdue') overdueCount += 1;
      if (st.kind === 'today') todayCount += 1;
    });
    return { totalSale, totalPaid, totalBalance, overdueCount, todayCount };
  }, [installmentPendingOrders]);

  const registeredCustomers = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        phone: string;
        email: string;
        city: string;
        ordersCount: number;
        fromSubscriber: boolean;
        lastDate: unknown;
      }
    >();

    orders.forEach((ord) => {
      const cleanPhone = cleanWhatsappPhone(ord.customerPhone || '');
      const cleanEmail = (ord.customerEmail || '').trim().toLowerCase();
      const key = cleanPhone || cleanEmail;
      if (!key) return;
      const addrCity = (() => {
        const addr = (ord.customerAddress || '').trim();
        const m = addr.match(/Municipio\/Ciudad:\s*([^·]+)/i);
        return (m ? m[1] : addr.split('·')[0] || '').trim();
      })();
      const existing = map.get(key);
      if (existing) {
        existing.ordersCount += 1;
        if (!existing.email && cleanEmail) existing.email = cleanEmail;
        if (!existing.phone && ord.customerPhone) existing.phone = ord.customerPhone;
        if (!existing.city && addrCity) existing.city = addrCity;
      } else {
        map.set(key, {
          key,
          name: ord.customerName || 'Cliente',
          phone: ord.customerPhone || '',
          email: cleanEmail,
          city: addrCity || 'Colombia',
          ordersCount: 1,
          fromSubscriber: false,
          lastDate: ord.createdAt,
        });
      }
    });

    offerSubscribers.forEach((sub) => {
      const cleanPhone = cleanWhatsappPhone(sub.phone || '');
      const cleanEmail = (sub.email || '').trim().toLowerCase();
      const byPhone = cleanPhone ? map.get(cleanPhone) : undefined;
      const byEmail =
        !byPhone && cleanEmail
          ? Array.from(map.values()).find((c) => c.email === cleanEmail)
          : undefined;
      const target = byPhone || byEmail;
      if (target) {
        target.fromSubscriber = true;
        if (!target.email && cleanEmail) target.email = cleanEmail;
        if (!target.phone && sub.phone) target.phone = sub.phone;
        if (!target.city && sub.city) target.city = sub.city;
      } else {
        const key = cleanPhone || cleanEmail;
        if (!key) return;
        map.set(key, {
          key,
          name: sub.name || 'Suscriptor',
          phone: sub.phone || '',
          email: cleanEmail,
          city: sub.city || 'Colombia',
          ordersCount: 0,
          fromSubscriber: true,
          lastDate: sub.createdAt,
        });
      }
    });

    return Array.from(map.values());
  }, [orders, offerSubscribers]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (historyStatusFilter === 'cancelled') {
        if (o.status !== 'cancelled') return false;
      } else {
        if (o.status !== 'closed' || (o.balanceDue ?? 0) > 0) return false;
      }
      if (historyMethodFilter !== 'Todos' && o.paymentMethod !== historyMethodFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [orders, historySearch, historyMethodFilter, historyStatusFilter]);

  const hasTestSale = useMemo(
    () => orders.some((o) => o.id === 'ord_ejemplo_lirios'),
    [orders]
  );

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    const currentYear = new Date().getFullYear();
    years.add(currentYear + 1);
    years.add(currentYear);
    years.add(currentYear - 1);
    years.add(currentYear - 2);
    closedOrders.forEach((o) => {
      const d = toDateObj(o.closedAt || o.createdAt);
      if (d) years.add(d.getFullYear());
    });
    expenses.forEach((e) => {
      const d = getExpenseDateObj(e);
      if (d) years.add(d.getFullYear());
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [closedOrders, expenses]);

  const filteredAccountingOrders = useMemo(() => {
    if (accFilterMode === 'all') return closedOrders;
    const rawStart = accStartDate || accEndDate;
    const rawEnd = accEndDate || accStartDate;
    const minDate = rawStart <= rawEnd ? rawStart : rawEnd;
    const maxDate = rawStart <= rawEnd ? rawEnd : rawStart;

    return closedOrders.filter((o) => {
      const d = toDateObj(o.closedAt || o.createdAt);
      if (!d) return false;
      if (accFilterMode === 'date') {
        if (!minDate) return true;
        const ymd = getLocalDateInputString(d);
        return ymd >= minDate && ymd <= maxDate;
      }
      if (accFilterMode === 'month') {
        return d.getFullYear() === accYear && d.getMonth() === accMonth;
      }
      return d.getFullYear() === accYear;
    });
  }, [closedOrders, accFilterMode, accStartDate, accEndDate, accMonth, accYear]);

  const filteredAccountingExpenses = useMemo(() => {
    if (accFilterMode === 'all') return expenses;
    const rawStart = accStartDate || accEndDate;
    const rawEnd = accEndDate || accStartDate;
    const minDate = rawStart <= rawEnd ? rawStart : rawEnd;
    const maxDate = rawStart <= rawEnd ? rawEnd : rawStart;

    return expenses.filter((e) => {
      const d = getExpenseDateObj(e);
      if (!d) return false;
      if (accFilterMode === 'date') {
        if (!minDate) return true;
        const ymd = getLocalDateInputString(d);
        return ymd >= minDate && ymd <= maxDate;
      }
      if (accFilterMode === 'month') {
        return d.getFullYear() === accYear && d.getMonth() === accMonth;
      }
      return d.getFullYear() === accYear;
    });
  }, [expenses, accFilterMode, accStartDate, accEndDate, accMonth, accYear]);

  // Accounting Metrics (respects selected period filter)
  const accounting = useMemo(() => {
    const totalRevenue = filteredAccountingOrders.reduce((acc, o) => acc + (o.total || 0), 0);
    const totalCOGS = filteredAccountingOrders.reduce((acc, o) => acc + (o.totalCost || 0), 0);
    const totalDiscounts = filteredAccountingOrders.reduce((acc, o) => acc + (o.discount || 0), 0);
    const totalShipping = filteredAccountingOrders.reduce(
      (acc, o) => acc + (o.shippingCost || 0),
      0
    );
    const shippingOrdersCount = filteredAccountingOrders.filter(
      (o) => (o.shippingCost || 0) > 0
    ).length;
    const totalProductsSales = Math.max(0, totalRevenue - totalShipping);
    const grossProfit = totalRevenue - totalCOGS - totalShipping;
    const totalExpenses = filteredAccountingExpenses.reduce((acc, e) => acc + (e.amount || 0), 0);
    const netAccountingProfit = grossProfit - totalExpenses;
    const marginPct =
      totalProductsSales > 0 ? Math.round((netAccountingProfit / totalProductsSales) * 100) : 0;
    const inventoryCostValue = products.reduce(
      (acc, p) => acc + (p.cost || 0) * (p.stock || 0),
      0
    );
    const inventoryRetailValue = products.reduce(
      (acc, p) => acc + (p.price || 0) * (p.stock || 0),
      0
    );

    const byCategory = { Perfumes: 0, Accesorios: 0 };
    const categoryCost = { Perfumes: 0, Accesorios: 0 };
    filteredAccountingOrders.forEach((o) => {
      o.items.forEach((item) => {
        if (item.category === 'Perfumes') {
          byCategory.Perfumes += item.unitPrice * item.qty;
          categoryCost.Perfumes += item.unitCost * item.qty;
        }
        if (item.category === 'Accesorios') {
          byCategory.Accesorios += item.unitPrice * item.qty;
          categoryCost.Accesorios += item.unitCost * item.qty;
        }
      });
    });

    const byPayment: Record<string, number> = {
      'Transferencia / Nequi': 0,
      Efectivo: 0,
      Tarjeta: 0,
    };
    filteredAccountingOrders.forEach((o) => {
      byPayment[o.paymentMethod] = (byPayment[o.paymentMethod] || 0) + (o.total || 0);
    });

    const pendingReceivableTotal = filteredAccountingOrders.reduce(
      (acc, o) => acc + Math.max(0, Number(o.balanceDue ?? 0)),
      0
    );
    const pendingReceivableCount = filteredAccountingOrders.filter(
      (o) => (o.balanceDue ?? 0) > 0
    ).length;
    const collectedTotalRevenue = Math.max(0, totalRevenue - pendingReceivableTotal);

    return {
      totalRevenue,
      collectedTotalRevenue,
      pendingReceivableTotal,
      pendingReceivableCount,
      totalProductsSales,
      totalCOGS,
      totalDiscounts,
      totalShipping,
      shippingOrdersCount,
      grossProfit,
      totalExpenses,
      netAccountingProfit,
      marginPct,
      inventoryCostValue,
      inventoryRetailValue,
      byCategory,
      categoryCost,
      byPayment,
    };
  }, [filteredAccountingOrders, filteredAccountingExpenses, products]);

  const soldLineItems = useMemo(() => {
    const rows: {
      key: string;
      orderId: string;
      orderCode: string;
      customerName: string;
      date: Order['closedAt'];
      isExample: boolean;
      isFirstItemOfOrder: boolean;
      orderDiscount: number;
      orderShippingCost: number;
      orderPaidAmount: number;
      orderBalanceDue: number;
      isTwoInstallmentsPending: boolean;
      paymentMethod: Order['paymentMethod'];
      name: string;
      category: 'Perfumes' | 'Accesorios';
      qty: number;
      unitCost: number;
      unitPrice: number;
      unitDiff: number;
      marginPct: number;
      totalCost: number;
      totalPublic: number;
      totalDiff: number;
    }[] = [];

    filteredAccountingOrders.forEach((order) => {
      const orderDiscount = Number(order.discount || 0);
      const orderShipping = Number(order.shippingCost || 0);
      const orderBalanceDue = Math.max(0, Number(order.balanceDue ?? 0));
      const orderPaidAmount = Math.max(
        0,
        Number(order.paidAmount ?? order.total - orderBalanceDue)
      );
      const isTwoInstallmentsPending = orderBalanceDue > 0;
      order.items.forEach((item, idx) => {
        const unitCost = Number(item.unitCost || 0);
        const unitPrice = Number(item.unitPrice || 0);
        const qty = Number(item.qty || 1);
        const unitDiff = unitPrice - unitCost;
        const totalCost = unitCost * qty;
        const totalPublic = unitPrice * qty;
        const totalDiff = totalPublic - totalCost;
        const marginPct = unitPrice > 0 ? Math.round((unitDiff / unitPrice) * 100) : 0;

        rows.push({
          key: `${order.id}_${idx}`,
          orderId: order.id,
          orderCode: order.orderCode,
          customerName: order.customerName,
          date: order.closedAt || order.createdAt,
          isExample: order.id === 'ord_ejemplo_lirios',
          isFirstItemOfOrder: idx === 0,
          orderDiscount,
          orderShippingCost: orderShipping,
          orderPaidAmount,
          orderBalanceDue,
          isTwoInstallmentsPending,
          paymentMethod: order.paymentMethod,
          name: item.name,
          category: item.category,
          qty,
          unitCost,
          unitPrice,
          unitDiff,
          marginPct,
          totalCost,
          totalPublic,
          totalDiff,
        });
      });
    });

    return rows;
  }, [filteredAccountingOrders]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.stock <= p.minStock),
    [products]
  );

  const runConfirm = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error ejecutando la acción.',
      });
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  // Automatic daily Gmail reminder for Dos Contados installments due today or overdue
  useEffect(() => {
    if (!hasWorkspaceToken || installmentPendingOrders.length === 0) return;
    const todayStr = getLocalDateInputString();
    const pendingToNotify = installmentPendingOrders.filter((ord) => {
      if (!ord.customerEmail || !ord.nextInstallmentDate) return false;
      if (ord.installmentReminderSentDate === todayStr) return false;
      const runKey = `${ord.id}_${todayStr}`;
      if (autoRemindedKeys[runKey]) return false;
      const st = getDueDateStatus(ord.nextInstallmentDate);
      return st.kind === 'today' || st.kind === 'overdue';
    });

    if (pendingToNotify.length === 0) return;

    let cancelled = false;
    void (async () => {
      const token = await getToken();
      if (!token || cancelled) return;
      for (const ord of pendingToNotify) {
        if (cancelled) break;
        const runKey = `${ord.id}_${todayStr}`;
        setAutoRemindedKeys((prev) => ({ ...prev, [runKey]: true }));
        try {
          await sendInstallmentReminderEmail({
            accessToken: token,
            toEmail: ord.customerEmail,
            storeName: storeConfig.storeName,
            order: ord,
            currency: storeConfig.currency,
            trackingUrl: buildStoreTrackingUrl(ord.orderCode),
          });
          await updateDoc(doc(db, 'orders', ord.id), {
            installmentReminderSentDate: todayStr,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking: owner still sees visual reminder and manual WhatsApp/Gmail buttons
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    hasWorkspaceToken,
    installmentPendingOrders,
    autoRemindedKeys,
    getToken,
    storeConfig.storeName,
    storeConfig.currency,
  ]);

  // --- Handlers ---

  const handleConfirmCloseSale = async (params: {
    order: Order;
    paymentMethod: PaidPaymentMethod;
    paymentPlan: OrderPaymentPlan;
    paidAmount: number;
    balanceDue: number;
    firstInstallmentDate?: string;
    nextInstallmentDate?: string;
    shippingStatusOverride?: ShippingStatus;
    discount: number;
    shippingCost: number;
    notes: string;
    syncSheets: boolean;
    sendGmail: boolean;
  }) => {
    const {
      order,
      paymentMethod,
      paymentPlan,
      paidAmount,
      balanceDue,
      firstInstallmentDate,
      nextInstallmentDate,
      shippingStatusOverride,
      discount,
      shippingCost,
      notes,
      syncSheets,
      sendGmail,
    } = params;

    const safeSubtotal = Math.max(0, Math.round(Number(order.subtotal) || 0));
    const safeGiftFee = order.isGift ? Math.max(0, Math.round(Number(order.giftWrapFee) || 0)) : 0;
    const cleanShipping = Math.max(0, Math.round(Number(shippingCost) || 0));
    const maxAllowedDiscount = Math.max(0, safeSubtotal + cleanShipping + safeGiftFee - 1);
    const cleanDiscount = Math.min(maxAllowedDiscount, Math.max(0, Math.round(Number(discount) || 0)));
    const total = Math.max(1, Math.round(safeSubtotal - cleanDiscount + cleanShipping + safeGiftFee));
    const cleanPaidAmount = Math.max(0, Math.min(total, Math.round(Number(paidAmount) || 0)));
    const cleanBalanceDue = Math.max(0, Math.min(total, Math.round(Number(balanceDue) || 0)));
    const cleanNotes = (notes || '').trim().slice(0, 500);

    // Preserve historical unitCost already recorded on the order so future inventory edits never mutate past profits.
    const totalCost = Math.round(
      order.items.reduce((acc, item) => {
        const recordedCost = Number(item.unitCost);
        if (order.status === 'closed' || (Number.isFinite(recordedCost) && recordedCost > 0)) {
          return acc + Math.max(0, recordedCost) * item.qty;
        }
        const prod = products.find((p) => p.id === item.productId);
        const unitCost = prod ? prod.cost : Math.max(0, recordedCost || 0);
        return acc + unitCost * item.qty;
      }, 0)
    );
    const netProfit = Math.round(total - totalCost - cleanShipping);
    const isPendingInstallment = paymentPlan === 'dos_contados' && cleanBalanceDue > 0;
    const cleanFirstDate =
      paymentPlan === 'dos_contados' ? (firstInstallmentDate || getLocalDateInputString()).slice(0, 20) : '';
    const cleanNextDate = isPendingInstallment
      ? (nextInstallmentDate || addDaysToDateString(cleanFirstDate || getLocalDateInputString(), 15)).slice(0, 20)
      : '';

    let sheetsSynced = Boolean(order.sheetsSynced);
    let gmailSent = Boolean(order.gmailSent);

    const nextTrackStatus: ShippingStatus =
      shippingStatusOverride ||
      (order.shippingStatus && order.shippingStatus !== 'recibido'
        ? order.shippingStatus
        : 'preparando');

    const closedOrderForApis: Order = {
      ...order,
      status: 'closed',
      paymentMethod,
      paymentPlan,
      paidAmount: cleanPaidAmount,
      balanceDue: cleanBalanceDue,
      firstInstallmentDate: cleanFirstDate,
      nextInstallmentDate: cleanNextDate,
      shippingStatus: nextTrackStatus,
      discount: cleanDiscount,
      shippingCost: cleanShipping,
      total,
      totalCost,
      netProfit,
      notes: cleanNotes,
      closedAt: new Date(),
    };

    if (!isPendingInstallment && syncSheets && workspaceConfig.spreadsheetId) {
      try {
        const token = await getToken();
        if (token) {
          await appendSaleToSheet(token, workspaceConfig.spreadsheetId, closedOrderForApis);
          sheetsSynced = true;
        }
      } catch (err) {
        console.warn('No se pudo sincronizar con Google Sheets al cerrar venta:', err);
      }
    }

    if (sendGmail && order.customerEmail) {
      try {
        const token = await getToken();
        if (token) {
          await sendGmailReceipt({
            accessToken: token,
            toEmail: order.customerEmail,
            storeName: storeConfig.storeName,
            order: closedOrderForApis,
            currency: storeConfig.currency,
          });
          gmailSent = true;
        }
      } catch (err) {
        console.warn('No se pudo enviar comprobante por Gmail al cerrar venta:', err);
      }
    }

    const cityFromOrder = (() => {
      const addr = (order.customerAddress || '').trim();
      if (!addr) return 'Colombia';
      const match = addr.match(/Municipio\/Ciudad:\s*([^·]+)/i);
      return (match ? match[1] : addr.split('·')[0] || addr).trim().slice(0, 80);
    })();
    const hasValidOrderCode = /^PED-\d{4,8}$/.test((order.orderCode || '').trim());

    // 1. Commit order closure & public tracking separately from product stock updates
    // so a legacy product document format can never block closing an order or 2-installment sale.
    const batch = writeBatch(db);
    const orderRef = doc(db, 'orders', order.id);

    batch.update(orderRef, {
      status: 'closed',
      paymentMethod,
      paymentPlan,
      paidAmount: cleanPaidAmount,
      balanceDue: cleanBalanceDue,
      firstInstallmentDate: cleanFirstDate,
      nextInstallmentDate: cleanNextDate,
      paymentStatus: isPendingInstallment ? 'por_verificar' : 'verificado',
      shippingStatus: nextTrackStatus,
      discount: cleanDiscount,
      shippingCost: cleanShipping,
      total,
      totalCost,
      netProfit,
      notes: cleanNotes,
      sheetsSynced,
      gmailSent,
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (hasValidOrderCode) {
      batch.set(doc(db, 'orderTracking', order.orderCode.trim()), {
        orderCode: order.orderCode.trim(),
        shippingStatus: nextTrackStatus,
        carrier: (order.trackingCarrier || '').slice(0, 60),
        trackingNumber: (order.trackingNumber || '').slice(0, 80),
        trackingUrl: (order.trackingUrl || '').slice(0, 300),
        destinationCity: cityFromOrder,
        statusNote: (
          order.trackingNote ||
          (nextTrackStatus === 'entregado'
            ? 'Pedido entregado al cliente.'
            : nextTrackStatus === 'preparando'
              ? 'Pago confirmado. Preparando tu pedido para envío.'
              : '')
        ).slice(0, 200),
        receivedByName: (order.receivedByName || '').slice(0, 80),
        paymentPlan,
        nextPaymentDate: cleanNextDate,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${order.id}`);
    }

    if (nextTrackStatus === 'entregado') {
      setJustDeliveredIds((prev) => ({ ...prev, [order.id]: true }));
    }

    // 2. Decrement product stock independently (with safe legacy fallback)
    const wasAlreadyClosed = order.status === 'closed';
    if (!wasAlreadyClosed) {
      const qtyByProduct = new Map<string, number>();
      for (const item of order.items) {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
      }
      for (const [productId, totalQty] of qtyByProduct.entries()) {
        const prod = products.find((p) => p.id === productId);
        if (!prod) continue;
        const nextStock = Math.max(0, Math.round(prod.stock - totalQty));
        try {
          await updateDoc(doc(db, 'products', prod.id), {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          });
        } catch {
          try {
            const safeMode = prod.variantMode === 'color' ? 'color' : 'nombre';
            const safeVars = (prod.variants || [])
              .map((v, idx) => ({
                id: (v.id || `var_${idx + 1}`).slice(0, 40),
                label: (v.label || '').trim().slice(0, 40),
                ...(safeMode === 'color' && v.colorHex ? { colorHex: v.colorHex.slice(0, 12) } : {}),
              }))
              .filter((v) => v.label.length > 0)
              .slice(0, 6);
            await setDoc(doc(db, 'products', prod.id), {
              sku: prod.sku,
              name: prod.name,
              category: prod.category,
              gender: prod.gender || 'Unisex',
              subtitle: prod.subtitle || '',
              description: prod.description || '',
              occasionTag: (prod.occasionTag || '').trim().slice(0, 50),
              isBestSeller: Boolean(prod.isBestSeller),
              variantMode: safeMode,
              variants: safeVars,
              price: Math.max(1, Math.round(prod.price)),
              compareAtPrice: Math.max(0, Math.round(prod.compareAtPrice || 0)),
              promoActive: Boolean(prod.promoActive),
              promoTrigger: (prod.promoTrigger || '').slice(0, 60),
              cost: Math.max(0, Math.round(prod.cost)),
              stock: nextStock,
              minStock: Math.max(0, Math.round(prod.minStock || 0)),
              imageUrl: prod.imageUrl || '',
              driveFileId: prod.driveFileId || '',
              galleryUrls: (prod.galleryUrls || []).slice(0, 8),
              active: prod.active !== false,
              createdAt: prod.createdAt || serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (stockErr) {
            console.warn(`No se pudo descontar stock automático de ${prod.name}:`, stockErr);
          }
        }
      }
    }

    setStatusBanner({
      type: 'success',
      text: isPendingInstallment
        ? `${wasAlreadyClosed ? 'Modalidad actualizada' : 'Venta'} ${order.orderCode} guardada en Cuentas por Cobrar (2 Contados): Abono ${formatCurrency(
            cleanPaidAmount,
            storeConfig.currency
          )} · Saldo pendiente ${formatCurrency(cleanBalanceDue, storeConfig.currency)}.`
        : `Venta ${order.orderCode} cerrada e inventario actualizado.${
            nextTrackStatus === 'entregado' ? ' Entrega final marcada como Entregado.' : ''
          }${sheetsSynced ? ' Guardada en Google Sheets.' : ''}${gmailSent ? ' Comprobante enviado por Gmail.' : ''}`,
    });
  };

  const openCloseSaleModal = (order: Order, plan?: OrderPaymentPlan) => {
    setClosingInitialPlan(
      plan || (order.paymentPlan === 'dos_contados' ? 'dos_contados' : 'contado')
    );
    setClosingOrder(order);
  };

  const handleTogglePendingPaymentPlan = async (order: Order, nextPlan: OrderPaymentPlan) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        paymentPlan: nextPlan,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text:
          nextPlan === 'dos_contados'
            ? `Pedido ${order.orderCode} marcado como Paga en 2 Contados. Presiona "Paga en 2 Contados" para registrar abono y fechas.`
            : `Pedido ${order.orderCode} marcado como Pago de Contado (100%).`,
      });
    } catch (err) {
      console.error('Error al cambiar modalidad de pago:', err);
      setStatusBanner({
        type: 'error',
        text: `No se pudo cambiar la modalidad de ${order.orderCode}: ${
          err instanceof Error ? err.message : 'verifica tu sesión de dueño.'
        }`,
      });
    }
  };

  const handleSettleInstallment = async (params: {
    order: Order;
    amountPaidNow: number;
    paymentMethod: PaidPaymentMethod;
    nextInstallmentDate?: string;
    notes: string;
    syncSheets: boolean;
  }) => {
    const { order, amountPaidNow, paymentMethod, nextInstallmentDate, notes, syncSheets } = params;
    const prevPaid = Math.max(
      0,
      Math.round(Number(order.paidAmount ?? order.total - Number(order.balanceDue ?? 0)))
    );
    const cleanOrderTotal = Math.max(1, Math.round(Number(order.total) || 1));
    const cleanAmountNow = Math.max(0, Math.round(Number(amountPaidNow) || 0));
    const nextPaid = Math.min(cleanOrderTotal, prevPaid + cleanAmountNow);
    const nextBalance = Math.max(0, cleanOrderTotal - nextPaid);
    const settled = nextBalance === 0;
    const cleanNextDate = settled
      ? ''
      : (nextInstallmentDate ?? order.nextInstallmentDate ?? '').trim().slice(0, 20);

    const paymentTag = settled
      ? `[Saldado 100%: +${formatCurrency(cleanAmountNow, storeConfig.currency)} vía ${paymentMethod}]`
      : `[Abono adicional: +${formatCurrency(cleanAmountNow, storeConfig.currency)} · Saldo ${formatCurrency(
          nextBalance,
          storeConfig.currency
        )}]`;
    const nextNotes = `${order.notes ? `${order.notes} · ` : ''}${
      notes ? `${notes} · ` : ''
    }${paymentTag}`.slice(0, 500);

    let sheetsSynced = Boolean(order.sheetsSynced);
    if (settled && syncSheets && workspaceConfig.spreadsheetId && !sheetsSynced) {
      try {
        const token = await getToken();
        if (token) {
          await appendSaleToSheet(token, workspaceConfig.spreadsheetId, {
            ...order,
            paymentMethod,
            paidAmount: nextPaid,
            balanceDue: 0,
            paymentStatus: 'verificado',
            notes: nextNotes,
          });
          sheetsSynced = true;
        }
      } catch (err) {
        console.warn('No se pudo sincronizar saldo en Google Sheets:', err);
      }
    }

    try {
      await updateDoc(doc(db, 'orders', order.id), {
        paidAmount: nextPaid,
        balanceDue: nextBalance,
        nextInstallmentDate: cleanNextDate,
        paymentStatus: settled ? 'verificado' : 'por_verificar',
        paymentMethod,
        notes: nextNotes,
        sheetsSynced,
        updatedAt: serverTimestamp(),
      });
      if (/^PED-\d{4,8}$/.test((order.orderCode || '').trim())) {
        try {
          await updateDoc(doc(db, 'orderTracking', order.orderCode.trim()), {
            paymentPlan: settled ? 'contado' : 'dos_contados',
            nextPaymentDate: cleanNextDate,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Tracking doc may not exist for older legacy orders
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }

    setStatusBanner({
      type: 'success',
      text: settled
        ? `¡Cuenta saldada! ${order.orderCode} (${order.customerName}) ya está 100% pagada y pasó automáticamente a Ventas Cerradas.${
            sheetsSynced ? ' Respaldada en Google Sheets.' : ''
          }`
        : `Abono registrado en ${order.orderCode}. Nuevo saldo pendiente: ${formatCurrency(
            nextBalance,
            storeConfig.currency
          )}.`,
    });
  };

  const handleReturnCancelOrder = async (params: {
    order: Order;
    refundedAmount: number;
    restoreStock: boolean;
    reason: string;
  }) => {
    const { order, refundedAmount, restoreStock, reason } = params;
    const returnTag = `[DEVOLUCIÓN / ANULADO · Abono devuelto: ${formatCurrency(
      refundedAmount,
      storeConfig.currency
    )} · ${reason}${restoreStock ? ' · Stock repuesto' : ''}]`;
    const nextNotes = `${order.notes ? `${order.notes} · ` : ''}${returnTag}`.slice(0, 500);

    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.id), {
      status: 'cancelled',
      balanceDue: 0,
      refundedAmount,
      stockRestored: restoreStock,
      notes: nextNotes,
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (restoreStock) {
      const qtyByProduct = new Map<string, number>();
      for (const item of order.items) {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
      }
      qtyByProduct.forEach((totalQty, productId) => {
        const prod = products.find((p) => p.id === productId);
        if (prod) {
          batch.update(doc(db, 'products', prod.id), {
            stock: Math.max(0, Math.round(prod.stock + totalQty)),
            updatedAt: serverTimestamp(),
          });
        }
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${order.id}`);
    }

    setStatusBanner({
      type: 'success',
      text: `Pedido ${order.orderCode} anulado por devolución (abono devuelto: ${formatCurrency(
        refundedAmount,
        storeConfig.currency
      )}).${restoreStock ? ' El stock fue devuelto al inventario.' : ''}`,
    });
  };

  const handleCreateDirectOrder = async (params: {
    orderId: string;
    orderData: Omit<Order, 'id' | 'createdAt' | 'updatedAt' | 'closedAt'> & {
      closeImmediately: boolean;
    };
  }): Promise<Order> => {
    const { orderId, orderData } = params;
    const { closeImmediately, ...rest } = orderData;
    const isPendingInstallment = closeImmediately && (rest.balanceDue ?? 0) > 0;

    let sheetsSynced = false;
    const draftOrder: Order = {
      id: orderId,
      ...rest,
      closedAt: closeImmediately ? new Date() : null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    if (closeImmediately && !isPendingInstallment && workspaceConfig.spreadsheetId && hasWorkspaceToken) {
      const token = await getToken();
      if (token) {
        await appendSaleToSheet(token, workspaceConfig.spreadsheetId, draftOrder);
        sheetsSynced = true;
      }
    }

    const batch = writeBatch(db);
    const initialShippingStatus: ShippingStatus = closeImmediately ? 'preparando' : 'recibido';
    const cleanFirstDate =
      rest.paymentPlan === 'dos_contados'
        ? (rest.firstInstallmentDate || getLocalDateInputString()).slice(0, 20)
        : '';
    const cleanNextDate = isPendingInstallment
      ? (rest.nextInstallmentDate || addDaysToDateString(cleanFirstDate || getLocalDateInputString(), 15)).slice(0, 20)
      : '';
    const cleanTotal = Math.max(1, Math.round(Number(rest.total) || 1));
    const cleanPaid = Math.max(0, Math.min(cleanTotal, Math.round(Number(rest.paidAmount) || 0)));
    const cleanBalance = Math.max(0, Math.min(cleanTotal, Math.round(Number(rest.balanceDue) || 0)));
    const hasValidOrderCode = /^PED-\d{4,8}$/.test((rest.orderCode || '').trim());

    batch.set(doc(db, 'orders', orderId), {
      ...rest,
      total: cleanTotal,
      paidAmount: cleanPaid,
      balanceDue: cleanBalance,
      subtotal: Math.max(0, Math.round(Number(rest.subtotal) || 0)),
      discount: Math.max(0, Math.round(Number(rest.discount) || 0)),
      shippingCost: Math.max(0, Math.round(Number(rest.shippingCost) || 0)),
      totalCost: Math.max(0, Math.round(Number(rest.totalCost) || 0)),
      netProfit: Math.round(Number(rest.netProfit) || 0),
      notes: (rest.notes || '').slice(0, 500),
      customerAddress: (rest.customerAddress || '').slice(0, 250),
      firstInstallmentDate: cleanFirstDate,
      nextInstallmentDate: cleanNextDate,
      shippingStatus: initialShippingStatus,
      trackingCarrier: '',
      trackingNumber: '',
      trackingUrl: '',
      trackingNote: '',
      sheetsSynced,
      closedAt: closeImmediately ? serverTimestamp() : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (hasValidOrderCode) {
      batch.set(doc(db, 'orderTracking', rest.orderCode.trim()), {
        orderCode: rest.orderCode.trim(),
        shippingStatus: initialShippingStatus,
        carrier: '',
        trackingNumber: '',
        trackingUrl: '',
        destinationCity: (rest.customerAddress || 'Por confirmar').slice(0, 80),
        statusNote: closeImmediately
          ? 'Venta confirmada. Preparando tu pedido para despacho.'
          : 'Pedido recibido. En espera de confirmación y despacho.',
        paymentPlan: rest.paymentPlan || 'contado',
        nextPaymentDate: cleanNextDate,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
    }

    if (closeImmediately) {
      const qtyByProduct = new Map<string, number>();
      for (const item of rest.items) {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
      }
      for (const [productId, totalQty] of qtyByProduct.entries()) {
        const prod = products.find((p) => p.id === productId);
        if (!prod) continue;
        try {
          await updateDoc(doc(db, 'products', prod.id), {
            stock: Math.max(0, Math.round(prod.stock - totalQty)),
            updatedAt: serverTimestamp(),
          });
        } catch (stockErr) {
          console.warn(`No se pudo descontar stock en venta directa (${prod.name}):`, stockErr);
        }
      }
    }

    setStatusBanner({
      type: 'success',
      text: isPendingInstallment
        ? `Venta ${rest.orderCode} registrada en Cuentas por Cobrar (2 Contados): Abono ${formatCurrency(
            rest.paidAmount ?? 0,
            storeConfig.currency
          )} · Saldo pendiente ${formatCurrency(rest.balanceDue ?? 0, storeConfig.currency)}.`
        : closeImmediately
          ? `Venta directa ${rest.orderCode} cerrada y registrada.${
              sheetsSynced ? ' Guardada en Google Sheets.' : ''
            }`
          : `Pedido ${rest.orderCode} guardado en la cola de WhatsApp.`,
    });

    return draftOrder;
  };

  const extractCityFromOrder = (order: Order): string => {
    const addr = (order.customerAddress || '').trim();
    if (!addr) return 'Colombia';
    const match = addr.match(/Municipio\/Ciudad:\s*([^·]+)/i);
    return (match ? match[1] : addr.split('·')[0] || addr).trim().slice(0, 80);
  };

  const inferDefaultCarrierForOrder = (order: Order): string => {
    const normalized = normalizeCarrierDisplay(order.trackingCarrier);
    if (normalized) return normalized;
    const addr = (order.customerAddress || '').toLowerCase();
    if (addr.includes('cali') && !addr.includes('jamund') && !addr.includes('palmira') && !addr.includes('yumbo')) {
      return 'Domiciliario';
    }
    return 'Servientrega';
  };

  const openTrackingModal = (order: Order) => {
    setTrackingOrder(order);
    setTrackStatus(
      order.shippingStatus || (order.status === 'closed' ? 'preparando' : 'recibido')
    );
    setTrackCarrier(inferDefaultCarrierForOrder(order));
    setTrackNumber(order.trackingNumber || '');
    setTrackUrl(order.trackingUrl || '');
    setTrackNote(order.trackingNote || '');
    setTrackReceivedBy(order.receivedByName || '');
  };

  const handleQuickUpdateShippingStep = async (
    order: Order,
    nextStatus: ShippingStatus,
    carrierOverride?: string,
    receivedByOverride?: string
  ) => {
    setQuickUpdatingOrderId(order.id);
    const cleanCarrier = (carrierOverride || inferDefaultCarrierForOrder(order)).trim().slice(0, 60);
    const cleanNumber = (order.trackingNumber || '').trim().slice(0, 80);
    const resolvedUrl = resolveCarrierTrackingUrl(cleanCarrier, order.trackingUrl).slice(0, 300);
    const cleanNote = (order.trackingNote || '').trim().slice(0, 200);
    const cleanReceivedBy = (
      receivedByOverride !== undefined
        ? receivedByOverride
        : (receivedByDrafts[order.id] ?? order.receivedByName ?? '')
    )
      .trim()
      .slice(0, 80);
    const cityFromOrder = extractCityFromOrder(order);
    const hasValidOrderCode = /^PED-\d{4,8}$/.test((order.orderCode || '').trim());

    setShippingCardFeedback((prev) => {
      if (!prev[order.id]) return prev;
      const next = { ...prev };
      delete next[order.id];
      return next;
    });

    const orderPatch = {
      shippingStatus: nextStatus,
      trackingCarrier: cleanCarrier,
      trackingNumber: cleanNumber,
      trackingUrl: resolvedUrl,
      trackingNote: cleanNote,
      receivedByName: cleanReceivedBy,
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), orderPatch);
      if (hasValidOrderCode) {
        batch.set(doc(db, 'orderTracking', order.orderCode.trim()), {
          orderCode: order.orderCode.trim(),
          shippingStatus: nextStatus,
          carrier: cleanCarrier,
          trackingNumber: cleanNumber,
          trackingUrl: resolvedUrl,
          destinationCity: cityFromOrder,
          statusNote: cleanNote,
          receivedByName: cleanReceivedBy,
          paymentPlan: order.paymentPlan || 'contado',
          nextPaymentDate:
            (order.balanceDue ?? 0) > 0 ? (order.nextInstallmentDate || '') : '',
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
      } catch (batchErr) {
        // Fallback: update order directly so a legacy orderTracking document issue never blocks closing delivery
        console.warn(`Batch tracking fallo en ${order.orderCode}, intentando actualizar pedido directo:`, batchErr);
        await updateDoc(doc(db, 'orders', order.id), orderPatch);
      }

      if (nextStatus === 'entregado') {
        setJustDeliveredIds((prev) => ({ ...prev, [order.id]: true }));
      } else {
        setJustDeliveredIds((prev) => {
          if (!prev[order.id]) return prev;
          const next = { ...prev };
          delete next[order.id];
          return next;
        });
      }
      const okMsg =
        nextStatus === 'entregado'
          ? `¡Entrega final cerrada para ${order.orderCode}!${
              cleanReceivedBy ? ` Recibió: ${cleanReceivedBy}.` : ''
            }`
          : `Recorrido de ${order.orderCode} actualizado a: ${SHIPPING_STATUS_LABELS[nextStatus]}${
              cleanReceivedBy ? ` · Recibido por: ${cleanReceivedBy}` : ''
            }.`;
      setShippingCardFeedback((prev) => ({
        ...prev,
        [order.id]: { type: 'success', text: okMsg },
      }));
      setStatusBanner({
        type: 'success',
        text: `${okMsg} (${order.customerName})`,
      });
    } catch (err) {
      console.error(`Error actualizando entrega de ${order.orderCode}:`, err);
      const errMsg = `No se pudo guardar "${SHIPPING_STATUS_LABELS[nextStatus]}" en ${order.orderCode}: ${
        err instanceof Error ? err.message : 'revisa tu conexión o sesión de dueño.'
      }`;
      setShippingCardFeedback((prev) => ({
        ...prev,
        [order.id]: { type: 'error', text: errMsg },
      }));
      setStatusBanner({
        type: 'error',
        text: errMsg,
      });
    } finally {
      setQuickUpdatingOrderId(null);
    }
  };

  const handleCopyCustomerTrackingLink = async (orderCode: string) => {
    try {
      await navigator.clipboard.writeText(buildStoreTrackingUrl(orderCode));
      setCopiedTrackingLinkCode(orderCode);
      setTimeout(() => setCopiedTrackingLinkCode(null), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const persistTrackingModalState = async (statusOverride?: ShippingStatus) => {
    if (!trackingOrder) return;
    const effectiveStatus = statusOverride || trackStatus;
    const cleanCarrier = trackCarrier.trim().slice(0, 60);
    const cleanNumber = trackNumber.trim().slice(0, 80);
    const rawUrl = trackUrl.trim();
    if (rawUrl && !sanitizeHttpsUrl(rawUrl)) {
      setStatusBanner({
        type: 'error',
        text: 'El enlace de rastreo debe empezar por https:// o déjalo vacío para usar el de la transportadora.',
      });
      return;
    }
    const resolvedUrl = resolveCarrierTrackingUrl(cleanCarrier, rawUrl).slice(0, 300);
    const cleanNote = trackNote.trim().slice(0, 200);
    const cleanReceivedBy = trackReceivedBy.trim().slice(0, 80);
    const cityFromOrder = extractCityFromOrder(trackingOrder);
    const hasValidOrderCode = /^PED-\d{4,8}$/.test((trackingOrder.orderCode || '').trim());

    if (statusOverride) {
      setTrackStatus(statusOverride);
    }

    const orderPatch = {
      shippingStatus: effectiveStatus,
      trackingCarrier: cleanCarrier,
      trackingNumber: cleanNumber,
      trackingUrl: resolvedUrl,
      trackingNote: cleanNote,
      receivedByName: cleanReceivedBy,
      updatedAt: serverTimestamp(),
    };

    setSavingTracking(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', trackingOrder.id), orderPatch);
      if (hasValidOrderCode) {
        batch.set(doc(db, 'orderTracking', trackingOrder.orderCode.trim()), {
          orderCode: trackingOrder.orderCode.trim(),
          shippingStatus: effectiveStatus,
          carrier: cleanCarrier,
          trackingNumber: cleanNumber,
          trackingUrl: resolvedUrl,
          destinationCity: cityFromOrder,
          statusNote: cleanNote,
          receivedByName: cleanReceivedBy,
          paymentPlan: trackingOrder.paymentPlan || 'contado',
          nextPaymentDate:
            (trackingOrder.balanceDue ?? 0) > 0 ? (trackingOrder.nextInstallmentDate || '') : '',
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
      } catch (batchErr) {
        console.warn(`Batch modal tracking fallo en ${trackingOrder.orderCode}, intentando actualizar pedido directo:`, batchErr);
        await updateDoc(doc(db, 'orders', trackingOrder.id), orderPatch);
      }
      if (effectiveStatus === 'entregado') {
        setJustDeliveredIds((prev) => ({ ...prev, [trackingOrder.id]: true }));
      }
      setTrackingOrder({
        ...trackingOrder,
        shippingStatus: effectiveStatus,
        trackingCarrier: cleanCarrier,
        trackingNumber: cleanNumber,
        trackingUrl: resolvedUrl,
        trackingNote: cleanNote,
        receivedByName: cleanReceivedBy,
      });
      setStatusBanner({
        type: 'success',
        text: `Recorrido y guía de ${trackingOrder.orderCode} actualizados (${SHIPPING_STATUS_LABELS[effectiveStatus]}${
          cleanReceivedBy ? ` · Recibido por: ${cleanReceivedBy}` : ''
        }).`,
      });
    } catch (err) {
      console.error(`Error guardando recorrido de ${trackingOrder.orderCode}:`, err);
      setStatusBanner({
        type: 'error',
        text: `No se pudo guardar el recorrido de ${trackingOrder.orderCode}: ${
          err instanceof Error ? err.message : 'verifica tu sesión e inténtalo de nuevo.'
        }`,
      });
    } finally {
      setSavingTracking(false);
    }
  };

  const handleSaveOrderTracking = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistTrackingModalState();
  };

  const handleConfirmFinalDeliveryNow = async () => {
    await persistTrackingModalState('entregado');
  };

  const handleUpdateInstallmentDueDate = async (order: Order, nextDate: string) => {
    const cleanDate = nextDate.trim().slice(0, 20);
    if (!cleanDate) return;
    setSavingInstallmentDateId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        nextInstallmentDate: cleanDate,
        installmentReminderSentDate: '',
        updatedAt: serverTimestamp(),
      });
      try {
        await updateDoc(doc(db, 'orderTracking', order.orderCode), {
          paymentPlan: 'dos_contados',
          nextPaymentDate: cleanDate,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if tracking doc does not exist yet
      }
      setStatusBanner({
        type: 'success',
        text: `Fecha del próximo pago para ${order.orderCode} (${order.customerName}) actualizada al ${formatIsoDateFriendly(
          cleanDate
        )}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setSavingInstallmentDateId(null);
    }
  };

  const handleSendManualInstallmentGmail = async (order: Order) => {
    if (!order.customerEmail) return;
    setSendingReminderOrderId(order.id);
    try {
      const token = await getToken();
      if (!token) {
        onReconnectGoogle();
        return;
      }
      const todayStr = getLocalDateInputString();
      await sendInstallmentReminderEmail({
        accessToken: token,
        toEmail: order.customerEmail,
        storeName: storeConfig.storeName,
        order,
        currency: storeConfig.currency,
        trackingUrl: buildStoreTrackingUrl(order.orderCode),
      });
      await updateDoc(doc(db, 'orders', order.id), {
        installmentReminderSentDate: todayStr,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text: `Recordatorio de 2da cuota enviado por Gmail a ${order.customerEmail}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo enviar el recordatorio por Gmail: ${err.message}`
            : 'No se pudo enviar el recordatorio por Gmail.',
      });
    } finally {
      setSendingReminderOrderId(null);
    }
  };

  const handleSendOfferToSubscribersByGmail = async () => {
    const cleanTitle = offerTitleDraft.trim();
    const cleanMessage = offerMessageDraft.trim();
    if (!cleanTitle || !cleanMessage) {
      setStatusBanner({
        type: 'error',
        text: 'Escribe un título y un mensaje para la oferta antes de enviarla.',
      });
      return;
    }
    const recipients = registeredCustomers.filter((c) => Boolean(c.email));
    if (recipients.length === 0) {
      setStatusBanner({
        type: 'error',
        text: 'Ninguno de los clientes registrados tiene correo electrónico guardado aún (puedes notificarles por WhatsApp 1 a 1 abajo).',
      });
      return;
    }

    setSendingOfferBatch(true);
    try {
      const token = await getToken();
      if (!token) {
        onReconnectGoogle();
        return;
      }
      const storeUrl = `${getPublicAppOrigin()}/?catalogo`;
      let sent = 0;
      for (const customer of recipients) {
        try {
          await sendCustomerOfferEmail({
            accessToken: token,
            toEmail: customer.email,
            customerName: customer.name,
            storeName: storeConfig.storeName,
            offerTitle: cleanTitle,
            offerMessage: cleanMessage,
            storeUrl,
          });
          sent += 1;
        } catch {
          // Continue sending to the rest of recipients
        }
      }
      setStatusBanner({
        type: 'success',
        text: `Oferta "${cleanTitle}" enviada por Gmail a ${sent} de ${recipients.length} clientes con correo.`,
      });
    } finally {
      setSendingOfferBatch(false);
    }
  };

  const syncCombosRegularPriceForProduct = async (productId: string, nextPrice: number) => {
    const affected = combos.filter((c) => Array.isArray(c.productIds) && c.productIds.includes(productId));
    for (const combo of affected) {
      const idA = combo.productIds[0];
      const idB = combo.productIds[1];
      const priceA =
        idA === productId ? nextPrice : (products.find((p) => p.id === idA)?.price ?? 0);
      const priceB =
        idB === productId ? nextPrice : (products.find((p) => p.id === idB)?.price ?? 0);
      const newRegularPrice = Math.max(1, Math.round(priceA + priceB));
      if (newRegularPrice !== combo.regularPrice) {
        try {
          await updateDoc(doc(db, 'combos', combo.id), {
            regularPrice: newRegularPrice,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          console.warn(`No se pudo actualizar regularPrice del combo ${combo.title}:`, err);
        }
      }
    }
  };

  const handleSaveProduct = async (
    prod: Omit<Product, 'createdAt' | 'updatedAt'>,
    isNew: boolean
  ) => {
    const path = `products/${prod.id}`;
    const safeVariantMode = prod.variantMode === 'color' ? 'color' : 'nombre';
    const safeVariants = (prod.variants || [])
      .map((v, idx) => ({
        id: (v.id || `var_${idx + 1}`).slice(0, 40),
        label: (v.label || '').trim().slice(0, 40),
        ...(safeVariantMode === 'color' && v.colorHex ? { colorHex: v.colorHex.slice(0, 12) } : {}),
      }))
      .filter((v) => v.label.length > 0)
      .slice(0, 6);

    try {
      if (isNew) {
        await setDoc(doc(db, 'products', prod.id), {
          sku: prod.sku,
          name: prod.name,
          category: prod.category,
          gender: prod.gender || 'Unisex',
          subtitle: prod.subtitle,
          description: prod.description,
          occasionTag: (prod.occasionTag || '').trim().slice(0, 50),
          isBestSeller: Boolean(prod.isBestSeller),
          variantMode: safeVariantMode,
          variants: safeVariants,
          price: prod.price,
          compareAtPrice: prod.compareAtPrice || 0,
          promoActive: Boolean(prod.promoActive),
          promoTrigger: prod.promoTrigger || '',
          cost: prod.cost,
          stock: prod.stock,
          minStock: prod.minStock,
          imageUrl: prod.imageUrl,
          driveFileId: prod.driveFileId,
          galleryUrls: prod.galleryUrls || [],
          active: prod.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const updatePayload = {
          sku: prod.sku,
          name: prod.name,
          category: prod.category,
          gender: prod.gender || 'Unisex',
          subtitle: prod.subtitle,
          description: prod.description,
          occasionTag: (prod.occasionTag || '').trim().slice(0, 50),
          isBestSeller: Boolean(prod.isBestSeller),
          variantMode: safeVariantMode,
          variants: safeVariants,
          price: prod.price,
          compareAtPrice: prod.compareAtPrice || 0,
          promoActive: Boolean(prod.promoActive),
          promoTrigger: prod.promoTrigger || '',
          cost: prod.cost,
          stock: prod.stock,
          minStock: prod.minStock,
          imageUrl: prod.imageUrl,
          driveFileId: prod.driveFileId,
          galleryUrls: prod.galleryUrls || [],
          active: prod.active,
          updatedAt: serverTimestamp(),
        };
        try {
          await updateDoc(doc(db, 'products', prod.id), updatePayload);
        } catch {
          // Fallback for legacy product documents that had extra keys or missing createdAt
          const existingProd = products.find((p) => p.id === prod.id);
          await setDoc(doc(db, 'products', prod.id), {
            ...updatePayload,
            createdAt: existingProd?.createdAt || serverTimestamp(),
          });
        }
        await syncCombosRegularPriceForProduct(prod.id, prod.price);
        setPromoDrafts((prev) => {
          if (!(prod.id in prev)) return prev;
          const next = { ...prev };
          delete next[prod.id];
          return next;
        });
      }
      setStatusBanner({
        type: 'success',
        text: isNew
          ? `Producto "${prod.name}" agregado al catálogo.`
          : `Precio y datos de "${prod.name}" actualizados en Inventario, Catálogo, Combos y Marketing (las ventas anteriores conservan su precio original).`,
      });
    } catch (err) {
      handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  };

  const handleQuickSaveProductPricing = async (product: Product) => {
    const parsedPrice = Math.round(
      parseMoneyInput(priceDraftValue || String(product.price), storeConfig.currency)
    );
    const parsedCost = Math.max(
      0,
      Math.round(parseMoneyInput(costDraftValue || String(product.cost), storeConfig.currency))
    );
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setStatusBanner({
        type: 'error',
        text: 'Ingresa un valor al público válido mayor a 0.',
      });
      return;
    }

    setSavingPriceId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        price: parsedPrice,
        cost: parsedCost,
        updatedAt: serverTimestamp(),
      });
      await syncCombosRegularPriceForProduct(product.id, parsedPrice);
      setPromoDrafts((prev) => {
        if (!(product.id in prev)) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      setEditingPriceId(null);
      setStatusBanner({
        type: 'success',
        text: `Precio de "${product.name}" actualizado (${formatCurrency(
          parsedPrice,
          storeConfig.currency
        )}) en Catálogo, Combos y Marketing sin alterar pedidos ni contabilidad anteriores.`,
      });
    } catch (err) {
      console.error(`Error actualizando precio de ${product.name}:`, err);
      setStatusBanner({
        type: 'error',
        text: `No se pudo actualizar el precio de "${product.name}": ${
          err instanceof Error ? err.message : 'verifica tu sesión de dueño.'
        }`,
      });
    } finally {
      setSavingPriceId(null);
    }
  };

  const handleQuickStockDelta = async (product: Product, delta: number) => {
    const nextStock = Math.max(0, Math.round(product.stock + delta));
    const path = `products/${product.id}`;
    try {
      await updateDoc(doc(db, 'products', product.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleQuickToggleActive = async (product: Product) => {
    if (savingActiveId === product.id) return;
    const nextActive = product.active === false;
    setSavingActiveId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text: nextActive
          ? `"${product.name}" activado: vuelve a aparecer en tu catálogo.`
          : `"${product.name}" oculto del catálogo (se conserva intacto en tu inventario).`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSavingActiveId(null);
    }
  };

  const handleHideAllOutOfStock = async () => {
    const outOfStockActive = products.filter((p) => p.stock <= 0 && p.active !== false);
    if (outOfStockActive.length === 0 || hidingOutOfStockBulk) return;
    setHidingOutOfStockBulk(true);
    try {
      const batch = writeBatch(db);
      outOfStockActive.forEach((p) => {
        batch.update(doc(db, 'products', p.id), {
          active: false,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setStatusBanner({
        type: 'success',
        text: `Se ocultaron ${outOfStockActive.length} producto(s) agotados del catálogo sin eliminarlos.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'products');
    } finally {
      setHidingOutOfStockBulk(false);
    }
  };

  const starterIds = useMemo(
    () => new Set(STARTER_PRODUCTS.map((item) => item.id)),
    []
  );

  const sampleProductsInDb = useMemo(
    () => products.filter((p) => starterIds.has(p.id)),
    [products, starterIds]
  );

  const handleCopyCatalogLink = async () => {
    if (!customerCatalogUrl) return;
    try {
      await navigator.clipboard.writeText(customerCatalogUrl);
      setCopiedCatalogLink(true);
      setTimeout(() => setCopiedCatalogLink(false), 2500);
    } catch {
      setStatusBanner({
        type: 'success',
        text: `Copia el enlace del Catálogo para tus clientes: ${customerCatalogUrl}`,
      });
    }
  };

  const handleCopyMainLink = async () => {
    if (!ownerMainUrl) return;
    try {
      await navigator.clipboard.writeText(ownerMainUrl);
      setCopiedMainLink(true);
      setTimeout(() => setCopiedMainLink(false), 2500);
    } catch {
      setStatusBanner({
        type: 'success',
        text: `Copia el enlace de tu Página Principal (Dueño): ${ownerMainUrl}`,
      });
    }
  };

  const handleRemoveStarterSamples = () => {
    if (sampleProductsInDb.length === 0) return;
    setConfirmState({
      title: 'Quitar productos de muestra',
      description:
        'Se eliminarán los productos de demostración del catálogo para que solo queden tus perfumes y accesorios reales.',
      details: sampleProductsInDb.map((p) => `• ${p.name}`),
      confirmLabel: 'Quitar muestra',
      destructive: true,
      action: async () => {
        const batch = writeBatch(db);
        sampleProductsInDb.forEach((p) => {
          batch.delete(doc(db, 'products', p.id));
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'products');
        }
        setStatusBanner({
          type: 'success',
          text: 'Productos de muestra eliminados. Ya puedes agregar tus perfumes y accesorios reales.',
        });
      },
    });
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(expAmount);
    if (!expDesc.trim() || !numericAmount || numericAmount <= 0) return;
    setSavingExpense(true);
    const id = sanitizeId('exp');
    try {
      await setDoc(doc(db, 'expenses', id), {
        description: expDesc.trim().slice(0, 200),
        category: expCategory,
        amount: numericAmount,
        date: expDate,
        paymentMethod: expPayment,
        sheetsSynced: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExpDesc('');
      setExpAmount('');
      setStatusBanner({ type: 'success', text: 'Gasto registrado en contabilidad.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleRemoveTestSale = async () => {
    if (loadingTestSale || !hasTestSale) return;
    setLoadingTestSale(true);
    const testOrderId = 'ord_ejemplo_lirios';
    try {
      await deleteDoc(doc(db, 'orders', testOrderId));
      setStatusBanner({
        type: 'success',
        text: 'Ejemplo de prueba retirado de la contabilidad.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `orders/${testOrderId}`);
    } finally {
      setLoadingTestSale(false);
    }
  };

  const sanitizeGiftPaperImageUrl = (raw?: string): string => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('data:') || lower.startsWith('javascript:') || lower.startsWith('blob:')) {
      return '';
    }
    if (trimmed.startsWith('/')) {
      return trimmed.slice(0, 1000);
    }
    const normalized = lower.startsWith('http://') ? `https://${trimmed.slice(7)}` : trimmed;
    const safe = sanitizeHttpsUrl(normalized);
    return safe ? safe.slice(0, 1000) : '';
  };

  const handleUploadGiftPaperPhoto = async (target: number | 'draft', file: File) => {
    setPaperPhotoError(null);
    const token = await getToken();
    if (!token) {
      setPaperPhotoError(
        'Conecta Google Workspace (botón superior o Integraciones) marcando "Seleccionar todo" para subir fotos desde tu dispositivo, o pega un enlace https://.'
      );
      onReconnectGoogle();
      return;
    }

    setUploadingPaperIndex(target);
    try {
      let folderId = workspaceConfig.driveFolderId;
      if (!folderId) {
        const folder = await ensureDriveFolder(token);
        folderId = folder.id;
        await setDoc(doc(db, 'ownerConfig', 'workspace'), {
          ...workspaceConfig,
          driveFolderId: folder.id,
          driveFolderName: folder.name,
          ownerEmail: user.email || '',
          authorizedEmails: workspaceConfig.authorizedEmails || [],
          updatedAt: serverTimestamp(),
        });
      }

      const uploaded = await uploadImageToDrive(token, file, folderId);
      if (target === 'draft') {
        setGiftPaperImageDraft(uploaded.imageUrl);
      } else {
        setFormGiftPaperImages((prev) => {
          const next = Array.from({ length: formGiftPaperOptions.length }, (_, i) => prev[i] || '');
          next[target] = uploaded.imageUrl;
          return next;
        });
      }
      setStatusBanner({
        type: 'success',
        text: 'Foto subida al modelo de papel. Haz clic en "Guardar Opciones" para mostrarla a tus clientes.',
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo subir la foto del papel a Google Drive.';
      if (
        msg.includes('Faltan permisos') ||
        msg.includes('expiró') ||
        msg.toLowerCase().includes('insufficient')
      ) {
        onInvalidateWorkspaceToken?.();
      }
      setPaperPhotoError(msg);
    } finally {
      setUploadingPaperIndex(null);
    }
  };

  const handleOpenPaperDrivePicker = async (target: number | 'draft') => {
    if (paperDrivePickerIdx === target) {
      setPaperDrivePickerIdx(null);
      return;
    }
    setPaperPhotoError(null);
    const token = await getToken();
    if (!token) {
      setPaperPhotoError(
        'Conecta Google Workspace para elegir fotos guardadas en tu carpeta de Google Drive.'
      );
      onReconnectGoogle();
      return;
    }
    setPaperDrivePickerIdx(target);
    setLoadingPaperDrive(true);
    try {
      const files = await listDriveImages(token);
      setPaperDriveImages(files);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudieron listar tus fotos de Google Drive.';
      setPaperPhotoError(msg);
      setPaperDrivePickerIdx(null);
    } finally {
      setLoadingPaperDrive(false);
    }
  };

  const buildSafePublicStorePayload = (
    deliveryFeeValue: number,
    overrides?: Partial<{
      caliFreeDelivery: boolean;
      nationalFreeShippingEnabled: boolean;
      nationalFreeShippingMinAmount: number;
      choiceSectionEnabled: boolean;
      choiceSectionTitle: string;
      featuredProductIds: string[];
      combosEnabled: boolean;
      combosTitle: string;
      cartShippingBarEnabled: boolean;
      occasionTagsEnabled: boolean;
      bestSellersEnabled: boolean;
      giftOptionEnabled: boolean;
      giftWrapFee: number;
      giftOptionLabel: string;
      giftPaperEnabled: boolean;
      giftPaperOptions: string[];
      giftPaperImages: string[];
      autoHideOutOfStock: boolean;
      seasonCampaignEnabled: boolean;
      seasonName: string;
      seasonTheme: SeasonTheme;
      seasonBannerText: string;
      seasonBadgeText: string;
      checkoutMode: CheckoutMode;
      pseEnabled: boolean;
      psePaymentUrl: string;
      pseWompiPublicKey: string;
      breBEnabled: boolean;
      breBKey: string;
      breBHolderName: string;
      breBEntity: string;
      nequiEnabled: boolean;
      hideAccountNumbersFromCustomer: boolean;
    }>
  ) => {
    const cleanPhone = cleanWhatsappPhone(formWhatsapp || storeConfig.whatsappPhone || '');
    const safePhone = cleanPhone.length >= 6 ? cleanPhone.slice(0, 25) : '573001234567';
    const safeName = (
      formStoreName.trim() ||
      storeConfig.storeName ||
      'Lirios · Fragancia & Accesorios'
    ).slice(0, 80);
    const safeCurrency = (formCurrency || storeConfig.currency || 'COP').slice(0, 10);
    const safeTagline = (formTagline || storeConfig.tagline || '').trim().slice(0, 180);

    const parsedNatMin = Math.max(
      0,
      Math.min(
        5000000,
        Math.round(
          overrides?.nationalFreeShippingMinAmount ??
            parseMoneyInput(
              formNatFreeMin || String(storeConfig.nationalFreeShippingMinAmount ?? 200000),
              safeCurrency
            )
        )
      )
    );

    const parsedGiftFee = Math.max(
      0,
      Math.min(
        500000,
        Math.round(
          overrides?.giftWrapFee ??
            parseMoneyInput(formGiftWrapFee || String(storeConfig.giftWrapFee ?? 0), safeCurrency)
        )
      )
    );

    const featured = (overrides?.featuredProductIds ?? formFeaturedIds)
      .filter((x) => typeof x === 'string' && x.trim().length > 0)
      .slice(0, 3);

    const rawPaperOptions = overrides?.giftPaperOptions ?? formGiftPaperOptions;
    const rawPaperImages = overrides?.giftPaperImages ?? formGiftPaperImages;
    const pairedPaperItems = rawPaperOptions
      .map((label, idx) => ({
        label: label.trim().slice(0, 50),
        imageUrl: sanitizeGiftPaperImageUrl(rawPaperImages[idx] || ''),
      }))
      .filter((item) => item.label.length > 0)
      .slice(0, 6);
    const safePaperOptions = pairedPaperItems.map((item) => item.label);
    const safePaperImages = pairedPaperItems.map((item) => item.imageUrl);

    const rawPseUrl = (overrides?.psePaymentUrl ?? formPsePaymentUrl).trim();
    const safePseUrl = rawPseUrl ? sanitizeHttpsUrl(rawPseUrl).slice(0, 300) : '';

    const rawWompiKey = (overrides?.pseWompiPublicKey ?? formPseWompiPublicKey).trim();
    const safeWompiKey =
      rawWompiKey && isValidWompiPublicKey(rawWompiKey) ? rawWompiKey.slice(0, 80) : '';

    const themeCandidate = overrides?.seasonTheme ?? formSeasonTheme;
    const safeSeasonTheme: SeasonTheme =
      themeCandidate === 'navidad' ||
      themeCandidate === 'boutique' ||
      themeCandidate === 'san_valentin' ||
      themeCandidate === 'madres' ||
      themeCandidate === 'dorado'
        ? themeCandidate
        : 'navidad';

    return {
      storeName: safeName,
      whatsappPhone: safePhone,
      currency: safeCurrency,
      tagline: safeTagline,
      caliDeliveryFee: Math.max(0, Math.min(1000000, Math.round(deliveryFeeValue))),
      caliFreeDelivery: overrides?.caliFreeDelivery ?? formCaliFreeDelivery,
      nationalFreeShippingEnabled:
        overrides?.nationalFreeShippingEnabled ?? formNatFreeEnabled,
      nationalFreeShippingMinAmount: parsedNatMin,
      choiceSectionEnabled: overrides?.choiceSectionEnabled ?? formChoiceEnabled,
      choiceSectionTitle: (
        overrides?.choiceSectionTitle ??
        formChoiceTitle ??
        'Los 3 elegidos para decidir sin dudas'
      )
        .trim()
        .slice(0, 80),
      featuredProductIds: featured,
      combosEnabled: overrides?.combosEnabled ?? formCombosEnabled,
      combosTitle: (
        overrides?.combosTitle ??
        formCombosTitle ??
        'Combos Especiales · Ahorra al combinar'
      )
        .trim()
        .slice(0, 80),
      cartShippingBarEnabled:
        overrides?.cartShippingBarEnabled ?? formCartShippingBarEnabled,
      occasionTagsEnabled: overrides?.occasionTagsEnabled ?? formOccasionTagsEnabled,
      bestSellersEnabled: overrides?.bestSellersEnabled ?? formBestSellersEnabled,
      giftOptionEnabled: overrides?.giftOptionEnabled ?? formGiftOptionEnabled,
      giftWrapFee: parsedGiftFee,
      giftOptionLabel: (
        overrides?.giftOptionLabel ??
        formGiftOptionLabel ??
        'Empaque de regalo con tarjeta dedicatoria'
      )
        .trim()
        .slice(0, 80),
      giftPaperEnabled: overrides?.giftPaperEnabled ?? formGiftPaperEnabled,
      giftPaperOptions: safePaperOptions,
      giftPaperImages: safePaperImages,
      autoHideOutOfStock: overrides?.autoHideOutOfStock ?? formAutoHideOutOfStock,
      seasonCampaignEnabled: overrides?.seasonCampaignEnabled ?? formSeasonEnabled,
      seasonName: (overrides?.seasonName ?? formSeasonName ?? '').trim().slice(0, 60),
      seasonTheme: safeSeasonTheme,
      seasonBadgeText: (overrides?.seasonBadgeText ?? formSeasonBadgeText ?? '')
        .trim()
        .slice(0, 50),
      seasonBannerText: (overrides?.seasonBannerText ?? formSeasonBannerText ?? '')
        .trim()
        .slice(0, 180),
      checkoutMode: overrides?.checkoutMode ?? formCheckoutMode,
      pseEnabled: overrides?.pseEnabled ?? formPseEnabled,
      psePaymentUrl: safePseUrl,
      pseWompiPublicKey: safeWompiKey,
      breBEnabled: overrides?.breBEnabled ?? formBreBEnabled,
      breBKey:
        (overrides?.hideAccountNumbersFromCustomer ?? formHideAccountNumbers)
          ? ''
          : (overrides?.breBKey ?? (formPrivateBreBNequiKey || formBreBKey)).trim().slice(0, 80),
      breBHolderName: (overrides?.breBHolderName ?? formBreBHolderName).trim().slice(0, 80),
      breBEntity: (overrides?.breBEntity ?? formBreBEntity).trim().slice(0, 80),
      nequiEnabled: overrides?.nequiEnabled ?? formNequiEnabled,
      hideAccountNumbersFromCustomer:
        overrides?.hideAccountNumbersFromCustomer ?? formHideAccountNumbers,
      updatedAt: serverTimestamp(),
    };
  };

  const handleSaveMarketingConfig = async (
    successText: string,
    overrides?: Parameters<typeof buildSafePublicStorePayload>[1]
  ) => {
    const candidateKey = (overrides?.pseWompiPublicKey ?? formPseWompiPublicKey).trim();
    if (candidateKey) {
      if (candidateKey.startsWith('prv_') || candidateKey.startsWith('sk_')) {
        setStatusBanner({
          type: 'error',
          text: 'Por tu seguridad, NUNCA pegues una llave privada (prv_ o sk_). Usa únicamente tu Llave Pública (pub_prod_... o pub_test_...).',
        });
        return;
      }
      if (!isValidWompiPublicKey(candidateKey)) {
        setStatusBanner({
          type: 'error',
          text: 'La Llave Pública de Wompi debe comenzar con "pub_prod_" o "pub_test_".',
        });
        return;
      }
    }

    const candidateUrl = (overrides?.psePaymentUrl ?? formPsePaymentUrl).trim();
    if (candidateUrl && !sanitizeHttpsUrl(candidateUrl)) {
      setStatusBanner({
        type: 'error',
        text: 'El enlace de pago PSE debe iniciar con https:// (ej. https://checkout.wompi.co/...).',
      });
      return;
    }

    setSavingMarketing(true);
    try {
      const fee = parseMoneyInput(
        formCaliDeliveryFee || String(storeConfig.caliDeliveryFee ?? 10000),
        formCurrency || storeConfig.currency
      );
      await setDoc(doc(db, 'publicConfig', 'store'), buildSafePublicStorePayload(fee, overrides));
      setStatusBanner({ type: 'success', text: successText });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo guardar la configuración: ${err.message}`
            : 'No se pudo guardar la configuración.',
      });
    } finally {
      setSavingMarketing(false);
    }
  };

  const handleQuickGenderUpdate = async (product: Product, nextGender: ProductGender) => {
    if (savingGenderId === product.id) return;
    setSavingGenderId(product.id);
    try {
      try {
        await updateDoc(doc(db, 'products', product.id), {
          gender: nextGender,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Fallback for older documents missing default fields or containing legacy fields
        const safeGallery = (product.galleryUrls || [])
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          .map((u) => u.trim().slice(0, 1000))
          .slice(0, 8);
        const safeVariantMode = product.variantMode === 'color' ? 'color' : 'nombre';
        const safeVariants = (product.variants || []).slice(0, 6);
        await setDoc(doc(db, 'products', product.id), {
          sku: (product.sku || `LIR-${product.id.slice(-4).toUpperCase()}`).slice(0, 40),
          name: (product.name || 'Producto').slice(0, 120),
          category: product.category === 'Accesorios' ? 'Accesorios' : 'Perfumes',
          gender: nextGender,
          subtitle: (product.subtitle || '').slice(0, 120),
          description: (product.description || '').slice(0, 600),
          occasionTag: (product.occasionTag || '').trim().slice(0, 50),
          isBestSeller: Boolean(product.isBestSeller),
          variantMode: safeVariantMode,
          variants: safeVariants,
          price: Math.max(1, Number(product.price) || 1),
          compareAtPrice: Math.max(0, Number(product.compareAtPrice) || 0),
          promoActive: Boolean(product.promoActive),
          promoTrigger: (product.promoTrigger || '').slice(0, 60),
          cost: Math.max(0, Number(product.cost) || 0),
          stock: Math.max(0, Math.round(Number(product.stock) || 0)),
          minStock: Math.max(0, Math.round(Number(product.minStock) || 0)),
          imageUrl: (product.imageUrl || safeGallery[0] || '').slice(0, 1000),
          driveFileId: (product.driveFileId || '').slice(0, 200),
          galleryUrls: safeGallery,
          active: product.active !== false,
          createdAt: product.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setStatusBanner({
        type: 'success',
        text: `"${product.name}" clasificado para: ${nextGender}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo cambiar "${product.name}" a ${nextGender}: ${err.message}`
            : `No se pudo cambiar "${product.name}" a ${nextGender}.`,
      });
    } finally {
      setSavingGenderId(null);
    }
  };

  const handleQuickToggleBestSeller = async (product: Product) => {
    if (savingBestSellerId === product.id) return;
    const nextVal = !product.isBestSeller;
    setSavingBestSellerId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isBestSeller: nextVal,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text: nextVal
          ? `"${product.name}" marcado como Más Vendido.`
          : `"${product.name}" retirado de Más Vendidos.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSavingBestSellerId(null);
    }
  };

  const handleQuickSaveOccasion = async (product: Product, explicitTag?: string) => {
    if (savingOccasionId === product.id) return;
    const rawVal = explicitTag !== undefined ? explicitTag : (occasionDrafts[product.id] ?? product.occasionTag ?? '');
    const cleanTag = rawVal.trim().slice(0, 50);
    setSavingOccasionId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        occasionTag: cleanTag,
        updatedAt: serverTimestamp(),
      });
      setOccasionDrafts((prev) => ({ ...prev, [product.id]: cleanTag }));
      setStatusBanner({
        type: 'success',
        text: cleanTag
          ? `Ocasión "${cleanTag}" guardada en "${product.name}".`
          : `Etiqueta de ocasión quitada de "${product.name}".`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setSavingOccasionId(null);
    }
  };

  const handleSaveProductPromo = async (product: Product) => {
    const draft = promoDrafts[product.id];
    const nextPromoActive = draft ? draft.promoActive : Boolean(product.promoActive);
    const nextPrice = Math.max(
      1,
      Math.round(Number(draft ? draft.price : product.price) || product.price)
    );
    const nextCompareAt = nextPromoActive
      ? Math.max(
          0,
          Math.round(Number(draft ? draft.compareAtPrice : product.compareAtPrice) || 0)
        )
      : 0;
    const nextTrigger = nextPromoActive
      ? (draft ? draft.promoTrigger : product.promoTrigger || '').trim().slice(0, 60)
      : '';

    setSavingPromoId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        price: nextPrice,
        compareAtPrice: nextCompareAt,
        promoActive: nextPromoActive,
        promoTrigger: nextTrigger,
        updatedAt: serverTimestamp(),
      });
      await syncCombosRegularPriceForProduct(product.id, nextPrice);
      setPromoDrafts((prev) => {
        if (!(product.id in prev)) return prev;
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      setStatusBanner({
        type: 'success',
        text: nextPromoActive
          ? `Oferta guardada en "${product.name}" (${formatCurrency(
              nextPrice,
              storeConfig.currency
            )}).`
          : `Oferta desactivada en "${product.name}". Precio actualizado a ${formatCurrency(
              nextPrice,
              storeConfig.currency
            )} sin alterar pedidos ya recibidos ni contabilidad.`,
      });
    } catch (err) {
      console.error(`Error guardando oferta de ${product.name}:`, err);
      setStatusBanner({
        type: 'error',
        text: `No se pudo guardar la oferta de "${product.name}": ${
          err instanceof Error ? err.message : 'verifica tu sesión de dueño.'
        }`,
      });
    } finally {
      setSavingPromoId(null);
    }
  };

  const comboProdA = useMemo(
    () => products.find((p) => p.id === comboProdAId) || products[0] || null,
    [products, comboProdAId]
  );
  const comboProdB = useMemo(
    () =>
      products.find((p) => p.id === comboProdBId) ||
      products.find((p) => p.id !== comboProdA?.id) ||
      products[0] ||
      null,
    [products, comboProdBId, comboProdA]
  );

  const comboCalc = useMemo(() => {
    const regularPrice = (comboProdA?.price || 0) + (comboProdB?.price || 0);
    const combinedCost = (comboProdA?.cost || 0) + (comboProdB?.cost || 0);
    const parsedPrice = Math.max(
      0,
      Math.round(parseMoneyInput(comboPriceInput || '0', formCurrency || storeConfig.currency))
    );
    const effectivePrice = parsedPrice > 0 ? parsedPrice : regularPrice;
    const savings = Math.max(0, regularPrice - effectivePrice);
    const discountPct =
      regularPrice > 0 ? Math.max(0, Math.round((savings / regularPrice) * 100)) : 0;
    const netProfit = effectivePrice - combinedCost;
    const marginPct =
      effectivePrice > 0 ? Math.round((netProfit / effectivePrice) * 100) : 0;
    return {
      regularPrice,
      combinedCost,
      effectivePrice,
      savings,
      discountPct,
      netProfit,
      marginPct,
    };
  }, [comboProdA, comboProdB, comboPriceInput, formCurrency, storeConfig.currency]);

  const applyComboPresetSelection = (nextType: ComboType) => {
    setComboType(nextType);
    if (products.length === 0) return;
    const perfumes = products.filter((p) => p.category === 'Perfumes');
    const accesorios = products.filter((p) => p.category === 'Accesorios');
    let nextA = comboProdA;
    let nextB = comboProdB;
    if (nextType === 'locion_accesorio') {
      nextA = perfumes[0] || products[0];
      nextB = accesorios[0] || products.find((p) => p.id !== nextA?.id) || products[0];
    } else if (nextType === 'dos_lociones') {
      nextA = perfumes[0] || products[0];
      nextB = perfumes[1] || products.find((p) => p.id !== nextA?.id) || products[0];
    }
    if (nextA && nextB) {
      setComboProdAId(nextA.id);
      setComboProdBId(nextB.id);
      const reg = (nextA.price || 0) + (nextB.price || 0);
      const pct = Math.max(0, Math.min(80, Number(comboDiscountPct) || 12));
      const nextPrice = Math.max(1000, Math.round((reg * (1 - pct / 100)) / 1000) * 1000);
      setComboPriceInput(String(nextPrice));
    }
  };

  const recalculateComboFromProducts = (idA: string, idB: string, pctStr: string) => {
    const pA = products.find((p) => p.id === idA);
    const pB = products.find((p) => p.id === idB);
    if (!pA || !pB) return;
    const reg = (pA.price || 0) + (pB.price || 0);
    const pct = Math.max(0, Math.min(80, Number(pctStr) || 0));
    const nextPrice = Math.max(1000, Math.round((reg * (1 - pct / 100)) / 1000) * 1000);
    setComboPriceInput(String(nextPrice));
  };

  const handleResetComboBuilder = () => {
    setComboEditingId(null);
    setComboTitle('');
    setComboSubtitle('Combinación curada con ahorro especial para regalo o uso diario.');
    setComboDiscountPct('12');
    setComboActive(true);
    applyComboPresetSelection('locion_accesorio');
  };

  const handleEditCombo = (combo: Combo) => {
    setComboEditingId(combo.id);
    setComboType(combo.comboType);
    setComboTitle(combo.title);
    setComboSubtitle(combo.subtitle || '');
    const idA = combo.productIds[0] || '';
    const idB = combo.productIds[1] || '';
    if (idA) setComboProdAId(idA);
    if (idB) setComboProdBId(idB);
    setComboPriceInput(String(combo.comboPrice));
    const pct =
      combo.regularPrice > 0
        ? Math.max(0, Math.round(((combo.regularPrice - combo.comboPrice) / combo.regularPrice) * 100))
        : 0;
    setComboDiscountPct(String(pct));
    setComboActive(combo.active);
  };

  const handleSaveCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comboProdA || !comboProdB) {
      setStatusBanner({
        type: 'error',
        text: 'Primero debes tener al menos un producto en tu inventario para armar un combo.',
      });
      return;
    }
    const autoTitle = `${comboProdA.name} + ${comboProdB.name}`.slice(0, 120);
    const safeTitle = (comboTitle.trim() || autoTitle).slice(0, 120);
    const safeSubtitle = comboSubtitle.trim().slice(0, 180);
    const regularPrice = Math.max(1, Math.round((comboProdA.price || 0) + (comboProdB.price || 0)));
    const parsedComboPrice = Math.max(
      1,
      Math.round(parseMoneyInput(comboPriceInput || String(regularPrice), formCurrency || storeConfig.currency))
    );

    setSavingCombo(true);
    const targetId = comboEditingId || sanitizeId('combo');
    try {
      if (comboEditingId) {
        await updateDoc(doc(db, 'combos', targetId), {
          title: safeTitle,
          subtitle: safeSubtitle,
          comboType,
          productIds: [comboProdA.id, comboProdB.id],
          regularPrice,
          comboPrice: parsedComboPrice,
          active: comboActive,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'combos', targetId), {
          title: safeTitle,
          subtitle: safeSubtitle,
          comboType,
          productIds: [comboProdA.id, comboProdB.id],
          regularPrice,
          comboPrice: parsedComboPrice,
          active: comboActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Automatically enable combos section on first created combo if still disabled
      if (!formCombosEnabled && !comboEditingId) {
        setFormCombosEnabled(true);
        const fee = parseMoneyInput(
          formCaliDeliveryFee || String(storeConfig.caliDeliveryFee ?? 10000),
          formCurrency || storeConfig.currency
        );
        await setDoc(
          doc(db, 'publicConfig', 'store'),
          buildSafePublicStorePayload(fee, { combosEnabled: true })
        );
      }

      setStatusBanner({
        type: 'success',
        text: comboEditingId
          ? `Combo "${safeTitle}" actualizado.`
          : `Combo "${safeTitle}" creado y listo para venderse a ${formatCurrency(
              parsedComboPrice,
              storeConfig.currency
            )}.`,
      });
      handleResetComboBuilder();
    } catch (err) {
      handleFirestoreError(
        err,
        comboEditingId ? OperationType.UPDATE : OperationType.CREATE,
        `combos/${targetId}`
      );
    } finally {
      setSavingCombo(false);
    }
  };

  const handleToggleComboActive = async (combo: Combo) => {
    try {
      await updateDoc(doc(db, 'combos', combo.id), {
        active: !combo.active,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text: !combo.active
          ? `Combo "${combo.title}" ahora está visible en el catálogo.`
          : `Combo "${combo.title}" ocultado del catálogo.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `combos/${combo.id}`);
    }
  };

  const handleDeleteCombo = (combo: Combo) => {
    setConfirmState({
      title: `Eliminar combo "${combo.title}"`,
      description: 'Se eliminará este combo del apartado de combos del catálogo.',
      confirmLabel: 'Eliminar combo',
      destructive: true,
      action: async () => {
        await deleteDoc(doc(db, 'combos', combo.id));
        if (comboEditingId === combo.id) {
          handleResetComboBuilder();
        }
        setStatusBanner({
          type: 'success',
          text: `Combo "${combo.title}" eliminado.`,
        });
      },
    });
  };

  const saveOwnerWhatsapp = async (rawPhone: string) => {
    const cleaned = cleanWhatsappPhone(rawPhone);
    if (cleaned.length < 10) {
      setStatusBanner({
        type: 'error',
        text: 'Ingresa un número de WhatsApp válido (ej. 3001234567 o 573001234567).',
      });
      return;
    }
    setFormWhatsapp(cleaned);
    setSavingWhatsapp(true);
    setWhatsappSavedBadge(null);
    const currentFee = Math.max(
      0,
      Math.min(
        1000000,
        Math.round(
          parseMoneyInput(
            formCaliDeliveryFee || String(storeConfig.caliDeliveryFee ?? 10000),
            formCurrency || storeConfig.currency
          )
        )
      )
    );
    try {
      const payload = buildSafePublicStorePayload(currentFee);
      payload.whatsappPhone = cleaned.slice(0, 25);
      await setDoc(doc(db, 'publicConfig', 'store'), payload);
      setWhatsappSavedBadge(`WhatsApp guardado: +${cleaned}`);
      setStatusBanner({
        type: 'success',
        text: `Tu WhatsApp (+${cleaned}) quedó guardado. Los nuevos pedidos del catálogo llegarán a ese chat.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo guardar el WhatsApp: ${err.message}`
            : 'No se pudo guardar el WhatsApp.',
      });
    } finally {
      setSavingWhatsapp(false);
    }
  };

  const saveCaliDeliveryFee = async (rawValue: string) => {
    const parsedDeliveryFee = Math.max(
      0,
      Math.min(1000000, Math.round(parseMoneyInput(rawValue, formCurrency || storeConfig.currency)))
    );
    setFormCaliDeliveryFee(String(parsedDeliveryFee));
    setSavingDeliveryFee(true);
    setDeliveryFeeSavedBadge(null);
    try {
      await setDoc(
        doc(db, 'publicConfig', 'store'),
        buildSafePublicStorePayload(parsedDeliveryFee)
      );
      const formatted = formatCurrency(parsedDeliveryFee, formCurrency || storeConfig.currency);
      setDeliveryFeeSavedBadge(`Actualizado en catálogo: ${formatted}`);
      setStatusBanner({
        type: 'success',
        text: `Domicilio en Cali urbana actualizado en el catálogo a ${formatted}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo actualizar el domicilio: ${err.message}`
            : 'No se pudo actualizar el domicilio en Cali.',
      });
    } finally {
      setSavingDeliveryFee(false);
    }
  };

  const toggleCaliFreeDelivery = async (nextFree: boolean) => {
    setFormCaliFreeDelivery(nextFree);
    setSavingDeliveryFee(true);
    try {
      const fee = Math.max(
        0,
        Math.min(
          1000000,
          Math.round(
            parseMoneyInput(
              formCaliDeliveryFee || String(storeConfig.caliDeliveryFee ?? 10000),
              formCurrency || storeConfig.currency
            )
          )
        )
      );
      await setDoc(
        doc(db, 'publicConfig', 'store'),
        buildSafePublicStorePayload(fee, { caliFreeDelivery: nextFree })
      );
      setStatusBanner({
        type: 'success',
        text: nextFree
          ? 'Domicilio GRATIS en Cali activado en todo el catálogo.'
          : `Domicilio en Cali fijado en ${formatCurrency(fee, formCurrency || storeConfig.currency)}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo actualizar el domicilio gratis: ${err.message}`
            : 'No se pudo actualizar el domicilio gratis.',
      });
    } finally {
      setSavingDeliveryFee(false);
    }
  };

  const saveNationalFreeShippingConfig = async (
    enabledOverride?: boolean,
    rawMinOverride?: string
  ) => {
    const nextEnabled = enabledOverride ?? formNatFreeEnabled;
    const rawStr = rawMinOverride ?? formNatFreeMin;
    const parsedMin = Math.max(
      0,
      Math.min(5000000, Math.round(parseMoneyInput(rawStr, formCurrency || storeConfig.currency)))
    );
    setFormNatFreeEnabled(nextEnabled);
    setFormNatFreeMin(String(parsedMin));
    setSavingNatFree(true);
    setNatFreeSavedBadge(null);
    try {
      const fee = Math.max(
        0,
        Math.min(
          1000000,
          Math.round(
            parseMoneyInput(
              formCaliDeliveryFee || String(storeConfig.caliDeliveryFee ?? 10000),
              formCurrency || storeConfig.currency
            )
          )
        )
      );
      await setDoc(
        doc(db, 'publicConfig', 'store'),
        buildSafePublicStorePayload(fee, {
          nationalFreeShippingEnabled: nextEnabled,
          nationalFreeShippingMinAmount: parsedMin,
        })
      );
      const formatted = formatCurrency(parsedMin, formCurrency || storeConfig.currency);
      setNatFreeSavedBadge(
        nextEnabled ? `Activo en catálogo: Desde ${formatted}` : 'Aviso desactivado en catálogo'
      );
      setStatusBanner({
        type: 'success',
        text: nextEnabled
          ? `Envío nacional GRATIS actualizado en el catálogo para compras desde ${formatted} (o 2+ perfumes).`
          : 'Aviso de envío nacional gratis desactivado en el catálogo.',
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo actualizar el monto mínimo de envío gratis: ${err.message}`
            : 'No se pudo actualizar el envío nacional gratis.',
      });
    } finally {
      setSavingNatFree(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedDeliveryFee = Math.max(
        0,
        Math.min(
          1000000,
          Math.round(parseMoneyInput(formCaliDeliveryFee, formCurrency || storeConfig.currency))
        )
      );
      setFormCaliDeliveryFee(String(parsedDeliveryFee));

      await setDoc(
        doc(db, 'publicConfig', 'store'),
        buildSafePublicStorePayload(parsedDeliveryFee)
      );

      await setDoc(doc(db, 'ownerConfig', 'workspace'), {
        ...workspaceConfig,
        spreadsheetId: workspaceConfig.spreadsheetId,
        spreadsheetTitle: workspaceConfig.spreadsheetTitle,
        spreadsheetUrl: workspaceConfig.spreadsheetUrl,
        driveFolderId: workspaceConfig.driveFolderId,
        driveFolderName: workspaceConfig.driveFolderName,
        autoEmailReceipt: formAutoEmail,
        ownerEmail: user.email || '',
        authorizedEmails: workspaceConfig.authorizedEmails || [],
        privateBreBNequiKey: workspaceConfig.privateBreBNequiKey || '',
        privateAvVillasAccount: workspaceConfig.privateAvVillasAccount || '',
        updatedAt: serverTimestamp(),
      });

      setDeliveryFeeSavedBadge(
        `Actualizado en catálogo: ${formatCurrency(parsedDeliveryFee, formCurrency || storeConfig.currency)}`
      );
      setStatusBanner({
        type: 'success',
        text: `Configuración de tienda guardada. Domicilio Cali urbana: ${formatCurrency(
          parsedDeliveryFee,
          formCurrency || storeConfig.currency
        )}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo guardar la configuración: ${err.message}`
            : 'No se pudo guardar la configuración.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateSpreadsheetConfirmed = () => {
    setConfirmState({
      title: 'Crear hoja de cálculo en Google Sheets',
      description:
        'Se creará una nueva hoja en tu Google Drive con tres pestañas organizadas: "Ventas Cerradas", "Inventario" y "Gastos y Contabilidad".',
      details: [
        `Cuenta: ${user.email}`,
        `Título: ${formStoreName || 'Lirios Fragancia & Accesorios'} - Ventas y Contabilidad`,
      ],
      confirmLabel: 'Crear Hoja de Cálculo',
      action: async () => {
        const token = await getToken();
        if (!token) {
          onReconnectGoogle();
          throw new Error('Reconecta tu cuenta de Google para crear la hoja.');
        }
        const info = await createSalesSpreadsheet(
          token,
          `${formStoreName || 'Lirios Fragancia & Accesorios'} - Ventas y Contabilidad`
        );
        await setDoc(doc(db, 'ownerConfig', 'workspace'), {
          ...workspaceConfig,
          spreadsheetId: info.spreadsheetId,
          spreadsheetTitle: info.spreadsheetTitle,
          spreadsheetUrl: info.spreadsheetUrl,
          autoEmailReceipt: formAutoEmail,
          ownerEmail: user.email || '',
          authorizedEmails: workspaceConfig.authorizedEmails || [],
          updatedAt: serverTimestamp(),
        });
        setStatusBanner({
          type: 'success',
          text: `Hoja "${info.spreadsheetTitle}" creada y vinculada.`,
        });
      },
    });
  };

  const handleLinkSpreadsheetId = async (targetIdRaw: string) => {
    const cleanIdMatch = targetIdRaw.match(/\/d\/([a-zA-Z0-9-_]+)/);
    const spreadsheetId = cleanIdMatch ? cleanIdMatch[1] : targetIdRaw.trim();
    if (!spreadsheetId) return;

    const token = await getToken();
    if (!token) {
      onReconnectGoogle();
      return;
    }

    try {
      const info = await getSpreadsheetInfo(token, spreadsheetId);
      await setDoc(doc(db, 'ownerConfig', 'workspace'), {
        ...workspaceConfig,
        spreadsheetId: info.spreadsheetId,
        spreadsheetTitle: info.spreadsheetTitle,
        spreadsheetUrl: info.spreadsheetUrl,
        autoEmailReceipt: formAutoEmail,
        ownerEmail: user.email || '',
        authorizedEmails: workspaceConfig.authorizedEmails || [],
        updatedAt: serverTimestamp(),
      });
      setStatusBanner({
        type: 'success',
        text: `Hoja "${info.spreadsheetTitle}" vinculada correctamente.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo vincular la hoja.',
      });
    }
  };

  const handleSyncAllSheetsConfirmed = () => {
    const unsynced = paidClosedOrders.filter((o) => !o.sheetsSynced);
    setConfirmState({
      title: 'Sincronizar ventas, inventario y contabilidad con Google Sheets',
      description: `Se actualizarán los datos en tu hoja "${workspaceConfig.spreadsheetTitle}" con permiso de tu cuenta de Google.`,
      details: [
        `${unsynced.length} venta(s) cerrada(s) pendiente(s) por añadir en "Ventas Cerradas"`,
        `${products.length} producto(s) actualizados en "Inventario"`,
        `${expenses.length} gasto(s) registrados en "Gastos y Contabilidad"`,
      ],
      confirmLabel: 'Sincronizar ahora',
      action: async () => {
        const token = await getToken();
        if (!token) {
          onReconnectGoogle();
          throw new Error('Reconecta tu cuenta de Google para sincronizar.');
        }
        const res = await syncAllToSheets({
          accessToken: token,
          spreadsheetId: workspaceConfig.spreadsheetId,
          unsyncedClosedOrders: unsynced,
          products,
          expenses,
        });

        const batch = writeBatch(db);
        res.syncedOrderIds.forEach((id) => {
          batch.update(doc(db, 'orders', id), {
            sheetsSynced: true,
            updatedAt: serverTimestamp(),
          });
        });
        res.syncedExpenseIds.forEach((id) => {
          batch.update(doc(db, 'expenses', id), {
            sheetsSynced: true,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();

        setStatusBanner({
          type: 'success',
          text: 'Google Sheets sincronizado con todas las ventas cerradas, inventario y gastos.',
        });
      },
    });
  };

  const handleSendGmailManualConfirmed = (order: Order) => {
    if (!order.customerEmail) return;
    setConfirmState({
      title: 'Enviar comprobante por Gmail',
      description: `Se enviará un correo desde tu cuenta (${user.email}) con el detalle de la venta ${order.orderCode}.`,
      details: [
        `Destinatario: ${order.customerEmail}`,
        `Total: ${formatCurrency(order.total, storeConfig.currency)}`,
      ],
      confirmLabel: 'Enviar correo',
      action: async () => {
        const token = await getToken();
        if (!token) {
          onReconnectGoogle();
          throw new Error('Reconecta Google para enviar correos con Gmail.');
        }
        await sendGmailReceipt({
          accessToken: token,
          toEmail: order.customerEmail,
          storeName: storeConfig.storeName,
          order,
          currency: storeConfig.currency,
        });
        await updateDoc(doc(db, 'orders', order.id), {
          gmailSent: true,
          updatedAt: serverTimestamp(),
        });
        setStatusBanner({
          type: 'success',
          text: `Comprobante enviado a ${order.customerEmail} vía Gmail.`,
        });
      },
    });
  };

  const navItems: {
    id: OwnerTab;
    label: string;
    icon: typeof MessageCircle;
    count?: number;
    highlightAmber?: boolean;
  }[] = [
    { id: 'whatsapp', label: 'Pedidos WhatsApp', icon: MessageCircle, count: pendingOrders.length },
    {
      id: 'installments',
      label: 'Cuentas por Cobrar',
      icon: Clock,
      count: installmentPendingOrders.length,
      highlightAmber: installmentPendingOrders.length > 0,
    },
    { id: 'history', label: 'Ventas Cerradas', icon: History, count: paidClosedOrders.length },
    { id: 'shipping', label: 'Envíos y Recorrido', icon: Truck, count: activeShipmentOrders.length },
    { id: 'inventory', label: 'Catálogo e Inventario', icon: Package },
    { id: 'marketing', label: 'Marketing y Temporadas', icon: Sparkles },
    { id: 'accounting', label: 'Contabilidad', icon: Calculator },
    { id: 'settings', label: 'Google y Tienda', icon: Settings },
  ];

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 lg:py-8">
      {/* Status Banner */}
      {statusBanner && (
        <div
          className={`mb-6 px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-4 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      )}

      {/* Workspace Token Warning if expired or absent */}
      {!hasWorkspaceToken && (
        <div className="mb-6 px-4 py-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs sm:text-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Conecta tu sesión de Google Workspace para guardar en Google Sheets, montar fotos en Drive y enviar recibos por Gmail.
            </span>
            <button
              type="button"
              onClick={() => void onReconnectGoogle()}
              disabled={isLoggingIn}
              className="px-3.5 py-1.5 text-xs font-semibold bg-white border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isLoggingIn ? 'Conectando...' : 'Conectar Google Workspace'}
            </button>
          </div>
          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-1.5">
              {authError}
            </p>
          )}
        </div>
      )}

      {/* Placeholder WhatsApp Reminder */}
      {storeConfig.whatsappPhone === '573001234567' && (
        <div className="mb-6 px-4 py-3 rounded-lg border border-[#E7C2D1] bg-[#FDF2F6] text-stone-800 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong>Recuerda configurar tu WhatsApp real:</strong> actualmente está el número de ejemplo (<code>573001234567</code>). Cámbialo por el tuyo para que los pedidos del catálogo lleguen a tu chat.
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#B5446E] rounded-md hover:bg-[#99345A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Configurar mi WhatsApp
          </button>
        </div>
      )}

      {/* Pending Orders Alert Banner when browsing other tabs */}
      {activeTab !== 'whatsapp' && pendingOrders.length > 0 && (
        <div className="mb-6 px-4 py-3 rounded-lg border border-[#B5446E] bg-[#FDF2F6] text-stone-900 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 font-medium">
            <Bell className="w-4 h-4 text-[#B5446E] shrink-0" />
            <span>
              Tienes <strong>{pendingOrders.length}</strong>{' '}
              {pendingOrders.length === 1
                ? 'pedido esperando confirmación de cliente.'
                : 'pedidos esperando confirmación de clientes.'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('whatsapp')}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-stone-900 rounded-md hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Revisar pedidos
          </button>
        </div>
      )}

      {/* Pending Installments Alert Banner when browsing other tabs */}
      {activeTab !== 'installments' && installmentPendingOrders.length > 0 && (
        <div
          className={`mb-6 px-4 py-3 rounded-lg border-2 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3 ${
            installmentsTotals.overdueCount + installmentsTotals.todayCount > 0
              ? 'border-red-300 bg-red-50 text-red-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Clock
              className={`w-4 h-4 shrink-0 ${
                installmentsTotals.overdueCount + installmentsTotals.todayCount > 0
                  ? 'text-red-700'
                  : 'text-amber-700'
              }`}
            />
            <span>
              Tienes <strong>{installmentPendingOrders.length}</strong>{' '}
              {installmentPendingOrders.length === 1
                ? 'venta en Dos Contados con saldo pendiente por cobrar'
                : 'ventas en Dos Contados con saldo pendiente por cobrar'}{' '}
              (<strong>{formatCurrency(installmentsTotals.totalBalance, storeConfig.currency)}</strong>).
              {(installmentsTotals.overdueCount > 0 || installmentsTotals.todayCount > 0) && (
                <strong className="ml-1.5 text-red-800">
                  · {installmentsTotals.todayCount + installmentsTotals.overdueCount} cuota(s) por vencer hoy o vencidas.
                </strong>
              )}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('installments')}
            className={`px-3.5 py-1.5 text-xs font-semibold text-white rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              installmentsTotals.overdueCount + installmentsTotals.todayCount > 0
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            Ver Cuentas por Cobrar
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Left Sidebar Navigation */}
        <aside className="w-full lg:w-[250px] shrink-0 bg-white border border-stone-200 rounded-xl p-3 space-y-1">
          <div className="px-3 py-2 border-b border-stone-100 mb-2">
            <p className="text-xs text-stone-500">Panel del Dueño</p>
            <p className="text-sm font-semibold text-stone-900 truncate">{user.email}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                    isActive
                      ? item.highlightAmber
                        ? 'bg-amber-600 text-white'
                        : 'bg-stone-900 text-white'
                      : item.highlightAmber
                        ? 'bg-amber-50 text-amber-950 border border-amber-300 hover:bg-amber-100'
                        : 'text-stone-700 hover:bg-[#FDF2F6] hover:text-stone-900 border border-stone-100 lg:border-0'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        !isActive && item.highlightAmber ? 'text-amber-700' : ''
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`text-xs tabular-nums shrink-0 ${
                        item.highlightAmber
                          ? isActive
                            ? 'px-1.5 py-0.5 rounded-full bg-white/20 text-white font-bold'
                            : 'px-1.5 py-0.5 rounded-full bg-amber-500 text-white font-bold'
                          : isActive
                            ? 'text-stone-300'
                            : 'text-stone-500'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Owner-only always-accessible Links box: Catálogo vs Página Principal */}
          <div className="mt-3 pt-3 border-t border-stone-200 px-2 pb-1 space-y-3">
            <div>
              <p className="text-xs font-semibold text-stone-900 flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                <span>Tus Enlaces</span>
              </p>
              <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                Solo visible para ti. Diferencia el Catálogo (clientes) de tu Página Principal (dueño).
              </p>
            </div>

            {/* 1. Catálogo (Clientes) */}
            <div className="p-2 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg space-y-1.5">
              <p className="text-[11px] font-semibold text-[#B5446E]">
                Catálogo (Para Clientes)
              </p>
              <input
                type="text"
                readOnly
                value={customerCatalogUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Link Catálogo para Clientes"
                className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-[#E7C2D1] rounded text-stone-800 truncate"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyCatalogLink}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-white bg-stone-900 rounded-md hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                >
                  {copiedCatalogLink ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>¡Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>

                <a
                  href={buildWhatsAppDirectUrl(
                    '',
                    `Hola! Te comparto el catálogo de ${storeConfig.storeName}: ${customerCatalogUrl}`,
                    waLaunchMode as WhatsAppLaunchMode
                  )}
                  target={waTarget}
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-white bg-[#1F7A4C] rounded-md hover:bg-[#18633D] whitespace-nowrap"
                >
                  <MessageCircle className="w-3 h-3" />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>

            {/* 2. Página Principal (Dueño) */}
            <div className="p-2 bg-stone-50 border border-stone-200 rounded-lg space-y-1.5">
              <p className="text-[11px] font-semibold text-stone-800">
                Página Principal (Dueño)
              </p>
              <input
                type="text"
                readOnly
                value={ownerMainUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Link Página Principal Dueño"
                className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-stone-200 rounded text-stone-700 truncate"
              />
              <button
                type="button"
                onClick={handleCopyMainLink}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-stone-800 bg-white border border-stone-300 rounded-md hover:bg-stone-100 whitespace-nowrap cursor-pointer"
              >
                {copiedMainLink ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-700" />
                    <span className="text-emerald-800 font-semibold">¡Principal copiada!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar Página Principal</span>
                  </>
                )}
              </button>
            </div>

            {onPreviewCustomerCatalog && (
              <button
                type="button"
                onClick={onPreviewCustomerCatalog}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-200 rounded-md hover:bg-stone-50 cursor-pointer"
              >
                <Eye className="w-3 h-3 text-[#B5446E]" />
                <span>Abrir vista Catálogo</span>
              </button>
            )}
          </div>
        </aside>

        {/* Main Workspace Content */}
        <section className="flex-1 min-w-0 w-full space-y-6">
          {/* TAB 1: WHATSAPP ORDERS */}
          {activeTab === 'whatsapp' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-stone-200 rounded-xl p-6">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900">
                    Pedidos Pendientes por WhatsApp
                  </h1>
                  <p className="mt-1 text-sm text-stone-600">
                    Todavía no se cuentan como venta ni descuentan stock. Solo cuando le des <strong>Cerrar Venta</strong> eliges si pagó por <strong>Nequi / Transferencia</strong> o <strong>Efectivo</strong> y ahí se genera oficialmente tu venta en Historial y Contabilidad.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDirectSaleDefaultPlan('contado');
                    setDirectSaleOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>Registrar Venta de WhatsApp</span>
                </button>
              </div>

              {/* Live In-App, Phone & Gmail Notification Strip */}
              <div className="bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-stone-800">
                  <Bell className="w-4 h-4 text-[#B5446E] shrink-0" />
                  <span>
                    <strong>Avisos automáticos activos:</strong> sonido y alerta en la app + aviso en navegador/celular + correo a tu Gmail cuando tengas Workspace conectado.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playOrderNotificationSound();
                      setStatusBanner({
                        type: 'success',
                        text: 'Sonido de alerta probado. Así sonará cuando entre un nuevo pedido de Lirios.',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-stone-800 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[#B5446E]" />
                    <span>Probar sonido</span>
                  </button>
                  {notifPermission === 'default' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const result = await requestBrowserNotificationPermission();
                        setNotifPermission(result);
                        if (result === 'granted') {
                          setStatusBanner({
                            type: 'success',
                            text: 'Notificaciones del navegador activadas. También recibirás aviso aunque estés en otra pestaña.',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-[#B5446E] rounded-md hover:bg-[#99345A] cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Activar avisos en celular / PC</span>
                    </button>
                  )}
                  {notifPermission === 'granted' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Avisos activos</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Direct WhatsApp Launch Preference Strip */}
              <div className="bg-white border border-stone-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <p className="font-semibold text-stone-900">
                    Modo de apertura de WhatsApp (sin pantalla intermedia)
                  </p>
                  <p className="text-[11px] text-stone-500">
                    {waLaunchMode === 'app'
                      ? 'Abre directo tu App de WhatsApp instalada en el celular o computador sin crear pestañas nuevas.'
                      : 'Abre directo en WhatsApp Web saltando wa.me y reutiliza siempre la misma pestaña al chatear.'}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 p-1 bg-[#FDF2F6] border border-stone-200 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => handleChangeWaLaunchMode('app')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      waLaunchMode === 'app'
                        ? 'bg-white text-[#B5446E] shadow-sm font-semibold'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    App WhatsApp (Directo)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeWaLaunchMode('web')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      waLaunchMode === 'web'
                        ? 'bg-white text-[#B5446E] shadow-sm font-semibold'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    WhatsApp Web (Misma pestaña)
                  </button>
                </div>
              </div>

              <CurrentOriginBar
                origin={currentOrigin}
                gpsLoading={gpsLoading}
                gpsError={gpsError}
                onRefreshGps={() => refreshGpsLocation(false)}
                onSetManualOrigin={setManualOrigin}
                onClearOrigin={clearOrigin}
              />

              {pendingOrders.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-xl p-12 text-center space-y-3">
                  <MessageCircle className="w-8 h-8 text-stone-300 mx-auto" />
                  <p className="text-lg font-display font-semibold text-stone-900">
                    No hay pedidos pendientes por cerrar
                  </p>
                  <p className="text-sm text-stone-600 max-w-md mx-auto">
                    Cuando un cliente arme su bolsa en el catálogo o pague por PSE / Bre-B, aparecerá aquí listo para verificar pago y cerrar la venta.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {pendingOrders.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-5"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                          <span className="font-mono font-medium text-[#B5446E]">
                            {order.orderCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {order.channel === 'catalogo' ? 'Catálogo Web' : 'WhatsApp Directo'}
                          </span>
                          {(order.paymentChannel === 'pse' || order.paymentChannel === 'bre_b') && (
                            <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-200 rounded">
                              {order.paymentChannel === 'pse'
                                ? 'Pago en página: PSE (Por verificar)'
                                : 'Pago en página: Bre-B (Por verificar)'}
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatDateShort(order.createdAt)}</span>
                        </div>

                        <h3 className="text-lg font-semibold text-stone-900">
                          {order.customerName}{' '}
                          <span className="text-sm font-normal text-stone-600">
                            ({order.customerPhone})
                          </span>
                        </h3>

                        <p className="text-sm text-stone-700">
                          {order.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
                        </p>

                        {order.paymentReference && (
                          <p className="text-xs font-medium text-[#B5446E]">
                            Referencia de pago: <span className="font-mono">{order.paymentReference}</span>
                          </p>
                        )}

                        {order.customerAddress && (
                          <a
                            href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir recorrido en Google Maps"
                            className="inline-flex items-start gap-1.5 text-xs text-stone-700 hover:text-[#B5446E] bg-[#FDF2F6]/70 border border-[#E7C2D1] rounded-lg px-2.5 py-1.5 transition-colors group"
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#B5446E] shrink-0 mt-0.5" />
                            <span className="group-hover:underline">
                              <strong className="text-stone-900">Entrega:</strong> {order.customerAddress}
                            </span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-[#B5446E] bg-white border border-[#E7C2D1] rounded shrink-0">
                              <span>Recorrido Maps</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </span>
                          </a>
                        )}

                        {order.isGift && (
                          <p className="text-xs font-medium text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded px-2 py-1 inline-flex items-center gap-1.5">
                            <Gift className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Para regalo (
                              {Number(order.giftWrapFee || 0) > 0
                                ? `+${formatCurrency(Number(order.giftWrapFee || 0), storeConfig.currency)}`
                                : 'Obsequio gratis'}
                              ){order.giftWrapStyle ? ` · Papel: ${order.giftWrapStyle}` : ''}
                              {order.giftMessage ? ` · Dedicatoria: "${order.giftMessage}"` : ''}
                            </span>
                          </p>
                        )}

                        {order.notes && (
                          <p className="text-xs text-stone-500">Nota: {order.notes}</p>
                        )}

                        <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1 inline-flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Recorrido: <strong>{SHIPPING_STATUS_LABELS[order.shippingStatus || 'recibido']}</strong>
                            {order.trackingCarrier ? ` · ${normalizeCarrierDisplay(order.trackingCarrier)}` : ''}
                            {order.trackingNumber ? ` · Guía: ${order.trackingNumber}` : ''}
                          </span>
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] font-semibold text-stone-600 mr-0.5">
                            Modalidad de pago:
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleTogglePendingPaymentPlan(order, 'contado')}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                              order.paymentPlan !== 'dos_contados'
                                ? 'bg-[#FDF2F6] text-[#B5446E] border-[#B5446E]'
                                : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            De Contado (100%)
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePendingPaymentPlan(order, 'dos_contados')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                              order.paymentPlan === 'dos_contados'
                                ? 'bg-amber-100 text-amber-950 border-amber-500'
                                : 'bg-white text-stone-600 border-stone-200 hover:bg-amber-50'
                            }`}
                          >
                            <Clock className="w-3 h-3 text-amber-700" />
                            <span>En 2 Contados (2 Cuotas)</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end gap-3 shrink-0">
                        <div className="text-left md:text-right">
                          <span className="text-xl font-semibold text-stone-900 tabular-nums block">
                            {formatCurrency(order.total, storeConfig.currency)}
                          </span>
                          <span className="text-[11px] text-stone-500">
                            {order.shippingCost > 0
                              ? `Incluye domicilio: ${formatCurrency(order.shippingCost, storeConfig.currency)}`
                              : order.notes?.includes('No incluye')
                                ? 'No incluye domicilio / envío'
                                : 'Envío por confirmar al cerrar'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTrackingModal(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] whitespace-nowrap cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>{order.trackingNumber ? 'Recorrido / Editar Guía' : 'Recorrido y Guía'}</span>
                          </button>

                          {order.shippingStatus !== 'entregado' && (
                            <button
                              type="button"
                              disabled={quickUpdatingOrderId === order.id}
                              onClick={() =>
                                void handleQuickUpdateShippingStep(
                                  order,
                                  'entregado',
                                  inferDefaultCarrierForOrder(order)
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {quickUpdatingOrderId === order.id ? 'Guardando...' : 'Cerrar Entrega'}
                              </span>
                            </button>
                          )}

                          <a
                            href={buildOwnerReplyWhatsAppUrl({
                              customerPhone: order.customerPhone,
                              customerName: order.customerName,
                              order,
                              currency: storeConfig.currency,
                              launchMode: waLaunchMode,
                            })}
                            target={waTarget}
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F7A4C] bg-[#FDF2F6] border border-emerald-200 rounded-lg hover:bg-emerald-50 whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Chat WhatsApp</span>
                          </a>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: `Cancelar pedido ${order.orderCode}`,
                                description:
                                  'El pedido pasará a estado Cancelado en el historial y no descontará inventario.',
                                confirmLabel: 'Cancelar pedido',
                                destructive: true,
                                action: async () => {
                                  await updateDoc(doc(db, 'orders', order.id), {
                                    status: 'cancelled',
                                    updatedAt: serverTimestamp(),
                                  });
                                },
                              })
                            }
                            className="px-3 py-2 text-xs font-medium text-stone-600 bg-white border border-stone-200 rounded-lg hover:text-red-700 hover:border-red-200 cursor-pointer"
                          >
                            Anular
                          </button>

                          <button
                            type="button"
                            onClick={() => openCloseSaleModal(order, 'dos_contados')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-100 border border-amber-400 rounded-lg hover:bg-amber-200 whitespace-nowrap cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-800" />
                            <span>Paga en 2 Contados</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openCloseSaleModal(order)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {order.paymentPlan === 'dos_contados'
                                ? 'Cerrar como 2 Contados'
                                : order.paymentChannel === 'pse' || order.paymentChannel === 'bre_b'
                                  ? 'Verificar y Cerrar Venta'
                                  : 'Cerrar Venta'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 1B: PENDING INSTALLMENTS (DOS CONTADOS) */}
          {activeTab === 'installments' && (
            <div className="space-y-6">
              <div className="bg-amber-50/70 border-2 border-amber-300 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900 flex items-center gap-2.5">
                    <Clock className="w-6 h-6 text-amber-700" />
                    <span>Cuentas por Cobrar</span>
                  </h1>
                  <p className="mt-1 text-sm text-stone-700">
                    Aquí están las compras de amigos o cercanos en <strong>Dos Contados (2 quincenas)</strong> con saldo pendiente, marcadas en color ámbar hasta que salden el 100% y pasen automáticamente a <strong>Ventas Cerradas</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDirectSaleDefaultPlan('dos_contados');
                    setDirectSaleOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Registrar Venta en 2 Contados</span>
                </button>
              </div>

              {/* 3 Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-stone-200 rounded-xl p-5">
                  <p className="text-xs text-stone-500">Cuentas Pendientes por Saldar</p>
                  <p className="mt-1.5 text-2xl font-semibold text-stone-900 tabular-nums">
                    {installmentPendingOrders.length}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    Total ventas: {formatCurrency(installmentsTotals.totalSale, storeConfig.currency)}
                  </p>
                </div>
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-emerald-800">Total Abonado Recibido</p>
                  <p className="mt-1.5 text-2xl font-bold text-emerald-900 tabular-nums">
                    {formatCurrency(installmentsTotals.totalPaid, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-700">Ya ingresado en tu cuenta/caja</p>
                </div>
                <div className="bg-amber-100/90 border-2 border-amber-400 rounded-xl p-5">
                  <p className="text-xs font-semibold text-amber-950">Saldo Total Pendiente por Cobrar</p>
                  <p className="mt-1.5 text-2xl font-bold text-amber-950 tabular-nums">
                    {formatCurrency(installmentsTotals.totalBalance, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-amber-900">Pendiente de 2° quincena</p>
                </div>
              </div>

              {(installmentsTotals.overdueCount > 0 || installmentsTotals.todayCount > 0) && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-950 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Bell className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-red-900">
                        Recordatorios automáticos de cuota ({installmentsTotals.todayCount} vencen hoy · {installmentsTotals.overdueCount} vencidas)
                      </p>
                      <p className="text-[11px] text-red-800 mt-0.5 leading-snug">
                        {hasWorkspaceToken
                          ? 'Gmail conectado: a los clientes que dejaron su correo se les envía recordatorio automático en su fecha programada. También puedes recordarles por WhatsApp en 1 clic.'
                          : 'Conecta Google Workspace arriba para enviar recordatorios automáticos por Gmail, o usa el botón «Recordar por WhatsApp» en cada tarjeta.'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {installmentPendingOrders.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-xl p-12 text-center space-y-3">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-lg font-display font-semibold text-stone-900">
                    ¡No tienes saldos pendientes por cobrar!
                  </p>
                  <p className="text-sm text-stone-600 max-w-md mx-auto">
                    Cuando un amigo o conocido compre en dos quincenas, usa la opción «Paga en Dos Contados» al registrar o cerrar la venta para llevar aquí su abono, fecha del próximo pago y saldo pendiente.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {installmentPendingOrders.map((order) => {
                    const balance = Math.max(0, Number(order.balanceDue ?? 0));
                    const paid = Math.max(
                      0,
                      Number(order.paidAmount ?? order.total - balance)
                    );
                    const dueStatus = getDueDateStatus(order.nextInstallmentDate);
                    const draftNextDate =
                      installmentDateDrafts[order.id] ??
                      order.nextInstallmentDate ??
                      addDaysToDateString(order.firstInstallmentDate || getLocalDateInputString(), 15);
                    const waInstallmentUrl = buildInstallmentReminderWhatsAppUrl({
                      customerPhone: order.customerPhone,
                      customerName: order.customerName,
                      order,
                      currency: storeConfig.currency,
                      storeName: storeConfig.storeName,
                    });

                    return (
                      <div
                        key={order.id}
                        className={`border-2 border-l-4 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-sm ${
                          dueStatus.kind === 'overdue' || dueStatus.kind === 'today'
                            ? 'bg-red-50/60 border-red-300 border-l-red-600'
                            : 'bg-amber-50/85 border-amber-300 border-l-amber-500'
                        }`}
                      >
                        <div className="space-y-2.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-stone-900">
                              {order.orderCode}
                            </span>
                            <span className="px-2.5 py-0.5 text-[11px] font-bold bg-amber-200 text-amber-950 border border-amber-400 rounded-md">
                              Paga en 2 Contados · Saldo Pendiente
                            </span>
                            <span
                              className={`px-2.5 py-0.5 text-[11px] font-bold rounded-md border ${
                                dueStatus.kind === 'overdue'
                                  ? 'bg-red-600 text-white border-red-700'
                                  : dueStatus.kind === 'today'
                                    ? 'bg-amber-600 text-white border-amber-700'
                                    : dueStatus.kind === 'upcoming'
                                      ? 'bg-white text-stone-800 border-stone-300'
                                      : 'bg-stone-100 text-stone-600 border-stone-200'
                              }`}
                            >
                              {dueStatus.label}
                            </span>
                            <span className="text-stone-500">
                              {formatDateShort(order.closedAt || order.createdAt)}
                            </span>
                          </div>

                          <h3 className="text-lg font-semibold text-stone-900">
                            {order.customerName}{' '}
                            <span className="text-sm font-normal text-stone-600">
                              ({order.customerPhone})
                            </span>
                          </h3>

                          <p className="text-sm text-stone-800">
                            {order.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
                          </p>

                          {order.customerAddress && (
                            <a
                              href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir recorrido en Google Maps"
                              className="inline-flex items-start gap-1.5 text-xs text-stone-700 hover:text-[#B5446E] bg-white/90 border border-amber-200 rounded-lg px-2.5 py-1.5 transition-colors group"
                            >
                              <MapPin className="w-3.5 h-3.5 text-[#B5446E] shrink-0 mt-0.5" />
                              <span className="group-hover:underline">{order.customerAddress}</span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded shrink-0">
                                <span>Recorrido Maps</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </span>
                            </a>
                          )}

                          {/* Fechas de 1ra y 2da cuota + editor rápido */}
                          <div className="flex flex-wrap items-center gap-2 text-xs bg-white/90 border border-amber-200 rounded-lg p-2.5">
                            {order.firstInstallmentDate && (
                              <span className="text-stone-600">
                                1er abono: <strong>{formatIsoDateFriendly(order.firstInstallmentDate)}</strong> ·
                              </span>
                            )}
                            <label className="font-semibold text-stone-800 flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-[#B5446E]" />
                              <span>Próximo abono:</span>
                            </label>
                            <input
                              type="date"
                              value={draftNextDate}
                              onChange={(e) =>
                                setInstallmentDateDrafts((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="px-2 py-1 text-xs bg-white border border-stone-300 rounded-md"
                            />
                            <button
                              type="button"
                              disabled={savingInstallmentDateId === order.id}
                              onClick={() => void handleUpdateInstallmentDueDate(order, draftNextDate)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-stone-900 rounded-md hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                            >
                              {savingInstallmentDateId === order.id ? 'Guardando...' : 'Guardar fecha'}
                            </button>
                            {order.installmentReminderSentDate && (
                              <span className="text-[11px] text-emerald-700 font-medium">
                                · Aviso Gmail enviado ({order.installmentReminderSentDate})
                              </span>
                            )}
                          </div>

                          {order.notes && (
                            <p className="text-xs text-stone-600 bg-white/70 border border-amber-200 rounded-md px-2.5 py-1.5 inline-block">
                              {order.notes}
                            </p>
                          )}

                          <p className="text-xs font-medium text-emerald-900 bg-white/90 border border-emerald-200 rounded-md px-2.5 py-1 inline-flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-[#B5446E] shrink-0" />
                            <span>
                              Entrega: <strong>{SHIPPING_STATUS_LABELS[order.shippingStatus || 'preparando']}</strong>
                              {order.trackingCarrier ? ` · ${normalizeCarrierDisplay(order.trackingCarrier)}` : ''}
                              {order.trackingNumber ? ` · Guía: ${order.trackingNumber}` : ''}
                            </span>
                          </p>
                        </div>

                        {/* Dedicated Casillas: Total, Abono & Saldo Pendiente */}
                        <div className="flex flex-col items-stretch lg:items-end gap-3 shrink-0">
                          <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="px-3 py-2 bg-white border border-stone-200 rounded-lg min-w-[92px]">
                              <p className="text-[10px] text-stone-500 font-medium">Total Venta</p>
                              <p className="text-xs sm:text-sm font-semibold text-stone-900 tabular-nums mt-0.5">
                                {formatCurrency(order.total, storeConfig.currency)}
                              </p>
                            </div>
                            <div className="px-3 py-2 bg-emerald-50 border border-emerald-300 rounded-lg min-w-[92px]">
                              <p className="text-[10px] text-emerald-800 font-semibold">
                                Valor del Abono
                              </p>
                              <p className="text-xs sm:text-sm font-bold text-emerald-900 tabular-nums mt-0.5">
                                {formatCurrency(paid, storeConfig.currency)}
                              </p>
                            </div>
                            <div className="px-3 py-2 bg-amber-200 border-2 border-amber-500 rounded-lg min-w-[96px]">
                              <p className="text-[10px] text-amber-950 font-bold">
                                Saldo Pendiente
                              </p>
                              <p className="text-xs sm:text-sm font-extrabold text-amber-950 tabular-nums mt-0.5">
                                {formatCurrency(balance, storeConfig.currency)}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openTrackingModal(order)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B5446E] bg-white border border-[#E7C2D1] rounded-lg hover:bg-[#FDF2F6] whitespace-nowrap cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>Recorrido y Guía</span>
                            </button>

                            {order.shippingStatus !== 'entregado' && (
                              <button
                                type="button"
                                disabled={quickUpdatingOrderId === order.id}
                                onClick={() =>
                                  void handleQuickUpdateShippingStep(
                                    order,
                                    'entregado',
                                    inferDefaultCarrierForOrder(order)
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {quickUpdatingOrderId === order.id ? 'Guardando...' : 'Cerrar Entrega'}
                                </span>
                              </button>
                            )}

                            <a
                              href={waInstallmentUrl}
                              target={waTarget}
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F7A4C] bg-white border border-emerald-300 rounded-lg hover:bg-emerald-50 whitespace-nowrap"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Recordar por WhatsApp</span>
                            </a>

                            {order.customerEmail && (
                              <button
                                type="button"
                                disabled={sendingReminderOrderId === order.id}
                                onClick={() => void handleSendManualInstallmentGmail(order)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                              >
                                <Mail className="w-3.5 h-3.5 text-[#B5446E]" />
                                <span>
                                  {sendingReminderOrderId === order.id
                                    ? 'Enviando...'
                                    : 'Enviar aviso Gmail'}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setReturningOrder(order)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Devolución / Anular</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setSettlingOrder(order)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 whitespace-nowrap cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Registrar 2° Pago / Saldar</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CLOSED SALES HISTORY (100% PAID) */}
          {activeTab === 'history' && (
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900">
                    Ventas Cerradas (100% Pagadas)
                  </h1>
                  <p className="mt-1 text-sm text-stone-600">
                    Ventas ya saldadas en su totalidad, separadas de las compras en Dos Contados con saldo pendiente.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Estado de ventas en historial"
                    value={historyStatusFilter}
                    onChange={(e) => setHistoryStatusFilter(e.target.value as 'paid' | 'cancelled')}
                    className="px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg font-medium"
                  >
                    <option value="paid">Solo 100% Pagadas ({paidClosedOrders.length})</option>
                    <option value="cancelled">Devoluciones / Anuladas ({cancelledOrders.length})</option>
                  </select>
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Buscar código, cliente o producto..."
                    className="px-3 py-2 text-xs border border-stone-300 rounded-lg w-56"
                  />
                  <select
                    value={historyMethodFilter}
                    onChange={(e) => setHistoryMethodFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                  >
                    <option value="Todos">Todos los pagos</option>
                    <option value="Transferencia / Nequi">Transferencia / Nequi</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Tarjeta">Tarjeta</option>
                  </select>
                  {workspaceConfig.spreadsheetId && (
                    <button
                      type="button"
                      onClick={handleSyncAllSheetsConfirmed}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Sincronizar Sheets</span>
                    </button>
                  )}
                </div>
              </div>

              {installmentPendingOrders.length > 0 && (
                <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                  <span>
                    Hay <strong>{installmentPendingOrders.length}</strong> compra(s) en <strong>Dos Contados</strong> con saldo pendiente por{' '}
                    <strong>{formatCurrency(installmentsTotals.totalBalance, storeConfig.currency)}</strong> (se mantienen separadas hasta que salden el 100%).
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('installments')}
                    className="px-3 py-1 font-semibold text-amber-950 bg-amber-200 border border-amber-400 rounded-md hover:bg-amber-300 cursor-pointer"
                  >
                    Ir a Cuentas por Cobrar
                  </button>
                </div>
              )}

              {filteredHistory.length === 0 ? (
                <div className="p-12 text-center text-sm text-stone-600">
                  Aún no hay ventas cerradas al 100% que coincidan con el filtro.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#FDF2F6] border-b border-stone-200 text-xs text-stone-600">
                        <th className="py-3 px-4 font-semibold">Código / Fecha</th>
                        <th className="py-3 px-4 font-semibold">Cliente</th>
                        <th className="py-3 px-4 font-semibold">Productos</th>
                        <th className="py-3 px-4 font-semibold">Pago / Estado</th>
                        <th className="py-3 px-4 font-semibold text-right">Total</th>
                        <th className="py-3 px-4 font-semibold text-right">Ganancia</th>
                        <th className="py-3 px-4 font-semibold text-right">Workspace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredHistory.map((order) => (
                        <tr key={order.id} className="hover:bg-[#FDF2F6]/60">
                          <td className="py-3 px-4 align-top">
                            <p className="font-mono text-xs font-medium text-stone-900">
                              {order.orderCode}
                            </p>
                            <p className="text-[11px] text-stone-500 mt-0.5">
                              {formatDateShort(order.closedAt || order.createdAt)}
                            </p>
                          </td>
                          <td className="py-3 px-4 align-top">
                            <p className="font-medium text-stone-900">{order.customerName}</p>
                            <p className="text-xs text-stone-500">{order.customerPhone}</p>
                            {order.customerAddress && (
                              <a
                                href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Abrir recorrido en Google Maps"
                                className="mt-1 inline-flex items-start gap-1 text-[11px] text-[#B5446E] hover:underline max-w-[230px]"
                              >
                                <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                                <span className="line-clamp-2">{order.customerAddress}</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0 mt-0.5" />
                              </a>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top text-xs text-stone-700 max-w-[240px]">
                            {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                          </td>
                          <td className="py-3 px-4 align-top text-xs space-y-1">
                            {order.status === 'closed' ? (
                              <>
                                <select
                                  aria-label={`Método de pago ${order.orderCode}`}
                                  value={order.paymentMethod}
                                  onChange={async (e) => {
                                    const nextMethod = e.target.value as PaidPaymentMethod;
                                    try {
                                      await updateDoc(doc(db, 'orders', order.id), {
                                        paymentMethod: nextMethod,
                                        updatedAt: serverTimestamp(),
                                      });
                                      setStatusBanner({
                                        type: 'success',
                                        text: `Pago de ${order.orderCode} actualizado a ${nextMethod}.`,
                                      });
                                    } catch (err) {
                                      handleFirestoreError(
                                        err,
                                        OperationType.UPDATE,
                                        `orders/${order.id}`
                                      );
                                    }
                                  }}
                                  className="px-2 py-1 text-xs font-medium text-emerald-900 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#B5446E]/30"
                                >
                                  <option value="Transferencia / Nequi">Nequi / Transferencia</option>
                                  <option value="Efectivo">Efectivo</option>
                                  <option value="Tarjeta">Tarjeta</option>
                                </select>
                                {order.paymentPlan === 'dos_contados' && (
                                  <span className="block w-fit px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                                    2 Contados · Saldado 100%
                                  </span>
                                )}
                                {(order.discount || 0) > 0 && (
                                  <span className="block w-fit px-2 py-0.5 text-[10px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 rounded">
                                    Descuento: −{formatCurrency(order.discount, storeConfig.currency)}
                                  </span>
                                )}
                                {order.paymentPlan !== 'dos_contados' && (
                                  <button
                                    type="button"
                                    onClick={() => openCloseSaleModal(order, 'dos_contados')}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-amber-950 bg-amber-100 border border-amber-300 rounded hover:bg-amber-200 cursor-pointer whitespace-nowrap"
                                  >
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>Pasar a 2 Contados</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <div className="space-y-1">
                                <span className="inline-block px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200 rounded">
                                  Anulada / Devuelta
                                </span>
                                {(order.refundedAmount ?? 0) > 0 && (
                                  <p className="text-[11px] text-stone-600 tabular-nums">
                                    Abono devuelto: {formatCurrency(order.refundedAmount || 0, storeConfig.currency)}
                                  </p>
                                )}
                                {order.stockRestored && (
                                  <p className="text-[10px] text-emerald-700">Stock devuelto al inventario</p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-semibold text-stone-900 tabular-nums">
                            {formatCurrency(order.total, storeConfig.currency)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-medium text-emerald-800 tabular-nums">
                            {order.status === 'closed'
                              ? formatCurrency(order.netProfit, storeConfig.currency)
                              : '—'}
                          </td>
                          <td className="py-3 px-4 align-top text-right">
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <div className="inline-flex items-center justify-end gap-2">
                                {order.status === 'closed' && (
                                  <button
                                    type="button"
                                    onClick={() => openTrackingModal(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded hover:bg-[#F8E4EC] cursor-pointer whitespace-nowrap"
                                  >
                                    <Truck className="w-3 h-3" />
                                    <span>{order.trackingNumber ? 'Recorrido / Guía' : 'Recorrido'}</span>
                                  </button>
                                )}
                                <span
                                  className={`text-[11px] ${
                                    order.sheetsSynced ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {order.sheetsSynced ? 'En Sheets' : 'Sin Sheets'}
                                </span>
                                {order.customerEmail && !order.gmailSent && order.status === 'closed' && (
                                  <button
                                    type="button"
                                    title="Enviar recibo por Gmail"
                                    onClick={() => handleSendGmailManualConfirmed(order)}
                                    className="p-1.5 text-stone-600 hover:text-stone-900 border border-stone-200 rounded bg-white cursor-pointer"
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              {(order.trackingNumber || (order.shippingStatus && order.shippingStatus !== 'recibido')) && (
                                <span className="text-[10px] font-mono text-stone-600">
                                  {SHIPPING_STATUS_LABELS[order.shippingStatus || 'recibido']}
                                  {order.trackingNumber ? ` · #${order.trackingNumber}` : ''}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2B: DEDICATED SHIPPING JOURNEY (RECORRIDO) & CARRIER GUIDES */}
          {activeTab === 'shipping' && (
            <div className="space-y-6">
              <div className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900 flex items-center gap-2.5">
                    <Truck className="w-6 h-6 text-[#B5446E]" />
                    <span>Envíos, Recorrido y Guías</span>
                  </h1>
                  <p className="mt-1 text-sm text-stone-600 max-w-2xl">
                    Actualiza en 1 clic el recorrido que ve el cliente en tiempo real: <strong>Preparando → Empacando → Se despacha → Va en camino → Entrega final</strong>. Funciona tanto para <strong>entrega personal / domicilio en Cali</strong> como para <strong>envíos por Servientrega u otra transportadora</strong> con número de guía.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label="Filtrar envíos por estado"
                    value={shippingFilter}
                    onChange={(e) =>
                      setShippingFilter(e.target.value as 'active' | 'delivered' | 'all')
                    }
                    className="px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg font-medium"
                  >
                    <option value="active">En proceso ({activeShipmentOrders.length})</option>
                    <option value="delivered">Entrega final completada</option>
                    <option value="all">Todos los pedidos</option>
                  </select>
                  <input
                    type="text"
                    value={shippingSearch}
                    onChange={(e) => setShippingSearch(e.target.value)}
                    placeholder="Buscar código, cliente, ciudad o guía..."
                    className="px-3 py-2 text-xs border border-stone-300 rounded-lg w-56"
                  />
                </div>
              </div>

              <CurrentOriginBar
                origin={currentOrigin}
                gpsLoading={gpsLoading}
                gpsError={gpsError}
                onRefreshGps={() => refreshGpsLocation(false)}
                onSetManualOrigin={setManualOrigin}
                onClearOrigin={clearOrigin}
              />

              {filteredShippingOrders.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-xl p-12 text-center space-y-2">
                  <Truck className="w-8 h-8 text-stone-400 mx-auto" />
                  <p className="text-base font-display font-semibold text-stone-900">
                    No hay pedidos en esta vista de envíos
                  </p>
                  <p className="text-xs text-stone-600">
                    Cambia el filtro superior a «Todos los pedidos» o espera a que entren pedidos nuevos.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {filteredShippingOrders.map((order) => {
                    const currentStatus = order.shippingStatus || 'recibido';
                    const stepIdx = SHIPPING_TIMELINE_STEPS.findIndex(
                      (s) => s.status === currentStatus
                    );
                    const carrierLabel = inferDefaultCarrierForOrder(order);
                    const isLocal = isLocalDeliveryCarrier(carrierLabel);
                    const isUpdating = quickUpdatingOrderId === order.id;

                    return (
                      <div
                        key={order.id}
                        className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-2xs"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-stone-900">
                                {order.orderCode}
                              </span>
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                                  order.status === 'pending'
                                    ? 'bg-stone-100 text-stone-700 border-stone-200'
                                    : (order.balanceDue ?? 0) > 0
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                              >
                                {order.status === 'pending'
                                  ? 'Pendiente WhatsApp'
                                  : (order.balanceDue ?? 0) > 0
                                    ? '2 Contados (Saldo Pendiente)'
                                    : 'Venta Cerrada'}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border ${
                                  isLocal
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-[#FDF2F6] text-[#B5446E] border-[#E7C2D1]'
                                }`}
                              >
                                {isLocal ? (
                                  <UserCheck className="w-3 h-3" />
                                ) : (
                                  <Truck className="w-3 h-3" />
                                )}
                                <span>{carrierLabel}</span>
                              </span>
                              {order.trackingNumber && (
                                <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-stone-900 text-white rounded">
                                  Guía: {order.trackingNumber}
                                </span>
                              )}
                              {order.receivedByName && (
                                <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-emerald-900 border border-emerald-300 rounded">
                                  Recibió: {order.receivedByName}
                                </span>
                              )}
                            </div>

                            <h3 className="text-base font-semibold text-stone-900">
                              {order.customerName}{' '}
                              <span className="text-xs font-normal text-stone-500">
                                ({order.customerPhone})
                              </span>
                            </h3>
                            {order.customerAddress ? (
                              <a
                                href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Abrir recorrido en Google Maps"
                                className="inline-flex items-start gap-1.5 text-xs text-stone-700 hover:text-[#B5446E] bg-[#FDF2F6]/80 border border-[#E7C2D1] rounded-lg px-2.5 py-1.5 transition-colors group"
                              >
                                <MapPin className="w-3.5 h-3.5 text-[#B5446E] shrink-0 mt-0.5" />
                                <span className="group-hover:underline">{order.customerAddress}</span>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-white bg-[#B5446E] rounded shrink-0">
                                  <span>Ver recorrido Maps</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </span>
                              </a>
                            ) : (
                              <p className="text-xs text-stone-500 flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                <span>Dirección por confirmar</span>
                              </p>
                            )}
                            <p className="text-xs text-stone-700">
                              {order.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {currentStatus !== 'entregado' ? (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  void handleQuickUpdateShippingStep(
                                    order,
                                    'entregado',
                                    carrierLabel,
                                    receivedByDrafts[order.id]
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {isUpdating ? 'Cerrando entrega...' : 'Cerrar Entrega Final'}
                                </span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 rounded-lg whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                <span>¡Entrega final cerrada!</span>
                              </span>
                            )}

                            {justDeliveredIds[order.id] && shippingFilter === 'active' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setJustDeliveredIds((prev) => {
                                    const next = { ...prev };
                                    delete next[order.id];
                                    return next;
                                  })
                                }
                                className="px-2.5 py-2 text-[11px] font-medium text-stone-600 bg-stone-100 border border-stone-200 rounded-lg hover:bg-stone-200 cursor-pointer whitespace-nowrap"
                              >
                                Ocultar de pendientes
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openTrackingModal(order)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>
                                {isLocal ? 'Domiciliario / Guía' : 'Editar Guía Servientrega'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleCopyCustomerTrackingLink(order.orderCode)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer whitespace-nowrap"
                            >
                              {copiedTrackingLinkCode === order.orderCode ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>¡Link copiado!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-[#B5446E]" />
                                  <span>Copiar link recorrido</span>
                                </>
                              )}
                            </button>

                            <a
                              href={buildOwnerTrackingWhatsAppUrl({
                                customerPhone: order.customerPhone,
                                customerName: order.customerName,
                                orderCode: order.orderCode,
                                shippingStatusLabel: SHIPPING_STATUS_LABELS[currentStatus],
                                carrier: carrierLabel,
                                trackingNumber: order.trackingNumber || '',
                                trackingUrl: resolveCarrierTrackingUrl(
                                  carrierLabel,
                                  order.trackingUrl
                                ),
                                statusNote: order.trackingNote || '',
                                receivedByName: (
                                  receivedByDrafts[order.id] ??
                                  order.receivedByName ??
                                  ''
                                ).trim(),
                                storeName: storeConfig.storeName,
                              })}
                              target={waTarget}
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1F7A4C] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Enviar al Cliente</span>
                            </a>
                          </div>
                        </div>

                        {/* Interactive 6-step clickable Recorrido */}
                        <div className="pt-2 border-t border-stone-100">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                              Toca el paso actual del recorrido (se actualiza al instante para el cliente):
                            </span>
                            {isUpdating && (
                              <span className="text-[11px] text-[#B5446E] font-medium">
                                Guardando paso...
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                            {SHIPPING_TIMELINE_STEPS.map((step, idx) => {
                              const isCurrent = step.status === currentStatus;
                              const isDone = stepIdx > idx || (currentStatus === 'entregado' && idx === stepIdx);
                              return (
                                <button
                                  key={step.status}
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() =>
                                    void handleQuickUpdateShippingStep(
                                      order,
                                      step.status,
                                      carrierLabel,
                                      receivedByDrafts[order.id]
                                    )
                                  }
                                  className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer disabled:opacity-60 ${
                                    isCurrent
                                      ? step.status === 'entregado'
                                        ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                                        : 'bg-[#B5446E] text-white border-[#99345A] shadow-xs'
                                      : isDone
                                        ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                        : 'bg-stone-50 text-stone-700 border-stone-200 hover:border-[#B5446E] hover:bg-[#FDF2F6]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-bold opacity-80">
                                      {idx + 1}. {step.shortLabel}
                                    </span>
                                    {(isDone || isCurrent) && <Check className="w-3 h-3 shrink-0" />}
                                  </div>
                                  <p className="text-[11px] font-semibold leading-tight mt-0.5 truncate">
                                    {step.title}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {/* Editable Recipient & Final Delivery Completion Box */}
                          {(() => {
                            const draftRecipient =
                              receivedByDrafts[order.id] ?? order.receivedByName ?? '';
                            const isDelivered = currentStatus === 'entregado';
                            const cardMsg = shippingCardFeedback[order.id];
                            return (
                              <div
                                className={`mt-3 p-3.5 border rounded-xl space-y-2.5 ${
                                  isDelivered
                                    ? 'bg-emerald-50/80 border-emerald-300'
                                    : 'bg-stone-50 border-stone-200'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span
                                    className={`text-xs font-semibold flex items-center gap-1.5 ${
                                      isDelivered ? 'text-emerald-950' : 'text-stone-800'
                                    }`}
                                  >
                                    <UserCheck
                                      className={`w-4 h-4 shrink-0 ${
                                        isDelivered ? 'text-emerald-700' : 'text-[#B5446E]'
                                      }`}
                                    />
                                    <span>
                                      {isDelivered
                                        ? 'Entrega final cerrada · ¿Quién recibió el pedido?'
                                        : 'Cierre de entrega final · ¿Quién recibe / recibió el pedido?'}
                                    </span>
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {!isDelivered ? (
                                      <button
                                        type="button"
                                        disabled={isUpdating}
                                        onClick={() =>
                                          void handleQuickUpdateShippingStep(
                                            order,
                                            'entregado',
                                            carrierLabel,
                                            draftRecipient
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>
                                          {isUpdating ? 'Cerrando...' : 'Cerrar Entrega Final ahora'}
                                        </span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={isUpdating}
                                        onClick={() =>
                                          void handleQuickUpdateShippingStep(
                                            order,
                                            'en_camino',
                                            carrierLabel,
                                            draftRecipient
                                          )
                                        }
                                        className="px-2 py-0.5 text-[11px] font-medium bg-white text-stone-700 border border-stone-300 rounded hover:bg-stone-100 cursor-pointer"
                                      >
                                        Reabrir (Va en camino)
                                      </button>
                                    )}
                                    {[
                                      { label: `Cliente (${order.customerName.split(' ')[0]})`, value: order.customerName },
                                      { label: 'Recepción', value: 'Recepción - ' },
                                      { label: 'Portería', value: 'Portería - ' },
                                      { label: 'Familiar', value: 'Familiar - ' },
                                    ].map((preset) => (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        onClick={() =>
                                          setReceivedByDrafts((prev) => ({
                                            ...prev,
                                            [order.id]: preset.value,
                                          }))
                                        }
                                        className="px-2 py-0.5 text-[11px] font-medium bg-white text-emerald-900 border border-emerald-300 rounded hover:bg-emerald-100 cursor-pointer"
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    maxLength={80}
                                    value={draftRecipient}
                                    onChange={(e) =>
                                      setReceivedByDrafts((prev) => ({
                                        ...prev,
                                        [order.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Ej. Recepción - María, Portería - Carlos, o nombre de quien recibió"
                                    className="flex-1 px-3 py-2 text-xs bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                                  />
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() =>
                                      void handleQuickUpdateShippingStep(
                                        order,
                                        'entregado',
                                        carrierLabel,
                                        draftRecipient
                                      )
                                    }
                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>
                                      {isDelivered
                                        ? 'Guardar quien recibió'
                                        : 'Entregar y guardar quien recibió'}
                                    </span>
                                  </button>
                                  <a
                                    href={buildOwnerTrackingWhatsAppUrl({
                                      customerPhone: order.customerPhone,
                                      customerName: order.customerName,
                                      orderCode: order.orderCode,
                                      shippingStatusLabel: SHIPPING_STATUS_LABELS['entregado'],
                                      carrier: carrierLabel,
                                      trackingNumber: order.trackingNumber || '',
                                      trackingUrl: resolveCarrierTrackingUrl(
                                        carrierLabel,
                                        order.trackingUrl
                                      ),
                                      statusNote: order.trackingNote || '',
                                      receivedByName: draftRecipient.trim(),
                                      storeName: storeConfig.storeName,
                                    })}
                                    target={waTarget}
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1F7A4C] bg-white border border-emerald-400 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>Avisar al cliente</span>
                                  </a>
                                </div>
                                {cardMsg && (
                                  <p
                                    className={`text-xs font-medium px-2.5 py-1.5 rounded-lg border ${
                                      cardMsg.type === 'success'
                                        ? 'bg-emerald-100 text-emerald-950 border-emerald-300'
                                        : 'bg-red-50 text-red-900 border-red-200'
                                    }`}
                                  >
                                    {cardMsg.text}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CATALOG, PRICES, PHOTOS & INVENTORY */}
          {activeTab === 'inventory' && (
            <div className="space-y-6">
              <div className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900">
                    Catálogo, Precios, Fotos e Inventario
                  </h1>
                  <p className="mt-1 text-sm text-stone-600">
                    Agrega aquí tus perfumes y accesorios reales con su valor unitario, valor al público, fotos y stock.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {sampleProductsInDb.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRemoveStarterSamples}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Quitar catálogo de muestra ({sampleProductsInDb.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingProduct({ product: null, isNew: true })}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar Perfume o Accesorio</span>
                  </button>
                </div>
              </div>

              {/* Direct Shortcut Strip to Marketing, Temporadas, Combos & Regalo */}
              <div className="bg-white border border-[#E7C2D1] rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-stone-700">
                  <p className="font-semibold text-stone-900 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#B5446E]" />
                    <span>¿Buscas Temporadas (Diciembre, San Valentín, Amor y Amistad), Combos o Regalo?</span>
                  </p>
                  <p className="text-stone-600 mt-0.5">
                    Están en la pestaña <strong>Marketing y Temporadas</strong> del menú izquierdo para que solo tú puedas activarlos o desactivarlos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('marketing')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Abrir Marketing y Temporadas</span>
                </button>
              </div>

              {/* Customer-Only Catalog Link vs Owner Main Page Card */}
              <div className="bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-[#B5446E]" />
                      <span>Catálogo (Para Clientes) vs. Página Principal (Dueño)</span>
                    </p>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Envía a tus clientes el link de <strong>Catálogo</strong> (<code>/?catalogo</code>, sin acceso de dueño) y guarda la <strong>Página Principal</strong> para entrar tú como dueño.
                    </p>
                  </div>
                  {onPreviewCustomerCatalog && (
                    <button
                      type="button"
                      onClick={onPreviewCustomerCatalog}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#B5446E]" />
                      <span>Ver Catálogo cliente</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#B5446E]">
                    1. Catálogo (Para enviar a clientes)
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      readOnly
                      value={customerCatalogUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Enlace público del catálogo para clientes"
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded-lg text-stone-800"
                    />
                    <button
                      type="button"
                      onClick={handleCopyCatalogLink}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedCatalogLink ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>¡Catálogo copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Catálogo</span>
                        </>
                      )}
                    </button>
                    <a
                      href={buildWhatsAppDirectUrl(
                        '',
                        `Hola! Te comparto el catálogo de ${storeConfig.storeName}: ${customerCatalogUrl}`,
                        waLaunchMode as WhatsAppLaunchMode
                      )}
                      target={waTarget}
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1F7A4C] rounded-lg hover:bg-[#18633D] whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Enviar por WhatsApp</span>
                    </a>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E7C2D1]/70 space-y-2">
                  <p className="text-xs font-semibold text-stone-800">
                    2. Página Principal (Tu acceso como Dueño)
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      readOnly
                      value={ownerMainUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Enlace de Página Principal para el Dueño"
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded-lg text-stone-700"
                    />
                    <button
                      type="button"
                      onClick={handleCopyMainLink}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedMainLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          <span className="text-emerald-800">¡Principal copiada!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Página Principal</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Cali Delivery Fee & National Free Shipping Bar in Inventory/Catalog */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-stone-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                      <Truck className="w-4 h-4 text-[#B5446E]" />
                      <span>Domicilio Cali urbana en el catálogo</span>
                    </p>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formCaliFreeDelivery}
                        onChange={(e) => void toggleCaliFreeDelivery(e.target.checked)}
                        className="rounded border-stone-300"
                      />
                      <span>Domicilio GRATIS en Cali</span>
                    </label>
                  </div>
                  <p className="text-xs text-stone-600">
                    Activo ahora en catálogo:{' '}
                    <strong className="text-stone-900 tabular-nums">
                      {storeConfig.caliFreeDelivery || Number(storeConfig.caliDeliveryFee ?? 10000) === 0
                        ? 'Gratis ($0)'
                        : formatCurrency(Number(storeConfig.caliDeliveryFee ?? 10000), storeConfig.currency)}
                    </strong>
                    .
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formCaliDeliveryFee}
                      onChange={(e) => setFormCaliDeliveryFee(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void saveCaliDeliveryFee(formCaliDeliveryFee);
                        }
                      }}
                      placeholder="3000"
                      aria-label="Valor domicilio Cali urbana"
                      className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums bg-white"
                    />
                    <button
                      type="button"
                      disabled={savingDeliveryFee}
                      onClick={() => void saveCaliDeliveryFee(formCaliDeliveryFee)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {savingDeliveryFee ? 'Actualizando...' : 'Actualizar domicilio'}
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#B5446E]" />
                      <span>Envío nacional GRATIS (otras ciudades)</span>
                    </p>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formNatFreeEnabled}
                        onChange={(e) =>
                          void saveNationalFreeShippingConfig(e.target.checked, formNatFreeMin)
                        }
                        className="rounded border-stone-300"
                      />
                      <span>Mostrar aviso</span>
                    </label>
                  </div>
                  <p className="text-xs text-stone-600">
                    {natFreeSavedBadge ? (
                      <span className="text-emerald-800 font-medium">{natFreeSavedBadge}</span>
                    ) : (
                      <>
                        Activo en catálogo:{' '}
                        <strong className="text-stone-900 tabular-nums">
                          {storeConfig.nationalFreeShippingEnabled !== false
                            ? `Gratis desde ${formatCurrency(
                                Number(storeConfig.nationalFreeShippingMinAmount ?? 200000),
                                storeConfig.currency
                              )} (o 2+ perfumes)`
                            : 'Desactivado'}
                        </strong>
                        .
                      </>
                    )}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formNatFreeMin}
                      onChange={(e) => {
                        setFormNatFreeMin(e.target.value);
                        setNatFreeSavedBadge(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void saveNationalFreeShippingConfig(formNatFreeEnabled, formNatFreeMin);
                        }
                      }}
                      placeholder="200000"
                      aria-label="Monto mínimo envío nacional gratis"
                      className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums bg-white"
                    />
                    <button
                      type="button"
                      disabled={savingNatFree}
                      onClick={() =>
                        void saveNationalFreeShippingConfig(formNatFreeEnabled, formNatFreeMin)
                      }
                      className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {savingNatFree ? 'Actualizando...' : 'Actualizar monto'}
                    </button>
                  </div>
                </div>
              </div>

              {lowStockProducts.length > 0 && (
                <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                  <strong>Alerta de reposición:</strong>{' '}
                  {lowStockProducts
                    .map((p) => `${p.name} (${p.stock} uds.)`)
                    .join(' · ')}
                </div>
              )}

              <div className="px-4 py-3 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl text-xs text-stone-700 flex items-start gap-2.5">
                <Tag className="w-4 h-4 text-[#B5446E] shrink-0 mt-0.5" />
                <p className="leading-snug">
                  <strong>Sincronización automática de precios:</strong> Cuando actualizas el precio aquí en Inventario (tocando el precio o con <strong>Editar</strong>), se actualiza al instante en <strong>Catálogo</strong>, <strong>Marketing / Ofertas</strong> y <strong>Combos</strong>. Los pedidos ya recibidos, cuentas en <strong>2 Contados</strong>, <strong>Ventas Cerradas</strong> y <strong>Contabilidad</strong> conservan intacto el precio o descuento con que se vendieron.
                </p>
              </div>

              <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-stone-200 space-y-3 bg-[#FFFDFD]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-stone-700">
                      Filtrar por público (Mujer / Hombre / Unisex):
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['Todos', 'Mujer', 'Hombre', 'Unisex'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setInventoryGenderFilter(g)}
                          className={`px-3 py-1 text-xs rounded-md border cursor-pointer ${
                            inventoryGenderFilter === g
                              ? 'bg-stone-900 text-white border-stone-900 font-semibold'
                              : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'todos', label: `Todos (${products.length})` },
                          {
                            id: 'visibles',
                            label: `Visibles (${products.filter((p) => p.active !== false).length})`,
                          },
                          {
                            id: 'ocultos',
                            label: `Ocultos (${products.filter((p) => p.active === false).length})`,
                          },
                          {
                            id: 'agotados',
                            label: `Agotados (${products.filter((p) => p.stock <= 0).length})`,
                          },
                        ] as const
                      ).map((vis) => (
                        <button
                          key={vis.id}
                          type="button"
                          onClick={() => setInventoryVisibilityFilter(vis.id)}
                          className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                            inventoryVisibilityFilter === vis.id
                              ? 'bg-[#B5446E] text-white border-[#B5446E] font-semibold'
                              : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                          }`}
                        >
                          {vis.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-stone-700 bg-stone-50 border border-stone-200 rounded-md cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formAutoHideOutOfStock}
                          disabled={savingMarketing}
                          onChange={(e) => {
                            const nextVal = e.target.checked;
                            setFormAutoHideOutOfStock(nextVal);
                            void handleSaveMarketingConfig(
                              nextVal
                                ? 'Auto-ocultado activado: los productos con stock en 0 se ocultan solos del catálogo sin eliminarse.'
                                : 'Auto-ocultado desactivado: los productos con stock en 0 vuelven a verse según su estado.',
                              { autoHideOutOfStock: nextVal }
                            );
                          }}
                          className="rounded border-stone-300"
                        />
                        <span>Ocultar automáticamente agotados (stock = 0)</span>
                      </label>

                      {products.some((p) => p.stock <= 0 && p.active !== false) && (
                        <button
                          type="button"
                          disabled={hidingOutOfStockBulk}
                          onClick={() => void handleHideAllOutOfStock()}
                          className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>
                            {hidingOutOfStockBulk
                              ? 'Ocultando...'
                              : `Ocultar agotados (${products.filter((p) => p.stock <= 0 && p.active !== false).length})`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {products.length === 0 ? (
                  <div className="p-12 text-center space-y-4">
                    <p className="text-base font-display font-semibold text-stone-900">
                      Aún no has agregado tus perfumes ni accesorios
                    </p>
                    <p className="text-sm text-stone-600 max-w-md mx-auto">
                      Quitamos los productos de muestra. Empieza cargando los perfumes y accesorios que realmente vendes con su foto, valor unitario de compra y valor al público.
                    </p>
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ product: null, isNew: true })}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Agregar mi primer Perfume o Accesorio</span>
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#FDF2F6] border-b border-stone-200 text-xs text-stone-600">
                          <th className="py-3 px-4 font-semibold">Producto</th>
                          <th className="py-3 px-4 font-semibold">Categoría</th>
                          <th className="py-3 px-4 font-semibold">Público</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor al Público</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor Unitario (Compra)</th>
                          <th className="py-3 px-4 font-semibold text-right">Diferencia</th>
                          <th className="py-3 px-4 font-semibold text-center">Stock</th>
                          <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {products
                          .filter(
                            (p) =>
                              inventoryGenderFilter === 'Todos' ||
                              (p.gender || 'Unisex') === inventoryGenderFilter
                          )
                          .filter((p) => {
                            if (inventoryVisibilityFilter === 'visibles') return p.active !== false;
                            if (inventoryVisibilityFilter === 'ocultos') return p.active === false;
                            if (inventoryVisibilityFilter === 'agotados') return p.stock <= 0;
                            return true;
                          })
                          .map((prod) => {
                            const margin = prod.price - prod.cost;
                            const isVisible = prod.active !== false;
                            return (
                              <tr
                                key={prod.id}
                                className={`hover:bg-[#FDF2F6]/60 ${
                                  !isVisible ? 'bg-stone-50/80 opacity-75' : ''
                                }`}
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-3">
                                    <div className="w-12 h-10 rounded-md overflow-hidden border border-stone-200 bg-[#FDF2F6] shrink-0">
                                      <ProductImage
                                        src={prod.imageUrl}
                                        alt={prod.name}
                                        category={prod.category}
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-semibold text-stone-900 truncate max-w-[200px]">
                                        {prod.name}
                                      </p>
                                      <p className="text-[11px] font-mono text-stone-500">
                                        {prod.sku} ·{' '}
                                        <span
                                          className={
                                            isVisible
                                              ? 'text-emerald-700 font-semibold'
                                              : 'text-amber-700 font-semibold'
                                          }
                                        >
                                          {isVisible ? 'Visible' : 'Oculto (sin eliminar)'}
                                        </span>
                                        {prod.stock <= 0 ? ' · AGOTADO' : ''}
                                        {prod.promoActive ? ' · EN OFERTA' : ''}
                                      </p>
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={savingBestSellerId === prod.id}
                                          onClick={() => void handleQuickToggleBestSeller(prod)}
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors cursor-pointer ${
                                            prod.isBestSeller
                                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                                              : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                                          }`}
                                          title="Activar o quitar insignia de Más Vendido"
                                        >
                                          <Award className="w-3 h-3" />
                                          <span>{prod.isBestSeller ? 'Más Vendido' : 'Marcar Más Vendido'}</span>
                                        </button>
                                        {prod.occasionTag && (
                                          <span className="px-2 py-0.5 text-[10px] font-medium bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded">
                                            Ocasión: {prod.occasionTag}
                                          </span>
                                        )}
                                        {prod.variants && prod.variants.length > 0 && (
                                          <span className="px-2 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-700 border border-stone-200 rounded">
                                            {prod.variants.length}{' '}
                                            {prod.variantMode === 'color' ? 'colores' : 'refs'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-1.5 inline-flex items-center gap-0.5 p-0.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md md:hidden">
                                        {(['Mujer', 'Hombre', 'Unisex'] as const).map((g) => {
                                          const activeGender = (prod.gender || 'Unisex') === g;
                                          return (
                                            <button
                                              key={g}
                                              type="button"
                                              disabled={savingGenderId === prod.id}
                                              onClick={() => void handleQuickGenderUpdate(prod, g)}
                                              className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                                                activeGender
                                                  ? 'bg-[#B5446E] text-white'
                                                  : 'text-stone-700 hover:bg-white'
                                              }`}
                                            >
                                              {g}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-stone-700">{prod.category}</td>
                                <td className="py-3 px-4">
                                  <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-md">
                                    {(['Mujer', 'Hombre', 'Unisex'] as const).map((g) => {
                                      const activeGender = (prod.gender || 'Unisex') === g;
                                      return (
                                        <button
                                          key={g}
                                          type="button"
                                          disabled={savingGenderId === prod.id}
                                          onClick={() => void handleQuickGenderUpdate(prod, g)}
                                          className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                                            activeGender
                                              ? 'bg-[#B5446E] text-white'
                                              : 'text-stone-700 hover:bg-white'
                                          }`}
                                        >
                                          {g}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-right font-semibold text-stone-900 tabular-nums">
                                  {editingPriceId === prod.id ? (
                                    <div className="flex flex-col items-end gap-1.5">
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={priceDraftValue}
                                        onChange={(e) => setPriceDraftValue(e.target.value)}
                                        aria-label={`Precio al público ${prod.name}`}
                                        className="w-28 px-2 py-1 text-xs text-right border border-[#B5446E] rounded bg-white tabular-nums"
                                      />
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={savingPriceId === prod.id}
                                          onClick={() => void handleQuickSaveProductPricing(prod)}
                                          className="px-2 py-0.5 text-[10px] font-semibold text-white bg-stone-900 rounded hover:bg-stone-800 cursor-pointer"
                                        >
                                          {savingPriceId === prod.id ? '...' : 'Guardar'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingPriceId(null)}
                                          className="px-2 py-0.5 text-[10px] text-stone-600 bg-stone-100 rounded hover:bg-stone-200 cursor-pointer"
                                        >
                                          Cancelar
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPriceId(prod.id);
                                        setPriceDraftValue(String(prod.price));
                                        setCostDraftValue(String(prod.cost));
                                      }}
                                      title="Toca para editar precio rápido"
                                      className="inline-flex items-center gap-1 hover:text-[#B5446E] cursor-pointer group"
                                    >
                                      <span>{formatCurrency(prod.price, storeConfig.currency)}</span>
                                      <Pencil className="w-3 h-3 text-stone-400 group-hover:text-[#B5446E]" />
                                    </button>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right text-stone-600 tabular-nums">
                                  {editingPriceId === prod.id ? (
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={costDraftValue}
                                      onChange={(e) => setCostDraftValue(e.target.value)}
                                      aria-label={`Costo unitario ${prod.name}`}
                                      className="w-28 px-2 py-1 text-xs text-right border border-stone-300 rounded bg-white tabular-nums"
                                    />
                                  ) : (
                                    formatCurrency(prod.cost, storeConfig.currency)
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right font-medium text-emerald-800 tabular-nums">
                                  {formatCurrency(margin, storeConfig.currency)}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStockDelta(prod, -1)}
                                      className="w-6 h-6 border border-stone-300 rounded text-xs hover:bg-stone-100 cursor-pointer"
                                    >
                                      -
                                    </button>
                                    <span
                                      className={`w-8 text-center font-semibold tabular-nums ${
                                        prod.stock <= prod.minStock
                                          ? 'text-red-700'
                                          : 'text-stone-900'
                                      }`}
                                    >
                                      {prod.stock}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStockDelta(prod, 1)}
                                      className="w-6 h-6 border border-stone-300 rounded text-xs hover:bg-stone-100 cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={savingActiveId === prod.id}
                                      onClick={() => void handleQuickToggleActive(prod)}
                                      title={
                                        isVisible
                                          ? 'Ocultar del catálogo sin eliminar'
                                          : 'Volver a mostrar en el catálogo'
                                      }
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors cursor-pointer ${
                                        isVisible
                                          ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                          : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                                      }`}
                                    >
                                      {isVisible ? (
                                        <>
                                          <EyeOff className="w-3.5 h-3.5" />
                                          <span>Ocultar</span>
                                        </>
                                      ) : (
                                        <>
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>Mostrar</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingProduct({ product: prod, isNew: false })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>Editar</span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Eliminar ${prod.name}`}
                                      onClick={() =>
                                        setConfirmState({
                                          title: `Eliminar "${prod.name}"`,
                                          description:
                                            'Se eliminará permanentemente este producto del catálogo y del inventario.',
                                          confirmLabel: 'Eliminar producto',
                                          destructive: true,
                                          action: async () => {
                                            await deleteDoc(doc(db, 'products', prod.id));
                                            setStatusBanner({
                                              type: 'success',
                                              text: `Producto "${prod.name}" eliminado.`,
                                            });
                                          },
                                        })
                                      }
                                      className="p-1.5 text-stone-400 hover:text-red-700 cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3B: OFFERS, SEASONAL CAMPAIGNS, COMBOS & MARKETING */}
          {activeTab === 'marketing' && (
            <div className="space-y-6">
              <div className="bg-white border border-stone-200 rounded-xl p-6">
                <h1 className="text-2xl font-display font-semibold text-stone-900">
                  Centro de Marketing, Temporadas, Combos y Ofertas
                </h1>
                <p className="mt-1 text-sm text-stone-600">
                  Controla únicamente desde aquí qué está activo o desactivado en tu catálogo: campañas de temporada (Diciembre / fechas especiales), combos con calculadora de precios, barra de envío en la bolsa, opción de regalo, etiquetas por ocasión y más vendidos.
                </p>
              </div>

              {/* 0A. Temporadas y Campañas Especiales */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#B5446E]" />
                      <span>Campañas por Temporada (Diciembre, Amor y Amistad, San Valentín, Madres...)</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Activa o desactiva un banner de temporada arriba del catálogo y adáptalo al instante según la fecha del año.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingMarketing}
                      onClick={() => {
                        const nextEnabled = !formSeasonEnabled;
                        setFormSeasonEnabled(nextEnabled);
                        void handleSaveMarketingConfig(
                          nextEnabled
                            ? `Temporada "${formSeasonName || 'Temporada'}" ACTIVADA y visible en tu catálogo.`
                            : 'Temporada DESACTIVADA del catálogo.',
                          { seasonCampaignEnabled: nextEnabled }
                        );
                      }}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                        formSeasonEnabled
                          ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                          : 'bg-[#B5446E] text-white border-[#B5446E] hover:bg-[#99345A]'
                      }`}
                    >
                      {formSeasonEnabled ? 'Temporada ACTIVA (clic para apagar)' : 'Activar Temporada Ahora'}
                    </button>
                    <button
                      type="button"
                      disabled={savingMarketing}
                      onClick={() => {
                        setFormSeasonEnabled(true);
                        setFormCartShippingBarEnabled(true);
                        setFormGiftOptionEnabled(true);
                        setFormCombosEnabled(true);
                        void handleSaveMarketingConfig(
                          'Modo Temporada Completo activado (Banner + Regalo + Barra en bolsa + Combos).',
                          {
                            seasonCampaignEnabled: true,
                            cartShippingBarEnabled: true,
                            giftOptionEnabled: true,
                            combosEnabled: true,
                          }
                        );
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Activar Pack Completo
                    </button>
                    <button
                      type="button"
                      disabled={savingMarketing}
                      onClick={() =>
                        void handleSaveMarketingConfig(
                          formSeasonEnabled
                            ? `Campaña "${formSeasonName || 'Temporada'}" guardada y visible en el catálogo.`
                            : 'Campaña de temporada guardada como desactivada.'
                        )
                      }
                      className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {savingMarketing ? 'Guardando...' : 'Guardar Cambios'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-stone-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formSeasonEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormSeasonEnabled(checked);
                        void handleSaveMarketingConfig(
                          checked
                            ? `Temporada "${formSeasonName || 'Temporada'}" activada en tu catálogo.`
                            : 'Temporada desactivada del catálogo.',
                          { seasonCampaignEnabled: checked }
                        );
                      }}
                      className="rounded border-stone-300"
                    />
                    <span>Activar / Desactivar banner de temporada en el catálogo</span>
                  </label>
                  <span
                    className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md ${
                      formSeasonEnabled
                        ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                        : 'bg-stone-100 text-stone-600 border border-stone-200'
                    }`}
                  >
                    {formSeasonEnabled ? 'Visible al cliente' : 'Desactivado'}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-semibold text-stone-700 mb-2">
                    Cambiar temporada rápido (1 clic rellena los textos; luego guarda o activa arriba):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        {
                          label: 'Diciembre / Navidad',
                          name: 'Temporada de Diciembre',
                          theme: 'navidad' as SeasonTheme,
                          badge: 'Edición Navidad',
                          banner:
                            'Regala fragancias memorables esta Navidad: combos exclusivos, empaque de regalo y envío ágil en Cali.',
                        },
                        {
                          label: 'Fin de Año / Lujo',
                          name: 'Colección Fin de Año',
                          theme: 'dorado' as SeasonTheme,
                          badge: 'Edición Dorada',
                          banner:
                            'Recibe el año nuevo con un aroma inolvidable. Descubre nuestros más vendidos y arma tu combo.',
                        },
                        {
                          label: 'San Valentín',
                          name: 'Especial San Valentín',
                          theme: 'san_valentin' as SeasonTheme,
                          badge: 'San Valentín',
                          banner:
                            'Enamora con una fragancia inolvidable este San Valentín. Incluye papel especial y tarjeta dedicatoria.',
                        },
                        {
                          label: 'Amor y Amistad',
                          name: 'Amor y Amistad',
                          theme: 'san_valentin' as SeasonTheme,
                          badge: 'Amor y Amistad',
                          banner:
                            'Sorprende en Amor y Amistad con un detalle inolvidable. Agrega empaque de regalo y nota dedicatoria.',
                        },
                        {
                          label: 'Día de la Madre',
                          name: 'Especial Día de la Madre',
                          theme: 'madres' as SeasonTheme,
                          badge: 'Para Mamá',
                          banner:
                            'Fragancias florales y accesorios listos para regalar a mamá con tarjeta personalizada.',
                        },
                        {
                          label: 'Día del Padre',
                          name: 'Especial Día del Padre',
                          theme: 'dorado' as SeasonTheme,
                          badge: 'Para Papá',
                          banner:
                            'Lociones masculinas ejecutivas e intensas para sorprender a papá en su día.',
                        },
                        {
                          label: 'Boutique Clásica',
                          name: 'Selección Lirios',
                          theme: 'boutique' as SeasonTheme,
                          badge: 'Curaduría Lirios',
                          banner:
                            'Descubre nuestra selección de temporada con aromas exclusivos para cada ocasión.',
                        },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setFormSeasonName(preset.name);
                          setFormSeasonTheme(preset.theme);
                          setFormSeasonBadgeText(preset.badge);
                          setFormSeasonBannerText(preset.banner);
                        }}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          formSeasonTheme === preset.theme && formSeasonName === preset.name
                            ? 'bg-stone-900 text-white border-stone-900'
                            : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Nombre de la temporada
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={formSeasonName}
                      onChange={(e) => setFormSeasonName(e.target.value)}
                      placeholder="Temporada de Diciembre"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Insignia corta
                    </label>
                    <input
                      type="text"
                      maxLength={50}
                      value={formSeasonBadgeText}
                      onChange={(e) => setFormSeasonBadgeText(e.target.value)}
                      placeholder="Edición Navidad"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Estilo / Color del banner
                    </label>
                    <select
                      value={formSeasonTheme}
                      onChange={(e) => setFormSeasonTheme(e.target.value as SeasonTheme)}
                      className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                    >
                      <option value="navidad">Navidad / Diciembre (Verde esmeralda y dorado)</option>
                      <option value="dorado">Fin de Año / Día del Padre (Negro y dorado)</option>
                      <option value="san_valentin">San Valentín / Amor y Amistad (Rosa profundo)</option>
                      <option value="madres">Día de la Madre (Rosa suave boutique)</option>
                      <option value="boutique">Boutique Lirios (Clásico editorial)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Mensaje visible en el banner de temporada
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={formSeasonBannerText}
                    onChange={(e) => setFormSeasonBannerText(e.target.value)}
                    placeholder="Regala fragancias memorables esta temporada..."
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>
              </div>

              {/* 0B. Controles de Bolsa, Regalo, Ocasión y Más Vendidos */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Gift className="w-4 h-4 text-[#B5446E]" />
                      <span>Bolsa, Opción de Regalo, Etiquetas por Ocasión y Más Vendidos</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Activa o desactiva cada función para tus clientes cuando tú decidas y define si el empaque de regalo tiene costo adicional o es gratis.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingMarketing}
                    onClick={() =>
                      void handleSaveMarketingConfig(
                        'Opciones de bolsa, regalo, ocasión y más vendidos actualizadas en el catálogo.'
                      )
                    }
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingMarketing ? 'Guardando...' : 'Guardar Opciones'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E7C2D1]">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                          formGiftOptionEnabled
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-white text-stone-600 border-stone-300'
                        }`}
                      >
                        {formGiftOptionEnabled
                          ? Number(formGiftWrapFee || 0) === 0
                            ? 'ACTIVA: Obsequio GRATIS ($0)'
                            : `ACTIVA: Empaque (${formatCurrency(Number(formGiftWrapFee || 0), formCurrency)})`
                          : 'DESACTIVADA (oculta al cliente)'}
                      </span>
                      <button
                        type="button"
                        disabled={savingMarketing}
                        onClick={() => {
                          const next = !formGiftOptionEnabled;
                          setFormGiftOptionEnabled(next);
                          void handleSaveMarketingConfig(
                            next
                              ? 'Opción de regalo / obsequio ACTIVADA en el catálogo.'
                              : 'Opción de regalo / obsequio DESACTIVADA del catálogo.',
                            { giftOptionEnabled: next }
                          );
                        }}
                        className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60 ${
                          formGiftOptionEnabled
                            ? 'bg-white text-stone-800 border border-stone-300 hover:bg-stone-100'
                            : 'bg-emerald-700 text-white hover:bg-emerald-800'
                        }`}
                      >
                        {formGiftOptionEnabled ? 'Desactivar' : 'Activar ahora'}
                      </button>
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formGiftOptionEnabled}
                        onChange={(e) => setFormGiftOptionEnabled(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Habilitar «Es para regalo» + Nota dedicatoria en la bolsa
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          El cliente puede marcar que su compra es regalo, escribir su dedicatoria y tú decides si el empaque va como obsequio gratis ($0) o con valor adicional.
                        </span>
                      </div>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingMarketing}
                        onClick={() => {
                          setFormGiftWrapFee('0');
                          void handleSaveMarketingConfig(
                            'Empaque de regalo configurado como Obsequio GRATIS ($0).',
                            { giftWrapFee: 0 }
                          );
                        }}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer disabled:opacity-60 ${
                          Number(formGiftWrapFee || 0) === 0
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        Obsequio GRATIS ($0)
                      </button>
                      <button
                        type="button"
                        disabled={savingMarketing}
                        onClick={() => {
                          setFormGiftWrapFee('5000');
                          void handleSaveMarketingConfig(
                            'Empaque de regalo configurado con costo adicional ($5.000).',
                            { giftWrapFee: 5000 }
                          );
                        }}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer disabled:opacity-60 ${
                          Number(formGiftWrapFee || 0) > 0
                            ? 'bg-[#B5446E] text-white border-[#B5446E]'
                            : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        Cobrar empaque ($5.000)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-stone-700 mb-1">
                          Valor empaque regalo ({formCurrency} · $0 = Obsequio)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formGiftWrapFee}
                          onChange={(e) => setFormGiftWrapFee(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-stone-700 mb-1">
                          Texto de la opción
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={formGiftOptionLabel}
                          onChange={(e) => setFormGiftOptionLabel(e.target.value)}
                          placeholder="Empaque de regalo con tarjeta dedicatoria"
                          className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                        />
                      </div>
                    </div>

                    {formGiftOptionEnabled && (
                      <div className="pt-3 border-t border-[#E7C2D1] space-y-2.5">
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formGiftPaperEnabled}
                            onChange={(e) => setFormGiftPaperEnabled(e.target.checked)}
                            className="mt-0.5 rounded border-stone-300"
                          />
                          <div>
                            <span className="block text-xs font-semibold text-stone-900">
                              Permitir que el cliente elija el papel para envolver
                            </span>
                            <span className="block text-[11px] text-stone-600">
                              Cuando marque «Es para regalo», escogerá entre tus papeles disponibles (hasta 6 opciones).
                            </span>
                          </div>
                        </label>

                        {formGiftPaperEnabled && (
                          <div className="space-y-3 bg-white border border-[#E7C2D1] rounded-lg p-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-semibold text-stone-700">
                                Modelos de papel con foto ({formGiftPaperOptions.length}/6)
                              </p>
                              <span className="text-[10px] text-stone-500">
                                Sube desde tu equipo, elige de Drive o pega enlace https://
                              </span>
                            </div>

                            {paperPhotoError && (
                              <div className="p-2 bg-red-50 border border-red-200 rounded-md text-[11px] text-red-700">
                                {paperPhotoError}
                              </div>
                            )}

                            <div className="space-y-2.5">
                              {formGiftPaperOptions.map((paper, idx) => {
                                const imgUrl = formGiftPaperImages[idx] || '';
                                const isUploadingThis = uploadingPaperIndex === idx;
                                const isPickerOpen = paperDrivePickerIdx === idx;
                                return (
                                  <div
                                    key={`paper_model_${idx}`}
                                    className="p-2.5 bg-[#FFFDFD] border border-[#E7C2D1] rounded-lg space-y-2"
                                  >
                                    <div className="flex items-start gap-2.5">
                                      <div className="w-16 h-16 rounded-md overflow-hidden border border-stone-200 bg-stone-50 shrink-0">
                                        {imgUrl ? (
                                          <ProductImage
                                            src={imgUrl}
                                            alt={paper || `Papel ${idx + 1}`}
                                            category="Papel regalo"
                                            objectFit="contain"
                                          />
                                        ) : (
                                          <div className="w-full h-full flex flex-col items-center justify-center text-stone-400">
                                            <Gift className="w-4 h-4 mb-0.5 text-[#B5446E]/60" />
                                            <span className="text-[9px]">Sin foto</span>
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex-1 min-w-0 space-y-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="text"
                                            maxLength={50}
                                            value={paper}
                                            onChange={(e) => {
                                              const val = e.target.value;
                                              setFormGiftPaperOptions((prev) =>
                                                prev.map((p, i) => (i === idx ? val : p))
                                              );
                                            }}
                                            placeholder={`Nombre del papel ${idx + 1}`}
                                            className="flex-1 min-w-0 px-2 py-1 text-xs font-medium bg-white border border-stone-300 rounded-md"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setFormGiftPaperOptions((prev) =>
                                                prev.filter((_, i) => i !== idx)
                                              );
                                              setFormGiftPaperImages((prev) =>
                                                prev.filter((_, i) => i !== idx)
                                              );
                                              if (paperDrivePickerIdx === idx) {
                                                setPaperDrivePickerIdx(null);
                                              }
                                            }}
                                            className="p-1.5 text-stone-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                                            title="Eliminar este modelo de papel"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <label
                                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                                              isUploadingThis
                                                ? 'bg-stone-100 text-stone-500 border-stone-200 cursor-wait'
                                                : 'bg-[#FDF2F6] text-[#B5446E] border-[#E7C2D1] hover:bg-[#F9E2EB] cursor-pointer'
                                            }`}
                                          >
                                            <Upload className="w-3 h-3" />
                                            <span>{isUploadingThis ? 'Subiendo...' : 'Subir foto'}</span>
                                            <input
                                              type="file"
                                              accept="image/*"
                                              disabled={uploadingPaperIndex !== null}
                                              onChange={(e) => {
                                                const f = e.target.files?.[0];
                                                if (f) {
                                                  void handleUploadGiftPaperPhoto(idx, f);
                                                }
                                                e.target.value = '';
                                              }}
                                              className="hidden"
                                            />
                                          </label>

                                          <button
                                            type="button"
                                            onClick={() => void handleOpenPaperDrivePicker(idx)}
                                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
                                          >
                                            <Images className="w-3 h-3" />
                                            <span>{isPickerOpen ? 'Cerrar Drive' : 'Drive'}</span>
                                          </button>

                                          {imgUrl && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setFormGiftPaperImages((prev) =>
                                                  prev.map((u, i) => (i === idx ? '' : u))
                                                )
                                              }
                                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-stone-600 bg-stone-100 rounded-md hover:bg-stone-200 cursor-pointer"
                                            >
                                              <X className="w-3 h-3" />
                                              <span>Quitar foto</span>
                                            </button>
                                          )}
                                        </div>

                                        <input
                                          type="url"
                                          maxLength={950}
                                          value={imgUrl}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setFormGiftPaperImages((prev) => {
                                              const next = Array.from(
                                                { length: formGiftPaperOptions.length },
                                                (_, i) => prev[i] || ''
                                              );
                                              next[idx] = val;
                                              return next;
                                            });
                                          }}
                                          placeholder="O pega URL https:// de la foto del papel..."
                                          className="w-full px-2 py-1 text-[11px] text-stone-600 bg-stone-50 border border-stone-200 rounded-md"
                                        />
                                      </div>
                                    </div>

                                    {isPickerOpen && (
                                      <div className="p-2 bg-stone-50 border border-stone-200 rounded-md space-y-2">
                                        <p className="text-[11px] font-medium text-stone-700">
                                          Elige una foto de tu Google Drive:
                                        </p>
                                        {loadingPaperDrive ? (
                                          <p className="text-[11px] text-stone-500">
                                            Cargando imágenes de Drive...
                                          </p>
                                        ) : paperDriveImages.length === 0 ? (
                                          <p className="text-[11px] text-stone-500">
                                            No se encontraron imágenes recientes en Drive. Sube una nueva con «Subir foto».
                                          </p>
                                        ) : (
                                          <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-36 overflow-y-auto">
                                            {paperDriveImages.map((file) => {
                                              const driveThumb = `https://drive.google.com/thumbnail?id=${file.id}&sz=w1000`;
                                              return (
                                                <button
                                                  key={file.id}
                                                  type="button"
                                                  onClick={() => {
                                                    setFormGiftPaperImages((prev) => {
                                                      const next = Array.from(
                                                        { length: formGiftPaperOptions.length },
                                                        (_, i) => prev[i] || ''
                                                      );
                                                      next[idx] = driveThumb;
                                                      return next;
                                                    });
                                                    setPaperDrivePickerIdx(null);
                                                  }}
                                                  className="group relative aspect-square rounded overflow-hidden border border-stone-300 hover:border-[#B5446E] bg-white cursor-pointer"
                                                  title={file.name}
                                                >
                                                  <ProductImage
                                                    src={driveThumb}
                                                    alt={file.name}
                                                    category="Drive"
                                                    objectFit="contain"
                                                  />
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {formGiftPaperOptions.length < 6 && (
                              <div className="p-2.5 bg-stone-50 border border-dashed border-stone-300 rounded-lg space-y-2">
                                <p className="text-[11px] font-semibold text-stone-800">
                                  Agregar nuevo modelo de papel
                                </p>
                                <div className="flex flex-col sm:flex-row gap-1.5">
                                  <input
                                    type="text"
                                    maxLength={50}
                                    value={giftPaperDraft}
                                    onChange={(e) => setGiftPaperDraft(e.target.value)}
                                    placeholder="Ej. Papel Floral Rosado / Papel Kraft"
                                    className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-md"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const clean = giftPaperDraft.trim().slice(0, 50);
                                      if (!clean || formGiftPaperOptions.length >= 6) return;
                                      const cleanImg = giftPaperImageDraft.trim();
                                      setFormGiftPaperOptions((prev) => [...prev, clean]);
                                      setFormGiftPaperImages((prev) => [
                                        ...Array.from(
                                          { length: formGiftPaperOptions.length },
                                          (_, i) => prev[i] || ''
                                        ),
                                        cleanImg,
                                      ]);
                                      setGiftPaperDraft('');
                                      setGiftPaperImageDraft('');
                                      if (paperDrivePickerIdx === 'draft') {
                                        setPaperDrivePickerIdx(null);
                                      }
                                    }}
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-stone-900 rounded-md hover:bg-stone-800 cursor-pointer shrink-0"
                                  >
                                    Agregar modelo
                                  </button>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <label className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B5446E] bg-white border border-[#E7C2D1] rounded-md hover:bg-[#FDF2F6] cursor-pointer">
                                    <Upload className="w-3 h-3" />
                                    <span>
                                      {uploadingPaperIndex === 'draft' ? 'Subiendo...' : 'Subir foto'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      disabled={uploadingPaperIndex !== null}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) {
                                          void handleUploadGiftPaperPhoto('draft', f);
                                        }
                                        e.target.value = '';
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenPaperDrivePicker('draft')}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
                                  >
                                    <Images className="w-3 h-3" />
                                    <span>
                                      {paperDrivePickerIdx === 'draft' ? 'Cerrar Drive' : 'Drive'}
                                    </span>
                                  </button>
                                  <input
                                    type="url"
                                    maxLength={950}
                                    value={giftPaperImageDraft}
                                    onChange={(e) => setGiftPaperImageDraft(e.target.value)}
                                    placeholder="O pega URL https:// opcional..."
                                    className="flex-1 min-w-[160px] px-2 py-1 text-[11px] bg-white border border-stone-300 rounded-md"
                                  />
                                </div>

                                {paperDrivePickerIdx === 'draft' && (
                                  <div className="p-2 bg-white border border-stone-200 rounded-md space-y-2">
                                    {loadingPaperDrive ? (
                                      <p className="text-[11px] text-stone-500">
                                        Cargando imágenes de Drive...
                                      </p>
                                    ) : paperDriveImages.length === 0 ? (
                                      <p className="text-[11px] text-stone-500">
                                        No se encontraron imágenes recientes en Drive.
                                      </p>
                                    ) : (
                                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-32 overflow-y-auto">
                                        {paperDriveImages.map((file) => {
                                          const driveThumb = `https://drive.google.com/thumbnail?id=${file.id}&sz=w1000`;
                                          return (
                                            <button
                                              key={file.id}
                                              type="button"
                                              onClick={() => {
                                                setGiftPaperImageDraft(driveThumb);
                                                setPaperDrivePickerIdx(null);
                                              }}
                                              className="aspect-square rounded overflow-hidden border border-stone-300 hover:border-[#B5446E] bg-white cursor-pointer"
                                              title={file.name}
                                            >
                                              <ProductImage
                                                src={driveThumb}
                                                alt={file.name}
                                                category="Drive"
                                                objectFit="contain"
                                              />
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="pt-1 flex justify-end">
                              <button
                                type="button"
                                disabled={savingMarketing}
                                onClick={() =>
                                  void handleSaveMarketingConfig(
                                    'Modelos y fotos de papel de regalo guardados en el catálogo.'
                                  )
                                }
                                className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#B5446E] rounded-md hover:bg-[#99345A] disabled:opacity-60 cursor-pointer"
                              >
                                {savingMarketing ? 'Guardando...' : 'Guardar papeles y fotos'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formCartShippingBarEnabled}
                        onChange={(e) => setFormCartShippingBarEnabled(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Barra visible en la bolsa (progreso envío gratis)
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Muestra cuánto falta en dinero para alcanzar el envío nacional gratis (según el monto mínimo configurado abajo).
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-stone-200">
                      <input
                        type="checkbox"
                        checked={formOccasionTagsEnabled}
                        onChange={(e) => setFormOccasionTagsEnabled(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Etiquetas por Ocasión y filtro en el catálogo
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Permite al cliente filtrar por ocasión (Noche, Ejecutivo, Diario, Cita, Regalo...).
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-stone-200">
                      <input
                        type="checkbox"
                        checked={formBestSellersEnabled}
                        onChange={(e) => setFormBestSellersEnabled(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Insignia y filtro «Más Vendido»
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Muestra la insignia «Más Vendido» en los productos que marques y habilita el botón de filtro rápido.
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-stone-200">
                      <input
                        type="checkbox"
                        checked={formAutoHideOutOfStock}
                        onChange={(e) => setFormAutoHideOutOfStock(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Ocultar automáticamente agotados (stock = 0) en catálogo
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Si un producto llega a 0 unidades, desaparece del catálogo sin eliminarse y vuelve solo cuando subes el stock.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              </div>

              {/* 0C. Apartado de Combos + Calculadora de Precios */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <PackagePlus className="w-4 h-4 text-[#B5446E]" />
                      <span>Apartado de Combos (2 Lociones o 1 Loción + 1 Accesorio)</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Arma combos y usa la calculadora para definir el descuento, el ahorro del cliente y cuidar tu ganancia real antes de publicarlo.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingMarketing}
                    onClick={() =>
                      void handleSaveMarketingConfig(
                        formCombosEnabled
                          ? 'Apartado de Combos visible en el catálogo.'
                          : 'Apartado de Combos ocultado del catálogo.'
                      )
                    }
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingMarketing ? 'Guardando...' : 'Guardar Visibilidad'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-stone-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formCombosEnabled}
                      onChange={(e) => setFormCombosEnabled(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                    <span>Mostrar sección de Combos en el catálogo</span>
                  </label>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Título del apartado de combos
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={formCombosTitle}
                      onChange={(e) => setFormCombosTitle(e.target.value)}
                      placeholder="Combos Especiales · Ahorra al combinar"
                      className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>

                {/* Combo Builder Form with Automatic Price Calculator */}
                <form
                  onSubmit={handleSaveCombo}
                  className="p-5 bg-stone-50 border border-stone-200 rounded-xl space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-stone-900">
                      {comboEditingId ? 'Editando Combo existente' : 'Armar Nuevo Combo con Calculadora'}
                    </h3>
                    {comboEditingId && (
                      <button
                        type="button"
                        onClick={handleResetComboBuilder}
                        className="text-xs font-medium text-stone-600 underline hover:text-stone-900 cursor-pointer"
                      >
                        Cancelar edición
                      </button>
                    )}
                  </div>

                  {/* Type pills */}
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { value: 'locion_accesorio', label: '1 Loción + 1 Accesorio' },
                        { value: 'dos_lociones', label: '2 Lociones' },
                        { value: 'personalizado', label: 'Combo Personalizado' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => applyComboPresetSelection(t.value)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          comboType === t.value
                            ? 'bg-[#B5446E] text-white border-[#B5446E]'
                            : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {products.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      Agrega productos en Catálogo e Inventario para poder armar combos.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-stone-700 mb-1">
                            Producto 1 del Combo
                          </label>
                          <select
                            value={comboProdA?.id || ''}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setComboProdAId(nextId);
                              recalculateComboFromProducts(
                                nextId,
                                comboProdB?.id || '',
                                comboDiscountPct
                              );
                            }}
                            className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.category}) · {formatCurrency(p.price, storeConfig.currency)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-stone-700 mb-1">
                            Producto 2 del Combo
                          </label>
                          <select
                            value={comboProdB?.id || ''}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setComboProdBId(nextId);
                              recalculateComboFromProducts(
                                comboProdA?.id || '',
                                nextId,
                                comboDiscountPct
                              );
                            }}
                            className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.category}) · {formatCurrency(p.price, storeConfig.currency)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Calculadora Automática */}
                      <div className="p-4 bg-white border border-[#E7C2D1] rounded-xl space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-stone-900 flex items-center gap-1.5">
                            <Calculator className="w-4 h-4 text-[#B5446E]" />
                            <span>Calculadora de Precio del Combo</span>
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-stone-500">Descuento rápido:</span>
                            {(['10', '15', '20', '25'] as const).map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => {
                                  setComboDiscountPct(pct);
                                  recalculateComboFromProducts(
                                    comboProdA?.id || '',
                                    comboProdB?.id || '',
                                    pct
                                  );
                                }}
                                className="px-2 py-0.5 text-[11px] font-semibold bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded hover:bg-[#F8E4EC] cursor-pointer"
                              >
                                -{pct}%
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-stone-700 mb-1">
                              Descuento aplicado (%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={80}
                              value={comboDiscountPct}
                              onChange={(e) => {
                                const val = e.target.value;
                                setComboDiscountPct(val);
                                recalculateComboFromProducts(
                                  comboProdA?.id || '',
                                  comboProdB?.id || '',
                                  val
                                );
                              }}
                              className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-stone-700 mb-1">
                              Precio Final del Combo ({formCurrency})
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              value={comboPriceInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setComboPriceInput(val);
                                const parsed = parseMoneyInput(
                                  val || '0',
                                  formCurrency || storeConfig.currency
                                );
                                if (comboCalc.regularPrice > 0 && parsed > 0) {
                                  const nextPct = Math.max(
                                    0,
                                    Math.round(
                                      ((comboCalc.regularPrice - parsed) / comboCalc.regularPrice) * 100
                                    )
                                  );
                                  setComboDiscountPct(String(nextPct));
                                }
                              }}
                              className="w-full px-3 py-2 text-sm font-semibold border border-stone-300 rounded-lg tabular-nums"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-stone-100 text-xs">
                          <div className="p-2.5 bg-stone-50 rounded-lg">
                            <span className="block text-[10px] text-stone-500">Suma Precio Regular</span>
                            <strong className="text-stone-900 tabular-nums">
                              {formatCurrency(comboCalc.regularPrice, storeConfig.currency)}
                            </strong>
                          </div>
                          <div className="p-2.5 bg-stone-50 rounded-lg">
                            <span className="block text-[10px] text-stone-500">Costo Combinado</span>
                            <strong className="text-stone-900 tabular-nums">
                              {formatCurrency(comboCalc.combinedCost, storeConfig.currency)}
                            </strong>
                          </div>
                          <div className="p-2.5 bg-[#FDF2F6] rounded-lg">
                            <span className="block text-[10px] text-[#B5446E]">Ahorro Cliente</span>
                            <strong className="text-[#B5446E] tabular-nums">
                              {formatCurrency(comboCalc.savings, storeConfig.currency)} (-
                              {comboCalc.discountPct}%)
                            </strong>
                          </div>
                          <div
                            className={`p-2.5 rounded-lg ${
                              comboCalc.netProfit <= 0 ? 'bg-red-50' : 'bg-emerald-50'
                            }`}
                          >
                            <span
                              className={`block text-[10px] ${
                                comboCalc.netProfit <= 0 ? 'text-red-700' : 'text-emerald-800'
                              }`}
                            >
                              Tu Ganancia Neta
                            </span>
                            <strong
                              className={`tabular-nums ${
                                comboCalc.netProfit <= 0 ? 'text-red-800' : 'text-emerald-900'
                              }`}
                            >
                              {formatCurrency(comboCalc.netProfit, storeConfig.currency)} (
                              {comboCalc.marginPct}%)
                            </strong>
                          </div>
                        </div>

                        {comboCalc.netProfit <= 0 && (
                          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                            Atención: el precio final del combo es igual o menor al costo combinado de los 2 productos. Sube el precio para no perder margen.
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-stone-700 mb-1">
                            Nombre del Combo (opcional, si lo dejas vacío se arma automático)
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={comboTitle}
                            onChange={(e) => setComboTitle(e.target.value)}
                            placeholder={
                              comboProdA && comboProdB
                                ? `${comboProdA.name} + ${comboProdB.name}`
                                : 'Dúo Irresistible'
                            }
                            className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-stone-700 mb-1">
                            Subtítulo / Gancho comercial
                          </label>
                          <input
                            type="text"
                            maxLength={180}
                            value={comboSubtitle}
                            onChange={(e) => setComboSubtitle(e.target.value)}
                            placeholder="Combinación curada con ahorro especial..."
                            className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={comboActive}
                            onChange={(e) => setComboActive(e.target.checked)}
                            className="rounded border-stone-300"
                          />
                          <span>Publicar combo activo inmediatamente</span>
                        </label>

                        <button
                          type="submit"
                          disabled={savingCombo}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                        >
                          <PackagePlus className="w-4 h-4" />
                          <span>
                            {savingCombo
                              ? 'Guardando...'
                              : comboEditingId
                                ? 'Guardar Cambios del Combo'
                                : 'Crear Combo'}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </form>

                {/* Saved Combos List */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-stone-700">
                    Combos guardados ({combos.length})
                  </p>
                  {combos.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      Aún no has creado ningún combo. Usa la calculadora de arriba para crear tu primer dúo de lociones o loción + accesorio.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {combos.map((combo) => {
                        const itemA = products.find((p) => p.id === combo.productIds[0]);
                        const itemB = products.find((p) => p.id === combo.productIds[1]);
                        const costSum = (itemA?.cost || 0) + (itemB?.cost || 0);
                        const liveRegularPrice =
                          itemA && itemB
                            ? Math.round((itemA.price || 0) + (itemB.price || 0))
                            : combo.regularPrice;
                        const profit = combo.comboPrice - costSum;
                        const savings = Math.max(0, liveRegularPrice - combo.comboPrice);
                        const pct =
                          liveRegularPrice > 0
                            ? Math.round((savings / liveRegularPrice) * 100)
                            : 0;
                        const typeLabel =
                          combo.comboType === 'dos_lociones'
                            ? '2 Lociones'
                            : combo.comboType === 'locion_accesorio'
                              ? 'Loción + Accesorio'
                              : 'Personalizado';
                        return (
                          <div
                            key={combo.id}
                            className={`p-4 rounded-xl border space-y-3 ${
                              combo.active
                                ? 'bg-white border-stone-200'
                                : 'bg-stone-50 border-stone-200 opacity-75'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded">
                                    {typeLabel}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 text-[10px] font-semibold rounded ${
                                      combo.active
                                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                        : 'bg-stone-200 text-stone-700'
                                    }`}
                                  >
                                    {combo.active ? 'Visible' : 'Oculto'}
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-stone-900 truncate">
                                  {combo.title}
                                </p>
                                {combo.subtitle && (
                                  <p className="text-xs text-stone-500 line-clamp-1">
                                    {combo.subtitle}
                                  </p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-sm font-bold text-[#B5446E] tabular-nums">
                                  {formatCurrency(combo.comboPrice, storeConfig.currency)}
                                </p>
                                <p className="text-[11px] text-stone-400 line-through tabular-nums">
                                  {formatCurrency(liveRegularPrice, storeConfig.currency)}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 pt-2 border-t border-stone-100">
                              <span>
                                Ahorro: <strong>-{pct}%</strong> · Tu ganancia:{' '}
                                <strong className="text-emerald-800">
                                  {formatCurrency(profit, storeConfig.currency)}
                                </strong>
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleComboActive(combo)}
                                  className="px-2.5 py-1 text-[11px] font-medium bg-white border border-stone-300 rounded hover:bg-stone-50 cursor-pointer"
                                >
                                  {combo.active ? 'Ocultar' : 'Activar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditCombo(combo)}
                                  className="px-2.5 py-1 text-[11px] font-medium bg-white border border-stone-300 rounded hover:bg-stone-50 cursor-pointer"
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCombo(combo)}
                                  className="p-1 text-stone-400 hover:text-red-700 cursor-pointer"
                                  aria-label={`Eliminar combo ${combo.title}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* A. Domicilios y Promoción de Envío */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Truck className="w-4 h-4 text-[#B5446E]" />
                      <span>Domicilio en Cali y Envío Nacional Gratis</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Puedes cambiarlo cuando quieras; se refleja al instante en el catálogo.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingMarketing}
                    onClick={() =>
                      void handleSaveMarketingConfig(
                        'Configuración de domicilios y envíos gratis actualizada en el catálogo.'
                      )
                    }
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingMarketing ? 'Guardando...' : 'Guardar Envíos'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formCaliFreeDelivery}
                        onChange={(e) => setFormCaliFreeDelivery(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Activar Domicilio GRATIS en Cali
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Muestra la etiqueta «Domicilio GRATIS en Cali» y cobra $0 en Cali urbana sin perder el valor guardado abajo.
                        </span>
                      </div>
                    </label>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Valor del domicilio en Cali cuando sí lo cobres ({formCurrency})
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formCaliDeliveryFee}
                        onChange={(e) => setFormCaliDeliveryFee(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formNatFreeEnabled}
                        onChange={(e) => setFormNatFreeEnabled(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-stone-900">
                          Envío Nacional GRATIS por compra mínima
                        </span>
                        <span className="block text-xs text-stone-600 mt-0.5">
                          Para otras ciudades: si el carrito iguala o supera este monto (ej. 2+ perfumes que superen $190.000), el envío sale GRATIS.
                        </span>
                      </div>
                    </label>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Monto mínimo para envío nacional gratis ({formCurrency})
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formNatFreeMin}
                          onChange={(e) => {
                            setFormNatFreeMin(e.target.value);
                            setNatFreeSavedBadge(null);
                          }}
                          placeholder="200000"
                          className="flex-1 px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={savingNatFree}
                          onClick={() =>
                            void saveNationalFreeShippingConfig(formNatFreeEnabled, formNatFreeMin)
                          }
                          className="px-3 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {savingNatFree ? '...' : 'Actualizar'}
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] text-stone-500">
                        Activo en catálogo:{' '}
                        <strong>
                          {storeConfig.nationalFreeShippingEnabled !== false
                            ? `Desde ${formatCurrency(
                                Number(storeConfig.nationalFreeShippingMinAmount ?? 200000),
                                storeConfig.currency
                              )}`
                            : 'Desactivado'}
                        </strong>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* B. Paradoja de la Elección (3 Elegidos) */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#B5446E]" />
                      <span>Paradoja de la Elección (Máximo 3 Recomendados)</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Destaca 3 opciones arriba del catálogo para ayudar al cliente indeciso a comprar más rápido.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingMarketing}
                    onClick={() =>
                      void handleSaveMarketingConfig(
                        'Sección «Paradoja de la Elección» actualizada en el catálogo.'
                      )
                    }
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingMarketing ? 'Guardando...' : 'Guardar Selección'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                  <label className="flex items-center gap-2.5 text-sm font-medium text-stone-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formChoiceEnabled}
                      onChange={(e) => setFormChoiceEnabled(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                    <span>Mostrar sección recomendada arriba del catálogo</span>
                  </label>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Título de la sección
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={formChoiceTitle}
                      onChange={(e) => setFormChoiceTitle(e.target.value)}
                      placeholder="Los 3 elegidos para decidir sin dudas"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-stone-700">
                    Elige hasta 3 productos ({formFeaturedIds.length} / 3 seleccionados):
                  </p>
                  {products.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      Agrega productos primero en Catálogo e Inventario.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {products
                        .filter((p) => p.active)
                        .map((prod) => {
                          const selected = formFeaturedIds.includes(prod.id);
                          const orderIdx = formFeaturedIds.indexOf(prod.id);
                          return (
                            <button
                              key={prod.id}
                              type="button"
                              onClick={() => {
                                setFormFeaturedIds((prev) => {
                                  if (prev.includes(prod.id)) {
                                    return prev.filter((id) => id !== prod.id);
                                  }
                                  if (prev.length >= 3) {
                                    return [...prev.slice(1), prod.id];
                                  }
                                  return [...prev, prod.id];
                                });
                              }}
                              className={`p-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#FDF2F6] border-[#B5446E] ring-1 ring-[#B5446E]'
                                  : 'bg-white border-stone-200 hover:bg-stone-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-stone-900 truncate">
                                  {prod.name}
                                </p>
                                <p className="text-[11px] text-stone-500 tabular-nums">
                                  {formatCurrency(prod.price, storeConfig.currency)} · {prod.gender || 'Unisex'}
                                </p>
                              </div>
                              {selected && (
                                <span className="px-2 py-0.5 text-[10px] font-bold bg-[#B5446E] text-white rounded shrink-0">
                                  #{orderIdx + 1}
                                </span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>

              {/* C. Ofertas y Gatillos Mentales por Producto */}
              <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="p-6 border-b border-stone-200">
                  <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                    <Tag className="w-4 h-4 text-[#B5446E]" />
                    <span>Ofertas y Gatillos Mentales por Producto</span>
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-stone-600">
                    Los precios editados en <strong>Inventario</strong> se reflejan aquí automáticamente. Si desactivas una oferta (desmarcando «En oferta» y pulsando Aplicar), se restaura el precio regular sin cambiar los pedidos ya recibidos ni la contabilidad de las ventas hechas en oferta.
                  </p>
                </div>

                {products.length === 0 ? (
                  <div className="p-10 text-center text-sm text-stone-500">
                    No hay productos creados todavía.
                  </div>
                ) : (
                  <div className="divide-y divide-stone-100">
                    {products.map((prod) => {
                      const draft = promoDrafts[prod.id] || {
                        promoActive: Boolean(prod.promoActive),
                        price: String(prod.price),
                        compareAtPrice: String(
                          prod.compareAtPrice && prod.compareAtPrice > 0
                            ? prod.compareAtPrice
                            : Math.round(prod.price * 1.2)
                        ),
                        promoTrigger: prod.promoTrigger || 'Oferta por tiempo limitado',
                      };
                      const numPrice = Number(draft.price) || 0;
                      const numCompare = Number(draft.compareAtPrice) || 0;
                      const autoPct =
                        draft.promoActive && numCompare > numPrice && numPrice > 0
                          ? Math.round(((numCompare - numPrice) / numCompare) * 100)
                          : 0;

                      const updateDraft = (patch: Partial<typeof draft>) => {
                        setPromoDrafts((prev) => ({
                          ...prev,
                          [prod.id]: { ...draft, ...patch },
                        }));
                      };

                      const occDraft = occasionDrafts[prod.id] ?? (prod.occasionTag || '');

                      return (
                        <div
                          key={prod.id}
                          className="p-4 sm:p-5 space-y-3 hover:bg-[#FDF2F6]/40"
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="flex items-center gap-3 min-w-0 lg:w-64">
                              <div className="w-12 h-12 rounded-lg overflow-hidden border border-stone-200 bg-[#FDF2F6] shrink-0">
                                <ProductImage
                                  src={prod.imageUrl}
                                  alt={prod.name}
                                  category={prod.category}
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-stone-900 truncate">
                                  {prod.name}
                                </p>
                                <p className="text-[11px] text-stone-500 tabular-nums">
                                  Precio en Inventario:{' '}
                                  <strong className="text-stone-800">
                                    {formatCurrency(prod.price, storeConfig.currency)}
                                  </strong>
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-3">
                                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B5446E] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={draft.promoActive}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        if (!checked && numCompare > numPrice) {
                                          updateDraft({
                                            promoActive: false,
                                            price: String(numCompare),
                                          });
                                        } else {
                                          updateDraft({ promoActive: checked });
                                        }
                                      }}
                                      className="rounded border-stone-300"
                                    />
                                    <span>En oferta</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(prod.isBestSeller)}
                                      disabled={savingBestSellerId === prod.id}
                                      onChange={() => void handleQuickToggleBestSeller(prod)}
                                      className="rounded border-stone-300"
                                    />
                                    <span>Más vendido</span>
                                  </label>
                                </div>
                              </div>
                            </div>

                            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                              <div>
                                <label className="block text-[11px] text-stone-500 mb-1">
                                  Precio anterior
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  disabled={!draft.promoActive}
                                  value={draft.compareAtPrice}
                                  onChange={(e) => updateDraft({ compareAtPrice: e.target.value })}
                                  className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md tabular-nums disabled:bg-stone-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-stone-500 mb-1">
                                  Precio oferta / actual
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={draft.price}
                                  onChange={(e) => updateDraft({ price: e.target.value })}
                                  className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md tabular-nums font-semibold"
                                />
                              </div>
                              <div className="col-span-2 sm:col-span-1">
                                <label className="block text-[11px] text-stone-500 mb-1">
                                  Gatillo mental
                                </label>
                                <input
                                  type="text"
                                  maxLength={60}
                                  disabled={!draft.promoActive}
                                  value={draft.promoTrigger}
                                  onChange={(e) => updateDraft({ promoTrigger: e.target.value })}
                                  placeholder="Más vendido"
                                  className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md disabled:bg-stone-100"
                                />
                              </div>
                              <div className="flex items-center justify-between sm:justify-end gap-2">
                                {autoPct > 0 && (
                                  <span className="px-2 py-1 text-xs font-bold bg-[#B5446E] text-white rounded-md tabular-nums">
                                    -{autoPct}%
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={savingPromoId === prod.id}
                                  onClick={() => void handleSaveProductPromo(prod)}
                                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-stone-900 rounded-md hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                                >
                                  {savingPromoId === prod.id ? 'Guardando...' : 'Aplicar'}
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Etiqueta rápida de Ocasión por producto */}
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 text-xs">
                            <span className="text-[11px] font-medium text-stone-600">
                              Ocasión:
                            </span>
                            {(
                              [
                                'Noche',
                                'Ejecutivo',
                                'Diario',
                                'Cita / Romántico',
                                'Regalo Especial',
                                'Fresco',
                                'Fiesta',
                              ] as const
                            ).map((presetOcc) => (
                              <button
                                key={presetOcc}
                                type="button"
                                disabled={savingOccasionId === prod.id}
                                onClick={() =>
                                  void handleQuickSaveOccasion(
                                    prod,
                                    occDraft === presetOcc ? '' : presetOcc
                                  )
                                }
                                className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer ${
                                  occDraft === presetOcc
                                    ? 'bg-[#B5446E] text-white border-[#B5446E] font-semibold'
                                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                                }`}
                              >
                                {presetOcc}
                              </button>
                            ))}
                            <div className="flex items-center gap-1 ml-auto">
                              <input
                                type="text"
                                maxLength={50}
                                value={occDraft}
                                onChange={(e) =>
                                  setOccasionDrafts((prev) => ({
                                    ...prev,
                                    [prod.id]: e.target.value,
                                  }))
                                }
                                placeholder="Otra ocasión..."
                                className="w-32 px-2 py-1 text-[11px] border border-stone-300 rounded"
                              />
                              <button
                                type="button"
                                disabled={savingOccasionId === prod.id}
                                onClick={() => void handleQuickSaveOccasion(prod)}
                                className="px-2.5 py-1 text-[11px] font-medium text-stone-800 bg-white border border-stone-300 rounded hover:bg-stone-50 cursor-pointer"
                              >
                                {savingOccasionId === prod.id ? '...' : 'Guardar ocasión'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* D. Modo de Compra (Página Web PSE/Bre-B vs WhatsApp) */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#B5446E]" />
                      <span>Modo de Compra: Página Web (PSE / Bre-B) o WhatsApp</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Al pulsar cualquiera de los 3 modos, se guarda automáticamente al instante en tu catálogo.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('settings')}
                      className="px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Configurar Llave Bre-B / PSE
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        value: 'both',
                        title: 'Ambos habilitados',
                        desc: 'El cliente elige pagar en la página (PSE / Bre-B) o pedir por WhatsApp.',
                      },
                      {
                        value: 'web',
                        title: 'Solo Compra en Página',
                        desc: 'Paga por PSE o Bre-B directo en la web sin abrir WhatsApp.',
                      },
                      {
                        value: 'whatsapp',
                        title: 'Solo WhatsApp',
                        desc: 'Desactiva compra web y envía todos los pedidos a WhatsApp.',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = formCheckoutMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={savingMarketing}
                        onClick={() => {
                          setFormCheckoutMode(opt.value);
                          void handleSaveMarketingConfig(
                            `Modo "${opt.title}" activado automáticamente en el catálogo.`,
                            { checkoutMode: opt.value }
                          );
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-[#FDF2F6] border-[#B5446E] ring-1 ring-[#B5446E]'
                            : 'bg-white border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        <p
                          className={`text-xs font-semibold ${
                            active ? 'text-[#B5446E]' : 'text-stone-900'
                          }`}
                        >
                          {opt.title}
                        </p>
                        <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {formCheckoutMode !== 'whatsapp' &&
                  !isValidWompiPublicKey(formPseWompiPublicKey) &&
                  !sanitizeHttpsUrl(formPsePaymentUrl) &&
                  formHideAccountNumbers && (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-amber-900">
                          ¿Por qué en el catálogo sigue saliendo solo WhatsApp?
                        </p>
                        <p className="text-[11px] text-amber-900/90 mt-0.5 leading-snug">
                          Tienes activado «Ocultar mis números» y aún no has pegado tu Llave Pública de Wompi (<code className="font-mono">pub_prod_...</code>). Mientras no haya pasarela Wompi o una Llave Bre-B visible, la tienda protege tus datos mostrando solo WhatsApp.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {formPrivateBreBNequiKey.trim() && (
                          <button
                            type="button"
                            disabled={savingMarketing}
                            onClick={() => {
                              const cleanKey = formPrivateBreBNequiKey.trim().slice(0, 80);
                              setFormHideAccountNumbers(false);
                              setFormBreBKey(cleanKey);
                              void handleSaveMarketingConfig(
                                '¡Listo! Pago en página con tu Llave Bre-B / Nequi activado.',
                                {
                                  checkoutMode: formCheckoutMode,
                                  hideAccountNumbersFromCustomer: false,
                                  breBKey: cleanKey,
                                }
                              );
                            }}
                            className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] cursor-pointer"
                          >
                            Activar Llave Bre-B en página ahora
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('settings')}
                          className="px-3 py-1.5 text-[11px] font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer"
                        >
                          Ir a Configurar Wompi / Llaves
                        </button>
                      </div>
                    </div>
                  )}
              </div>

              {/* E. Clientes Registrados y Notificaciones de Ofertas */}
              <div id="clientes-ofertas" className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#B5446E]" />
                      <span>Clientes Registrados y Notificación de Ofertas</span>
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Aquí quedan guardados todos los clientes que compran o se suscriben al Club de Ofertas. Envíales promociones por Gmail a todos o por WhatsApp en 1 clic.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 bg-[#FDF2F6] border border-[#E7C2D1] text-[#B5446E] font-semibold rounded-md">
                      {registeredCustomers.length} clientes
                    </span>
                    <span className="px-2.5 py-1 bg-stone-100 border border-stone-200 text-stone-700 font-medium rounded-md">
                      {registeredCustomers.filter((c) => Boolean(c.email)).length} con correo
                    </span>
                  </div>
                </div>

                <div className="p-4 bg-[#FDF2F6]/70 border border-[#E7C2D1] rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-stone-900">
                      Redactar aviso de oferta o temporada para clientes
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setOfferTitleDraft(
                          formSeasonName
                            ? `${formSeasonName} · Promoción Lirios`
                            : 'Oferta Especial en Lirios'
                        );
                        setOfferMessageDraft(
                          formSeasonBannerText ||
                            'Aprovecha nuestras ofertas especiales de temporada en lociones y accesorios.'
                        );
                      }}
                      className="text-[11px] font-semibold text-[#B5446E] hover:underline cursor-pointer"
                    >
                      Cargar texto de la temporada actual
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-1">
                      <label className="block text-[11px] font-medium text-stone-700 mb-1">
                        Título de la oferta
                      </label>
                      <input
                        type="text"
                        maxLength={90}
                        value={offerTitleDraft}
                        onChange={(e) => setOfferTitleDraft(e.target.value)}
                        placeholder="Ej. 20% OFF en Lociones"
                        className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-stone-700 mb-1">
                        Mensaje para los clientes
                      </label>
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={offerMessageDraft}
                        onChange={(e) => setOfferMessageDraft(e.target.value)}
                        placeholder="Cuéntales la promoción y cómo aprovecharla..."
                        className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[11px] text-stone-600">
                      {hasWorkspaceToken
                        ? 'Gmail conectado: puedes enviar esta oferta por correo a todos los clientes con email en 1 clic.'
                        : 'Conecta Google Workspace en la parte superior para enviar correos masivos por Gmail, o usa WhatsApp abajo.'}
                    </p>
                    <button
                      type="button"
                      disabled={sendingOfferBatch}
                      onClick={() => void handleSendOfferToSubscribersByGmail()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-60 cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {sendingOfferBatch
                          ? 'Enviando por Gmail...'
                          : `Notificar por Gmail (${registeredCustomers.filter((c) => Boolean(c.email)).length})`}
                      </span>
                    </button>
                  </div>
                </div>

                {registeredCustomers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-stone-500 border border-dashed border-stone-200 rounded-xl">
                    Aún no hay contactos guardados. Se registrarán automáticamente con cada pedido o cuando un cliente se inscriba en el «Club de Ofertas» del catálogo.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-stone-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-stone-50 border-b border-stone-200 text-stone-600">
                          <th className="py-2.5 px-3 font-semibold">Cliente</th>
                          <th className="py-2.5 px-3 font-semibold">WhatsApp / Email</th>
                          <th className="py-2.5 px-3 font-semibold">Ciudad</th>
                          <th className="py-2.5 px-3 font-semibold">Origen</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Notificar Oferta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {registeredCustomers.map((cust) => {
                          const waOfferUrl = cust.phone
                            ? buildCustomerOfferWhatsAppUrl({
                                customerPhone: cust.phone,
                                customerName: cust.name,
                                storeName: storeConfig.storeName,
                                offerTitle: offerTitleDraft.trim() || 'Oferta Especial en Lirios',
                                offerMessage:
                                  offerMessageDraft.trim() ||
                                  'Tenemos nuevas promociones para ti en nuestro catálogo.',
                                storeUrl: `${getPublicAppOrigin()}/?catalogo`,
                              })
                            : '';

                          return (
                            <tr key={cust.key} className="hover:bg-[#FDF2F6]/40">
                              <td className="py-2.5 px-3 font-medium text-stone-900">
                                {cust.name}
                              </td>
                              <td className="py-2.5 px-3 text-stone-700">
                                {cust.phone && <p className="font-mono">{cust.phone}</p>}
                                {cust.email && (
                                  <p className="text-[11px] text-stone-500">{cust.email}</p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-stone-600">{cust.city}</td>
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap gap-1">
                                  {cust.ordersCount > 0 && (
                                    <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                                      {cust.ordersCount} pedido(s)
                                    </span>
                                  )}
                                  {cust.fromSubscriber && (
                                    <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#FDF2F6] text-[#B5446E] border border-[#E7C2D1] rounded">
                                      Club Ofertas
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {waOfferUrl ? (
                                  <a
                                    href={waOfferUrl}
                                    target={waTarget}
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#1F7A4C] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 whitespace-nowrap"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>Enviar WhatsApp</span>
                                  </a>
                                ) : (
                                  <span className="text-[11px] text-stone-400">Solo correo</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: MINI ACCOUNTING & PROFITS */}
          {activeTab === 'accounting' && (
            <div className="space-y-6">
              <div className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900">
                    Contabilidad y Ganancias
                  </h1>
                  <p className="mt-1 text-sm text-stone-600">
                    Compara tu valor unitario de compra frente al valor al público y revisa la diferencia real por cada perfume o accesorio vendido.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {hasTestSale && (
                    <button
                      type="button"
                      onClick={handleRemoveTestSale}
                      disabled={loadingTestSale}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{loadingTestSale ? 'Quitando...' : 'Quitar venta de ejemplo'}</span>
                    </button>
                  )}

                  {workspaceConfig.spreadsheetId && (
                    <button
                      type="button"
                      onClick={handleSyncAllSheetsConfirmed}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Respaldar en Google Sheets</span>
                    </button>
                  )}
                </div>
              </div>

              {hasTestSale && (
                <div className="px-4 py-3 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl text-xs text-stone-700 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Ejemplo activo (PED-990001):</strong> Incluye 1 Perfume y 1 Accesorio comprados a $6.000 c/u y vendidos al público en $12.000 c/u (diferencia total +$12.000).
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveTestSale}
                    disabled={loadingTestSale}
                    className="font-semibold text-[#B5446E] hover:underline cursor-pointer"
                  >
                    Quitar ejemplo cuando quieras
                  </button>
                </div>
              )}

              {/* Period Filter Bar (Fecha exacta, Mes y Año, Año o Todo) */}
              <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#B5446E]" />
                      <span>Filtrar Contabilidad por Fecha, Mes o Año</span>
                    </p>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {accFilterMode === 'all' && 'Mostrando todo el historial de ventas cerradas y gastos.'}
                      {accFilterMode === 'date' &&
                        `Mostrando ventas del ${accStartDate || '—'}${
                          accEndDate && accEndDate !== accStartDate ? ` al ${accEndDate}` : ''
                        }.`}
                      {accFilterMode === 'month' &&
                        `Mostrando informe de ${MONTH_NAMES[accMonth]} ${accYear}.`}
                      {accFilterMode === 'year' && `Mostrando informe anual completo de ${accYear}.`}
                    </p>
                  </div>

                  <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F8E8EE] rounded-lg border border-stone-200/90">
                    {(
                      [
                        { id: 'all', label: 'Todo' },
                        { id: 'date', label: 'Por Fecha' },
                        { id: 'month', label: 'Por Mes y Año' },
                        { id: 'year', label: 'Por Año' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAccFilterMode(opt.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          accFilterMode === opt.id
                            ? 'bg-white text-[#B5446E] shadow-sm'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {accFilterMode === 'date' && (
                  <div className="pt-3 border-t border-stone-100 flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-stone-600 mb-1">
                        Desde fecha
                      </label>
                      <input
                        type="date"
                        value={accStartDate}
                        onChange={(e) => setAccStartDate(e.target.value)}
                        className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-stone-600 mb-1">
                        Hasta fecha
                      </label>
                      <input
                        type="date"
                        value={accEndDate}
                        onChange={(e) => setAccEndDate(e.target.value)}
                        className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const today = getLocalDateInputString();
                        setAccStartDate(today);
                        setAccEndDate(today);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] cursor-pointer"
                    >
                      Solo hoy
                    </button>
                  </div>
                )}

                {(accFilterMode === 'month' || accFilterMode === 'year') && (
                  <div className="pt-3 border-t border-stone-100 flex flex-wrap items-end gap-3">
                    {accFilterMode === 'month' && (
                      <div>
                        <label className="block text-[11px] font-medium text-stone-600 mb-1">
                          Mes
                        </label>
                        <select
                          value={accMonth}
                          onChange={(e) => setAccMonth(Number(e.target.value))}
                          className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                        >
                          {MONTH_NAMES.map((name, idx) => (
                            <option key={name} value={idx}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-medium text-stone-600 mb-1">
                        Año
                      </label>
                      <select
                        value={accYear}
                        onChange={(e) => setAccYear(Number(e.target.value))}
                        className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                      >
                        {availableYears.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* 8-Column KPI Strip (2 balanced rows of 4 cards) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-stone-200 rounded-xl p-5">
                  <p className="text-xs text-stone-500">Ventas (Productos neto)</p>
                  <p className="mt-1.5 text-2xl font-semibold text-stone-900 tabular-nums">
                    {formatCurrency(accounting.totalProductsSales, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    {filteredAccountingOrders.length} ventas · {soldLineItems.reduce((a, i) => a + i.qty, 0)} uds.
                  </p>
                </div>

                <div className="bg-white border border-rose-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-rose-700 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Descuentos Otorgados</span>
                  </p>
                  <p className="mt-1.5 text-2xl font-semibold text-rose-800 tabular-nums">
                    {formatCurrency(accounting.totalDiscounts, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    Ya descontados de las ventas netas
                  </p>
                </div>

                <div className="bg-white border border-[#E7C2D1] rounded-xl p-5">
                  <p className="text-xs font-medium text-[#B5446E] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" />
                    <span>Domicilios Cobrados</span>
                  </p>
                  <p className="mt-1.5 text-2xl font-semibold text-stone-900 tabular-nums">
                    {formatCurrency(accounting.totalShipping, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    {accounting.shippingOrdersCount} pedidos con domicilio
                  </p>
                </div>

                <div
                  className={`rounded-xl p-5 border-2 ${
                    installmentPendingOrders.length > 0
                      ? 'bg-amber-50 border-amber-400'
                      : 'bg-white border-stone-200'
                  }`}
                >
                  <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    <span>Cuentas por Cobrar (2 Contados)</span>
                  </p>
                  <p className="mt-1.5 text-2xl font-bold text-amber-950 tabular-nums">
                    {formatCurrency(installmentsTotals.totalBalance, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-amber-900 tabular-nums">
                    {installmentPendingOrders.length} cuenta(s) pendiente(s)
                  </p>
                </div>

                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-emerald-900">Dinero Cobrado Real</p>
                  <p className="mt-1.5 text-2xl font-bold text-emerald-900 tabular-nums">
                    {formatCurrency(accounting.collectedTotalRevenue, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-700 tabular-nums">
                    Incluye abonos recibidos y domicilios
                  </p>
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-5">
                  <p className="text-xs text-stone-500">Valor Unitario (Compra)</p>
                  <p className="mt-1.5 text-2xl font-semibold text-stone-900 tabular-nums">
                    {formatCurrency(accounting.totalCOGS, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    Dif. bruta: {formatCurrency(accounting.grossProfit, storeConfig.currency)}
                  </p>
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-5">
                  <p className="text-xs text-stone-500">Gastos Operativos</p>
                  <p className="mt-1.5 text-2xl font-semibold text-stone-900 tabular-nums">
                    {formatCurrency(accounting.totalExpenses, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 tabular-nums">
                    {filteredAccountingExpenses.length} movimientos registrados
                  </p>
                </div>

                <div className="bg-[#FDF2F6] border border-stone-300 rounded-xl p-5">
                  <p className="text-xs font-medium text-stone-700">Diferencia / Ganancia Neta</p>
                  <p
                    className={`mt-1.5 text-2xl font-semibold tabular-nums ${
                      accounting.netAccountingProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(accounting.netAccountingProfit, storeConfig.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-600 tabular-nums">
                    Margen neto sobre productos: {accounting.marginPct}%
                  </p>
                </div>
              </div>

              {/* Dedicated Cuentas por Cobrar Section inside Contabilidad */}
              <div
                className={`rounded-xl border-2 p-6 space-y-4 ${
                  installmentPendingOrders.length > 0
                    ? 'bg-amber-50/75 border-amber-300'
                    : 'bg-white border-stone-200'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                      <Clock className="w-5 h-5 text-amber-700" />
                      <span>Cuentas por Cobrar en Contabilidad (Dos Contados)</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-stone-600 mt-0.5">
                      Cuando el cliente termine de pagar el saldo restante, pasará automáticamente a{' '}
                      <strong>Ventas Cerradas (100% Pagadas)</strong>. Si devuelve el producto, puedes anularlo aquí mismo.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('installments')}
                      className="px-3.5 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-400 rounded-lg hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                    >
                      Ir a Cuentas por Cobrar ({installmentPendingOrders.length})
                    </button>
                  </div>
                </div>

                {installmentPendingOrders.length === 0 ? (
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-600 flex flex-wrap items-center justify-between gap-2">
                    <span>No hay saldos pendientes por cobrar en este momento.</span>
                    {cancelledTotals.count > 0 && (
                      <span className="text-stone-500">
                        Devoluciones / anulaciones históricas: <strong>{cancelledTotals.count}</strong> (abonos devueltos:{' '}
                        <strong>{formatCurrency(cancelledTotals.refunded, storeConfig.currency)}</strong>)
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto bg-white border border-amber-300 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-amber-100/80 border-b border-amber-300 text-xs text-amber-950">
                          <th className="py-2.5 px-3 font-semibold">Pedido / Fecha</th>
                          <th className="py-2.5 px-3 font-semibold">Cliente</th>
                          <th className="py-2.5 px-3 font-semibold">Productos</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Total Venta</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Abonado</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Por Cobrar</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {installmentPendingOrders.map((order) => {
                          const balance = Math.max(0, Number(order.balanceDue ?? 0));
                          const paid = Math.max(0, Number(order.paidAmount ?? order.total - balance));
                          return (
                            <tr key={order.id} className="hover:bg-amber-50/60">
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <p className="font-mono text-xs font-semibold text-stone-900">
                                  {order.orderCode}
                                </p>
                                <p className="text-[11px] text-stone-500">
                                  {formatDateOnly(order.closedAt || order.createdAt)}
                                </p>
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="font-medium text-stone-900">{order.customerName}</p>
                                <p className="text-[11px] text-stone-500">{order.customerPhone}</p>
                                {order.customerAddress && (
                                  <a
                                    href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Abrir recorrido en Google Maps"
                                    className="mt-0.5 inline-flex items-start gap-1 text-[10px] text-[#B5446E] hover:underline max-w-[200px]"
                                  >
                                    <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                                    <span className="line-clamp-1">{order.customerAddress}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0 mt-0.5" />
                                  </a>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-xs text-stone-700 max-w-[200px]">
                                {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-stone-900">
                                {formatCurrency(order.total, storeConfig.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-800">
                                {formatCurrency(paid, storeConfig.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-bold text-amber-900">
                                {formatCurrency(balance, storeConfig.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setReturningOrder(order)}
                                    className="px-2.5 py-1.5 text-[11px] font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                                  >
                                    Devolución
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSettlingOrder(order)}
                                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-amber-600 rounded-md hover:bg-amber-700 cursor-pointer"
                                  >
                                    Saldar
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {cancelledTotals.count > 0 && installmentPendingOrders.length > 0 && (
                  <p className="text-xs text-stone-600">
                    Devoluciones / pedidos anulados registrados: <strong>{cancelledTotals.count}</strong> · Total abonos devueltos:{' '}
                    <strong className="text-red-700">
                      {formatCurrency(cancelledTotals.refunded, storeConfig.currency)}
                    </strong>{' '}
                    (excluidos de las ventas activas).
                  </p>
                )}
              </div>

              {/* Interactive 2-Window & Calendar Comparative Report */}
              <ComparativeReportPanel
                closedOrders={closedOrders}
                expenses={expenses}
                availableYears={availableYears}
                currency={storeConfig.currency}
                defaultMonth={accMonth}
                defaultYear={accYear}
                onSelectMonthInAccounting={(m, y) => {
                  setAccMonth(m);
                  setAccYear(y);
                  setAccFilterMode('month');
                }}
              />

              {/* Detailed Unit Cost vs Public Price + Delivery + Date Breakdown for Sold Items */}
              <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="p-6 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-semibold text-stone-900">
                      Detalle por Producto Vendido: Fecha, Domicilio, Compra y Valor al Público
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-stone-600">
                      Cada venta muestra su fecha exacta, lo que pagaron de domicilio, el valor unitario de compra, el valor al público y tu diferencia.
                    </p>
                  </div>
                </div>

                {soldLineItems.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Calculator className="w-7 h-7 text-stone-300 mx-auto" />
                    <p className="text-base font-display font-semibold text-stone-900">
                      {closedOrders.length === 0
                        ? 'Tu contabilidad está en $0, lista para tus ventas reales'
                        : 'No hay ventas cerradas en la fecha o periodo seleccionado'}
                    </p>
                    <p className="text-xs sm:text-sm text-stone-600 max-w-lg mx-auto">
                      {closedOrders.length === 0
                        ? 'Cada vez que cierres un pedido en Pedidos WhatsApp, aquí aparecerá el detalle por producto con fecha, domicilio y ganancia.'
                        : 'Prueba cambiando la fecha, el mes o el año arriba, o selecciona «Todo» para ver el historial completo.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#FDF2F6] border-b border-stone-200 text-xs text-stone-600">
                          <th className="py-3 px-4 font-semibold whitespace-nowrap">Fecha Venta</th>
                          <th className="py-3 px-4 font-semibold">Producto / Venta</th>
                          <th className="py-3 px-4 font-semibold text-center">Cant.</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor Unitario (Compra)</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor al Público</th>
                          <th className="py-3 px-4 font-semibold text-right">Diferencia c/u</th>
                          <th className="py-3 px-4 font-semibold text-right">Domicilio</th>
                          <th className="py-3 px-4 font-semibold text-right">Total Compra</th>
                          <th className="py-3 px-4 font-semibold text-right">Total Público</th>
                          <th className="py-3 px-4 font-semibold text-right">Diferencia Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {soldLineItems.map((row) => (
                          <tr
                            key={row.key}
                            className={
                              row.isTwoInstallmentsPending
                                ? 'bg-amber-50/75 border-l-4 border-l-amber-400 hover:bg-amber-100/60'
                                : row.isExample
                                  ? 'bg-[#FDF2F6]/45'
                                  : 'hover:bg-[#FDF2F6]/50'
                            }
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <p className="font-medium text-stone-900 tabular-nums">
                                {formatDateOnly(row.date)}
                              </p>
                              <p className="text-[11px] text-stone-500 tabular-nums">
                                {formatTimeOnly(row.date)}
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-stone-900">{row.name}</p>
                              <p className="text-[11px] text-stone-500">
                                {row.category} · <span className="font-mono">{row.orderCode}</span> ·{' '}
                                {row.customerName} ·{' '}
                                <span className="text-[#B5446E] font-medium">
                                  {row.paymentMethod === 'Transferencia / Nequi'
                                    ? 'Nequi / Transf.'
                                    : row.paymentMethod}
                                </span>
                              </p>
                              {row.isTwoInstallmentsPending && (
                                <p className="mt-1 inline-block px-2 py-0.5 text-[10px] font-semibold bg-amber-200 text-amber-950 border border-amber-400 rounded">
                                  2 Contados · Abono:{' '}
                                  {formatCurrency(row.orderPaidAmount, storeConfig.currency)} · Falta:{' '}
                                  {formatCurrency(row.orderBalanceDue, storeConfig.currency)}
                                </p>
                              )}
                              {row.isFirstItemOfOrder && row.orderDiscount > 0 && (
                                <p className="mt-1 inline-block ml-1 px-2 py-0.5 text-[10px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 rounded">
                                  Descuento: −{formatCurrency(row.orderDiscount, storeConfig.currency)}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center font-medium tabular-nums">
                              {row.qty}
                            </td>
                            <td className="py-3 px-4 text-right text-stone-600 tabular-nums">
                              {formatCurrency(row.unitCost, storeConfig.currency)}
                            </td>
                            <td className="py-3 px-4 text-right font-medium text-stone-900 tabular-nums">
                              {formatCurrency(row.unitPrice, storeConfig.currency)}
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-medium tabular-nums ${
                                row.unitDiff >= 0 ? 'text-emerald-800' : 'text-red-700'
                              }`}
                            >
                              {row.unitDiff >= 0 ? '+' : ''}
                              {formatCurrency(row.unitDiff, storeConfig.currency)} ({row.marginPct}%)
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums">
                              {row.isFirstItemOfOrder ? (
                                row.orderShippingCost > 0 ? (
                                  <span className="font-medium text-[#B5446E]">
                                    {formatCurrency(row.orderShippingCost, storeConfig.currency)}
                                  </span>
                                ) : (
                                  <span className="text-stone-400">
                                    {formatCurrency(0, storeConfig.currency)}
                                  </span>
                                )
                              ) : (
                                <span className="text-[11px] text-stone-400">Mismo pedido</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right text-stone-600 tabular-nums">
                              {formatCurrency(row.totalCost, storeConfig.currency)}
                            </td>
                            <td className="py-3 px-4 text-right font-semibold text-stone-900 tabular-nums">
                              {formatCurrency(row.totalPublic, storeConfig.currency)}
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-semibold tabular-nums ${
                                row.totalDiff >= 0 ? 'text-emerald-800' : 'text-red-700'
                              }`}
                            >
                              {row.totalDiff >= 0 ? '+' : ''}
                              {formatCurrency(row.totalDiff, storeConfig.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#FDF2F6] border-t border-stone-200 font-semibold text-stone-900">
                          <td className="py-3 px-4" colSpan={2}>
                            Totales del periodo ({soldLineItems.reduce((a, r) => a + r.qty, 0)} uds.)
                          </td>
                          <td className="py-3 px-4 text-center tabular-nums">
                            {soldLineItems.reduce((a, r) => a + r.qty, 0)}
                          </td>
                          <td className="py-3 px-4 text-right text-stone-500 text-xs font-normal" colSpan={3}>
                            Totales domicilio, compra y público
                          </td>
                          <td className="py-3 px-4 text-right text-[#B5446E] tabular-nums">
                            {formatCurrency(accounting.totalShipping, storeConfig.currency)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatCurrency(
                              soldLineItems.reduce((a, r) => a + r.totalCost, 0),
                              storeConfig.currency
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatCurrency(
                              soldLineItems.reduce((a, r) => a + r.totalPublic, 0),
                              storeConfig.currency
                            )}
                          </td>
                          <td className="py-3 px-4 text-right text-emerald-800 tabular-nums">
                            +
                            {formatCurrency(
                              soldLineItems.reduce((a, r) => a + r.totalDiff, 0),
                              storeConfig.currency
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>

                    {(accounting.totalDiscounts > 0 ||
                      accounting.totalExpenses > 0 ||
                      accounting.totalShipping > 0) && (
                      <div className="px-4 py-3 bg-white border-t border-stone-200 text-xs text-stone-600 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Conciliación: Productos{' '}
                          <strong className="text-stone-900 tabular-nums">
                            {formatCurrency(
                              soldLineItems.reduce((a, r) => a + r.totalDiff, 0),
                              storeConfig.currency
                            )}
                          </strong>
                          {accounting.totalShipping > 0 && (
                            <>
                              {' '}
                              · Domicilios cobrados{' '}
                              <strong className="text-[#B5446E] tabular-nums">
                                {formatCurrency(accounting.totalShipping, storeConfig.currency)}
                              </strong>
                            </>
                          )}
                          {accounting.totalDiscounts > 0 && (
                            <>
                              {' '}
                              − Descuentos{' '}
                              <strong className="text-stone-900 tabular-nums">
                                {formatCurrency(accounting.totalDiscounts, storeConfig.currency)}
                              </strong>
                            </>
                          )}
                          {accounting.totalExpenses > 0 && (
                            <>
                              {' '}
                              − Gastos operativos{' '}
                              <strong className="text-stone-900 tabular-nums">
                                {formatCurrency(accounting.totalExpenses, storeConfig.currency)}
                              </strong>
                            </>
                          )}
                        </span>
                        <span className="font-semibold text-emerald-800 tabular-nums">
                          Ganancia Neta Real: {formatCurrency(accounting.netAccountingProfit, storeConfig.currency)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Catalog Reference Table: Unit Cost vs Public Price */}
              {products.length > 0 && (
                <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                  <div className="p-6 border-b border-stone-200">
                    <h2 className="text-lg font-display font-semibold text-stone-900">
                      Lista de Precios del Catálogo: Valor Unitario vs. Valor al Público
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-stone-600">
                      Referencia de margen por cada perfume y accesorio disponible en tu tienda.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#FDF2F6] border-b border-stone-200 text-xs text-stone-600">
                          <th className="py-3 px-4 font-semibold">Producto</th>
                          <th className="py-3 px-4 font-semibold">Categoría</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor Unitario (Compra)</th>
                          <th className="py-3 px-4 font-semibold text-right">Valor al Público</th>
                          <th className="py-3 px-4 font-semibold text-right">Diferencia por Unidad</th>
                          <th className="py-3 px-4 font-semibold text-center">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {products.map((prod) => {
                          const diff = prod.price - prod.cost;
                          const pct = prod.price > 0 ? Math.round((diff / prod.price) * 100) : 0;
                          return (
                            <tr key={prod.id} className="hover:bg-[#FDF2F6]/50">
                              <td className="py-3 px-4 font-medium text-stone-900">{prod.name}</td>
                              <td className="py-3 px-4 text-stone-600">{prod.category}</td>
                              <td className="py-3 px-4 text-right text-stone-600 tabular-nums">
                                {formatCurrency(prod.cost, storeConfig.currency)}
                              </td>
                              <td className="py-3 px-4 text-right font-semibold text-stone-900 tabular-nums">
                                {formatCurrency(prod.price, storeConfig.currency)}
                              </td>
                              <td
                                className={`py-3 px-4 text-right font-medium tabular-nums ${
                                  diff >= 0 ? 'text-emerald-800' : 'text-red-700'
                                }`}
                              >
                                {diff >= 0 ? '+' : ''}
                                {formatCurrency(diff, storeConfig.currency)} ({pct}%)
                              </td>
                              <td className="py-3 px-4 text-center tabular-nums text-stone-700">
                                {prod.stock} uds.
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Breakdowns + Inventory Valuation */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
                  <h2 className="text-lg font-display font-semibold text-stone-900">
                    Ingresos y Diferencia por Categoría y Pago
                  </h2>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between items-center py-2 border-b border-stone-100 gap-2">
                      <div>
                        <span className="text-stone-700 font-medium">Perfumes</span>
                        <p className="text-[11px] text-stone-500 tabular-nums">
                          Compra: {formatCurrency(accounting.categoryCost.Perfumes, storeConfig.currency)} · Dif.:{' '}
                          {formatCurrency(
                            accounting.byCategory.Perfumes - accounting.categoryCost.Perfumes,
                            storeConfig.currency
                          )}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(accounting.byCategory.Perfumes, storeConfig.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-stone-100 gap-2">
                      <div>
                        <span className="text-stone-700 font-medium">Accesorios</span>
                        <p className="text-[11px] text-stone-500 tabular-nums">
                          Compra: {formatCurrency(accounting.categoryCost.Accesorios, storeConfig.currency)} · Dif.:{' '}
                          {formatCurrency(
                            accounting.byCategory.Accesorios - accounting.categoryCost.Accesorios,
                            storeConfig.currency
                          )}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(accounting.byCategory.Accesorios, storeConfig.currency)}
                      </span>
                    </div>
                    {Object.entries(accounting.byPayment).map(([method, amount]) => (
                      <div
                        key={method}
                        className="flex justify-between py-2 border-b border-stone-100 last:border-b-0"
                      >
                        <span className="text-stone-600">{method}</span>
                        <span className="font-medium tabular-nums">
                          {formatCurrency(amount, storeConfig.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
                  <h2 className="text-lg font-display font-semibold text-stone-900">
                    Capital en Inventario Actual
                  </h2>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between py-2 border-b border-stone-100">
                      <span className="text-stone-600">Valor unitario invertido en stock</span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(accounting.inventoryCostValue, storeConfig.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-stone-100">
                      <span className="text-stone-600">Valor al público potencial en stock</span>
                      <span className="font-semibold text-stone-900 tabular-nums">
                        {formatCurrency(accounting.inventoryRetailValue, storeConfig.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-stone-600">Diferencia proyectada en inventario</span>
                      <span className="font-semibold text-emerald-800 tabular-nums">
                        {formatCurrency(
                          accounting.inventoryRetailValue - accounting.inventoryCostValue,
                          storeConfig.currency
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Operational Expenses Manager */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <h2 className="text-lg font-display font-semibold text-stone-900">
                  Registro de Gastos Operativos
                </h2>

                <form
                  onSubmit={handleAddExpense}
                  className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                >
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Descripción del gasto
                    </label>
                    <input
                      type="text"
                      required
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                      placeholder="Ej. Cajas de regalo, pauta Instagram..."
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Categoría
                    </label>
                    <select
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                      className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                    >
                      <option value="Inventario / Reposición">Inventario / Reposición</option>
                      <option value="Empaques y Frascos">Empaques y Frascos</option>
                      <option value="Envíos y Mensajería">Envíos y Mensajería</option>
                      <option value="Publicidad">Publicidad</option>
                      <option value="Otros Gastos">Otros Gastos</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Monto ({storeConfig.currency})
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder="45000"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <button
                      type="submit"
                      disabled={savingExpense}
                      className="w-full py-2 px-4 text-sm font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                    >
                      {savingExpense ? 'Guardando...' : 'Agregar Gasto'}
                    </button>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 mb-1">Fecha</label>
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Medio de pago
                    </label>
                    <select
                      value={expPayment}
                      onChange={(e) => setExpPayment(e.target.value as PaidPaymentMethod)}
                      className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                    >
                      <option value="Transferencia / Nequi">Transferencia / Nequi</option>
                      <option value="Efectivo">Efectivo</option>
                      <option value="Tarjeta">Tarjeta</option>
                    </select>
                  </div>
                </form>

                {expenses.length > 0 && (
                  <div className="border border-stone-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#FDF2F6] border-b border-stone-200 text-xs text-stone-600">
                          <th className="py-2.5 px-4 font-semibold">Fecha</th>
                          <th className="py-2.5 px-4 font-semibold">Descripción</th>
                          <th className="py-2.5 px-4 font-semibold">Categoría</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Monto</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {expenses.map((exp) => (
                          <tr key={exp.id}>
                            <td className="py-2.5 px-4 font-mono text-xs text-stone-600">
                              {exp.date}
                            </td>
                            <td className="py-2.5 px-4 text-stone-900">{exp.description}</td>
                            <td className="py-2.5 px-4 text-stone-600">{exp.category}</td>
                            <td className="py-2.5 px-4 text-right font-semibold text-stone-900 tabular-nums">
                              {formatCurrency(exp.amount, storeConfig.currency)}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Eliminar gasto',
                                    description: `¿Deseas eliminar "${exp.description}" de la contabilidad?`,
                                    confirmLabel: 'Eliminar',
                                    destructive: true,
                                    action: async () => {
                                      await deleteDoc(doc(db, 'expenses', exp.id));
                                    },
                                  })
                                }
                                className="p-1 text-stone-400 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: GOOGLE WORKSPACE & STORE SETTINGS */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              {/* Google Sheets & Drive & Gmail Card */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-6">
                <div>
                  <h1 className="text-2xl font-display font-semibold text-stone-900">
                    Conexión con Google Sheets, Drive y Gmail
                  </h1>
                  <p className="mt-1 text-sm text-stone-600">
                    Vincula o crea tu hoja de Google Sheets para guardar cada venta cerrada, organiza tus fotos en Google Drive y activa comprobantes por Gmail.
                  </p>
                </div>

                <div className="p-4 bg-[#FDF2F6] border border-stone-200 rounded-xl space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-stone-900">
                        Hoja de cálculo de Ventas y Contabilidad
                      </p>
                      <p className="text-xs text-stone-600 mt-0.5">
                        {workspaceConfig.spreadsheetId
                          ? `Conectada: ${workspaceConfig.spreadsheetTitle}`
                          : 'Aún no has vinculado ninguna hoja de Google Sheets.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {workspaceConfig.spreadsheetUrl && (
                        <a
                          href={workspaceConfig.spreadsheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50"
                        >
                          <span>Abrir Google Sheet</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={handleCreateSpreadsheetConfirmed}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Crear Hoja Nueva</span>
                      </button>
                    </div>
                  </div>

                  {/* Link existing Sheet */}
                  <div className="pt-3 border-t border-stone-200 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={manualSheetId}
                      onChange={(e) => setManualSheetId(e.target.value)}
                      placeholder="O pega el enlace o ID de una hoja existente..."
                      className="flex-1 px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleLinkSpreadsheetId(manualSheetId)}
                      className="px-3.5 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
                    >
                      Vincular ID
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const token = await getToken();
                        if (!token) {
                          onReconnectGoogle();
                          return;
                        }
                        setLoadingSheetsList(true);
                        try {
                          const list = await listDriveSpreadsheets(token);
                          setDriveSheets(list);
                        } finally {
                          setLoadingSheetsList(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{loadingSheetsList ? 'Buscando...' : 'Buscar en Drive'}</span>
                    </button>
                  </div>

                  {driveSheets.length > 0 && (
                    <div className="bg-white border border-stone-200 rounded-lg divide-y divide-stone-100 max-h-44 overflow-y-auto">
                      {driveSheets.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleLinkSpreadsheetId(s.id)}
                          className="w-full px-3 py-2 text-left text-xs hover:bg-[#FDF2F6] flex items-center justify-between cursor-pointer"
                        >
                          <span className="font-medium text-stone-800">{s.name}</span>
                          <span className="text-[#B5446E]">Seleccionar</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Google Drive Folder */}
                <div className="p-4 bg-[#FDF2F6] border border-stone-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-900">
                      Carpeta de Fotos en Google Drive
                    </p>
                    <p className="text-xs text-stone-600 mt-0.5">
                      {workspaceConfig.driveFolderId
                        ? `Carpeta activa: ${workspaceConfig.driveFolderName}`
                        : 'Se creará automáticamente al montar la primera foto o ahora mismo.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: 'Preparar carpeta en Google Drive',
                        description:
                          `Se verificará o creará la carpeta "${workspaceConfig.driveFolderName || 'Lirios Fragancia & Accesorios - Fotos Catálogo'}" en tu Google Drive para almacenar las fotos de tus perfumes y accesorios.`,
                        confirmLabel: 'Preparar carpeta',
                        action: async () => {
                          const token = await getToken();
                          if (!token) {
                            onReconnectGoogle();
                            throw new Error('Reconecta tu cuenta de Google primero.');
                          }
                          const folder = await ensureDriveFolder(token);
                          await setDoc(doc(db, 'ownerConfig', 'workspace'), {
                            ...workspaceConfig,
                            driveFolderId: folder.id,
                            driveFolderName: folder.name,
                            ownerEmail: user.email || '',
                            authorizedEmails: workspaceConfig.authorizedEmails || [],
                            updatedAt: serverTimestamp(),
                          });
                          setStatusBanner({
                            type: 'success',
                            text: `Carpeta "${folder.name}" lista en Google Drive.`,
                          });
                        },
                      })
                    }
                    className="px-4 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
                  >
                    Verificar Carpeta Drive
                  </button>
                </div>
              </div>

              {/* Checkout Mode & PSE / Bre-B Direct Web Payment Config */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-display font-semibold text-stone-900 flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#B5446E]" />
                      <span>Modo de Compra y Pagos en Página (PSE y Bre-B)</span>
                    </h2>
                    <p className="mt-1 text-xs text-stone-600">
                      Elige si los clientes piden por WhatsApp, pagan en la página (PSE / Bre-B), o ambos. Tus llaves o cuentas <strong>nunca</strong> se ven en el catálogo, solo al momento final de pagar.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingMarketing}
                    onClick={async () => {
                      const cleanPrivKey = formPrivateBreBNequiKey.trim().slice(0, 80);
                      const cleanAvVillas = formPrivateAvVillasAccount.trim().slice(0, 80);
                      await handleSaveMarketingConfig(
                        formHideAccountNumbers
                          ? 'Pagos actualizados: tus números de cuenta y llave permanecen ocultos y privados.'
                          : 'Modo de compra y pagos PSE / Bre-B / Nequi actualizados.'
                      );
                      try {
                        await setDoc(doc(db, 'ownerConfig', 'workspace'), {
                          ...workspaceConfig,
                          ownerEmail: workspaceConfig.ownerEmail || user.email || '',
                          authorizedEmails: workspaceConfig.authorizedEmails || [],
                          privateBreBNequiKey: cleanPrivKey,
                          privateAvVillasAccount: cleanAvVillas,
                          updatedAt: serverTimestamp(),
                        });
                      } catch (err) {
                        handleFirestoreError(err, OperationType.WRITE, 'ownerConfig/workspace');
                      }
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingMarketing ? 'Guardando...' : 'Guardar Pagos'}
                  </button>
                </div>

                {(() => {
                  const trimmedKey = formPseWompiPublicKey.trim();
                  const hasValidWompi = isValidWompiPublicKey(trimmedKey);
                  const hasValidLink = Boolean(sanitizeHttpsUrl(formPsePaymentUrl));
                  const isGatewayActive = hasValidWompi || hasValidLink;
                  const hasManualBreBVisible =
                    !formHideAccountNumbers &&
                    Boolean((formPrivateBreBNequiKey || formBreBKey).trim());
                  return isGatewayActive ? (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-emerald-900">
                          Pasarela conectada y lista para recibir pagos web automáticos
                        </p>
                        <p className="text-[11px] text-emerald-800 mt-0.5 leading-snug">
                          Los clientes ya pueden elegir pagar por <strong>PSE, Nequi o Bre-B</strong> directo en tu tienda sin ver tus números de cuenta privados.
                        </p>
                      </div>
                    </div>
                  ) : hasManualBreBVisible ? (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-emerald-900">
                          Pago web con Llave Bre-B / Nequi activo en el catálogo
                        </p>
                        <p className="text-[11px] text-emerald-800 mt-0.5 leading-snug">
                          Los clientes ya ven la opción <strong>«Pagar en la página»</strong> con tu llave <strong>{formPrivateBreBNequiKey || formBreBKey}</strong>. Cuando quieras ocultarla y usar pasarela bancaria automática (PSE Bancolombia), pega tu llave pública de Wompi arriba.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                      <div className="flex items-start gap-2.5">
                        <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-amber-900">
                            Por seguridad, el catálogo está enviando pedidos solo a WhatsApp por ahora
                          </p>
                          <p className="text-[11px] text-amber-900/90 mt-0.5 leading-snug">
                            Como tienes marcada la casilla <strong>«Ocultar mis números de cuenta»</strong> y todavía no has pegado una <strong>Llave Pública Wompi (<code className="font-mono">pub_prod_...</code>)</strong> ni link HTTPS, el cliente ve solo WhatsApp. Si quieres que paguen desde la página <strong>ya mismo</strong> con tu Llave Bre-B / Nequi sin esperar Wompi, desmarca «Ocultar» o pulsa el botón.
                          </p>
                        </div>
                      </div>
                      {formPrivateBreBNequiKey.trim() && (
                        <button
                          type="button"
                          disabled={savingMarketing}
                          onClick={async () => {
                            const cleanPrivKey = formPrivateBreBNequiKey.trim().slice(0, 80);
                            const cleanAvVillas = formPrivateAvVillasAccount.trim().slice(0, 80);
                            setFormHideAccountNumbers(false);
                            setFormBreBKey(cleanPrivKey);
                            await handleSaveMarketingConfig(
                              '¡Activado! Los clientes ya pueden elegir «Pagar en la página» con tu Llave Bre-B / Nequi.',
                              {
                                hideAccountNumbersFromCustomer: false,
                                breBKey: cleanPrivKey,
                                checkoutMode: formCheckoutMode === 'whatsapp' ? 'both' : formCheckoutMode,
                              }
                            );
                            if (formCheckoutMode === 'whatsapp') setFormCheckoutMode('both');
                            try {
                              await setDoc(doc(db, 'ownerConfig', 'workspace'), {
                                ...workspaceConfig,
                                ownerEmail: workspaceConfig.ownerEmail || user.email || '',
                                authorizedEmails: workspaceConfig.authorizedEmails || [],
                                privateBreBNequiKey: cleanPrivKey,
                                privateAvVillasAccount: cleanAvVillas,
                                updatedAt: serverTimestamp(),
                              });
                            } catch (err) {
                              handleFirestoreError(err, OperationType.WRITE, 'ownerConfig/workspace');
                            }
                          }}
                          className="px-3.5 py-2 text-[11px] font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Activar pago con mi Llave en la página ahora
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* 3 Checkout Modes */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        value: 'both',
                        title: 'Ambos habilitados',
                        desc: 'El cliente elige pagar en la página (PSE / Bre-B) o por WhatsApp.',
                      },
                      {
                        value: 'web',
                        title: 'Solo Compra en Página',
                        desc: 'Paga por PSE o Bre-B directo en la web sin enviar a WhatsApp.',
                      },
                      {
                        value: 'whatsapp',
                        title: 'Solo WhatsApp',
                        desc: 'Desactiva compra web y envía todos los pedidos directo a WhatsApp.',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = formCheckoutMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={savingMarketing}
                        onClick={() => {
                          setFormCheckoutMode(opt.value);
                          void handleSaveMarketingConfig(
                            `Modo "${opt.title}" guardado automáticamente.`,
                            { checkoutMode: opt.value }
                          );
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-[#FDF2F6] border-[#B5446E] ring-1 ring-[#B5446E]'
                            : 'bg-white border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        <p
                          className={`text-xs font-semibold ${
                            active ? 'text-[#B5446E]' : 'text-stone-900'
                          }`}
                        >
                          {opt.title}
                        </p>
                        <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* PSE Config */}
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-stone-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formPseEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormPseEnabled(checked);
                          void handleSaveMarketingConfig(
                            checked ? 'Opción PSE habilitada automáticamente.' : 'Opción PSE desactivada.',
                            { pseEnabled: checked }
                          );
                        }}
                        className="rounded border-stone-300"
                      />
                      <span>Habilitar pago automático por PSE</span>
                    </label>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Opción A (Recomendada tipo Mercado Libre): Llave Pública Wompi
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={formPseWompiPublicKey}
                        onChange={(e) => setFormPseWompiPublicKey(e.target.value)}
                        placeholder="pub_prod_xxxxxxxx... (SOLO llave pública, nunca prv_)"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded-lg"
                      />
                      <p className="mt-1 text-[11px] text-stone-500 leading-snug">
                        Con tu Llave Pública de Wompi (<code className="font-mono">pub_prod_...</code>), la tienda abre PSE con el valor exacto y código del pedido prellenados automáticamente hacia tu cuenta bancaria vinculada.
                      </p>
                      {formPseWompiPublicKey.trim() &&
                        (formPseWompiPublicKey.trim().startsWith('prv_') ||
                        formPseWompiPublicKey.trim().startsWith('sk_') ? (
                          <p className="mt-1.5 text-[11px] font-semibold text-red-700">
                            ¡Atención! Esa es una llave privada. Borra y pega únicamente tu Llave Pública (pub_prod_...).
                          </p>
                        ) : isValidWompiPublicKey(formPseWompiPublicKey) ? (
                          <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                            Llave Pública Wompi válida · lista para guardar y activar.
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                            Formato esperado: pub_prod_... o pub_test_...
                          </p>
                        ))}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Opción B: Link directo de pago PSE (Wompi, Bold o Mercado Pago)
                      </label>
                      <input
                        type="url"
                        value={formPsePaymentUrl}
                        onChange={(e) => setFormPsePaymentUrl(e.target.value)}
                        placeholder="https://checkout.wompi.co/... o link de Bold (opcional)"
                        className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Bre-B / Nequi / AV Villas Config */}
                  <div className="p-4 bg-[#FDF2F6] border border-[#E7C2D1] rounded-xl space-y-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-stone-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formBreBEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormBreBEnabled(checked);
                          void handleSaveMarketingConfig(
                            checked
                              ? 'Bre-B / Nequi / AV Villas habilitado automáticamente.'
                              : 'Bre-B / Nequi / AV Villas desactivado.',
                            { breBEnabled: checked }
                          );
                        }}
                        className="rounded border-stone-300"
                      />
                      <Landmark className="w-4 h-4 text-[#B5446E]" />
                      <span>Habilitar Bre-B / Nequi / AV Villas</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formNequiEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormNequiEnabled(checked);
                          void handleSaveMarketingConfig(
                            checked
                              ? 'Botón Nequi visible para clientes.'
                              : 'Botón Nequi ocultado del checkout.',
                            { nequiEnabled: checked }
                          );
                        }}
                        className="rounded border-stone-300"
                      />
                      <span>Mostrar botón «Nequi» al cliente junto a PSE y Bre-B</span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          1. Tu Llave Bre-B y Nequi (Uso privado)
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={formPrivateBreBNequiKey}
                          onChange={(e) => setFormPrivateBreBNequiKey(e.target.value)}
                          placeholder="Ej. @lirios o 312XXXXXXX"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          2. Cuenta Banco AV Villas (Uso privado)
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={formPrivateAvVillasAccount}
                          onChange={(e) => setFormPrivateAvVillasAccount(e.target.value)}
                          placeholder="Ej. Ahorros 123-456789-0"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-stone-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <label className="flex items-start gap-2 p-2.5 bg-white border border-[#E7C2D1] rounded-lg cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formHideAccountNumbers}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormHideAccountNumbers(checked);
                          const cleanPrivKey = formPrivateBreBNequiKey.trim().slice(0, 80);
                          void handleSaveMarketingConfig(
                            checked
                              ? 'Tus números permanecen ocultos al cliente (requiere Wompi para pago web).'
                              : 'Tu Llave Bre-B / Nequi ya es visible en la página al momento de pagar.',
                            {
                              hideAccountNumbersFromCustomer: checked,
                              breBKey: checked ? '' : cleanPrivKey,
                            }
                          );
                        }}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <div>
                        <span className="block text-xs font-semibold text-stone-900">
                          Ocultar mis números de cuenta, Nequi y Llave al cliente
                        </span>
                        <span className="block text-[11px] text-stone-600 leading-snug mt-0.5">
                          Activado: tus números nunca salen en la tienda (usa tu pasarela Wompi / Bold). Si quieres aceptar transferencia manual por la web sin Wompi, desmarca esta casilla y presiona Guardar Pagos.
                        </span>
                      </div>
                    </label>

                    {!formHideAccountNumbers && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 mb-1">
                            Titular
                          </label>
                          <input
                            type="text"
                            maxLength={80}
                            value={formBreBHolderName}
                            onChange={(e) => setFormBreBHolderName(e.target.value)}
                            placeholder="Nombre del titular"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 mb-1">
                            Banco / Entidad
                          </label>
                          <input
                            type="text"
                            maxLength={80}
                            value={formBreBEntity}
                            onChange={(e) => setFormBreBEntity(e.target.value)}
                            placeholder="Banco AV Villas / Nequi"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* PSE Automation, Requirements & Security Evaluation Card */}
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2.5 text-xs text-emerald-950">
                  <div className="flex items-center gap-2 font-semibold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
                    <span>Requisitos y pasos para activar pagos desde la página cuando tengas tu cuenta</span>
                  </div>
                  <div className="p-2.5 bg-white/80 border border-emerald-200/80 rounded-lg text-[11px] text-emerald-950 leading-relaxed">
                    <strong>Requisitos para registrarte gratis (Persona Natural):</strong> Cédula de ciudadanía, <strong>RUT</strong> (Persona Natural) y tu <strong>Nequi</strong> a tu nombre (con más de 30 días de creado) o cuenta Bancolombia para recibir los abonos. Sin mensualidad ($0 fijo).
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-emerald-900 leading-relaxed">
                    <li>
                      Crea gratis tu cuenta de comercio en <strong>Wompi</strong> (<code className="font-mono">comercios.wompi.co</code>) o activa <strong>Nequi Negocios</strong> (o Bold / Mercado Pago) y vincula ahí tu Nequi/cuenta una sola vez.
                    </li>
                    <li>
                      Copia arriba tu <strong>Llave Pública de Wompi (<code className="font-mono">pub_prod_...</code>)</strong> o tu <strong>Link HTTPS</strong> y presiona <strong>Guardar Pagos</strong>. Tus números de cuenta bancaria y llave privada nunca aparecen al cliente.
                    </li>
                    <li>
                      Al guardar, la tienda activa sola el botón <strong>«Pagar en la página»</strong>: primero guarda el pedido con código <code className="font-mono">PED-...</code> en tu panel y luego abre la pasarela oficial cifrada para que el cliente pague desde Bancolombia, PSE, Nequi o Bre-B.
                    </li>
                  </ol>
                  <p className="text-[11px] text-emerald-900/90 pt-1 border-t border-emerald-200/80 leading-relaxed">
                    <strong>Seguridad verificada:</strong> Conexión HTTPS, acceso administrativo restringido a tu correo Google verificado, pedidos bloqueados al público y rechazo automático de llaves privadas (<code className="font-mono">prv_</code> / <code className="font-mono">sk_</code>). <strong>Antes de despachar:</strong> verifica en tu app Wompi/Nequi que la referencia <code className="font-mono">PED-...</code> aparezca <em>Aprobada</em>.
                  </p>
                </div>
              </div>

              {/* Storefront & WhatsApp Config */}
              <form
                onSubmit={handleSaveSettings}
                className="bg-white border border-stone-200 rounded-xl p-6 space-y-4"
              >
                <h2 className="text-xl font-display font-semibold text-stone-900">
                  Configuración de Tienda y WhatsApp
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Nombre de la tienda
                    </label>
                    <input
                      type="text"
                      required
                      value={formStoreName}
                      onChange={(e) => setFormStoreName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      WhatsApp del dueño (con indicativo, ej. 57312...)
                    </label>
                    <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
                      <input
                        type="text"
                        required
                        value={formWhatsapp}
                        onChange={(e) => {
                          setFormWhatsapp(e.target.value);
                          setWhatsappSavedBadge(null);
                        }}
                        placeholder="573001234567"
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={savingWhatsapp}
                        onClick={() => void saveOwnerWhatsapp(formWhatsapp)}
                        className="px-3 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {savingWhatsapp ? '...' : 'Guardar'}
                      </button>
                      <a
                        href={buildWhatsAppDirectUrl(
                          formWhatsapp || storeConfig.whatsappPhone,
                          `*NUEVO PEDIDO DE LIRIOS* (${
                            formStoreName || storeConfig.storeName
                          })\nPrueba de conexión: los pedidos del catálogo llegarán identificados así a este WhatsApp.`,
                          waLaunchMode
                        )}
                        target={waTarget}
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#1F7A4C] rounded-lg hover:bg-[#18633D] whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Probar</span>
                      </a>
                    </div>
                    <p className="mt-1 text-[11px] text-stone-500">
                      {whatsappSavedBadge ? (
                        <span className="text-emerald-800 font-medium">{whatsappSavedBadge}</span>
                      ) : (
                        <>
                          Los pedidos salen con encabezado <strong>NUEVO PEDIDO DE LIRIOS</strong> hacia{' '}
                          <strong className="font-mono">
                            +{cleanWhatsappPhone(storeConfig.whatsappPhone)}
                          </strong>
                          .
                        </>
                      )}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Moneda</label>
                    <select
                      value={formCurrency}
                      onChange={(e) => setFormCurrency(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                    >
                      <option value="COP">COP ($ Pesos)</option>
                      <option value="USD">USD ($ Dólares)</option>
                      <option value="MXN">MXN ($ Pesos MX)</option>
                      <option value="EUR">EUR (€ Euros)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Domicilio Cali urbana ({formCurrency})
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formCaliDeliveryFee}
                        onChange={(e) => {
                          setFormCaliDeliveryFee(e.target.value);
                          setDeliveryFeeSavedBadge(null);
                        }}
                        onBlur={() => {
                          const parsed = Math.max(
                            0,
                            Math.min(
                              1000000,
                              Math.round(parseMoneyInput(formCaliDeliveryFee, formCurrency || storeConfig.currency))
                            )
                          );
                          if (parsed !== Number(storeConfig.caliDeliveryFee ?? 10000)) {
                            void saveCaliDeliveryFee(formCaliDeliveryFee);
                          }
                        }}
                        placeholder="3000"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={savingDeliveryFee}
                        onClick={() => void saveCaliDeliveryFee(formCaliDeliveryFee)}
                        className="px-3 py-2 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {savingDeliveryFee ? '...' : 'Actualizar'}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-stone-500">
                      {deliveryFeeSavedBadge ? (
                        <span className="text-emerald-800 font-medium">{deliveryFeeSavedBadge}</span>
                      ) : (
                        <>
                          Activo en catálogo:{' '}
                          <strong>
                            {storeConfig.caliFreeDelivery
                              ? 'Gratis (Domicilio GRATIS activo)'
                              : formatCurrency(
                                  Number(storeConfig.caliDeliveryFee ?? 10000),
                                  storeConfig.currency
                                )}
                          </strong>
                          .
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Mensaje de bienvenida del catálogo
                  </label>
                  <input
                    type="text"
                    value={formTagline}
                    onChange={(e) => setFormTagline(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-stone-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={formAutoEmail}
                    onChange={(e) => setFormAutoEmail(e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  <span>
                    Marcar por defecto el envío de comprobante por Gmail cuando el cliente deje su correo
                  </span>
                </label>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                  >
                    {savingSettings ? 'Guardando...' : 'Guardar Configuración'}
                  </button>
                </div>
              </form>

              {/* Authorized Personal Owner Emails Card */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-xl font-display font-semibold text-stone-900">
                    Correos personales autorizados como Dueño
                  </h2>
                  <p className="mt-1 text-sm text-stone-600">
                    Agrega aquí tu correo personal de Gmail para poder entrar al Panel del Dueño desde cualquier dispositivo.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={newOwnerEmailInput}
                    onChange={(e) => setNewOwnerEmailInput(e.target.value)}
                    placeholder="tucorreopersonal@gmail.com"
                    className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = newOwnerEmailInput.trim().toLowerCase();
                      if (!clean || !clean.includes('@')) return;
                      const current = workspaceConfig.authorizedEmails || [];
                      if (current.includes(clean)) {
                        setNewOwnerEmailInput('');
                        return;
                      }
                      const next = [...current, clean].slice(0, 10);
                      await setDoc(doc(db, 'ownerConfig', 'workspace'), {
                        ...workspaceConfig,
                        ownerEmail: workspaceConfig.ownerEmail || user.email || '',
                        authorizedEmails: next,
                        updatedAt: serverTimestamp(),
                      });
                      setNewOwnerEmailInput('');
                      setStatusBanner({
                        type: 'success',
                        text: `Correo ${clean} autorizado como dueño. Recuerda también añadirlo en "Usuarios de prueba" de Google Auth Platform.`,
                      });
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Autorizar correo
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between px-3 py-2 bg-[#FDF2F6] border border-stone-200 rounded-lg">
                    <span className="font-medium text-stone-800">
                      {ADMIN_EMAIL} (Principal)
                    </span>
                    <span className="text-stone-500">Siempre activo</span>
                  </div>
                  {(workspaceConfig.authorizedEmails || []).map((emailItem) => (
                    <div
                      key={emailItem}
                      className="flex items-center justify-between px-3 py-2 bg-white border border-stone-200 rounded-lg"
                    >
                      <span className="text-stone-800">{emailItem}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = (workspaceConfig.authorizedEmails || []).filter(
                            (e) => e !== emailItem
                          );
                          await setDoc(doc(db, 'ownerConfig', 'workspace'), {
                            ...workspaceConfig,
                            ownerEmail: workspaceConfig.ownerEmail || user.email || '',
                            authorizedEmails: next,
                            updatedAt: serverTimestamp(),
                          });
                        }}
                        className="text-red-700 hover:underline cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  ))}
                </div>

                <div className="p-3.5 bg-[#FDF2F6] border border-stone-200 rounded-lg text-xs text-stone-700">
                  Los correos agregados aquí pueden entrar al Panel del Dueño pulsando{' '}
                  <strong>Sign in with Google</strong> para editar perfumes, precios, stock y cerrar ventas de WhatsApp sin bloqueos. Cuando necesites sincronizar con Google Sheets, Drive o Gmail, usa el botón{' '}
                  <strong>Conectar Google Workspace</strong> con tu cuenta principal (<code>{ADMIN_EMAIL}</code>).
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Modals */}
      <CloseSaleModal
        key={`${closingOrder?.id || 'none'}-${closingInitialPlan}`}
        order={closingOrder}
        initialPaymentPlan={closingInitialPlan}
        products={products}
        storeConfig={storeConfig}
        workspaceConfig={workspaceConfig}
        hasWorkspaceToken={hasWorkspaceToken}
        onClose={() => setClosingOrder(null)}
        onConfirmCloseSale={handleConfirmCloseSale}
        onReconnectGoogle={onReconnectGoogle}
      />

      <SettleInstallmentModal
        order={settlingOrder}
        storeConfig={storeConfig}
        workspaceConfig={workspaceConfig}
        hasWorkspaceToken={hasWorkspaceToken}
        onClose={() => setSettlingOrder(null)}
        onSettlePayment={handleSettleInstallment}
        onReconnectGoogle={onReconnectGoogle}
      />

      <ReturnInstallmentModal
        order={returningOrder}
        storeConfig={storeConfig}
        onClose={() => setReturningOrder(null)}
        onConfirmReturn={handleReturnCancelOrder}
      />

      <DirectSaleModal
        open={directSaleOpen}
        initialPaymentPlan={directSaleDefaultPlan}
        products={products}
        storeConfig={storeConfig}
        onClose={() => setDirectSaleOpen(false)}
        onCreateOrder={handleCreateDirectOrder}
      />

      {editingProduct && (
        <ProductEditorModal
          product={editingProduct.product}
          isNew={editingProduct.isNew}
          storeConfig={storeConfig}
          workspaceConfig={workspaceConfig}
          hasWorkspaceToken={hasWorkspaceToken}
          isLoggingIn={isLoggingIn}
          authError={authError}
          getToken={getToken}
          onReconnectGoogle={onReconnectGoogle}
          onInvalidateWorkspaceToken={onInvalidateWorkspaceToken}
          onUpdateWorkspaceFolder={async (folderId, folderName) => {
            await setDoc(doc(db, 'ownerConfig', 'workspace'), {
              ...workspaceConfig,
              driveFolderId: folderId,
              driveFolderName: folderName,
              ownerEmail: user.email || '',
              authorizedEmails: workspaceConfig.authorizedEmails || [],
              updatedAt: serverTimestamp(),
            });
          }}
          onSaveProduct={handleSaveProduct}
          onClose={() => setEditingProduct(null)}
        />
      )}

      <ConfirmActionModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        details={confirmState?.details}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        loading={confirmLoading}
        onConfirm={runConfirm}
        onCancel={() => setConfirmState(null)}
      />

      {trackingOrder && (() => {
        const isLocalModal = isLocalDeliveryCarrier(trackCarrier);
        const modalStepIndex = SHIPPING_TIMELINE_STEPS.findIndex(
          (s) => s.status === trackStatus
        );
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4 overscroll-contain"
            role="dialog"
            aria-modal="true"
            aria-label="Recorrido, entrega y guía de envío"
            onClick={() => setTrackingOrder(null)}
          >
            <div
              className="w-full max-w-xl bg-white rounded-2xl overflow-hidden shadow-2xl border border-stone-200 max-h-[92dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-stone-200 bg-[#FDF2F6] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#B5446E]" />
                    <span>Recorrido y Guía · {trackingOrder.orderCode}</span>
                  </h2>
                  <p className="text-xs text-stone-600">
                    Cliente: <strong>{trackingOrder.customerName}</strong> ({trackingOrder.customerPhone})
                  </p>
                  {trackingOrder.customerAddress && (
                    <a
                      href={buildGoogleMapsDirectionsUrl(trackingOrder.customerAddress, originQuery)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir recorrido en Google Maps"
                      className="mt-1 inline-flex items-start gap-1.5 text-xs text-[#B5446E] hover:underline bg-white border border-[#E7C2D1] rounded-lg px-2.5 py-1"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{trackingOrder.customerAddress}</span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-white bg-[#B5446E] rounded shrink-0">
                        <span>Recorrido Maps</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </span>
                    </a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setTrackingOrder(null)}
                  aria-label="Cerrar modal de recorrido y guía"
                  className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveOrderTracking} className="p-5 overflow-y-auto space-y-4">
                <CurrentOriginBar
                  compact
                  origin={currentOrigin}
                  gpsLoading={gpsLoading}
                  gpsError={gpsError}
                  onRefreshGps={() => refreshGpsLocation(false)}
                  onSetManualOrigin={setManualOrigin}
                  onClearOrigin={clearOrigin}
                />
                {/* 1. Interactive 6-step Recorrido Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-stone-800">
                      1. Paso actual en el recorrido del cliente
                    </label>
                    <button
                      type="button"
                      onClick={() => setTrackStatus('cancelado')}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer ${
                        trackStatus === 'cancelado'
                          ? 'bg-red-600 text-white border-red-700'
                          : 'bg-white text-stone-500 border-stone-200 hover:text-red-700'
                      }`}
                    >
                      Marcar cancelado
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {SHIPPING_TIMELINE_STEPS.map((step, idx) => {
                      const isCurrent = trackStatus === step.status;
                      const isDone = modalStepIndex > idx || (trackStatus === 'entregado' && idx === modalStepIndex);
                      return (
                        <button
                          key={step.status}
                          type="button"
                          onClick={() => setTrackStatus(step.status)}
                          className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                            isCurrent
                              ? 'bg-[#B5446E] text-white border-[#99345A] shadow-xs'
                              : isDone
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : 'bg-stone-50 text-stone-700 border-stone-200 hover:border-[#B5446E]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold opacity-85">
                              Paso {idx + 1}
                            </span>
                            {(isDone || isCurrent) && <Check className="w-3 h-3 shrink-0" />}
                          </div>
                          <p className="text-xs font-semibold leading-tight mt-0.5">
                            {step.title}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Delivery Mode Selector: Personal/Cali vs Otro Municipio (Servientrega) */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-stone-800">
                    2. ¿Cómo se entrega este pedido?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isLocalDeliveryCarrier(trackCarrier)) {
                          setTrackCarrier('Domiciliario');
                        }
                        setTrackUrl('');
                      }}
                      className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                        isLocalModal
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                          : 'bg-white border-stone-200 text-stone-700 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-xs">
                        <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>Domiciliario (Cali)</span>
                      </div>
                      <p className="text-[11px] opacity-80 mt-1 leading-snug">
                        Entrega por domiciliario en Cali. No exige link de transportadora.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isLocalDeliveryCarrier(trackCarrier) || !trackCarrier) {
                          setTrackCarrier('Servientrega');
                        }
                      }}
                      className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                        !isLocalModal
                          ? 'bg-[#FDF2F6] border-[#B5446E] text-stone-900'
                          : 'bg-white border-stone-200 text-stone-700 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-xs">
                        <Truck className="w-4 h-4 text-[#B5446E] shrink-0" />
                        <span>Otro Municipio (Servientrega / Guía)</span>
                      </div>
                      <p className="text-[11px] opacity-80 mt-1 leading-snug">
                        Envío nacional por Servientrega u otra transportadora con número de guía.
                      </p>
                    </button>
                  </div>
                </div>

                {/* 3. Carrier + Tracking Number */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      {isLocalModal ? 'Tipo de entrega en Cali' : 'Transportadora'}
                    </label>
                    <select
                      value={trackCarrier}
                      onChange={(e) => setTrackCarrier(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                    >
                      {SHIPPING_CARRIERS.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      {isLocalModal
                        ? 'Número de guía / referencia (opcional)'
                        : 'Número de guía Servientrega / envío'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={trackNumber}
                      onChange={(e) => setTrackNumber(e.target.value)}
                      placeholder={
                        isLocalModal
                          ? 'Opcional (ej. Domicilio hoy 3pm)'
                          : 'Ej. 2194857102 (guía del envío)'
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>

                {!isLocalModal && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Link directo de rastreo (opcional)
                    </label>
                    <input
                      type="url"
                      maxLength={300}
                      value={trackUrl}
                      onChange={(e) => setTrackUrl(e.target.value)}
                      placeholder={
                        resolveCarrierTrackingUrl(trackCarrier) ||
                        'https://... (se asigna automático según transportadora)'
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                    <p className="mt-1 text-[11px] text-stone-500">
                      Si eliges Servientrega, Interrapidísimo, Coordinadora, Envía o TCC, el enlace oficial se asigna automáticamente.
                    </p>
                  </div>
                )}

                <div
                  className={`p-3 rounded-xl border space-y-2 ${
                    trackStatus === 'entregado'
                      ? 'bg-emerald-50/80 border-emerald-300'
                      : 'bg-stone-50 border-stone-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>Nombre de quien recibe (entrega final / Recepción)</span>
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {[
                        { label: 'Mismo cliente', val: trackingOrder.customerName },
                        { label: 'Recepción', val: 'Recepción - ' },
                        { label: 'Portería', val: 'Portería - ' },
                        { label: 'Familiar', val: 'Familiar - ' },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => setTrackReceivedBy(chip.val)}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-stone-300 rounded hover:bg-emerald-100 hover:border-emerald-400 cursor-pointer"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    maxLength={80}
                    value={trackReceivedBy}
                    onChange={(e) => setTrackReceivedBy(e.target.value)}
                    placeholder="Ej. Recepción - María, Portería, o nombre de quien recibió"
                    className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                  />
                  <p className="text-[11px] text-stone-500">
                    Si el cliente no estaba y lo dejaste en recepción o con alguien más, escribe aquí quién recibió para que le aparezca en su pedido y en WhatsApp.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Nota visible en el recorrido del cliente (opcional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={200}
                    value={trackNote}
                    onChange={(e) => setTrackNote(e.target.value)}
                    placeholder={
                      isLocalModal
                        ? 'Ej. Salimos en camino a entregarte en Cali. ¡Atento al teléfono!'
                        : 'Ej. Tu paquete salió hoy por Servientrega y llega en 1 a 3 días hábiles.'
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg"
                  />
                </div>

                <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg text-[11px] text-stone-600 flex items-center justify-between gap-2">
                  <span className="truncate">
                    Link para el cliente:{' '}
                    <code className="font-mono">{buildStoreTrackingUrl(trackingOrder.orderCode)}</code>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCustomerTrackingLink(trackingOrder.orderCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-stone-800 bg-white border border-stone-300 rounded hover:bg-stone-100 shrink-0 cursor-pointer"
                  >
                    {copiedTrackingLinkCode === trackingOrder.orderCode ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copiar link</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-100">
                  <a
                    href={buildOwnerTrackingWhatsAppUrl({
                      customerPhone: trackingOrder.customerPhone,
                      customerName: trackingOrder.customerName,
                      orderCode: trackingOrder.orderCode,
                      shippingStatusLabel: SHIPPING_STATUS_LABELS[trackStatus],
                      carrier: trackCarrier,
                      trackingNumber: trackNumber.trim(),
                      trackingUrl: resolveCarrierTrackingUrl(trackCarrier, trackUrl),
                      statusNote: trackNote.trim(),
                      receivedByName: trackReceivedBy.trim(),
                      storeName: storeConfig.storeName,
                    })}
                    target={waTarget}
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1F7A4C] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Enviar Recorrido / Guía por WhatsApp</span>
                  </a>

                  {trackStatus !== 'entregado' && (
                    <button
                      type="button"
                      disabled={savingTracking}
                      onClick={() => void handleConfirmFinalDeliveryNow()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{savingTracking ? 'Guardando...' : 'Confirmar Entrega Final ahora'}</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={savingTracking}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{savingTracking ? 'Guardando...' : 'Guardar Recorrido y Guía'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
