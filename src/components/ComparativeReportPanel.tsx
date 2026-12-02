import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BarChart3,
  Calendar,
  CalendarRange,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  formatCurrency,
  formatDateOnly,
  getLocalDateInputString,
  toDateObj,
} from '../lib/format';
import type { Expense, Order } from '../types';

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

const MONTH_SHORT = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

type CompareMode = 'months' | 'days' | 'ranges' | 'years';

interface PeriodSummary {
  orders: Order[];
  ordersCount: number;
  unitsSold: number;
  productSales: number;
  discountsTotal: number;
  shippingTotal: number;
  totalCollected: number;
  cogs: number;
  expensesTotal: number;
  netProfit: number;
}

interface ComparativeReportPanelProps {
  closedOrders: Order[];
  expenses: Expense[];
  availableYears: number[];
  currency: string;
  defaultMonth: number;
  defaultYear: number;
  onSelectMonthInAccounting?: (month: number, year: number) => void;
}

function getExpenseDateObj(exp: Expense): Date | null {
  if (exp.date && /^\d{4}-\d{2}-\d{2}/.test(exp.date)) {
    const [y, m, d] = exp.date.slice(0, 10).split('-').map(Number);
    if (y && m && d) return new Date(y, m - 1, d);
  }
  return toDateObj(exp.createdAt);
}

function calcPctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function formatYmdFriendly(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTH_SHORT[(m || 1) - 1]} ${y}`;
}

export function ComparativeReportPanel({
  closedOrders,
  expenses,
  availableYears,
  currency,
  defaultMonth,
  defaultYear,
  onSelectMonthInAccounting,
}: ComparativeReportPanelProps) {
  const [cmpMode, setCmpMode] = useState<CompareMode>('months');

  // Window A & B — Months
  const [monthA, setMonthA] = useState<number>(defaultMonth);
  const [yearA, setYearA] = useState<number>(defaultYear);
  const [monthB, setMonthB] = useState<number>(() => (defaultMonth === 0 ? 11 : defaultMonth - 1));
  const [yearB, setYearB] = useState<number>(() => (defaultMonth === 0 ? defaultYear - 1 : defaultYear));

  // Window A & B — Exact Calendar Days
  const [dayA, setDayA] = useState<string>(() => getLocalDateInputString());
  const [dayB, setDayB] = useState<string>(() => {
    const prev = new Date();
    prev.setMonth(prev.getMonth() - 1);
    return getLocalDateInputString(prev);
  });

  // Window A & B — Calendar Date Ranges
  const [rangeAStart, setRangeAStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return getLocalDateInputString(d);
  });
  const [rangeAEnd, setRangeAEnd] = useState<string>(() => getLocalDateInputString());
  const [rangeBStart, setRangeBStart] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    d.setDate(1);
    return getLocalDateInputString(d);
  });
  const [rangeBEnd, setRangeBEnd] = useState<string>(() => {
    const d = new Date();
    d.setDate(0);
    return getLocalDateInputString(d);
  });

  // Window A & B — Full Years
  const [compareYearA, setCompareYearA] = useState<number>(defaultYear);
  const [compareYearB, setCompareYearB] = useState<number>(defaultYear - 1);
  const [chartMetric, setChartMetric] = useState<'sales' | 'profit' | 'shipping'>('sales');
  const [showOrdersInWindows, setShowOrdersInWindows] = useState<boolean>(true);

  const summarizeFiltered = (
    matchDate: (d: Date) => boolean
  ): PeriodSummary => {
    const periodOrders = closedOrders.filter((o) => {
      const d = toDateObj(o.closedAt || o.createdAt);
      return d ? matchDate(d) : false;
    });
    const periodExpenses = expenses.filter((e) => {
      const d = getExpenseDateObj(e);
      return d ? matchDate(d) : false;
    });

    const totalCollected = periodOrders.reduce((acc, o) => acc + (o.total || 0), 0);
    const discountsTotal = periodOrders.reduce((acc, o) => acc + (o.discount || 0), 0);
    const shippingTotal = periodOrders.reduce((acc, o) => acc + (o.shippingCost || 0), 0);
    const productSales = Math.max(0, totalCollected - shippingTotal);
    const cogs = periodOrders.reduce((acc, o) => acc + (o.totalCost || 0), 0);
    const expensesTotal = periodExpenses.reduce((acc, e) => acc + (e.amount || 0), 0);
    const netProfit = productSales - cogs - expensesTotal;
    const unitsSold = periodOrders.reduce(
      (acc, o) => acc + o.items.reduce((s, item) => s + (item.qty || 0), 0),
      0
    );

    return {
      orders: periodOrders,
      ordersCount: periodOrders.length,
      unitsSold,
      productSales,
      discountsTotal,
      shippingTotal,
      totalCollected,
      cogs,
      expensesTotal,
      netProfit,
    };
  };

  const comparison = useMemo(() => {
    const matchMonthYear = (m: number, y: number) => (d: Date) =>
      d.getFullYear() === y && d.getMonth() === m;
    const matchYear = (y: number) => (d: Date) => d.getFullYear() === y;
    const matchDay = (ymd: string) => (d: Date) =>
      Boolean(ymd) && getLocalDateInputString(d) === ymd;
    const matchRange = (start: string, end: string) => (d: Date) => {
      const s = start || end;
      const e = end || start;
      if (!s) return true;
      const min = s <= e ? s : e;
      const max = s <= e ? e : s;
      const ymd = getLocalDateInputString(d);
      return ymd >= min && ymd <= max;
    };

    if (cmpMode === 'months') {
      return {
        labelA: `${MONTH_NAMES[monthA]} ${yearA}`,
        labelB: `${MONTH_NAMES[monthB]} ${yearB}`,
        statsA: summarizeFiltered(matchMonthYear(monthA, yearA)),
        statsB: summarizeFiltered(matchMonthYear(monthB, yearB)),
      };
    }

    if (cmpMode === 'days') {
      return {
        labelA: formatYmdFriendly(dayA),
        labelB: formatYmdFriendly(dayB),
        statsA: summarizeFiltered(matchDay(dayA)),
        statsB: summarizeFiltered(matchDay(dayB)),
      };
    }

    if (cmpMode === 'ranges') {
      const sA = rangeAStart <= rangeAEnd ? rangeAStart : rangeAEnd;
      const eA = rangeAStart <= rangeAEnd ? rangeAEnd : rangeAStart;
      const sB = rangeBStart <= rangeBEnd ? rangeBStart : rangeBEnd;
      const eB = rangeBStart <= rangeBEnd ? rangeBEnd : rangeBStart;
      return {
        labelA: `${formatYmdFriendly(sA)} al ${formatYmdFriendly(eA)}`,
        labelB: `${formatYmdFriendly(sB)} al ${formatYmdFriendly(eB)}`,
        statsA: summarizeFiltered(matchRange(sA, eA)),
        statsB: summarizeFiltered(matchRange(sB, eB)),
      };
    }

    return {
      labelA: `Año ${compareYearA}`,
      labelB: `Año ${compareYearB}`,
      statsA: summarizeFiltered(matchYear(compareYearA)),
      statsB: summarizeFiltered(matchYear(compareYearB)),
    };
  }, [
    cmpMode,
    monthA,
    yearA,
    monthB,
    yearB,
    dayA,
    dayB,
    rangeAStart,
    rangeAEnd,
    rangeBStart,
    rangeBEnd,
    compareYearA,
    compareYearB,
    closedOrders,
    expenses,
  ]);

  const yearlySeries = useMemo(() => {
    return MONTH_SHORT.map((shortLabel, idx) => ({
      monthIndex: idx,
      label: MONTH_NAMES[idx],
      shortLabel,
      current: summarizeFiltered((d) => d.getFullYear() === compareYearA && d.getMonth() === idx),
      previous: summarizeFiltered((d) => d.getFullYear() === compareYearB && d.getMonth() === idx),
    }));
  }, [closedOrders, expenses, compareYearA, compareYearB]);

  const salesDiff = comparison.statsA.productSales - comparison.statsB.productSales;
  const salesPct = calcPctChange(comparison.statsA.productSales, comparison.statsB.productSales);
  const profitDiff = comparison.statsA.netProfit - comparison.statsB.netProfit;

  const renderWindowCard = (
    badge: string,
    title: string,
    stats: PeriodSummary,
    accent: 'rose' | 'stone'
  ) => (
    <div
      className={`rounded-xl border p-4 sm:p-5 space-y-4 ${
        accent === 'rose'
          ? 'bg-[#FDF2F6]/70 border-[#E7C2D1]'
          : 'bg-stone-50/90 border-stone-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span
            className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded ${
              accent === 'rose'
                ? 'bg-[#B5446E] text-white'
                : 'bg-stone-800 text-white'
            }`}
          >
            {badge}
          </span>
          <h3 className="mt-1 text-base font-display font-semibold text-stone-900">
            {title}
          </h3>
        </div>
        <div className="text-right text-xs text-stone-600 tabular-nums">
          <p className="font-semibold text-stone-900">{stats.ordersCount} venta(s)</p>
          <p>{stats.unitsSold} unidad(es)</p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
        <div className="p-2.5 bg-white border border-stone-200 rounded-lg">
          <p className="text-stone-500">Ventas Productos</p>
          <p className="mt-0.5 text-sm font-semibold text-stone-900 tabular-nums">
            {formatCurrency(stats.productSales, currency)}
          </p>
        </div>
        <div className="p-2.5 bg-white border border-stone-200 rounded-lg">
          <p className="text-stone-500">Descuentos</p>
          <p className="mt-0.5 text-sm font-semibold text-rose-700 tabular-nums">
            {formatCurrency(stats.discountsTotal, currency)}
          </p>
        </div>
        <div className="p-2.5 bg-white border border-stone-200 rounded-lg">
          <p className="text-stone-500">Domicilios</p>
          <p className="mt-0.5 text-sm font-semibold text-[#B5446E] tabular-nums">
            {formatCurrency(stats.shippingTotal, currency)}
          </p>
        </div>
        <div className="p-2.5 bg-white border border-stone-200 rounded-lg">
          <p className="text-stone-500">Costo Compra</p>
          <p className="mt-0.5 text-sm font-medium text-stone-700 tabular-nums">
            {formatCurrency(stats.cogs, currency)}
          </p>
        </div>
        <div className="p-2.5 bg-white border border-stone-200 rounded-lg">
          <p className="text-stone-500">Gastos</p>
          <p className="mt-0.5 text-sm font-medium text-stone-700 tabular-nums">
            {formatCurrency(stats.expensesTotal, currency)}
          </p>
        </div>
        <div className="p-2.5 bg-white border border-stone-300 rounded-lg">
          <p className="text-stone-600 font-medium">Ganancia Neta</p>
          <p
            className={`mt-0.5 text-sm font-bold tabular-nums ${
              stats.netProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
            }`}
          >
            {formatCurrency(stats.netProfit, currency)}
          </p>
        </div>
      </div>

      {showOrdersInWindows && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-3 py-2 bg-stone-50 border-b border-stone-200 flex items-center justify-between text-[11px] font-semibold text-stone-700">
            <span>Detalle solo de esta ventana</span>
            <span className="tabular-nums">{stats.ordersCount} pedido(s)</span>
          </div>
          {stats.orders.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-stone-500">
              No hay ventas cerradas en {title}.
            </p>
          ) : (
            <div className="max-h-44 overflow-y-auto divide-y divide-stone-100">
              {stats.orders.map((order) => (
                <div
                  key={order.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-stone-900 truncate">
                      <span className="font-mono text-[11px] text-[#B5446E] mr-1.5">
                        {order.orderCode}
                      </span>
                      {order.customerName}
                    </p>
                    <p className="text-[11px] text-stone-500 truncate">
                      {formatDateOnly(order.closedAt || order.createdAt)} ·{' '}
                      {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      {order.discount > 0
                        ? ` · Desc: -${formatCurrency(order.discount, currency)}`
                        : ''}
                    </p>
                  </div>
                  <span className="font-semibold text-stone-900 tabular-nums shrink-0">
                    {formatCurrency(order.total, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-6">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold text-stone-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#B5446E]" />
            <span>Informe y Estadística Comparativa (2 Ventanas y Calendario)</span>
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-stone-600">
            Elige cualquier par de meses (ej. Septiembre vs Diciembre o Nov 2026 vs Nov 2025), días exactos o rangos de fechas en el calendario para ver cada ventana por separado.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F8E8EE] rounded-lg border border-stone-200/90">
          {(
            [
              { id: 'months', label: 'Comparar 2 Meses', icon: ArrowRightLeft },
              { id: 'days', label: 'Comparar 2 Días', icon: Calendar },
              { id: 'ranges', label: '2 Rangos (Calendario)', icon: CalendarRange },
              { id: 'years', label: 'Comparar 2 Años', icon: BarChart3 },
            ] as const
          ).map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setCmpMode(mode.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  cmpMode === mode.id
                    ? 'bg-white text-[#B5446E] shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Controls Bar for Selected Mode */}
      <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
        {cmpMode === 'months' && (
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
              <div className="p-3 bg-white border border-[#E7C2D1] rounded-lg space-y-2">
                <p className="text-[11px] font-bold text-[#B5446E] uppercase">
                  Ventana A (Mes 1)
                </p>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Mes Ventana A"
                    value={monthA}
                    onChange={(e) => setMonthA(Number(e.target.value))}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                  >
                    {MONTH_NAMES.map((m, idx) => (
                      <option key={m} value={idx}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Año Ventana A"
                    value={yearA}
                    onChange={(e) => setYearA(Number(e.target.value))}
                    className="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 bg-white border border-stone-300 rounded-lg space-y-2">
                <p className="text-[11px] font-bold text-stone-700 uppercase">
                  Ventana B (Mes 2 a comparar)
                </p>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Mes Ventana B"
                    value={monthB}
                    onChange={(e) => setMonthB(Number(e.target.value))}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                  >
                    {MONTH_NAMES.map((m, idx) => (
                      <option key={m} value={idx}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Año Ventana B"
                    value={yearB}
                    onChange={(e) => setYearB(Number(e.target.value))}
                    className="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMonthB(monthA);
                  setYearB(yearA - 1);
                }}
                className="px-3 py-1.5 text-[11px] font-semibold text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg hover:bg-[#F8E4EC] cursor-pointer"
              >
                Mismo mes año anterior ({MONTH_SHORT[monthA]} {yearA - 1})
              </button>
              <button
                type="button"
                onClick={() => setShowOrdersInWindows((v) => !v)}
                className="px-3 py-1.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                {showOrdersInWindows ? 'Ocultar lista de ventas' : 'Ver lista de ventas'}
              </button>
            </div>
          </div>
        )}

        {cmpMode === 'days' && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
              <div className="p-3 bg-white border border-[#E7C2D1] rounded-lg space-y-1.5">
                <label className="block text-[11px] font-bold text-[#B5446E] uppercase">
                  Ventana A · Día 1 (Calendario)
                </label>
                <input
                  type="date"
                  value={dayA}
                  onChange={(e) => setDayA(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                />
              </div>
              <div className="p-3 bg-white border border-stone-300 rounded-lg space-y-1.5">
                <label className="block text-[11px] font-bold text-stone-700 uppercase">
                  Ventana B · Día 2 (Calendario)
                </label>
                <input
                  type="date"
                  value={dayB}
                  onChange={(e) => setDayB(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowOrdersInWindows((v) => !v)}
              className="px-3 py-1.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 cursor-pointer self-start sm:self-end"
            >
              {showOrdersInWindows ? 'Ocultar lista de ventas' : 'Ver lista de ventas'}
            </button>
          </div>
        )}

        {cmpMode === 'ranges' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-3 bg-white border border-[#E7C2D1] rounded-lg space-y-2">
                <p className="text-[11px] font-bold text-[#B5446E] uppercase">
                  Ventana A · Rango de Fechas 1 (ej. 12 Dic a 12 Ene)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-stone-500 mb-0.5">Desde</label>
                    <input
                      type="date"
                      value={rangeAStart}
                      onChange={(e) => setRangeAStart(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-stone-500 mb-0.5">Hasta</label>
                    <input
                      type="date"
                      value={rangeAEnd}
                      onChange={(e) => setRangeAEnd(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 bg-white border border-stone-300 rounded-lg space-y-2">
                <p className="text-[11px] font-bold text-stone-700 uppercase">
                  Ventana B · Rango de Fechas 2 a comparar
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-stone-500 mb-0.5">Desde</label>
                    <input
                      type="date"
                      value={rangeBStart}
                      onChange={(e) => setRangeBStart(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-stone-500 mb-0.5">Hasta</label>
                    <input
                      type="date"
                      value={rangeBEnd}
                      onChange={(e) => setRangeBEnd(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowOrdersInWindows((v) => !v)}
                className="px-3 py-1.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                {showOrdersInWindows ? 'Ocultar lista de ventas' : 'Ver lista de ventas'}
              </button>
            </div>
          </div>
        )}

        {cmpMode === 'years' && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
              <div className="p-3 bg-white border border-[#E7C2D1] rounded-lg space-y-1.5">
                <label className="block text-[11px] font-bold text-[#B5446E] uppercase">
                  Ventana A · Año 1
                </label>
                <select
                  value={compareYearA}
                  onChange={(e) => setCompareYearA(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div className="p-3 bg-white border border-stone-300 rounded-lg space-y-1.5">
                <label className="block text-[11px] font-bold text-stone-700 uppercase">
                  Ventana B · Año 2
                </label>
                <select
                  value={compareYearB}
                  onChange={(e) => setCompareYearB(Number(e.target.value))}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowOrdersInWindows((v) => !v)}
              className="px-3 py-1.5 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 cursor-pointer self-start sm:self-end"
            >
              {showOrdersInWindows ? 'Ocultar lista de ventas' : 'Ver lista de ventas'}
            </button>
          </div>
        )}
      </div>

      {/* Summary Difference Strip */}
      <div className="p-4 bg-[#FFFDFD] border border-stone-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs sm:text-sm text-stone-700">
          Comparando <strong className="text-[#B5446E]">{comparison.labelA}</strong> vs.{' '}
          <strong className="text-stone-900">{comparison.labelB}</strong>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white">
            <span className="text-stone-500 mr-1.5">Dif. Ventas:</span>
            <strong
              className={`tabular-nums ${
                salesDiff >= 0 ? 'text-emerald-800' : 'text-red-700'
              }`}
            >
              {salesDiff >= 0 ? '+' : ''}
              {formatCurrency(salesDiff, currency)}
            </strong>
          </div>

          <div className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white">
            <span className="text-stone-500 mr-1.5">Dif. Ganancia:</span>
            <strong
              className={`tabular-nums ${
                profitDiff >= 0 ? 'text-emerald-800' : 'text-red-700'
              }`}
            >
              {profitDiff >= 0 ? '+' : ''}
              {formatCurrency(profitDiff, currency)}
            </strong>
          </div>

          {salesPct === null ? (
            <span className="text-[11px] text-stone-500 bg-stone-50 px-2.5 py-1.5 rounded-lg border border-stone-200">
              Sin ventas base en Ventana B
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 font-semibold px-2.5 py-1.5 rounded-lg border ${
                salesPct >= 0
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                  : 'text-red-700 bg-red-50 border-red-200'
              }`}
            >
              {salesPct >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              <span>{salesPct >= 0 ? `+${salesPct}%` : `${salesPct}%`}</span>
            </span>
          )}
        </div>
      </div>

      {/* Side-by-Side 2 Windows */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {renderWindowCard('Ventana A', comparison.labelA, comparison.statsA, 'rose')}
        {renderWindowCard('Ventana B', comparison.labelB, comparison.statsB, 'stone')}
      </div>

      {/* 12-Month Comparative Bar Chart & Table */}
      <div className="space-y-3 pt-3 border-t border-stone-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="font-semibold text-stone-800">
              Estadística mes a mes ({compareYearA} vs {compareYearB})
            </span>
            <span className="inline-flex items-center gap-1.5 text-stone-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#B5446E] inline-block" />
              <span>{compareYearA}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-stone-500">
              <span className="w-2.5 h-2.5 rounded-sm bg-stone-300 inline-block" />
              <span>{compareYearB}</span>
            </span>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[#F8E8EE] rounded-lg border border-stone-200/90">
            {(
              [
                { id: 'sales', label: 'Ventas' },
                { id: 'profit', label: 'Ganancia Neta' },
                { id: 'shipping', label: 'Domicilios' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setChartMetric(m.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                  chartMetric === m.id
                    ? 'bg-white text-[#B5446E] shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const pickValue = (s: PeriodSummary) =>
            chartMetric === 'sales'
              ? s.productSales
              : chartMetric === 'profit'
                ? Math.max(0, s.netProfit)
                : s.shippingTotal;

          const maxVal = Math.max(
            1,
            ...yearlySeries.flatMap((row) => [
              pickValue(row.current),
              pickValue(row.previous),
            ])
          );

          return (
            <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 pt-3 pb-1 items-end h-44 px-2 bg-[#FFFDFD] border border-stone-200 rounded-xl">
              {yearlySeries.map((row) => {
                const curVal = pickValue(row.current);
                const prevVal = pickValue(row.previous);
                const curH = curVal > 0 ? Math.max(6, Math.round((curVal / maxVal) * 100)) : 2;
                const prevH = prevVal > 0 ? Math.max(6, Math.round((prevVal / maxVal) * 100)) : 2;
                const isSelectedMonth =
                  cmpMode === 'months' &&
                  ((row.monthIndex === monthA && yearA === compareYearA) ||
                    (row.monthIndex === monthB && yearB === compareYearA));

                return (
                  <button
                    key={row.shortLabel}
                    type="button"
                    title={`${row.label} ${compareYearA}: ${formatCurrency(
                      curVal,
                      currency
                    )} | ${compareYearB}: ${formatCurrency(prevVal, currency)}`}
                    onClick={() => {
                      setCmpMode('months');
                      setMonthA(row.monthIndex);
                      setYearA(compareYearA);
                      setMonthB(row.monthIndex);
                      setYearB(compareYearB);
                      onSelectMonthInAccounting?.(row.monthIndex, compareYearA);
                    }}
                    className={`flex flex-col items-center gap-1.5 h-full justify-end p-1 rounded-md transition-colors cursor-pointer ${
                      isSelectedMonth ? 'bg-[#FDF2F6]' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-end gap-1 w-full justify-center flex-1">
                      <div
                        className="w-2.5 sm:w-3 rounded-t-sm bg-stone-300 transition-all"
                        style={{ height: `${prevH}%` }}
                      />
                      <div
                        className="w-2.5 sm:w-3 rounded-t-sm bg-[#B5446E] transition-all"
                        style={{ height: `${curH}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-medium ${
                        isSelectedMonth ? 'text-[#B5446E] font-semibold' : 'text-stone-500'
                      }`}
                    >
                      {row.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}

        <div className="overflow-x-auto border border-stone-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#FDF2F6] border-b border-stone-200 text-stone-600">
                <th className="py-2.5 px-3 font-semibold">Mes</th>
                <th className="py-2.5 px-3 font-semibold text-center">Pedidos</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  Ventas {compareYearA}
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">Descuentos</th>
                <th className="py-2.5 px-3 font-semibold text-right">Domicilios</th>
                <th className="py-2.5 px-3 font-semibold text-right">Gastos</th>
                <th className="py-2.5 px-3 font-semibold text-right">Ganancia Neta</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  Ventas {compareYearB}
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">Comparativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {yearlySeries.map((row) => {
                const pct = calcPctChange(
                  row.current.productSales,
                  row.previous.productSales
                );
                const isFocused = cmpMode === 'months' && row.monthIndex === monthA;
                return (
                  <tr
                    key={row.label}
                    onClick={() => {
                      setCmpMode('months');
                      setMonthA(row.monthIndex);
                      setYearA(compareYearA);
                      setMonthB(row.monthIndex);
                      setYearB(compareYearB);
                      onSelectMonthInAccounting?.(row.monthIndex, compareYearA);
                    }}
                    className={`cursor-pointer ${
                      isFocused ? 'bg-[#FDF2F6]/70 font-medium' : 'hover:bg-stone-50'
                    }`}
                  >
                    <td className="py-2 px-3 text-stone-900">{row.label}</td>
                    <td className="py-2 px-3 text-center tabular-nums text-stone-600">
                      {row.current.ordersCount}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-stone-900">
                      {formatCurrency(row.current.productSales, currency)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-rose-700">
                      {formatCurrency(row.current.discountsTotal, currency)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-stone-700">
                      {formatCurrency(row.current.shippingTotal, currency)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-stone-600">
                      {formatCurrency(row.current.expensesTotal, currency)}
                    </td>
                    <td
                      className={`py-2 px-3 text-right tabular-nums font-medium ${
                        row.current.netProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(row.current.netProfit, currency)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-stone-500">
                      {formatCurrency(row.previous.productSales, currency)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {pct === null ? (
                        <span className="text-stone-400">—</span>
                      ) : (
                        <span
                          className={
                            pct >= 0
                              ? 'text-emerald-800 font-semibold'
                              : 'text-red-700 font-semibold'
                          }
                        >
                          {pct >= 0 ? `+${pct}%` : `${pct}%`}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
