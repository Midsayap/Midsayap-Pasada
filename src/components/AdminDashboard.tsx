import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bike,
  Check,
  ClipboardList,
  Globe2,
  Lock,
  Settings,
  ShieldCheck,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Socket } from 'socket.io-client';
import { authFetch } from '../lib/firebase.ts';
import {
  BOOKING_STATUS_LABELS,
  formatPHP,
  MIDSAYAP_CENTER,
  SERVICE_LABELS,
  type AuditLog,
  type BookingStatus,
  type Complaint,
  type FareConfig,
  type Municipality,
  type PromoCode,
  type RiderProfile,
  type Transaction,
  type UserProfile,
  type WithdrawalRequest,
} from '../shared/types.ts';
import { PasadaMap } from './PasadaMap.tsx';

type AdminSection =
  | 'overview'
  | 'riders'
  | 'passengers'
  | 'bookings'
  | 'fares'
  | 'finance'
  | 'promos'
  | 'complaints'
  | 'settings';

interface AdminBookingRow {
  id: number;
  bookingCode: string;
  kind: string;
  serviceType: string;
  status: BookingStatus;
  pickupAddress: string;
  dropoffAddress: string;
  distanceKm: number;
  totalFare: number;
  commissionAmount: number;
  riderNetEarnings: number;
  paymentMethod: string;
  riderName: string;
  sosTriggered: boolean;
  createdAt: string;
}

interface AdminOverviewData {
  kpis: {
    totalPassengers: number;
    totalRiders: number;
    approvedRiders: number;
    pendingRiders: number;
    onlineRiders: number;
    activeBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    grossValue: number;
    platformEarnings: number;
    riderEarnings: number;
    openComplaints: number;
  };
  trend: { day: string; gross: number; commission: number; bookings: number }[];
  paymentSplit: { method: string; amount: number }[];
  users: UserProfile[];
  riders: RiderProfile[];
  bookings: AdminBookingRow[];
  fareConfigs: FareConfig[];
  promos: PromoCode[];
  municipalities: Municipality[];
  withdrawals: WithdrawalRequest[];
  complaints: Complaint[];
  transactions: Transaction[];
  auditLogs: AuditLog[];
}

interface AdminDashboardProps {
  user: UserProfile | null;
  socket: Socket | null;
  onRequireAuth: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
  onBootstrapRefresh: () => Promise<void>;
}

export function AdminDashboard({
  user,
  socket,
  onRequireAuth,
  onToast,
  onBootstrapRefresh,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bookingFilter, setBookingFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');

  // Fare editing state keyed by serviceType
  const [fareDrafts, setFareDrafts] = useState<Record<string, FareConfig>>({});

  // New promo form
  const [promoDraft, setPromoDraft] = useState({
    code: '',
    description: '',
    discountType: 'fixed' as 'fixed' | 'percent',
    discountValue: 15,
    minFare: 40,
    maxDiscount: 30,
    serviceScope: 'all' as 'all' | 'ride' | 'delivery',
    maxUses: 200,
  });

  const loadOverview = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/overview');
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Could not load admin dashboard.');
        return;
      }
      setData(json);
      const drafts: Record<string, FareConfig> = {};
      for (const fc of json.fareConfigs || []) {
        drafts[fc.serviceType] = { ...fc };
      }
      setFareDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!socket || !user || user.role !== 'admin') return;
    const refresh = () => loadOverview();
    socket.on('booking:created', refresh);
    socket.on('booking:updated', refresh);
    socket.on('rider:applied', refresh);
    socket.on('withdrawal:new', refresh);
    socket.on('complaint:new', refresh);
    socket.on('sos:alert', (payload: { bookingCode: string; passengerName: string }) => {
      onToast(`SOS ALERT on ${payload.bookingCode} (${payload.passengerName})`, 'err');
      loadOverview();
    });
    return () => {
      socket.off('booking:created', refresh);
      socket.off('booking:updated', refresh);
      socket.off('rider:applied', refresh);
      socket.off('withdrawal:new', refresh);
      socket.off('complaint:new', refresh);
      socket.off('sos:alert');
    };
  }, [socket, user, loadOverview, onToast]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center space-y-4">
        <Lock className="w-10 h-10 text-neutral-900 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-neutral-950">Admin Operations Console</h1>
        <p className="text-sm text-neutral-600">
          Sign in with an authorized administrator account to manage riders, fares, bookings, deliveries, and finances.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[46px] px-6 rounded-xl bg-yellow-400 text-neutral-950 font-bold text-sm"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-neutral-500 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-neutral-950">Administrator Access Required</h1>
        <p className="text-sm text-neutral-600">
          Your signed-in account ({user.email}) does not have administrator permissions. Configure <code className="font-mono text-xs bg-neutral-100 px-1.5 py-0.5 rounded">ADMIN_EMAILS</code> in environment secrets to grant access.
        </p>
      </div>
    );
  }

  const navItems: { id: AdminSection; label: string; icon: typeof BarChart3 }[] = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'riders', label: 'Riders', icon: Bike },
    { id: 'passengers', label: 'Passengers', icon: Users },
    { id: 'bookings', label: 'Bookings', icon: ClipboardList },
    { id: 'fares', label: 'Fares', icon: Settings },
    { id: 'finance', label: 'Finances', icon: Wallet },
    { id: 'promos', label: 'Promotions', icon: Tag },
    { id: 'complaints', label: 'Complaints', icon: AlertTriangle },
    { id: 'settings', label: 'Towns & Logs', icon: Globe2 },
  ];

  async function handleVerifyRider(id: number, status: 'approved' | 'rejected' | 'suspended') {
    const res = await authFetch(`/api/admin/riders/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status, reason: status === 'rejected' ? 'Incomplete document details' : '' }),
    });
    if (res.ok) {
      onToast(`Rider marked ${status}.`);
      await loadOverview();
      await onBootstrapRefresh();
    } else {
      onToast('Could not update rider.', 'err');
    }
  }

  async function handleSaveFare(serviceType: string) {
    const d = fareDrafts[serviceType];
    if (!d) return;
    const res = await authFetch(`/api/admin/fares/${serviceType}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseFare: Number(d.baseFare),
        minimumFare: Number(d.minimumFare),
        perKmRate: Number(d.perKmRate),
        bookingFee: Number(d.bookingFee),
        commissionRate: Number(d.commissionRate),
        peakMultiplier: Number(d.peakMultiplier),
        isPeakActive: Boolean(d.isPeakActive),
      }),
    });
    if (res.ok) {
      onToast(`${SERVICE_LABELS[d.serviceType]} fares updated live.`);
      await loadOverview();
      await onBootstrapRefresh();
    } else {
      onToast('Failed to update fare config.', 'err');
    }
  }

  async function handleCreatePromo(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify(promoDraft),
    });
    const json = await res.json();
    if (res.ok) {
      setPromoDraft({ ...promoDraft, code: '', description: '' });
      onToast(`Promo ${json.promo.code} created.`);
      await loadOverview();
      await onBootstrapRefresh();
    } else {
      onToast(json.error || 'Could not create promo.', 'err');
    }
  }

  async function handleWithdrawalAction(id: number, status: 'approved' | 'paid' | 'rejected') {
    const res = await authFetch(`/api/admin/withdrawals/${id}/process`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onToast(`Withdrawal marked ${status}.`);
      await loadOverview();
    } else {
      onToast('Could not process payout.', 'err');
    }
  }

  async function handleComplaintAction(id: number, status: 'in_review' | 'resolved' | 'dismissed') {
    const res = await authFetch(`/api/admin/complaints/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ status, resolutionNote: `Marked ${status} by admin.` }),
    });
    if (res.ok) {
      onToast(`Ticket marked ${status}.`);
      await loadOverview();
    }
  }

  const filteredBookings = (data?.bookings || []).filter((b) => {
    if (bookingFilter === 'all') return true;
    if (bookingFilter === 'active') return ['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip'].includes(b.status);
    if (bookingFilter === 'completed') return b.status === 'completed';
    return b.status === 'cancelled' || b.status === 'expired';
  });

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pasada-enter">
      <div className="flex flex-col lg:flex-row gap-6">
        {/* Sidebar */}
        <aside className="lg:w-56 shrink-0">
          <div className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`min-h-[42px] px-3.5 rounded-xl text-sm font-medium inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-neutral-950 text-yellow-400'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-extrabold text-neutral-950 tracking-tight">
                Operations Administration
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5">
                Midsayap, North Cotabato · Live fleet, fares, verification, and financials
              </p>
            </div>
            <button
              type="button"
              onClick={loadOverview}
              className="min-h-[40px] px-4 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-semibold text-neutral-900"
            >
              {loading ? 'Refreshing...' : 'Refresh Data'}
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {!data ? (
            <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center text-sm text-neutral-500">
              Loading administration metrics...
            </div>
          ) : (
            <>
              {/* OVERVIEW */}
              {section === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                      { label: 'Gross Booking Value', value: formatPHP(data.kpis.grossValue) },
                      { label: 'Platform Commission', value: formatPHP(data.kpis.platformEarnings) },
                      { label: 'Rider Net Earnings', value: formatPHP(data.kpis.riderEarnings) },
                      { label: 'Online Riders', value: `${data.kpis.onlineRiders} / ${data.kpis.approvedRiders}` },
                      { label: 'Total Passengers', value: String(data.kpis.totalPassengers) },
                      { label: 'Pending Rider Apps', value: String(data.kpis.pendingRiders) },
                      { label: 'Active Bookings', value: String(data.kpis.activeBookings) },
                      { label: 'Open Complaints', value: String(data.kpis.openComplaints) },
                    ].map((k) => (
                      <div key={k.label} className="bg-white border border-neutral-200 rounded-2xl p-4">
                        <p className="text-xs text-neutral-500">{k.label}</p>
                        <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums mt-1">
                          {k.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl p-5">
                      <h2 className="font-display text-base font-bold text-neutral-950 mb-4">
                        7-Day Gross Booking Value & Commission
                      </h2>
                      <div className="h-[260px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={data.trend}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E0" />
                            <XAxis dataKey="day" tick={{ fontSize: 12 }} stroke="#737373" />
                            <YAxis tick={{ fontSize: 12 }} stroke="#737373" />
                            <Tooltip />
                            <Area
                              type="monotone"
                              dataKey="gross"
                              name="Gross (₱)"
                              stroke="#0A0A0B"
                              fill="#FACC15"
                              fillOpacity={0.35}
                              strokeWidth={2}
                            />
                            <Area
                              type="monotone"
                              dataKey="commission"
                              name="Commission (₱)"
                              stroke="#CA8A04"
                              fill="#0A0A0B"
                              fillOpacity={0.08}
                              strokeWidth={2}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-2xl p-5">
                      <h2 className="font-display text-base font-bold text-neutral-950 mb-4">
                        Payment Methods
                      </h2>
                      <div className="h-[260px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data.paymentSplit}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E0" />
                            <XAxis dataKey="method" tick={{ fontSize: 11 }} stroke="#737373" />
                            <YAxis tick={{ fontSize: 11 }} stroke="#737373" />
                            <Tooltip />
                            <Bar dataKey="amount" name="PHP" fill="#0A0A0B" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h2 className="font-display text-base font-bold text-neutral-950">
                      Live Fleet Map — Midsayap
                    </h2>
                    <PasadaMap
                      center={MIDSAYAP_CENTER}
                      zoom={14}
                      riders={data.riders.filter((r) => r.verificationStatus === 'approved')}
                      heightClass="h-[340px]"
                    />
                  </div>
                </div>
              )}

              {/* RIDERS & VERIFICATION */}
              {section === 'riders' && (
                <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-neutral-200">
                    <h2 className="font-display text-base font-bold text-neutral-950">
                      Rider Verification & Fleet Directory ({data.riders.length})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Rider</th>
                          <th className="px-4 py-3 font-semibold">Vehicle & Plate</th>
                          <th className="px-4 py-3 font-semibold">Documents</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 font-semibold text-right">Earnings</th>
                          <th className="px-4 py-3 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {data.riders.map((r) => (
                          <tr key={r.id} className="hover:bg-neutral-50">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-neutral-950">{r.fullName}</p>
                              <p className="text-xs text-neutral-500">{r.phone} · {r.municipality}</p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-neutral-800">{r.motorcycleBrand} {r.motorcycleModel}</p>
                              <p className="font-mono text-xs text-neutral-500">{r.plateNumber} · {r.motorcycleColor}</p>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-neutral-600">
                              <p>Lic: {r.licenseNumber}</p>
                              <p>OR/CR: {r.orCrNumber}</p>
                              <p>Ins: {r.insurancePolicy}</p>
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              {r.verificationStatus.toUpperCase()}
                              <span className="text-neutral-400 font-normal">
                                {' '}· {r.isOnline ? 'Online' : 'Offline'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatPHP(r.walletBalance)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                              {r.verificationStatus !== 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyRider(r.id, 'approved')}
                                  className="px-3 py-1.5 rounded-lg bg-yellow-400 text-neutral-950 text-xs font-bold inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Approve
                                </button>
                              )}
                              {r.verificationStatus === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyRider(r.id, 'rejected')}
                                  className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                              )}
                              {r.verificationStatus === 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyRider(r.id, 'suspended')}
                                  className="px-3 py-1.5 rounded-lg border border-neutral-300 text-neutral-700 text-xs font-semibold"
                                >
                                  Suspend
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* PASSENGERS */}
              {section === 'passengers' && (
                <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-neutral-200">
                    <h2 className="font-display text-base font-bold text-neutral-950">
                      Registered Users ({data.users.length})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">User</th>
                          <th className="px-4 py-3 font-semibold">Role</th>
                          <th className="px-4 py-3 font-semibold">Mobile</th>
                          <th className="px-4 py-3 font-semibold text-right">Wallet</th>
                          <th className="px-4 py-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {data.users.map((u) => (
                          <tr key={u.id} className="hover:bg-neutral-50">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-neutral-950">{u.fullName || 'User'}</p>
                              <p className="text-xs text-neutral-500">{u.email}</p>
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold uppercase">{u.role}</td>
                            <td className="px-4 py-3 text-xs text-neutral-600">
                              {u.phone || '—'} {u.phoneVerified ? '· Verified' : ''}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatPHP(u.walletBalance)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {u.role !== 'admin' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await authFetch(`/api/admin/users/${u.id}/suspend`, {
                                      method: 'POST',
                                      body: JSON.stringify({ isSuspended: !u.isSuspended }),
                                    });
                                    await loadOverview();
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-semibold hover:bg-neutral-100"
                                >
                                  {u.isSuspended ? 'Restore' : 'Suspend'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* BOOKINGS */}
              {section === 'bookings' && (
                <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-base font-bold text-neutral-950">
                      Bookings & Deliveries ({filteredBookings.length})
                    </h2>
                    <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                      {(['all', 'active', 'completed', 'cancelled'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setBookingFilter(f)}
                          className={`px-3 py-1 rounded text-xs font-medium capitalize ${
                            bookingFilter === f ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Code</th>
                          <th className="px-4 py-3 font-semibold">Route</th>
                          <th className="px-4 py-3 font-semibold">Rider</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 font-semibold text-right">Fare</th>
                          <th className="px-4 py-3 font-semibold text-right">Commission</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {filteredBookings.map((b) => (
                          <tr key={b.id} className={b.sosTriggered ? 'bg-red-50' : 'hover:bg-neutral-50'}>
                            <td className="px-4 py-3 font-mono text-xs">
                              {b.bookingCode}
                              <p className="text-neutral-500 font-sans">{b.serviceType}</p>
                            </td>
                            <td className="px-4 py-3 text-xs text-neutral-700 max-w-xs truncate">
                              {b.pickupAddress} → {b.dropoffAddress}
                            </td>
                            <td className="px-4 py-3 text-xs text-neutral-800">{b.riderName}</td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              {b.sosTriggered ? 'SOS · ' : ''}
                              {BOOKING_STATUS_LABELS[b.status] || b.status}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatPHP(b.totalFare)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-600">
                              {formatPHP(b.commissionAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* FARE CONFIGURATION */}
              {section === 'fares' && (
                <div className="space-y-4">
                  <p className="text-sm text-neutral-600">
                    Changes saved here take effect immediately across both Passenger and Rider apps with no code edits.
                  </p>
                  <div className="grid md:grid-cols-2 gap-4">
                    {data.fareConfigs.map((fc) => {
                      const d = fareDrafts[fc.serviceType] || fc;
                      return (
                        <div key={fc.serviceType} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="font-display font-bold text-neutral-950">{fc.label}</h3>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(d.isPeakActive)}
                                onChange={(e) =>
                                  setFareDrafts({
                                    ...fareDrafts,
                                    [fc.serviceType]: { ...d, isPeakActive: e.target.checked },
                                  })
                                }
                              />
                              Peak Pricing
                            </label>
                          </div>

                          <div className="grid grid-cols-3 gap-2.5 text-xs">
                            {[
                              { key: 'baseFare', label: 'Base (₱)' },
                              { key: 'minimumFare', label: 'Min (₱)' },
                              { key: 'perKmRate', label: 'Per km (₱)' },
                              { key: 'bookingFee', label: 'Fee (₱)' },
                              { key: 'commissionRate', label: 'Comm (0.15=15%)' },
                              { key: 'peakMultiplier', label: 'Peak x' },
                            ].map((field) => (
                              <div key={field.key}>
                                <label className="block text-neutral-500 mb-1">{field.label}</label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={d[field.key as keyof FareConfig] as number}
                                  onChange={(e) =>
                                    setFareDrafts({
                                      ...fareDrafts,
                                      [fc.serviceType]: {
                                        ...d,
                                        [field.key]: Number(e.target.value),
                                      },
                                    })
                                  }
                                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-200 font-mono tabular-nums outline-none focus:border-neutral-950"
                                />
                              </div>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSaveFare(fc.serviceType)}
                            className="w-full min-h-[40px] rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold"
                          >
                            Save {fc.label} Rates
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* FINANCE & WITHDRAWALS */}
              {section === 'finance' && (
                <div className="space-y-6">
                  <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-neutral-200">
                      <h2 className="font-display text-base font-bold text-neutral-950">
                        Rider Withdrawal Requests ({data.withdrawals.length})
                      </h2>
                    </div>
                    <div className="divide-y divide-neutral-100">
                      {data.withdrawals.map((w) => (
                        <div key={w.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-sm text-neutral-950">
                              {w.riderName} · {w.payoutMethod.toUpperCase()} ({w.accountNumber})
                            </p>
                            <p className="text-xs text-neutral-500">
                              {w.status.toUpperCase()} · {new Date(w.createdAt).toLocaleString('en-PH')}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-semibold text-neutral-950 tabular-nums">
                              {formatPHP(w.amount)}
                            </span>
                            {w.status === 'pending' && (
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleWithdrawalAction(w.id, 'paid')}
                                  className="px-3 py-1.5 rounded-lg bg-yellow-400 text-neutral-950 text-xs font-bold"
                                >
                                  Mark Paid
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleWithdrawalAction(w.id, 'rejected')}
                                  className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-neutral-200">
                      <h2 className="font-display text-base font-bold text-neutral-950">Ledger Transactions</h2>
                    </div>
                    <div className="divide-y divide-neutral-100 max-h-[380px] overflow-y-auto">
                      {data.transactions.map((tx) => (
                        <div key={tx.id} className="px-6 py-3 flex items-center justify-between text-sm">
                          <div>
                            <p className="font-medium text-neutral-950">{tx.notes || tx.type}</p>
                            <p className="font-mono text-xs text-neutral-500">
                              {tx.referenceCode} · {tx.type} · {tx.method.toUpperCase()}
                            </p>
                          </div>
                          <span className="font-mono font-semibold tabular-nums">{formatPHP(tx.amount)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* PROMOTIONS */}
              {section === 'promos' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <form onSubmit={handleCreatePromo} className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl p-6 space-y-3 h-fit">
                    <h2 className="font-display text-base font-bold text-neutral-950">Create Promo Code</h2>
                    <input
                      type="text"
                      required
                      value={promoDraft.code}
                      onChange={(e) => setPromoDraft({ ...promoDraft, code: e.target.value.toUpperCase() })}
                      placeholder="CODE (e.g. WEEKEND25)"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-200 font-mono text-sm uppercase"
                    />
                    <input
                      type="text"
                      required
                      value={promoDraft.description}
                      onChange={(e) => setPromoDraft({ ...promoDraft, description: e.target.value })}
                      placeholder="Short description"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-200 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={promoDraft.discountType}
                        onChange={(e) => setPromoDraft({ ...promoDraft, discountType: e.target.value as 'fixed' | 'percent' })}
                        className="min-h-[40px] px-3 rounded-xl border border-neutral-200 text-sm bg-white"
                      >
                        <option value="fixed">Fixed PHP</option>
                        <option value="percent">Percentage</option>
                      </select>
                      <input
                        type="number"
                        value={promoDraft.discountValue}
                        onChange={(e) => setPromoDraft({ ...promoDraft, discountValue: Number(e.target.value) })}
                        placeholder="Value"
                        className="min-h-[40px] px-3 rounded-xl border border-neutral-200 font-mono text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={promoDraft.minFare}
                        onChange={(e) => setPromoDraft({ ...promoDraft, minFare: Number(e.target.value) })}
                        placeholder="Min fare"
                        className="min-h-[40px] px-3 rounded-xl border border-neutral-200 font-mono text-sm"
                      />
                      <select
                        value={promoDraft.serviceScope}
                        onChange={(e) => setPromoDraft({ ...promoDraft, serviceScope: e.target.value as 'all' | 'ride' | 'delivery' })}
                        className="min-h-[40px] px-3 rounded-xl border border-neutral-200 text-sm bg-white"
                      >
                        <option value="all">All Services</option>
                        <option value="ride">Rides Only</option>
                        <option value="delivery">Delivery Only</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full min-h-[44px] rounded-xl bg-yellow-400 text-neutral-950 font-bold text-sm"
                    >
                      Create Promo
                    </button>
                  </form>

                  <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-neutral-200">
                      <h2 className="font-display text-base font-bold text-neutral-950">Active & Saved Promos</h2>
                    </div>
                    <div className="divide-y divide-neutral-100">
                      {data.promos.map((p) => (
                        <div key={p.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-mono text-sm font-semibold text-neutral-950">
                              {p.code} · {p.isActive ? 'ACTIVE' : 'PAUSED'}
                            </p>
                            <p className="text-xs text-neutral-600">
                              {p.description} · Used {p.usageCount}/{p.maxUses}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await authFetch(`/api/admin/promos/${p.id}/toggle`, {
                                method: 'POST',
                                body: JSON.stringify({ isActive: !p.isActive }),
                              });
                              await loadOverview();
                              await onBootstrapRefresh();
                            }}
                            className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-semibold"
                          >
                            {p.isActive ? 'Pause' : 'Activate'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* COMPLAINTS & SOS */}
              {section === 'complaints' && (
                <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-neutral-200">
                    <h2 className="font-display text-base font-bold text-neutral-950">
                      Complaints, Support & SOS Alerts ({data.complaints.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-neutral-100">
                    {data.complaints.map((c) => (
                      <div key={c.id} className={`p-5 space-y-2 ${c.severity === 'critical' ? 'bg-red-50' : ''}`}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-neutral-950 text-sm">
                              {c.severity === 'critical' ? 'CRITICAL · ' : ''}
                              {c.subject}
                            </p>
                            <p className="text-xs text-neutral-500">
                              {c.reporterName} · {c.category.replace('_', ' ')} · {c.status.toUpperCase()}
                            </p>
                          </div>
                          {c.status !== 'resolved' && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleComplaintAction(c.id, 'resolved')}
                                className="px-3 py-1.5 rounded-lg bg-neutral-950 text-white text-xs font-semibold"
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleComplaintAction(c.id, 'dismissed')}
                                className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-semibold"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                        <p className="text-sm text-neutral-700">{c.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* MUNICIPALITIES & AUDIT LOGS */}
              {section === 'settings' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden h-fit">
                    <div className="px-6 py-4 border-b border-neutral-200">
                      <h2 className="font-display text-base font-bold text-neutral-950">
                        Service Municipalities (Expansion)
                      </h2>
                    </div>
                    <div className="divide-y divide-neutral-100">
                      {data.municipalities.map((m) => (
                        <div key={m.id} className="px-6 py-3.5 flex items-center justify-between">
                          <div>
                            <p className="font-semibold text-sm text-neutral-950">
                              {m.name}, {m.province}
                            </p>
                            <p className="text-xs text-neutral-500 font-mono">
                              {m.isActive ? 'ACTIVE COVERAGE' : 'EXPANSION PLANNED'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await authFetch(`/api/admin/municipalities/${m.id}/toggle`, {
                                method: 'POST',
                                body: JSON.stringify({ isActive: !m.isActive }),
                              });
                              await loadOverview();
                              await onBootstrapRefresh();
                            }}
                            className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-semibold"
                          >
                            {m.isActive ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-neutral-200">
                      <h2 className="font-display text-base font-bold text-neutral-950">Security Audit Logs</h2>
                    </div>
                    <div className="divide-y divide-neutral-100 max-h-[380px] overflow-y-auto">
                      {data.auditLogs.length === 0 ? (
                        <p className="p-6 text-sm text-neutral-500">No admin changes recorded yet.</p>
                      ) : (
                        data.auditLogs.map((l) => (
                          <div key={l.id} className="px-6 py-3 text-xs">
                            <p className="font-mono font-semibold text-neutral-950">
                              {l.action} · {l.targetType} #{l.targetId}
                            </p>
                            <p className="text-neutral-500">
                              {l.actorEmail} · {new Date(l.createdAt).toLocaleString('en-PH')}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
