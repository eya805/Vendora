import { ApiError, type Approve, type Approved, type Decision, type Envelope, type Fault, type Link, type Match, type Overview, type PaymentQuery, type Product, type ProductCreate, type ProductQuery, type PurchaseResult, type QuickPurchase, type QuickSale, type Review, type ReviewAssignment, type ReviewRow, type SaleResult, type VendoraApi } from './types';

/**
 * In-memory session integration point. Auth screens are P1/out of this build;
 * the future auth module sets these after login. Tokens are never persisted here.
 */
export const session = {
  supplierToken: '',
  operatorToken: '',
  operatorId: '',
  supplierPermissions: [] as string[],
  operatorPermissions: [] as string[],
};

function queryString(values: object): string {
  const p = new URLSearchParams();
  Object.entries(values as Record<string, string | number | boolean | undefined>).forEach(([k, v]) => { if (v !== undefined) p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export class HttpApi implements VendoraApi {
  constructor(private base = '/api/v1') {}
  private async request<T>(scope: 'supplier' | 'operator', path: string, init: RequestInit = {}, key?: string): Promise<Envelope<T>> {
    const token = scope === 'supplier' ? session.supplierToken : session.operatorToken;
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'تسجيل الدخول غير موصول بعد في هذه النسخة. استخدم الوضع التجريبي أو وصّل وحدة المصادقة.');
    let response: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetch(`${this.base}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(key ? { 'Idempotency-Key': key } : {}),
          ...init.headers,
        },
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'مش قادرين نوصل للسيرفر. مدخلاتك زي ما هي، جرّب تاني.');
    }
    finally { clearTimeout(timer); }
    const body = await response.json().catch(() => null) as Envelope<T> | { error: Fault } | null;
    const validSuccess = response.status === 200 && body && 'data' in body && 'meta' in body && typeof (body as Envelope<T>).meta?.requestId === 'string';
    if (!validSuccess) {
      const fault = body && 'error' in body ? body.error : undefined;
      throw new ApiError(
        response.status,
        fault?.code ?? 'UNAVAILABLE',
        fault?.message ?? 'الخدمة مش متاحة دلوقتي. جرّب تاني.',
        fault?.details ?? [], fault?.requestId ?? '', response.headers.get('Retry-After') ?? undefined, response.ok,
      );
    }
    return body;
  }
  private post<T>(scope: 'supplier' | 'operator', path: string, body: unknown, key: string) {
    return this.request<T>(scope, path, { method: 'POST', body: JSON.stringify(body) }, key);
  }
  getProducts(q: ProductQuery = {}) { return this.request<Product[]>('supplier', `/products${queryString(q)}`); }
  postProducts(body: ProductCreate, key: string) { return this.post<Product>('supplier', '/products', body, key); }
  postPurchases(body: QuickPurchase, key: string) { return this.post<PurchaseResult>('supplier', '/purchases', body, key); }
  postSales(body: QuickSale, key: string) { return this.post<SaleResult>('supplier', '/sales', body, key); }
  getAdminOverview(from: string, to: string) { return this.request<Overview>('operator', `/admin/overview${queryString({ from, to })}`); }
  getAdminPayments(q: PaymentQuery = {}) { return this.request<ReviewRow[]>('operator', `/admin/payments${queryString(q)}`); }
  getAdminPaymentsId(id: string) { return this.request<Review>('operator', `/admin/payments/${encodeURIComponent(id)}`); }
  getAdminPaymentsIdProof(id: string) { return this.request<Link>('operator', `/admin/payments/${encodeURIComponent(id)}/proof`); }
  postAdminPaymentsIdAssign(id: string, body: ReviewAssignment, key: string) { return this.post<Review>('operator', `/admin/payments/${encodeURIComponent(id)}/assign`, body, key); }
  postAdminPaymentsIdMatch(id: string, body: Match, key: string) { return this.post<Review>('operator', `/admin/payments/${encodeURIComponent(id)}/match`, body, key); }
  postAdminPaymentsIdApprove(id: string, body: Approve, key: string) { return this.post<Approved>('operator', `/admin/payments/${encodeURIComponent(id)}/approve`, body, key); }
  postAdminPaymentsIdRequestCorrection(id: string, body: Decision, key: string) { return this.post<Review>('operator', `/admin/payments/${encodeURIComponent(id)}/request-correction`, body, key); }
  postAdminPaymentsIdReject(id: string, body: Decision, key: string) { return this.post<Review>('operator', `/admin/payments/${encodeURIComponent(id)}/reject`, body, key); }
}
