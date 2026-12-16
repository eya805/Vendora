export interface Meta { requestId: string; nextCursor?: string | null }
export interface Envelope<T> { data: T; meta: Meta }
export interface Issue { field: string; message: string }
export interface Fault { code: string; message: string; requestId: string; details?: Issue[] }
export interface Attr { key: string; value: string }

export interface Product {
  id: string; name: string; unit: string; available: string; version: number; archived: boolean;
  averageCost?: string; value?: string; sku?: string; barcode?: string; reorderLevel?: string;
  categoryId?: string; fields?: Attr[];
}
export interface ProductCreate { name: string; unit: string }
export interface QuickPurchase { productId: string; quantity: number; goodsTotal: string; inboundFreight: string }
export interface QuickSale { productId: string; quantity: number; unitPrice: string; deliveryCost: string }
export interface PurchaseResult { invoiceId: string; movementId: string; available: string; stockValue: string; averageCost: string }
export interface SaleResult {
  invoiceId: string; movementId: string; available: string; salesTotal: string;
  costOfGoods?: string; grossProfit?: string; afterDelivery?: string;
}
export interface ProductQuery { search?: string; archived?: boolean; cursor?: string; limit?: number }

export type PaymentStatus = 'pending' | 'correction' | 'approved' | 'rejected';
export type PaymentChannel = 'instapay' | 'wallet';
export interface RequestRow {
  id: string; code: string; planName: string; amount: string; status: PaymentStatus;
  submittedAt: string; version: number; reason?: string;
}
export interface ReviewRow {
  request: RequestRow; tenantId: string; businessName: string; channel: PaymentChannel;
  reviewerId?: string; duplicate: boolean;
}
export interface Overview {
  activePaid: number; trials: number; pending: number; expiring: number; openTickets: number; queue: ReviewRow[];
}
export interface Review {
  row: ReviewRow; maskedReference: string; paidAt: string; expected: string; matched: boolean;
  start?: string; end?: string; internalNotes: string[]; matchReference?: string;
}
export interface Link { url: string; expiresAt: string }
export interface ReviewAssignment { version: number; reviewerId: string }
export interface Match { version: number; receivingEntryRef: string; amount: string; receivedAt: string }
export interface Approve { version: number; expectedStart: string; expectedEnd: string }
export interface Decision { version: number; customerReason: string; internalNote?: string }
export interface Subscription {
  id: string; tenantId: string; planId: string; planVersion: number;
  state: 'trial' | 'active' | 'expired' | 'cancelled'; start: string; end: string; version: number;
}
export interface Approved { request: RequestRow; subscription: Subscription; auditId: string }
export interface PaymentQuery {
  status?: PaymentStatus; tenantId?: string; channel?: PaymentChannel; reviewerId?: string;
  order?: 'oldest' | 'newest'; cursor?: string; limit?: number;
}

/* ---- Identity, workspace and platform admin (binding API contract) ---- */

/** GET /public/industries. Only slug+name are relied on; the rest is optional in the UI. */
export interface Industry {
  id?: string; slug: string; name: string; summary?: string;
  status?: 'live' | 'pilot' | 'waitlist' | string; examples?: string[];
}
export interface AuthResult { accessToken: string; expiresAt: string; userId: string; tenantId?: string }
export interface Access { membershipId: string; businessName: string; tenantId: string; role: string }
export interface Me { id: string; name: string; identifier: string; mustChangePassword: boolean; memberships: Access[] }
export interface Business { id: string; name: string; industrySlug: string; currency?: string; timeZone?: string; version: number }
export interface Member { id: string; userId: string; name: string; role: string; active: boolean; version: number }
export interface IndustryProfile {
  slug: string; name: string; description?: string; units?: string[];
  fields?: unknown[]; widgets?: string[]; features?: string[];
}
export interface Workspace {
  tenant: Business; member: Member; permissions: string[]; capabilities: string[];
  profile: IndustryProfile; subscription: Subscription;
}
export interface UserSession { id: string; device: string; lastSeenAt: string; current: boolean }
export interface Ok { ok: boolean }

export interface OperatorSession { accessToken: string; expiresAt: string; operatorId: string; role: string; permissions: string[] }
export interface MembershipInfo { id: string; tenantId: string; businessName: string; role: string; active: boolean; version: number }
export interface UserSummary {
  id: string; code: string; name: string; maskedContact: string; lastLogin?: string;
  active: boolean; mustChangePassword: boolean; memberships: MembershipInfo[];
}
export interface AdminBusiness {
  id: string; code: string; name: string; industrySlug: string; ownerMasked?: string;
  status: 'active' | 'suspended' | string; version: number; subscription?: Subscription;
}
export interface AdminAccountCreate { name: string; identifier: string; temporaryPassword: string; businessName: string; industrySlug: string }
export interface AdminAccountResult {
  userId: string; name: string; identifier: string; active: boolean; mustChangePassword: boolean;
  business: Business & { status?: string }; subscription: Subscription;
}
export type SubscriptionState = Subscription['state'];
/** Admin list rows may also carry a business name; the UI falls back to a lookup. */
export interface AdminSubscription extends Subscription { businessName?: string }

export interface VendoraApi {
  getProducts(query?: ProductQuery): Promise<Envelope<Product[]>>;
  postProducts(body: ProductCreate, idempotencyKey: string): Promise<Envelope<Product>>;
  postPurchases(body: QuickPurchase, idempotencyKey: string): Promise<Envelope<PurchaseResult>>;
  postSales(body: QuickSale, idempotencyKey: string): Promise<Envelope<SaleResult>>;
  getAdminOverview(from: string, to: string): Promise<Envelope<Overview>>;
  getAdminPayments(query?: PaymentQuery): Promise<Envelope<ReviewRow[]>>;
  getAdminPaymentsId(id: string): Promise<Envelope<Review>>;
  getAdminPaymentsIdProof(id: string): Promise<Envelope<Link>>;
  postAdminPaymentsIdAssign(id: string, body: ReviewAssignment, key: string): Promise<Envelope<Review>>;
  postAdminPaymentsIdMatch(id: string, body: Match, key: string): Promise<Envelope<Review>>;
  postAdminPaymentsIdApprove(id: string, body: Approve, key: string): Promise<Envelope<Approved>>;
  postAdminPaymentsIdRequestCorrection(id: string, body: Decision, key: string): Promise<Envelope<Review>>;
  postAdminPaymentsIdReject(id: string, body: Decision, key: string): Promise<Envelope<Review>>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Issue[] = [],
    public requestId = '',
    public retryAfter?: string,
    public ambiguous = false,
  ) { super(message); this.name = 'ApiError'; }
  get unknownOutcome() { return this.ambiguous || [0,401,429,500,503].includes(this.status) || ['REQUEST_IN_PROGRESS','IDEMPOTENCY_CONFLICT'].includes(this.code); }
}
