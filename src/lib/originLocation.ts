import { useCallback, useEffect, useState } from 'react';

export interface OriginLocation {
  mode: 'gps' | 'custom';
  lat?: number;
  lng?: number;
  accuracy?: number;
  label: string;
  query: string;
  updatedAt: number;
}

const STORAGE_KEY = 'lirios_owner_origin_v1';
const UPDATE_EVENT = 'lirios-owner-origin-updated';

function isQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err || '');
  return /RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|QuotaExceeded|429/i.test(msg);
}

export function loadStoredOrigin(): OriginLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OriginLocation>;
    if (!parsed || typeof parsed.query !== 'string' || !parsed.query.trim()) {
      return null;
    }
    return {
      mode: parsed.mode === 'custom' ? 'custom' : 'gps',
      lat: typeof parsed.lat === 'number' ? parsed.lat : undefined,
      lng: typeof parsed.lng === 'number' ? parsed.lng : undefined,
      accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : undefined,
      label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label : parsed.query,
      query: parsed.query.trim(),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveStoredOrigin(origin: OriginLocation | null): void {
  try {
    if (origin) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(origin));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  }
}

export function getStoredOriginQuery(): string {
  return loadStoredOrigin()?.query || '';
}

async function reverseGeocodeCoords(lat: number, lng: number): Promise<string> {
  try {
    if (typeof window === 'undefined' || !window.google?.maps) return '';
    let GeocoderCtor: typeof google.maps.Geocoder | undefined = window.google.maps.Geocoder;
    if (typeof window.google.maps.importLibrary === 'function') {
      const lib = (await window.google.maps.importLibrary('geocoding')) as google.maps.GeocodingLibrary;
      GeocoderCtor = lib.Geocoder;
    }
    if (!GeocoderCtor) return '';
    const geocoder = new GeocoderCtor();
    const res = await geocoder.geocode({ location: { lat, lng } });
    const first = res?.results?.[0];
    if (!first) return '';

    const comps = first.address_components || [];
    const pick = (types: string[]) => {
      for (const t of types) {
        const match = comps.find((c) => Array.isArray(c.types) && c.types.includes(t));
        if (match) return (match.long_name || match.short_name || '').trim();
      }
      return '';
    };

    const neighborhood = pick([
      'neighborhood',
      'sublocality_level_1',
      'sublocality',
      'sublocality_level_2',
    ]);
    const city = pick(['locality', 'administrative_area_level_2']);
    const department = pick(['administrative_area_level_1']);

    const compact = [neighborhood, city, department].filter(Boolean).join(', ');
    return compact || first.formatted_address || '';
  } catch (err) {
    if (isQuotaError(err)) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    return '';
  }
}

function getCurrentPositionAsync(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Tu navegador no soporta geolocalización GPS.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function mapGeolocationError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = Number((err as { code: number }).code);
    if (code === 1) {
      return 'El navegador bloqueó el acceso al GPS. Activa el permiso de ubicación en el candado de la barra o elige tu municipio manualmente.';
    }
    if (code === 2) {
      return 'No pudimos obtener señal GPS en este momento. Verifica tu ubicación o escríbela manualmente.';
    }
    if (code === 3) {
      return 'La señal GPS tardó demasiado en responder. Intenta de nuevo o fija tu punto manualmente.';
    }
  }
  return 'No pudimos detectar tu ubicación GPS automáticamente.';
}

export function useCurrentOriginLocation(autoDetect = false) {
  const [origin, setOrigin] = useState<OriginLocation | null>(() => loadStoredOrigin());
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Sync across components
  useEffect(() => {
    const sync = () => setOrigin(loadStoredOrigin());
    window.addEventListener(UPDATE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(UPDATE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const refreshGpsLocation = useCallback(async (silent = false): Promise<OriginLocation | null> => {
    if (!silent) {
      setGpsLoading(true);
      setGpsError(null);
    }
    try {
      const pos = await getCurrentPositionAsync({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      });
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const accuracy = Math.round(pos.coords.accuracy || 0);
      const placeLabel = await reverseGeocodeCoords(lat, lng);
      const next: OriginLocation = {
        mode: 'gps',
        lat,
        lng,
        accuracy,
        label: placeLabel || `Mi ubicación GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        query: `${lat},${lng}`,
        updatedAt: Date.now(),
      };
      saveStoredOrigin(next);
      setOrigin(next);
      setGpsError(null);
      return next;
    } catch (err) {
      if (!silent) {
        setGpsError(mapGeolocationError(err));
      }
      return null;
    } finally {
      if (!silent) {
        setGpsLoading(false);
      }
    }
  }, []);

  const setManualOrigin = useCallback((rawLabel: string, rawQuery?: string) => {
    const cleanLabel = rawLabel.trim();
    if (!cleanLabel) return;
    const cleanQuery = (rawQuery || cleanLabel).trim();
    const finalQuery = /colombia/i.test(cleanQuery) ? cleanQuery : `${cleanQuery}, Colombia`;
    const next: OriginLocation = {
      mode: 'custom',
      label: cleanLabel,
      query: finalQuery,
      updatedAt: Date.now(),
    };
    saveStoredOrigin(next);
    setOrigin(next);
    setGpsError(null);
  }, []);

  const clearOrigin = useCallback(() => {
    saveStoredOrigin(null);
    setOrigin(null);
    setGpsError(null);
  }, []);

  // Auto-refresh GPS when mode is 'gps' (or unset) and autoDetect is enabled
  useEffect(() => {
    if (!autoDetect) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    let watchId: number | null = null;
    let cancelled = false;

    const currentStored = loadStoredOrigin();
    if (currentStored?.mode === 'custom') return;

    const startWatching = () => {
      if (watchId !== null) return;
      watchId = navigator.geolocation.watchPosition(
        async (pos) => {
          if (cancelled) return;
          const active = loadStoredOrigin();
          if (active?.mode === 'custom') return;
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const accuracy = Math.round(pos.coords.accuracy || 0);
          // Only re-geocode if moved noticeably (> ~150m) or no label yet
          const prevLat = active?.lat;
          const prevLng = active?.lng;
          const movedEnough =
            prevLat === undefined ||
            prevLng === undefined ||
            Math.abs(lat - prevLat) > 0.0015 ||
            Math.abs(lng - prevLng) > 0.0015;
          const label =
            movedEnough || !active?.label
              ? (await reverseGeocodeCoords(lat, lng)) ||
                `Mi ubicación GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`
              : active.label;

          if (cancelled) return;
          const next: OriginLocation = {
            mode: 'gps',
            lat,
            lng,
            accuracy,
            label,
            query: `${lat},${lng}`,
            updatedAt: Date.now(),
          };
          saveStoredOrigin(next);
          setOrigin(next);
        },
        () => {
          // Silent on background watch error; manual button surfaces details
        },
        {
          enableHighAccuracy: true,
          maximumAge: 15000,
          timeout: 12000,
        }
      );
    };

    const runAutoCheck = async () => {
      try {
        if (navigator.permissions?.query) {
          const perm = await navigator.permissions.query({
            name: 'geolocation' as PermissionName,
          });
          if (cancelled) return;
          if (perm.state === 'granted') {
            await refreshGpsLocation(true);
            startWatching();
          } else if (perm.state === 'prompt' && !currentStored) {
            const detected = await refreshGpsLocation(true);
            if (detected && !cancelled) startWatching();
          }
          return;
        }
      } catch {
        // Fallback when Permissions API is unavailable
      }
      if (!currentStored) {
        const detected = await refreshGpsLocation(true);
        if (detected && !cancelled) startWatching();
      }
    };

    void runAutoCheck();

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const latest = loadStoredOrigin();
      if (latest?.mode === 'custom') return;
      void refreshGpsLocation(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [autoDetect, refreshGpsLocation]);

  return {
    origin,
    originQuery: origin?.query || '',
    gpsLoading,
    gpsError,
    refreshGpsLocation,
    setManualOrigin,
    clearOrigin,
  };
}
