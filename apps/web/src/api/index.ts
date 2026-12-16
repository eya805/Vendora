import { HttpApi, session } from './client';
import { MockApi, MOCK_OPERATOR_ID } from './mock';

const requestedMode = (import.meta.env.VITE_API_MODE as string | undefined) ?? (import.meta.env.DEV ? 'mock' : 'real');
if (!['mock','real'].includes(requestedMode)) throw new Error('VITE_API_MODE must be mock or real');
export const apiMode = requestedMode;
export const mockApi = apiMode === 'mock' ? new MockApi() : null;
if (mockApi) {
  session.operatorId = MOCK_OPERATOR_ID;
  session.supplierPermissions = ['products.read', 'products.write', 'purchase.post', 'sales.confirm', 'catalog.cost', 'reports.profit'];
  session.operatorPermissions = ['overview.read', 'review.read', 'review.decide'];
}
export const api = mockApi ?? new HttpApi(import.meta.env.VITE_API_BASE_URL || '/api/v1');
export { session };
