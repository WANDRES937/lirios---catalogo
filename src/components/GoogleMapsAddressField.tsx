/// <reference types="google.maps" />
import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { CheckCircle2, ExternalLink, Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';

export interface MapsVerifiedLocation {
  formattedAddress: string;
  streetAddress: string;
  neighborhood: string;
  city: string;
  department: string;
  lat: number | null;
  lng: number | null;
}

interface GoogleMapsAddressFieldProps {
  onSelectLocation: (loc: MapsVerifiedLocation) => void;
  verifiedLocation: MapsVerifiedLocation | null;
  onClearVerified: () => void;
  quotaExceeded: boolean;
}

const CALI_CENTER = { lat: 3.4516, lng: -76.532 };

function isQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err || '');
  return /RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|QuotaExceeded|429/i.test(msg);
}

function extractAddressPart(
  components: google.maps.places.AddressComponent[] | undefined,
  types: string[]
): string {
  if (!components || components.length === 0) return '';
  for (const t of types) {
    const found = components.find((c) => Array.isArray(c.types) && c.types.includes(t));
    if (found) {
      return (found.longText || found.shortText || '').trim();
    }
  }
  return '';
}

export function GoogleMapsAddressField({
  onSelectLocation,
  verifiedLocation,
  onClearVerified,
  quotaExceeded,
}: GoogleMapsAddressFieldProps) {
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [resolvingPlace, setResolvingPlace] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation || !navigator.permissions?.query) {
      return;
    }
    let cancelled = false;
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((perm) => {
        if (cancelled || perm.state !== 'granted') return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!cancelled) {
              setUserCoords({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              });
            }
          },
          () => {
            // ignore silent bias check failure
          },
          { enableHighAccuracy: true, maximumAge: 60000, timeout: 6000 }
        );
      })
      .catch(() => {
        // ignore permissions check errors
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!placesLib || quotaExceeded) return;
    const clean = query.trim();
    if (clean.length < 3) {
      setSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }

    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }

    debounceRef.current = window.setTimeout(async () => {
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        setLoadingSuggestions(true);
        setLookupError(null);

        const request: google.maps.places.AutocompleteRequest = {
          input: clean,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['co'],
          locationBias: {
            center: userCoords || CALI_CENTER,
            radius: 50000,
          },
          language: 'es',
          region: 'co',
        };

        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        setSuggestions(res?.suggestions || []);
        setDropdownOpen(true);
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
        setLookupError('No pudimos cargar sugerencias automáticas; escribe tu dirección abajo.');
      } finally {
        setLoadingSuggestions(false);
      }
    }, 280);

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [placesLib, query, quotaExceeded, userCoords]);

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLookupError('Tu navegador no permite detectar GPS; escribe tu dirección abajo.');
      return;
    }
    setDetectingGps(true);
    setLookupError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setUserCoords({ lat, lng });

        try {
          if (geocodingLib?.Geocoder) {
            const geocoder = new geocodingLib.Geocoder();
            const res = await geocoder.geocode({ location: { lat, lng } });
            const first = res?.results?.[0];
            if (first) {
              const comps = first.address_components || [];
              const pickGeo = (types: string[]) => {
                for (const t of types) {
                  const found = comps.find((c) => Array.isArray(c.types) && c.types.includes(t));
                  if (found) return (found.long_name || found.short_name || '').trim();
                }
                return '';
              };
              const route = pickGeo(['route']);
              const streetNumber = pickGeo(['street_number']);
              const composedStreet =
                route && streetNumber
                  ? `${route} # ${streetNumber}`
                  : route || first.formatted_address || '';
              const neighborhood = pickGeo([
                'neighborhood',
                'sublocality_level_1',
                'sublocality',
                'sublocality_level_2',
              ]);
              const city = pickGeo(['locality', 'administrative_area_level_2']);
              const department = pickGeo(['administrative_area_level_1']);

              onSelectLocation({
                formattedAddress: first.formatted_address || `${lat}, ${lng}`,
                streetAddress: composedStreet || first.formatted_address || `${lat}, ${lng}`,
                neighborhood,
                city,
                department,
                lat,
                lng,
              });
              setDetectingGps(false);
              return;
            }
          }
          onSelectLocation({
            formattedAddress: `${lat}, ${lng}`,
            streetAddress: `${lat}, ${lng}`,
            neighborhood: '',
            city: '',
            department: '',
            lat,
            lng,
          });
        } catch (err) {
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setLookupError('Detectamos tus coordenadas GPS, pero no pudimos obtener el nombre exacto de la calle. Completa el barrio y dirección abajo.');
          onSelectLocation({
            formattedAddress: `${lat}, ${lng}`,
            streetAddress: '',
            neighborhood: '',
            city: '',
            department: '',
            lat,
            lng,
          });
        } finally {
          setDetectingGps(false);
        }
      },
      (err) => {
        setDetectingGps(false);
        if (err.code === 1) {
          setLookupError('Permiso de ubicación denegado. Actívalo en tu navegador o busca tu dirección arriba.');
        } else {
          setLookupError('No pudimos obtener tu ubicación GPS exacta. Escribe tu dirección en el buscador.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    setResolvingPlace(true);
    setLookupError(null);
    setDropdownOpen(false);

    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['formattedAddress', 'addressComponents', 'location', 'displayName'],
      });

      const components = place.addressComponents || [];
      const route = extractAddressPart(components, ['route']);
      const streetNumber = extractAddressPart(components, ['street_number']);
      const composedStreet =
        route && streetNumber
          ? `${route} # ${streetNumber}`
          : route || place.displayName || suggestion.placePrediction.mainText?.text || '';

      const neighborhood = extractAddressPart(components, [
        'neighborhood',
        'sublocality_level_1',
        'sublocality',
        'sublocality_level_2',
      ]);

      const rawLocality = extractAddressPart(components, [
        'locality',
        'administrative_area_level_2',
      ]);
      const department = extractAddressPart(components, ['administrative_area_level_1']);

      const formattedAddress = place.formattedAddress || suggestion.placePrediction.text.text || '';
      const loc = place.location;
      const lat = loc ? loc.lat() : null;
      const lng = loc ? loc.lng() : null;

      onSelectLocation({
        formattedAddress,
        streetAddress: composedStreet || formattedAddress,
        neighborhood,
        city: rawLocality,
        department,
        lat,
        lng,
      });

      setQuery('');
      setSuggestions([]);
      sessionTokenRef.current = null;
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setLookupError('No pudimos validar esa dirección en Maps; escríbela manualmente abajo.');
    } finally {
      setResolvingPlace(false);
    }
  };

  if (quotaExceeded) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-stone-900">
          Buscar dirección con Google Maps (detección automática de ciudad)
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={detectingGps}
            onClick={handleUseCurrentGps}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B5446E] bg-white border border-[#E7C2D1] rounded-md hover:bg-[#FDF2F6] disabled:opacity-60 cursor-pointer"
          >
            {detectingGps ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <LocateFixed className="w-3 h-3" />
            )}
            <span>{detectingGps ? 'Ubicando...' : 'Usar mi ubicación actual'}</span>
          </button>
          {verifiedLocation && (
            <button
              type="button"
              onClick={onClearVerified}
              className="text-[11px] font-medium text-[#B5446E] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Cambiar</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!dropdownOpen) setDropdownOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setDropdownOpen(true);
          }}
          disabled={!placesLib || resolvingPlace}
          placeholder={
            placesLib
              ? 'Escribe tu dirección, barrio o municipio (ej. Cra 10 # 5-20, Jamundí...)'
              : 'Cargando buscador de Google Maps...'
          }
          className="w-full pl-9 pr-9 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#B5446E]/25 focus:border-[#B5446E] disabled:bg-stone-100"
        />
        {(loadingSuggestions || resolvingPlace) && (
          <Loader2 className="w-4 h-4 text-[#B5446E] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        )}

        {dropdownOpen && suggestions.length > 0 && (
          <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-stone-200 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-stone-100">
            {suggestions.map((suggestion, idx) => {
              const pred = suggestion.placePrediction;
              if (!pred) return null;
              return (
                <li key={pred.placeId || idx}>
                  <button
                    type="button"
                    onClick={() => void handleSelectSuggestion(suggestion)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#FDF2F6] transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4 text-[#B5446E] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stone-900 truncate">
                        {pred.mainText?.text || pred.text.text}
                      </p>
                      {pred.secondaryText?.text && (
                        <p className="text-[11px] text-stone-500 truncate">
                          {pred.secondaryText.text}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {lookupError && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
          {lookupError}
        </p>
      )}

      {verifiedLocation && (
        <div className="rounded-xl overflow-hidden border border-stone-200 bg-white">
          <div className="px-3 py-2 bg-emerald-50/80 border-b border-emerald-200/80 flex items-start justify-between gap-2 text-[11px] text-emerald-950">
            <div className="flex items-start gap-2 min-w-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold">
                  Ubicación detectada: {verifiedLocation.city || 'Colombia'}
                  {verifiedLocation.department ? `, ${verifiedLocation.department}` : ''}
                </p>
                <p className="text-emerald-800 truncate">{verifiedLocation.formattedAddress}</p>
              </div>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1&${
                userCoords ? `origin=${encodeURIComponent(`${userCoords.lat},${userCoords.lng}`)}&` : ''
              }destination=${encodeURIComponent(
                verifiedLocation.lat !== null && verifiedLocation.lng !== null
                  ? `${verifiedLocation.lat},${verifiedLocation.lng}`
                  : verifiedLocation.formattedAddress
              )}&travelmode=driving`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 shrink-0"
            >
              <span>Ver recorrido</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {verifiedLocation.lat !== null && verifiedLocation.lng !== null && (
            <div className="w-full h-[160px]">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                center={{ lat: verifiedLocation.lat, lng: verifiedLocation.lng }}
                zoom={15}
                gestureHandling="cooperative"
                disableDefaultUI={true}
                style={{ width: '100%', height: '100%' }}
              >
                <AdvancedMarker
                  position={{ lat: verifiedLocation.lat, lng: verifiedLocation.lng }}
                >
                  <Pin background="#B5446E" glyphColor="#FFFFFF" borderColor="#99345A" />
                </AdvancedMarker>
              </GoogleMap>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
