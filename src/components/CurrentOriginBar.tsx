import { useState } from 'react';
import { Check, LocateFixed, MapPin, Pencil, RefreshCw, X } from 'lucide-react';
import type { OriginLocation } from '../lib/originLocation';

interface CurrentOriginBarProps {
  origin: OriginLocation | null;
  gpsLoading: boolean;
  gpsError: string | null;
  onRefreshGps: () => Promise<OriginLocation | null>;
  onSetManualOrigin: (label: string, query?: string) => void;
  onClearOrigin: () => void;
  compact?: boolean;
}

export function CurrentOriginBar({
  origin,
  gpsLoading,
  gpsError,
  onRefreshGps,
  onSetManualOrigin,
  onClearOrigin,
  compact = false,
}: CurrentOriginBarProps) {
  const [editing, setEditing] = useState(false);
  const [customDraft, setCustomDraft] = useState('');

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customDraft.trim();
    if (clean.length < 2) return;
    onSetManualOrigin(clean, clean);
    setCustomDraft('');
    setEditing(false);
  };

  return (
    <div
      className={`rounded-xl border border-[#E7C2D1] bg-[#FDF2F6]/90 ${
        compact ? 'p-3 space-y-2' : 'p-3.5 sm:p-4 space-y-2.5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <LocateFixed className="w-4 h-4 text-[#B5446E] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone-900 flex flex-wrap items-center gap-1.5">
              <span>Tu punto de salida para Google Maps:</span>
              {origin ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white text-[#B5446E] border border-[#E7C2D1] rounded-md">
                  {origin.mode === 'gps' ? 'GPS en vivo' : 'Punto fijo'}
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium bg-amber-100 text-amber-900 border border-amber-300 rounded-md">
                  Sin GPS detectado aún
                </span>
              )}
            </p>
            <p className="text-xs text-stone-700 mt-0.5 break-words">
              {origin ? (
                <>
                  <strong>{origin.label}</strong>
                  {origin.lat !== undefined && origin.lng !== undefined && (
                    <span className="text-[11px] text-stone-500 ml-1.5 font-mono">
                      ({origin.lat.toFixed(4)}, {origin.lng.toFixed(4)}
                      {origin.accuracy ? ` · ±${origin.accuracy}m` : ''})
                    </span>
                  )}
                </>
              ) : (
                'Si Google Maps te marca otra ciudad al abrir la ruta, presiona "Actualizar mi ubicación (GPS)" o fija Jamundí / Cali.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={gpsLoading}
            onClick={() => void onRefreshGps()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin' : ''}`} />
            <span>{gpsLoading ? 'Ubicando...' : 'Actualizar mi ubicación (GPS)'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomDraft(origin?.mode === 'custom' ? origin.label : '');
              setEditing((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer whitespace-nowrap"
          >
            <Pencil className="w-3 h-3 text-[#B5446E]" />
            <span>{editing ? 'Cerrar' : 'Fijar manual'}</span>
          </button>
        </div>
      </div>

      {gpsError && (
        <p className="text-[11px] text-amber-950 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5 leading-snug">
          {gpsError}
        </p>
      )}

      {editing && (
        <div className="pt-2 border-t border-[#E7C2D1]/80 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-stone-600">Atajos rápidos:</span>
            {[
              { label: 'Jamundí, Valle del Cauca', query: 'Jamundí, Valle del Cauca, Colombia' },
              { label: 'Cali, Valle del Cauca', query: 'Cali, Valle del Cauca, Colombia' },
              { label: 'Palmira, Valle del Cauca', query: 'Palmira, Valle del Cauca, Colombia' },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  onSetManualOrigin(preset.label, preset.query);
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#B5446E] bg-white border border-[#E7C2D1] rounded-md hover:bg-[#FDF2F6] cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                <span>{preset.label.split(',')[0]}</span>
              </button>
            ))}
            {origin && (
              <button
                type="button"
                onClick={() => {
                  onClearOrigin();
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-stone-600 bg-white border border-stone-200 rounded-md hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>

          <form onSubmit={handleSaveManual} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              placeholder="Ej. Parque Principal de Jamundí / Cra 10 # 12-05, Jamundí"
              className="flex-1 px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Guardar punto de salida</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
