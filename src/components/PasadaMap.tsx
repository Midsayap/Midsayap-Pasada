import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Bike, Flag, MapPin } from 'lucide-react';
import {
  estimateDurationMin,
  haversineKm,
  MIDSAYAP_CENTER,
  type LatLngLiteral,
  type PublicRiderMarker,
} from '../shared/types.ts';

interface PasadaMapProps {
  center?: LatLngLiteral;
  zoom?: number;
  pickup?: LatLngLiteral | null;
  dropoff?: LatLngLiteral | null;
  riders?: PublicRiderMarker[];
  activeRiderPos?: LatLngLiteral | null;
  onMapClick?: (pos: LatLngLiteral) => void;
  onRouteComputed?: (distanceKm: number, durationMin: number) => void;
  heightClass?: string;
  selectionHint?: string;
}

function triggerQuotaBannerIfNeeded(err: unknown) {
  const msg = String(err || '');
  if (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.includes('Quota')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function RouteOverlay({
  pickup,
  dropoff,
  onRouteComputed,
}: {
  pickup: LatLngLiteral | null;
  dropoff: LatLngLiteral | null;
  onRouteComputed?: (distanceKm: number, durationMin: number) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const onRouteRef = useRef(onRouteComputed);
  const lastKeyRef = useRef<string>('');
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  useEffect(() => {
    onRouteRef.current = onRouteComputed;
  }, [onRouteComputed]);

  const pickupKey = pickup ? `${pickup.lat.toFixed(5)},${pickup.lng.toFixed(5)}` : '';
  const dropoffKey = dropoff ? `${dropoff.lat.toFixed(5)},${dropoff.lng.toFixed(5)}` : '';
  const requestKey = pickupKey && dropoffKey ? `${pickupKey}|${dropoffKey}` : '';

  useEffect(() => {
    // Cleanup old polylines
    const clearPolylines = () => {
      for (const p of polylinesRef.current) {
        p.setMap(null);
      }
      polylinesRef.current = [];
    };

    if (!map || !pickup || !dropoff || !requestKey) {
      clearPolylines();
      return;
    }

    // Fit bounds immediately
    const bounds = new google.maps.LatLngBounds();
    bounds.extend(pickup);
    bounds.extend(dropoff);
    map.fitBounds(bounds, 64);

    if (lastKeyRef.current === requestKey) return;

    const drawFallback = () => {
      clearPolylines();
      const line = new google.maps.Polyline({
        path: [pickup, dropoff],
        strokeColor: '#0A0A0B',
        strokeOpacity: 0.78,
        strokeWeight: 4,
        geodesic: true,
        map,
      });
      polylinesRef.current = [line];
      const dist = haversineKm(pickup, dropoff);
      onRouteRef.current?.(dist, estimateDurationMin(dist));
    };

    if (!routesLib || typeof routesLib.Route?.computeRoutes !== 'function') {
      drawFallback();
      lastKeyRef.current = requestKey;
      return;
    }

    let cancelled = false;
    if (inFlightRef.current && inFlightRef.current.key === requestKey) {
      return;
    }

    const promise = (async () => {
      try {
        const res = await routesLib.Route.computeRoutes({
          origin: pickup,
          destination: dropoff,
          travelMode: 'TWO_WHEELER',
          fields: ['path', 'distanceMeters', 'durationMillis'],
        });
        if (cancelled) return;
        const route = res?.routes?.[0];
        if (!route) {
          drawFallback();
          lastKeyRef.current = requestKey;
          return;
        }
        clearPolylines();
        const created = route.createPolylines({
          polylineOptions: {
            strokeColor: '#0A0A0B',
            strokeWeight: 5,
            strokeOpacity: 0.92,
          },
        });
        created.forEach((p) => p.setMap(map));
        polylinesRef.current = created;

        const distKm =
          typeof route.distanceMeters === 'number'
            ? Math.max(0.4, Math.round((route.distanceMeters / 1000) * 100) / 100)
            : haversineKm(pickup, dropoff);
        const durMin =
          typeof route.durationMillis === 'number'
            ? Math.max(3, Math.round(route.durationMillis / 60000))
            : estimateDurationMin(distKm);
        onRouteRef.current?.(distKm, durMin);
        lastKeyRef.current = requestKey;
      } catch (err) {
        if (cancelled) return;
        triggerQuotaBannerIfNeeded(err);
        drawFallback();
        lastKeyRef.current = requestKey;
      } finally {
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { key: requestKey, promise };

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, requestKey, pickupKey, dropoffKey]);

  return null;
}

export function PasadaMap({
  center = MIDSAYAP_CENTER,
  zoom = 14,
  pickup = null,
  dropoff = null,
  riders = [],
  activeRiderPos = null,
  onMapClick,
  onRouteComputed,
  heightClass = 'h-[420px] lg:h-[calc(100vh-140px)]',
  selectionHint,
}: PasadaMapProps) {
  const [mapsUnavailable, setMapsUnavailable] = useState(false);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  useEffect(() => {
    const onQuota = () => setMapsUnavailable(false);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  if (!apiKey || mapsUnavailable) {
    return (
      <div
        className={`relative w-full ${heightClass} rounded-2xl bg-neutral-100 border border-neutral-200 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-10 h-10 text-neutral-900 mb-3" />
        <p className="font-display text-base font-bold text-neutral-900">
          Midsayap Service Map
        </p>
        <p className="text-sm text-neutral-600 max-w-sm mt-1">
          Interactive Google Maps requires a configured Maps API key. You can still set coordinates and complete bookings.
        </p>
        {pickup && dropoff && (
          <p className="mt-4 font-mono text-xs text-neutral-700 tabular-nums">
            Pickup {pickup.lat.toFixed(4)}, {pickup.lng.toFixed(4)} → Dropoff {dropoff.lat.toFixed(4)}, {dropoff.lng.toFixed(4)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100`}>
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={center}
        defaultZoom={zoom}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        className="w-full h-full"
        onClick={(e) => {
          const latLng = e.detail?.latLng;
          if (latLng && onMapClick) {
            onMapClick({ lat: latLng.lat, lng: latLng.lng });
          }
        }}
      >
        {pickup && (
          <AdvancedMarker position={pickup} title="Pickup Location" zIndex={30}>
            <div className="flex flex-col items-center -translate-y-1">
              <div className="w-9 h-9 rounded-full bg-yellow-400 text-neutral-950 border-2 border-neutral-950 flex items-center justify-center shadow-md">
                <MapPin className="w-4 h-4 stroke-[2.5]" />
              </div>
              <span className="mt-1 px-2 py-0.5 rounded bg-neutral-950 text-white text-[10px] font-semibold whitespace-nowrap shadow">
                Pickup
              </span>
            </div>
          </AdvancedMarker>
        )}

        {dropoff && (
          <AdvancedMarker position={dropoff} title="Destination" zIndex={30}>
            <div className="flex flex-col items-center -translate-y-1">
              <div className="w-9 h-9 rounded-full bg-neutral-950 text-yellow-400 border-2 border-white flex items-center justify-center shadow-md">
                <Flag className="w-4 h-4 stroke-[2.5]" />
              </div>
              <span className="mt-1 px-2 py-0.5 rounded bg-neutral-950 text-yellow-300 text-[10px] font-semibold whitespace-nowrap shadow">
                Dropoff
              </span>
            </div>
          </AdvancedMarker>
        )}

        {riders.map((r) => (
          <AdvancedMarker
            key={r.id}
            position={{ lat: r.currentLat, lng: r.currentLng }}
            title={`${r.fullName} (${r.plateNumber})`}
            zIndex={20}
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center border-2 shadow-md transition-transform ${
                r.isOnTrip
                  ? 'bg-neutral-800 border-yellow-400 text-yellow-300'
                  : 'bg-white border-neutral-950 text-neutral-950'
              }`}
            >
              <Bike className="w-4 h-4" />
            </div>
          </AdvancedMarker>
        ))}

        {activeRiderPos && (
          <AdvancedMarker position={activeRiderPos} title="Assigned Rider" zIndex={40}>
            <div className="w-10 h-10 rounded-full bg-neutral-950 text-yellow-400 border-2 border-yellow-400 flex items-center justify-center shadow-lg">
              <Bike className="w-5 h-5" />
            </div>
          </AdvancedMarker>
        )}

        <RouteOverlay pickup={pickup} dropoff={dropoff} onRouteComputed={onRouteComputed} />
      </GoogleMap>

      {selectionHint && (
        <div className="pointer-events-none absolute top-3 left-3 right-3 sm:right-auto bg-neutral-950/90 text-white text-xs font-medium px-3.5 py-2 rounded-xl shadow-md">
          {selectionHint}
        </div>
      )}
    </div>
  );
}
