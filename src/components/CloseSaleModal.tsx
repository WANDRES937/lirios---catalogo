import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  MapPin,
  MessageCircle,
  X,
} from 'lucide-react';
import {
  addDaysToDateString,
  buildGoogleMapsDirectionsUrl,
  buildOwnerReplyWhatsAppUrl,
  formatCurrency,
  getLocalDateInputString,
} from '../lib/format';
import { useCurrentOriginLocation } from '../lib/originLocation';
import type {
  Order,
  OrderPaymentPlan,
  OwnerWorkspaceConfig,
  PaidPaymentMethod,
  Product,
  PublicStoreConfig,
  ShippingStatus,
} from '../types';

interface CloseSaleModalProps {
  order: Order | null;
  initialPaymentPlan?: OrderPaymentPlan;
  products: Product[];
  storeConfig: PublicStoreConfig;
  workspaceConfig: OwnerWorkspaceConfig;
  hasWorkspaceToken: boolean;
  onClose: () => void;
  onConfirmCloseSale: (params: {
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
  }) => Promise<void>;
  onReconnectGoogle: () => void;
}

export function CloseSaleModal({
  order,
  initialPaymentPlan,
  products,
  storeConfig,
  workspaceConfig,
  hasWorkspaceToken,
  onClose,
  onConfirmCloseSale,
  onReconnectGoogle,
}: CloseSaleModalProps) {
  const effectiveInitialPlan: OrderPaymentPlan =
    initialPaymentPlan || (order?.paymentPlan === 'dos_contados' ? 'dos_contados' : 'contado');

  const initialEstimatedTotal = order
    ? Math.max(
        1,
        order.subtotal -
          (order.discount || 0) +
          (order.shippingCost || 0) +
          (order.isGift ? Math.max(0, Number(order.giftWrapFee || 0)) : 0)
      )
    : 0;

  const [paymentMethod, setPaymentMethod] = useState<PaidPaymentMethod | null>(() => {
    if (order?.paymentMethod && order.paymentMethod !== 'Pendiente') {
      return order.paymentMethod;
    }
    return order?.paymentChannel === 'pse' || order?.paymentChannel === 'bre_b'
      ? 'Transferencia / Nequi'
      : null;
  });
  const [paymentPlan, setPaymentPlan] = useState<OrderPaymentPlan>(effectiveInitialPlan);
  const [abonoInput, setAbonoInput] = useState<string>(() => {
    if (effectiveInitialPlan !== 'dos_contados' || !order) return '';
    if (typeof order.paidAmount === 'number' && order.paidAmount < initialEstimatedTotal) {
      return String(order.paidAmount);
    }
    return String(Math.round(initialEstimatedTotal / 2));
  });
  const [firstInstallmentDate, setFirstInstallmentDate] = useState<string>(
    () => order?.firstInstallmentDate || getLocalDateInputString()
  );
  const [nextInstallmentDate, setNextInstallmentDate] = useState<string>(
    () =>
      order?.nextInstallmentDate ||
      addDaysToDateString(order?.firstInstallmentDate || getLocalDateInputString(), 15)
  );
  const [discount, setDiscount] = useState<number>(order?.discount || 0);
  const [shippingCost, setShippingCost] = useState<number>(order?.shippingCost || 0);
  const [notes, setNotes] = useState<string>(order?.notes || '');
  const [syncSheets, setSyncSheets] = useState<boolean>(
    Boolean(workspaceConfig.spreadsheetId && hasWorkspaceToken)
  );
  const [sendGmail, setSendGmail] = useState<boolean>(
    Boolean(workspaceConfig.autoEmailReceipt && order?.customerEmail && hasWorkspaceToken)
  );
  const [markAsDelivered, setMarkAsDelivered] = useState<boolean>(
    order?.shippingStatus === 'entregado'
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { originQuery } = useCurrentOriginLocation(false);

  const stockIssues = useMemo(() => {
    if (!order) return [];
    return order.items
      .map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return null;
        if (prod.stock < item.qty) {
          return `${item.name}: pide ${item.qty}, stock actual ${prod.stock}`;
        }
        return null;
      })
      .filter((x): x is string => Boolean(x));
  }, [order, products]);

  if (!order) return null;

  const subtotal = Math.max(0, Math.round(Number(order.subtotal) || 0));
  const safeDiscount = Math.max(0, Math.round(Number(discount) || 0));
  const safeShipping = Math.max(0, Math.round(Number(shippingCost) || 0));
  const safeGiftFee = order.isGift ? Math.max(0, Math.round(Number(order.giftWrapFee || 0))) : 0;
  const finalTotal = Math.max(1, Math.round(subtotal - safeDiscount + safeShipping + safeGiftFee));
  const totalCost = order.items.reduce((acc, item) => {
    const prod = products.find((p) => p.id === item.productId);
    const hasRecordedCost = typeof item.unitCost === 'number' && Number.isFinite(item.unitCost);
    const unitCost =
      order.status === 'closed' && hasRecordedCost
        ? item.unitCost
        : hasRecordedCost && item.unitCost > 0
          ? item.unitCost
          : prod
            ? prod.cost
            : 0;
    return acc + Math.max(0, unitCost) * item.qty;
  }, 0);
  const netProfit = Math.round(finalTotal - totalCost - safeShipping);

  const parsedAbono = Math.min(finalTotal, Math.max(0, Math.round(Number(abonoInput) || 0)));
  const balanceDue =
    paymentPlan === 'dos_contados' ? Math.max(0, finalTotal - parsedAbono) : 0;

  const handleSwitchPlan = (nextPlan: OrderPaymentPlan) => {
    setPaymentPlan(nextPlan);
    setErrorMsg(null);
    if (nextPlan === 'dos_contados' && !abonoInput) {
      setAbonoInput(String(Math.round(finalTotal / 2)));
    }
  };

  const handleConfirm = async () => {
    setErrorMsg(null);
    if (!paymentMethod) {
      setErrorMsg('Selecciona cómo pagó el cliente: Nequi / Transferencia, Efectivo o Tarjeta.');
      return;
    }
    if (paymentPlan === 'dos_contados' && parsedAbono >= finalTotal) {
      setErrorMsg(
        `El abono debe ser menor al total (${formatCurrency(
          finalTotal,
          storeConfig.currency
        )}). Si pagó completo, elige "Pago de Contado (100%)".`
      );
      return;
    }

    if (paymentPlan === 'dos_contados' && !nextInstallmentDate) {
      setErrorMsg('Selecciona la fecha del próximo abono (2da cuota / quincena).');
      return;
    }

    const finalNotes =
      paymentPlan === 'dos_contados'
        ? `${notes.trim() ? `${notes.trim()} · ` : ''}[2 Contados: Abono ${formatCurrency(
            parsedAbono,
            storeConfig.currency
          )} (${firstInstallmentDate}) · Saldo ${formatCurrency(
            balanceDue,
            storeConfig.currency
          )} para ${nextInstallmentDate}]`.slice(0, 500)
        : notes.trim().slice(0, 500);

    setSubmitting(true);
    try {
      await onConfirmCloseSale({
        order,
        paymentMethod,
        paymentPlan,
        paidAmount: paymentPlan === 'dos_contados' ? parsedAbono : finalTotal,
        balanceDue: paymentPlan === 'dos_contados' ? balanceDue : 0,
        firstInstallmentDate: paymentPlan === 'dos_contados' ? firstInstallmentDate : undefined,
        nextInstallmentDate: paymentPlan === 'dos_contados' ? nextInstallmentDate : undefined,
        shippingStatusOverride: markAsDelivered
          ? 'entregado'
          : order.shippingStatus && order.shippingStatus !== 'recibido'
            ? order.shippingStatus
            : 'preparando',
        discount: safeDiscount,
        shippingCost: safeShipping,
        notes: finalNotes,
        syncSheets:
          paymentPlan === 'contado' &&
          syncSheets &&
          Boolean(workspaceConfig.spreadsheetId) &&
          hasWorkspaceToken,
        sendGmail: sendGmail && Boolean(order.customerEmail) && hasWorkspaceToken,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo cerrar la venta. Intenta de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-sale-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl max-w-xl w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-[#FFFDFD]">
          <div>
            <p className="text-xs font-mono text-[#B5446E]">{order.orderCode}</p>
            <h2 id="close-sale-title" className="text-xl font-display font-semibold text-stone-900">
              {order.status === 'closed'
                ? 'Editar Modalidad de Pago (2 Contados)'
                : 'Confirmar Pago y Modalidad de Venta'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="p-1.5 text-stone-400 hover:text-stone-800 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {(order.paymentChannel === 'pse' || order.paymentChannel === 'bre_b') && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 space-y-1">
              <p className="font-semibold">
                Compra directa desde la página ·{' '}
                {order.paymentChannel === 'pse' ? 'Pago por PSE' : 'Pago con Llave Bre-B'}
              </p>
              <p className="text-amber-900">
                Verifica en tu Banco AV Villas o Nequi que el dinero haya ingresado antes de confirmar el cierre.
                {order.paymentReference
                  ? ` Referencia reportada: ${order.paymentReference}`
                  : ''}
              </p>
            </div>
          )}

          {/* Customer Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-[#FFFDFD] border border-stone-200 rounded-lg">
            <div>
              <p className="text-sm font-semibold text-stone-900">{order.customerName}</p>
              <p className="text-xs text-stone-600">
                WhatsApp: {order.customerPhone}
                {order.customerEmail ? ` · ${order.customerEmail}` : ''}
              </p>
              {order.customerAddress && (
                <a
                  href={buildGoogleMapsDirectionsUrl(order.customerAddress, originQuery)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Abrir recorrido en Google Maps"
                  className="mt-1 inline-flex items-start gap-1.5 text-xs text-[#B5446E] hover:underline group"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{order.customerAddress}</span>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-[#FDF2F6] border border-[#E7C2D1] rounded shrink-0">
                    <span>Recorrido Maps</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </span>
                </a>
              )}
            </div>
            <a
              href={buildOwnerReplyWhatsAppUrl({
                customerPhone: order.customerPhone,
                customerName: order.customerName,
                order,
                currency: storeConfig.currency,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1F7A4C] bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Abrir WhatsApp</span>
            </a>
          </div>

          {/* Payment Plan Toggle: Contado vs Dos Contados (prominently at top) */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-stone-900">
              1. ¿Cómo va a pagar este pedido? (Contado o en Dos Contados)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSwitchPlan('contado')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  paymentPlan === 'contado'
                    ? 'bg-[#FDF2F6] border-[#B5446E] ring-2 ring-[#B5446E]/20'
                    : 'bg-white border-stone-200 hover:bg-stone-50'
                }`}
              >
                <p
                  className={`text-xs font-semibold ${
                    paymentPlan === 'contado' ? 'text-[#B5446E]' : 'text-stone-900'
                  }`}
                >
                  Pago de Contado (100%)
                </p>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  Venta cerrada y pagada completa hoy.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchPlan('dos_contados')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  paymentPlan === 'dos_contados'
                    ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-400/30'
                    : 'bg-white border-stone-200 hover:bg-amber-50/40'
                }`}
              >
                <p
                  className={`text-xs font-semibold flex items-center gap-1.5 ${
                    paymentPlan === 'dos_contados' ? 'text-amber-950' : 'text-stone-900'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Paga en Dos Contados (2 Cuotas)</span>
                </p>
                <p className="text-[11px] text-stone-600 mt-0.5">
                  Registra el abono, la fecha del próximo pago y pasa a Cuentas por Cobrar.
                </p>
              </button>
            </div>

            {paymentPlan === 'dos_contados' && (
              <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-amber-950">
                    Valor del Abono recibido hoy ({storeConfig.currency})
                  </label>
                  <button
                    type="button"
                    onClick={() => setAbonoInput(String(Math.round(finalTotal / 2)))}
                    className="px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                  >
                    Poner 50% ({formatCurrency(Math.round(finalTotal / 2), storeConfig.currency)})
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  max={finalTotal}
                  value={abonoInput}
                  onChange={(e) => setAbonoInput(e.target.value)}
                  placeholder="Ej. 100000 (o 0 si aún no abona)"
                  className="w-full px-3 py-2 text-sm font-semibold bg-white border border-amber-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 bg-white border border-amber-200 rounded-lg">
                    <p className="text-[10px] text-stone-500">Total Venta</p>
                    <p className="text-xs sm:text-sm font-semibold text-stone-900 tabular-nums mt-0.5">
                      {formatCurrency(finalTotal, storeConfig.currency)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <p className="text-[10px] text-emerald-800 font-medium">Valor del Abono</p>
                    <p className="text-xs sm:text-sm font-bold text-emerald-900 tabular-nums mt-0.5">
                      {formatCurrency(parsedAbono, storeConfig.currency)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-amber-100 border border-amber-400 rounded-lg">
                    <p className="text-[10px] text-amber-950 font-semibold">Saldo Pendiente</p>
                    <p className="text-xs sm:text-sm font-bold text-amber-950 tabular-nums mt-0.5">
                      {formatCurrency(balanceDue, storeConfig.currency)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-950 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-amber-700" />
                      <span>Fecha del 1er abono</span>
                    </label>
                    <input
                      type="date"
                      value={firstInstallmentDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFirstInstallmentDate(val);
                        if (val) {
                          setNextInstallmentDate(addDaysToDateString(val, 15));
                        }
                      }}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-950">
                        <Calendar className="w-3.5 h-3.5 text-amber-700" />
                        <span>Fecha próximo abono (2da cuota)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setNextInstallmentDate(
                            addDaysToDateString(firstInstallmentDate || getLocalDateInputString(), 15)
                          )
                        }
                        className="text-[10px] font-semibold text-amber-900 underline cursor-pointer"
                      >
                        +15 días
                      </button>
                    </div>
                    <input
                      type="date"
                      value={nextInstallmentDate}
                      onChange={(e) => setNextInstallmentDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-amber-900">
                  Cuando llegue esta fecha, verás el aviso automático en el panel y el cliente podrá verlo al consultar su código o recibir el recordatorio por Gmail/WhatsApp.
                </p>
              </div>
            )}
          </div>

          {/* Items & Stock Check */}
          <div className="border border-stone-200 rounded-lg divide-y divide-stone-100">
            {order.items.map((item, idx) => (
              <div key={idx} className="px-4 py-2.5 flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium text-stone-900">
                    {item.qty} × {item.name}
                  </span>
                  <span className="ml-2 text-xs text-stone-500">{item.category}</span>
                </div>
                <span className="font-medium text-stone-900 tabular-nums">
                  {formatCurrency(item.unitPrice * item.qty, storeConfig.currency)}
                </span>
              </div>
            ))}
          </div>

          {order.isGift && (
            <div className="p-3.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg text-xs text-stone-800 space-y-1">
              <p className="font-semibold text-[#B5446E]">
                Pedido marcado «Es para regalo»
                {safeGiftFee > 0
                  ? ` · Empaque + ${formatCurrency(safeGiftFee, storeConfig.currency)}`
                  : ' · Empaque obsequio gratis ($0)'}
              </p>
              {order.giftWrapStyle && (
                <p className="text-stone-700">
                  Papel para envolver: <strong>{order.giftWrapStyle}</strong>
                </p>
              )}
              {order.giftMessage && (
                <p className="text-stone-700">
                  Dedicatoria: <span className="italic">"{order.giftMessage}"</span>
                </p>
              )}
            </div>
          )}

          {order.status !== 'closed' && stockIssues.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
              <p className="font-semibold">Advertencia de inventario:</p>
              {stockIssues.map((issue, idx) => (
                <p key={idx}>• {issue} (el stock quedará en 0 al cerrar)</p>
              ))}
            </div>
          )}

          {/* Payment Method Selector (Nequi / Efectivo / Tarjeta) */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-800">
              {paymentPlan === 'dos_contados'
                ? '¿Cómo pagó el primer abono? *'
                : '¿Cómo pagó el cliente? *'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { value: 'Transferencia / Nequi', label: 'Nequi / Transferencia', hint: 'Pago digital o QR' },
                  { value: 'Efectivo', label: 'Efectivo', hint: 'Pago contraentrega o en mano' },
                  { value: 'Tarjeta', label: 'Tarjeta', hint: 'Datáfono o link de pago' },
                ] as const
              ).map((opt) => {
                const selected = paymentMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(opt.value);
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#FDF2F6] border-[#B5446E] ring-2 ring-[#B5446E]/25'
                        : 'bg-white border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    <p
                      className={`text-xs font-semibold ${
                        selected ? 'text-[#B5446E]' : 'text-stone-900'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="text-[11px] text-stone-500 mt-0.5">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Adjustments */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-stone-700">
                  Descuento al cliente ({storeConfig.currency})
                </label>
                {subtotal > 0 && (
                  <div className="flex items-center gap-1">
                    {[0, 5, 10].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          setDiscount(pct === 0 ? 0 : Math.round((subtotal * pct) / 100))
                        }
                        className="px-1.5 py-0.5 text-[10px] font-medium text-stone-700 bg-stone-100 border border-stone-200 rounded hover:bg-stone-200 cursor-pointer"
                      >
                        {pct === 0 ? '$0' : `-${pct}%`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                type="number"
                min={0}
                max={Math.max(0, subtotal - 1)}
                value={discount}
                onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#B5446E]/30"
              />
              <p className="mt-1 text-[10px] text-stone-500 leading-tight">
                Se reflejará automáticamente en Contabilidad.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Costo de Envío ({storeConfig.currency})
              </label>
              <input
                type="number"
                min={0}
                value={shippingCost}
                onChange={(e) => setShippingCost(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#B5446E]/30"
              />
              <p className="mt-1 text-[10px] text-stone-500 leading-tight">
                Solo para este pedido.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Notas de cierre / fecha del 2° pago
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                paymentPlan === 'dos_contados'
                  ? 'Ej. Saldo pendiente para la próxima quincena'
                  : 'Ej. Pago verificado por Nequi #4492'
              }
              className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/30"
            />
          </div>

          {/* Financial Preview */}
          <div className="p-4 bg-[#FDF2F6] border border-stone-200 rounded-lg space-y-2.5">
            {safeDiscount > 0 && (
              <div className="flex items-center justify-between text-xs text-rose-800 bg-white/80 border border-rose-200 rounded-md px-3 py-1.5">
                <span>
                  Subtotal {formatCurrency(subtotal, storeConfig.currency)} − Descuento{' '}
                  <strong>{formatCurrency(safeDiscount, storeConfig.currency)}</strong>
                  {safeShipping > 0 ? ` + Envío ${formatCurrency(safeShipping, storeConfig.currency)}` : ''}
                </span>
                <span className="font-semibold">Descuento aplicado</span>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-[11px] text-stone-600">Total Venta</p>
                <p className="mt-0.5 text-base font-semibold text-stone-900 tabular-nums">
                  {formatCurrency(finalTotal, storeConfig.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-stone-600">Costo Mercancía</p>
                <p className="mt-0.5 text-base font-medium text-stone-700 tabular-nums">
                  {formatCurrency(totalCost, storeConfig.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-stone-600">Ganancia Neta</p>
                <p className="mt-0.5 text-base font-semibold text-emerald-800 tabular-nums">
                  {formatCurrency(netProfit, storeConfig.currency)}
                </p>
              </div>
            </div>
          </div>

          {/* Workspace Sync Confirmation Options */}
          <div className="space-y-2.5 border border-stone-200 rounded-lg p-4 bg-white">
            <p className="text-xs font-semibold text-stone-800">
              Acciones automáticas al confirmar:
            </p>

            {!hasWorkspaceToken && (
              <div className="flex items-center justify-between gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                <span>Para guardar en Google Sheets o enviar Gmail, reconecta Google.</span>
                <button
                  type="button"
                  onClick={onReconnectGoogle}
                  className="px-2.5 py-1 bg-white border border-amber-300 rounded font-medium hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Reconectar
                </button>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentPlan === 'contado' && syncSheets}
                disabled={paymentPlan === 'dos_contados' || !workspaceConfig.spreadsheetId || !hasWorkspaceToken}
                onChange={(e) => setSyncSheets(e.target.checked)}
                className="rounded border-stone-300 text-stone-900"
              />
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                {paymentPlan === 'dos_contados'
                  ? 'Se enviará a Google Sheets automáticamente cuando salde el 100%.'
                  : workspaceConfig.spreadsheetId
                    ? `Registrar venta en Google Sheets ("${workspaceConfig.spreadsheetTitle}")`
                    : 'Conecta una hoja de Google Sheets en Configuración para sincronizar'}
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sendGmail}
                disabled={!order.customerEmail || !hasWorkspaceToken}
                onChange={(e) => setSendGmail(e.target.checked)}
                className="rounded border-stone-300 text-stone-900"
              />
              <Mail className="w-4 h-4 text-stone-700 shrink-0" />
              <span>
                {order.customerEmail
                  ? `Enviar comprobante por Gmail a ${order.customerEmail}`
                  : 'El cliente no dejó correo electrónico (opcional)'}
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-emerald-900 font-medium pt-1 border-t border-stone-100 cursor-pointer">
              <input
                type="checkbox"
                checked={markAsDelivered}
                onChange={(e) => setMarkAsDelivered(e.target.checked)}
                className="rounded border-emerald-400 text-emerald-700"
              />
              <span>
                Marcar recorrido como «Entrega final del producto» (si el domiciliario ya entregó hoy)
              </span>
            </label>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-stone-200 bg-[#FFFDFD] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className={`inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 cursor-pointer ${
              paymentPlan === 'dos_contados'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-stone-900 hover:bg-stone-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {submitting
                ? 'Guardando...'
                : paymentPlan === 'dos_contados'
                  ? 'Registrar en Cuentas por Cobrar (2 Contados)'
                  : 'Confirmar Pago y Cerrar Venta'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
