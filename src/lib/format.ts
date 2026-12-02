import type { Order, OrderItem, Product, ShippingStatus } from '../types';

export function formatCurrency(amount: number, currency = 'COP'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }
  if (currency === 'MXN') {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(safe);
  }
  if (currency === 'EUR') {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function toDateObj(value: unknown): Date | null {
  if (!value) return null;
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value) {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  }
  if (!date || Number.isNaN(date.getTime())) return null;
  return date;
}

export function formatDateShort(value: unknown): string {
  const date = toDateObj(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateOnly(value: unknown): string {
  const date = toDateObj(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatTimeOnly(value: unknown): string {
  const date = toDateObj(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function getLocalDateInputString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  const base = parts
    ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    : new Date();
  base.setDate(base.getDate() + days);
  return getLocalDateInputString(base);
}

export function formatIsoDateFriendly(dateStr?: string): string {
  const clean = (dateStr || '').trim();
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!parts) return clean || '—';
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getDueDateStatus(dateStr?: string): {
  kind: 'none' | 'overdue' | 'today' | 'upcoming';
  diffDays: number;
  label: string;
} {
  const clean = (dateStr || '').trim();
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!parts) return { kind: 'none', diffDays: 0, label: 'Sin fecha programada' };
  const target = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      kind: 'overdue',
      diffDays,
      label: abs === 1 ? 'Venció ayer' : `Vencido hace ${abs} días`,
    };
  }
  if (diffDays === 0) {
    return { kind: 'today', diffDays: 0, label: 'Vence HOY' };
  }
  return {
    kind: 'upcoming',
    diffDays,
    label: diffDays === 1 ? 'Vence mañana' : `Faltan ${diffDays} días`,
  };
}

export function parseMoneyInput(raw: string, currency = 'COP'): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (currency === 'COP' || currency === 'MXN') {
    const digitsOnly = trimmed.replace(/[^\d]/g, '');
    return digitsOnly ? Number(digitsOnly) : 0;
  }
  const normalized = trimmed.replace(/,/g, '.').replace(/[^\d.]/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function generateOrderCode(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `PED-${num}`;
}

export function sanitizeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function cleanWhatsappPhone(phone: string): string {
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (/^3\d{9}$/.test(digits)) {
    return `57${digits}`;
  }
  return digits;
}

export type WhatsAppLaunchMode = 'auto' | 'app' | 'web';

export function getPublicAppOrigin(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin.replace('://ais-dev-', '://ais-pre-');
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function buildWhatsAppDirectUrl(
  rawPhone: string,
  message: string,
  mode: WhatsAppLaunchMode = 'auto'
): string {
  const cleanPhone = cleanWhatsappPhone(rawPhone);
  const params = new URLSearchParams();
  if (cleanPhone) params.set('phone', cleanPhone);
  params.set('text', message);

  if (mode === 'app') {
    return `whatsapp://send?${params.toString()}`;
  }
  if (mode === 'web') {
    return `https://web.whatsapp.com/send?${params.toString()}`;
  }
  // Auto mode: on iPhone/mobile use HTTPS Universal Link (api.whatsapp.com) so iOS opens WhatsApp automatically without Safari "invalid address" errors
  if (isMobileDevice()) {
    return `https://api.whatsapp.com/send?${params.toString()}`;
  }
  return `https://web.whatsapp.com/send?${params.toString()}`;
}

export function buildWhatsAppWebFallbackUrl(rawPhone: string, message: string): string {
  const cleanPhone = cleanWhatsappPhone(rawPhone);
  const params = new URLSearchParams();
  if (cleanPhone) params.set('phone', cleanPhone);
  params.set('text', message);
  return `https://api.whatsapp.com/send?${params.toString()}`;
}

export function extractCleanGoogleMapsQuery(rawAddress?: string): string {
  const clean = (rawAddress || '').trim();
  if (!clean) return '';

  const segments = clean.split(
    /\s*·\s*(?=(?:Municipio\/Ciudad|Barrio\/Sector|Dirección|Maps)\s*:)/i
  );
  const hasStructuredFields = segments.some((seg) =>
    /^(?:Municipio\/Ciudad|Barrio\/Sector|Dirección|Maps)\s*:/i.test(seg.trim())
  );

  if (!hasStructuredFields) {
    const normalized = clean.replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();
    return /colombia/i.test(normalized) ? normalized : `${normalized}, Colombia`;
  }

  let city = '';
  let neighborhood = '';
  let street = '';
  let mapsFormatted = '';

  for (const seg of segments) {
    const trimmed = seg.trim();
    if (/^Municipio\/Ciudad\s*:/i.test(trimmed)) {
      let val = trimmed.replace(/^Municipio\/Ciudad\s*:/i, '').trim();
      const ruralMatch = val.match(/zona rural\s*·\s*([^)]+)/i);
      if (ruralMatch?.[1]) {
        val = `${ruralMatch[1].trim()}, Cali`;
      } else {
        val = val.replace(/\((?:zona urbana|zona rural[^)]*)\)/gi, '').trim();
      }
      city = val;
    } else if (/^Barrio\/Sector\s*:/i.test(trimmed)) {
      neighborhood = trimmed.replace(/^Barrio\/Sector\s*:/i, '').trim();
    } else if (/^Dirección\s*:/i.test(trimmed)) {
      street = trimmed.replace(/^Dirección\s*:/i, '').trim();
    } else if (/^Maps\s*:/i.test(trimmed)) {
      mapsFormatted = trimmed.replace(/^Maps\s*:/i, '').trim();
    }
  }

  const hasStreetNumber = /#|\d+\s*-\s*\d+/.test(street);
  const cleanStreet = hasStreetNumber
    ? street
        .replace(
          /[,;\s]+(?:apto|apartamento|ap\.?|int\.?|interior|piso|oficina|of\.?|local|torre|bloque|blq\.?|casa|cs\.?)\b.*$/i,
          ''
        )
        .trim()
    : street;

  if (mapsFormatted && (/#|\d/.test(mapsFormatted) || !/\d/.test(cleanStreet))) {
    return /colombia/i.test(mapsFormatted) ? mapsFormatted : `${mapsFormatted}, Colombia`;
  }

  const parts: string[] = [];
  const pushUnique = (part: string) => {
    const p = part.trim();
    if (!p) return;
    const lowerP = p.toLowerCase();
    if (parts.some((existing) => existing.toLowerCase().includes(lowerP))) return;
    parts.push(p);
  };

  pushUnique(cleanStreet);
  pushUnique(neighborhood);
  pushUnique(city);

  const joined = parts.join(', ');
  if (!joined) return '';
  return /colombia/i.test(joined) ? joined : `${joined}, Colombia`;
}

export function buildGoogleMapsDirectionsUrl(
  rawAddress?: string,
  originQuery?: string
): string {
  const destination = extractCleanGoogleMapsQuery(rawAddress);
  if (!destination) return '';
  const params = new URLSearchParams({
    api: '1',
    destination,
    travelmode: 'driving',
  });
  const cleanOrigin = (originQuery || '').trim();
  if (cleanOrigin) {
    params.set('origin', cleanOrigin);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function buildCustomerWhatsAppLinks(params: {
  ownerWhatsappPhone: string;
  storeName: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  items: OrderItem[];
  subtotal?: number;
  shippingCost?: number;
  shippingStatusLabel?: string;
  isGift?: boolean;
  giftWrapFee?: number;
  giftWrapStyle?: string;
  giftMessage?: string;
  total: number;
  currency: string;
}): { primaryUrl: string; appUrl: string; webUrl: string; fallbackUrl: string } {
  const lines = params.items
    .map(
      (item) =>
        `• ${item.qty}x ${item.name} (${formatCurrency(item.unitPrice * item.qty, params.currency)})`
    )
    .join('\n');

  const closeLink = `${getPublicAppOrigin()}/?cerrar=${encodeURIComponent(params.orderCode)}`;
  const hasSeparateShipping =
    typeof params.subtotal === 'number' &&
    (typeof params.shippingCost === 'number' || Boolean(params.shippingStatusLabel));

  const giftFee = params.isGift ? Math.max(0, Number(params.giftWrapFee || 0)) : 0;
  const giftLines: (string | null)[] = params.isGift
    ? [
        giftFee > 0
          ? `*Para regalo:* Sí (+ ${formatCurrency(giftFee, params.currency)} empaque)`
          : `*Para regalo:* Sí (Empaque obsequio gratis)`,
        params.giftWrapStyle?.trim()
          ? `*Papel para envolver:* ${params.giftWrapStyle.trim()}`
          : null,
        params.giftMessage?.trim() ? `*Dedicatoria:* "${params.giftMessage.trim()}"` : null,
      ]
    : [];

  const shippingLines: (string | null)[] = hasSeparateShipping
    ? [
        `*Subtotal productos:* ${formatCurrency(params.subtotal!, params.currency)}`,
        ...giftLines,
        params.shippingCost && params.shippingCost > 0
          ? `*Domicilio Cali urbana:* ${formatCurrency(params.shippingCost, params.currency)}`
          : `*Envío / Domicilio:* ${params.shippingStatusLabel || 'No incluido'}`,
        params.shippingCost && params.shippingCost > 0
          ? `*Total con domicilio:* ${formatCurrency(params.total, params.currency)}`
          : `*Total productos (no incluye envío):* ${formatCurrency(params.total, params.currency)}`,
      ]
    : [...giftLines, `*Total estimado:* ${formatCurrency(params.total, params.currency)}`];

  const mapsDirectionsUrl = params.customerAddress
    ? buildGoogleMapsDirectionsUrl(params.customerAddress)
    : '';

  const message = [
    `*NUEVO PEDIDO DE LIRIOS* (${params.storeName})`,
    `Hola, quiero confirmar disponibilidad y pago de mi pedido:`,
    ``,
    `*Código:* ${params.orderCode}`,
    `*Cliente:* ${params.customerName}`,
    `*WhatsApp:* ${params.customerPhone}`,
    params.customerAddress ? `*Entrega:* ${params.customerAddress}` : null,
    mapsDirectionsUrl ? `*Ruta Google Maps:* ${mapsDirectionsUrl}` : null,
    ``,
    `*Productos:*`,
    lines,
    ``,
    ...shippingLines,
    `*Tiempo de entrega:* De 1 a 6 días hábiles dependiendo del lugar o ciudad.`,
    params.notes ? `*Notas:* ${params.notes}` : null,
    ``,
    `—`,
    `Enlace rápido para el dueño (cerrar venta al recibir pago):`,
    closeLink,
  ]
    .filter((line) => line !== null)
    .join('\n');

  const appUrl = buildWhatsAppDirectUrl(params.ownerWhatsappPhone, message, 'app');
  const webUrl = buildWhatsAppDirectUrl(params.ownerWhatsappPhone, message, 'web');
  const fallbackUrl = buildWhatsAppWebFallbackUrl(params.ownerWhatsappPhone, message);
  const primaryUrl = isMobileDevice() ? fallbackUrl : webUrl;

  return { primaryUrl, appUrl, webUrl, fallbackUrl };
}

export function buildCustomerWhatsAppUrl(params: {
  ownerWhatsappPhone: string;
  storeName: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  items: OrderItem[];
  subtotal?: number;
  shippingCost?: number;
  shippingStatusLabel?: string;
  isGift?: boolean;
  giftWrapFee?: number;
  giftWrapStyle?: string;
  giftMessage?: string;
  total: number;
  currency: string;
}): string {
  return buildCustomerWhatsAppLinks(params).primaryUrl;
}

export function buildOwnerReplyWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  order: Order;
  currency: string;
  launchMode?: WhatsAppLaunchMode;
}): string {
  const itemsList = params.order.items.map((i) => `${i.qty}x ${i.name}`).join(', ');
  const message =
    params.order.status === 'closed'
      ? `Hola ${params.customerName}, confirmamos el pago de tu pedido *${params.order.orderCode}* por ${formatCurrency(params.order.total, params.currency)} (${params.order.paymentMethod}). ¡Gracias por tu compra!`
      : `Hola ${params.customerName}, recibimos tu pedido *${params.order.orderCode}* (${itemsList}) por ${formatCurrency(params.order.total, params.currency)}. Sí tenemos disponible, ¿pagas por Nequi / transferencia o en efectivo?`;

  return buildWhatsAppDirectUrl(params.customerPhone, message, params.launchMode || 'auto');
}

export function parseWhatsappTextToItems(
  rawText: string,
  catalog: Product[]
): { matchedItems: OrderItem[]; detectedCustomer: string; detectedPhone: string } {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let detectedCustomer = '';
  let detectedPhone = '';
  const matchedItems: OrderItem[] = [];

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith('cliente:') || lower.startsWith('*cliente:*')) {
      detectedCustomer = line.replace(/\*?cliente:\*?/i, '').trim();
      continue;
    }
    if (lower.startsWith('whatsapp:') || lower.startsWith('tel:') || lower.startsWith('*whatsapp:*')) {
      detectedPhone = line.replace(/\*?(whatsapp|tel):\*?/i, '').trim();
      continue;
    }

    const qtyMatch = line.match(/(\d+)\s*[x×]/i);
    const qty = qtyMatch ? Math.max(1, Math.min(100, parseInt(qtyMatch[1], 10))) : 1;

    const found = catalog.find((p) => {
      const pName = p.name.toLowerCase();
      return lower.includes(pName) || pName.split(' ').some((w) => w.length > 4 && lower.includes(w));
    });

    if (found) {
      const existing = matchedItems.find((m) => m.productId === found.id);
      if (existing) {
        existing.qty += qty;
      } else {
        matchedItems.push({
          productId: found.id,
          name: found.name,
          category: found.category,
          qty,
          unitPrice: found.price,
          unitCost: found.cost,
        });
      }
    }
  }

  return { matchedItems, detectedCustomer, detectedPhone };
}

export function sanitizeHttpsUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function isValidWompiPublicKey(rawKey?: string): boolean {
  const clean = (rawKey || '').trim();
  if (!clean) return false;
  return /^pub_(prod|test)_[a-zA-Z0-9_-]{8,70}$/.test(clean);
}

export function buildWompiCheckoutUrl(params: {
  publicKey?: string;
  amountCop: number;
  currency?: string;
  orderCode: string;
  customerEmail?: string;
  customerName?: string;
  customerPhone?: string;
  redirectUrl?: string;
}): string {
  const key = (params.publicKey || '').trim();
  if (!isValidWompiPublicKey(key)) return '';
  const amountInCents = Math.max(100, Math.round((params.amountCop || 0) * 100));
  const query = new URLSearchParams();
  query.set('public-key', key);
  query.set('currency', (params.currency || 'COP').toUpperCase());
  query.set('amount-in-cents', String(amountInCents));
  query.set('reference', params.orderCode || `PED-${Date.now()}`);
  if (params.customerEmail?.trim()) {
    query.set('customer-data:email', params.customerEmail.trim());
  }
  if (params.customerName?.trim()) {
    query.set('customer-data:full-name', params.customerName.trim());
  }
  if (params.customerPhone?.trim()) {
    const digits = cleanWhatsappPhone(params.customerPhone);
    if (digits) query.set('customer-data:phone-number', digits);
  }
  const safeRedirect = sanitizeHttpsUrl(params.redirectUrl);
  if (safeRedirect) {
    query.set('redirect-url', safeRedirect);
  }
  return `https://checkout.wompi.co/p/?${query.toString()}`;
}

export const SHIPPING_CARRIERS: { name: string; defaultUrl: string; isLocal?: boolean }[] = [
  { name: 'Domiciliario', defaultUrl: '', isLocal: true },
  { name: 'Domicilio Cali (Propio)', defaultUrl: '', isLocal: true },
  { name: 'Servientrega', defaultUrl: 'https://www.servientrega.com/wps/portal/rastreo-envio/' },
  { name: 'Interrapidísimo', defaultUrl: 'https://siguetuenvio.interrapidisimo.com/' },
  { name: 'Coordinadora', defaultUrl: 'https://coordinadora.com/rastreo/rastreo-de-guia/' },
  { name: 'Envía', defaultUrl: 'https://envia.co/' },
  { name: 'TCC', defaultUrl: 'https://www.tcc.com.co/' },
  { name: 'Otra transportadora', defaultUrl: '' },
];

export function normalizeCarrierDisplay(carrier?: string): string {
  const clean = (carrier || '').trim();
  if (!clean) return '';
  if (clean.toLowerCase().includes('entrega personal')) return 'Domiciliario';
  return clean;
}

export function isLocalDeliveryCarrier(carrier?: string): boolean {
  const clean = (carrier || '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean.includes('domiciliario') ||
    clean.includes('domicilio cali') ||
    clean.includes('entrega personal') ||
    clean.includes('propio')
  );
}

export const SHIPPING_STATUS_LABELS: Record<ShippingStatus, string> = {
  recibido: 'Pedido recibido',
  preparando: 'Preparando tu producto',
  empacando: 'Se está empacando',
  enviado: 'Despachado',
  en_camino: 'Va en camino',
  entregado: 'Entrega final del producto',
  cancelado: 'Cancelado / Devuelto',
};

export const SHIPPING_TIMELINE_STEPS: {
  status: Exclude<ShippingStatus, 'cancelado'>;
  shortLabel: string;
  title: string;
  localDescription: string;
  nationalDescription: string;
}[] = [
  {
    status: 'recibido',
    shortLabel: 'Recibido',
    title: 'Pedido recibido',
    localDescription: 'Registramos tu pedido y verificamos disponibilidad.',
    nationalDescription: 'Registramos tu pedido y verificamos disponibilidad.',
  },
  {
    status: 'preparando',
    shortLabel: 'Preparando',
    title: 'Preparando el producto',
    localDescription: 'Estamos alistando tus perfumes o accesorios.',
    nationalDescription: 'Estamos alistando tus perfumes o accesorios.',
  },
  {
    status: 'empacando',
    shortLabel: 'Empacando',
    title: 'Se está empacando',
    localDescription: 'Protegemos y sellamos tu paquete con cuidado.',
    nationalDescription: 'Protegemos y sellamos tu paquete para viaje nacional.',
  },
  {
    status: 'enviado',
    shortLabel: 'Despachado',
    title: 'Se despacha el pedido',
    localDescription: 'Listo y entregado a nuestro domiciliario en Cali.',
    nationalDescription: 'Despachado por transportadora con número de guía asignado.',
  },
  {
    status: 'en_camino',
    shortLabel: 'En camino',
    title: 'Va en camino',
    localDescription: 'El domiciliario va en ruta hacia tu dirección en Cali.',
    nationalDescription: 'Tu paquete ya viaja hacia tu municipio con la transportadora.',
  },
  {
    status: 'entregado',
    shortLabel: 'Entregado',
    title: 'Entrega final del producto',
    localDescription: '¡Entregado con éxito en tus manos! Gracias por tu compra.',
    nationalDescription: '¡Entrega final completada en tu destino! Gracias por tu compra.',
  },
];

export function resolveCarrierTrackingUrl(carrier?: string, customUrl?: string): string {
  const safeCustom = sanitizeHttpsUrl(customUrl);
  if (safeCustom) return safeCustom;
  const clean = (carrier || '').trim().toLowerCase();
  if (!clean) return '';
  const match = SHIPPING_CARRIERS.find((c) => c.name.toLowerCase() === clean);
  return match?.defaultUrl || '';
}

export function buildStoreTrackingUrl(orderCode: string): string {
  return `${getPublicAppOrigin()}/?seguir=${encodeURIComponent(orderCode)}`;
}

export function buildOwnerTrackingWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  orderCode: string;
  shippingStatusLabel: string;
  carrier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  statusNote?: string;
  receivedByName?: string;
  storeName: string;
}): string {
  const lines = [
    `Hola ${params.customerName}, te actualizamos el recorrido de tu pedido *${params.orderCode}* en *${params.storeName}*:`,
    ``,
    `• *Estado actual:* ${params.shippingStatusLabel}`,
    params.carrier ? `• *Modalidad / Transportadora:* ${params.carrier}` : null,
    params.trackingNumber ? `• *Número de guía:* ${params.trackingNumber}` : null,
    params.receivedByName?.trim()
      ? `• *Entregado / Recibido por:* ${params.receivedByName.trim()}`
      : null,
    params.trackingUrl ? `• *Rastrear en transportadora:* ${params.trackingUrl}` : null,
    params.statusNote ? `• *Nota:* ${params.statusNote}` : null,
    ``,
    `Mira el recorrido paso a paso aquí:`,
    buildStoreTrackingUrl(params.orderCode),
  ]
    .filter((l) => l !== null)
    .join('\n');

  return buildWhatsAppDirectUrl(params.customerPhone, lines, 'auto');
}

export function buildInstallmentReminderWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  order: Order;
  currency: string;
  storeName: string;
}): string {
  const paid = params.order.paidAmount ?? 0;
  const due = params.order.balanceDue ?? 0;
  const dateLabel = params.order.nextInstallmentDate
    ? formatIsoDateFriendly(params.order.nextInstallmentDate)
    : 'esta quincena';

  const message = [
    `Hola ${params.customerName}, te saludamos de *${params.storeName}*.`,
    ``,
    `Te recordamos el saldo pendiente de tu pedido *${params.order.orderCode}* (pago en 2 contados):`,
    `• *Abonado:* ${formatCurrency(paid, params.currency)}`,
    `• *Saldo pendiente:* ${formatCurrency(due, params.currency)}`,
    `• *Fecha programada 2° pago:* ${dateLabel}`,
    ``,
    `Puedes revisar el estado y tu fecha aquí: ${buildStoreTrackingUrl(params.order.orderCode)}`,
  ].join('\n');

  return buildWhatsAppDirectUrl(params.customerPhone, message, 'auto');
}

export function buildCustomerOfferWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  storeName: string;
  offerTitle: string;
  offerMessage: string;
  storeUrl: string;
}): string {
  const message = [
    `Hola ${params.customerName}, tenemos una novedad especial en *${params.storeName}*:`,
    ``,
    `*${params.offerTitle}*`,
    params.offerMessage,
    ``,
    `Mira el catálogo aquí: ${params.storeUrl}`,
  ].join('\n');

  return buildWhatsAppDirectUrl(params.customerPhone, message, 'auto');
}


