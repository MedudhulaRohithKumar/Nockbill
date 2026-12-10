import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { NavLink, Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Receipt,
  Package,
  ShoppingBag,
  BarChart3,
  TrendingUp,
  Settings,
  LogOut,
  Menu,
  X,
  Sprout,
  RotateCcw,
  Tag,
  BookOpen,
  Send,
  Users,
  Truck,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  Bell,
  Sun,
  Moon,
  Lock,
  UserCheck,
  KeyRound,
  Banknote,
  RefreshCw,
  Sparkles,
  CreditCard,
  PanelLeftClose,
  PanelLeftOpen,
  Trophy,
  LifeBuoy
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useShop } from '../../context/ShopContext';
import { reportsApi } from '../../api';
import { StoreNotification } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { PdfViewerModal } from '../common/PdfViewerModal';

interface NavFlyoutItem {
  to: string;
  label: string;
  badge?: string;
}

interface NavItemDef {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  flyoutTitle: string;
  flyoutBadge: string;
  flyoutItems: NavFlyoutItem[];
}

const ROUTE_CHUNK_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  '/dashboard': () => import('../../pages/DashboardPage'),
  '/pos': () => import('../../pages/BillingPage'),
  '/billing': () => import('../../pages/BillingPage'),
  '/inventory': () => import('../../pages/InventoryPage'),
  '/farmers': () => import('../../pages/FarmersInfoPage'),
  '/leaderboard': () => import('../../pages/LeaderboardPage'),
  '/purchases': () => import('../../pages/PurchasesPage'),
  '/returns': () => import('../../pages/SalesReturnPage'),
  '/khata': () => import('../../pages/KhataPage'),
  '/reports': () => import('../../pages/ReportsPage'),
  '/analytics': () => import('../../pages/AnalyticsPage'),
  '/suppliers': () => import('../../pages/PriceListsPage'),
  '/campaigns': () => import('../../pages/MarketingPage'),
  '/settings': () => import('../../pages/SettingsPage'),
  '/support': () => import('../../pages/SupportPage'),
  '/docs': () => import('../../pages/DocsPage'),
};

export const AppLayout: React.FC = () => {
  const { user, logout, hasPermission } = useAuth();
  const { settings } = useShop();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    if (typeof document !== 'undefined' && document.cookie.includes('sidebar=closed')) {
      return false;
    }
    return true;
  });
  const toggleDesktopSidebar = () => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.cookie = `sidebar=${next ? 'open' : 'closed'};path=/;max-age=31536000`;
      }
      return next;
    });
  };
  const [isRefreshingTelemetry, setIsRefreshingTelemetry] = useState(false);
  const [showNotificationToast, setShowNotificationToast] = useState(false);
  const [notifications, setNotifications] = useState<StoreNotification[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(true);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const notificationMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const prefetchedRoutesRef = useRef<Set<string>>(new Set());

  const prefetchRouteChunk = useCallback((path: string) => {
    const loader = ROUTE_CHUNK_PREFETCHERS[path];
    if (!loader || prefetchedRoutesRef.current.has(path)) return;
    prefetchedRoutesRef.current.add(path);
    void loader().catch(() => {
      prefetchedRoutesRef.current.delete(path);
    });
  }, []);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      const isLightCookie = document.cookie.includes('theme=light');
      if (isLightCookie) return false;
      const isDarkCookie = document.cookie.includes('theme=dark');
      if (isDarkCookie) return true;
      return true;
    }
    return true;
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add('dark');
        document.cookie = 'theme=dark;path=/;max-age=31536000';
      } else {
        document.documentElement.classList.remove('dark');
        document.cookie = 'theme=light;path=/;max-age=31536000';
      }
      return next;
    });
  };

  const isOwner = (user?.role || '').toLowerCase() === 'owner';

  // Fetch live store notifications (avoid redundant /dashboard call on non-overview routes)
  const fetchTelemetry = useCallback(async () => {
    setIsRefreshingTelemetry(true);
    setLoadingNotifications(true);
    try {
      const notifData = await reportsApi.getNotifications();
      if (Array.isArray(notifData?.notifications)) {
        setNotifications(notifData.notifications);
      }
    } catch {
      // Telemetry sync
    } finally {
      setIsRefreshingTelemetry(false);
      setLoadingNotifications(false);
    }
  }, []);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !readNotificationIds.includes(n.id)),
    [notifications, readNotificationIds]
  );

  const criticalOrWarningUnread = useMemo(
    () => unreadNotifications.filter((n) => n.severity === 'critical' || n.severity === 'warning').length,
    [unreadNotifications]
  );

  const handleNotificationClick = (item: StoreNotification) => {
    setReadNotificationIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setShowNotificationToast(false);
    navigate(item.route);
  };

  const handleMarkAllRead = () => {
    setReadNotificationIds(notifications.map((n) => n.id));
  };

  useEffect(() => {
    void fetchTelemetry();
  }, [fetchTelemetry]);

  // Global hotkeys (F1-F10) for rapid counter switching
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is inside an input, textarea, or contentEditable
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'F1' && hasPermission('billing')) {
        e.preventDefault();
        navigate('/pos');
      } else if (e.key === 'F2' && hasPermission('inventory_view')) {
        e.preventDefault();
        navigate('/inventory');
      } else if (e.key === 'F3' && hasPermission('price_lists')) {
        e.preventDefault();
        navigate('/price-lists');
      } else if (e.key === 'F4' && hasPermission('purchases')) {
        e.preventDefault();
        navigate('/purchases');
      } else if (e.key === 'F6' && hasPermission('khata')) {
        e.preventDefault();
        navigate('/khata');
      } else if (e.key === 'F7' && hasPermission('returns')) {
        e.preventDefault();
        navigate('/returns');
      } else if (e.key === 'F8' && hasPermission('whatsapp_broadcast')) {
        e.preventDefault();
        navigate('/campaigns');
      } else if (e.key === 'F10' && hasPermission('reports')) {
        e.preventDefault();
        navigate('/analytics');
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [navigate, hasPermission]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showNotificationToast && notificationMenuRef.current && !notificationMenuRef.current.contains(target)) {
        setShowNotificationToast(false);
      }
      if (showProfileMenu && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotificationToast(false);
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showNotificationToast, showProfileMenu]);

  useEffect(() => {
    setShowProfileMenu(false);
    setShowNotificationToast(false);
  }, [location.pathname]);

  const handleLogout = () => {
    setShowProfileMenu(false);
    logout();
    navigate('/login');
  };

  const navItems: NavItemDef[] = useMemo(() => {
    const items: NavItemDef[] = [
      {
        to: '/dashboard',
        label: 'Dashboard',
        icon: LayoutDashboard,
        badge: 'LIVE',
        flyoutTitle: 'Modern Fluid ERP Dashboard',
        flyoutBadge: 'OVERVIEW',
        flyoutItems: [
          { to: '/dashboard', label: 'Today’s Gross & Sales Summary' },
          { to: '/dashboard', label: 'Counter Till & Fast-Till Radar' },
          { to: '/dashboard', label: 'FIFO Expiry Radar (<30 Days)' },
        ],
      },
    ];
    if (hasPermission('billing')) {
      items.push({
        to: '/pos',
        label: 'POS Billing',
        icon: Receipt,
        badge: 'Quick',
        flyoutTitle: 'POS Quick Billing Terminal',
        flyoutBadge: 'ACTIVE TILL',
        flyoutItems: [
          { to: '/pos', label: 'New Invoice' },
          { to: '/pos', label: 'Fast Counter Bill' },
          { to: '/pos?mode=invoices', label: 'Recent Invoices & 80mm Slips' },
          { to: '/pos', label: 'Instant Farmer Mobile Lookup' },
        ],
      });
    }
    if (hasPermission('returns')) {
      items.push({
        to: '/returns',
        label: 'Sales Returns',
        icon: RotateCcw,
        flyoutTitle: 'Sales Returns & Credit Notes',
        flyoutBadge: 'REFUNDS',
        flyoutItems: [
          { to: '/returns', label: 'Reverse Bill Search' },
          { to: '/returns?mode=credit-note', label: 'Issue GST Credit Note' },
          { to: '/returns?mode=defect', label: 'Batch Defect & Quarantine' },
        ],
      });
    }
    if (hasPermission('khata')) {
      items.push({
        to: '/khata',
        label: 'Khata & Compliance',
        icon: BookOpen,
        badge: 'Credit',
        flyoutTitle: 'Farmer Khata & Form O Compliance',
        flyoutBadge: 'LEDGER',
        flyoutItems: [
          { to: '/khata?tab=farmers', label: 'Farmer Credit Ledger (Khata)' },
          { to: '/khata?tab=suppliers', label: 'Supplier Payables Ledger' },
          { to: '/khata?tab=compliance', label: 'Form O Statutory Audit Register' },
        ],
      });
    }
    if (
      hasPermission('billing') ||
      hasPermission('khata') ||
      hasPermission('reports') ||
      hasPermission('whatsapp_broadcast')
    ) {
      items.push({
        to: '/farmers',
        label: 'Farmers Info',
        icon: Users,
        badge: 'AI',
        flyoutTitle: 'Farmers Directory & AI Intelligence',
        flyoutBadge: 'CRM + AI',
        flyoutItems: [
          { to: '/farmers', label: 'Search All Farmers & Hover Preview' },
          { to: '/farmers', label: 'AI Purchase Predictions & WhatsApp' },
        ],
      });
    }
    if (hasPermission('whatsapp_broadcast')) {
      items.push({
        to: '/campaigns',
        label: 'WhatsApp Broadcast',
        icon: Send,
        badge: 'Marketing',
        flyoutTitle: 'WhatsApp Broadcast & Crop Campaigns',
        flyoutBadge: 'META CLOUD',
        flyoutItems: [
          { to: '/campaigns', label: 'Seasonal Outbreak Alert' },
          { to: '/campaigns', label: 'WhatsApp Campaign Dispatcher' },
          { to: '/campaigns', label: 'Audience Cluster Matcher' },
        ],
      });
    }
    if (hasPermission('inventory_view')) {
      items.push({
        to: '/inventory',
        label: 'Inventory & Stock',
        icon: Package,
        badge: hasPermission('inventory_manage') || hasPermission('inventory_refill') ? undefined : 'Read Only',
        flyoutTitle: 'Inventory & Stock Management',
        flyoutBadge: 'STOCK',
        flyoutItems: [
          { to: '/inventory', label: 'SKU Master & FIFO Batches' },
          { to: '/inventory', label: '50x25mm Barcode Label Simulator' },
          { to: '/inventory', label: 'Near-Expiry Alerts (<45 Days)' },
        ],
      });
    }
    if (hasPermission('price_lists')) {
      items.push({
        to: '/price-lists',
        label: 'Price Lists',
        icon: Tag,
        badge: 'Owner',
        flyoutTitle: 'Price Lists & Tier Pricing',
        flyoutBadge: 'MARGINS',
        flyoutItems: [
          { to: '/price-lists', label: '4-Tier Price Matrix' },
          { to: '/price-lists', label: 'Automated Margin Guardrails' },
        ],
      });
    }
    if (hasPermission('purchases')) {
      items.push({
        to: '/purchases',
        label: 'Inward Purchases',
        icon: ShoppingBag,
        flyoutTitle: 'Inward Purchases',
        flyoutBadge: 'GRN',
        flyoutItems: [
          { to: '/purchases', label: 'Inward Delivery Challan Entry' },
          { to: '/purchases?mode=new', label: 'Supplier GST Tax Inward' },
        ],
      });
    }
    if (hasPermission('reports')) {
      items.push(
        {
          to: '/reports',
          label: 'GST & Reports',
          icon: BarChart3,
          flyoutTitle: 'GST & Statutory Reports',
          flyoutBadge: 'AUDIT',
          flyoutItems: [
            { to: '/reports', label: 'GSTR-1 & B2C Daily Registers' },
            { to: '/leaderboard', label: 'Customer Purchase Leaderboard' },
            { to: '/reports?type=form-o', label: 'Form O State Filings' },
            { to: '/reports?type=hsn', label: 'HSN-wise Tax Summary' },
          ],
        },
        {
          to: '/leaderboard',
          label: 'Leaderboard',
          icon: Trophy,
          badge: 'Top',
          flyoutTitle: 'Customer Purchase Leaderboard',
          flyoutBadge: 'TOP BUYERS',
          flyoutItems: [
            { to: '/leaderboard', label: 'Top Purchasing Farmers & Repeat Buyers' },
            { to: '/analytics', label: 'Top Buyer Analytics Card' },
          ],
        },
        {
          to: '/analytics',
          label: 'Analytics',
          icon: TrendingUp,
          badge: 'Live',
          flyoutTitle: 'Business Analytics & Insights',
          flyoutBadge: 'METRICS',
          flyoutItems: [
            { to: '/analytics', label: 'Seasonal Margin Velocity Curve' },
            { to: '/analytics', label: 'Category Profit Mix' },
            { to: '/analytics', label: 'Credit Aging Risk Brackets' },
          ],
        },
      );
    }
    items.push({
      to: '/support',
      label: 'Support',
      icon: LifeBuoy,
      badge: 'Help',
      flyoutTitle: 'NockBill Help & Support Desk',
      flyoutBadge: 'TICKETS',
      flyoutItems: [
        { to: '/support', label: 'Raise Support Ticket' },
        { to: '/support', label: 'Track Owner Replies & Status' },
      ],
    });
    if (isOwner) {
      items.push({
        to: '/settings',
        label: 'Settings & Config',
        icon: Settings,
        flyoutTitle: 'Store Settings & Invoice Studio',
        flyoutBadge: 'ADMIN',
        flyoutItems: [
          { to: '/settings', label: 'Store & Licenses Profile' },
          { to: '/settings', label: 'Custom Invoice Templates' },
          { to: '/settings', label: 'Bank & Merchant UPI QR' },
          { to: '/settings', label: 'Staff & RBAC Permissions' },
        ],
      });
    }
    return items;
  }, [hasPermission, isOwner]);

  const bottomNavItems = useMemo(() => {
    const list: Array<{ to: string; label: string; icon: React.ComponentType<{ className?: string }> }> = [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ];
    if (hasPermission('billing')) list.push({ to: '/pos', label: 'Billing', icon: Receipt });
    if (hasPermission('inventory_view')) list.push({ to: '/inventory', label: 'Stock', icon: Package });
    if (hasPermission('khata')) list.push({ to: '/khata', label: 'Credit', icon: BookOpen });
    if (hasPermission('reports')) list.push({ to: '/reports', label: 'Reports', icon: BarChart3 });
    return list;
  }, [hasPermission]);

  const isNavItemActive = useCallback(
    (to: string): boolean => {
      if (to === '/reports') {
        return location.pathname === '/reports';
      }
      return (
        location.pathname === to ||
        (to === '/pos' && location.pathname === '/billing') ||
        (to === '/inventory' && location.pathname === '/products') ||
        (to === '/campaigns' && location.pathname === '/marketing') ||
        (to === '/returns' && location.pathname === '/sales-returns')
      );
    },
    [location.pathname]
  );

  // User initials for the bottom profile badge
  const userInitials = useMemo(() => {
    if (user?.full_name) {
      return user.full_name
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();
    }
    return (user?.username || 'OP').slice(0, 2).toUpperCase();
  }, [user]);

  const shopNameDisplay = settings.shop_name || `${user?.full_name || 'Store'}'s Agro Kendra`;
  const gstinDisplay = settings.gstin ? settings.gstin.slice(0, 10) : 'KA-BLR-2023';

  return (
    <div className="min-h-screen bg-surface dark:bg-slate-950 font-sans text-on-surface dark:text-slate-100 antialiased flex flex-col transition-colors">
      {/* =========================================================================
          1. OPENABLE / CLOSABLE LEFT SIDEBAR PANEL (w-60 when open, w-20 icon rail when closed)
      ========================================================================= */}
      <aside
        id="desktop-sidebar-nav"
        aria-label="Sidebar Navigation"
        className={`hidden md:flex fixed left-0 top-0 bottom-0 z-40 bg-surface-container-low dark:bg-slate-900 border-r border-outline-variant/30 dark:border-slate-800 flex-col justify-between py-3.5 select-none transition-all duration-200 shadow-sm ${
          desktopSidebarOpen ? 'w-60' : 'w-20'
        }`}
      >
        <div
          className={`flex flex-col gap-3 overflow-y-auto overflow-x-hidden ${
            desktopSidebarOpen ? 'px-3' : 'px-2 items-center'
          }`}
        >
          {/* Top: Brand Header + Close Sidebar Button (when open) or Centered Emblem (when closed) */}
          <div
            className={`flex items-center pb-2 border-b border-outline-variant/25 dark:border-slate-800 w-full ${
              desktopSidebarOpen ? 'justify-between gap-2' : 'justify-center'
            }`}
          >
            <Link
              to="/dashboard"
              title={`${shopNameDisplay} • NockBill Agro ERP`}
              className="flex items-center gap-2.5 min-w-0 group"
            >
              <div className="w-10 h-10 bg-primary text-on-primary rounded-xl flex items-center justify-center shadow-md transition-transform group-hover:scale-105 shrink-0 relative">
                <Sprout className="w-5 h-5" />
                <span className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-slate-900" />
              </div>
              {desktopSidebarOpen && (
                <div className="min-w-0">
                  <span className="block text-xs font-black text-on-surface dark:text-white truncate">
                    {shopNameDisplay}
                  </span>
                  <span className="block text-[10px] font-semibold text-primary dark:text-emerald-400">
                    NockBill Agro ERP
                  </span>
                </div>
              )}
            </Link>
            {desktopSidebarOpen && (
              <button
                type="button"
                onClick={toggleDesktopSidebar}
                aria-label="Close Sidebar Navigation"
                aria-expanded={desktopSidebarOpen}
                aria-controls="desktop-sidebar-nav"
                title="Collapse Left Navigation Panel"
                className="p-1.5 rounded-lg text-on-surface-variant dark:text-slate-400 hover:text-primary dark:hover:text-emerald-400 hover:bg-surface-container-high dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Navigation Items */}
          <nav className={`flex flex-col gap-1 w-full ${desktopSidebarOpen ? '' : 'items-center'}`}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = isNavItemActive(item.to);

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  title={desktopSidebarOpen ? undefined : item.label}
                  onMouseEnter={() => prefetchRouteChunk(item.to)}
                  onFocus={() => prefetchRouteChunk(item.to)}
                  className={
                    desktopSidebarOpen
                      ? `flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs transition-all duration-150 ${
                          isActive
                            ? 'bg-primary text-on-primary shadow-sm font-bold'
                            : 'text-on-surface-variant dark:text-slate-300 hover:text-primary dark:hover:text-emerald-400 hover:bg-primary-container/20 dark:hover:bg-slate-800 font-semibold'
                        }`
                      : `w-11 h-11 mx-auto flex items-center justify-center rounded-xl transition-all duration-150 ${
                          isActive
                            ? 'bg-primary text-on-primary shadow-sm'
                            : 'text-on-surface-variant dark:text-slate-300 hover:text-primary dark:hover:text-emerald-400 hover:bg-primary-container/20 dark:hover:bg-slate-800'
                        }`
                  }
                >
                  {desktopSidebarOpen ? (
                    <>
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 stroke-[2.2] shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge && (
                        <span
                          className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full uppercase shrink-0 ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-primary-container/25 dark:bg-emerald-950/60 text-primary dark:text-emerald-400'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </>
                  ) : (
                    <Icon className="w-5 h-5 stroke-[2.2] shrink-0" />
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className={`pt-2 border-t border-outline-variant/25 dark:border-slate-800 w-full ${desktopSidebarOpen ? 'px-3' : 'px-2 flex justify-center'}`}>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Lock Counter & Logout"
            title={desktopSidebarOpen ? undefined : 'Lock Counter & Logout'}
            className={
              desktopSidebarOpen
                ? 'w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-critical-rose hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer'
                : 'w-11 h-11 flex items-center justify-center rounded-xl text-critical-rose hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer'
            }
          >
            {desktopSidebarOpen ? (
              <>
                <span className="flex items-center gap-2">
                  <LogOut className="w-4 h-4" />
                  <span>Lock Counter &amp; Logout</span>
                </span>
                <Lock className="w-3.5 h-3.5" />
              </>
            ) : (
              <LogOut className="w-5 h-5" />
            )}
          </button>
        </div>
      </aside>

      {/* =========================================================================
          2. STICKY HEADER TELEMETRY RIBBON (h-16 / 64px)
      ========================================================================= */}
      <header
        role="banner"
        className={`fixed top-0 left-0 ${desktopSidebarOpen ? 'md:left-60' : 'md:left-20'} right-0 h-16 z-30 bg-surface/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-outline-variant/30 dark:border-slate-800 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 flex items-center justify-between gap-2 sm:gap-4 transition-all duration-200`}
      >
        {/* Left: Sidebar/Mobile Toggles & Store Credentials */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          {/* Desktop Open/Close Left Panel Button */}
          <button
            type="button"
            onClick={toggleDesktopSidebar}
            aria-label={desktopSidebarOpen ? 'Close Sidebar Navigation' : 'Open Sidebar Navigation'}
            aria-expanded={desktopSidebarOpen}
            aria-controls="desktop-sidebar-nav"
            title={desktopSidebarOpen ? 'Close Navigation Sidebar' : 'Open Navigation Sidebar'}
            className="hidden md:flex items-center justify-center w-9 h-9 rounded-xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-800 text-on-surface-variant dark:text-slate-300 hover:text-primary dark:hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
          >
            {desktopSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          {/* Mobile hamburger trigger */}
          <button
            type="button"
            aria-label="Toggle Mobile Menu"
            onClick={() => setMobileMenuOpen(prev => !prev)}
            className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-on-surface-variant dark:text-slate-300 hover:text-primary rounded-xl shrink-0"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          {/* Store Credentials */}
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-forest-emerald" />
              </span>
              <span className="text-xs sm:text-sm font-black text-on-surface dark:text-white tracking-tight truncate max-w-[105px] xs:max-w-[145px] sm:max-w-xs">
                {shopNameDisplay}
              </span>
              <span className="hidden sm:inline-block rounded-md bg-surface-container-high dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-bold text-on-surface-variant dark:text-slate-300 shrink-0">
                #{gstinDisplay}
              </span>
            </div>

            {/* Statutory Agricultural Badges */}
            <div className="hidden lg:flex items-center gap-1.5 text-[9px] font-bold mt-0.5">
              <span className="text-outline dark:text-slate-400 uppercase tracking-wider text-[8px]">LICENSES:</span>
              <span className="px-1.5 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                FERT: {settings.fertilizer_license_no || 'FERT-OK'}
              </span>
              <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                PEST: {settings.pesticide_license_no || 'PEST-2026'}
              </span>
              <span className="px-1.5 py-0.2 rounded bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                SEED: {settings.seed_license_no || 'SEED-REG'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Live Telemetry Controls */}
        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
          {/* Central Govt Cloud Sync Indicator + NockBill Docs Button */}
          <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4 text-forest-emerald" />
            <span className="text-[11px] font-bold">Cloud Sync</span>
            <span className="rounded bg-emerald-200/80 dark:bg-emerald-900/80 px-1 py-0.2 text-[9px] font-mono font-bold text-emerald-900 dark:text-emerald-200">
              ONLINE
            </span>
          </div>

          <Link
            to="/docs"
            aria-label="NockBill Documentation and FAQs"
            title="NockBill Docs, Step-by-Step Guides & FAQs"
            onMouseEnter={() => prefetchRouteChunk('/docs')}
            onFocus={() => prefetchRouteChunk('/docs')}
            className={`min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border px-2 sm:px-2.5 py-1.5 text-xs font-bold transition-all active:scale-95 shrink-0 ${
              location.pathname === '/docs'
                ? 'border-emerald-600 bg-emerald-700 text-white shadow-sm'
                : 'border-outline-variant/40 dark:border-slate-700 bg-surface-container-lowest dark:bg-slate-800 text-on-surface dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold">Docs</span>
          </Link>

          {/* Dark / Light Mode Toggle Button */}
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="w-9 h-9 sm:w-auto sm:h-auto flex items-center justify-center rounded-xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-800 p-2 text-on-surface-variant dark:text-amber-400 hover:text-primary transition-all active:scale-95 shrink-0"
          >
            {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
          </button>

          {/* Refresh Telemetry Action (hidden on narrow phones to keep top bar unclipped) */}
          <button
            type="button"
            onClick={() => void fetchTelemetry()}
            disabled={isRefreshingTelemetry}
            aria-label="Refresh Counter Telemetry"
            className="hidden sm:flex items-center justify-center rounded-xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-800 p-2 text-on-surface-variant dark:text-slate-300 hover:text-primary transition-all active:scale-95 disabled:opacity-50 shrink-0"
            title="Refresh Live Telemetry"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshingTelemetry ? 'animate-spin text-primary' : ''}`} />
          </button>

          {/* Notification Bell */}
          <div ref={notificationMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={showNotificationToast}
              onClick={() => {
                setShowProfileMenu(false);
                setShowNotificationToast((prev) => !prev);
              }}
              className="w-9 h-9 sm:w-auto sm:h-auto flex items-center justify-center rounded-xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-800 p-2 text-on-surface-variant dark:text-slate-300 hover:text-primary transition-all relative"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications.length > 0 && (
                <span
                  aria-label={`${unreadNotifications.length} unread store notifications`}
                  className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-black text-white flex items-center justify-center shadow-xs ${
                    criticalOrWarningUnread > 0 ? 'bg-critical-rose' : 'bg-emerald-600'
                  }`}
                >
                  {unreadNotifications.length > 9 ? '9+' : unreadNotifications.length}
                </span>
              )}
            </button>

            {showNotificationToast && (
              <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[4.25rem] sm:top-auto sm:mt-2 sm:w-96 max-h-[70dvh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-3 z-50 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-100">Store Notifications</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                        unreadNotifications.length > 0
                          ? criticalOrWarningUnread > 0
                            ? 'text-rose-700 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {unreadNotifications.length > 0 ? `${unreadNotifications.length} NEW` : 'ALL CAUGHT UP'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {unreadNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline px-1.5 py-0.5 rounded cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void fetchTelemetry()}
                      disabled={isRefreshingTelemetry}
                      aria-label="Refresh Store Notifications"
                      className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:text-primary px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRefreshingTelemetry ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-y-auto space-y-2 pr-0.5">
                  {loadingNotifications && notifications.length === 0 ? (
                    <div className="py-6 text-center text-slate-500 dark:text-slate-400">
                      Checking stock, expiry, Khata &amp; compliance alerts...
                    </div>
                  ) : notifications.length === 0 ? (
                    <div className="py-6 text-center text-slate-500 dark:text-slate-400">
                      All operations look healthy. No pending store alerts right now.
                    </div>
                  ) : (
                    notifications.map((item) => {
                      const isRead = readNotificationIds.includes(item.id);
                      const dotClass =
                        item.severity === 'critical'
                          ? 'bg-rose-500'
                          : item.severity === 'warning'
                          ? 'bg-amber-500'
                          : item.severity === 'success'
                          ? 'bg-emerald-500'
                          : 'bg-sky-500';
                      const cardTone =
                        item.severity === 'critical'
                          ? 'border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/25'
                          : item.severity === 'warning'
                          ? 'border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
                          : 'border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-all hover:border-emerald-400 dark:hover:border-emerald-500 flex items-start gap-2.5 cursor-pointer ${cardTone} ${
                            isRead ? 'opacity-70' : ''
                          }`}
                        >
                          <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">{item.title}</p>
                              <span className="text-[9px] font-mono uppercase font-bold px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700 shrink-0">
                                {item.category}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                              {item.message}
                            </p>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-1" />
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Interactive Top-Right User Profile Menu */}
          <div ref={profileMenuRef} className="relative pl-1 sm:pl-2 sm:border-l border-outline-variant/30 dark:border-slate-800 shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={showProfileMenu}
              aria-label="User Profile and Session Options"
              onClick={() => {
                setShowNotificationToast(false);
                setShowProfileMenu((prev) => !prev);
              }}
              className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-surface-container-low dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <div className="hidden md:block text-right">
                <div className="text-xs font-bold text-on-surface dark:text-white truncate max-w-[120px]">
                  {user?.full_name || user?.username || 'Store Owner'}
                </div>
                <div className="text-[9px] font-bold tracking-wider text-purple-700 dark:text-purple-400 uppercase">
                  {isOwner ? 'Authorized Licensee' : 'Counter Operator'}
                </div>
              </div>
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-800 text-xs font-black text-white shadow-xs ring-2 ring-emerald-200 dark:ring-emerald-800">
                {userInitials}
              </div>
              <ChevronDown
                className={`hidden md:block w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                  showProfileMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showProfileMenu && (
              <div
                role="menu"
                aria-label="Operator Account Details"
                className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[4.25rem] sm:top-auto sm:mt-2 sm:w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-3.5 z-50 text-xs animate-in fade-in slide-in-from-top-1 duration-150"
              >
                <div className="flex items-center gap-2.5 pb-2.5 mb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="w-10 h-10 rounded-full bg-emerald-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {userInitials}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                      {user?.full_name || user?.username || 'Store Operator'}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      @{user?.username || 'operator'}
                    </div>
                    {user?.email && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {user.email}
                      </div>
                    )}
                    {user?.phone && (
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        +91 {user.phone}
                      </div>
                    )}
                    <span className="inline-block mt-1 text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 uppercase">
                      {isOwner ? 'ADMINISTRATOR' : 'CASHIER POS'}
                    </span>
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 px-2 pb-2 truncate">
                  Store: <strong className="text-slate-800 dark:text-slate-200">{shopNameDisplay}</strong>
                </div>

                <div className="space-y-1">
                  {isOwner && (
                    <Link
                      to="/settings"
                      role="menuitem"
                      onClick={() => setShowProfileMenu(false)}
                      className="flex items-center justify-between px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                        <span>Store Settings &amp; Terminal PIN</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    </Link>
                  )}

                  {isOwner && (
                    <Link
                      to="/subscription"
                      role="menuitem"
                      onClick={() => setShowProfileMenu(false)}
                      className="flex items-center justify-between px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                        <span>Subscription &amp; Plan</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    </Link>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="w-full flex items-center justify-between px-2.5 py-2 text-xs text-critical-rose hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors font-semibold"
                  >
                    <span className="flex items-center gap-2">
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Lock Till &amp; Logout</span>
                    </span>
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* =========================================================================
          3. RECLAIMED CANVAS WORKSTATION
      ========================================================================= */}
      <main className={`${desktopSidebarOpen ? 'md:pl-60' : 'md:pl-20'} md:pt-16 min-h-screen bg-surface dark:bg-slate-950 text-on-surface dark:text-slate-100 flex-1 w-full max-w-full min-w-0 overflow-x-clip pt-16 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-6 transition-all duration-200`}>
        <Outlet />
      </main>

      <PdfViewerModal />

      {/* =========================================================================
          4. MOBILE SLIDE-OVER DRAWER MENU
      ========================================================================= */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="md:hidden fixed inset-0 z-50 flex bg-black/60 backdrop-blur-sm"
        >
          <aside
            aria-label="Mobile Menu"
            className="w-72 max-w-[82vw] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 h-full p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] flex flex-col justify-between shadow-2xl overflow-y-auto border-r border-slate-200 dark:border-slate-800"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center">
                    <Sprout className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-bold text-xs text-slate-900 dark:text-white truncate max-w-[150px]">{shopNameDisplay}</h2>
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">NockBill Agro ERP</p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close Mobile Navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(item.to);

                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                        <span>{item.label}</span>
                      </div>
                    </NavLink>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 p-2.5 rounded-xl text-xs font-bold text-critical-rose hover:bg-rose-50 dark:hover:bg-rose-950/40 border-t border-slate-100 dark:border-slate-800 mt-4"
            >
              <LogOut className="w-4 h-4" />
              <span>Lock Counter & Logout</span>
            </button>
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* =========================================================================
          5. MOBILE BOTTOM NAVIGATION BAR
      ========================================================================= */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pt-1.5 pl-[max(0.5rem,env(safe-area-inset-left,0px))] pr-[max(0.5rem,env(safe-area-inset-right,0px))] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex items-center justify-around z-30 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]"
      >
        {bottomNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.to || (item.to === '/pos' && location.pathname === '/billing');
          const isBilling = item.to === '/pos';

          if (isBilling) {
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="flex flex-col items-center -mt-4 relative group"
              >
                <div className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                  isActive
                    ? 'bg-emerald-600 text-white ring-4 ring-emerald-100 dark:ring-emerald-900 shadow-emerald-700/30'
                    : 'bg-emerald-800 text-emerald-100 ring-4 ring-white dark:ring-slate-900 shadow-emerald-900/20'
                }`}>
                  <Icon className="w-6 h-6 stroke-[2.2]" />
                </div>
                <span className={`text-[10px] font-bold mt-1 ${isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}`}>
                  {item.label}
                </span>
              </NavLink>
            );
          }

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center py-1 px-2.5 rounded-xl text-[11px] font-medium transition-colors ${
                isActive ? 'text-emerald-800 dark:text-emerald-300 font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'text-emerald-700 dark:text-emerald-400 stroke-[2.5]' : 'text-slate-400 dark:text-slate-500'}`} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}

        {/* Quick Menu Button for Mobile */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(prev => !prev)}
          className={`flex flex-col items-center py-1 px-2.5 rounded-xl text-[11px] font-medium transition-colors ${
            mobileMenuOpen ? 'text-emerald-800 dark:text-emerald-300 font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {mobileMenuOpen ? (
            <X className="w-5 h-5 mb-0.5 text-emerald-800 dark:text-emerald-300 stroke-[2.5]" />
          ) : (
            <Menu className="w-5 h-5 mb-0.5 text-slate-400 dark:text-slate-500" />
          )}
          <span>More</span>
        </button>
      </nav>
    </div>
  );
};
