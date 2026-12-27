import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  phoneVerified: boolean('phone_verified').notNull().default(false),
  role: text('role').notNull().default('passenger'), // 'passenger' | 'rider' | 'admin'
  avatarUrl: text('avatar_url').notNull().default(''),
  emergencyContactName: text('emergency_contact_name').notNull().default(''),
  emergencyContactPhone: text('emergency_contact_phone').notNull().default(''),
  walletBalance: doublePrecision('wallet_balance').notNull().default(0),
  isSuspended: boolean('is_suspended').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const savedAddresses = pgTable('saved_addresses', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(),
  address: text('address').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const municipalities = pgTable('municipalities', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  province: text('province').notNull().default('North Cotabato'),
  centerLat: doublePrecision('center_lat').notNull(),
  centerLng: doublePrecision('center_lng').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const riders = pgTable('riders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  completeAddress: text('complete_address').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  govIdNumber: text('gov_id_number').notNull(),
  licenseNumber: text('license_number').notNull(),
  orCrNumber: text('or_cr_number').notNull(),
  insurancePolicy: text('insurance_policy').notNull(),
  motorcycleBrand: text('motorcycle_brand').notNull(),
  motorcycleModel: text('motorcycle_model').notNull(),
  motorcycleColor: text('motorcycle_color').notNull(),
  plateNumber: text('plate_number').notNull(),
  verificationStatus: text('verification_status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected' | 'suspended'
  rejectionReason: text('rejection_reason').notNull().default(''),
  isOnline: boolean('is_online').notNull().default(false),
  isOnTrip: boolean('is_on_trip').notNull().default(false),
  currentLat: doublePrecision('current_lat').notNull().default(7.1907),
  currentLng: doublePrecision('current_lng').notNull().default(124.5345),
  ratingAvg: doublePrecision('rating_avg').notNull().default(5.0),
  ratingCount: integer('rating_count').notNull().default(0),
  completedTrips: integer('completed_trips').notNull().default(0),
  walletBalance: doublePrecision('wallet_balance').notNull().default(0),
  municipality: text('municipality').notNull().default('Midsayap'),
  lastLocationAt: timestamp('last_location_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const fareConfigs = pgTable('fare_configs', {
  id: serial('id').primaryKey(),
  serviceType: text('service_type').notNull().unique(), // 'ride' | 'parcel' | 'document' | 'food' | 'grocery' | 'small_item'
  label: text('label').notNull(),
  baseFare: doublePrecision('base_fare').notNull(),
  minimumFare: doublePrecision('minimum_fare').notNull(),
  perKmRate: doublePrecision('per_km_rate').notNull(),
  bookingFee: doublePrecision('booking_fee').notNull(),
  commissionRate: doublePrecision('commission_rate').notNull(),
  peakMultiplier: doublePrecision('peak_multiplier').notNull().default(1.0),
  isPeakActive: boolean('is_peak_active').notNull().default(false),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const promoCodes = pgTable('promo_codes', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull(),
  discountType: text('discount_type').notNull().default('fixed'), // 'fixed' | 'percent'
  discountValue: doublePrecision('discount_value').notNull(),
  minFare: doublePrecision('min_fare').notNull().default(0),
  maxDiscount: doublePrecision('max_discount').notNull().default(50),
  serviceScope: text('service_scope').notNull().default('all'), // 'all' | 'ride' | 'delivery'
  usageCount: integer('usage_count').notNull().default(0),
  maxUses: integer('max_uses').notNull().default(500),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bookings = pgTable('bookings', {
  id: serial('id').primaryKey(),
  bookingCode: text('booking_code').notNull().unique(),
  passengerId: integer('passenger_id')
    .references(() => users.id)
    .notNull(),
  riderId: integer('rider_id').references(() => riders.id),
  kind: text('kind').notNull().default('ride'), // 'ride' | 'delivery'
  serviceType: text('service_type').notNull().default('ride'),
  municipality: text('municipality').notNull().default('Midsayap'),
  status: text('status').notNull().default('searching'), // 'searching' | 'accepted' | 'en_route_pickup' | 'arrived_pickup' | 'in_trip' | 'completed' | 'cancelled' | 'expired'
  pickupAddress: text('pickup_address').notNull(),
  pickupLat: doublePrecision('pickup_lat').notNull(),
  pickupLng: doublePrecision('pickup_lng').notNull(),
  dropoffAddress: text('dropoff_address').notNull(),
  dropoffLat: doublePrecision('dropoff_lat').notNull(),
  dropoffLng: doublePrecision('dropoff_lng').notNull(),
  distanceKm: doublePrecision('distance_km').notNull(),
  durationMin: integer('duration_min').notNull(),
  baseFare: doublePrecision('base_fare').notNull(),
  distanceFare: doublePrecision('distance_fare').notNull(),
  bookingFee: doublePrecision('booking_fee').notNull(),
  peakSurcharge: doublePrecision('peak_surcharge').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  totalFare: doublePrecision('total_fare').notNull(),
  commissionAmount: doublePrecision('commission_amount').notNull().default(0),
  riderNetEarnings: doublePrecision('rider_net_earnings').notNull().default(0),
  promoCode: text('promo_code').notNull().default(''),
  paymentMethod: text('payment_method').notNull().default('cash'), // 'cash' | 'gcash' | 'maya' | 'wallet'
  paymentStatus: text('payment_status').notNull().default('pending'), // 'pending' | 'paid' | 'refunded'
  paymentReference: text('payment_reference').notNull().default(''),
  recipientName: text('recipient_name').notNull().default(''),
  recipientPhone: text('recipient_phone').notNull().default(''),
  deliveryInstructions: text('delivery_instructions').notNull().default(''),
  proofOfDeliveryNote: text('proof_of_delivery_note').notNull().default(''),
  shareToken: text('share_token').notNull().unique(),
  rejectedRiderIds: text('rejected_rider_ids').notNull().default('[]'),
  cancellationReason: text('cancellation_reason').notNull().default(''),
  cancelledBy: text('cancelled_by').notNull().default(''),
  sosTriggered: boolean('sos_triggered').notNull().default(false),
  passengerRating: integer('passenger_rating'),
  passengerReview: text('passenger_review').notNull().default(''),
  riderRating: integer('rider_rating'),
  riderReview: text('rider_review').notNull().default(''),
  acceptedAt: timestamp('accepted_at'),
  arrivedAt: timestamp('arrived_at'),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
  cancelledAt: timestamp('cancelled_at'),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id)
    .notNull(),
  senderRole: text('sender_role').notNull(),
  senderName: text('sender_name').notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  riderId: integer('rider_id').references(() => riders.id),
  bookingId: integer('booking_id').references(() => bookings.id),
  type: text('type').notNull(), // 'ride_payment' | 'commission' | 'rider_earning' | 'wallet_topup' | 'withdrawal' | 'refund'
  method: text('method').notNull(), // 'cash' | 'gcash' | 'maya' | 'wallet'
  amount: doublePrecision('amount').notNull(),
  status: text('status').notNull().default('completed'),
  referenceCode: text('reference_code').notNull(),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const withdrawalRequests = pgTable('withdrawal_requests', {
  id: serial('id').primaryKey(),
  riderId: integer('rider_id')
    .references(() => riders.id, { onDelete: 'cascade' })
    .notNull(),
  amount: doublePrecision('amount').notNull(),
  payoutMethod: text('payout_method').notNull(), // 'gcash' | 'maya' | 'bank'
  accountName: text('account_name').notNull(),
  accountNumber: text('account_number').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected' | 'paid'
  adminNote: text('admin_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
});

export const complaints = pgTable('complaints', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id').references(() => bookings.id),
  reporterUserId: integer('reporter_user_id')
    .references(() => users.id)
    .notNull(),
  reporterName: text('reporter_name').notNull(),
  category: text('category').notNull(),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  severity: text('severity').notNull().default('normal'),
  status: text('status').notNull().default('open'),
  resolutionNote: text('resolution_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  type: text('type').notNull().default('booking'),
  isRead: boolean('is_read').notNull().default(false),
  linkBookingId: integer('link_booking_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull().default(''),
  details: text('details').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
