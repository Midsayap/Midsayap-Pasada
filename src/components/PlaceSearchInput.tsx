import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search } from 'lucide-react';
import { MIDSAYAP_CENTER, type LatLngLiteral } from '../shared/types.ts';

interface PlaceOption {
  placeId: string;
  label: string;
  sublabel: string;
  prediction?: google.maps.places.PlacePrediction;
}

interface PlaceSearchInputProps {
  label: string;
  value: string;
  placeholder: string;
  onChangeText: (text: string) => void;
  onSelectPlace: (address: string, coords: LatLngLiteral) => void;
  active?: boolean;
  onFocus?: () => void;
}

export function PlaceSearchInput({
  label,
  value,
  placeholder,
  onChangeText,
  onSelectPlace,
  active = false,
  onFocus,
}: PlaceSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const [options, setOptions] = useState<PlaceOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorNote, setErrorNote] = useState('');
  const tokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastKeyRef = useRef('');

  useEffect(() => {
    const query = value.trim();
    if (!open || query.length < 3 || !placesLib?.AutocompleteSuggestion) {
      setOptions([]);
      return;
    }
    if (lastKeyRef.current === query) return;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorNote('');
      try {
        if (!tokenRef.current && placesLib.AutocompleteSessionToken) {
          tokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const { suggestions } = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query,
          includedRegionCodes: ['ph'],
          locationBias: {
            center: MIDSAYAP_CENTER,
            radius: 35000,
          },
          sessionToken: tokenRef.current || undefined,
        });
        lastKeyRef.current = query;
        const mapped: PlaceOption[] = (suggestions || [])
          .filter((s) => Boolean(s.placePrediction))
          .slice(0, 5)
          .map((s) => ({
            placeId: s.placePrediction!.placeId,
            label: s.placePrediction!.mainText?.text || s.placePrediction!.text.text,
            sublabel: s.placePrediction!.secondaryText?.text || '',
            prediction: s.placePrediction!,
          }));
        setOptions(mapped);
      } catch (err) {
        lastKeyRef.current = query;
        const msg = String(err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setErrorNote('Tap directly on the map to pin this location.');
        setOptions([]);
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [value, open, placesLib]);

  async function handleChoose(opt: PlaceOption) {
    setOpen(false);
    setOptions([]);
    onChangeText(opt.sublabel ? `${opt.label}, ${opt.sublabel}` : opt.label);
    if (!opt.prediction) return;
    try {
      const place = opt.prediction.toPlace();
      await place.fetchFields({ fields: ['location', 'formattedAddress', 'displayName'] });
      tokenRef.current = null;
      const loc = place.location;
      if (loc) {
        onSelectPlace(place.formattedAddress || opt.label, {
          lat: loc.lat(),
          lng: loc.lng(),
        });
      }
    } catch (err) {
      const msg = String(err || '');
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  }

  return (
    <div className="relative">
      <label className="block text-xs font-medium text-neutral-600 mb-1.5">{label}</label>
      <div
        className={`flex items-center gap-2.5 rounded-xl border px-3.5 min-h-[44px] bg-white transition-colors ${
          active ? 'border-neutral-950 ring-2 ring-yellow-300/60' : 'border-neutral-200 hover:border-neutral-400'
        }`}
      >
        <Search className="w-4 h-4 text-neutral-400 shrink-0" />
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            onFocus?.();
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 180);
          }}
          onChange={(e) => {
            lastKeyRef.current = '';
            setOpen(true);
            onChangeText(e.target.value);
          }}
          className="w-full text-sm text-neutral-950 placeholder:text-neutral-400 bg-transparent outline-none py-2"
        />
        {loading && <Loader2 className="w-4 h-4 text-neutral-400 animate-spin shrink-0" />}
      </div>

      {open && (options.length > 0 || errorNote) && (
        <div className="absolute z-40 mt-1.5 w-full bg-white border border-neutral-200 rounded-xl shadow-lg overflow-hidden">
          {options.map((opt) => (
            <button
              key={opt.placeId}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleChoose(opt);
              }}
              className="w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-neutral-50 border-b border-neutral-100 last:border-b-0 transition-colors"
            >
              <MapPin className="w-4 h-4 text-neutral-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-neutral-950 truncate">{opt.label}</p>
                {opt.sublabel && <p className="text-xs text-neutral-500 truncate">{opt.sublabel}</p>}
              </div>
            </button>
          ))}
          {errorNote && (
            <p className="px-3.5 py-2 text-xs text-neutral-500">{errorNote}</p>
          )}
        </div>
      )}
    </div>
  );
}
