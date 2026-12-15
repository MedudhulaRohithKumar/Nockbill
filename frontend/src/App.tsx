import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ShopProvider } from './context/ShopContext';
import { ToastProvider } from './context/ToastContext';
import { ModulePermissionKey } from './types';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { OrbitalLoader } from './components/common/OrbitalLoader';
import { MaintenanceScreen, MaintenanceStatus } from './components/common/MaintenanceScreen';
import api from './api/client';
// Route-level code splitting: keep initial entry bundle lightweight across all routes
const HomePage = lazy(() => import('./pages/HomePage').then(m => ({ default: m.HomePage })));
const AppLayout = lazy(() => import('./components/layout/AppLayout').then(m => ({ default: m.AppLayout })));
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/RegisterPage').then(m => ({ default: m.RegisterPage })));
const SubscriptionPaymentPage = lazy(() => import('./pages/SubscriptionPaymentPage').then(m => ({ default: m.SubscriptionPaymentPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then(m => ({ default: m.BillingPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(m => ({ default: m.InventoryPage })));
const PurchasesPage = lazy(() => import('./pages/PurchasesPage').then(m => ({ default: m.PurchasesPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then(m => ({ default: m.LeaderboardPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const SalesReturnPage = lazy(() => import('./pages/SalesReturnPage').then(m => ({ default: m.SalesReturnPage })));
const PriceListsPage = lazy(() => import('./pages/PriceListsPage').then(m => ({ default: m.PriceListsPage })));
const KhataPage = lazy(() => import('./pages/KhataPage').then(m => ({ default: m.KhataPage })));
const MarketingPage = lazy(() => import('./pages/MarketingPage').then(m => ({ default: m.MarketingPage })));
const FarmersInfoPage = lazy(() => import('./pages/FarmersInfoPage').then(m => ({ default: m.FarmersInfoPage })));
const SupportPage = lazy(() => import('./pages/SupportPage').then(m => ({ default: m.SupportPage })));
const DocsPage = lazy(() => import('./pages/DocsPage').then(m => ({ default: m.DocsPage })));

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

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'NockBill Solutions — Retail Billing, Inventory & GST Suite',
    description: 'NockBill Solutions — Retail Billing, Batch Stock, Code-128 Thermal Labels & GST Suite',
  },
  '/login': {
    title: 'Sign In — NockBill Solutions',
    description: 'Sign in to NockBill Solutions Agro Billing ERP counter and store console.',
  },
  '/register': {
    title: 'Open Store Account — NockBill Solutions',
    description: 'Create a NockBill Solutions store account for rapid POS billing, batch inventory, and GST compliance.',
  },
  '/subscription': {
    title: 'Plan & Subscription — NockBill Solutions',
    description: 'Activate and manage your NockBill Solutions Agro Billing ERP subscription.',
  },
  '/dashboard': {
    title: 'Dashboard — NockBill Solutions',
    description: 'Live daily revenue, stock alerts, Khata dues, and Agri Doctor recommendations.',
  },
  '/billing': {
    title: 'POS Billing — NockBill Solutions',
    description: 'Fast counter POS billing with barcode scanning, splits, discounts, and ESC/POS or A4 GST invoices.',
  },
  '/pos': {
    title: 'POS Terminal — NockBill Solutions',
    description: 'Fast counter POS billing with barcode scanning, splits, discounts, and ESC/POS or A4 GST invoices.',
  },
  '/inventory': {
    title: 'Stock & Inventory — NockBill Solutions',
    description: 'Batch stock management, FEFO/FIFO rotation, refills, and thermal barcode labels.',
  },
  '/products': {
    title: 'Product Catalog — NockBill Solutions',
    description: 'Manage fertilizer, pesticide, seed, micronutrient, and agricultural input SKUs.',
  },
  '/khata': {
    title: 'Farmer Khata & Form O — NockBill Solutions',
    description: 'Farmer credit ledger, supplier payables, cashier shift handover, and statutory Form O register.',
  },
  '/farmers': {
    title: 'Farmers Info & AI Insights — NockBill Solutions',
    description: 'Searchable farmer directory with instant hover preview, AI purchase predictions, and direct WhatsApp messaging.',
  },
  '/campaigns': {
    title: 'WhatsApp Broadcast — NockBill Solutions',
    description: 'Seasonal English crop advisory and farmer payment reminder WhatsApp broadcasts.',
  },
  '/marketing': {
    title: 'WhatsApp Broadcast — NockBill Solutions',
    description: 'Seasonal English crop advisory and farmer payment reminder WhatsApp broadcasts.',
  },
  '/returns': {
    title: 'Sales Returns — NockBill Solutions',
    description: 'Process customer sales returns, batch restocks, and credit refund notes.',
  },
  '/sales-returns': {
    title: 'Sales Returns — NockBill Solutions',
    description: 'Process customer sales returns, batch restocks, and credit refund notes.',
  },
  '/purchases': {
    title: 'Inward Purchases — NockBill Solutions',
    description: 'Distributor purchase invoices, landed costing, and inward batch stock entry.',
  },
  '/price-lists': {
    title: 'Price Lists — NockBill Solutions',
    description: 'Configure tiered farmer retail, wholesale, and bulk rate cards.',
  },
  '/reports': {
    title: 'GST & Financial Reports — NockBill Solutions',
    description: 'Export GSTR-1, GSTR-3B, profit and loss, and statutory stock valuation reports.',
  },
  '/analytics': {
    title: 'Analytics — NockBill Solutions',
    description: 'Real-time store category share, margin performance, and credit aging analytics.',
  },
  '/leaderboard': {
    title: 'Customer Leaderboard — NockBill Solutions',
    description: 'Top-purchasing farmers and repeat buyer retention leaderboard.',
  },
  '/settings': {
    title: 'Store Settings & Staff Access — NockBill Solutions',
    description: 'Configure store profile, statutory licenses, custom invoice templates, and staff RBAC permissions.',
  },
  '/support': {
    title: 'Support Desk — NockBill Solutions',
    description: 'Raise a support request or chat directly with NockBill platform support team.',
  },
  '/docs': {
    title: 'Docs & FAQs — NockBill Solutions',
    description: 'Step-by-step documentation, how-to guides, shortcuts, and FAQs for every NockBill ERP feature.',
  },
};

const RouteMetaSync: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    const meta = ROUTE_META[pathname] || ROUTE_META['/'];
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute('content', meta.description);
    }
  }, [pathname]);
  return null;
};

export const App: React.FC = () => {
  const [maintenance, setMaintenance] = useState<MaintenanceStatus | null>(null);
  const [checkingMaintenance, setCheckingMaintenance] = useState<boolean>(false);

  const checkMaintenanceStatus = useCallback(async () => {
    setCheckingMaintenance(true);
    try {
      const res = await api.get<MaintenanceStatus>('/system/maintenance-status');
      if (res.data?.maintenance_mode) {
        setMaintenance(res.data);
      } else {
        setMaintenance(null);
      }
    } catch {
      // Keep app usable if maintenance endpoint is temporarily unreachable
    } finally {
      setCheckingMaintenance(false);
    }
  }, []);

  useEffect(() => {
    void checkMaintenanceStatus();
    const onMaintenance = (ev: Event) => {
      const customEv = ev as CustomEvent<MaintenanceStatus>;
      if (customEv.detail?.maintenance_mode) {
        setMaintenance(customEv.detail);
      }
    };
    window.addEventListener('nockbill:maintenance', onMaintenance);
    return () => {
      window.removeEventListener('nockbill:maintenance', onMaintenance);
    };
  }, [checkMaintenanceStatus]);

  if (maintenance?.maintenance_mode) {
    return (
      <ErrorBoundary>
        <MaintenanceScreen
          status={maintenance}
          checking={checkingMaintenance}
          onRetry={() => void checkMaintenanceStatus()}
        />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <RouteMetaSync />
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
                  <Route path="/farmers" element={<ErrorBoundary><FarmersInfoPage /></ErrorBoundary>} />
                  <Route path="/campaigns" element={<PermissionRoute permission="whatsapp_broadcast"><MarketingPage /></PermissionRoute>} />
                  <Route path="/marketing" element={<PermissionRoute permission="whatsapp_broadcast"><MarketingPage /></PermissionRoute>} />
                  <Route path="/inventory" element={<PermissionRoute permission="inventory_view"><InventoryPage /></PermissionRoute>} />
                  <Route path="/products" element={<PermissionRoute permission="inventory_view"><InventoryPage /></PermissionRoute>} />
                  <Route path="/price-lists" element={<PermissionRoute permission="price_lists"><PriceListsPage /></PermissionRoute>} />
                  <Route path="/purchases" element={<PermissionRoute permission="purchases"><PurchasesPage /></PermissionRoute>} />
                  <Route path="/expenses" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/reports" element={<PermissionRoute permission="reports"><ReportsPage /></PermissionRoute>} />
                  <Route path="/leaderboard" element={<PermissionRoute permission="reports"><LeaderboardPage /></PermissionRoute>} />
                  <Route path="/analytics" element={<PermissionRoute permission="reports"><AnalyticsPage /></PermissionRoute>} />
                  <Route path="/support" element={<ErrorBoundary><SupportPage /></ErrorBoundary>} />
                  <Route path="/docs" element={<ErrorBoundary><DocsPage /></ErrorBoundary>} />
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
