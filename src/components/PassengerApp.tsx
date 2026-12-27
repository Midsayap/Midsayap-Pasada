import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  History,
  MessageSquare,
  Package,
  Phone,
  Plus,
  Share2,
  ShieldAlert,
  Star,
  Trash2,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { authFetch } from '../lib/firebase.ts';
import {
  BOOKING_STATUS_LABELS,
  formatPHP,
  MIDSAYAP_CENTER,
  SERVICE_LABELS,
  type Booking,
  type FareConfig,
  type FareEstimate,
  type LatLngLiteral,
  type Municipality,
  type PaymentMethod,
  type PromoCode,
  type PublicRiderMarker,
  type SavedAddress,
  type ServiceType,
  type Transaction,
  type UserProfile,
} from '../shared/types.ts';
import { ChatDrawer } from './ChatDrawer.tsx';
import { PasadaMap } from './PasadaMap.tsx';
import { PlaceSearchInput } from './PlaceSearchInput.tsx';

interface PassengerAppProps {
  user: UserProfile | null;
  fareConfigs: FareConfig[];
  promos: PromoCode[];
  municipalities: Municipality[];
  availableRiders: PublicRiderMarker[];
  savedAddresses: SavedAddress[];
  transactions: Transaction[];
  socket: Socket | null;
  onRequireAuth: () => void;
  onRefreshMe: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

type PassengerTab = 'book' | 'history' | 'wallet' | 'profile';

const DELIVERY_SERVICES: ServiceType[] = ['parcel', 'document', 'food', 'grocery', 'small_item'];

const PROGRESS_ORDER = ['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip', 'completed'];

export function PassengerApp({
  user,
  fareConfigs,
  promos,
  municipalities,
  availableRiders,
  savedAddresses,
  transactions,
  socket,
  onRequireAuth,
  onRefreshMe,
  onToast,
}: PassengerAppProps) {
  const [tab, setTab] = useState<PassengerTab>('book');
  const [kind, setKind] = useState<'ride' | 'delivery'>('ride');
  const [serviceType, setServiceType] = useState<ServiceType>('ride');
  const [municipality, setMunicipality] = useState('Midsayap');

  const [pinTarget, setPinTarget] = useState<'pickup' | 'dropoff'>('dropoff');
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupCoords, setPickupCoords] = useState<LatLngLiteral | null>(MIDSAYAP_CENTER);
  const [dropoffAddress, setDropoffAddress] = useState('');
  const [dropoffCoords, setDropoffCoords] = useState<LatLngLiteral | null>(null);
  const [routeMetrics, setRouteMetrics] = useState<{ distanceKm: number; durationMin: number } | null>(null);

  const [promoCode, setPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');

  const [estimate, setEstimate] = useState<FareEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [bookingsList, setBookingsList] = useState<Booking[]>([]);
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [sosModal, setSosModal] = useState(false);
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingReview, setRatingReview] = useState('');
  const [ratedId, setRatedId] = useState<number | null>(null);

  // Wallet & Profile states
  const [topupAmount, setTopupAmount] = useState('200');
  const [topupMethod, setTopupMethod] = useState<'gcash' | 'maya'>('gcash');
  const [profileName, setProfileName] = useState(user?.fullName || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [emName, setEmName] = useState(user?.emergencyContactName || '');
  const [emPhone, setEmPhone] = useState(user?.emergencyContactPhone || '');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<{ devCode?: string; message: string } | null>(null);
  const [newAddrLabel, setNewAddrLabel] = useState('');
  const [newAddrText, setNewAddrText] = useState('');

  // Support ticket
  const [supportCategory, setSupportCategory] = useState<'app_support' | 'fare_dispute' | 'rider_conduct' | 'delivery_issue' | 'safety'>('app_support');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDesc, setSupportDesc] = useState('');

  useEffect(() => {
    setProfileName(user?.fullName || '');
    setProfilePhone(user?.phone || '');
    setEmName(user?.emergencyContactName || '');
    setEmPhone(user?.emergencyContactPhone || '');
  }, [user]);

  const loadBookings = useCallback(async () => {
    if (!user) {
      setBookingsList([]);
      setActiveBooking(null);
      return;
    }
    try {
      const res = await authFetch('/api/bookings/mine');
      const data = await res.json();
      if (res.ok && Array.isArray(data.bookings)) {
        setBookingsList(data.bookings);
        const ongoing = data.bookings.find((b: Booking) =>
          ['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip'].includes(b.status),
        );
        setActiveBooking(ongoing || null);
      }
    } catch {
      // handled silently on passive fetch
    }
  }, [user]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  useEffect(() => {
    if (!socket || !user) return;
    const onUpdated = (b: Booking) => {
      if (b.passengerId !== user.id) return;
      setBookingsList((prev) => {
        const idx = prev.findIndex((x) => x.id === b.id);
        if (idx === -1) return [b, ...prev];
        const next = [...prev];
        next[idx] = b;
        return next;
      });
      if (['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip'].includes(b.status)) {
        setActiveBooking(b);
      } else {
        setActiveBooking((cur) => (cur && cur.id === b.id ? b : cur));
      }
    };
    socket.on('booking:created', onUpdated);
    socket.on('booking:updated', onUpdated);
    return () => {
      socket.off('booking:created', onUpdated);
      socket.off('booking:updated', onUpdated);
    };
  }, [socket, user]);

  // Fetch server-authoritative fare estimate when route / service / promo changes
  const pickupLat = pickupCoords?.lat;
  const pickupLng = pickupCoords?.lng;
  const dropoffLat = dropoffCoords?.lat;
  const dropoffLng = dropoffCoords?.lng;

  useEffect(() => {
    if (pickupLat == null || pickupLng == null || dropoffLat == null || dropoffLng == null) {
      setEstimate(null);
      return;
    }
    let cancelled = false;
    setEstimating(true);
    fetch('/api/fare/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceType,
        pickupLat,
        pickupLng,
        dropoffLat,
        dropoffLng,
        distanceKm: routeMetrics?.distanceKm,
        durationMin: routeMetrics?.durationMin,
        promoCode: promoCode.trim() || undefined,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d.estimate) setEstimate(d.estimate);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setEstimating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serviceType, pickupLat, pickupLng, dropoffLat, dropoffLng, routeMetrics?.distanceKm, routeMetrics?.durationMin, promoCode]);

  const activeConfig = fareConfigs.find((c) => c.serviceType === serviceType);

  function handleSwitchKind(nextKind: 'ride' | 'delivery') {
    setKind(nextKind);
    setServiceType(nextKind === 'ride' ? 'ride' : 'parcel');
  }

  function handleUseMyGps() {
    if (!navigator.geolocation) {
      onToast('GPS is not supported in this browser.', 'err');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setPickupCoords(coords);
        setPickupAddress(`Current GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`);
        setPinTarget('dropoff');
        onToast('Pickup set to your current GPS location.');
      },
      () => {
        onToast('Location access denied. Tap directly on the map instead.', 'err');
      },
    );
  }

  function handleMapClick(pos: LatLngLiteral) {
    const label = `${municipality} Pin (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`;
    if (pinTarget === 'pickup') {
      setPickupCoords(pos);
      setPickupAddress(label);
      setPinTarget('dropoff');
    } else {
      setDropoffCoords(pos);
      setDropoffAddress(label);
    }
    setRouteMetrics(null);
  }

  async function handleConfirmBooking() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!pickupCoords || !dropoffCoords) {
      onToast('Please set both pickup and destination on the map.', 'err');
      return;
    }
    if (kind === 'delivery' && (!recipientName.trim() || !recipientPhone.trim())) {
      onToast('Enter recipient name and mobile number for delivery.', 'err');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          serviceType,
          municipality,
          pickupAddress: pickupAddress.trim() || `Pickup (${pickupCoords.lat.toFixed(4)}, ${pickupCoords.lng.toFixed(4)})`,
          pickupLat: pickupCoords.lat,
          pickupLng: pickupCoords.lng,
          dropoffAddress: dropoffAddress.trim() || `Dropoff (${dropoffCoords.lat.toFixed(4)}, ${dropoffCoords.lng.toFixed(4)})`,
          dropoffLat: dropoffCoords.lat,
          dropoffLng: dropoffCoords.lng,
          distanceKm: routeMetrics?.distanceKm,
          durationMin: routeMetrics?.durationMin,
          paymentMethod,
          promoCode: promoCode.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          recipientPhone: recipientPhone.trim() || undefined,
          deliveryInstructions: deliveryInstructions.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Could not place booking.', 'err');
        return;
      }
      setActiveBooking(data.booking);
      socket?.emit('booking:join', data.booking.id);
      await loadBookings();
      onToast(`Booking ${data.booking.bookingCode} placed. Finding nearby riders.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Booking failed.', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelActive() {
    if (!activeBooking) return;
    const res = await authFetch(`/api/bookings/${activeBooking.id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Cancelled by passenger' }),
    });
    const data = await res.json();
    if (res.ok) {
      setActiveBooking(null);
      await loadBookings();
      onToast('Booking cancelled.');
    } else {
      onToast(data.error || 'Could not cancel.', 'err');
    }
  }

  async function handleTriggerSos() {
    if (!activeBooking) return;
    const res = await authFetch(`/api/bookings/${activeBooking.id}/sos`, { method: 'POST' });
    setSosModal(false);
    if (res.ok) {
      onToast('SOS emergency alert sent to Midsayap Pasada operations.', 'err');
      await loadBookings();
    } else {
      onToast('Unable to trigger SOS alert.', 'err');
    }
  }

  async function handleShareTrip(token: string) {
    const url = `${window.location.origin}/?share=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Live trip share link copied to clipboard.');
    } catch {
      onToast(url);
    }
  }

  async function handleSubmitRating(bookingId: number) {
    const res = await authFetch(`/api/bookings/${bookingId}/rate`, {
      method: 'POST',
      body: JSON.stringify({ rating: ratingValue, review: ratingReview.trim(), by: 'passenger' }),
    });
    if (res.ok) {
      setRatedId(bookingId);
      setActiveBooking(null);
      await loadBookings();
      onToast('Thank you for rating your rider.');
    }
  }

  async function handleWalletTopup(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return onRequireAuth();
    const res = await authFetch('/api/me/wallet/topup', {
      method: 'POST',
      body: JSON.stringify({ amount: Number(topupAmount), method: topupMethod }),
    });
    const data = await res.json();
    if (res.ok) {
      await onRefreshMe();
      onToast(`Wallet topped up via ${topupMethod.toUpperCase()} (${data.referenceCode}).`);
    } else {
      onToast(data.error || 'Top-up failed.', 'err');
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return onRequireAuth();
    const res = await authFetch('/api/me/profile', {
      method: 'PUT',
      body: JSON.stringify({
        fullName: profileName.trim(),
        phone: profilePhone.trim(),
        emergencyContactName: emName.trim(),
        emergencyContactPhone: emPhone.trim(),
      }),
    });
    if (res.ok) {
      await onRefreshMe();
      onToast('Profile saved.');
    } else {
      onToast('Could not save profile.', 'err');
    }
  }

  async function handleSendOtp() {
    if (!profilePhone.trim()) return onToast('Enter a mobile number first.', 'err');
    const res = await authFetch('/api/me/phone/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phone: profilePhone.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setOtpSentInfo({ devCode: data.devCode, message: data.message });
      onToast(data.smsLive ? 'OTP sent to your mobile.' : 'Sandbox OTP generated.');
    } else {
      onToast(data.error || 'OTP failed.', 'err');
    }
  }

  async function handleVerifyOtp() {
    const res = await authFetch('/api/me/phone/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ code: otpInput.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setOtpSentInfo(null);
      setOtpInput('');
      await onRefreshMe();
      onToast('Mobile number verified.');
    } else {
      onToast(data.error || 'Invalid code.', 'err');
    }
  }

  async function handleAddSavedAddress(e: React.FormEvent) {
    e.preventDefault();
    if (!newAddrLabel.trim() || !newAddrText.trim()) return;
    const coords = pickupCoords || MIDSAYAP_CENTER;
    const res = await authFetch('/api/me/addresses', {
      method: 'POST',
      body: JSON.stringify({
        label: newAddrLabel.trim(),
        address: newAddrText.trim(),
        lat: coords.lat,
        lng: coords.lng,
      }),
    });
    if (res.ok) {
      setNewAddrLabel('');
      setNewAddrText('');
      await onRefreshMe();
      onToast('Address saved.');
    }
  }

  async function handleSubmitSupport(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return onRequireAuth();
    const res = await authFetch('/api/complaints', {
      method: 'POST',
      body: JSON.stringify({
        category: supportCategory,
        subject: supportSubject.trim(),
        description: supportDesc.trim(),
        bookingId: activeBooking?.id,
      }),
    });
    if (res.ok) {
      setSupportSubject('');
      setSupportDesc('');
      onToast('Support report submitted. Our team will review it shortly.');
    } else {
      onToast('Please complete all support fields.', 'err');
    }
  }

  const activeRiderLocation = activeBooking?.rider
    ? { lat: activeBooking.rider.currentLat, lng: activeBooking.rider.currentLng }
    : null;

  const selectedMuni = municipalities.find((m) => m.name === municipality);
  const mapCenter = selectedMuni
    ? { lat: selectedMuni.centerLat, lng: selectedMuni.centerLng }
    : MIDSAYAP_CENTER;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pasada-enter">
      {/* Workspace sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'book', label: 'Book Ride', icon: Bike },
              { id: 'history', label: 'History', icon: History },
              { id: 'wallet', label: 'Wallet', icon: Wallet },
              { id: 'profile', label: 'Profile', icon: UserIcon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-neutral-950 text-white shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs text-neutral-600">
          <span className="tabular-nums font-medium">
            {availableRiders.filter((r) => !r.isOnTrip).length} riders nearby
          </span>
          <span aria-hidden="true">·</span>
          <select
            value={municipality}
            onChange={(e) => setMunicipality(e.target.value)}
            aria-label="Select municipality"
            className="bg-transparent font-semibold text-neutral-950 outline-none cursor-pointer"
          >
            {municipalities
              .filter((m) => m.isActive)
              .map((m) => (
                <option key={m.id} value={m.name}>
                  {m.name}, {m.province}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* BOOK TAB */}
      {tab === 'book' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Booking Form or Live Trip Card */}
          <div className="lg:col-span-5 space-y-5">
            {activeBooking ? (
              <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-neutral-500">
                      {activeBooking.bookingCode} · {SERVICE_LABELS[activeBooking.serviceType]}
                    </p>
                    <h2 className="font-display text-2xl font-bold text-neutral-950 mt-1">
                      {BOOKING_STATUS_LABELS[activeBooking.status]}
                    </h2>
                  </div>
                  <p className="font-mono text-lg font-semibold text-neutral-950 tabular-nums">
                    {formatPHP(activeBooking.totalFare)}
                  </p>
                </div>

                {/* Progress Bar */}
                <div className="flex items-center gap-1">
                  {PROGRESS_ORDER.map((step, i) => {
                    const currentIdx = PROGRESS_ORDER.indexOf(activeBooking.status);
                    const done = i <= currentIdx;
                    return (
                      <div
                        key={step}
                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                          done ? 'bg-yellow-400' : 'bg-neutral-200'
                        }`}
                      />
                    );
                  })}
                </div>

                {/* Assigned Rider Details */}
                {activeBooking.rider ? (
                  <div className="flex items-center gap-4 py-4 border-y border-neutral-100">
                    <div className="w-14 h-14 rounded-full overflow-hidden bg-neutral-200 shrink-0">
                      {activeBooking.rider.avatarUrl ? (
                        <img
                          src={activeBooking.rider.avatarUrl}
                          alt={activeBooking.rider.fullName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-neutral-950 text-yellow-400">
                          <Bike className="w-6 h-6" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-bold text-neutral-950 truncate">
                        {activeBooking.rider.fullName}
                      </p>
                      <p className="text-sm text-neutral-600 truncate">
                        {activeBooking.rider.motorcycleBrand} {activeBooking.rider.motorcycleModel} · {activeBooking.rider.motorcycleColor}
                      </p>
                      <p className="font-mono text-xs text-neutral-500 mt-0.5 tabular-nums">
                        {activeBooking.rider.plateNumber} · ★ {activeBooking.rider.ratingAvg.toFixed(1)} · ~{activeBooking.durationMin} min ETA
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="py-5 border-y border-neutral-100 text-center space-y-1.5">
                    <p className="font-medium text-neutral-950 text-sm">
                      Broadcasted to approved riders in {activeBooking.municipality}
                    </p>
                    <p className="text-xs text-neutral-500">
                      The first available rider to accept will be assigned automatically.
                    </p>
                  </div>
                )}

                {/* Route Summary */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-start gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 border border-neutral-950 mt-1.5 shrink-0" />
                    <span className="text-neutral-800">{activeBooking.pickupAddress}</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-neutral-950 mt-1.5 shrink-0" />
                    <span className="text-neutral-800">{activeBooking.dropoffAddress}</span>
                  </div>
                  {activeBooking.kind === 'delivery' && activeBooking.recipientName && (
                    <p className="text-xs text-neutral-500 pt-1">
                      Recipient: {activeBooking.recipientName} · {activeBooking.recipientPhone}
                    </p>
                  )}
                </div>

                {/* Actions */}
                {activeBooking.status === 'completed' && ratedId !== activeBooking.id ? (
                  <div className="bg-neutral-50 rounded-xl p-4 space-y-3 border border-neutral-200">
                    <p className="font-display font-bold text-neutral-950 text-sm flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Trip Completed — Rate Your Rider
                    </p>
                    {activeBooking.proofOfDeliveryNote && (
                      <p className="text-xs text-neutral-600">
                        Proof of delivery: {activeBooking.proofOfDeliveryNote}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRatingValue(n)}
                          aria-label={`Rate ${n} stars`}
                          className="p-1"
                        >
                          <Star
                            className={`w-6 h-6 ${
                              n <= ratingValue ? 'fill-yellow-400 text-yellow-500' : 'text-neutral-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={ratingReview}
                      onChange={(e) => setRatingReview(e.target.value)}
                      placeholder="Optional feedback..."
                      className="w-full min-h-[42px] px-3 rounded-lg border border-neutral-200 bg-white text-sm outline-none focus:border-neutral-950"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSubmitRating(activeBooking.id)}
                        className="flex-1 min-h-[44px] rounded-xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800"
                      >
                        Submit Rating
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveBooking(null)}
                        className="min-h-[44px] px-4 rounded-xl border border-neutral-300 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setChatOpen(true)}
                        className="min-h-[44px] rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-900 inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-4 h-4" />
                        Chat
                      </button>
                      <a
                        href={`tel:${activeBooking.rider ? '09171234501' : ''}`}
                        onClick={(e) => {
                          if (!activeBooking.rider) {
                            e.preventDefault();
                            onToast('Rider phone becomes available after assignment.', 'err');
                          }
                        }}
                        className="min-h-[44px] rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-900 inline-flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-4 h-4" />
                        Call
                      </a>
                      <button
                        type="button"
                        onClick={() => handleShareTrip(activeBooking.shareToken)}
                        className="min-h-[44px] rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-900 inline-flex items-center justify-center gap-1.5"
                      >
                        <Share2 className="w-4 h-4" />
                        Share
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSosModal(true)}
                        className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ShieldAlert className="w-4 h-4" />
                        SOS Emergency
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelActive}
                        className="min-h-[44px] rounded-xl border border-neutral-300 hover:bg-neutral-100 text-xs font-semibold text-neutral-700"
                      >
                        Cancel Booking
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
                {/* Mode Toggle: Ride vs Delivery */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleSwitchKind('ride')}
                    className={`min-h-[42px] rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      kind === 'ride'
                        ? 'bg-yellow-400 text-neutral-950 shadow-sm'
                        : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    Moto Ride
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchKind('delivery')}
                    className={`min-h-[42px] rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      kind === 'delivery'
                        ? 'bg-yellow-400 text-neutral-950 shadow-sm'
                        : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    <Package className="w-4 h-4" />
                    Delivery
                  </button>
                </div>

                {/* Delivery Service Subtype */}
                {kind === 'delivery' && (
                  <div className="flex flex-wrap gap-1.5">
                    {DELIVERY_SERVICES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setServiceType(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          serviceType === st
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                        }`}
                      >
                        {SERVICE_LABELS[st]}
                      </button>
                    ))}
                  </div>
                )}

                {/* Pickup & Destination */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-neutral-500">
                      Tap map to set:{' '}
                      <strong className="text-neutral-950">
                        {pinTarget === 'pickup' ? 'Pickup' : 'Destination'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={handleUseMyGps}
                      className="text-xs font-semibold text-neutral-950 hover:underline inline-flex items-center gap-1"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      Use GPS
                    </button>
                  </div>

                  <PlaceSearchInput
                    label="Pickup location"
                    value={pickupAddress}
                    placeholder="Search street or tap on map"
                    active={pinTarget === 'pickup'}
                    onFocus={() => setPinTarget('pickup')}
                    onChangeText={setPickupAddress}
                    onSelectPlace={(addr, coords) => {
                      setPickupAddress(addr);
                      setPickupCoords(coords);
                      setRouteMetrics(null);
                      setPinTarget('dropoff');
                    }}
                  />

                  <PlaceSearchInput
                    label="Destination"
                    value={dropoffAddress}
                    placeholder="Where are you heading?"
                    active={pinTarget === 'dropoff'}
                    onFocus={() => setPinTarget('dropoff')}
                    onChangeText={setDropoffAddress}
                    onSelectPlace={(addr, coords) => {
                      setDropoffAddress(addr);
                      setDropoffCoords(coords);
                      setRouteMetrics(null);
                    }}
                  />

                  {savedAddresses.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {savedAddresses.map((sa) => (
                        <button
                          key={sa.id}
                          type="button"
                          onClick={() => {
                            if (pinTarget === 'pickup') {
                              setPickupAddress(sa.address);
                              setPickupCoords({ lat: sa.lat, lng: sa.lng });
                              setPinTarget('dropoff');
                            } else {
                              setDropoffAddress(sa.address);
                              setDropoffCoords({ lat: sa.lat, lng: sa.lng });
                            }
                            setRouteMetrics(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-medium text-neutral-800 whitespace-nowrap shrink-0"
                        >
                          {sa.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Delivery Recipient Fields */}
                {kind === 'delivery' && (
                  <div className="space-y-3 pt-3 border-t border-neutral-100">
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        placeholder="Recipient name"
                        className="min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                      />
                      <input
                        type="tel"
                        value={recipientPhone}
                        onChange={(e) => setRecipientPhone(e.target.value)}
                        placeholder="09XX XXX XXXX"
                        className="min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                      />
                    </div>
                    <input
                      type="text"
                      value={deliveryInstructions}
                      onChange={(e) => setDeliveryInstructions(e.target.value)}
                      placeholder="Item details or gate instructions (optional)"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                    />
                  </div>
                )}

                {/* Payment & Promo */}
                <div className="space-y-3 pt-3 border-t border-neutral-100">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'cash', label: 'Cash' },
                        { id: 'gcash', label: 'GCash' },
                        { id: 'maya', label: 'Maya' },
                        { id: 'wallet', label: 'Wallet' },
                      ] as const
                    ).map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id)}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold border transition-colors ${
                          paymentMethod === pm.id
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="Promo code (e.g. PASADA20)"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm font-mono uppercase placeholder:font-sans placeholder:normal-case outline-none focus:border-neutral-950"
                  />
                </div>

                {/* Fare Breakdown */}
                <div className="bg-neutral-50 rounded-xl p-4 space-y-2 border border-neutral-200">
                  {estimate ? (
                    <>
                      <div className="flex items-center justify-between text-xs text-neutral-600 tabular-nums">
                        <span>
                          {estimate.distanceKm.toFixed(1)} km · ~{estimate.durationMin} min
                        </span>
                        <span>
                          {estimate.isPeakActive ? `Peak ${estimate.peakMultiplier}x active` : 'Standard rate'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-neutral-600 tabular-nums">
                        <span>Base {formatPHP(estimate.baseFare)} + Distance {formatPHP(estimate.distanceFare)} + Fee {formatPHP(estimate.bookingFee)}</span>
                      </div>
                      {estimate.discountAmount > 0 && (
                        <div className="flex items-center justify-between text-xs text-emerald-700 font-medium tabular-nums">
                          <span>Promo {estimate.promoApplied}</span>
                          <span>−{formatPHP(estimate.discountAmount)}</span>
                        </div>
                      )}
                      {estimate.promoError && (
                        <p className="text-xs text-red-600">{estimate.promoError}</p>
                      )}
                      <div className="flex items-baseline justify-between pt-2 border-t border-neutral-200">
                        <span className="text-sm font-semibold text-neutral-950">Estimated fare</span>
                        <span className="font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                          {formatPHP(estimate.totalFare)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between text-sm text-neutral-500">
                      <span>{estimating ? 'Calculating fare...' : 'Select destination to see fare'}</span>
                      {activeConfig && (
                        <span className="font-mono text-xs tabular-nums">
                          From {formatPHP(activeConfig.minimumFare)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleConfirmBooking}
                  disabled={submitting || !dropoffCoords}
                  className="w-full min-h-[50px] rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-neutral-950 font-display font-bold text-base transition-colors"
                >
                  {submitting
                    ? 'Sending to nearby riders...'
                    : kind === 'ride'
                      ? 'Book Motorcycle Ride'
                      : `Confirm ${SERVICE_LABELS[serviceType]}`}
                </button>
              </div>
            )}

            {/* Quiet Active Promotions Strip */}
            {!activeBooking && promos.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-xs font-semibold text-neutral-500">Available promos</p>
                <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl bg-white overflow-hidden">
                  {promos.slice(0, 3).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPromoCode(p.code);
                        onToast(`Promo ${p.code} applied to estimate.`);
                      }}
                      className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-neutral-950">{p.code}</p>
                        <p className="text-xs text-neutral-600 truncate">{p.description}</p>
                      </div>
                      <span className="text-xs font-semibold text-neutral-900 shrink-0">Apply</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Interactive Google Map */}
          <div className="lg:col-span-7">
            <PasadaMap
              center={mapCenter}
              pickup={
                activeBooking
                  ? { lat: activeBooking.pickupLat, lng: activeBooking.pickupLng }
                  : pickupCoords
              }
              dropoff={
                activeBooking
                  ? { lat: activeBooking.dropoffLat, lng: activeBooking.dropoffLng }
                  : dropoffCoords
              }
              riders={activeBooking ? [] : availableRiders}
              activeRiderPos={activeRiderLocation}
              onMapClick={activeBooking ? undefined : handleMapClick}
              onRouteComputed={(distanceKm, durationMin) => setRouteMetrics({ distanceKm, durationMin })}
              selectionHint={
                activeBooking
                  ? activeBooking.rider
                    ? `Live tracking · ${activeBooking.rider.fullName}`
                    : 'Waiting for a nearby rider to accept'
                  : `Tap the map to pin ${pinTarget === 'pickup' ? 'pickup' : 'destination'}`
              }
            />
          </div>
        </div>
      )}

      {/* HISTORY TAB */}
      {tab === 'history' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-neutral-200">
            <h2 className="font-display text-lg font-bold text-neutral-950">Booking History</h2>
            <p className="text-xs text-neutral-500 mt-0.5">All your rides and deliveries across Midsayap</p>
          </div>
          {!user ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-neutral-600">Sign in to view your completed trips and receipts.</p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[42px] px-5 rounded-xl bg-yellow-400 text-neutral-950 font-semibold text-sm"
              >
                Sign In
              </button>
            </div>
          ) : bookingsList.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Clock className="w-8 h-8 text-neutral-300 mx-auto" />
              <p className="text-sm font-medium text-neutral-800">No bookings yet</p>
              <p className="text-xs text-neutral-500">Your rides and deliveries will appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {bookingsList.map((b) => (
                <div key={b.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50">
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs text-neutral-500 font-mono">
                      {b.bookingCode} · {SERVICE_LABELS[b.serviceType]} · {BOOKING_STATUS_LABELS[b.status]}
                    </p>
                    <p className="text-sm font-medium text-neutral-950 truncate">
                      {b.pickupAddress} → {b.dropoffAddress}
                    </p>
                    <p className="text-xs text-neutral-500 tabular-nums">
                      {new Date(b.createdAt).toLocaleString('en-PH')} · {b.paymentMethod.toUpperCase()} · {b.distanceKm.toFixed(1)} km
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-mono text-base font-semibold text-neutral-950 tabular-nums">
                      {formatPHP(b.totalFare)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleShareTrip(b.shareToken)}
                      aria-label="Copy receipt link"
                      className="text-neutral-500 hover:text-neutral-950 p-2"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* WALLET TAB */}
      {tab === 'wallet' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-neutral-950 text-white rounded-2xl p-6 space-y-3">
              <p className="text-xs text-neutral-400">Pasada Wallet Balance</p>
              <p className="font-mono text-4xl font-semibold text-yellow-400 tabular-nums">
                {formatPHP(user?.walletBalance || 0)}
              </p>
              <p className="text-xs text-neutral-400">
                Use wallet balance for instant cashless rides and parcel deliveries.
              </p>
            </div>

            <form onSubmit={handleWalletTopup} className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-950">Top Up Wallet</h3>
              <div className="grid grid-cols-2 gap-2">
                {(['gcash', 'maya'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTopupMethod(m)}
                    className={`min-h-[42px] rounded-xl text-sm font-semibold border ${
                      topupMethod === m
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'border-neutral-200 text-neutral-700 hover:border-neutral-400'
                    }`}
                  >
                    {m === 'gcash' ? 'GCash' : 'Maya'}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {['100', '200', '500', '1000'].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTopupAmount(amt)}
                    className={`flex-1 py-2 rounded-lg text-xs font-mono font-semibold border ${
                      topupAmount === amt
                        ? 'bg-yellow-400 text-neutral-950 border-yellow-400'
                        : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    ₱{amt}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={50}
                max={10000}
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                className="w-full min-h-[44px] px-4 rounded-xl border border-neutral-200 font-mono text-sm outline-none focus:border-neutral-950"
              />
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-semibold text-sm"
              >
                Add {formatPHP(Number(topupAmount || 0))} via {topupMethod.toUpperCase()}
              </button>
              <p className="text-[11px] text-neutral-500">
                Sandbox payment architecture active. Configure PayMongo/Xendit keys in environment secrets for live GCash/Maya settlement.
              </p>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-neutral-200">
              <h3 className="font-display text-base font-bold text-neutral-950">Wallet & Payment Transactions</h3>
            </div>
            {transactions.length === 0 ? (
              <p className="p-8 text-center text-sm text-neutral-500">No transactions yet.</p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {transactions.map((tx) => (
                  <div key={tx.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-950 truncate">{tx.notes || tx.type}</p>
                      <p className="text-xs font-mono text-neutral-500">
                        {tx.referenceCode} · {tx.method.toUpperCase()} · {new Date(tx.createdAt).toLocaleDateString('en-PH')}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-neutral-950 tabular-nums shrink-0">
                      {formatPHP(tx.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PROFILE & SUPPORT TAB */}
      {tab === 'profile' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="space-y-6">
            <form onSubmit={handleSaveProfile} className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-950">Account & Emergency Contact</h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">Full name</label>
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    Mobile number {user?.phoneVerified ? '· Verified' : '· Unverified'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="09XX XXX XXXX"
                      className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                    />
                    <button
                      type="button"
                      onClick={handleSendOtp}
                      className="min-h-[42px] px-4 rounded-xl border border-neutral-300 text-xs font-semibold hover:bg-neutral-50 whitespace-nowrap"
                    >
                      Send OTP
                    </button>
                  </div>
                </div>

                {otpSentInfo && (
                  <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-3 space-y-2">
                    <p className="text-xs text-neutral-600">
                      {otpSentInfo.message}
                      {otpSentInfo.devCode ? ` Code: ${otpSentInfo.devCode}` : ''}
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="6-digit OTP"
                        className="flex-1 min-h-[40px] px-3 rounded-lg border border-neutral-200 font-mono text-sm bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyOtp}
                        className="min-h-[40px] px-4 rounded-lg bg-neutral-950 text-white text-xs font-semibold"
                      >
                        Verify
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-neutral-100">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">Emergency contact</label>
                    <input
                      type="text"
                      value={emName}
                      onChange={(e) => setEmName(e.target.value)}
                      placeholder="Full name"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">Emergency mobile</label>
                    <input
                      type="tel"
                      value={emPhone}
                      onChange={(e) => setEmPhone(e.target.value)}
                      placeholder="09XX XXX XXXX"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                    />
                  </div>
                </div>
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800"
              >
                Save Profile
              </button>
            </form>

            <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-950">Saved Addresses</h3>
              <form onSubmit={handleAddSavedAddress} className="grid sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newAddrLabel}
                  onChange={(e) => setNewAddrLabel(e.target.value)}
                  placeholder="Label (Home)"
                  className="min-h-[40px] px-3 rounded-xl border border-neutral-200 text-sm"
                />
                <input
                  type="text"
                  value={newAddrText}
                  onChange={(e) => setNewAddrText(e.target.value)}
                  placeholder="Address details"
                  className="min-h-[40px] px-3 rounded-xl border border-neutral-200 text-sm sm:col-span-2"
                />
                <button
                  type="submit"
                  className="min-h-[40px] rounded-xl bg-yellow-400 text-neutral-950 text-xs font-semibold inline-flex items-center justify-center gap-1 sm:col-span-3"
                >
                  <Plus className="w-4 h-4" />
                  Save Current Pickup Pin
                </button>
              </form>
              <div className="divide-y divide-neutral-100">
                {savedAddresses.map((a) => (
                  <div key={a.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-neutral-950">{a.label}</p>
                      <p className="text-xs text-neutral-500 truncate">{a.address}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await authFetch(`/api/me/addresses/${a.id}`, { method: 'DELETE' });
                        await onRefreshMe();
                      }}
                      aria-label="Delete saved address"
                      className="text-neutral-400 hover:text-red-600 p-2"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmitSupport} className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 h-fit">
            <h3 className="font-display text-base font-bold text-neutral-950">Customer Support & Report Issue</h3>
            <p className="text-xs text-neutral-500">
              Submit a fare dispute, safety concern, delivery issue, or general feedback directly to Midsayap Pasada operations.
            </p>
            <select
              value={supportCategory}
              onChange={(e) => setSupportCategory(e.target.value as typeof supportCategory)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm bg-white"
            >
              <option value="app_support">General Support</option>
              <option value="fare_dispute">Fare Dispute</option>
              <option value="delivery_issue">Delivery Issue</option>
              <option value="rider_conduct">Report Rider Conduct</option>
              <option value="safety">Safety Concern</option>
            </select>
            <input
              type="text"
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
              placeholder="Subject"
              required
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm"
            />
            <textarea
              rows={4}
              value={supportDesc}
              onChange={(e) => setSupportDesc(e.target.value)}
              placeholder="Describe what happened..."
              required
              className="w-full p-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-neutral-950 text-white text-sm font-semibold hover:bg-neutral-800"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}

      {/* Chat Drawer */}
      {chatOpen && activeBooking && user && (
        <ChatDrawer
          bookingId={activeBooking.id}
          bookingCode={activeBooking.bookingCode}
          currentUserId={user.id}
          socket={socket}
          onClose={() => setChatOpen(false)}
        />
      )}

      {/* SOS Confirmation Modal */}
      {sosModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-red-600">
                <AlertTriangle className="w-6 h-6" />
                <h3 className="font-display text-lg font-bold text-neutral-950">Emergency SOS</h3>
              </div>
              <button type="button" onClick={() => setSosModal(false)} aria-label="Close SOS modal">
                <X className="w-5 h-5 text-neutral-500" />
              </button>
            </div>
            <p className="text-sm text-neutral-600 leading-relaxed">
              This will immediately alert the Midsayap Pasada operations dashboard with your live trip details and emergency contact ({user?.emergencyContactName || 'not yet set'}).
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleTriggerSos}
                className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-sm"
              >
                Send SOS Alert
              </button>
              <button
                type="button"
                onClick={() => setSosModal(false)}
                className="min-h-[46px] px-4 rounded-xl border border-neutral-300 text-sm font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
