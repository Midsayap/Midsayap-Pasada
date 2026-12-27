import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  bookings,
  complaints,
  fareConfigs,
  municipalities,
  promoCodes,
  riders,
  transactions,
  users,
  withdrawalRequests,
} from './schema.ts';

const AVATAR_MARCO = '/src/assets/images/avatar_rider_marco_1798385092123.jpg';
const AVATAR_CARLO = '/src/assets/images/avatar_rider_carlo_1798385093627.jpg';
const AVATAR_ELENA = '/src/assets/images/avatar_passenger_elena_1798385094517.jpg';

export async function ensureSeedData(): Promise<void> {
  // 1. Municipalities (expansion-ready across North Cotabato)
  const muniSeed = [
    { name: 'Midsayap', province: 'North Cotabato', centerLat: 7.1907, centerLng: 124.5345, isActive: true },
    { name: 'Libungan', province: 'North Cotabato', centerLat: 7.2456, centerLng: 124.5204, isActive: true },
    { name: 'Aleosan', province: 'North Cotabato', centerLat: 7.1528, centerLng: 124.5739, isActive: true },
    { name: 'Pigcawayan', province: 'North Cotabato', centerLat: 7.2833, centerLng: 124.4333, isActive: true },
    { name: 'Pikit', province: 'North Cotabato', centerLat: 7.0531, centerLng: 124.6719, isActive: false },
    { name: 'Kabacan', province: 'North Cotabato', centerLat: 7.1066, centerLng: 124.8271, isActive: false },
  ];
  for (const m of muniSeed) {
    await db.insert(municipalities).values(m).onConflictDoNothing({ target: municipalities.name });
  }

  // 2. Fare Configs
  const fareSeed = [
    { serviceType: 'ride', label: 'Pasada Moto Ride', baseFare: 30, minimumFare: 35, perKmRate: 10, bookingFee: 5, commissionRate: 0.15, peakMultiplier: 1.25, isPeakActive: false },
    { serviceType: 'parcel', label: 'Parcel Delivery', baseFare: 35, minimumFare: 40, perKmRate: 12, bookingFee: 5, commissionRate: 0.15, peakMultiplier: 1.2, isPeakActive: false },
    { serviceType: 'document', label: 'Document Express', baseFare: 40, minimumFare: 45, perKmRate: 10, bookingFee: 5, commissionRate: 0.15, peakMultiplier: 1.2, isPeakActive: false },
    { serviceType: 'food', label: 'Food Delivery', baseFare: 45, minimumFare: 50, perKmRate: 12, bookingFee: 8, commissionRate: 0.15, peakMultiplier: 1.25, isPeakActive: false },
    { serviceType: 'grocery', label: 'Grocery Pabili', baseFare: 55, minimumFare: 65, perKmRate: 14, bookingFee: 10, commissionRate: 0.15, peakMultiplier: 1.2, isPeakActive: false },
    { serviceType: 'small_item', label: 'Small Item Delivery', baseFare: 35, minimumFare: 40, perKmRate: 11, bookingFee: 5, commissionRate: 0.15, peakMultiplier: 1.2, isPeakActive: false },
  ];
  for (const fc of fareSeed) {
    await db.insert(fareConfigs).values(fc).onConflictDoNothing({ target: fareConfigs.serviceType });
  }

  // 3. Promo Codes
  const promoSeed = [
    { code: 'PASADA20', description: '₱20 off your next ride or delivery', discountType: 'fixed', discountValue: 20, minFare: 50, maxDiscount: 20, serviceScope: 'all', usageCount: 18, maxUses: 500, isActive: true },
    { code: 'MIDSAYAP15', description: '15% discount for local rides (up to ₱40)', discountType: 'percent', discountValue: 15, minFare: 40, maxDiscount: 40, serviceScope: 'ride', usageCount: 42, maxUses: 300, isActive: true },
    { code: 'DELIVER10', description: '₱10 off parcel, food, or grocery delivery', discountType: 'fixed', discountValue: 10, minFare: 45, maxDiscount: 10, serviceScope: 'delivery', usageCount: 9, maxUses: 250, isActive: true },
  ];
  for (const p of promoSeed) {
    await db.insert(promoCodes).values(p).onConflictDoNothing({ target: promoCodes.code });
  }

  // 4. Sample Fleet & Operational History (only once when riders table is empty)
  const [{ value: riderCount }] = await db.select({ value: count() }).from(riders);
  if (riderCount > 0) return;

  const sampleUsers = [
    { uid: 'seed-rider-marco', email: 'marco.santos@midsayappasada.example', fullName: 'Marco Santos', phone: '09171234501', phoneVerified: true, role: 'rider', avatarUrl: AVATAR_MARCO, walletBalance: 1420 },
    { uid: 'seed-rider-carlo', email: 'carlo.mendoza@midsayappasada.example', fullName: 'Carlo Mendoza', phone: '09181234502', phoneVerified: true, role: 'rider', avatarUrl: AVATAR_CARLO, walletBalance: 980 },
    { uid: 'seed-rider-jayson', email: 'jayson.delacruz@midsayappasada.example', fullName: 'Jayson Dela Cruz', phone: '09201234503', phoneVerified: true, role: 'rider', avatarUrl: AVATAR_MARCO, walletBalance: 640 },
    { uid: 'seed-rider-rico', email: 'rico.navarro@midsayappasada.example', fullName: 'Rico Navarro', phone: '09271234504', phoneVerified: true, role: 'rider', avatarUrl: AVATAR_CARLO, walletBalance: 0 },
    { uid: 'seed-passenger-elena', email: 'elena.reyes@midsayappasada.example', fullName: 'Elena Reyes', phone: '09175551234', phoneVerified: true, role: 'passenger', avatarUrl: AVATAR_ELENA, emergencyContactName: 'Liza Reyes', emergencyContactPhone: '09175559876', walletBalance: 350 },
    { uid: 'seed-passenger-paolo', email: 'paolo.garcia@midsayappasada.example', fullName: 'Paolo Garcia', phone: '09185552211', phoneVerified: true, role: 'passenger', avatarUrl: '', emergencyContactName: 'Ramon Garcia', emergencyContactPhone: '09185559900', walletBalance: 120 },
  ];

  const insertedUsers: Record<string, number> = {};
  for (const u of sampleUsers) {
    const [row] = await db
      .insert(users)
      .values(u)
      .onConflictDoUpdate({ target: users.uid, set: { fullName: u.fullName } })
      .returning({ id: users.id, uid: users.uid });
    insertedUsers[row.uid] = row.id;
  }

  const riderSeed = [
    {
      userId: insertedUsers['seed-rider-marco'],
      fullName: 'Marco Santos',
      phone: '09171234501',
      email: 'marco.santos@midsayappasada.example',
      completeAddress: 'Poblacion 1, Midsayap, North Cotabato',
      avatarUrl: AVATAR_MARCO,
      govIdNumber: 'PHL-4402-8812-1',
      licenseNumber: 'M04-21-009842',
      orCrNumber: 'OR-884210 / CR-55210',
      insurancePolicy: 'CTPL-2026-8841',
      motorcycleBrand: 'Honda',
      motorcycleModel: 'Click 125i',
      motorcycleColor: 'Matte Black / Yellow',
      plateNumber: 'MC 4821 LA',
      verificationStatus: 'approved',
      isOnline: true,
      isOnTrip: false,
      currentLat: 7.1918,
      currentLng: 124.5326,
      ratingAvg: 4.9,
      ratingCount: 142,
      completedTrips: 168,
      walletBalance: 1420,
      municipality: 'Midsayap',
    },
    {
      userId: insertedUsers['seed-rider-carlo'],
      fullName: 'Carlo Mendoza',
      phone: '09181234502',
      email: 'carlo.mendoza@midsayappasada.example',
      completeAddress: 'Poblacion 4, Midsayap, North Cotabato',
      avatarUrl: AVATAR_CARLO,
      govIdNumber: 'PHL-4402-5519-4',
      licenseNumber: 'M04-22-014201',
      orCrNumber: 'OR-774102 / CR-31892',
      insurancePolicy: 'CTPL-2026-3910',
      motorcycleBrand: 'Yamaha',
      motorcycleModel: 'Mio Aerox 155',
      motorcycleColor: 'Obsidian Black',
      plateNumber: 'MC 7390 LB',
      verificationStatus: 'approved',
      isOnline: true,
      isOnTrip: false,
      currentLat: 7.1879,
      currentLng: 124.5382,
      ratingAvg: 4.8,
      ratingCount: 98,
      completedTrips: 112,
      walletBalance: 980,
      municipality: 'Midsayap',
    },
    {
      userId: insertedUsers['seed-rider-jayson'],
      fullName: 'Jayson Dela Cruz',
      phone: '09201234503',
      email: 'jayson.delacruz@midsayappasada.example',
      completeAddress: 'Poblacion 8, Midsayap, North Cotabato',
      avatarUrl: AVATAR_MARCO,
      govIdNumber: 'PHL-4402-9910-8',
      licenseNumber: 'M04-23-021145',
      orCrNumber: 'OR-661209 / CR-41029',
      insurancePolicy: 'CTPL-2026-5012',
      motorcycleBrand: 'Suzuki',
      motorcycleModel: 'Burgman Street',
      motorcycleColor: 'Pearl White',
      plateNumber: 'MC 1924 LC',
      verificationStatus: 'approved',
      isOnline: true,
      isOnTrip: false,
      currentLat: 7.1945,
      currentLng: 124.5378,
      ratingAvg: 4.9,
      ratingCount: 64,
      completedTrips: 75,
      walletBalance: 640,
      municipality: 'Midsayap',
    },
    {
      userId: insertedUsers['seed-rider-rico'],
      fullName: 'Rico Navarro',
      phone: '09271234504',
      email: 'rico.navarro@midsayappasada.example',
      completeAddress: 'Bual Norte, Midsayap, North Cotabato',
      avatarUrl: AVATAR_CARLO,
      govIdNumber: 'PHL-4402-3301-2',
      licenseNumber: 'M04-24-031882',
      orCrNumber: 'OR-991023 / CR-88321',
      insurancePolicy: 'CTPL-2026-9914',
      motorcycleBrand: 'Honda',
      motorcycleModel: 'Beat FI',
      motorcycleColor: 'Safety Yellow',
      plateNumber: 'MC 6012 LD',
      verificationStatus: 'pending',
      isOnline: false,
      isOnTrip: false,
      currentLat: 7.1852,
      currentLng: 124.5295,
      ratingAvg: 5.0,
      ratingCount: 0,
      completedTrips: 0,
      walletBalance: 0,
      municipality: 'Midsayap',
    },
  ];

  const insertedRiders: number[] = [];
  for (const r of riderSeed) {
    const [row] = await db.insert(riders).values(r).returning({ id: riders.id });
    insertedRiders.push(row.id);
  }

  // Historical completed bookings for meaningful Admin analytics & charts
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const bookingSamples = [
    { code: 'MP-2612-1001', p: insertedUsers['seed-passenger-elena'], r: insertedRiders[0], kind: 'ride', serviceType: 'ride', dist: 2.8, total: 63, comm: 9.45, net: 53.55, pay: 'gcash', status: 'completed', daysAgo: 5, pickup: 'Zone A Pickup Point, Midsayap', dropoff: 'Zone B Dropoff Point, Midsayap' },
    { code: 'MP-2612-1002', p: insertedUsers['seed-passenger-paolo'], r: insertedRiders[1], kind: 'delivery', serviceType: 'parcel', dist: 4.1, total: 89, comm: 13.35, net: 75.65, pay: 'cash', status: 'completed', daysAgo: 4, pickup: 'North Sector Hub, Midsayap', dropoff: 'East Residential Sector, Midsayap' },
    { code: 'MP-2612-1003', p: insertedUsers['seed-passenger-elena'], r: insertedRiders[0], kind: 'delivery', serviceType: 'food', dist: 1.9, total: 76, comm: 11.4, net: 64.6, pay: 'maya', status: 'completed', daysAgo: 3, pickup: 'Central Avenue, Midsayap', dropoff: 'West District, Midsayap' },
    { code: 'MP-2612-1004', p: insertedUsers['seed-passenger-paolo'], r: insertedRiders[2], kind: 'ride', serviceType: 'ride', dist: 5.4, total: 89, comm: 13.35, net: 75.65, pay: 'wallet', status: 'completed', daysAgo: 2, pickup: 'South Highway Stop, Midsayap', dropoff: 'Town Center, Midsayap' },
    { code: 'MP-2612-1005', p: insertedUsers['seed-passenger-elena'], r: insertedRiders[1], kind: 'delivery', serviceType: 'grocery', dist: 3.2, total: 110, comm: 16.5, net: 93.5, pay: 'gcash', status: 'completed', daysAgo: 1, pickup: 'Central Market Zone, Midsayap', dropoff: 'Poblacion Area, Midsayap' },
    { code: 'MP-2612-1006', p: insertedUsers['seed-passenger-paolo'], r: insertedRiders[0], kind: 'ride', serviceType: 'ride', dist: 2.2, total: 57, comm: 8.55, net: 48.45, pay: 'cash', status: 'completed', daysAgo: 0, pickup: 'Town Center East, Midsayap', dropoff: 'Highway Crossing, Midsayap' },
    { code: 'MP-2612-1007', p: insertedUsers['seed-passenger-elena'], r: null, kind: 'ride', serviceType: 'ride', dist: 3.0, total: 65, comm: 9.75, net: 55.25, pay: 'cash', status: 'cancelled', daysAgo: 1, pickup: 'West Sector, Midsayap', dropoff: 'Central Zone, Midsayap' },
  ];

  for (const b of bookingSamples) {
    const createdAt = new Date(now - b.daysAgo * dayMs);
    const [bk] = await db
      .insert(bookings)
      .values({
        bookingCode: b.code,
        passengerId: b.p,
        riderId: b.r,
        kind: b.kind,
        serviceType: b.serviceType,
        municipality: 'Midsayap',
        status: b.status,
        pickupAddress: b.pickup,
        pickupLat: 7.189 + Math.random() * 0.005,
        pickupLng: 124.531 + Math.random() * 0.006,
        dropoffAddress: b.dropoff,
        dropoffLat: 7.192 + Math.random() * 0.006,
        dropoffLng: 124.536 + Math.random() * 0.006,
        distanceKm: b.dist,
        durationMin: Math.max(5, Math.round(b.dist * 3)),
        baseFare: 30,
        distanceFare: Math.round((b.total - 35) * 100) / 100,
        bookingFee: 5,
        totalFare: b.total,
        commissionAmount: b.comm,
        riderNetEarnings: b.net,
        paymentMethod: b.pay,
        paymentStatus: b.status === 'completed' ? 'paid' : 'pending',
        paymentReference: b.status === 'completed' ? `REF-${b.code}` : '',
        shareToken: `shr-${b.code.toLowerCase()}`,
        passengerRating: b.status === 'completed' ? 5 : null,
        passengerReview: b.status === 'completed' ? 'Fast and safe ride!' : '',
        completedAt: b.status === 'completed' ? createdAt : null,
        cancelledAt: b.status === 'cancelled' ? createdAt : null,
        cancellationReason: b.status === 'cancelled' ? 'Passenger changed schedule' : '',
        cancelledBy: b.status === 'cancelled' ? 'passenger' : '',
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: bookings.id });

    if (b.status === 'completed' && b.r) {
      await db.insert(transactions).values([
        {
          userId: b.p,
          riderId: b.r,
          bookingId: bk.id,
          type: 'ride_payment',
          method: b.pay,
          amount: b.total,
          status: 'completed',
          referenceCode: `PAY-${b.code}`,
          notes: `Payment for ${b.code}`,
          createdAt,
        },
        {
          userId: b.p,
          riderId: b.r,
          bookingId: bk.id,
          type: 'commission',
          method: b.pay,
          amount: b.comm,
          status: 'completed',
          referenceCode: `COM-${b.code}`,
          notes: `Platform commission for ${b.code}`,
          createdAt,
        },
        {
          userId: b.p,
          riderId: b.r,
          bookingId: bk.id,
          type: 'rider_earning',
          method: b.pay,
          amount: b.net,
          status: 'completed',
          referenceCode: `ERN-${b.code}`,
          notes: `Net rider earnings for ${b.code}`,
          createdAt,
        },
      ]);
    }
  }

  // Sample Withdrawal Request
  await db.insert(withdrawalRequests).values({
    riderId: insertedRiders[0],
    amount: 500,
    payoutMethod: 'gcash',
    accountName: 'Marco Santos',
    accountNumber: '09171234501',
    status: 'pending',
    adminNote: '',
  });

  // Sample Complaint
  await db.insert(complaints).values({
    reporterUserId: insertedUsers['seed-passenger-paolo'],
    reporterName: 'Paolo Garcia',
    category: 'app_support',
    subject: 'Requesting service coverage in Barangay Bual Sur',
    description: 'Would love faster rider availability during early morning hours near Bual Sur.',
    severity: 'normal',
    status: 'open',
  });
}

export async function isInitialAdminEmail(email: string): Promise<boolean> {
  const configured = (process.env['ADMIN_EMAILS'] || 'rodriguezrachiel@gmail.com')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return configured.includes(email.toLowerCase());
}

export async function getAdminUserIds(): Promise<number[]> {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin'));
  return rows.map((r) => r.id);
}
