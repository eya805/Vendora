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
