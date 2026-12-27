export type UserRole = 'passenger' | 'rider' | 'admin';

export type ServiceType =
  | 'ride'
  | 'parcel'
  | 'document'
  | 'food'
  | 'grocery'
  | 'small_item';

export type BookingStatus =
  | 'searching'
  | 'accepted'
  | 'en_route_pickup'
  | 'arrived_pickup'
  | 'in_trip'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type PaymentMethod = 'cash' | 'gcash' | 'maya' | 'wallet';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  phoneVerified: boolean;
  role: UserRole;
  avatarUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  walletBalance: number;
  isSuspended: boolean;
  createdAt: string;
}

export interface SavedAddress {
  id: number;
  userId: number;
  label: string;
  address: string;
  lat: number;
  lng: number;
}

export interface Municipality {
  id: number;
  name: string;
  province: string;
  centerLat: number;
  centerLng: number;
  isActive: boolean;
}

export interface RiderProfile {
  id: number;
  userId: number;
  fullName: string;
  phone: string;
  email: string;
  completeAddress: string;
  avatarUrl: string;
  govIdNumber: string;
  licenseNumber: string;
  orCrNumber: string;
  insurancePolicy: string;
  motorcycleBrand: string;
  motorcycleModel: string;
  motorcycleColor: string;
  plateNumber: string;
  verificationStatus: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejectionReason: string;
  isOnline: boolean;
  isOnTrip: boolean;
  currentLat: number;
  currentLng: number;
  ratingAvg: number;
  ratingCount: number;
  completedTrips: number;
  walletBalance: number;
  municipality: string;
  lastLocationAt: string;
}

export interface PublicRiderMarker {
  id: number;
  fullName: string;
  avatarUrl: string;
  motorcycleBrand: string;
  motorcycleModel: string;
  motorcycleColor: string;
  plateNumber: string;
  ratingAvg: number;
  completedTrips: number;
  currentLat: number;
  currentLng: number;
  isOnTrip: boolean;
  isOnline: boolean;
  municipality: string;
  etaMin?: number;
}

export interface FareConfig {
  id: number;
  serviceType: ServiceType;
  label: string;
  baseFare: number;
  minimumFare: number;
  perKmRate: number;
  bookingFee: number;
  commissionRate: number;
  peakMultiplier: number;
  isPeakActive: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface PromoCode {
  id: number;
  code: string;
  description: string;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  minFare: number;
  maxDiscount: number;
  serviceScope: 'all' | 'ride' | 'delivery';
  usageCount: number;
  maxUses: number;
  isActive: boolean;
  expiresAt: string | null;
}

export interface Booking {
  id: number;
  bookingCode: string;
  passengerId: number;
  passengerName?: string;
  passengerPhone?: string;
  riderId: number | null;
  rider?: PublicRiderMarker | null;
  kind: 'ride' | 'delivery';
  serviceType: ServiceType;
  municipality: string;
  status: BookingStatus;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  durationMin: number;
  baseFare: number;
  distanceFare: number;
  bookingFee: number;
  peakSurcharge: number;
  discountAmount: number;
  totalFare: number;
  commissionAmount: number;
  riderNetEarnings: number;
  promoCode: string;
  paymentMethod: PaymentMethod;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  paymentReference: string;
  recipientName: string;
  recipientPhone: string;
  deliveryInstructions: string;
  proofOfDeliveryNote: string;
  shareToken: string;
  cancellationReason: string;
  cancelledBy: string;
  sosTriggered: boolean;
  passengerRating: number | null;
  passengerReview: string;
  riderRating: number | null;
  riderReview: string;
  acceptedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ChatMessage {
  id: number;
  bookingId: number;
  senderUserId: number;
  senderRole: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface Transaction {
  id: number;
  userId: number;
  riderId: number | null;
  bookingId: number | null;
  type: string;
  method: string;
  amount: number;
  status: string;
  referenceCode: string;
  notes: string;
  createdAt: string;
}

export interface WithdrawalRequest {
  id: number;
  riderId: number;
  riderName?: string;
  amount: number;
  payoutMethod: string;
  accountName: string;
  accountNumber: string;
  status: string;
  adminNote: string;
  createdAt: string;
  processedAt: string | null;
}

export interface Complaint {
  id: number;
  bookingId: number | null;
  reporterUserId: number;
  reporterName: string;
  category: string;
  subject: string;
  description: string;
  severity: string;
  status: string;
  resolutionNote: string;
  createdAt: string;
}

export interface AppNotification {
  id: number;
  userId: number;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  linkBookingId: number | null;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface FareEstimate {
  distanceKm: number;
  durationMin: number;
  baseFare: number;
  distanceFare: number;
  bookingFee: number;
  peakSurcharge: number;
  discountAmount: number;
  totalFare: number;
  commissionAmount: number;
  riderNetEarnings: number;
  promoApplied: string;
  promoError?: string;
  isPeakActive: boolean;
  peakMultiplier: number;
}

export const MIDSAYAP_CENTER: LatLngLiteral = {
  lat: 7.1907,
  lng: 124.5345,
};

export const SERVICE_LABELS: Record<ServiceType, string> = {
  ride: 'Pasada Moto Ride',
  parcel: 'Parcel Delivery',
  document: 'Document Express',
  food: 'Food Delivery',
  grocery: 'Grocery Pabili',
  small_item: 'Small Item Delivery',
};

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  searching: 'Finding Rider',
  accepted: 'Rider Assigned',
  en_route_pickup: 'En Route to Pickup',
  arrived_pickup: 'Arrived at Pickup',
  in_trip: 'On the Way',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export function haversineKm(a: LatLngLiteral, b: LatLngLiteral): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  // Multiply by 1.25 road factor when falling back from Routes API
  return Math.max(0.4, Math.round(R * c * 1.25 * 100) / 100);
}

export function estimateDurationMin(distanceKm: number): number {
  return Math.max(3, Math.round((distanceKm / 26) * 60 + 2));
}

export function formatPHP(amount: number): string {
  return `₱${Number(amount || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function computeFareBreakdown(
  config: FareConfig,
  distanceKm: number,
  durationMin: number,
  promo?: PromoCode | null,
): FareEstimate {
  const baseFare = config.baseFare;
  const distanceFare = Math.round(distanceKm * config.perKmRate * 100) / 100;
  const bookingFee = config.bookingFee;
  const rawSubtotal = Math.max(config.minimumFare, baseFare + distanceFare + bookingFee);
  const peakSurcharge = config.isPeakActive
    ? Math.round(rawSubtotal * Math.max(0, config.peakMultiplier - 1) * 100) / 100
    : 0;
  const preDiscount = Math.round((rawSubtotal + peakSurcharge) * 100) / 100;

  let discountAmount = 0;
  let promoApplied = '';
  let promoError: string | undefined;

  if (promo) {
    const scopeOk =
      promo.serviceScope === 'all' ||
      (promo.serviceScope === 'ride' && config.serviceType === 'ride') ||
      (promo.serviceScope === 'delivery' && config.serviceType !== 'ride');

    if (!promo.isActive) {
      promoError = 'Promo code is inactive.';
    } else if (promo.usageCount >= promo.maxUses) {
      promoError = 'Promo code usage limit reached.';
    } else if (!scopeOk) {
      promoError = `Promo applies to ${promo.serviceScope} bookings only.`;
    } else if (preDiscount < promo.minFare) {
      promoError = `Minimum fare of ${formatPHP(promo.minFare)} required.`;
    } else {
      if (promo.discountType === 'percent') {
        discountAmount = Math.min(
          promo.maxDiscount,
          Math.round(preDiscount * (promo.discountValue / 100) * 100) / 100,
        );
      } else {
        discountAmount = Math.min(promo.discountValue, preDiscount - 10);
      }
      discountAmount = Math.max(0, Math.round(discountAmount * 100) / 100);
      promoApplied = promo.code;
    }
  }

  const totalFare = Math.max(15, Math.round((preDiscount - discountAmount) * 100) / 100);
  const commissionAmount =
    Math.round(preDiscount * config.commissionRate * 100) / 100;
  const riderNetEarnings = Math.max(
    0,
    Math.round((preDiscount - commissionAmount) * 100) / 100,
  );

  return {
    distanceKm,
    durationMin,
    baseFare,
    distanceFare,
    bookingFee,
    peakSurcharge,
    discountAmount,
    totalFare,
    commissionAmount,
    riderNetEarnings,
    promoApplied,
    promoError,
    isPeakActive: config.isPeakActive,
    peakMultiplier: config.peakMultiplier,
  };
}
