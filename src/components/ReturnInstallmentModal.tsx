import { useEffect, useState } from 'react';
import { PackageCheck, RotateCcw, X } from 'lucide-react';
import { formatCurrency } from '../lib/format';
import type { Order, PublicStoreConfig } from '../types';

interface ReturnInstallmentModalProps {
  order: Order | null;
  storeConfig: PublicStoreConfig;
  onClose: () => void;
  onConfirmReturn: (params: {
    order: Order;
    refundedAmount: number;
    restoreStock: boolean;
    reason: string;
  }) => Promise<void>;
}

const REASON_PRESETS = [
  'Cliente desistió de la compra',
  'Devolvió el perfume / accesorio',
  'Cambio por otro producto',
];

export function ReturnInstallmentModal({
  order,
  storeConfig,
  onClose,
  onConfirmReturn,
}: ReturnInstallmentModalProps) {
  const [refundInput, setRefundInput] = useState<string>('0');
  const [restoreStock, setRestoreStock] = useState<boolean>(true);
  const [reason, setReason] = useState<string>('Cliente desistió de la compra');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (order) {
      const paid = Math.max(
        0,
        Math.round(Number(order.paidAmount ?? order.total - Number(order.balanceDue ?? 0)))
      );
      setRefundInput(String(paid));
      setRestoreStock(true);
      setReason('Cliente desistió de la compra');
      setErrorMsg(null);
    }
  }, [order]);

  if (!order) return null;

  const previousPaid = Math.max(
    0,
    Math.round(Number(order.paidAmount ?? order.total - Number(order.balanceDue ?? 0)))
  );
  const currentBalance = Math.max(0, Math.round(Number(order.balanceDue ?? 0)));
  const totalUnits = order.items.reduce((sum, i) => sum + (i.qty || 0), 0);
  const parsedRefund = Math.max(0, Math.round(Number(refundInput) || 0));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (parsedRefund > previousPaid) {
      setErrorMsg(
        `El valor a devolver no puede superar lo que el cliente abonó (${formatCurrency(
          previousPaid,
          storeConfig.currency
        )}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onConfirmReturn({
        order,
        refundedAmount: parsedRefund,
        restoreStock,
        reason: reason.trim() || 'Devolución / anulación de pedido',
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo procesar la devolución. Intenta de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-installment-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-red-200 flex items-center justify-between bg-red-50">
          <div>
            <p className="text-xs font-mono font-semibold text-red-800">{order.orderCode}</p>
            <h2
              id="return-installment-title"
              className="text-xl font-display font-semibold text-stone-900 flex items-center gap-2"
            >
              <RotateCcw className="w-5 h-5 text-red-700" />
              <span>Devolución / Anular Pedido</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="p-1.5 text-stone-500 hover:text-stone-900 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-lg space-y-1">
            <p className="text-sm font-semibold text-stone-900">
              {order.customerName}{' '}
              <span className="text-xs font-normal text-stone-600">({order.customerPhone})</span>
            </p>
            <p className="text-xs text-stone-600">
              {order.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 bg-white border border-stone-200 rounded-lg">
              <p className="text-[11px] text-stone-500">Total Venta</p>
              <p className="text-sm font-semibold text-stone-900 tabular-nums mt-0.5">
                {formatCurrency(order.total, storeConfig.currency)}
              </p>
            </div>
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
              <p className="text-[11px] text-emerald-800 font-medium">Abono Recibido</p>
              <p className="text-sm font-bold text-emerald-900 tabular-nums mt-0.5">
                {formatCurrency(previousPaid, storeConfig.currency)}
              </p>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg">
              <p className="text-[11px] text-amber-950 font-semibold">Saldo Pendiente</p>
              <p className="text-sm font-bold text-amber-950 tabular-nums mt-0.5">
                {formatCurrency(currentBalance, storeConfig.currency)}
              </p>
            </div>
          </div>

          {previousPaid > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-800">
                  Valor del abono devuelto al cliente ({storeConfig.currency})
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRefundInput(String(previousPaid))}
                    className="px-2 py-1 text-[11px] font-medium text-stone-800 bg-stone-100 border border-stone-300 rounded-md hover:bg-stone-200 cursor-pointer"
                  >
                    Devolver todo
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefundInput('0')}
                    className="px-2 py-1 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 cursor-pointer"
                  >
                    $0
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={0}
                max={previousPaid}
                value={refundInput}
                onChange={(e) => setRefundInput(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-semibold border border-stone-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-red-400/40"
              />
              <p className="text-[11px] text-stone-500">
                Si devolviste el abono completo deja{' '}
                <strong>{formatCurrency(previousPaid, storeConfig.currency)}</strong>. Si acordaron
                retener una parte o cambiarlo por otro producto, ajusta este valor.
              </p>
            </div>
          )}

          <label className="flex items-start gap-2.5 p-3.5 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg text-xs text-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={restoreStock}
              onChange={(e) => setRestoreStock(e.target.checked)}
              className="mt-0.5 rounded border-stone-300 text-stone-900"
            />
            <PackageCheck className="w-4 h-4 text-[#B5446E] shrink-0 mt-0.5" />
            <span>
              <strong>Devolver {totalUnits} unidad(es) al inventario automáticamente</strong>
              <span className="block text-[11px] text-stone-600 mt-0.5">
                Se sumará de nuevo el stock de cada producto de este pedido al catálogo.
              </span>
            </span>
          </label>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-800">
              Motivo de la devolución o anulación
            </label>
            <div className="flex flex-wrap gap-1.5">
              {REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                    reason === preset
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Cliente no pudo continuar con el pago..."
              className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
            />
          </div>

          <div className="p-3 bg-red-50/80 border border-red-200 rounded-lg text-xs text-red-900 space-y-1">
            <p className="font-semibold">Al confirmar esta devolución:</p>
            <p>• El pedido pasará a estado <strong>Anulado / Devuelto</strong> y su saldo por cobrar quedará en <strong>$0</strong>.</p>
            <p>• Saldrá de <strong>Cuentas por Cobrar (2 Contados)</strong> y no sumará como venta en Contabilidad.</p>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-stone-200">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
            >
              Volver
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{submitting ? 'Procesando...' : 'Confirmar Devolución / Anular'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
