import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, FileSpreadsheet, X } from 'lucide-react';
import { addDaysToDateString, formatCurrency, getLocalDateInputString } from '../lib/format';
import type {
  Order,
  OwnerWorkspaceConfig,
  PaidPaymentMethod,
  PublicStoreConfig,
} from '../types';

interface SettleInstallmentModalProps {
  order: Order | null;
  storeConfig: PublicStoreConfig;
  workspaceConfig: OwnerWorkspaceConfig;
  hasWorkspaceToken: boolean;
  onClose: () => void;
  onSettlePayment: (params: {
    order: Order;
    amountPaidNow: number;
    paymentMethod: PaidPaymentMethod;
    nextInstallmentDate?: string;
    notes: string;
    syncSheets: boolean;
  }) => Promise<void>;
  onReconnectGoogle: () => void;
}

export function SettleInstallmentModal({
  order,
  storeConfig,
  workspaceConfig,
  hasWorkspaceToken,
  onClose,
  onSettlePayment,
  onReconnectGoogle,
}: SettleInstallmentModalProps) {
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaidPaymentMethod>('Transferencia / Nequi');
  const [nextInstallmentDate, setNextInstallmentDate] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [syncSheets, setSyncSheets] = useState<boolean>(
    Boolean(workspaceConfig.spreadsheetId && hasWorkspaceToken)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (order) {
      const remaining = Math.max(0, Number(order.balanceDue ?? 0));
      setAmountInput(String(remaining));
      setPaymentMethod(
        order.paymentMethod !== 'Pendiente' ? order.paymentMethod : 'Transferencia / Nequi'
      );
      setNextInstallmentDate(
        order.nextInstallmentDate || addDaysToDateString(getLocalDateInputString(), 15)
      );
      setNotes('');
      setErrorMsg(null);
      setSyncSheets(Boolean(workspaceConfig.spreadsheetId && hasWorkspaceToken));
    }
  }, [order, workspaceConfig.spreadsheetId, hasWorkspaceToken]);

  if (!order) return null;

  const previousPaid = Math.max(
    0,
    Number(order.paidAmount ?? order.total - Number(order.balanceDue ?? 0))
  );
  const currentBalance = Math.max(0, Number(order.balanceDue ?? 0));
  const parsedAmount = Math.max(0, Math.round(Number(amountInput) || 0));
  const clampedAmount = Math.min(currentBalance, parsedAmount);
  const nextPaid = previousPaid + clampedAmount;
  const nextBalance = Math.max(0, order.total - nextPaid);
  const willSettleCompletely = nextBalance === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (parsedAmount <= 0) {
      setErrorMsg('Ingresa un valor mayor a $0 para registrar el pago o abono.');
      return;
    }
    if (parsedAmount > currentBalance) {
      setErrorMsg(
        `El valor no puede superar el saldo pendiente (${formatCurrency(
          currentBalance,
          storeConfig.currency
        )}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSettlePayment({
        order,
        amountPaidNow: clampedAmount,
        paymentMethod,
        nextInstallmentDate: willSettleCompletely ? '' : nextInstallmentDate,
        notes: notes.trim(),
        syncSheets:
          willSettleCompletely &&
          syncSheets &&
          Boolean(workspaceConfig.spreadsheetId) &&
          hasWorkspaceToken,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo registrar el pago. Intenta de nuevo.'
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
      aria-labelledby="settle-installment-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-amber-200 flex items-center justify-between bg-amber-50">
          <div>
            <p className="text-xs font-mono font-semibold text-amber-800">{order.orderCode}</p>
            <h2
              id="settle-installment-title"
              className="text-xl font-display font-semibold text-stone-900"
            >
              Registrar 2° Pago / Saldar Cuenta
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
          {/* Customer & Items */}
          <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-lg space-y-1">
            <p className="text-sm font-semibold text-stone-900">
              {order.customerName}{' '}
              <span className="text-xs font-normal text-stone-600">({order.customerPhone})</span>
            </p>
            <p className="text-xs text-stone-600">
              {order.items.map((i) => `${i.qty}× ${i.name}`).join(' · ')}
            </p>
          </div>

          {/* Current Installment Summary */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 bg-white border border-stone-200 rounded-lg">
              <p className="text-[11px] text-stone-500">Total Venta</p>
              <p className="text-sm font-semibold text-stone-900 tabular-nums mt-0.5">
                {formatCurrency(order.total, storeConfig.currency)}
              </p>
            </div>
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
              <p className="text-[11px] text-emerald-800 font-medium">Ya Abonado</p>
              <p className="text-sm font-bold text-emerald-900 tabular-nums mt-0.5">
                {formatCurrency(previousPaid, storeConfig.currency)}
              </p>
            </div>
            <div className="p-3 bg-amber-100 border border-amber-400 rounded-lg">
              <p className="text-[11px] text-amber-950 font-semibold">Saldo Pendiente</p>
              <p className="text-sm font-bold text-amber-950 tabular-nums mt-0.5">
                {formatCurrency(currentBalance, storeConfig.currency)}
              </p>
            </div>
          </div>

          {/* Amount Input */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-stone-800">
                Valor pagado ahora ({storeConfig.currency})
              </label>
              <button
                type="button"
                onClick={() => setAmountInput(String(currentBalance))}
                className="px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
              >
                Saldar todo ({formatCurrency(currentBalance, storeConfig.currency)})
              </button>
            </div>
            <input
              type="number"
              min={1}
              max={currentBalance}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full px-3.5 py-2.5 text-base font-semibold border border-stone-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
          </div>

          {/* Result Preview */}
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
              willSettleCompletely
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            {willSettleCompletely ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Con este pago queda <strong>100% SALDADO</strong> y pasará automáticamente a{' '}
                  <strong>Ventas Cerradas</strong>.
                </span>
              </>
            ) : (
              <>
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Quedará un nuevo saldo pendiente de{' '}
                  <strong>{formatCurrency(nextBalance, storeConfig.currency)}</strong> en{' '}
                  <strong>Cuentas por Cobrar (2 Contados)</strong>.
                </span>
              </>
            )}
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-800">
              ¿Cómo pagó este abono?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'Transferencia / Nequi', label: 'Nequi / Transf.' },
                  { value: 'Efectivo', label: 'Efectivo' },
                  { value: 'Tarjeta', label: 'Tarjeta' },
                ] as const
              ).map((opt) => {
                const active = paymentMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPaymentMethod(opt.value)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                      active
                        ? 'bg-[#FDF2F6] border-[#B5446E] text-[#B5446E]'
                        : 'bg-white border-stone-200 text-stone-800 hover:bg-stone-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!willSettleCompletely && (
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 mb-1">
                <Calendar className="w-3.5 h-3.5 text-amber-700" />
                <span>Nueva fecha para el saldo restante</span>
              </label>
              <input
                type="date"
                value={nextInstallmentDate}
                onChange={(e) => setNextInstallmentDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Nota del pago (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Pagó 2° quincena por Nequi"
              className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
            />
          </div>

          {willSettleCompletely && (
            <div className="border border-stone-200 rounded-lg p-3.5 bg-white space-y-2">
              {!hasWorkspaceToken && workspaceConfig.spreadsheetId && (
                <div className="flex items-center justify-between gap-2 text-xs text-amber-900">
                  <span>Reconecta Google para enviar esta venta saldada a Sheets.</span>
                  <button
                    type="button"
                    onClick={onReconnectGoogle}
                    className="px-2 py-1 bg-amber-50 border border-amber-300 rounded font-medium cursor-pointer"
                  >
                    Reconectar
                  </button>
                </div>
              )}
              <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncSheets}
                  disabled={!workspaceConfig.spreadsheetId || !hasWorkspaceToken}
                  onChange={(e) => setSyncSheets(e.target.checked)}
                  className="rounded border-stone-300 text-stone-900"
                />
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  {workspaceConfig.spreadsheetId
                    ? `Respaldar venta saldada en Google Sheets ("${workspaceConfig.spreadsheetTitle}")`
                    : 'Sin hoja de Google Sheets conectada'}
                </span>
              </label>
            </div>
          )}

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
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 cursor-pointer ${
                willSettleCompletely
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Guardando...'
                  : willSettleCompletely
                    ? 'Confirmar y Saldar 100%'
                    : 'Registrar Abono'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
