import { HttpApi, session } from './client';
import { MockApi, MOCK_OPERATOR_ID } from './mock';

// Real API is the default everywhere, including dev. The local mock is used
// only when VITE_API_MODE=mock is set explicitly, and it covers just the
// products/payment-review demo: real auth, profile and site admin need the API.
const requestedMode = (import.meta.env.VITE_API_MODE as string | undefined) || 'real';
if (!['mock', 'real'].includes(requestedMode)) throw new Error('VITE_API_MODE must be mock or real');
export const apiMode = requestedMode as 'mock' | 'real';
export const mockApi = apiMode === 'mock' ? new MockApi() : null;
if (mockApi) {
  session.operatorId = MOCK_OPERATOR_ID;
  session.supplierPermissions = ['products.read', 'products.write', 'purchase.post', 'sales.confirm', 'catalog.cost', 'reports.profit'];
  session.operatorPermissions = ['overview.read', 'review.read', 'review.decide'];
}
export const httpApi = new HttpApi(import.meta.env.VITE_API_BASE_URL || '/api/v1');
export const api = mockApi ?? httpApi;
export { session };
