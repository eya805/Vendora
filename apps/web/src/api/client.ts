import {
  ApiError, type AdminAccountCreate, type AdminAccountResult, type AdminBusiness,
  type AdminSubscription, type Approve, type Approved, type AuthResult, type Business, type Decision,
  type Envelope, type Fault, type Industry, type Link, type Match, type Me, type Ok, type OperatorSession,
  type Overview, type PaymentQuery, type Product, type ProductCreate, type ProductQuery, type PurchaseResult,
  type QuickPurchase, type QuickSale, type Review, type ReviewAssignment, type ReviewRow, type SaleResult,
  type SubscriptionState, type UserSession, type UserSummary, type VendoraApi, type Workspace,
} from './types';

/**
 * In-memory sessions only. Supplier and operator tokens are kept apart and are
 * never written to localStorage/sessionStorage; the refresh token lives in an
 * HttpOnly cookie set by the API, so a page reload recovers via refresh.
 */
export const session = {
  supplierToken: '',
  supplierTenantId: '',
  operatorToken: '',
  operatorId: '',
  operatorRole: '',
  supplierPermissions: [] as string[],
  operatorPermissions: [] as string[],
};

export function clearSupplierSession() {
  session.supplierToken = ''; session.supplierTenantId = ''; session.supplierPermissions = [];
}
export function clearOperatorSession() {
  session.operatorToken = ''; session.operatorId = ''; session.operatorRole = ''; session.operatorPermissions = [];
}
export function applySupplierAuth(result: AuthResult) {
  session.supplierToken = result.accessToken;
  session.supplierTenantId = result.tenantId ?? '';
  return result;
}
export function applyOperatorAuth(result: OperatorSession) {
  session.operatorToken = result.accessToken;
  session.operatorId = result.operatorId;
  session.operatorRole = result.role;
  session.operatorPermissions = result.permissions ?? [];
  return result;
}

type Scope = 'supplier' | 'operator' | 'public';
const CSRF_COOKIE: Record<'supplier' | 'operator', string> = { supplier: 'supplier_csrf', operator: 'operator_csrf' };

export function readCookie(cookieString: string, name: string): string {
  for (const part of cookieString.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === name) {
      const value = rest.join('=');
      try { return decodeURIComponent(value); } catch { return value; }
    }
  }
  return '';
}

function queryString(values: object): string {
  const p = new URLSearchParams();
  Object.entries(values as Record<string, string | number | boolean | undefined>).forEach(([k, v]) => { if (v !== undefined) p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
}

interface RequestOptions {
  /** Idempotency-Key header; also marks a write as safe to replay after a refresh. */
  key?: string;
  /** Send the scoped bearer token (default true, except for public scope). */
  auth?: boolean;
  /** On 401, refresh once and replay when safe (default true for authed calls). */
  retry?: boolean;
}

export class HttpApi implements VendoraApi {
  private refreshing: Partial<Record<'supplier' | 'operator', Promise<unknown>>> = {};

  constructor(
    private base = '/api/v1',
    private cookieSource: () => string = () => (typeof document !== 'undefined' ? document.cookie : ''),
  ) {}

  private async raw<T>(scope: Scope, path: string, init: RequestInit, options: RequestOptions): Promise<Envelope<T>> {
    const token = options.auth === false || scope === 'public' ? ''
      : scope === 'supplier' ? session.supplierToken : session.operatorToken;
    const csrf = scope === 'public' ? '' : readCookie(this.cookieSource(), CSRF_COOKIE[scope]);
    let response: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetch(`${this.base}${path}`, {
        ...init,
        credentials: 'include',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'X-Vendora-Client': 'web',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(options.key ? { 'Idempotency-Key': options.key } : {}),
          ...init.headers,
        },
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'مش قادرين نوصل للسيرفر. مدخلاتك زي ما هي، جرّب تاني.');
    } finally { clearTimeout(timer); }
    const body = await response.json().catch(() => null) as Envelope<T> | { error: Fault } | null;
    const validSuccess = response.ok && body && 'data' in body && 'meta' in body && typeof (body as Envelope<T>).meta?.requestId === 'string';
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

  /**
   * Authed request with one refresh attempt. A 401 is replayed only when the
   * request is safe: a read, or a write carrying an Idempotency-Key (replayed
   * with the exact same key and body, so a financial operation is never
   * repeated under a new key). Other writes are not replayed automatically;
   * the session is renewed and the user confirms the action again.
   */
  private async request<T>(scope: Scope, path: string, init: RequestInit = {}, options: RequestOptions = {}): Promise<Envelope<T>> {
    const authed = scope !== 'public' && options.auth !== false;
    if (authed && !(scope === 'supplier' ? session.supplierToken : session.operatorToken)) {
      await this.refresh(scope as 'supplier' | 'operator');
    }
    try {
      return await this.raw<T>(scope, path, init, options);
    } catch (error) {
      if (!authed || options.retry === false || !(error instanceof ApiError) || error.status !== 401) throw error;
      try {
        await this.refresh(scope as 'supplier' | 'operator');
      } catch {
        if (scope === 'supplier') clearSupplierSession(); else clearOperatorSession();
        throw error;
      }
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'GET' || method === 'HEAD' || options.key) {
        return this.raw<T>(scope, path, init, options);
      }
      throw new ApiError(401, 'SESSION_REFRESHED', 'جلستك اتجددت. أكّد العملية مرة تانية عشان ما تتنفذش مرتين.', [], error.requestId);
    }
  }

  /** Single-flight refresh per scope, so parallel 401s rotate the cookie once. */
  refresh(scope: 'supplier' | 'operator'): Promise<AuthResult | OperatorSession> {
    const existing = this.refreshing[scope] as Promise<AuthResult | OperatorSession> | undefined;
    if (existing) return existing;
    const run = (async () => {
      if (scope === 'supplier') {
        const r = await this.raw<AuthResult>('supplier', '/auth/refresh', { method: 'POST' }, { auth: false, retry: false });
        return applySupplierAuth(r.data);
      }
      const r = await this.raw<OperatorSession>('operator', '/admin/auth/refresh', { method: 'POST' }, { auth: false, retry: false });
      return applyOperatorAuth(r.data);
    })();
    this.refreshing[scope] = run;
    void run.catch(() => undefined).finally(() => { if (this.refreshing[scope] === run) delete this.refreshing[scope]; });
    return run;
  }
  refreshSupplier() { return this.refresh('supplier') as Promise<AuthResult>; }
  refreshOperator() { return this.refresh('operator') as Promise<OperatorSession>; }

  private post<T>(scope: Scope, path: string, body: unknown, key?: string, options: RequestOptions = {}) {
    return this.request<T>(scope, path, { method: 'POST', body: JSON.stringify(body) }, { ...options, key });
  }

  /* ---- Public + supplier identity ---- */
  getIndustries() { return this.request<Industry[]>('public', '/public/industries'); }
  async register(body: { name: string; identifier: string; password: string }, key: string) {
    const r = await this.post<AuthResult>('supplier', '/auth/register', body, key, { auth: false, retry: false });
    applySupplierAuth(r.data); return r;
  }
  async login(body: { identifier: string; password: string }) {
    const r = await this.post<AuthResult>('supplier', '/auth/login', body, undefined, { auth: false, retry: false });
    applySupplierAuth(r.data); return r;
  }
  async logout() {
    try { await this.request<Ok>('supplier', '/auth/logout', { method: 'POST' }, { auth: false, retry: false }); }
    finally { clearSupplierSession(); }
  }
  createBusiness(body: { name: string; industrySlug: string }, key: string) {
    return this.post<Business>('supplier', '/businesses', body, key);
  }
  async switchTenant(tenantId: string) {
    const r = await this.post<AuthResult>('supplier', '/auth/switch-tenant', { tenantId });
    applySupplierAuth(r.data); return r;
  }
  getMe() { return this.request<Me>('supplier', '/me'); }
  patchMe(body: { name: string }) {
    return this.request<unknown>('supplier', '/me', { method: 'PATCH', body: JSON.stringify(body) });
  }
  changePassword(body: { currentPassword: string; newPassword: string }) {
    return this.post<unknown>('supplier', '/me/change-password', body);
  }
  getSessions() { return this.request<UserSession[]>('supplier', '/me/sessions'); }
  revokeSession(id: string) {
    return this.request<unknown>('supplier', `/me/sessions/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
  }
  getWorkspace() { return this.request<Workspace>('supplier', '/workspace'); }

  /* ---- Supplier commerce (existing P0) ---- */
  getProducts(q: ProductQuery = {}) { return this.request<Product[]>('supplier', `/products${queryString(q)}`); }
  postProducts(body: ProductCreate, key: string) { return this.post<Product>('supplier', '/products', body, key); }
  postPurchases(body: QuickPurchase, key: string) { return this.post<PurchaseResult>('supplier', '/purchases', body, key); }
  postSales(body: QuickSale, key: string) { return this.post<SaleResult>('supplier', '/sales', body, key); }

  /* ---- Operator identity + site admin ---- */
  async adminLogin(body: { email: string; password: string }) {
    const r = await this.post<OperatorSession>('operator', '/admin/auth/login', body, undefined, { auth: false, retry: false });
    applyOperatorAuth(r.data); return r;
  }
  async adminLogout() {
    try { await this.request<Ok>('operator', '/admin/auth/logout', { method: 'POST' }, { auth: false, retry: false }); }
    finally { clearOperatorSession(); }
  }
  getAdminUsers(q: { search?: string; cursor?: string; limit?: number } = {}) {
    return this.request<UserSummary[]>('operator', `/admin/users${queryString(q)}`);
  }
  createAdminAccount(body: AdminAccountCreate, key: string) {
    return this.post<AdminAccountResult>('operator', '/admin/accounts', body, key);
  }
  /** Response shape is not relied on; callers reload the list from the server. */
  setAdminUserStatus(id: string, body: { active: boolean; reason: string }, key: string) {
    return this.post<unknown>('operator', `/admin/users/${encodeURIComponent(id)}/status`, body, key);
  }
  getAdminBusinesses(q: { search?: string; cursor?: string; limit?: number } = {}) {
    return this.request<AdminBusiness[]>('operator', `/admin/businesses${queryString(q)}`);
  }
  suspendAdminBusiness(id: string, body: { version: number; reason: string }, key: string) {
    return this.post<unknown>('operator', `/admin/businesses/${encodeURIComponent(id)}/suspend`, body, key);
  }
  restoreAdminBusiness(id: string, body: { version: number; reason: string }, key: string) {
    return this.post<unknown>('operator', `/admin/businesses/${encodeURIComponent(id)}/restore`, body, key);
  }
  getAdminSubscriptions(q: { state?: SubscriptionState; cursor?: string; limit?: number } = {}) {
    return this.request<AdminSubscription[]>('operator', `/admin/subscriptions${queryString(q)}`);
  }
  adjustAdminSubscription(id: string, body: { version: number; state: SubscriptionState; end: string; reason: string }, key: string) {
    return this.post<unknown>('operator', `/admin/subscriptions/${encodeURIComponent(id)}/adjust`, body, key);
  }

  /* ---- Payment review (existing) ---- */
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
