import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Bell, LogOut, ShieldCheck } from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { BrandWordmark } from './components/Logo.tsx';
import { PassengerApp } from './components/PassengerApp.tsx';
import { RiderApp } from './components/RiderApp.tsx';
import { SharedTripView } from './components/SharedTripView.tsx';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import type {
  AppNotification,
  FareConfig,
  Municipality,
  PromoCode,
  PublicRiderMarker,
  SavedAddress,
  Transaction,
  UserProfile,
} from './shared/types.ts';

type ActiveAppView = 'home' | 'passenger' | 'rider' | 'admin';

const HERO_IMG = '/src/assets/images/pasada_hero_banner_1798385091219.jpg';
const DELIVERY_IMG = '/src/assets/images/pasada_delivery_feature_1798385093737.jpg';

export default function App() {
  const shareToken = new URLSearchParams(window.location.search).get('share');
  if (shareToken) {
    return <SharedTripView token={shareToken} />;
  }

  return <PasadaMainShell />;
}

function PasadaMainShell() {
  const [view, setView] = useState<ActiveAppView>('home');
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const [fareConfigs, setFareConfigs] = useState<FareConfig[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [municipalities, setMunicipalities] = useState<Municipality[]>([]);
  const [availableRiders, setAvailableRiders] = useState<PublicRiderMarker[]>([]);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);

  const showToast = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3600);
  }, []);

  // Listen for Google Maps quota banner event (Demo Key specialization)
  useEffect(() => {
    const handler = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Bootstrap public config & live fleet
  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap');
      const data = await res.json();
      if (res.ok) {
        setFareConfigs(data.fareConfigs || []);
        setPromos(data.promos || []);
        setMunicipalities(data.municipalities || []);
        setAvailableRiders(data.availableRiders || []);
      }
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  // Socket.IO connection
  useEffect(() => {
    const s = io({ path: '/socket.io', autoConnect: true });
    socketRef.current = s;
    setSocket(s);

    s.on('riders:locations', (list: PublicRiderMarker[]) => {
      setAvailableRiders(list);
    });
    s.on('rider:moved', (p: { id: number; lat: number; lng: number; isOnTrip: boolean }) => {
      setAvailableRiders((prev) =>
        prev.map((r) => (r.id === p.id ? { ...r, currentLat: p.lat, currentLng: p.lng, isOnTrip: p.isOnTrip } : r)),
      );
    });
    s.on('fares:updated', (configs: FareConfig[]) => {
      setFareConfigs(configs);
    });
    s.on('notification:new', (note: AppNotification) => {
      setNotifications((prev) => (prev.some((n) => n.id === note.id) ? prev : [note, ...prev]));
      showToast(`${note.title}: ${note.message}`);
    });

    return () => {
      s.disconnect();
      socketRef.current = null;
    };
  }, [showToast]);

  const refreshMe = useCallback(async () => {
    if (!auth.currentUser) {
      setUser(null);
      setSavedAddresses([]);
      setNotifications([]);
      setTransactions([]);
      return;
    }
    try {
      const res = await authFetch('/api/me');
      const data = await res.json();
      if (res.ok) {
        setUser(data.user);
        setSavedAddresses(data.savedAddresses || []);
        setNotifications(data.notifications || []);
        setTransactions(data.transactions || []);
      }
    } catch {
      // ignore passive errors
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setAuthReady(true);
      if (fbUser) {
        await refreshMe();
        const token = await fbUser.getIdToken();
        socketRef.current?.emit('auth:join', token);
      } else {
        setUser(null);
        setSavedAddresses([]);
        setNotifications([]);
        setTransactions([]);
      }
    });
    return () => unsub();
  }, [refreshMe]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  async function handleMarkAllRead() {
    if (!user) return;
    await authFetch('/api/me/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F7F5] text-neutral-950">
      {/* Google Maps Platform Demo Key Quota Banner */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="focus-visible:outline-none whitespace-nowrap shrink-0"
          >
            <BrandWordmark size={28} />
          </button>

          {/* Zone 2: Primary Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'passenger', label: 'Passenger' },
                { id: 'rider', label: 'Rider' },
                { id: 'admin', label: 'Admin' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  view === item.id
                    ? 'text-neutral-950 font-semibold border-yellow-400'
                    : 'text-neutral-600 border-transparent hover:text-neutral-950'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action or Account Menu */}
          <div className="flex items-center gap-2 shrink-0">
            {authReady && user ? (
              <div className="relative flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    if (!notifOpen && unreadCount > 0) handleMarkAllRead();
                  }}
                  aria-label="Notifications"
                  className="relative w-10 h-10 rounded-xl hover:bg-neutral-100 flex items-center justify-center text-neutral-700"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-yellow-400 ring-2 ring-white" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await logOut();
                    showToast('Signed out.');
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border border-neutral-200 hover:bg-neutral-100 text-xs font-semibold text-neutral-900 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span className="max-w-[110px] truncate">{user.fullName || user.email}</span>
                  <LogOut className="w-3.5 h-3.5 text-neutral-500" />
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-12 w-80 bg-white border border-neutral-200 rounded-2xl shadow-xl overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-neutral-100 flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-950">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-neutral-500 hover:text-neutral-950"
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-neutral-100">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-neutral-500 text-center">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className="px-4 py-3 text-xs">
                            <p className="font-semibold text-neutral-950">{n.title}</p>
                            <p className="text-neutral-600 mt-0.5">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="min-h-[40px] px-5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-neutral-100 grid grid-cols-4 bg-white">
          {(
            [
              { id: 'home', label: 'Home' },
              { id: 'passenger', label: 'Passenger' },
              { id: 'rider', label: 'Rider' },
              { id: 'admin', label: 'Admin' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`min-h-[44px] text-xs font-semibold whitespace-nowrap ${
                view === item.id
                  ? 'text-neutral-950 border-b-2 border-yellow-400'
                  : 'text-neutral-500'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'home' && (
          <div className="pasada-enter">
            {/* Hero Section */}
            <section className="bg-white border-b border-neutral-200">
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
                  <div className="space-y-4">
                    <p className="text-xs font-semibold text-neutral-600 tracking-wide">
                      Midsayap, North Cotabato · Motorcycle Ride-Hailing & Delivery
                    </p>
                    <h1
                      className="font-display text-4xl sm:text-5xl font-extrabold text-neutral-950 leading-[1.08] tracking-tight"
                      style={{ textWrap: 'balance' }}
                    >
                      Your Ride. Your Destination. Your Pasada.
                    </h1>
                    <p className="text-base text-neutral-600 leading-relaxed max-w-md">
                      Book verified local motorcycle riders in seconds, send parcels across town with live GPS tracking, and manage fair transparent rates from one platform.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setView('passenger')}
                      className="min-h-[50px] px-7 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-neutral-950 font-display font-bold text-sm transition-colors"
                    >
                      Book a Ride
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('rider')}
                      className="min-h-[50px] px-6 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-display font-bold text-sm transition-colors"
                    >
                      Drive as a Rider
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7">
                  <div className="w-full h-[320px] sm:h-[420px] lg:h-full min-h-[380px] rounded-2xl overflow-hidden bg-neutral-950 relative">
                    <img
                      src={HERO_IMG}
                      alt="Midsayap Pasada rider wearing black and yellow helmet on a sunlit boulevard"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Key Platform Metrics Strip (full-width row below hero) */}
            <section className="bg-neutral-950 text-white">
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-2 md:grid-cols-4 gap-6">
                {[
                  { value: '₱30.00', label: 'Base motorcycle ride fare' },
                  { value: String(availableRiders.length), label: 'Online riders right now' },
                  { value: '6 Services', label: 'Rides, parcel, food, grocery' },
                  { value: `${municipalities.filter((m) => m.isActive).length} Towns`, label: 'Active North Cotabato hubs' },
                ].map((stat) => (
                  <div key={stat.label}>
                    <p className="font-mono text-2xl sm:text-3xl font-semibold text-yellow-400 tabular-nums">
                      {stat.value}
                    </p>
                    <p className="text-xs text-neutral-400 mt-1">{stat.label}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Delivery Showcase */}
            <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-14 grid lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6">
                <div className="w-full h-[300px] lg:h-full min-h-[340px] rounded-2xl overflow-hidden bg-neutral-200">
                  <img
                    src={DELIVERY_IMG}
                    alt="Midsayap Pasada courier beside black and yellow delivery motorcycle"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                <h2
                  className="font-display text-3xl font-extrabold text-neutral-950 tracking-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Fast local deliveries across Midsayap and neighboring towns
                </h2>
                <p className="text-neutral-600 leading-relaxed max-w-lg">
                  Send urgent documents, pick up groceries from the market, deliver meals, or move small parcels door-to-door with live GPS tracking and proof of delivery notes.
                </p>
                <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4 pt-2 border-t border-neutral-200 text-sm">
                  {[
                    ['Parcel & Document Express', 'Door-to-door drop-offs with recipient contact tracking.'],
                    ['Food & Grocery Pabili', 'Convenient errand pickup and delivery across barangays.'],
                    ['Real-Time Rider Matching', 'Atomic dispatch assigns the first accepting verified rider.'],
                    ['Flexible Payments', 'Cash, GCash, Maya, Pasada Wallet, and promo vouchers.'],
                  ].map(([title, desc]) => (
                    <div key={title}>
                      <p className="font-display font-bold text-neutral-950">{title}</p>
                      <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">{desc}</p>
                    </div>
                  ))}
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setView('passenger')}
                    className="min-h-[46px] px-6 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold"
                  >
                    Open Booking Map
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {view === 'passenger' && (
          <PassengerApp
            user={user}
            fareConfigs={fareConfigs}
            promos={promos}
            municipalities={municipalities}
            availableRiders={availableRiders}
            savedAddresses={savedAddresses}
            transactions={transactions}
            socket={socket}
            onRequireAuth={() => setShowAuthModal(true)}
            onRefreshMe={refreshMe}
            onToast={showToast}
          />
        )}

        {view === 'rider' && (
          <RiderApp
            user={user}
            municipalities={municipalities}
            socket={socket}
            onRequireAuth={() => setShowAuthModal(true)}
            onToast={showToast}
          />
        )}

        {view === 'admin' && (
          <AdminDashboard
            user={user}
            socket={socket}
            onRequireAuth={() => setShowAuthModal(true)}
            onToast={showToast}
            onBootstrapRefresh={refreshBootstrap}
          />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="bg-white border-t border-neutral-200 mt-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© {new Date().getFullYear()} Midsayap Pasada · North Cotabato, Philippines</p>
          <p className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-neutral-700" />
            Philippine Data Privacy Act (RA 10173) compliant · Powered by Google Maps Platform
          </p>
        </div>
      </footer>

      {/* Auth Modal */}
      {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl px-4 py-3 text-sm font-medium shadow-xl border bg-neutral-950 text-white border-neutral-800">
          <span className={toast.tone === 'err' ? 'text-red-300' : 'text-yellow-400'}>
            {toast.tone === 'err' ? 'Notice: ' : ''}
          </span>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
