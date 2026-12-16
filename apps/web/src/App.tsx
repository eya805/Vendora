import { Navigate, Route, Routes } from 'react-router-dom';
import ProductsPage from './pages/ProductsPage';
import { AdminOverviewPage, AdminPaymentReviewPage, AdminPaymentsPage } from './pages/Admin';
import { apiMode, mockApi } from './api';

export default function App() {
  return <>
    {apiMode === 'mock' && <div className="flex flex-wrap items-center justify-center gap-3 bg-warning-soft px-4 py-2 text-center text-sm font-semibold text-warning">
      <span>وضع تجريبي محلي — بيانات مختلقة، ولا يوجد سيرفر متصل.</span>
      <button className="min-h-8 underline" onClick={() => { mockApi?.reset(); location.reload(); }}>تصفير البيانات التجريبية</button>
    </div>}
    <Routes>
      <Route path="/" element={<Navigate to="/app/products" replace />} />
      <Route path="/app" element={<Navigate to="/app/products" replace />} />
      <Route path="/app/products" element={<ProductsPage />} />
      <Route path="/admin" element={<AdminOverviewPage />} />
      <Route path="/admin/payments" element={<AdminPaymentsPage />} />
      <Route path="/admin/payments/:id" element={<AdminPaymentReviewPage />} />
      <Route path="*" element={<main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-3xl font-bold">الصفحة دي مش موجودة</h1><a className="mt-5 inline-block font-bold text-primary" href="/app/products">العودة للأصناف</a></div></main>} />
    </Routes>
  </>;
}
