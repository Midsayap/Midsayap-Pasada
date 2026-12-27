import { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  MapPin,
  MessageSquare,
  Navigation,
  Power,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { authFetch } from '../lib/firebase.ts';
import {
  BOOKING_STATUS_LABELS,
  formatPHP,
  MIDSAYAP_CENTER,
  SERVICE_LABELS,
  type Booking,
  type LatLngLiteral,
  type Municipality,
  type RiderProfile,
  type Transaction,
  type UserProfile,
  type WithdrawalRequest,
} from '../shared/types.ts';
import { ChatDrawer } from './ChatDrawer.tsx';
import { PasadaMap } from './PasadaMap.tsx';

interface RiderEarnings {
  today: number;
  weekly: number;
  monthly: number;
  gross: number;
  commission: number;
  totalCompleted: number;
  history: Booking[];
}

interface RiderAppProps {
  user: UserProfile | null;
  municipalities: Municipality[];
  socket: Socket | null;
  onRequireAuth: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function RiderApp({ user, municipalities, socket, onRequireAuth, onToast }: RiderAppProps) {
  const [subTab, setSubTab] = useState<'dispatch' | 'earnings' | 'profile'>('dispatch');
  const [loading, setLoading] = useState(false);
  const [rider, setRider] = useState<RiderProfile | null>(null);
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [incoming, setIncoming] = useState<Booking[]>([]);
  const [earnings, setEarnings] = useState<RiderEarnings | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [txHistory, setTxHistory] = useState<Transaction[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [podNote, setPodNote] = useState('');

  // Withdrawal form
  const [wdAmount, setWdAmount] = useState('200');
  const [wdMethod, setWdMethod] = useState<'gcash' | 'maya' | 'bank'>('gcash');
  const [wdAccName, setWdAccName] = useState('');
  const [wdAccNum, setWdAccNum] = useState('');

  // Registration form
  const [form, setForm] = useState({
    fullName: user?.fullName || '',
    phone: user?.phone || '',
    email: user?.email || '',
    completeAddress: '',
    govIdNumber: '',
    licenseNumber: '',
    orCrNumber: '',
    insurancePolicy: '',
    motorcycleBrand: '',
    motorcycleModel: '',
    motorcycleColor: '',
    plateNumber: '',
    municipality: 'Midsayap',
  });

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      fullName: prev.fullName || user?.fullName || '',
      phone: prev.phone || user?.phone || '',
      email: prev.email || user?.email || '',
    }));
  }, [user]);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/rider/dashboard');
      const data = await res.json();
      if (res.ok) {
        setRider(data.rider);
        setActiveBooking(data.activeBooking);
        setIncoming(data.incoming || []);
        setEarnings(data.earnings);
        setWithdrawals(data.withdrawals || []);
        setTxHistory(data.transactions || []);
        if (data.rider) {
          setWdAccName(data.rider.fullName);
          setWdAccNum(data.rider.phone);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!socket || !user) return;
    const refresh = () => loadDashboard();
    socket.on('booking:created', refresh);
    socket.on('booking:updated', refresh);
    return () => {
      socket.off('booking:created', refresh);
      socket.off('booking:updated', refresh);
    };
  }, [socket, user, loadDashboard]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return onRequireAuth();
    const res = await authFetch('/api/rider/register', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      setRider(data.rider);
      onToast('Rider application submitted for administrator verification.');
      await loadDashboard();
    } else {
      onToast(data.error || 'Could not submit application.', 'err');
    }
  }

  async function handleToggleOnline() {
    if (!rider) return;
    const next = !rider.isOnline;
    const payload: { isOnline: boolean; lat?: number; lng?: number } = { isOnline: next };
    const applyToggle = async (body: typeof payload) => {
      const res = await authFetch('/api/rider/status', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok) {
        setRider(data.rider);
        onToast(next ? 'You are now online and visible to passengers.' : 'You are now offline.');
        await loadDashboard();
      } else {
        onToast(data.error || 'Status update failed.', 'err');
      }
    };

    if (next && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => applyToggle({ isOnline: true, lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => applyToggle(payload),
        { timeout: 3500 },
      );
    } else {
      await applyToggle(payload);
    }
  }

  async function handleAccept(bookingId: number) {
    const res = await authFetch(`/api/rider/bookings/${bookingId}/accept`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      socket?.emit('booking:join', bookingId);
      onToast(`Accepted booking ${data.booking.bookingCode}.`);
      await loadDashboard();
    } else {
      onToast(data.error || 'Booking already taken.', 'err');
      await loadDashboard();
    }
  }

  async function handleReject(bookingId: number) {
    await authFetch(`/api/rider/bookings/${bookingId}/reject`, { method: 'POST' });
    await loadDashboard();
  }

  async function handleStepStatus(status: 'en_route_pickup' | 'arrived_pickup' | 'in_trip' | 'completed') {
    if (!activeBooking) return;
    const res = await authFetch(`/api/rider/bookings/${activeBooking.id}/status`, {
      method: 'POST',
      body: JSON.stringify({
        status,
        proofOfDeliveryNote: status === 'completed' ? podNote.trim() : undefined,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setPodNote('');
      onToast(`Status updated to ${BOOKING_STATUS_LABELS[status]}.`);
      await loadDashboard();
    } else {
      onToast(data.error || 'Could not update status.', 'err');
    }
  }

  async function handleUpdateMapLocation(pos: LatLngLiteral) {
    if (!rider) return;
    await authFetch('/api/rider/location', {
      method: 'POST',
      body: JSON.stringify(pos),
    });
    setRider({ ...rider, currentLat: pos.lat, currentLng: pos.lng });
    onToast('Rider GPS position updated.');
  }

  async function handleWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/rider/withdrawals', {
      method: 'POST',
      body: JSON.stringify({
        amount: Number(wdAmount),
        payoutMethod: wdMethod,
        accountName: wdAccName.trim(),
        accountNumber: wdAccNum.trim(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onToast('Withdrawal request submitted for admin approval.');
      await loadDashboard();
    } else {
      onToast(data.error || 'Withdrawal failed.', 'err');
    }
  }

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-neutral-950 text-yellow-400 flex items-center justify-center mx-auto">
          <Bike className="w-7 h-7" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-neutral-950 tracking-tight">
          Drive & Earn with Midsayap Pasada
        </h1>
        <p className="text-neutral-600 max-w-lg mx-auto">
          Sign in to apply as a verified motorcycle rider, submit your license and OR/CR documents, accept live ride and delivery bookings, and manage your earnings.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[48px] px-7 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-display font-bold text-sm"
        >
          Sign In to Continue
        </button>
      </div>
    );
  }

  if (loading && !rider) {
    return (
      <div className="max-w-[1440px] mx-auto px-6 py-12 text-sm text-neutral-500">
        Loading rider dashboard...
      </div>
    );
  }

  // Rider Registration Form (when no rider profile yet, or rejected)
  if (!rider || rider.verificationStatus === 'rejected') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6 pasada-enter">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight">
            Rider Partner Registration
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            All rider applications undergo administrator document verification before activation.
          </p>
        </div>

        {rider?.verificationStatus === 'rejected' && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">
            Previous application rejected: {rider.rejectionReason || 'Please re-check your documents and re-submit.'}
          </div>
        )}

        <form onSubmit={handleRegister} className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { key: 'fullName', label: 'Full name', placeholder: 'Juan Dela Cruz' },
              { key: 'phone', label: 'Mobile number', placeholder: '09XX XXX XXXX' },
              { key: 'email', label: 'Email address', placeholder: 'name@email.com', type: 'email' },
              { key: 'completeAddress', label: 'Complete address', placeholder: 'Barangay, Midsayap' },
              { key: 'govIdNumber', label: 'Government ID number', placeholder: 'PhilSys / UMID / Postal ID' },
              { key: 'licenseNumber', label: "Driver's license number", placeholder: 'M04-XX-XXXXXX' },
              { key: 'orCrNumber', label: 'Motorcycle OR / CR number', placeholder: 'OR-XXXX / CR-XXXX' },
              { key: 'insurancePolicy', label: 'CTPL / Insurance policy', placeholder: 'CTPL-2026-XXXX' },
              { key: 'motorcycleBrand', label: 'Motorcycle brand', placeholder: 'Honda / Yamaha / Suzuki' },
              { key: 'motorcycleModel', label: 'Motorcycle model', placeholder: 'Click 125i / Mio' },
              { key: 'motorcycleColor', label: 'Motorcycle color', placeholder: 'Matte Black' },
              { key: 'plateNumber', label: 'Plate number', placeholder: 'MC 1234 LA' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-neutral-600 mb-1">{field.label}</label>
                <input
                  type={field.type || 'text'}
                  required
                  value={form[field.key as keyof typeof form]}
                  placeholder={field.placeholder}
                  onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                />
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">Primary Municipality</label>
            <select
              value={form.municipality}
              onChange={(e) => setForm({ ...form, municipality: e.target.value })}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm bg-white"
            >
              {municipalities.map((m) => (
                <option key={m.id} value={m.name}>{m.name}, {m.province}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-display font-bold text-sm"
          >
            Submit Rider Application for Verification
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 pasada-enter">
      {/* Top Status & Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl">
          {(
            [
              { id: 'dispatch', label: 'Dispatch', icon: Navigation },
              { id: 'earnings', label: 'Earnings', icon: DollarSign },
              { id: 'profile', label: 'Documents', icon: ClipboardCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[40px] px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap ${
                  subTab === t.id ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleToggleOnline}
          disabled={rider.verificationStatus !== 'approved'}
          className={`min-h-[44px] px-5 rounded-xl font-display font-bold text-sm inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${
            rider.isOnline
              ? 'bg-neutral-950 text-yellow-400 hover:bg-neutral-800'
              : 'bg-yellow-400 text-neutral-950 hover:bg-yellow-300'
          }`}
        >
          <Power className="w-4 h-4" />
          {rider.isOnline ? 'Online — Go Offline' : 'Go Online'}
        </button>
      </div>

      {/* Verification Banner */}
      {rider.verificationStatus !== 'approved' && (
        <div className="rounded-2xl bg-neutral-950 text-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-yellow-400 mt-0.5 shrink-0" />
            <div>
              <p className="font-display font-bold text-base">
                Verification status: {rider.verificationStatus.toUpperCase()}
              </p>
              <p className="text-xs text-neutral-300 mt-0.5">
                An administrator must review and approve your license, OR/CR, and insurance in the Admin Dashboard before you can go online.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Today's Net Earnings", value: formatPHP(earnings?.today || 0) },
          { label: 'Wallet Balance', value: formatPHP(rider.walletBalance) },
          { label: 'Completed Trips', value: String(rider.completedTrips) },
          { label: 'Rider Rating', value: `★ ${rider.ratingAvg.toFixed(1)}` },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-neutral-200 rounded-2xl p-5">
            <p className="text-xs text-neutral-500">{k.label}</p>
            <p className="font-mono text-2xl font-semibold text-neutral-950 tabular-nums mt-1">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* DISPATCH TAB */}
      {subTab === 'dispatch' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            {activeBooking ? (
              <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-neutral-500">
                      {activeBooking.bookingCode} · {SERVICE_LABELS[activeBooking.serviceType]}
                    </p>
                    <h2 className="font-display text-xl font-bold text-neutral-950 mt-0.5">
                      {BOOKING_STATUS_LABELS[activeBooking.status]}
                    </h2>
                  </div>
                  <p className="font-mono text-lg font-semibold text-neutral-950 tabular-nums">
                    {formatPHP(activeBooking.riderNetEarnings)}
                  </p>
                </div>

                <div className="text-sm space-y-2 border-y border-neutral-100 py-3.5">
                  <p className="font-semibold text-neutral-950">Passenger: {activeBooking.passengerName}</p>
                  <p className="text-neutral-700 flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-yellow-600 mt-0.5 shrink-0" />
                    <span>{activeBooking.pickupAddress}</span>
                  </p>
                  <p className="text-neutral-700 flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-neutral-950 mt-0.5 shrink-0" />
                    <span>{activeBooking.dropoffAddress}</span>
                  </p>
                  {activeBooking.kind === 'delivery' && (
                    <p className="text-xs text-neutral-600 pt-1">
                      Recipient: {activeBooking.recipientName} ({activeBooking.recipientPhone})
                      {activeBooking.deliveryInstructions ? ` · Note: ${activeBooking.deliveryInstructions}` : ''}
                    </p>
                  )}
                </div>

                {activeBooking.status === 'in_trip' && activeBooking.kind === 'delivery' && (
                  <input
                    type="text"
                    value={podNote}
                    onChange={(e) => setPodNote(e.target.value)}
                    placeholder="Proof of delivery note (e.g. Received by Maria)"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm outline-none focus:border-neutral-950"
                  />
                )}

                <div className="space-y-2">
                  {activeBooking.status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => handleStepStatus('en_route_pickup')}
                      className="w-full min-h-[46px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-bold text-sm"
                    >
                      Navigate to Pickup
                    </button>
                  )}
                  {activeBooking.status === 'en_route_pickup' && (
                    <button
                      type="button"
                      onClick={() => handleStepStatus('arrived_pickup')}
                      className="w-full min-h-[46px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-bold text-sm"
                    >
                      Arrived at Pickup
                    </button>
                  )}
                  {activeBooking.status === 'arrived_pickup' && (
                    <button
                      type="button"
                      onClick={() => handleStepStatus('in_trip')}
                      className="w-full min-h-[46px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-bold text-sm"
                    >
                      Start Trip
                    </button>
                  )}
                  {activeBooking.status === 'in_trip' && (
                    <button
                      type="button"
                      onClick={() => handleStepStatus('completed')}
                      className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Complete Trip & Record Payment
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      className="min-h-[42px] rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-4 h-4" />
                      Chat Passenger
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await authFetch(`/api/bookings/${activeBooking.id}/cancel`, {
                          method: 'POST',
                          body: JSON.stringify({ reason: 'Cancelled by rider' }),
                        });
                        await loadDashboard();
                      }}
                      className="min-h-[42px] rounded-xl border border-neutral-300 hover:bg-neutral-100 text-xs font-semibold text-neutral-700"
                    >
                      Cancel Booking
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-neutral-950">
                    Incoming Requests ({incoming.length})
                  </h2>
                  <button
                    type="button"
                    onClick={loadDashboard}
                    className="text-xs font-semibold text-neutral-600 hover:text-neutral-950"
                  >
                    Refresh
                  </button>
                </div>

                {incoming.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Clock className="w-8 h-8 text-neutral-300 mx-auto" />
                    <p className="text-sm font-medium text-neutral-800">No incoming bookings right now</p>
                    <p className="text-xs text-neutral-500">
                      Stay online to receive live ride and delivery requests across {rider.municipality}.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {incoming.map((b) => (
                      <div key={b.id} className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-neutral-500">
                              {b.bookingCode} · {SERVICE_LABELS[b.serviceType]} · {b.distanceKm.toFixed(1)} km
                            </p>
                            <p className="font-semibold text-neutral-950 text-sm mt-0.5">
                              {b.passengerName}
                            </p>
                          </div>
                          <span className="font-mono text-lg font-semibold text-neutral-950 tabular-nums">
                            {formatPHP(b.totalFare)}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600">
                          {b.pickupAddress} → {b.dropoffAddress}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleAccept(b.id)}
                            className="min-h-[42px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-bold text-sm"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReject(b.id)}
                            className="min-h-[42px] rounded-xl border border-neutral-300 hover:bg-neutral-50 text-neutral-700 font-semibold text-sm"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <PasadaMap
              center={{ lat: rider.currentLat || MIDSAYAP_CENTER.lat, lng: rider.currentLng || MIDSAYAP_CENTER.lng }}
              pickup={activeBooking ? { lat: activeBooking.pickupLat, lng: activeBooking.pickupLng } : null}
              dropoff={activeBooking ? { lat: activeBooking.dropoffLat, lng: activeBooking.dropoffLng } : null}
              activeRiderPos={{ lat: rider.currentLat, lng: rider.currentLng }}
              onMapClick={handleUpdateMapLocation}
              selectionHint="Tap map to update your live rider GPS location"
            />
          </div>
        </div>
      )}

      {/* EARNINGS TAB */}
      {subTab === 'earnings' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-neutral-950 text-white rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-neutral-400">Available Rider Wallet</p>
                <Wallet className="w-4 h-4 text-yellow-400" />
              </div>
              <p className="font-mono text-4xl font-semibold text-yellow-400 tabular-nums">
                {formatPHP(rider.walletBalance)}
              </p>
              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-neutral-800 text-xs tabular-nums">
                <div>
                  <p className="text-neutral-400">Weekly</p>
                  <p className="font-mono font-semibold text-white mt-0.5">{formatPHP(earnings?.weekly || 0)}</p>
                </div>
                <div>
                  <p className="text-neutral-400">Monthly</p>
                  <p className="font-mono font-semibold text-white mt-0.5">{formatPHP(earnings?.monthly || 0)}</p>
                </div>
                <div>
                  <p className="text-neutral-400">Commission</p>
                  <p className="font-mono font-semibold text-white mt-0.5">{formatPHP(earnings?.commission || 0)}</p>
                </div>
              </div>
            </div>

            <form onSubmit={handleWithdrawal} className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-3.5">
              <h3 className="font-display text-base font-bold text-neutral-950">Request Payout Withdrawal</h3>
              <div className="grid grid-cols-3 gap-2">
                {(['gcash', 'maya', 'bank'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWdMethod(m)}
                    className={`min-h-[40px] rounded-lg text-xs font-semibold border ${
                      wdMethod === m ? 'bg-neutral-950 text-white border-neutral-950' : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={100}
                value={wdAmount}
                onChange={(e) => setWdAmount(e.target.value)}
                placeholder="Amount (min ₱100)"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 font-mono text-sm"
              />
              <input
                type="text"
                required
                value={wdAccName}
                onChange={(e) => setWdAccName(e.target.value)}
                placeholder="Account name"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 text-sm"
              />
              <input
                type="text"
                required
                value={wdAccNum}
                onChange={(e) => setWdAccNum(e.target.value)}
                placeholder="Mobile or account number"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-neutral-200 font-mono text-sm"
              />
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-semibold text-sm"
              >
                Submit Withdrawal Request
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-neutral-200">
                <h3 className="font-display text-base font-bold text-neutral-950">Withdrawal Requests</h3>
              </div>
              {withdrawals.length === 0 ? (
                <p className="p-6 text-sm text-neutral-500">No withdrawal requests yet.</p>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {withdrawals.map((w) => (
                    <div key={w.id} className="px-6 py-3.5 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-medium text-neutral-950">
                          {w.payoutMethod.toUpperCase()} · {w.accountNumber}
                        </p>
                        <p className="text-xs text-neutral-500">
                          {w.status.toUpperCase()} · {new Date(w.createdAt).toLocaleDateString('en-PH')}
                        </p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums">{formatPHP(w.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-neutral-200">
                <h3 className="font-display text-base font-bold text-neutral-950">Transaction History</h3>
              </div>
              {txHistory.length === 0 ? (
                <p className="p-6 text-sm text-neutral-500">No transactions yet.</p>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {txHistory.map((tx) => (
                    <div key={tx.id} className="px-6 py-3 flex items-center justify-between text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-neutral-950 truncate">{tx.notes || tx.type}</p>
                        <p className="text-xs font-mono text-neutral-500">{tx.referenceCode} · {tx.method.toUpperCase()}</p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums shrink-0">{formatPHP(tx.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENTS TAB */}
      {subTab === 'profile' && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-6 max-w-3xl space-y-4">
          <h3 className="font-display text-lg font-bold text-neutral-950">Verified Vehicle & Documents</h3>
          <dl className="grid sm:grid-cols-2 gap-4 text-sm">
            {[
              ['Full Name', rider.fullName],
              ['Mobile Number', rider.phone],
              ['Municipality', rider.municipality],
              ['Verification Status', rider.verificationStatus.toUpperCase()],
              ['Motorcycle', `${rider.motorcycleBrand} ${rider.motorcycleModel} (${rider.motorcycleColor})`],
              ['Plate Number', rider.plateNumber],
              ['Government ID', rider.govIdNumber],
              ["Driver's License", rider.licenseNumber],
              ['OR / CR', rider.orCrNumber],
              ['Insurance Policy', rider.insurancePolicy],
            ].map(([k, v]) => (
              <div key={k} className="border-b border-neutral-100 pb-3">
                <dt className="text-xs text-neutral-500">{k}</dt>
                <dd className="font-medium text-neutral-950 mt-0.5">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {chatOpen && activeBooking && (
        <ChatDrawer
          bookingId={activeBooking.id}
          bookingCode={activeBooking.bookingCode}
          currentUserId={user.id}
          socket={socket}
          onClose={() => setChatOpen(false)}
        />
      )}
    </div>
  );
}
