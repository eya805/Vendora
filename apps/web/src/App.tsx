import { Link, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { apiMode, mockApi } from './api';
import { OperatorProvider, RequireWorkspace, SupplierProvider } from './auth';
import HomePage from './pages/Home';
import { AdminLoginPage, LoginPage, RegisterPage } from './pages/Auth';
import ProductsPage from './pages/ProductsPage';
import ProfilePage from './pages/Profile';
import AdminSitePage from './pages/AdminSite';
import { AdminPaymentReviewPage, AdminPaymentsPage } from './pages/Admin';

export default function App() {
  return <>
    {apiMode === 'mock' && <div className="flex flex-wrap items-center justify-center gap-3 bg-warning-soft px-4 py-2 text-center text-sm font-semibold text-warning">
      <span>وضع تجريبي محلي — بيانات مختلقة، ولا يوجد سيرفر متصل.</span>
      <button className="min-h-8 underline" onClick={() => { mockApi?.reset(); location.reload(); }}>تصفير البيانات التجريبية</button>
    </div>}
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/app" element={<SupplierProvider><Outlet /></SupplierProvider>}>
        <Route index element={<Navigate to="/app/products" replace />} />
        <Route path="products" element={<RequireWorkspace><ProductsPage /></RequireWorkspace>} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin" element={<OperatorProvider><Outlet /></OperatorProvider>}>
        <Route index element={<AdminSitePage />} />
        <Route path="payments" element={<AdminPaymentsPage />} />
        <Route path="payments/:id" element={<AdminPaymentReviewPage />} />
      </Route>
      <Route path="*" element={<main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-3xl font-bold">الصفحة دي مش موجودة</h1><Link className="mt-5 inline-block font-bold text-primary" to="/">العودة للصفحة الرئيسية</Link></div></main>} />
    </Routes>
  </>;
}
