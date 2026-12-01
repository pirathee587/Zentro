import type { TimelineEvent } from '../components/Timeline';

export type ParcelStatus = 'Created' | 'In progress' | 'Delivered' | 'Failed';

export interface ProofOfDeliverySummary {
  signedBy?: string;
  timestamp?: string;
  notes?: string;
  signatureUrl?: string;
  photoUrl?: string;
}

export interface Parcel {
  id: string;
  trackingRef: string;
  status: ParcelStatus;
  rawStatus?: string;
  destinationType?: string;
  isExpress?: boolean;
  sender: {
    name: string;
    phone: string;
    address: string;
    city: string;
  };
  recipient: {
    name: string;
    phone: string;
    address: string;
    city: string;
  };
  parcel: {
    description: string;
    weightKg?: number;
    category: string;
    size?: ParcelSize | string;
  };
  fee?: number;
  formattedFee: string;
  createdAt: string;
  formattedCreatedAt: string;
  estimatedDeliveryDate?: string;
  formattedEstimatedDeliveryDate?: string;
  deliveredAt?: string;
  formattedDeliveredAt?: string;
  failureReason?: string;
  proofOfDelivery?: ProofOfDeliverySummary;
  courier?: {
    name: string;
    initials?: string;
    role?: string;
    zone?: string;
    phone?: string;
    vehicle?: string;
  };
  timeline: TimelineEvent[];
}

export interface CourierAssignment {
  name: string;
  initials: string;
  role: string;
  zone: string;
  phone: string;
}

export interface Notification {
  id: string;
  icon: 'package' | 'truck' | 'check' | 'alert' | 'bell';
  title: string;
  body: string;
  time: string;
  isNew: boolean;
}

export interface DashboardData {
  liveParcel?: Parcel | null;
  unavailable?: { courier: string; notifications?: string };
  greeting: string;
  userName?: string;
  activeCount: number;
  deliveredCount: number;
  failedCount: number;
  awaitingPickupCount: number;
  inTransitCount: number;
  totalParcels: number;
  totalSpent: number | null;
  formattedTotalSpent: string;
  monthlySpent: number | null;
  formattedMonthlySpent: string;
  recentParcels: Parcel[];
  courier?: CourierAssignment;
  notifications: Notification[];
}

export type DestinationType = 'SAME_CITY' | 'OTHER_DISTRICT';
export type ParcelSize = 'SMALL' | 'MEDIUM' | 'LARGE';

export interface FeeEstimateRequest {
  pickupCity?: string;
  deliveryCity?: string;
  destinationType?: DestinationType;
  parcelSize?: ParcelSize;
  weightKg: number;
  parcelCategory?: string;
  isExpress?: boolean;
}

export interface FeeEstimateResponse {
  fee: number;
  formattedFee: string;
  currency: string;
  estimatedDays: number;
  breakdown: {
    baseFee: number;
    weightFee: number;
    distanceSurcharge?: number;
    expressFee?: number;
  };
}

export interface CreateDeliveryRequest {
  sender: {
    name: string;
    phone: string;
    address: string;
    city?: string;
  };
  recipient: {
    name: string;
    phone: string;
    address: string;
    city?: string;
  };
  parcel: {
    description?: string;
    weightKg: number;
    category: string;
    size?: ParcelSize;
  };
  destinationType?: DestinationType;
  isExpress?: boolean;
  notes?: string;
}

export interface CreateDeliveryOptions {
  /** Sent as the Idempotency-Key header. Reuse the same key when retrying the same booking. */
  idempotencyKey: string;
}

export interface ParcelBookingResponse {
  trackingRef: string;
  status: 'CREATED' | string;
  fee: number;
  currency: string;
  estimatedDays: number;
  createdAt: string;
  sender: {
    name: string;
    phone: string;
    address: string;
    city?: string;
  };
  recipient: {
    name: string;
    phone: string;
    address: string;
    city?: string;
  };
  parcel: {
    weightKg: number;
    category: string;
    size?: ParcelSize | string;
    description?: string;
  };
}

export type BookingErrorKind =
  | 'validation'
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'conflict'
  | 'unavailable'
  | 'unknown';

/** Typed failure from createDelivery so the UI can decide between field errors, re-login and retry. */
export class BookingError extends Error {
  constructor(
    public readonly kind: BookingErrorKind,
    message: string,
    /** Server field errors keyed by request path, e.g. "recipient.phone". */
    public readonly fieldErrors: Record<string, string> = {},
    public readonly status?: number
  ) {
    super(message);
    this.name = 'BookingError';
  }
}

export interface ListParcelsParams {
  status?: ParcelStatus | 'ALL' | string;
  search?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface ListParcelsResponse {
  parcels: Parcel[];
  total: number;
  totalSpent?: number;
  formattedTotalSpent?: string;
  totalFees?: { currency: string; amount: number }[];
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  /** S2 parcel id: the PDF is `GET /api/v1/parcels/{parcelId}/receipt/pdf`. */
  parcelId?: string;
  trackingRef: string;
  amount: number;
  currency?: string;
  formattedAmount: string;
  date: string;
  formattedDate: string;
  paymentMethod: string;
  paymentStatus: 'Paid' | 'Pending' | 'Unknown' | string;
  downloadUrl: string;
  senderName: string;
  recipientName: string;
}

export interface AssistantHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantResponse {
  conversationId?: string;
  reply: string;
  suggestedActions?: {
    label: string;
    url: string;
  }[];
}

export interface SupportMessagePayload {
  subject: string;
  category: 'delivery' | 'billing' | 'account' | 'general';
  trackingRef?: string;
  message: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  trackingRef?: string;
  message: string;
  status: 'Open' | 'In progress' | 'Resolved';
  createdAt: string;
  formattedCreatedAt: string;
}

/** S1 `GET/PATCH /api/v1/users/me`. Only name and phone can be changed; the email belongs to the sign-in account. */
export interface CustomerProfile {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  roles?: string[];
}
