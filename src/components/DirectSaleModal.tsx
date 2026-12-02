import { useEffect, useState } from 'react';
import { Calendar, Clock, ExternalLink, MapPin, MessageSquarePlus, Plus, Trash2, Wand2, X } from 'lucide-react';
import {
  addDaysToDateString,
  buildCustomerWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  formatCurrency,
  generateOrderCode,
  getLocalDateInputString,
  parseWhatsappTextToItems,
  sanitizeId,
} from '../lib/format';
import { useCurrentOriginLocation } from '../lib/originLocation';
import type {
  Order,
  OrderItem,
  OrderPaymentPlan,
  PaidPaymentMethod,
  Product,
  PublicStoreConfig,
} from '../types';

interface DirectSaleModalProps {
  open: boolean;
  initialPaymentPlan?: OrderPaymentPlan;
  products: Product[];
  storeConfig: PublicStoreConfig;
  onClose: () => void;
  onCreateOrder: (params: {
    orderId: string;
    orderData: Omit<Order, 'id' | 'createdAt' | 'updatedAt' | 'closedAt'> & {
      closeImmediately: boolean;
    };
  }) => Promise<Order>;
}

export function DirectSaleModal({
  open,
  initialPaymentPlan = 'contado',
  products,
  storeConfig,
  onClose,
  onCreateOrder,
}: DirectSaleModalProps) {
  const [rawPaste, setRawPaste] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const { originQuery } = useCurrentOriginLocation(false);
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaidPaymentMethod>('Transferencia / Nequi');
  const [paymentPlan, setPaymentPlan] = useState<OrderPaymentPlan>(initialPaymentPlan);
  const [abonoInput, setAbonoInput] = useState<string>('');
  const [firstInstallmentDate, setFirstInstallmentDate] = useState<string>(() =>
    getLocalDateInputString()
  );
  const [nextInstallmentDate, setNextInstallmentDate] = useState<string>(() =>
    addDaysToDateString(getLocalDateInputString(), 15)
  );
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [shippingCost, setShippingCost] = useState<string>('0');
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || '');
  const [items, setItems] = useState<OrderItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdWhatsappLink, setCreatedWhatsappLink] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPaymentPlan(initialPaymentPlan);
      const today = getLocalDateInputString();
      setFirstInstallmentDate(today);
      setNextInstallmentDate(addDaysToDateString(today, 15));
      setErrorMsg(null);
    }
  }, [open, initialPaymentPlan]);

  if (!open) return null;

  const handleParseWhatsApp = () => {
    const parsed = parseWhatsappTextToItems(rawPaste, products);
    if (parsed.detectedCustomer && !customerName) {
      setCustomerName(parsed.detectedCustomer);
    }
    if (parsed.detectedPhone && !customerPhone) {
      setCustomerPhone(parsed.detectedPhone);
    }
    if (parsed.matchedItems.length > 0) {
      setItems(parsed.matchedItems);
    } else {
      setErrorMsg(
        'No se reconocieron nombres exactos del catálogo en el texto. Agrégalos manualmente abajo.'
      );
    }
  };

  const handleAddItem = () => {
    const prod = products.find((p) => p.id === (selectedProductId || products[0]?.id));
    if (!prod) return;
    setItems((prev) => {
      const existing = prev.find((i) => i.productId === prod.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, qty: Math.min(100, i.qty + 1) } : i
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          name: prod.name,
          category: prod.category,
          qty: 1,
          unitPrice: prod.price,
          unitCost: prod.cost,
        },
      ];
    });
  };

  const caliFee = Math.max(0, Number(storeConfig.caliDeliveryFee ?? 10000));
  const safeShippingCost = Math.max(0, Math.round(Number(shippingCost) || 0));
  const subtotal = items.reduce((acc, i) => acc + i.unitPrice * i.qty, 0);
  const safeDiscount = Math.min(
    Math.max(0, subtotal - 1),
    Math.max(0, Math.round(Number(discountInput) || 0))
  );
  const finalTotal = Math.max(1, subtotal - safeDiscount + safeShippingCost);
  const totalCost = items.reduce((acc, i) => acc + i.unitCost * i.qty, 0);
  const netProfit = finalTotal - totalCost - safeShippingCost;
  const parsedAbono = Math.max(0, Math.round(Number(abonoInput) || 0));
  const balanceDue = Math.max(0, finalTotal - parsedAbono);

  const handleSwitchPlan = (nextPlan: OrderPaymentPlan) => {
    setPaymentPlan(nextPlan);
    setErrorMsg(null);
    if (nextPlan === 'dos_contados' && !abonoInput && finalTotal > 0) {
      setAbonoInput(String(Math.round(finalTotal / 2)));
    }
  };

  const handleSubmit = async (closeImmediately: boolean) => {
    setErrorMsg(null);
    if (items.length === 0) {
      setErrorMsg('Agrega al menos un perfume o accesorio.');
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Ingresa el nombre del cliente.');
      return;
    }
    if (customerPhone.trim().replace(/\D/g, '').length < 4) {
      setErrorMsg('Ingresa el teléfono o WhatsApp del cliente.');
      return;
    }

    const isTwoInstallments = closeImmediately && paymentPlan === 'dos_contados';
    if (isTwoInstallments && parsedAbono >= finalTotal) {
      setErrorMsg(
        `El abono debe ser menor al total (${formatCurrency(
          finalTotal,
          storeConfig.currency
        )}). Si pagó completo, elige "Pago de Contado (100%)".`
      );
      return;
    }

    if (isTwoInstallments && !nextInstallmentDate) {
      setErrorMsg('Selecciona la fecha del próximo abono (2da cuota / quincena).');
      return;
    }

    const finalNotes = isTwoInstallments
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
      const orderId = sanitizeId('ord');
      const orderCode = generateOrderCode();
      const created = await onCreateOrder({
        orderId,
        orderData: {
          orderCode,
          channel: 'whatsapp_directo',
          status: closeImmediately ? 'closed' : 'pending',
          customerName: customerName.trim().slice(0, 120),
          customerPhone: customerPhone.trim().slice(0, 40),
          customerEmail: customerEmail.trim().slice(0, 160),
          customerAddress: customerAddress.trim().slice(0, 250),
          notes: finalNotes,
          items: items.slice(0, 20),
          subtotal,
          discount: safeDiscount,
          shippingCost: safeShippingCost,
          total: finalTotal,
          totalCost,
          netProfit,
          paymentMethod: closeImmediately ? paymentMethod : 'Pendiente',
          paymentPlan: isTwoInstallments ? 'dos_contados' : 'contado',
          paidAmount: closeImmediately ? (isTwoInstallments ? parsedAbono : finalTotal) : 0,
          balanceDue: closeImmediately ? (isTwoInstallments ? balanceDue : 0) : finalTotal,
          ...(isTwoInstallments
            ? {
                firstInstallmentDate: firstInstallmentDate || getLocalDateInputString(),
                nextInstallmentDate,
              }
            : {}),
          paymentStatus: closeImmediately
            ? isTwoInstallments
              ? 'por_verificar'
              : 'verificado'
            : 'pendiente_whatsapp',
          sheetsSynced: false,
          gmailSent: false,
          closeImmediately,
        },
      });

      if (!closeImmediately) {
        const waUrl = buildCustomerWhatsAppUrl({
          ownerWhatsappPhone: customerPhone.trim(),
          storeName: storeConfig.storeName,
          orderCode: created.orderCode,
          customerName: created.customerName,
          customerPhone: created.customerPhone,
          customerAddress: created.customerAddress,
          notes: created.notes,
          items: created.items,
          total: created.total,
          currency: storeConfig.currency,
        });
        setCreatedWhatsappLink(waUrl);
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo guardar la venta directa.'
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
      aria-labelledby="direct-sale-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-[#FDF2F6]">
          <div className="flex items-center gap-2.5">
            <MessageSquarePlus className="w-5 h-5 text-[#B5446E]" />
            <h2 id="direct-sale-title" className="text-xl font-display font-semibold text-stone-900">
              Registrar Venta (Contado o Dos Contados)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 text-stone-400 hover:text-stone-800 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {createdWhatsappLink ? (
            <div className="p-5 bg-[#FDF2F6] border border-stone-200 rounded-xl space-y-4">
              <h3 className="text-lg font-display font-semibold text-stone-900">
                Pedido creado como Pendiente
              </h3>
              <p className="text-sm text-stone-600">
                El pedido ya aparece en tu cola de WhatsApp. Puedes enviar el resumen al cliente y cerrarlo en un clic cuando confirme el pago.
              </p>
              <div className="flex items-center gap-3">
                <a
                  href={createdWhatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-[#1F7A4C] hover:bg-[#18633D] rounded-lg"
                >
                  Enviar mensaje al cliente por WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedWhatsappLink(null);
                    onClose();
                  }}
                  className="px-4 py-2.5 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-lg cursor-pointer"
                >
                  Listo
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Smart WhatsApp Paste */}
              <div className="p-4 bg-[#FDF2F6] border border-stone-200 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-stone-800">
                    ¿El cliente te escribió directo por WhatsApp? Pega el chat aquí (opcional)
                  </label>
                  <button
                    type="button"
                    onClick={handleParseWhatsApp}
                    disabled={!rawPaste.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#B5446E]" />
                    <span>Detectar productos</span>
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={rawPaste}
                  onChange={(e) => setRawPaste(e.target.value)}
                  placeholder="Ej. Hola, quiero 2x Perfume Lirios y 1x Accesorio..."
                  className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/30"
                />
              </div>

              {/* Add Product Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-stone-700">
                  Productos de la venta
                </label>
                <div className="flex gap-2">
                  <select
                    value={selectedProductId || products[0]?.id || ''}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatCurrency(p.price, storeConfig.currency)} (Stock: {p.stock})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-stone-900 rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar</span>
                  </button>
                </div>

                {items.length > 0 && (
                  <div className="border border-stone-200 rounded-lg divide-y divide-stone-100 mt-2">
                    {items.map((item) => (
                      <div
                        key={item.productId}
                        className="px-3.5 py-2 flex items-center justify-between text-sm gap-3"
                      >
                        <span className="font-medium text-stone-900 truncate flex-1">
                          {item.name}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={item.qty}
                          onChange={(e) => {
                            const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                            setItems((prev) =>
                              prev.map((x) =>
                                x.productId === item.productId ? { ...x, qty: val } : x
                              )
                            );
                          }}
                          className="w-16 px-2 py-1 text-xs border border-stone-300 rounded text-center tabular-nums"
                        />
                        <span className="text-sm font-medium text-stone-900 tabular-nums w-24 text-right">
                          {formatCurrency(item.unitPrice * item.qty, storeConfig.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((x) => x.productId !== item.productId))
                          }
                          aria-label="Quitar"
                          className="p-1 text-stone-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <div className="px-3.5 py-2.5 bg-[#FDF2F6] space-y-1 text-sm">
                      <div className="flex justify-between text-xs text-stone-600">
                        <span>Subtotal productos</span>
                        <span className="tabular-nums">
                          {formatCurrency(subtotal, storeConfig.currency)}
                        </span>
                      </div>
                      {safeDiscount > 0 && (
                        <div className="flex justify-between text-xs text-rose-700 font-medium">
                          <span>Descuento aplicado</span>
                          <span className="tabular-nums">
                            −{formatCurrency(safeDiscount, storeConfig.currency)}
                          </span>
                        </div>
                      )}
                      {safeShippingCost > 0 && (
                        <div className="flex justify-between text-xs text-stone-600">
                          <span>Domicilio / Envío</span>
                          <span className="tabular-nums">
                            +{formatCurrency(safeShippingCost, storeConfig.currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between font-semibold text-stone-900 pt-1 border-t border-stone-200/70">
                        <span>Total Final</span>
                        <span className="tabular-nums">
                          {formatCurrency(finalTotal, storeConfig.currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Payment Plan Toggle: Contado vs Dos Contados */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-stone-800">
                  Modalidad de Pago
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchPlan('contado')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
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
                      Pasa directo a Historial de Ventas Cerradas.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchPlan('dos_contados')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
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
                      <span>Paga en Dos Contados (2 Quincenas)</span>
                    </p>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      Para amigos/cercanos: registra el abono y deja marcado en otro color el saldo pendiente.
                    </p>
                  </button>
                </div>

                {paymentPlan === 'dos_contados' && (
                  <div className="p-4 bg-amber-50/90 border-2 border-amber-300 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-amber-950">
                        Valor del Abono recibido hoy ({storeConfig.currency})
                      </label>
                      {finalTotal > 0 && (
                        <button
                          type="button"
                          onClick={() => setAbonoInput(String(Math.round(finalTotal / 2)))}
                          className="px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                        >
                          Poner 50% ({formatCurrency(Math.round(finalTotal / 2), storeConfig.currency)})
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, finalTotal)}
                      value={abonoInput}
                      onChange={(e) => setAbonoInput(e.target.value)}
                      placeholder="Ej. 100000 (puede ser 0 si fía todo para la quincena)"
                      className="w-full px-3 py-2 text-sm font-semibold bg-white border border-amber-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    <div className="grid grid-cols-3 gap-2 text-center pt-1">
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
                            <span>Fecha próximo abono (2da quincena)</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setNextInstallmentDate(
                                  addDaysToDateString(
                                    firstInstallmentDate || getLocalDateInputString(),
                                    15
                                  )
                                )
                              }
                              className="text-[10px] font-semibold text-amber-900 underline cursor-pointer"
                            >
                              +15 días
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setNextInstallmentDate(
                                  addDaysToDateString(
                                    firstInstallmentDate || getLocalDateInputString(),
                                    30
                                  )
                                )
                              }
                              className="text-[10px] font-semibold text-amber-900 underline cursor-pointer"
                            >
                              +30 días
                            </button>
                          </div>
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
                      Cuando llegue la fecha del próximo abono, recibirás alerta en el panel y el cliente podrá recibir el recordatorio por Gmail o WhatsApp.
                    </p>
                  </div>
                )}
              </div>

              {/* Customer Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Nombre del cliente / amigo *
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ej. Laura Gómez"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    WhatsApp del cliente *
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Ej. +57 312 000 0000"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Correo (opcional, Gmail)
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="cliente@correo.com"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    {paymentPlan === 'dos_contados'
                      ? 'Método del Abono recibido'
                      : 'Método de Pago (si cierra ya)'}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaidPaymentMethod)}
                    className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                  >
                    <option value="Transferencia / Nequi">Transferencia / Nequi</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Tarjeta">Tarjeta</option>
                  </select>
                </div>
              </div>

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
                              setDiscountInput(
                                pct === 0 ? '0' : String(Math.round((subtotal * pct) / 100))
                              )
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
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Domicilio / Envío ({storeConfig.currency})
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      value={shippingCost}
                      onChange={(e) => setShippingCost(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setShippingCost(String(caliFee))}
                      className="px-2.5 py-2 text-[11px] font-medium text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Cali ({formatCurrency(caliFee, storeConfig.currency)})
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Dirección de envío
                  </label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Ciudad / dirección"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                  {customerAddress.trim().length >= 4 && (
                    <a
                      href={buildGoogleMapsDirectionsUrl(customerAddress, originQuery)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#B5446E] hover:underline"
                    >
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>Ver recorrido en Google Maps</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Notas / Fecha 2° quincena
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ej. Paga el saldo el 30"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </p>
              )}
            </>
          )}
        </div>

        {!createdWhatsappLink && (
          <div className="px-6 py-4 border-t border-stone-200 bg-[#FDF2F6] flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
            >
              Cancelar
            </button>
            {paymentPlan === 'contado' && (
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-stone-900 bg-white border border-stone-900 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                Guardar Pendiente (WhatsApp)
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              disabled={submitting}
              className={`px-5 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer ${
                paymentPlan === 'dos_contados'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-stone-900 hover:bg-stone-800'
              }`}
            >
              {submitting
                ? 'Guardando...'
                : paymentPlan === 'dos_contados'
                  ? 'Guardar en Cuentas por Cobrar (2 Contados)'
                  : 'Registrar y Cerrar Venta'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
