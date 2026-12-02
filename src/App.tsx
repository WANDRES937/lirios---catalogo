import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { User } from 'firebase/auth';
import { Bell, ExternalLink, MapPin, MessageCircle, X } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { CustomerStorefront } from './components/CustomerStorefront';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppMode, Header } from './components/Header';
import { OwnerDashboard } from './components/OwnerDashboard';
import { OwnerGate } from './components/OwnerGate';
import {
  ADMIN_EMAIL,
  clearWorkspaceToken,
  db,
  getAccessToken,
  googleSignIn,
  googleSignInBasic,
  handleFirestoreError,
  initAuth,
  logout,
  OperationType,
  testConnection,
} from './lib/firebase';
import {
  buildGoogleMapsDirectionsUrl,
  buildOwnerReplyWhatsAppUrl,
  formatCurrency,
} from './lib/format';
import {
  ensureNotificationServiceWorker,
  playOrderNotificationSound,
  showBrowserOrderNotification,
} from './lib/notifications';
import { useCurrentOriginLocation } from './lib/originLocation';
import { sendOwnerOrderAlertEmail } from './lib/workspace';
import type {
  CartItem,
  Combo,
  Expense,
  OfferSubscriber,
  Order,
  OwnerWorkspaceConfig,
  Product,
  PublicStoreConfig,
  SeasonTheme,
} from './types';

const LEGACY_DEFAULT_TAGLINES = new Set([
  '',
  'Explora nuestra colección curada de extractos de perfume y joyería artesanal. Elige tus piezas y confirma disponibilidad y pago por WhatsApp.',
  'Explora nuestra colección curada de extractos de perfume y joyería artesanal. Elige tus piezas favoritas y confirma disponibilidad y pago directo por WhatsApp.',
  'Explora nuestra colección curada de extractos de perfume y accesorios. Elige tus piezas y confirma disponibilidad y pago por WhatsApp.',
]);

const DEFAULT_STORE_CONFIG: PublicStoreConfig = {
  storeName: 'Lirios · Fragancia & Accesorios',
  whatsappPhone: '573001234567',
  currency: 'COP',
  tagline:
    'Detalles que enamoran desde el primer instante. Explora nuestros perfumes y accesorios, y coordina tu compra fácil por WhatsApp.',
  caliDeliveryFee: 10000,
  caliFreeDelivery: false,
  nationalFreeShippingEnabled: true,
  nationalFreeShippingMinAmount: 200000,
  choiceSectionEnabled: false,
  choiceSectionTitle: 'Los 3 elegidos para decidir sin dudas',
  featuredProductIds: [],
  combosEnabled: false,
  combosTitle: 'Combos Especiales',
  cartShippingBarEnabled: true,
  occasionTagsEnabled: true,
  bestSellersEnabled: true,
  giftOptionEnabled: true,
  giftWrapFee: 0,
  giftOptionLabel: 'Es para regalo (incluye empaque y tarjeta)',
  giftPaperEnabled: true,
  giftPaperOptions: [
    'Papel Rosa Boutique (Mujer)',
    'Papel Clásico Negro/Dorado (Hombre)',
    'Papel Dorado Lujo',
    'Papel Blanco Minimalista',
  ],
  giftPaperImages: [],
  autoHideOutOfStock: false,
  seasonCampaignEnabled: false,
  seasonName: 'Temporada de Diciembre',
  seasonTheme: 'navidad',
  seasonBannerText:
    'Regala aromas que permanecen esta Navidad · Envíos a Cali y todo el país',
  seasonBadgeText: 'Edición Navidad',
  checkoutMode: 'both',
  pseEnabled: true,
  psePaymentUrl: '',
  pseWompiPublicKey: '',
  breBEnabled: true,
  breBKey: '',
  breBHolderName: '',
  breBEntity: 'Banco AV Villas / Nequi',
  nequiEnabled: true,
  hideAccountNumbersFromCustomer: true,
};

const DEFAULT_WORKSPACE_CONFIG: OwnerWorkspaceConfig = {
  spreadsheetId: '',
  spreadsheetTitle: '',
  spreadsheetUrl: '',
  driveFolderId: '',
  driveFolderName: 'Lirios Fragancia & Accesorios - Fotos Catálogo',
  autoEmailReceipt: true,
  ownerEmail: ADMIN_EMAIL,
  authorizedEmails: [],
  privateBreBNequiKey: '',
  privateAvVillasAccount: '',
};

function AppContent() {
  const [mode, setMode] = useState<AppMode>('storefront');
  const [selectedCategory, setSelectedCategory] = useState<'Todos' | 'Perfumes' | 'Accesorios'>(
    'Todos'
  );
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Auth & Workspace token state
  const [user, setUser] = useState<User | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const { originQuery } = useCurrentOriginLocation(false);

  // Customer-only catalog link (?catalogo or ?vista=catalogo) hides owner access button completely
  const [isCustomerOnlyView, setIsCustomerOnlyView] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    const isCatalogParam = params.has('catalogo') || params.get('vista') === 'catalogo';
    const isCatalogPath = window.location.pathname.replace(/\/+$/, '') === '/catalogo';
    return (isCatalogParam || isCatalogPath) && !params.get('cerrar');
  });

  // Deep-link code from WhatsApp (?cerrar=PED-123456)
  const [pendingCloseCode, setPendingCloseCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('cerrar');
    return code ? code.trim() : null;
  });

  // Firestore data state
  const [products, setProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [offerSubscribers, setOfferSubscribers] = useState<OfferSubscriber[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [storeConfig, setStoreConfig] = useState<PublicStoreConfig>(DEFAULT_STORE_CONFIG);
  const [workspaceConfig, setWorkspaceConfig] = useState<OwnerWorkspaceConfig>(
    DEFAULT_WORKSPACE_CONFIG
  );
  const [dynamicAdminVerified, setDynamicAdminVerified] = useState(false);
  const [newOrderAlerts, setNewOrderAlerts] = useState<Order[]>([]);
  const [focusOrdersNonce, setFocusOrdersNonce] = useState(0);
  const [openTrackingNonce, setOpenTrackingNonce] = useState(0);
  const seenPendingIdsRef = useRef<Set<string> | null>(null);
  const currencyRef = useRef(storeConfig.currency);
  currencyRef.current = storeConfig.currency;
  const storeNameRef = useRef(storeConfig.storeName);
  storeNameRef.current = storeConfig.storeName;
  const ownerEmailRef = useRef('');
  ownerEmailRef.current = user?.email || workspaceConfig.ownerEmail || ADMIN_EMAIL;

  const isPrimaryAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
  const isAdminUser = isPrimaryAdmin || dynamicAdminVerified;

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending').length,
    [orders]
  );

  const installmentPendingCount = useMemo(
    () => orders.filter((o) => o.status === 'closed' && (o.balanceDue ?? 0) > 0).length,
    [orders]
  );

  useEffect(() => {
    if (isAdminUser && pendingOrdersCount > 0 && !isCustomerOnlyView) {
      document.title = `(${pendingOrdersCount}) Pedido esperando · ${storeConfig.storeName}`;
    } else {
      document.title = storeConfig.storeName;
    }
  }, [storeConfig.storeName, isAdminUser, pendingOrdersCount, isCustomerOnlyView]);

  useEffect(() => {
    if (!user || !user.emailVerified || isPrimaryAdmin) {
      setDynamicAdminVerified(false);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'ownerConfig', 'workspace'))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const list = (snap.data().authorizedEmails || []) as string[];
          const email = user.email?.toLowerCase() || '';
          setDynamicAdminVerified(list.map((e) => e.toLowerCase()).includes(email));
        } else {
          setDynamicAdminVerified(false);
        }
      })
      .catch(() => {
        if (!cancelled) setDynamicAdminVerified(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, isPrimaryAdmin]);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Boot connection check & auth listener
  useEffect(() => {
    testConnection();

    if (pendingCloseCode) {
      setMode('owner');
    }

    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setHasWorkspaceToken(Boolean(token));
      },
      () => {
        setUser(null);
        setHasWorkspaceToken(false);
      }
    );

    return () => unsubscribe();
  }, [pendingCloseCode]);

  // Public Store Config subscription
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'publicConfig', 'store'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const rawTagline = typeof d.tagline === 'string' ? d.tagline.trim() : '';
          const parsedFee =
            d.caliDeliveryFee !== undefined && d.caliDeliveryFee !== null
              ? Number(d.caliDeliveryFee)
              : NaN;
          const parsedNatMin =
            d.nationalFreeShippingMinAmount !== undefined &&
            d.nationalFreeShippingMinAmount !== null
              ? Number(d.nationalFreeShippingMinAmount)
              : NaN;
          const modeVal = d.checkoutMode;
          const safeCheckoutMode =
            modeVal === 'whatsapp' || modeVal === 'web' || modeVal === 'both'
              ? modeVal
              : DEFAULT_STORE_CONFIG.checkoutMode;

          const parsedGiftFee =
            d.giftWrapFee !== undefined && d.giftWrapFee !== null
              ? Number(d.giftWrapFee)
              : NaN;
          const validThemes = new Set<SeasonTheme>([
            'navidad',
            'boutique',
            'san_valentin',
            'madres',
            'dorado',
          ]);
          const safeSeasonTheme: SeasonTheme = validThemes.has(d.seasonTheme)
            ? (d.seasonTheme as SeasonTheme)
            : 'navidad';

          setStoreConfig({
            storeName: d.storeName || DEFAULT_STORE_CONFIG.storeName,
            whatsappPhone: d.whatsappPhone || DEFAULT_STORE_CONFIG.whatsappPhone,
            currency: d.currency || DEFAULT_STORE_CONFIG.currency,
            tagline: LEGACY_DEFAULT_TAGLINES.has(rawTagline)
              ? DEFAULT_STORE_CONFIG.tagline
              : rawTagline,
            caliDeliveryFee:
              Number.isFinite(parsedFee) && parsedFee >= 0
                ? parsedFee
                : DEFAULT_STORE_CONFIG.caliDeliveryFee,
            caliFreeDelivery: Boolean(d.caliFreeDelivery ?? false),
            nationalFreeShippingEnabled: Boolean(d.nationalFreeShippingEnabled ?? true),
            nationalFreeShippingMinAmount:
              Number.isFinite(parsedNatMin) && parsedNatMin >= 0
                ? parsedNatMin
                : DEFAULT_STORE_CONFIG.nationalFreeShippingMinAmount,
            choiceSectionEnabled: Boolean(d.choiceSectionEnabled ?? false),
            choiceSectionTitle:
              typeof d.choiceSectionTitle === 'string' && d.choiceSectionTitle.trim()
                ? d.choiceSectionTitle
                : DEFAULT_STORE_CONFIG.choiceSectionTitle,
            featuredProductIds: Array.isArray(d.featuredProductIds)
              ? d.featuredProductIds.filter((x): x is string => typeof x === 'string').slice(0, 3)
              : [],
            combosEnabled: Boolean(d.combosEnabled ?? false),
            combosTitle:
              typeof d.combosTitle === 'string' && d.combosTitle.trim()
                ? d.combosTitle
                : DEFAULT_STORE_CONFIG.combosTitle,
            cartShippingBarEnabled: Boolean(d.cartShippingBarEnabled ?? true),
            occasionTagsEnabled: Boolean(d.occasionTagsEnabled ?? true),
            bestSellersEnabled: Boolean(d.bestSellersEnabled ?? true),
            giftOptionEnabled: Boolean(d.giftOptionEnabled ?? true),
            giftWrapFee:
              Number.isFinite(parsedGiftFee) && parsedGiftFee >= 0
                ? parsedGiftFee
                : DEFAULT_STORE_CONFIG.giftWrapFee,
            giftOptionLabel:
              typeof d.giftOptionLabel === 'string' && d.giftOptionLabel.trim()
                ? d.giftOptionLabel
                : DEFAULT_STORE_CONFIG.giftOptionLabel,
            giftPaperEnabled: Boolean(d.giftPaperEnabled ?? true),
            giftPaperOptions: Array.isArray(d.giftPaperOptions)
              ? d.giftPaperOptions
                  .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                  .slice(0, 6)
              : DEFAULT_STORE_CONFIG.giftPaperOptions,
            giftPaperImages: Array.isArray(d.giftPaperImages)
              ? d.giftPaperImages
                  .map((x) => (typeof x === 'string' ? x.trim().slice(0, 1000) : ''))
                  .slice(0, 6)
              : DEFAULT_STORE_CONFIG.giftPaperImages,
            autoHideOutOfStock: Boolean(d.autoHideOutOfStock ?? false),
            seasonCampaignEnabled: Boolean(d.seasonCampaignEnabled ?? false),
            seasonName:
              typeof d.seasonName === 'string' && d.seasonName.trim()
                ? d.seasonName
                : DEFAULT_STORE_CONFIG.seasonName,
            seasonTheme: safeSeasonTheme,
            seasonBannerText:
              typeof d.seasonBannerText === 'string' && d.seasonBannerText.trim()
                ? d.seasonBannerText
                : DEFAULT_STORE_CONFIG.seasonBannerText,
            seasonBadgeText:
              typeof d.seasonBadgeText === 'string' && d.seasonBadgeText.trim()
                ? d.seasonBadgeText
                : DEFAULT_STORE_CONFIG.seasonBadgeText,
            checkoutMode: safeCheckoutMode,
            pseEnabled: Boolean(d.pseEnabled ?? true),
            psePaymentUrl: typeof d.psePaymentUrl === 'string' ? d.psePaymentUrl : '',
            pseWompiPublicKey:
              typeof d.pseWompiPublicKey === 'string' ? d.pseWompiPublicKey : '',
            breBEnabled: Boolean(d.breBEnabled ?? true),
            breBKey: typeof d.breBKey === 'string' ? d.breBKey : '',
            breBHolderName: typeof d.breBHolderName === 'string' ? d.breBHolderName : '',
            breBEntity:
              typeof d.breBEntity === 'string' && d.breBEntity.trim()
                ? d.breBEntity
                : DEFAULT_STORE_CONFIG.breBEntity,
            nequiEnabled: Boolean(d.nequiEnabled ?? true),
            hideAccountNumbersFromCustomer: Boolean(d.hideAccountNumbersFromCustomer ?? true),
          });
        }
      },
      (err) => {
        console.warn('No se pudo mantener conexión en vivo de publicConfig/store:', err);
        void getDoc(doc(db, 'publicConfig', 'store')).catch(() => {});
      }
    );
    return () => unsub();
  }, []);

  // Products subscription (public sees active == true; admin sees all)
  useEffect(() => {
    setProductsLoading(true);
    const productsQuery = isAdminUser
      ? query(collection(db, 'products'))
      : query(collection(db, 'products'), where('active', '==', true));

    const unsub = onSnapshot(
      productsQuery,
      (snap) => {
        const list: Product[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Product, 'id'>),
        }));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setProducts(list);
        setProductsLoading(false);
      },
      (err) => {
        console.warn('Error en suscripción en vivo de products; intentando carga directa:', err);
        void getDocs(productsQuery)
          .then((snap) => {
            const list: Product[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Product, 'id'>),
            }));
            list.sort((a, b) => a.name.localeCompare(b.name));
            setProducts(list);
          })
          .catch(() => {})
          .finally(() => {
            setProductsLoading(false);
          });
      }
    );

    return () => unsub();
  }, [isAdminUser]);

  // Combos subscription (public sees active == true; admin sees all)
  useEffect(() => {
    const combosQuery = isAdminUser
      ? query(collection(db, 'combos'))
      : query(collection(db, 'combos'), where('active', '==', true));

    const unsub = onSnapshot(
      combosQuery,
      (snap) => {
        const list: Combo[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Combo, 'id'>),
        }));
        list.sort((a, b) => a.title.localeCompare(b.title));
        setCombos(list);
      },
      (err) => {
        console.warn('Error en suscripción en vivo de combos; intentando carga directa:', err);
        void getDocs(combosQuery)
          .then((snap) => {
            const list: Combo[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Combo, 'id'>),
            }));
            list.sort((a, b) => a.title.localeCompare(b.title));
            setCombos(list);
          })
          .catch(() => {});
      }
    );

    return () => unsub();
  }, [isAdminUser]);

  // Admin-only subscriptions (orders, expenses, ownerConfig)
  useEffect(() => {
    if (!isAdminUser) {
      setOrders([]);
      setOfferSubscribers([]);
      setExpenses([]);
      setNewOrderAlerts([]);
      seenPendingIdsRef.current = null;
      return;
    }

    if (!isCustomerOnlyView) {
      void ensureNotificationServiceWorker();
    }

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc')),
      (snap) => {
        const nextOrders = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Order, 'id'>),
        }));
        setOrders(nextOrders);

        const currentPending = nextOrders.filter((o) => o.status === 'pending');
        const currentPendingIds = new Set(currentPending.map((o) => o.id));

        if (seenPendingIdsRef.current === null) {
          seenPendingIdsRef.current = currentPendingIds;
          return;
        }

        const newlyArrived = currentPending.filter(
          (o) => !seenPendingIdsRef.current!.has(o.id)
        );

        currentPendingIds.forEach((id) => seenPendingIdsRef.current!.add(id));

        if (newlyArrived.length > 0) {
          playOrderNotificationSound();
          newlyArrived.forEach((ord) => {
            void showBrowserOrderNotification(ord, currencyRef.current);
          });

          // Send automatic Gmail alert to owner when Workspace session is active
          void (async () => {
            const token = await getAccessToken();
            const targetEmail = ownerEmailRef.current;
            if (!token || !targetEmail) return;

            let notifiedIds: string[] = [];
            try {
              const raw = localStorage.getItem('lirios_emailed_orders');
              if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) notifiedIds = parsed;
              }
            } catch {
              notifiedIds = [];
            }
            const notifiedSet = new Set(notifiedIds);

            for (const ord of newlyArrived) {
              if (notifiedSet.has(ord.id)) continue;
              notifiedSet.add(ord.id);
              try {
                await sendOwnerOrderAlertEmail({
                  accessToken: token,
                  ownerEmail: targetEmail,
                  storeName: storeNameRef.current,
                  order: ord,
                  currency: currencyRef.current,
                  panelUrl: `${window.location.origin}/?cerrar=${encodeURIComponent(ord.orderCode)}`,
                });
              } catch {
                // Non-blocking: in-app toast & sound already delivered
              }
            }

            try {
              localStorage.setItem(
                'lirios_emailed_orders',
                JSON.stringify(Array.from(notifiedSet).slice(-100))
              );
            } catch {
              // ignore storage errors
            }
          })();

          setNewOrderAlerts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const uniqueNew = newlyArrived.filter((n) => !existingIds.has(n.id));
            return [...uniqueNew, ...prev].slice(0, 4);
          });
        } else {
          // Remove alerts for orders that are no longer pending
          setNewOrderAlerts((prev) =>
            prev.filter((alertOrder) => currentPendingIds.has(alertOrder.id))
          );
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );

    const unsubExpenses = onSnapshot(
      query(collection(db, 'expenses'), orderBy('createdAt', 'desc')),
      (snap) => {
        setExpenses(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Expense, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'expenses')
    );

    const unsubWorkspace = onSnapshot(
      doc(db, 'ownerConfig', 'workspace'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setWorkspaceConfig({
            spreadsheetId: d.spreadsheetId || '',
            spreadsheetTitle: d.spreadsheetTitle || '',
            spreadsheetUrl: d.spreadsheetUrl || '',
            driveFolderId: d.driveFolderId || '',
            driveFolderName:
              d.driveFolderName || 'Lirios Fragancia & Accesorios - Fotos Catálogo',
            autoEmailReceipt: Boolean(d.autoEmailReceipt ?? true),
            ownerEmail: d.ownerEmail || ADMIN_EMAIL,
            authorizedEmails: Array.isArray(d.authorizedEmails) ? d.authorizedEmails : [],
            privateBreBNequiKey:
              typeof d.privateBreBNequiKey === 'string' ? d.privateBreBNequiKey : '',
            privateAvVillasAccount:
              typeof d.privateAvVillasAccount === 'string' ? d.privateAvVillasAccount : '',
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'ownerConfig/workspace')
    );

    const unsubSubscribers = onSnapshot(
      query(collection(db, 'offerSubscribers'), orderBy('createdAt', 'desc')),
      (snap) => {
        setOfferSubscribers(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<OfferSubscriber, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'offerSubscribers')
    );

    return () => {
      unsubOrders();
      unsubExpenses();
      unsubWorkspace();
      unsubSubscribers();
    };
  }, [isAdminUser]);

  const handleBasicGoogleLogin = async (forceAccountSelect = false) => {
    if (isLoggingIn) return;
    setAuthError(null);
    setIsLoggingIn(true);
    try {
      const signedInUser = await googleSignInBasic(forceAccountSelect);
      if (signedInUser) {
        setUser(signedInUser);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogin = async (forceAccountSelect = false): Promise<string | null> => {
    if (isLoggingIn) return null;
    setAuthError(null);
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn(false, forceAccountSelect);
      if (res) {
        setUser(res.user);
        setHasWorkspaceToken(Boolean(res.accessToken));
        return res.accessToken || null;
      }
      return null;
    } catch (err) {
      setHasWorkspaceToken(false);
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleInvalidateWorkspaceToken = () => {
    clearWorkspaceToken();
    setHasWorkspaceToken(false);
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setHasWorkspaceToken(false);
    setMode('storefront');
  };

  const getCartEntryKey = (entry: CartItem) =>
    `${entry.comboId ? `${entry.comboId}__` : ''}${entry.product.id}${
      entry.selectedVariant ? `__${entry.selectedVariant}` : ''
    }`;

  const handleAddToCart = (product: Product, qty = 1, selectedVariant?: string) => {
    if (product.stock <= 0) return;
    const cleanVariant =
      selectedVariant?.trim() ||
      (product.variants && product.variants.length > 0 ? product.variants[0].label : undefined);
    setCart((prev) => {
      const existing = prev.find(
        (c) =>
          !c.comboId &&
          c.product.id === product.id &&
          (c.selectedVariant || '') === (cleanVariant || '')
      );
      if (existing) {
        return prev.map((c) =>
          !c.comboId &&
          c.product.id === product.id &&
          (c.selectedVariant || '') === (cleanVariant || '')
            ? { ...c, qty: Math.min(product.stock, c.qty + qty) }
            : c
        );
      }
      return [
        ...prev,
        {
          product,
          qty: Math.min(product.stock, qty),
          ...(cleanVariant ? { selectedVariant: cleanVariant } : {}),
        },
      ];
    });
  };

  const handleAddComboToCart = (combo: Combo, productA: Product, productB: Product) => {
    if (productA.id === productB.id) {
      if (productA.stock < 2) return;
      const unitComboPrice = Math.max(1, Math.round(combo.comboPrice / 2));
      setCart((prev) => {
        const key = `${combo.id}__${productA.id}`;
        const existing = prev.find((c) => getCartEntryKey(c) === key);
        if (existing) {
          return prev.map((c) =>
            getCartEntryKey(c) === key
              ? { ...c, qty: Math.min(productA.stock, c.qty + 2), unitPriceOverride: unitComboPrice }
              : c
          );
        }
        return [
          ...prev,
          {
            product: productA,
            qty: 2,
            comboId: combo.id,
            comboTitle: combo.title,
            unitPriceOverride: unitComboPrice,
          },
        ];
      });
      return;
    }

    if (productA.stock <= 0 || productB.stock <= 0) return;
    const sumRegular = Math.max(1, productA.price + productB.price);
    const priceA = Math.max(1, Math.round((combo.comboPrice * productA.price) / sumRegular));
    const priceB = Math.max(1, combo.comboPrice - priceA);

    setCart((prev) => {
      let next = [...prev];
      const entries: { prod: Product; price: number }[] = [
        { prod: productA, price: priceA },
        { prod: productB, price: priceB },
      ];
      entries.forEach(({ prod, price }) => {
        const key = `${combo.id}__${prod.id}`;
        const existing = next.find((c) => getCartEntryKey(c) === key);
        if (existing) {
          next = next.map((c) =>
            getCartEntryKey(c) === key
              ? { ...c, qty: Math.min(prod.stock, c.qty + 1), unitPriceOverride: price }
              : c
          );
        } else {
          next.push({
            product: prod,
            qty: 1,
            comboId: combo.id,
            comboTitle: combo.title,
            unitPriceOverride: price,
          });
        }
      });
      return next;
    });
  };

  const handleUpdateCartQty = (cartKey: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => getCartEntryKey(c) !== cartKey));
      return;
    }
    setCart((prev) =>
      prev.map((c) => (getCartEntryKey(c) === cartKey ? { ...c, qty } : c))
    );
  };

  const totalCartItems = cart.reduce((acc, c) => acc + c.qty, 0);

  // Storefront shows only the real products saved by the owner in Firestore
  const storefrontProducts: Product[] = products;

  const mapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ||
    ((globalThis as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY ?? '');

  return (
    <div className="min-h-screen bg-[#FFFDFD] text-[#2E1520]">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Header
        storeName={storeConfig.storeName}
        mode={mode}
        cartCount={totalCartItems}
        isOwnerSignedIn={isAdminUser}
        hideOwnerAccess={isCustomerOnlyView}
        pendingOrdersCount={isCustomerOnlyView ? 0 : pendingOrdersCount}
        onSelectCategory={(cat) => setSelectedCategory(cat)}
        onNavigateMode={(next) => {
          if (isCustomerOnlyView && next === 'owner') return;
          setMode(next);
        }}
        onOpenTracking={() => {
          setMode('storefront');
          setOpenTrackingNonce((n) => n + 1);
        }}
        onOpenCart={() => setCartOpen(true)}
        onLogout={handleLogout}
      />

      {isAdminUser && mode === 'storefront' && !isCustomerOnlyView && (
        <div className="bg-stone-900 text-white px-4 py-2.5 text-xs flex flex-wrap items-center justify-center gap-3">
          <span>
            Estás en la vista pública de tu Página Principal. Tu gestión privada (<strong>Pedidos</strong>,{' '}
            <strong>Cuentas por Cobrar</strong> e <strong>Inventario</strong>) está en tu Panel Dueño.
          </span>
          {(pendingOrdersCount > 0 || installmentPendingCount > 0) && (
            <span className="px-2 py-0.5 rounded bg-amber-500 text-stone-950 font-semibold tabular-nums">
              {pendingOrdersCount > 0 ? `${pendingOrdersCount} pedido(s)` : ''}
              {pendingOrdersCount > 0 && installmentPendingCount > 0 ? ' · ' : ''}
              {installmentPendingCount > 0 ? `${installmentPendingCount} cuenta(s) por cobrar` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => setMode('owner')}
            className="px-3.5 py-1.5 font-semibold bg-[#B5446E] hover:bg-[#99345A] text-white rounded-md cursor-pointer whitespace-nowrap"
          >
            Abrir Panel Dueño
          </button>
        </div>
      )}

      {isCustomerOnlyView && isAdminUser && (
        <div className="bg-[#FDF2F6] border-b border-[#E7C2D1] px-4 py-2 text-xs text-stone-700 flex items-center justify-center gap-3">
          <span>Estás viendo el <strong>Catálogo para Clientes</strong> (sin acceso de dueño).</span>
          <button
            type="button"
            onClick={() => {
              setIsCustomerOnlyView(false);
              setMode('owner');
            }}
            className="font-semibold text-[#B5446E] hover:underline cursor-pointer"
          >
            Volver a Página Principal / Panel Dueño
          </button>
        </div>
      )}

      {mode === 'storefront' || isCustomerOnlyView ? (
        <CustomerStorefront
          products={storefrontProducts}
          combos={combos}
          loading={productsLoading}
          storeConfig={storeConfig}
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          cart={cart}
          onAddToCart={handleAddToCart}
          onAddComboToCart={handleAddComboToCart}
          onUpdateCartQty={handleUpdateCartQty}
          onClearCart={() => setCart([])}
          cartOpen={cartOpen}
          onSetCartOpen={setCartOpen}
          openTrackingNonce={openTrackingNonce}
          mapsAvailable={Boolean(mapsApiKey) && !mapsQuotaExceeded}
          mapsQuotaExceeded={mapsQuotaExceeded}
        />
      ) : isAdminUser ? (
        <OwnerDashboard
          user={user!}
          hasWorkspaceToken={hasWorkspaceToken}
          isLoggingIn={isLoggingIn}
          authError={authError}
          getToken={getAccessToken}
          onReconnectGoogle={handleGoogleLogin}
          onInvalidateWorkspaceToken={handleInvalidateWorkspaceToken}
          onPreviewCustomerCatalog={() => {
            setIsCustomerOnlyView(true);
            setMode('storefront');
          }}
          products={products}
          combos={combos}
          orders={orders}
          offerSubscribers={offerSubscribers}
          expenses={expenses}
          storeConfig={storeConfig}
          workspaceConfig={workspaceConfig}
          pendingCloseCode={pendingCloseCode}
          focusOrdersNonce={focusOrdersNonce}
          onClearPendingCloseCode={() => {
            setPendingCloseCode(null);
            if (window.location.search.includes('cerrar=')) {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
        />
      ) : (
        <OwnerGate
          user={user}
          isAdminUser={isAdminUser}
          hasWorkspaceToken={hasWorkspaceToken}
          isLoggingIn={isLoggingIn}
          authError={authError}
          pendingCloseCode={pendingCloseCode}
          onLogin={handleBasicGoogleLogin}
          onLoginWithWorkspace={handleGoogleLogin}
          onLogout={handleLogout}
          onBackToCatalog={() => setMode('storefront')}
        />
      )}

      {/* Real-time Floating Order Alert for Signed-in Owner */}
      {isAdminUser && !isCustomerOnlyView && newOrderAlerts.length > 0 && (
        <div
          aria-live="assertive"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm space-y-2.5"
        >
          {newOrderAlerts.map((alertOrder) => (
            <div
              key={alertOrder.id}
              className="bg-white border-2 border-[#B5446E] rounded-xl shadow-2xl p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#B5446E]">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#B5446E] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#B5446E]" />
                  </span>
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {alertOrder.paymentChannel === 'pse'
                      ? 'Compra en página (PSE) · Por verificar'
                      : alertOrder.paymentChannel === 'bre_b'
                        ? 'Compra en página (Bre-B) · Por verificar'
                        : 'Cliente esperando confirmación'}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar notificación"
                  onClick={() =>
                    setNewOrderAlerts((prev) => prev.filter((item) => item.id !== alertOrder.id))
                  }
                  className="text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs text-stone-700 space-y-1">
                <p className="font-semibold text-sm text-stone-900">
                  {alertOrder.customerName}{' '}
                  <span className="font-mono text-xs text-[#B5446E]">
                    ({alertOrder.orderCode})
                  </span>
                </p>
                <p className="line-clamp-2 text-stone-600">
                  {alertOrder.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
                </p>
                {alertOrder.customerAddress && (
                  <a
                    href={buildGoogleMapsDirectionsUrl(alertOrder.customerAddress, originQuery)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-start gap-1 text-[11px] font-medium text-[#B5446E] hover:underline"
                  >
                    <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{alertOrder.customerAddress}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0 mt-0.5" />
                  </a>
                )}
                <p className="font-semibold text-stone-900 tabular-nums">
                  Total: {formatCurrency(alertOrder.total, storeConfig.currency)}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('owner');
                    setFocusOrdersNonce((n) => n + 1);
                    setNewOrderAlerts((prev) =>
                      prev.filter((item) => item.id !== alertOrder.id)
                    );
                  }}
                  className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                >
                  Ver pedido y cerrar venta
                </button>
                {(() => {
                  let savedMode: 'auto' | 'app' | 'web' = 'auto';
                  try {
                    const raw = localStorage.getItem('lirios_wa_mode');
                    if (raw === 'app' || raw === 'web') savedMode = raw;
                  } catch {
                    // ignore storage errors
                  }
                  const alertWaUrl = buildOwnerReplyWhatsAppUrl({
                    customerPhone: alertOrder.customerPhone,
                    customerName: alertOrder.customerName,
                    order: alertOrder,
                    currency: storeConfig.currency,
                    launchMode: savedMode,
                  });
                  return (
                    <a
                      href={alertWaUrl}
                      target={alertWaUrl.startsWith('whatsapp://') ? undefined : 'lirios_whatsapp'}
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 py-2 px-3 text-xs font-semibold text-white bg-[#1F7A4C] rounded-lg hover:bg-[#18633D] shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  );
                })()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

class MapsErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(err: unknown) {
    console.warn('Google Maps APIProvider fallback activated:', err);
  }

  override render() {
    if (this.state.failed) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export default function App() {
  const mapsApiKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ||
    ((globalThis as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY ?? '');

  return (
    <ErrorBoundary>
      {mapsApiKey ? (
        <MapsErrorBoundary fallback={<AppContent />}>
          <APIProvider apiKey={mapsApiKey} language="es" region="CO">
            <AppContent />
          </APIProvider>
        </MapsErrorBoundary>
      ) : (
        <AppContent />
      )}
    </ErrorBoundary>
  );
}
