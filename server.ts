import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  auditLogs,
  bookings,
  chatMessages,
  complaints,
  fareConfigs,
  municipalities,
  notifications,
  promoCodes,
  riders,
  savedAddresses,
  transactions,
  users,
  withdrawalRequests,
} from './src/db/schema.ts';
import { ensureSeedData } from './src/db/seed.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  atomicAcceptBooking,
  expireStaleBookings,
  generateCode,
  getAllFareConfigs,
  getOrCreateUser,
  getPromoByCode,
  getPublicAvailableRiders,
  getRiderTodayEarnings,
  hydrateBooking,
  logAudit,
  pushNotification,
  reassignRiderBookingsIfOffline,
  recordTripCompletionTransactions,
} from './src/server/bookingService.ts';
import {
  computeFareBreakdown,
  estimateDurationMin,
  haversineKm,
  type ServiceType,
} from './src/shared/types.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: false },
    path: '/socket.io',
  });

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Socket.IO auth & rooms
  io.on('connection', (socket) => {
    socket.on('auth:join', async (token?: string) => {
      if (!token) return;
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const user = await getOrCreateUser(decoded.uid, decoded.email || '', decoded.name, decoded.picture);
        socket.join(`user:${user.id}`);
        if (user.role === 'admin') {
          socket.join('role:admin');
        }
        const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
        if (rider) {
          socket.join(`rider:${rider.id}`);
          if (rider.verificationStatus === 'approved') {
            socket.join('riders:approved');
          }
        }
        socket.emit('auth:ready', { userId: user.id, role: user.role, riderId: rider?.id || null });
      } catch (err) {
        console.error('Socket auth rejected:', err);
      }
    });

    socket.on('booking:join', (bookingId: number) => {
      if (Number.isInteger(bookingId) && bookingId > 0) {
        socket.join(`booking:${bookingId}`);
      }
    });

    socket.on('booking:leave', (bookingId: number) => {
      if (Number.isInteger(bookingId) && bookingId > 0) {
        socket.leave(`booking:${bookingId}`);
      }
    });
  });

  // Lazy one-time seed check triggered on first API call (no startup DB probe!)
  let seeded = false;
  let seedPromise: Promise<void> | null = null;
  const ensureSeededMiddleware = async (_req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (seeded) return next();
    if (!seedPromise) {
      seedPromise = ensureSeedData()
        .then(() => {
          seeded = true;
        })
        .catch((err) => {
          console.error('Seed failed:', err);
          seedPromise = null;
        });
    }
    await seedPromise;
    next();
  };

  app.use('/api', ensureSeededMiddleware);

  // Periodic expiration check only runs once DB has been seeded lazily
  setInterval(async () => {
    if (!seeded) return;
    const expiredIds = await expireStaleBookings();
    for (const id of expiredIds) {
      const hydrated = await hydrateBooking(id);
      if (hydrated) {
        io.to(`booking:${id}`).to('riders:approved').to('role:admin').emit('booking:updated', hydrated);
      }
    }
  }, 30000);

  // Helper to fetch current DB user
  async function loadUser(req: AuthRequest) {
    const u = req.user!;
    return getOrCreateUser(u.uid, u.email || '', u.name, u.picture);
  }

  async function requireAdmin(req: AuthRequest, res: express.Response, next: express.NextFunction) {
    try {
      const dbUser = await loadUser(req);
      if (dbUser.role !== 'admin') {
        res.status(403).json({ error: 'Administrator access required.' });
        return;
      }
      next();
    } catch (err) {
      console.error('Admin check failed:', err);
      res.status(500).json({ error: 'Unable to verify permissions.' });
    }
  }

  // ---------------- PUBLIC BOOTSTRAP & CONFIG ----------------
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'midsayap-pasada' });
  });

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      const [configs, promos, munis, availableRiders] = await Promise.all([
        getAllFareConfigs(),
        db.select().from(promoCodes).where(eq(promoCodes.isActive, true)).orderBy(promoCodes.id),
        db.select().from(municipalities).orderBy(municipalities.id),
        getPublicAvailableRiders(),
      ]);
      res.json({
        fareConfigs: configs,
        promos,
        municipalities: munis,
        availableRiders,
        integrations: {
          smsOtp: Boolean(process.env['SMS_OTP_API_KEY']),
          paymentGateway: Boolean(process.env['PAYMENT_GATEWAY_SECRET_KEY']),
          googleMaps: true,
        },
      });
    } catch (err) {
      console.error('Bootstrap failed:', err);
      res.status(500).json({ error: 'Failed to load configuration.' });
    }
  });

  // Public read-only shared trip view
  app.get('/api/share/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '');
      const rows = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.shareToken, token))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Shared trip not found.' });
        return;
      }
      const b = await hydrateBooking(rows[0].id);
      if (!b) {
        res.status(404).json({ error: 'Trip not found.' });
        return;
      }
      res.json({
        trip: {
          bookingCode: b.bookingCode,
          kind: b.kind,
          serviceType: b.serviceType,
          status: b.status,
          pickupAddress: b.pickupAddress,
          pickupLat: b.pickupLat,
          pickupLng: b.pickupLng,
          dropoffAddress: b.dropoffAddress,
          dropoffLat: b.dropoffLat,
          dropoffLng: b.dropoffLng,
          distanceKm: b.distanceKm,
          durationMin: b.durationMin,
          rider: b.rider,
          sosTriggered: b.sosTriggered,
        },
      });
    } catch (err) {
      console.error('Share trip lookup failed:', err);
      res.status(500).json({ error: 'Unable to load shared trip.' });
    }
  });

  // Fare estimation endpoint (server authoritative!)
  const estimateSchema = z.object({
    serviceType: z.enum(['ride', 'parcel', 'document', 'food', 'grocery', 'small_item']),
    pickupLat: z.number(),
    pickupLng: z.number(),
    dropoffLat: z.number(),
    dropoffLng: z.number(),
    distanceKm: z.number().positive().max(250).optional(),
    durationMin: z.number().positive().max(600).optional(),
    promoCode: z.string().max(40).optional(),
  });

  app.post('/api/fare/estimate', async (req, res) => {
    try {
      const parsed = estimateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid route parameters.' });
        return;
      }
      const d = parsed.data;
      const configs = await getAllFareConfigs();
      const cfg = configs.find((c) => c.serviceType === d.serviceType);
      if (!cfg) {
        res.status(404).json({ error: 'Service fare config not found.' });
        return;
      }
      const distanceKm = d.distanceKm ?? haversineKm({ lat: d.pickupLat, lng: d.pickupLng }, { lat: d.dropoffLat, lng: d.dropoffLng });
      const durationMin = d.durationMin ?? estimateDurationMin(distanceKm);
      const promo = d.promoCode ? await getPromoByCode(d.promoCode) : null;
      const estimate = computeFareBreakdown(cfg, distanceKm, durationMin, promo);
      if (d.promoCode && !promo) {
        estimate.promoError = 'Promo code not found.';
      }
      res.json({ estimate });
    } catch (err) {
      console.error('Fare estimate failed:', err);
      res.status(500).json({ error: 'Unable to estimate fare.' });
    }
  });

  // ---------------- AUTHENTICATED USER PROFILE & OTP ----------------
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await loadUser(req);
      const [addresses, riderRows, userNotes, userTx] = await Promise.all([
        db.select().from(savedAddresses).where(eq(savedAddresses.userId, user.id)).orderBy(desc(savedAddresses.id)),
        db.select().from(riders).where(eq(riders.userId, user.id)).limit(1),
        db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.id)).limit(25),
        db.select().from(transactions).where(eq(transactions.userId, user.id)).orderBy(desc(transactions.id)).limit(25),
      ]);
      res.json({
        user,
        rider: riderRows[0] || null,
        savedAddresses: addresses,
        notifications: userNotes,
        transactions: userTx,
      });
    } catch (err) {
      console.error('Fetch /api/me failed:', err);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  app.put('/api/me/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        fullName: z.string().min(1).max(120).optional(),
        phone: z.string().max(25).optional(),
        emergencyContactName: z.string().max(120).optional(),
        emergencyContactPhone: z.string().max(25).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid profile details.' });
        return;
      }
      const user = await loadUser(req);
      const [updated] = await db
        .update(users)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      res.json({ user: updated });
    } catch (err) {
      console.error('Profile update failed:', err);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // Phone verification (SMS OTP gateway ready; demo OTP code clearly flagged when SMS_OTP_API_KEY unset)
  const pendingOtps: Record<number, { phone: string; code: string; expiresAt: number }> = {};

  app.post('/api/me/phone/send-otp', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({ phone: z.string().min(9).max(20) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a valid Philippine mobile number.' });
        return;
      }
      const user = await loadUser(req);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      pendingOtps[user.id] = { phone: parsed.data.phone, code, expiresAt: Date.now() + 5 * 60 * 1000 };
      const smsLive = Boolean(process.env['SMS_OTP_API_KEY']);
      res.json({
        sent: true,
        smsLive,
        devCode: smsLive ? undefined : code,
        message: smsLive
          ? 'Verification code sent via SMS.'
          : 'Sandbox OTP ready (configure SMS_OTP_API_KEY for live SMS delivery).',
      });
    } catch (err) {
      console.error('Send OTP failed:', err);
      res.status(500).json({ error: 'Unable to send OTP.' });
    }
  });

  app.post('/api/me/phone/verify-otp', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({ code: z.string().length(6) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter the 6-digit code.' });
        return;
      }
      const user = await loadUser(req);
      const entry = pendingOtps[user.id];
      if (!entry || entry.expiresAt < Date.now() || entry.code !== parsed.data.code) {
        res.status(400).json({ error: 'Invalid or expired verification code.' });
        return;
      }
      delete pendingOtps[user.id];
      const [updated] = await db
        .update(users)
        .set({ phone: entry.phone, phoneVerified: true, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      res.json({ user: updated });
    } catch (err) {
      console.error('Verify OTP failed:', err);
      res.status(500).json({ error: 'Verification failed.' });
    }
  });

  app.post('/api/me/addresses', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        label: z.string().min(1).max(40),
        address: z.string().min(3).max(240),
        lat: z.number(),
        lng: z.number(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid address details.' });
        return;
      }
      const user = await loadUser(req);
      const [addr] = await db
        .insert(savedAddresses)
        .values({ userId: user.id, ...parsed.data })
        .returning();
      res.json({ address: addr });
    } catch (err) {
      console.error('Add address failed:', err);
      res.status(500).json({ error: 'Failed to save address.' });
    }
  });

  app.delete('/api/me/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const user = await loadUser(req);
      await db
        .delete(savedAddresses)
        .where(and(eq(savedAddresses.id, id), eq(savedAddresses.userId, user.id)));
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete address failed:', err);
      res.status(500).json({ error: 'Failed to remove address.' });
    }
  });

  app.post('/api/me/wallet/topup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        amount: z.number().min(50).max(10000),
        method: z.enum(['gcash', 'maya']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Top-up amount must be between ₱50 and ₱10,000.' });
        return;
      }
      const user = await loadUser(req);
      const ref = generateCode(parsed.data.method.toUpperCase());
      const [updated] = await db
        .update(users)
        .set({ walletBalance: sql`${users.walletBalance} + ${parsed.data.amount}`, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      await db.insert(transactions).values({
        userId: user.id,
        type: 'wallet_topup',
        method: parsed.data.method,
        amount: parsed.data.amount,
        status: 'completed',
        referenceCode: ref,
        notes: `Pasada Wallet top-up via ${parsed.data.method.toUpperCase()}${process.env['PAYMENT_GATEWAY_SECRET_KEY'] ? '' : ' (sandbox)'}`,
      });
      const note = await pushNotification(user.id, 'Wallet Topped Up', `₱${parsed.data.amount.toFixed(2)} added via ${parsed.data.method.toUpperCase()}.`, 'payment');
      if (note) io.to(`user:${user.id}`).emit('notification:new', note);
      res.json({
        user: updated,
        referenceCode: ref,
        gatewayLive: Boolean(process.env['PAYMENT_GATEWAY_SECRET_KEY']),
      });
    } catch (err) {
      console.error('Wallet top-up failed:', err);
      res.status(500).json({ error: 'Failed to top up wallet.' });
    }
  });

  app.post('/api/me/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await loadUser(req);
      await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, user.id));
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark notifications read failed:', err);
      res.status(500).json({ error: 'Failed to update notifications.' });
    }
  });

  // ---------------- BOOKINGS (RIDE & DELIVERY) ----------------
  app.get('/api/bookings/mine', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await loadUser(req);
      const rows = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.passengerId, user.id))
        .orderBy(desc(bookings.createdAt))
        .limit(40);
      const hydrated = await Promise.all(rows.map((r) => hydrateBooking(r.id)));
      res.json({ bookings: hydrated.filter(Boolean) });
    } catch (err) {
      console.error('Fetch passenger bookings failed:', err);
      res.status(500).json({ error: 'Failed to load bookings.' });
    }
  });

  const createBookingSchema = z.object({
    kind: z.enum(['ride', 'delivery']),
    serviceType: z.enum(['ride', 'parcel', 'document', 'food', 'grocery', 'small_item']),
    municipality: z.string().min(2).max(60).default('Midsayap'),
    pickupAddress: z.string().min(3).max(240),
    pickupLat: z.number(),
    pickupLng: z.number(),
    dropoffAddress: z.string().min(3).max(240),
    dropoffLat: z.number(),
    dropoffLng: z.number(),
    distanceKm: z.number().positive().max(250).optional(),
    durationMin: z.number().positive().max(600).optional(),
    paymentMethod: z.enum(['cash', 'gcash', 'maya', 'wallet']),
    promoCode: z.string().max(40).optional(),
    recipientName: z.string().max(120).optional(),
    recipientPhone: z.string().max(25).optional(),
    deliveryInstructions: z.string().max(400).optional(),
  });

  app.post('/api/bookings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const parsed = createBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete all booking fields.' });
        return;
      }
      const user = await loadUser(req);
      if (user.isSuspended) {
        res.status(403).json({ error: 'Your account is currently suspended.' });
        return;
      }

      const d = parsed.data;
      const configs = await getAllFareConfigs();
      const cfg = configs.find((c) => c.serviceType === d.serviceType);
      if (!cfg) {
        res.status(400).json({ error: 'Invalid service type.' });
        return;
      }
      const distanceKm = d.distanceKm ?? haversineKm({ lat: d.pickupLat, lng: d.pickupLng }, { lat: d.dropoffLat, lng: d.dropoffLng });
      const durationMin = d.durationMin ?? estimateDurationMin(distanceKm);
      const promo = d.promoCode ? await getPromoByCode(d.promoCode) : null;
      const fare = computeFareBreakdown(cfg, distanceKm, durationMin, promo);

      if (d.paymentMethod === 'wallet' && user.walletBalance < fare.totalFare) {
        res.status(400).json({ error: 'Insufficient Pasada Wallet balance. Top up or choose another payment method.' });
        return;
      }

      const code = generateCode('MP');
      const shareToken = generateCode('SHR').toLowerCase();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      const [created] = await db
        .insert(bookings)
        .values({
          bookingCode: code,
          passengerId: user.id,
          kind: d.kind,
          serviceType: d.serviceType,
          municipality: d.municipality,
          status: 'searching',
          pickupAddress: d.pickupAddress,
          pickupLat: d.pickupLat,
          pickupLng: d.pickupLng,
          dropoffAddress: d.dropoffAddress,
          dropoffLat: d.dropoffLat,
          dropoffLng: d.dropoffLng,
          distanceKm: fare.distanceKm,
          durationMin: fare.durationMin,
          baseFare: fare.baseFare,
          distanceFare: fare.distanceFare,
          bookingFee: fare.bookingFee,
          peakSurcharge: fare.peakSurcharge,
          discountAmount: fare.discountAmount,
          totalFare: fare.totalFare,
          commissionAmount: fare.commissionAmount,
          riderNetEarnings: fare.riderNetEarnings,
          promoCode: fare.promoApplied,
          paymentMethod: d.paymentMethod,
          paymentStatus: 'pending',
          recipientName: d.recipientName || '',
          recipientPhone: d.recipientPhone || '',
          deliveryInstructions: d.deliveryInstructions || '',
          shareToken,
          expiresAt,
        })
        .returning();

      if (fare.promoApplied && promo) {
        await db
          .update(promoCodes)
          .set({ usageCount: sql`${promoCodes.usageCount} + 1` })
          .where(eq(promoCodes.id, promo.id));
      }

      const hydrated = await hydrateBooking(created.id);
      io.to('riders:approved').to('role:admin').to(`user:${user.id}`).emit('booking:created', hydrated);
      const note = await pushNotification(
        user.id,
        'Booking Placed',
        `Searching nearby riders for ${code} (${d.pickupAddress} → ${d.dropoffAddress}).`,
        'booking',
        created.id,
      );
      if (note) io.to(`user:${user.id}`).emit('notification:new', note);

      res.status(201).json({ booking: hydrated });
    } catch (err) {
      console.error('Create booking failed:', err);
      res.status(500).json({ error: 'Unable to place booking right now.' });
    }
  });

  app.get('/api/bookings/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const user = await loadUser(req);
      const hydrated = await hydrateBooking(id);
      if (!hydrated) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      const allowed =
        user.role === 'admin' ||
        hydrated.passengerId === user.id ||
        (rider && hydrated.riderId === rider.id) ||
        (rider && rider.verificationStatus === 'approved' && hydrated.status === 'searching');
      if (!allowed) {
        res.status(403).json({ error: 'Not authorized to view this booking.' });
        return;
      }
      const msgs = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.bookingId, id))
        .orderBy(chatMessages.createdAt);
      res.json({ booking: hydrated, messages: msgs });
    } catch (err) {
      console.error('Fetch booking failed:', err);
      res.status(500).json({ error: 'Failed to load booking.' });
    }
  });

  app.post('/api/bookings/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const reason = String(req.body?.reason || 'Cancelled by user').slice(0, 240);
      const user = await loadUser(req);
      const [b] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
      if (!b) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      const isPassenger = b.passengerId === user.id;
      const isAssignedRider = Boolean(rider && b.riderId === rider.id);
      if (!isPassenger && !isAssignedRider && user.role !== 'admin') {
        res.status(403).json({ error: 'Not authorized to cancel this booking.' });
        return;
      }
      if (['completed', 'cancelled', 'expired'].includes(b.status)) {
        res.status(400).json({ error: 'This booking is already closed.' });
        return;
      }
      await db
        .update(bookings)
        .set({
          status: 'cancelled',
          cancellationReason: reason,
          cancelledBy: isAssignedRider ? 'rider' : isPassenger ? 'passenger' : 'admin',
          cancelledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, id));

      if (b.riderId) {
        await db.update(riders).set({ isOnTrip: false, updatedAt: new Date() }).where(eq(riders.id, b.riderId));
      }

      const hydrated = await hydrateBooking(id);
      io.to(`booking:${id}`).to('riders:approved').to('role:admin').to(`user:${b.passengerId}`).emit('booking:updated', hydrated);
      res.json({ booking: hydrated });
    } catch (err) {
      console.error('Cancel booking failed:', err);
      res.status(500).json({ error: 'Unable to cancel booking.' });
    }
  });

  app.post('/api/bookings/:id/sos', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const user = await loadUser(req);
      const [b] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
      if (!b || b.passengerId !== user.id) {
        res.status(403).json({ error: 'Not authorized for this trip.' });
        return;
      }
      await db.update(bookings).set({ sosTriggered: true, updatedAt: new Date() }).where(eq(bookings.id, id));
      await db.insert(complaints).values({
        bookingId: id,
        reporterUserId: user.id,
        reporterName: user.fullName || user.email,
        category: 'safety',
        subject: `SOS Alert triggered on ${b.bookingCode}`,
        description: `Emergency contact: ${user.emergencyContactName || 'Not set'} (${user.emergencyContactPhone || 'N/A'}). Coordinates: ${b.pickupLat.toFixed(4)}, ${b.pickupLng.toFixed(4)} → ${b.dropoffLat.toFixed(4)}, ${b.dropoffLng.toFixed(4)}.`,
        severity: 'critical',
        status: 'open',
      });
      const hydrated = await hydrateBooking(id);
      io.to('role:admin').to(`booking:${id}`).emit('sos:alert', {
        bookingId: id,
        bookingCode: b.bookingCode,
        passengerName: user.fullName || user.email,
      });
      io.to(`booking:${id}`).to('role:admin').emit('booking:updated', hydrated);
      res.json({ ok: true, booking: hydrated });
    } catch (err) {
      console.error('SOS failed:', err);
      res.status(500).json({ error: 'Failed to trigger emergency alert.' });
    }
  });

  app.post('/api/bookings/:id/rate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        rating: z.number().int().min(1).max(5),
        review: z.string().max(400).default(''),
        by: z.enum(['passenger', 'rider']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid rating.' });
        return;
      }
      const user = await loadUser(req);
      const [b] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
      if (!b || b.status !== 'completed') {
        res.status(400).json({ error: 'Only completed bookings can be rated.' });
        return;
      }
      if (parsed.data.by === 'passenger' && b.passengerId === user.id) {
        await db
          .update(bookings)
          .set({ passengerRating: parsed.data.rating, passengerReview: parsed.data.review, updatedAt: new Date() })
          .where(eq(bookings.id, id));
        if (b.riderId) {
          const [r] = await db.select().from(riders).where(eq(riders.id, b.riderId)).limit(1);
          if (r) {
            const newCount = r.ratingCount + 1;
            const newAvg = Math.round(((r.ratingAvg * r.ratingCount + parsed.data.rating) / newCount) * 100) / 100;
            await db.update(riders).set({ ratingAvg: newAvg, ratingCount: newCount }).where(eq(riders.id, r.id));
          }
        }
      } else {
        const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
        if (!rider || b.riderId !== rider.id) {
          res.status(403).json({ error: 'Not authorized to rate.' });
          return;
        }
        await db
          .update(bookings)
          .set({ riderRating: parsed.data.rating, riderReview: parsed.data.review, updatedAt: new Date() })
          .where(eq(bookings.id, id));
      }
      const hydrated = await hydrateBooking(id);
      res.json({ booking: hydrated });
    } catch (err) {
      console.error('Rating failed:', err);
      res.status(500).json({ error: 'Failed to submit rating.' });
    }
  });

  // In-App Booking Chat
  app.get('/api/bookings/:id/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const user = await loadUser(req);
      const [b] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
      if (!b) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      const allowed = user.role === 'admin' || b.passengerId === user.id || Boolean(rider && b.riderId === rider.id);
      if (!allowed) {
        res.status(403).json({ error: 'Not authorized to view this chat.' });
        return;
      }
      const msgs = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.bookingId, id))
        .orderBy(chatMessages.createdAt);
      res.json({ messages: msgs });
    } catch (err) {
      console.error('Fetch chat failed:', err);
      res.status(500).json({ error: 'Failed to load chat messages.' });
    }
  });

  app.post('/api/bookings/:id/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const body = String(req.body?.body || '').trim().slice(0, 500);
      if (!body) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      const user = await loadUser(req);
      const [b] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
      if (!b) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      const isParticipant = user.role === 'admin' || b.passengerId === user.id || Boolean(rider && b.riderId === rider.id);
      if (!isParticipant) {
        res.status(403).json({ error: 'Not authorized to message in this booking.' });
        return;
      }
      const senderRole = rider && b.riderId === rider.id ? 'rider' : user.role === 'admin' ? 'admin' : 'passenger';
      const [msg] = await db
        .insert(chatMessages)
        .values({
          bookingId: id,
          senderUserId: user.id,
          senderRole,
          senderName: user.fullName || user.email,
          body,
        })
        .returning();
      io.to(`booking:${id}`).emit('chat:message', msg);
      res.status(201).json({ message: msg });
    } catch (err) {
      console.error('Send chat failed:', err);
      res.status(500).json({ error: 'Failed to send message.' });
    }
  });

  // Complaints / Support
  app.post('/api/complaints', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        bookingId: z.number().int().optional(),
        category: z.enum(['safety', 'fare_dispute', 'rider_conduct', 'passenger_conduct', 'delivery_issue', 'app_support']),
        subject: z.string().min(3).max(160),
        description: z.string().min(5).max(1200),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete the support report.' });
        return;
      }
      const user = await loadUser(req);
      const [c] = await db
        .insert(complaints)
        .values({
          bookingId: parsed.data.bookingId ?? null,
          reporterUserId: user.id,
          reporterName: user.fullName || user.email,
          category: parsed.data.category,
          subject: parsed.data.subject,
          description: parsed.data.description,
          severity: parsed.data.category === 'safety' ? 'high' : 'normal',
        })
        .returning();
      io.to('role:admin').emit('complaint:new', c);
      res.status(201).json({ complaint: c });
    } catch (err) {
      console.error('Create complaint failed:', err);
      res.status(500).json({ error: 'Unable to submit report.' });
    }
  });

  // ---------------- RIDER APPLICATION & DISPATCH ----------------
  const riderRegisterSchema = z.object({
    fullName: z.string().min(2).max(120),
    phone: z.string().min(9).max(25),
    email: z.string().email(),
    completeAddress: z.string().min(5).max(240),
    govIdNumber: z.string().min(4).max(60),
    licenseNumber: z.string().min(4).max(60),
    orCrNumber: z.string().min(4).max(80),
    insurancePolicy: z.string().min(3).max(80),
    motorcycleBrand: z.string().min(2).max(60),
    motorcycleModel: z.string().min(1).max(60),
    motorcycleColor: z.string().min(2).max(40),
    plateNumber: z.string().min(3).max(25),
    municipality: z.string().min(2).max(60).default('Midsayap'),
  });

  app.post('/api/rider/register', requireAuth, async (req: AuthRequest, res) => {
    try {
      const parsed = riderRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete all required rider & document fields.' });
        return;
      }
      const user = await loadUser(req);
      const existing = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (existing[0]) {
        const [updated] = await db
          .update(riders)
          .set({
            ...parsed.data,
            verificationStatus: existing[0].verificationStatus === 'approved' ? 'approved' : 'pending',
            rejectionReason: '',
            updatedAt: new Date(),
          })
          .where(eq(riders.id, existing[0].id))
          .returning();
        res.json({ rider: updated });
        return;
      }
      const [created] = await db
        .insert(riders)
        .values({
          userId: user.id,
          ...parsed.data,
          avatarUrl: user.avatarUrl || '/src/assets/images/avatar_rider_marco_1798385092123.jpg',
          verificationStatus: 'pending',
          isOnline: false,
        })
        .returning();
      if (user.role === 'passenger') {
        await db.update(users).set({ role: 'rider', updatedAt: new Date() }).where(eq(users.id, user.id));
      }
      io.to('role:admin').emit('rider:applied', created);
      res.status(201).json({ rider: created });
    } catch (err) {
      console.error('Rider registration failed:', err);
      res.status(500).json({ error: 'Unable to submit rider application.' });
    }
  });

  app.get('/api/rider/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.json({ rider: null, activeBooking: null, incoming: [], earnings: null, withdrawals: [] });
        return;
      }
      const [activeRows, searchingRows, earnings, withdrawals, txRows] = await Promise.all([
        db
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.riderId, rider.id),
              inArray(bookings.status, ['accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip']),
            ),
          )
          .limit(1),
        rider.verificationStatus === 'approved'
          ? db
              .select({ id: bookings.id, rejectedRiderIds: bookings.rejectedRiderIds })
              .from(bookings)
              .where(and(eq(bookings.status, 'searching'), isNull(bookings.riderId)))
              .orderBy(desc(bookings.createdAt))
              .limit(15)
          : Promise.resolve([]),
        getRiderTodayEarnings(rider.id),
        db
          .select()
          .from(withdrawalRequests)
          .where(eq(withdrawalRequests.riderId, rider.id))
          .orderBy(desc(withdrawalRequests.createdAt))
          .limit(20),
        db
          .select()
          .from(transactions)
          .where(eq(transactions.riderId, rider.id))
          .orderBy(desc(transactions.createdAt))
          .limit(25),
      ]);

      const incomingIds = searchingRows
        .filter((s) => {
          try {
            const arr = JSON.parse(s.rejectedRiderIds || '[]');
            return !arr.includes(rider.id);
          } catch {
            return true;
          }
        })
        .map((s) => s.id);

      const [activeBooking, incoming] = await Promise.all([
        activeRows[0] ? hydrateBooking(activeRows[0].id) : Promise.resolve(null),
        Promise.all(incomingIds.map((id) => hydrateBooking(id))),
      ]);

      res.json({
        rider,
        activeBooking,
        incoming: incoming.filter(Boolean),
        earnings,
        withdrawals,
        transactions: txRows,
      });
    } catch (err) {
      console.error('Rider dashboard failed:', err);
      res.status(500).json({ error: 'Failed to load rider dashboard.' });
    }
  });

  app.post('/api/rider/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({ isOnline: z.boolean(), lat: z.number().optional(), lng: z.number().optional() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status payload.' });
        return;
      }
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Rider profile not found.' });
        return;
      }
      if (parsed.data.isOnline && rider.verificationStatus !== 'approved') {
        res.status(403).json({ error: 'Your rider application must be approved by an administrator before going online.' });
        return;
      }
      const updates: Record<string, unknown> = {
        isOnline: parsed.data.isOnline,
        updatedAt: new Date(),
      };
      if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
        updates.currentLat = parsed.data.lat;
        updates.currentLng = parsed.data.lng;
        updates.lastLocationAt = new Date();
      }
      const [updated] = await db.update(riders).set(updates).where(eq(riders.id, rider.id)).returning();

      if (!parsed.data.isOnline) {
        const reassigned = await reassignRiderBookingsIfOffline(rider.id);
        for (const bid of reassigned) {
          const h = await hydrateBooking(bid);
          io.to(`booking:${bid}`).to('riders:approved').to('role:admin').emit('booking:updated', h);
        }
      }

      const publicRiders = await getPublicAvailableRiders();
      io.emit('riders:locations', publicRiders);
      res.json({ rider: updated });
    } catch (err) {
      console.error('Rider status toggle failed:', err);
      res.status(500).json({ error: 'Failed to update online status.' });
    }
  });

  app.post('/api/rider/location', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({ lat: z.number(), lng: z.number() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid GPS coordinates.' });
        return;
      }
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Rider profile not found.' });
        return;
      }
      const [updated] = await db
        .update(riders)
        .set({ currentLat: parsed.data.lat, currentLng: parsed.data.lng, lastLocationAt: new Date() })
        .where(eq(riders.id, rider.id))
        .returning();
      io.emit('rider:moved', {
        id: updated.id,
        lat: updated.currentLat,
        lng: updated.currentLng,
        isOnTrip: updated.isOnTrip,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Rider location update failed:', err);
      res.status(500).json({ error: 'Failed to update location.' });
    }
  });

  app.post('/api/rider/bookings/:id/accept', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params.id);
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Register as a rider first.' });
        return;
      }
      const result = await atomicAcceptBooking(bookingId, rider.id);
      if (!result.ok) {
        res.status(409).json({ error: result.error });
        return;
      }
      const hydrated = await hydrateBooking(bookingId);
      io.to(`booking:${bookingId}`).to('riders:approved').to('role:admin').to(`user:${result.booking.passengerId}`).emit('booking:updated', hydrated);
      const note = await pushNotification(
        result.booking.passengerId,
        'Rider Assigned',
        `${rider.fullName} (${rider.motorcycleBrand} ${rider.motorcycleModel} · ${rider.plateNumber}) accepted your booking.`,
        'booking',
        bookingId,
      );
      if (note) io.to(`user:${result.booking.passengerId}`).emit('notification:new', note);
      res.json({ booking: hydrated });
    } catch (err) {
      console.error('Accept booking failed:', err);
      res.status(500).json({ error: 'Unable to accept booking.' });
    }
  });

  app.post('/api/rider/bookings/:id/reject', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params.id);
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Rider profile not found.' });
        return;
      }
      const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
      if (!b) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      let rejected: number[] = [];
      try {
        rejected = JSON.parse(b.rejectedRiderIds || '[]');
      } catch {
        rejected = [];
      }
      if (!rejected.includes(rider.id)) rejected.push(rider.id);
      await db
        .update(bookings)
        .set({ rejectedRiderIds: JSON.stringify(rejected), updatedAt: new Date() })
        .where(eq(bookings.id, bookingId));
      res.json({ ok: true });
    } catch (err) {
      console.error('Reject booking failed:', err);
      res.status(500).json({ error: 'Failed to reject booking.' });
    }
  });

  app.post('/api/rider/bookings/:id/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['en_route_pickup', 'arrived_pickup', 'in_trip', 'completed']),
        proofOfDeliveryNote: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid trip status.' });
        return;
      }
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Rider profile not found.' });
        return;
      }
      const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
      if (!b || b.riderId !== rider.id) {
        res.status(403).json({ error: 'This booking is not assigned to you.' });
        return;
      }
      const updates: Record<string, unknown> = { status: parsed.data.status, updatedAt: new Date() };
      if (parsed.data.status === 'arrived_pickup') updates.arrivedAt = new Date();
      if (parsed.data.status === 'in_trip') updates.startedAt = new Date();
      if (parsed.data.status === 'completed') {
        updates.completedAt = new Date();
        if (parsed.data.proofOfDeliveryNote) {
          updates.proofOfDeliveryNote = parsed.data.proofOfDeliveryNote;
        }
      }
      await db.update(bookings).set(updates).where(eq(bookings.id, bookingId));

      let notifTitle = 'Trip Updated';
      let notifMsg = `Your booking ${b.bookingCode} is now ${parsed.data.status.replace('_', ' ')}.`;
      if (parsed.data.status === 'arrived_pickup') {
        notifTitle = 'Rider Arrived';
        notifMsg = `${rider.fullName} has arrived at your pickup point.`;
      } else if (parsed.data.status === 'in_trip') {
        notifTitle = 'Trip Started';
        notifMsg = `You are now on the way to ${b.dropoffAddress}.`;
      } else if (parsed.data.status === 'completed') {
        await recordTripCompletionTransactions(bookingId);
        notifTitle = 'Trip Completed';
        notifMsg = `Your ${b.kind} ${b.bookingCode} is complete. Total fare: ₱${b.totalFare.toFixed(2)}.`;
      }

      const note = await pushNotification(b.passengerId, notifTitle, notifMsg, 'booking', bookingId);
      if (note) io.to(`user:${b.passengerId}`).emit('notification:new', note);

      const hydrated = await hydrateBooking(bookingId);
      io.to(`booking:${bookingId}`).to('role:admin').to(`user:${b.passengerId}`).emit('booking:updated', hydrated);
      res.json({ booking: hydrated });
    } catch (err) {
      console.error('Update booking status failed:', err);
      res.status(500).json({ error: 'Unable to update trip status.' });
    }
  });

  app.post('/api/rider/withdrawals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        amount: z.number().min(100).max(50000),
        payoutMethod: z.enum(['gcash', 'maya', 'bank']),
        accountName: z.string().min(2).max(120),
        accountNumber: z.string().min(6).max(40),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Minimum withdrawal is ₱100. Fill all payout details.' });
        return;
      }
      const user = await loadUser(req);
      const [rider] = await db.select().from(riders).where(eq(riders.userId, user.id)).limit(1);
      if (!rider) {
        res.status(404).json({ error: 'Rider profile not found.' });
        return;
      }
      if (rider.walletBalance < parsed.data.amount) {
        res.status(400).json({ error: 'Insufficient rider wallet balance.' });
        return;
      }
      const [wr] = await db
        .insert(withdrawalRequests)
        .values({ riderId: rider.id, ...parsed.data })
        .returning();
      await db
        .update(riders)
        .set({ walletBalance: sql`${riders.walletBalance} - ${parsed.data.amount}`, updatedAt: new Date() })
        .where(eq(riders.id, rider.id));
      io.to('role:admin').emit('withdrawal:new', wr);
      res.status(201).json({ withdrawal: wr });
    } catch (err) {
      console.error('Withdrawal request failed:', err);
      res.status(500).json({ error: 'Unable to submit withdrawal request.' });
    }
  });

  // ---------------- ADMIN DASHBOARD API ----------------
  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const [allUsers, allRiders, allBookings, allConfigs, allPromos, allMunis, allWithdrawals, allComplaints, allTx, logs] =
        await Promise.all([
          db.select().from(users).orderBy(desc(users.createdAt)),
          db.select().from(riders).orderBy(desc(riders.createdAt)),
          db.select().from(bookings).orderBy(desc(bookings.createdAt)).limit(100),
          getAllFareConfigs(),
          db.select().from(promoCodes).orderBy(desc(promoCodes.id)),
          db.select().from(municipalities).orderBy(municipalities.id),
          db.select().from(withdrawalRequests).orderBy(desc(withdrawalRequests.createdAt)),
          db.select().from(complaints).orderBy(desc(complaints.createdAt)),
          db.select().from(transactions).orderBy(desc(transactions.createdAt)).limit(100),
          db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40),
        ]);

      const completed = allBookings.filter((b) => b.status === 'completed');
      const activeStatuses = ['searching', 'accepted', 'en_route_pickup', 'arrived_pickup', 'in_trip'];
      const grossValue = completed.reduce((s, b) => s + b.totalFare, 0);
      const platformEarnings = completed.reduce((s, b) => s + b.commissionAmount, 0);
      const riderEarnings = completed.reduce((s, b) => s + b.riderNetEarnings, 0);

      // Build 7-day trend
      const dailyMap: Record<string, { day: string; gross: number; commission: number; bookings: number }> = {};
      for (let i = 6; i >= 0; i--) {
        const dt = new Date(Date.now() - i * 86400000);
        const key = dt.toISOString().slice(0, 10);
        dailyMap[key] = {
          day: dt.toLocaleDateString('en-PH', { weekday: 'short' }),
          gross: 0,
          commission: 0,
          bookings: 0,
        };
      }
      for (const b of allBookings) {
        const key = b.createdAt.toISOString().slice(0, 10);
        if (dailyMap[key]) {
          dailyMap[key].bookings += 1;
          if (b.status === 'completed') {
            dailyMap[key].gross += Math.round(b.totalFare);
            dailyMap[key].commission += Math.round(b.commissionAmount * 100) / 100;
          }
        }
      }

      // Payment method split
      const paymentSplit: Record<string, number> = { cash: 0, gcash: 0, maya: 0, wallet: 0 };
      for (const b of completed) {
        paymentSplit[b.paymentMethod] = (paymentSplit[b.paymentMethod] || 0) + b.totalFare;
      }

      const riderNames: Record<number, string> = {};
      for (const r of allRiders) riderNames[r.id] = r.fullName;

      res.json({
        kpis: {
          totalPassengers: allUsers.filter((u) => u.role === 'passenger').length,
          totalRiders: allRiders.length,
          approvedRiders: allRiders.filter((r) => r.verificationStatus === 'approved').length,
          pendingRiders: allRiders.filter((r) => r.verificationStatus === 'pending').length,
          onlineRiders: allRiders.filter((r) => r.isOnline && r.verificationStatus === 'approved').length,
          activeBookings: allBookings.filter((b) => activeStatuses.includes(b.status)).length,
          completedBookings: completed.length,
          cancelledBookings: allBookings.filter((b) => b.status === 'cancelled' || b.status === 'expired').length,
          grossValue: Math.round(grossValue * 100) / 100,
          platformEarnings: Math.round(platformEarnings * 100) / 100,
          riderEarnings: Math.round(riderEarnings * 100) / 100,
          openComplaints: allComplaints.filter((c) => c.status === 'open').length,
        },
        trend: Object.values(dailyMap),
        paymentSplit: Object.entries(paymentSplit).map(([method, amount]) => ({
          method: method.toUpperCase(),
          amount: Math.round(amount * 100) / 100,
        })),
        users: allUsers,
        riders: allRiders,
        bookings: allBookings.map((b) => ({
          ...b,
          riderName: b.riderId ? riderNames[b.riderId] || 'Assigned' : 'Unassigned',
        })),
        fareConfigs: allConfigs,
        promos: allPromos,
        municipalities: allMunis,
        withdrawals: allWithdrawals.map((w) => ({ ...w, riderName: riderNames[w.riderId] || 'Rider' })),
        complaints: allComplaints,
        transactions: allTx,
        auditLogs: logs,
      });
    } catch (err) {
      console.error('Admin overview failed:', err);
      res.status(500).json({ error: 'Failed to load admin overview.' });
    }
  });

  app.post('/api/admin/riders/:id/verify', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['approved', 'rejected', 'suspended']),
        reason: z.string().max(240).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }
      const actor = await loadUser(req);
      const [updated] = await db
        .update(riders)
        .set({
          verificationStatus: parsed.data.status,
          rejectionReason: parsed.data.reason || '',
          isOnline: parsed.data.status === 'approved' ? undefined : false,
          updatedAt: new Date(),
        })
        .where(eq(riders.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Rider not found.' });
        return;
      }
      await pushNotification(
        updated.userId,
        `Rider Application ${parsed.data.status.toUpperCase()}`,
        parsed.data.status === 'approved'
          ? 'Your Midsayap Pasada rider account is now approved. You can go online and accept bookings.'
          : `Status updated to ${parsed.data.status}. ${parsed.data.reason || ''}`,
        'system',
      );
      await logAudit(actor.uid, actor.email, `rider_${parsed.data.status}`, 'rider', String(id), parsed.data.reason || '');
      res.json({ rider: updated });
    } catch (err) {
      console.error('Admin verify rider failed:', err);
      res.status(500).json({ error: 'Unable to update rider status.' });
    }
  });

  app.post('/api/admin/users/:id/suspend', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const isSuspended = Boolean(req.body?.isSuspended);
      const actor = await loadUser(req);
      const [updated] = await db
        .update(users)
        .set({ isSuspended, updatedAt: new Date() })
        .where(eq(users.id, id))
        .returning();
      await logAudit(actor.uid, actor.email, isSuspended ? 'user_suspend' : 'user_restore', 'user', String(id));
      res.json({ user: updated });
    } catch (err) {
      console.error('Admin suspend user failed:', err);
      res.status(500).json({ error: 'Unable to update user status.' });
    }
  });

  app.put('/api/admin/fares/:serviceType', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const serviceType = String(req.params.serviceType) as ServiceType;
      const schema = z.object({
        baseFare: z.number().min(0).max(1000),
        minimumFare: z.number().min(0).max(1000),
        perKmRate: z.number().min(0).max(200),
        bookingFee: z.number().min(0).max(200),
        commissionRate: z.number().min(0).max(0.5),
        peakMultiplier: z.number().min(1).max(3),
        isPeakActive: z.boolean(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid fare configuration values.' });
        return;
      }
      const actor = await loadUser(req);
      const [updated] = await db
        .update(fareConfigs)
        .set({ ...parsed.data, updatedBy: actor.email, updatedAt: new Date() })
        .where(eq(fareConfigs.serviceType, serviceType))
        .returning();
      await logAudit(actor.uid, actor.email, 'fare_updated', 'fare_config', serviceType, JSON.stringify(parsed.data));
      io.emit('fares:updated', await getAllFareConfigs());
      res.json({ fareConfig: updated });
    } catch (err) {
      console.error('Admin update fare failed:', err);
      res.status(500).json({ error: 'Failed to update fare configuration.' });
    }
  });

  app.post('/api/admin/promos', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        code: z.string().min(3).max(30),
        description: z.string().min(3).max(160),
        discountType: z.enum(['fixed', 'percent']),
        discountValue: z.number().positive().max(100),
        minFare: z.number().min(0).max(1000),
        maxDiscount: z.number().min(0).max(500),
        serviceScope: z.enum(['all', 'ride', 'delivery']),
        maxUses: z.number().int().min(1).max(100000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid promo code details.' });
        return;
      }
      const actor = await loadUser(req);
      const [created] = await db
        .insert(promoCodes)
        .values({ ...parsed.data, code: parsed.data.code.toUpperCase(), isActive: true })
        .returning();
      await logAudit(actor.uid, actor.email, 'promo_created', 'promo', created.code);
      res.status(201).json({ promo: created });
    } catch (err) {
      console.error('Admin create promo failed:', err);
      res.status(500).json({ error: 'Promo code may already exist.' });
    }
  });

  app.post('/api/admin/promos/:id/toggle', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const isActive = Boolean(req.body?.isActive);
      const [updated] = await db.update(promoCodes).set({ isActive }).where(eq(promoCodes.id, id)).returning();
      res.json({ promo: updated });
    } catch (err) {
      console.error('Toggle promo failed:', err);
      res.status(500).json({ error: 'Failed to update promo.' });
    }
  });

  app.post('/api/admin/municipalities/:id/toggle', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const isActive = Boolean(req.body?.isActive);
      const actor = await loadUser(req);
      const [updated] = await db.update(municipalities).set({ isActive }).where(eq(municipalities.id, id)).returning();
      await logAudit(actor.uid, actor.email, isActive ? 'municipality_enabled' : 'municipality_paused', 'municipality', String(id));
      res.json({ municipality: updated });
    } catch (err) {
      console.error('Toggle municipality failed:', err);
      res.status(500).json({ error: 'Failed to update municipality.' });
    }
  });

  app.post('/api/admin/withdrawals/:id/process', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['approved', 'paid', 'rejected']),
        adminNote: z.string().max(240).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payout action.' });
        return;
      }
      const actor = await loadUser(req);
      const [wr] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id)).limit(1);
      if (!wr) {
        res.status(404).json({ error: 'Withdrawal request not found.' });
        return;
      }
      if (wr.status === 'rejected' || wr.status === 'paid') {
        res.status(400).json({ error: 'Withdrawal already finalized.' });
        return;
      }
      const [updated] = await db
        .update(withdrawalRequests)
        .set({ status: parsed.data.status, adminNote: parsed.data.adminNote, processedAt: new Date() })
        .where(eq(withdrawalRequests.id, id))
        .returning();
      if (parsed.data.status === 'rejected') {
        await db
          .update(riders)
          .set({ walletBalance: sql`${riders.walletBalance} + ${wr.amount}`, updatedAt: new Date() })
          .where(eq(riders.id, wr.riderId));
      }
      await logAudit(actor.uid, actor.email, `withdrawal_${parsed.data.status}`, 'withdrawal', String(id));
      res.json({ withdrawal: updated });
    } catch (err) {
      console.error('Process withdrawal failed:', err);
      res.status(500).json({ error: 'Unable to process withdrawal.' });
    }
  });

  app.post('/api/admin/complaints/:id/resolve', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const schema = z.object({
        status: z.enum(['in_review', 'resolved', 'dismissed']),
        resolutionNote: z.string().max(400).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status update.' });
        return;
      }
      const actor = await loadUser(req);
      const [updated] = await db
        .update(complaints)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(complaints.id, id))
        .returning();
      await logAudit(actor.uid, actor.email, `complaint_${parsed.data.status}`, 'complaint', String(id));
      res.json({ complaint: updated });
    } catch (err) {
      console.error('Resolve complaint failed:', err);
      res.status(500).json({ error: 'Unable to update complaint.' });
    }
  });

  // Frontend Vite middleware in dev / static dist in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Midsayap Pasada server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Midsayap Pasada server:', err);
  process.exit(1);
});
