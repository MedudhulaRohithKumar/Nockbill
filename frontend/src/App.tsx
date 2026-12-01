import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ShopProvider } from './context/ShopContext';
import { ToastProvider } from './context/ToastContext';
import { ModulePermissionKey } from './types';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { OrbitalLoader } from './components/common/OrbitalLoader';
import { HomePage } from './pages/HomePage';

// Route-level code splitting: keep initial landing page lightweight and fast
const AppLayout = lazy(() => import('./components/layout/AppLayout').then(m => ({ default: m.AppLayout })));
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/RegisterPage').then(m => ({ default: m.RegisterPage })));
const SubscriptionPaymentPage = lazy(() => import('./pages/SubscriptionPaymentPage').then(m => ({ default: m.SubscriptionPaymentPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then(m => ({ default: m.BillingPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(m => ({ default: m.InventoryPage })));
const PurchasesPage = lazy(() => import('./pages/PurchasesPage').then(m => ({ default: m.PurchasesPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const SalesReturnPage = lazy(() => import('./pages/SalesReturnPage').then(m => ({ default: m.SalesReturnPage })));
const PriceListsPage = lazy(() => import('./pages/PriceListsPage').then(m => ({ default: m.PriceListsPage })));
const KhataPage = lazy(() => import('./pages/KhataPage').then(m => ({ default: m.KhataPage })));
const MarketingPage = lazy(() => import('./pages/MarketingPage').then(m => ({ default: m.MarketingPage })));

const RouteLoading: React.FC = () => (
  <OrbitalLoader
    label="Loading NockBill OS..."
    subtext="Initializing fast-counter modules & secure grid..."
    fullscreen={true}
  />
);

// Protected route wrapper
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <OrbitalLoader
        label="Verifying Store Credentials..."
        subtext="Synchronizing secure multi-tenant session..."
        fullscreen={true}
      />
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // Enforce active subscription status for every account before accessing operational routes (SEC-01)
  const subStatus = (user?.subscription_status || '').toUpperCase();
  if (['PENDING', 'EXPIRED', 'SUSPENDED', 'CANCELLED', 'PAST_DUE'].includes(subStatus)) {
    return <Navigate to="/subscription" replace />;
  }

  return <>{children}</>;
};

const PermissionRoute: React.FC<{
  permission?: ModulePermissionKey;
  ownerOnly?: boolean;
  children: React.ReactNode;
}> = ({ permission, ownerOnly = false, children }) => {
  const { user, hasPermission } = useAuth();
  const isOwner = user?.role === 'owner';
  if (ownerOnly && !isOwner) {
    return <Navigate to="/dashboard" replace />;
  }
  if (permission && !isOwner && !hasPermission(permission)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <ErrorBoundary>{children}</ErrorBoundary>;
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <ShopProvider>
            <ToastProvider>
            <Suspense fallback={<RouteLoading />}>
              <Routes>
                {/* Public Marketing & Landing Page */}
                <Route path="/" element={<HomePage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/subscription" element={<SubscriptionPaymentPage />} />

                {/* Protected Shop ERP Routes */}
                <Route
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route path="/dashboard" element={<ErrorBoundary><DashboardPage /></ErrorBoundary>} />
                  <Route path="/billing" element={<PermissionRoute permission="billing"><BillingPage /></PermissionRoute>} />
                  <Route path="/pos" element={<PermissionRoute permission="billing"><BillingPage /></PermissionRoute>} />
                  <Route path="/returns" element={<PermissionRoute permission="returns"><SalesReturnPage /></PermissionRoute>} />
                  <Route path="/sales-returns" element={<PermissionRoute permission="returns"><SalesReturnPage /></PermissionRoute>} />
                  <Route path="/khata" element={<PermissionRoute permission="khata"><KhataPage /></PermissionRoute>} />
                  <Route path="/campaigns" element={<PermissionRoute permission="whatsapp_broadcast"><MarketingPage /></PermissionRoute>} />
                  <Route path="/marketing" element={<PermissionRoute permission="whatsapp_broadcast"><MarketingPage /></PermissionRoute>} />
                  <Route path="/inventory" element={<PermissionRoute permission="inventory_view"><InventoryPage /></PermissionRoute>} />
                  <Route path="/products" element={<PermissionRoute permission="inventory_view"><InventoryPage /></PermissionRoute>} />
                  <Route path="/price-lists" element={<PermissionRoute permission="price_lists"><PriceListsPage /></PermissionRoute>} />
                  <Route path="/purchases" element={<PermissionRoute permission="purchases"><PurchasesPage /></PermissionRoute>} />
                  <Route path="/expenses" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/reports" element={<PermissionRoute permission="reports"><ReportsPage /></PermissionRoute>} />
                  <Route path="/analytics" element={<PermissionRoute permission="reports"><AnalyticsPage /></PermissionRoute>} />
                  <Route path="/settings" element={<PermissionRoute ownerOnly><SettingsPage /></PermissionRoute>} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            </ToastProvider>
          </ShopProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
};

export default App;
