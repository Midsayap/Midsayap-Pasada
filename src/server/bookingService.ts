import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  bookings,
  fareConfigs,
  notifications,
  promoCodes,
  riders,
  transactions,
  users,
} from '../db/schema.ts';
import { isInitialAdminEmail } from '../db/seed.ts';
import type { FareConfig, PromoCode, PublicRiderMarker } from '../shared/types.ts';

export function generateCode(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  fullName?: string,
  avatarUrl?: string,
) {
  try {
    const cleanEmail = email || `${uid}@user.midsayappasada.local`;
    const isAdmin = await isInitialAdminEmail(cleanEmail);
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const updates: Record<string, unknown> = { email: cleanEmail, updatedAt: new Date() };
      if (!existing[0].fullName && fullName) updates.fullName = fullName;
      if (!existing[0].avatarUrl && avatarUrl) updates.avatarUrl = avatarUrl;
      if (isAdmin && existing[0].role !== 'admin') updates.role = 'admin';
      const [updated] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, existing[0].id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: fullName || cleanEmail.split('@')[0],
        avatarUrl: avatarUrl || '',
        role: isAdmin ? 'admin' : 'passenger',
        walletBalance: 250, // starter promo wallet balance for testing wallet checkout
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: cleanEmail, updatedAt: new Date() },
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to sync account right now.', { cause: error });
  }
}

export async function logAudit(
  actorUid: string,
  actorEmail: string,
  action: string,
  targetType: string,
  targetId = '',
  details = '',
) {
  try {
    await db.insert(auditLogs).values({
      actorUid,
      actorEmail,
      action,
      targetType,
      targetId: String(targetId),
      details,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function pushNotification(
  userId: number,
  title: string,
  message: string,
  type = 'booking',
  linkBookingId?: number,
) {
  try {
    const [note] = await db
      .insert(notifications)
      .values({
        userId,
        title,
        message,
        type,
        linkBookingId: linkBookingId ?? null,
      })
      .returning();
    return note;
  } catch (err) {
    console.error('Notification insert failed:', err);
    return null;
  }
}

export async function getAllFareConfigs(): Promise<FareConfig[]> {
  const rows = await db.select().from(fareConfigs).orderBy(fareConfigs.id);
  return rows.map((r) => ({
    ...r,
    serviceType: r.serviceType as FareConfig['serviceType'],
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function getPromoByCode(code: string): Promise<PromoCode | null> {
  const cleaned = code.trim().toUpperCase();
  if (!cleaned) return null;
  const rows = await db
    .select()
    .from(promoCodes)
    .where(eq(promoCodes.code, cleaned))
    .limit(1);
  const p = rows[0];
  if (!p) return null;
  return {
    ...p,
    discountType: p.discountType as 'fixed' | 'percent',
    serviceScope: p.serviceScope as 'all' | 'ride' | 'delivery',
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
  };
}

export async function getPublicAvailableRiders(): Promise<PublicRiderMarker[]> {
  const rows = await db
    .select()
    .from(riders)
    .where(and(eq(riders.verificationStatus, 'approved'), eq(riders.isOnline, true)))
    .orderBy(desc(riders.lastLocationAt));
  return rows.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    avatarUrl: r.avatarUrl,
    motorcycleBrand: r.motorcycleBrand,
    motorcycleModel: r.motorcycleModel,
    motorcycleColor: r.motorcycleColor,
    plateNumber: r.plateNumber,
    ratingAvg: r.ratingAvg,
    completedTrips: r.completedTrips,
    currentLat: r.currentLat,
    currentLng: r.currentLng,
    isOnTrip: r.isOnTrip,
    isOnline: r.isOnline,
    municipality: r.municipality,
  }));
}

export async function hydrateBooking(bookingId: number) {
  const rows = await db
    .select()
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  const b = rows[0];
  if (!b) return null;

  const [passenger] = await db
    .select({ fullName: users.fullName, phone: users.phone, email: users.email })
    .from(users)
    .where(eq(users.id, b.passengerId))
    .limit(1);

  let riderInfo: PublicRiderMarker | null = null;
  if (b.riderId) {
    const [r] = await db.select().from(riders).where(eq(riders.id, b.riderId)).limit(1);
    if (r) {
      riderInfo = {
        id: r.id,
        fullName: r.fullName,
        avatarUrl: r.avatarUrl,
        motorcycleBrand: r.motorcycleBrand,
        motorcycleModel: r.motorcycleModel,
        motorcycleColor: r.motorcycleColor,
        plateNumber: r.plateNumber,
        ratingAvg: r.ratingAvg,
        completedTrips: r.completedTrips,
        currentLat: r.currentLat,
        currentLng: r.currentLng,
        isOnTrip: r.isOnTrip,
        isOnline: r.isOnline,
        municipality: r.municipality,
      };
    }
  }

  return {
    ...b,
    passengerName: passenger?.fullName || passenger?.email || 'Passenger',
    passengerPhone: passenger?.phone || '',
    rider: riderInfo,
    acceptedAt: b.acceptedAt ? b.acceptedAt.toISOString() : null,
    arrivedAt: b.arrivedAt ? b.arrivedAt.toISOString() : null,
    startedAt: b.startedAt ? b.startedAt.toISOString() : null,
    completedAt: b.completedAt ? b.completedAt.toISOString() : null,
    cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
    expiresAt: b.expiresAt ? b.expiresAt.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

/**
 * Atomically assign a booking to a single approved online rider.
 * Uses conditional UPDATE inside a transaction so only ONE rider wins.
 */
export async function atomicAcceptBooking(bookingId: number, riderId: number) {
  return db.transaction(async (tx) => {
    const [rider] = await tx.select().from(riders).where(eq(riders.id, riderId)).limit(1);
    if (!rider || rider.verificationStatus !== 'approved') {
      return { ok: false as const, error: 'Rider account is not approved yet.' };
    }
    if (rider.isOnTrip) {
      return { ok: false as const, error: 'Complete your active booking first.' };
    }

    const [updated] = await tx
      .update(bookings)
      .set({
        riderId,
        status: 'accepted',
        acceptedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(bookings.id, bookingId),
          eq(bookings.status, 'searching'),
          isNull(bookings.riderId),
        ),
      )
      .returning();

    if (!updated) {
      return { ok: false as const, error: 'Booking was already accepted or cancelled.' };
    }

    await tx
      .update(riders)
      .set({ isOnTrip: true, isOnline: true, updatedAt: new Date() })
      .where(eq(riders.id, riderId));

    return { ok: true as const, booking: updated, rider };
  });
}

export async function recordTripCompletionTransactions(bookingId: number) {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    if (!b) return null;

    if (b.paymentMethod === 'wallet' && b.paymentStatus !== 'paid') {
      const [u] = await tx.select().from(users).where(eq(users.id, b.passengerId)).limit(1);
      if (u && u.walletBalance >= b.totalFare) {
        await tx
          .update(users)
          .set({ walletBalance: sql`${users.walletBalance} - ${b.totalFare}`, updatedAt: new Date() })
          .where(eq(users.id, b.passengerId));
      }
    }

    const ref = b.paymentReference || `PAY-${b.bookingCode}`;
    await tx
      .update(bookings)
      .set({ paymentStatus: 'paid', paymentReference: ref, updatedAt: new Date() })
      .where(eq(bookings.id, bookingId));

    await tx.insert(transactions).values([
      {
        userId: b.passengerId,
        riderId: b.riderId,
        bookingId: b.id,
        type: 'ride_payment',
        method: b.paymentMethod,
        amount: b.totalFare,
        status: 'completed',
        referenceCode: ref,
        notes: `${b.kind === 'delivery' ? 'Delivery' : 'Ride'} payment for ${b.bookingCode}`,
      },
      {
        userId: b.passengerId,
        riderId: b.riderId,
        bookingId: b.id,
        type: 'commission',
        method: b.paymentMethod,
        amount: b.commissionAmount,
        status: 'completed',
        referenceCode: `COM-${b.bookingCode}`,
        notes: `Platform commission for ${b.bookingCode}`,
      },
      {
        userId: b.passengerId,
        riderId: b.riderId,
        bookingId: b.id,
        type: 'rider_earning',
        method: b.paymentMethod,
        amount: b.riderNetEarnings,
        status: 'completed',
        referenceCode: `ERN-${b.bookingCode}`,
        notes: `Net rider earnings for ${b.bookingCode}`,
      },
    ]);

    if (b.riderId) {
      await tx
        .update(riders)
        .set({
          completedTrips: sql`${riders.completedTrips} + 1`,
          walletBalance: sql`${riders.walletBalance} + ${b.riderNetEarnings}`,
          isOnTrip: false,
          updatedAt: new Date(),
        })
        .where(eq(riders.id, b.riderId));
    }
    return b;
  });
}

export async function expireStaleBookings(): Promise<number[]> {
  try {
    const expired = await db
      .update(bookings)
      .set({
        status: 'expired',
        cancellationReason: 'No rider accepted within the time window.',
        cancelledBy: 'system',
        cancelledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(bookings.status, 'searching'),
          lte(bookings.expiresAt, new Date()),
        ),
      )
      .returning({ id: bookings.id });
    return expired.map((e) => e.id);
  } catch (err) {
    console.error('Expire stale bookings error:', err);
    return [];
  }
}

export async function getActiveBookingStatuses(): Promise<string[]> {
  return ['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip'];
}

export async function getRiderTodayEarnings(riderId: number) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const startOfMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const completed = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.riderId, riderId), eq(bookings.status, 'completed')))
    .orderBy(desc(bookings.completedAt));

  let today = 0;
  let weekly = 0;
  let monthly = 0;
  let commission = 0;
  let gross = 0;
  for (const b of completed) {
    const t = b.completedAt ? b.completedAt.getTime() : b.createdAt.getTime();
    gross += b.totalFare;
    commission += b.commissionAmount;
    if (t >= startOfDay.getTime()) today += b.riderNetEarnings;
    if (t >= startOfWeek.getTime()) weekly += b.riderNetEarnings;
    if (t >= startOfMonth.getTime()) monthly += b.riderNetEarnings;
  }

  return {
    today: Math.round(today * 100) / 100,
    weekly: Math.round(weekly * 100) / 100,
    monthly: Math.round(monthly * 100) / 100,
    gross: Math.round(gross * 100) / 100,
    commission: Math.round(commission * 100) / 100,
    totalCompleted: completed.length,
    history: completed.slice(0, 25),
  };
}

export async function reassignRiderBookingsIfOffline(riderId: number) {
  const active = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.riderId, riderId),
        inArray(bookings.status, ['accepted', 'en_route_pickup']),
      ),
    );
  for (const b of active) {
    let rejected: number[] = [];
    try {
      rejected = JSON.parse(b.rejectedRiderIds || '[]');
    } catch {
      rejected = [];
    }
    if (!rejected.includes(riderId)) rejected.push(riderId);
    await db
      .update(bookings)
      .set({
        riderId: null,
        status: 'searching',
        rejectedRiderIds: JSON.stringify(rejected),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        updatedAt: new Date(),
      })
      .where(and(eq(bookings.id, b.id), ne(bookings.status, 'completed')));
  }
  return active.map((b) => b.id);
}
