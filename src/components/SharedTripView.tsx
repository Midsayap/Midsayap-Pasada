import { useEffect, useState } from 'react';
import { AlertTriangle, Bike, MapPin } from 'lucide-react';
import { BOOKING_STATUS_LABELS, type BookingStatus, type PublicRiderMarker } from '../shared/types.ts';
import { BrandWordmark } from './Logo.tsx';
import { PasadaMap } from './PasadaMap.tsx';

interface SharedTrip {
  bookingCode: string;
  kind: string;
  serviceType: string;
  status: BookingStatus;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  durationMin: number;
  rider: PublicRiderMarker | null;
  sosTriggered: boolean;
}

export function SharedTripView({ token }: { token: string }) {
  const [trip, setTrip] = useState<SharedTrip | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => {
      fetch(`/api/share/${encodeURIComponent(token)}`)
        .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
        .then(({ ok, d }) => {
          if (!ok) setError(d.error || 'Trip not found.');
          else setTrip(d.trip);
        })
        .catch(() => setError('Unable to load shared trip.'));
    };
    load();
    const t = window.setInterval(load, 8000);
    return () => window.clearInterval(t);
  }, [token]);

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="bg-white border-b border-neutral-200 px-6 py-4 flex items-center justify-between">
        <BrandWordmark />
        <a href="/" className="text-sm font-semibold text-neutral-900 hover:underline">
          Open App
        </a>
      </header>
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        {error ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center">
            <p className="font-display text-lg font-bold text-neutral-900">{error}</p>
          </div>
        ) : !trip ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center text-sm text-neutral-500">
            Loading live trip details...
          </div>
        ) : (
          <div className="grid lg:grid-cols-5 gap-6">
            <div className="lg:col-span-2 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
              <div>
                <p className="font-mono text-xs text-neutral-500">{trip.bookingCode}</p>
                <h1 className="font-display text-2xl font-bold text-neutral-950 mt-1">
                  {BOOKING_STATUS_LABELS[trip.status] || trip.status}
                </h1>
              </div>

              {trip.sosTriggered && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 flex items-center gap-2.5 text-red-800 text-sm font-medium">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  Emergency SOS alert triggered by passenger.
                </div>
              )}

              <div className="space-y-3 text-sm border-t border-neutral-100 pt-4">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-yellow-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs text-neutral-500">Pickup</p>
                    <p className="font-medium text-neutral-950">{trip.pickupAddress}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-neutral-950 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs text-neutral-500">Destination</p>
                    <p className="font-medium text-neutral-950">{trip.dropoffAddress}</p>
                  </div>
                </div>
              </div>

              {trip.rider && (
                <div className="border-t border-neutral-100 pt-4 flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-neutral-950 text-yellow-400 flex items-center justify-center shrink-0">
                    <Bike className="w-5 h-5" />
                  </div>
                  <div className="text-sm">
                    <p className="font-bold text-neutral-950">{trip.rider.fullName}</p>
                    <p className="text-neutral-600">
                      {trip.rider.motorcycleBrand} {trip.rider.motorcycleModel} · {trip.rider.plateNumber}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-3">
              <PasadaMap
                pickup={{ lat: trip.pickupLat, lng: trip.pickupLng }}
                dropoff={{ lat: trip.dropoffLat, lng: trip.dropoffLng }}
                activeRiderPos={
                  trip.rider
                    ? { lat: trip.rider.currentLat, lng: trip.rider.currentLng }
                    : null
                }
                heightClass="h-[440px]"
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
