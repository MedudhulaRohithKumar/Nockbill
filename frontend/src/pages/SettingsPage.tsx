import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Store,
  FileText,
  Landmark,
  Users,
  Save,
  AlertCircle,
  Check,
  Upload,
  Trash2,
  Download,
  RefreshCw,
  Printer,
  QrCode,
  UserPlus,
  Edit3,
  X,
  ChevronRight,
  ChevronDown,
  Palette,
  Search,
  Sparkles,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useAuth } from '../context/AuthContext';
import {
  ShopSettings,
  IamUser,
  InvoiceTemplateId,
  Sale,
  ModulePermissionKey,
  ModulePermissions,
  DEFAULT_STAFF_PERMISSIONS,
} from '../types';
import {
  sanitizeTextInput,
  sanitizeCodeInput,
  sanitizePhoneInput,
  sanitizePincodeInput,
  isValidPhone,
  isValidPincode,
  isValidGstin,
  isValidIfsc,
} from '../utils/formatters';
import { authApi, settingsApi, getErrorMessage } from '../api';
import { openPdfForPrintFromApi } from '../utils/pdfExport';
import { CustomSelect } from '../components/common/CustomSelect';
import { InvoiceDocumentView } from '../components/billing/InvoiceReceiptModal';

type SettingsTabId = 'store' | 'templates' | 'bank' | 'staff';

interface SettingsDirectoryEntry {
  id: string;
  title: string;
  description: string;
  tab: SettingsTabId;
  tabLabel: string;
  sectionId: string;
  focusInputId?: string;
  keywords: string[];
}

const SETTINGS_DIRECTORY: SettingsDirectoryEntry[] = [
  {
    id: 'shop-info',
    title: 'Shop Name, Phone & Address',
    description: 'Edit your business name, proprietor, phone, email, and counter address.',
    tab: 'store',
    tabLabel: 'Shop & Licenses',
    sectionId: 'section-shop-info',
    focusInputId: 'shop_name',
    keywords: ['shop name', 'store', 'owner', 'phone', 'mobile', 'email', 'address', 'city', 'state', 'pincode'],
  },
  {
    id: 'licenses',
    title: 'GSTIN & Trade Licenses',
    description: 'Set your GSTIN, Fertilizer License, Pesticide License, and Seed License.',
    tab: 'store',
    tabLabel: 'Shop & Licenses',
    sectionId: 'section-licenses',
    focusInputId: 'shop_gstin',
    keywords: ['gst', 'gstin', 'fertilizer', 'pesticide', 'seed', 'license', 'compliance', 'tax'],
  },
  {
    id: 'logo',
    title: 'Store Logo & Monogram',
    description: 'Upload or remove the shop logo printed on top of invoices.',
    tab: 'store',
    tabLabel: 'Shop & Licenses',
    sectionId: 'section-logo',
    keywords: ['logo', 'image', 'branding', 'seal', 'monogram', 'photo', 'upload'],
  },
  {
    id: 'utilities',
    title: 'Test Slip, Backup & Reset',
    description: 'Print an 80mm test slip, download settings backup JSON, or discard edits.',
    tab: 'store',
    tabLabel: 'Shop & Licenses',
    sectionId: 'section-utilities',
    keywords: ['backup', 'export', 'json', 'test slip', '80mm', 'printer', 'reset', 'discard', 'restore'],
  },
  {
    id: 'template-layout',
    title: 'Invoice Templates & Style',
    description: 'Switch between Classic GST, Modern Corporate, Compact Retail, or Thermal 80mm.',
    tab: 'templates',
    tabLabel: 'Invoice Design',
    sectionId: 'section-template-layout',
    keywords: ['template', 'layout', 'classic', 'modern', 'compact', 'thermal', '80mm', 'receipt', 'design', 'pdf'],
  },
  {
    id: 'template-text',
    title: 'Accent Color, Tagline, Footer & Terms',
    description: 'Customize brand accent color, invoice prefix, tagline, signature, and terms.',
    tab: 'templates',
    tabLabel: 'Invoice Design',
    sectionId: 'section-template-text',
    focusInputId: 'invoice_prefix',
    keywords: ['color', 'accent', 'tagline', 'footer', 'signature', 'prefix', 'terms', 'conditions', 'powered by nockbill'],
  },
  {
    id: 'template-toggles',
    title: 'Show/Hide Invoice Sections (HSN, Batch, QR, Logo)',
    description: 'Toggle store logo, licenses, bank QR, batch/expiry dates, HSN codes, and 80mm mode.',
    tab: 'templates',
    tabLabel: 'Invoice Design',
    sectionId: 'section-template-toggles',
    focusInputId: 'toggle_hsn',
    keywords: ['hsn', 'batch', 'expiry', 'show', 'hide', 'toggle', 'thermal', 'bank qr', 'licenses', 'visibility'],
  },
  {
    id: 'bank-account',
    title: 'Bank Account & IFSC Details',
    description: 'Add your bank name, account number, IFSC code, and branch.',
    tab: 'bank',
    tabLabel: 'Bank & UPI',
    sectionId: 'section-bank-account',
    focusInputId: 'bank_name',
    keywords: ['bank', 'account', 'ifsc', 'branch', 'settlement', 'neft', 'rtgs'],
  },
  {
    id: 'upi-qr',
    title: 'Merchant UPI ID & QR Standee',
    description: 'Set your UPI VPA for invoice QR codes and download your counter UPI standee PDF.',
    tab: 'bank',
    tabLabel: 'Bank & UPI',
    sectionId: 'section-upi-qr',
    focusInputId: 'upi_id',
    keywords: ['upi', 'vpa', 'qr', 'gpay', 'phonepe', 'paytm', 'standee', 'payment'],
  },
  {
    id: 'whatsapp-auto-invoice',
    title: 'WhatsApp Auto-Invoice PDF (Meta Cloud API)',
    description: 'Auto-send PDF invoices to customer mobile numbers via WhatsApp and track unsupported numbers.',
    tab: 'bank',
    tabLabel: 'Bank & UPI',
    sectionId: 'section-whatsapp-auto',
    focusInputId: 'whatsapp_phone_number_id',
    keywords: ['whatsapp', 'auto', 'invoice', 'pdf', 'meta', 'cloud', 'token', 'phone id'],
  },
  {
    id: 'staff-access',
    title: 'Staff Cashiers & Role Permissions',
    description: 'Add cashier accounts, edit operator details, or revoke POS access.',
    tab: 'staff',
    tabLabel: 'Team & Access',
    sectionId: 'section-staff-access',
    keywords: ['staff', 'cashier', 'user', 'team', 'operator', 'role', 'owner', 'password', 'rbac', 'access'],
  },
];

const QUICK_JUMP_IDS = ['shop-info', 'logo', 'template-layout', 'upi-qr', 'staff-access'];

const TEMPLATE_CARDS: Array<{
  id: InvoiceTemplateId;
  title: string;
  subtitle: string;
  badge: string;
}> = [
  {
    id: 'CLASSIC_GST',
    title: 'Classic GST',
    subtitle: 'Traditional shop-first GST tax invoice & cash memo',
    badge: 'A4 Standard',
  },
  {
    id: 'MODERN_CORPORATE',
    title: 'Modern Corporate',
    subtitle: 'Accent color header banner with crisp item grid',
    badge: 'A4 Branded',
  },
  {
    id: 'COMPACT_RETAIL',
    title: 'Compact Retail',
    subtitle: 'Split compact header for high-volume counter billing',
    badge: 'A4 Compact',
  },
  {
    id: 'THERMAL_80MM',
    title: 'Thermal 80mm POS',
    subtitle: 'Narrow ESC/POS receipt slip for thermal printers',
    badge: '80mm Slip',
  },
];

const ACCENT_PRESETS: Array<{ hex: string; label: string }> = [
  { hex: '#15803d', label: 'Agri Emerald' },
  { hex: '#1d4ed8', label: 'Royal Blue' },
  { hex: '#0f766e', label: 'Deep Teal' },
  { hex: '#b45309', label: 'Harvest Amber' },
  { hex: '#be123c', label: 'Crimson Red' },
  { hex: '#334155', label: 'Slate Charcoal' },
];

const ROLE_OPTIONS = [
  { value: 'STAFF', label: 'Staff / Cashier' },
  { value: 'OWNER', label: 'Shop Owner' },
];

const STAFF_PERMISSION_OPTIONS: Array<{
  key: ModulePermissionKey;
  label: string;
  defaultLabel?: string;
}> = [
  { key: 'billing', label: 'POS Billing', defaultLabel: 'Default' },
  { key: 'inventory_view', label: 'Stock & Inventory (Read-Only)', defaultLabel: 'Default' },
  { key: 'inventory_manage', label: 'Inventory Add / Edit / Adjust' },
  { key: 'inventory_refill', label: 'Stock Refill (Inward Batch)' },
  { key: 'returns', label: 'Sales Returns & Credit Notes' },
  { key: 'whatsapp_broadcast', label: 'WhatsApp Broadcast' },
  { key: 'khata', label: 'Khata & Compliance Ledger' },
  { key: 'purchases', label: 'Inward Purchases' },
  { key: 'reports', label: 'GST Reports & Analytics' },
  { key: 'expenses', label: 'Shop Expenses' },
  { key: 'price_lists', label: 'Price Lists' },
];

const SAMPLE_PREVIEW_SALE: Sale = {
  id: 108,
  invoice_number: 'KSK-202612-00108',
  invoice_date: '2026-12-01T10:30:00Z',
  sale_date: '2026-12-01T10:30:00Z',
  customer_name: 'Ramesh Patil',
  customer_phone: '9876543210',
  customer_address: 'Market Road',
  payment_mode: 'UPI',
  payment_method: 'UPI',
  status: 'Completed',
  is_interstate: false,
  subtotal: 1619.05,
  gst_amount: 80.95,
  total_discount: 50,
  bill_discount_percent: 0,
  bill_discount_amount: 0,
  total_taxable: 1619.05,
  total_cgst: 40.48,
  total_sgst: 40.47,
  total_igst: 0,
  round_off: 0,
  grand_total: 1700,
  items: [
    {
      product_id: 1,
      product_name: 'IFFCO Nano Urea 500ml',
      company_name: 'IFFCO',
      batch_number: 'NU-2604A',
      expiry_date: '2028-04-30',
      hsn_code: '31021000',
      unit: 'Bottle',
      quantity: 2,
      unit_price: 550,
      price: 550,
      mrp: 550,
      discount_percent: 0,
      discount_amount: 50,
      taxable_amount: 1000,
      gst_rate: 5,
      gst_amount: 50,
      cgst_amount: 25,
      sgst_amount: 25,
      igst_amount: 0,
      total_amount: 1050,
      total: 1050,
    },
    {
      product_id: 2,
      product_name: 'Zinc Chelated Micronutrient 1Kg',
      company_name: 'Coromandel',
      batch_number: 'ZN-9912B',
      expiry_date: '2027-11-15',
      hsn_code: '38249900',
      unit: 'Kg',
      quantity: 1,
      unit_price: 650,
      price: 650,
      mrp: 680,
      discount_percent: 0,
      discount_amount: 0,
      taxable_amount: 619.05,
      gst_rate: 5,
      gst_amount: 30.95,
      cgst_amount: 15.48,
      sgst_amount: 15.47,
      igst_amount: 0,
      total_amount: 650,
      total: 650,
    },
  ],
};

export const SettingsPage: React.FC = () => {
  const { settings, updateSettings } = useShop();
  const { user: currentUser } = useAuth();
  const isOwner = currentUser?.role === 'owner';

  const [activeTab, setActiveTab] = useState<SettingsTabId>('store');
  const [formData, setFormData] = useState<Partial<ShopSettings>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const [iamUsers, setIamUsers] = useState<IamUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notificationMsg, setNotificationMsg] = useState<{
    text: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);

  // Live UPI QR Preview
  const [liveQrSvg, setLiveQrSvg] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState<boolean>(false);

  // Per-shop WhatsApp Cloud API live test state
  const [waTestPhone, setWaTestPhone] = useState<string>('');
  const [waTestBusy, setWaTestBusy] = useState<boolean>(false);
  const [waTestResult, setWaTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as SettingsTabId | null;
    const sectionParam = params.get('section');
    if (tabParam && ['store', 'templates', 'bank', 'staff'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
    if (sectionParam) {
      setHighlightedSection(sectionParam);
      window.setTimeout(() => {
        document.getElementById(sectionParam)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    }
  }, []);

  const handleTestWhatsApp = async () => {
    const cleanDigits = waTestPhone.replace(/\D/g, '').slice(-10);
    if (cleanDigits.length !== 10) {
      setWaTestResult({ ok: false, text: 'Enter a valid 10-digit WhatsApp mobile number to test.' });
      return;
    }
    setWaTestBusy(true);
    setWaTestResult(null);
    try {
      const res = await settingsApi.testWhatsAppConnection(cleanDigits);
      setWaTestResult({
        ok: Boolean(res.sent),
        text: res.sent
          ? `Connected! Direct test WhatsApp sent to +91 ${cleanDigits}${res.message_id ? ` (ID: ${res.message_id})` : ''}.`
          : `${res.message}${res.error ? ` — ${res.error}` : ''}`,
      });
    } catch (err) {
      setWaTestResult({ ok: false, text: getErrorMessage(err) });
    } finally {
      setWaTestBusy(false);
    }
  };

  // Staff User Add/Edit Modal & Revoke Confirmation Modal
  const [showUserModal, setShowUserModal] = useState<boolean>(false);
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [userName, setUserName] = useState<string>('');
  const [userUsername, setUserUsername] = useState<string>('');
  const [userRole, setUserRole] = useState<'OWNER' | 'STAFF'>('STAFF');
  const [userPhone, setUserPhone] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string>('');
  const [userPassword, setUserPassword] = useState<string>('');
  const [userPerms, setUserPerms] = useState<ModulePermissions>({ ...DEFAULT_STAFF_PERMISSIONS });
  const [isSavingUser, setIsSavingUser] = useState<boolean>(false);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<IamUser | null>(null);

  const showNotification = useCallback(
    (text: string, type: 'success' | 'info' | 'error' = 'success') => {
      setNotificationMsg({ text, type });
      window.setTimeout(() => setNotificationMsg(null), 4000);
    },
    []
  );

  useEffect(() => {
    if (settings) {
      setFormData({ ...settings });
    }
  }, [settings]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const fetchIamUsers = useCallback(async () => {
    try {
      const users = await authApi.listUsers();
      setIamUsers(users);
    } catch {
      if (currentUser) {
        setIamUsers([
          {
            id: currentUser.id,
            username: currentUser.username,
            name: currentUser.full_name || 'Store Owner',
            role: currentUser.role === 'owner' ? 'OWNER' : 'STAFF',
            phone: currentUser.phone || null,
            email: currentUser.email || null,
            is_active: currentUser.is_active,
            created_at: new Date().toISOString(),
          },
        ]);
      }
    } finally {
      setLoadingUsers(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void fetchIamUsers();
  }, [fetchIamUsers]);

  // Refresh dynamic UPI QR preview whenever UPI VPA changes
  useEffect(() => {
    const upi = (formData.upi_id || '').trim();
    if (!upi || !upi.includes('@')) {
      setLiveQrSvg(null);
      return;
    }
    let active = true;
    setQrLoading(true);
    const timer = window.setTimeout(() => {
      void settingsApi
        .getUpiQr({ upi_id: upi, amount: 500, invoice_number: 'PREVIEW' })
        .then((res) => {
          if (active) setLiveQrSvg(res.qr_svg_data_uri);
        })
        .catch(() => {
          if (active) setLiveQrSvg(null);
        })
        .finally(() => {
          if (active) setQrLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [formData.upi_id]);

  const matchingSettings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_DIRECTORY.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.tabLabel.toLowerCase().includes(q) ||
        entry.keywords.some((kw) => kw.includes(q))
    );
  }, [searchQuery]);

  const quickJumpEntries = useMemo(
    () => SETTINGS_DIRECTORY.filter((entry) => QUICK_JUMP_IDS.includes(entry.id)),
    []
  );

  const handleJumpToSetting = useCallback((entry: SettingsDirectoryEntry) => {
    setActiveTab(entry.tab);
    setSearchQuery('');
    setHighlightedSection(entry.sectionId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    window.setTimeout(() => {
      const sectionEl = document.getElementById(entry.sectionId);
      sectionEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (entry.focusInputId) {
        const inputEl = document.getElementById(entry.focusInputId);
        if (inputEl instanceof HTMLElement) {
          inputEl.focus({ preventScroll: true });
        }
      }
    }, 60);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSection(null);
    }, 2400);
  }, []);

  const sectionHighlightClass = (sectionId: string) =>
    highlightedSection === sectionId
      ? 'ring-2 ring-emerald-500 border-emerald-500 shadow-md transition-all'
      : 'border-slate-200 dark:border-slate-800 transition-all';

  const hasUnsavedChanges = useMemo(() => {
    if (!settings) return false;
    return JSON.stringify(formData) !== JSON.stringify(settings);
  }, [formData, settings]);

  const handleInputChange = <K extends keyof ShopSettings>(field: K, value: ShopSettings[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveAllChanges = useCallback(async () => {
    if (formData.phone && !isValidPhone(formData.phone)) {
      setError('Please enter a valid 10-digit store phone number.');
      return;
    }
    if (formData.pincode && !isValidPincode(formData.pincode)) {
      setError('Please enter a valid 6-digit pincode.');
      return;
    }
    if (formData.gstin && !isValidGstin(formData.gstin)) {
      setError('Please enter a valid 15-character GSTIN or leave it blank.');
      return;
    }
    if (formData.bank_ifsc && !isValidIfsc(formData.bank_ifsc)) {
      setError('Please enter a valid 11-character IFSC code.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      await updateSettings(formData);
      showNotification('Settings saved successfully!');
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to save settings. Please verify entered details.'));
    } finally {
      setIsSaving(false);
    }
  }, [formData, showNotification, updateSettings]);

  // Keyboard shortcut Ctrl/Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        void handleSaveAllChanges();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSaveAllChanges]);

  const handleRestoreDefaults = () => {
    if (settings) {
      setFormData({ ...settings });
    }
    setError(null);
    showNotification('Discarded unsaved edits.', 'info');
  };

  const handleExportBackup = () => {
    const { whatsapp_access_token: _omittedToken, ...safeSettings } = formData;
    const backupData = {
      store_settings: safeSettings,
      export_timestamp: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nockbill_settings_backup_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification('Settings backup downloaded as JSON.');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showNotification('Please select a PNG or JPG image file.', 'error');
      return;
    }
    try {
      const updated = await settingsApi.uploadLogo(file);
      setFormData((prev) => ({ ...prev, logo_path: updated.logo_path }));
      await updateSettings({ logo_path: updated.logo_path });
      showNotification('Store logo uploaded!');
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, 'Failed to upload store logo.'), 'error');
    }
  };

  const handleDeleteLogo = async () => {
    try {
      const updated = await settingsApi.deleteLogo();
      setFormData((prev) => ({ ...prev, logo_path: updated.logo_path ?? null }));
      await updateSettings({ logo_path: null });
      showNotification('Store logo removed.', 'info');
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, 'Failed to remove store logo.'), 'error');
    }
  };

  const handlePrintTestSlip = () => {
    void openPdfForPrintFromApi('/settings/test-slip.pdf', 'ESC_POS_80mm_Test_Slip.pdf')
      .then(() => showNotification('80mm test slip PDF generated.'))
      .catch(() => showNotification('Could not generate the 80mm test slip PDF.', 'error'));
  };

  const handlePrintUpiStandee = () => {
    void openPdfForPrintFromApi('/settings/upi-standee.pdf', 'Merchant_UPI_Standee.pdf')
      .then(() => showNotification('Merchant UPI QR standee PDF generated.'))
      .catch(() =>
        showNotification('Save a valid Merchant UPI VPA first to generate the standee.', 'error')
      );
  };

  const handleOpenAddUser = () => {
    setEditingUserId(null);
    setUserName('');
    setUserUsername('');
    setUserRole('STAFF');
    setUserPhone('');
    setUserEmail('');
    setUserPassword('');
    setUserPerms({ ...DEFAULT_STAFF_PERMISSIONS });
    setShowUserModal(true);
  };

  const handleOpenEditUser = (u: IamUser) => {
    setEditingUserId(u.id);
    setUserName(u.name);
    setUserUsername(u.username);
    setUserRole(u.role);
    setUserPhone(u.phone || '');
    setUserEmail(u.email || '');
    setUserPassword('');
    setUserPerms({ ...DEFAULT_STAFF_PERMISSIONS, ...(u.module_permissions || {}) });
    setShowUserModal(true);
  };

  const handleToggleUserPerm = (key: ModulePermissionKey, checked: boolean) => {
    setUserPerms((prev) => {
      const next: ModulePermissions = { ...prev, [key]: checked };
      if ((key === 'inventory_manage' || key === 'inventory_refill') && checked) {
        next.inventory_view = true;
      }
      return next;
    });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingUser(true);
    try {
      if (editingUserId) {
        await authApi.updateUser(editingUserId, {
          name: userName,
          phone: userPhone || undefined,
          email: userEmail || undefined,
          role: userRole,
          password: userPassword || undefined,
          module_permissions: userRole === 'STAFF' ? userPerms : undefined,
        });
        showNotification(`Operator "${userName}" updated.`);
      } else {
        if (!userPassword) {
          showNotification('Password is required for a new operator.', 'error');
          setIsSavingUser(false);
          return;
        }
        await authApi.createUser({
          name: userName,
          username: userUsername,
          password: userPassword,
          role: userRole,
          phone: userPhone || undefined,
          email: userEmail || undefined,
          module_permissions: userRole === 'STAFF' ? userPerms : undefined,
        });
        showNotification(`Added operator "${userName}".`);
      }
      setShowUserModal(false);
      void fetchIamUsers();
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, 'Failed to save operator account.'), 'error');
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!pendingDeleteUser) return;
    if (pendingDeleteUser.role === 'OWNER') {
      showNotification('Cannot remove root store owner.', 'error');
      setPendingDeleteUser(null);
      return;
    }
    try {
      await authApi.deleteUser(pendingDeleteUser.id);
      showNotification(`Removed operator ${pendingDeleteUser.name}.`);
      setPendingDeleteUser(null);
      void fetchIamUsers();
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, 'Failed to remove operator.'), 'error');
    }
  };

  const previewSettings: ShopSettings = useMemo(
    () => ({
      ...(settings || ({} as ShopSettings)),
      ...formData,
      shop_name: formData.shop_name || settings?.shop_name || 'NockBill Agro Store',
      proprietor_name: formData.proprietor_name || settings?.proprietor_name || 'Store Owner',
      gstin: formData.gstin || settings?.gstin || '',
      address_line1: formData.address_line1 || settings?.address_line1 || 'Main Market Road',
      city: formData.city || settings?.city || 'Local Area',
      state: formData.state || settings?.state || 'State',
      pincode: formData.pincode || settings?.pincode || '500001',
      phone: formData.phone || settings?.phone || '9876543210',
      invoice_prefix: formData.invoice_prefix || settings?.invoice_prefix || 'KSK',
      invoice_template: formData.invoice_template || 'CLASSIC_GST',
      invoice_accent_color: formData.invoice_accent_color || '#15803d',
    }),
    [formData, settings]
  );

  const selectedTemplate = formData.invoice_template || 'CLASSIC_GST';
  const selectedAccent = formData.invoice_accent_color || '#15803d';

  const tabs: Array<{
    id: SettingsTabId;
    label: string;
    hint: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'store', label: 'Shop & Licenses', hint: 'Name, GSTIN, logo', icon: Store },
    { id: 'templates', label: 'Invoice Design', hint: 'Templates & colors', icon: FileText },
    { id: 'bank', label: 'Bank & UPI', hint: 'QR payments', icon: Landmark },
    { id: 'staff', label: 'Team & Access', hint: 'Cashiers & roles', icon: Users },
  ];

  return (
    <div className="p-3 sm:p-6 max-w-7xl mx-auto space-y-5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white min-h-screen transition-colors">
      {/* Header + Search Bar Card */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>Dashboard</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-emerald-700 dark:text-emerald-400 font-bold">Settings</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
              Store Settings &amp; Invoice Studio
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Search any setting below or pick a category tab to update your store profile, invoice template, UPI QR, or staff.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center">
            {hasUnsavedChanges && (
              <span className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
                Unsaved changes
              </span>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveAllChanges()}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>

        {/* Instant Settings Finder */}
        <div className="relative">
          <label htmlFor="settings-search" className="sr-only">
            Find any setting
          </label>
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
            <input
              id="settings-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings... e.g. logo, GSTIN, invoice color, UPI QR, HSN, thermal 80mm, add staff"
              className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear settings search"
                className="absolute right-3 p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Live Search Results */}
          {searchQuery.trim() && (
            <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {matchingSettings.length === 0 ? (
                <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400">
                  No setting matched &ldquo;{searchQuery.trim()}&rdquo;. Try keywords like logo, GSTIN, template, UPI, HSN, or staff.
                </div>
              ) : (
                matchingSettings.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleJumpToSetting(entry)}
                    className="w-full px-4 py-3 text-left hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{entry.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{entry.description}</div>
                    </div>
                    <span className="shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {entry.tabLabel} &rarr;
                    </span>
                  </button>
                ))
              )}
            </div>
          )}

          {/* Quick-Jump Shortcuts when Search is Empty */}
          {!searchQuery.trim() && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11px]">
              <span className="text-slate-400 dark:text-slate-500 font-semibold inline-flex items-center gap-1 mr-1">
                <Sparkles className="w-3 h-3 text-emerald-600" />
                <span>Quick jump:</span>
              </span>
              {quickJumpEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => handleJumpToSetting(entry)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-emerald-100 dark:bg-slate-800 dark:hover:bg-emerald-950/60 text-slate-700 dark:text-slate-300 font-semibold transition-colors"
                >
                  {entry.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notificationMsg && (
        <div
          className={`flex items-center justify-between gap-3 p-3.5 rounded-xl text-xs font-semibold border ${
            notificationMsg.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notificationMsg.text}</span>
          </div>
          <button type="button" onClick={() => setNotificationMsg(null)} aria-label="Dismiss message">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4 Clear Category Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                isActive
                  ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
              }`}
            >
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  isActive ? 'bg-white/15 text-white' : 'bg-slate-100 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{tab.label}</div>
                <div className={`text-[11px] truncate ${isActive ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'}`}>
                  {tab.hint}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* TAB 1: SHOP & LICENSES */}
      {activeTab === 'store' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 Columns: Split into Basic Shop Info + GST & Agri Licenses */}
          <div className="lg:col-span-2 space-y-5">
            <div
              id="section-shop-info"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-shop-info')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">Basic Shop Information</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Shown at the top of every printed and PDF invoice.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="shop_name" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Shop / Business Name *
                  </label>
                  <input
                    id="shop_name"
                    type="text"
                    value={formData.shop_name || ''}
                    onChange={(e) => handleInputChange('shop_name', sanitizeTextInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="e.g. Sri Sai Agro Kendra"
                  />
                </div>
                <div>
                  <label htmlFor="proprietor_name" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Proprietor Name
                  </label>
                  <input
                    id="proprietor_name"
                    type="text"
                    value={formData.proprietor_name || ''}
                    onChange={(e) => handleInputChange('proprietor_name', sanitizeTextInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="Owner full name"
                  />
                </div>
                <div>
                  <label htmlFor="shop_phone" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Store Phone (10-digit) *
                  </label>
                  <input
                    id="shop_phone"
                    type="tel"
                    maxLength={10}
                    value={formData.phone || ''}
                    onChange={(e) => handleInputChange('phone', sanitizePhoneInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="9876543210"
                  />
                </div>
                <div>
                  <label htmlFor="shop_email" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Store Email
                  </label>
                  <input
                    id="shop_email"
                    type="email"
                    value={formData.email || ''}
                    onChange={(e) => handleInputChange('email', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="shop@example.com"
                  />
                </div>
                <div>
                  <label htmlFor="shop_address1" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Address Line
                  </label>
                  <input
                    id="shop_address1"
                    type="text"
                    value={formData.address_line1 || ''}
                    onChange={(e) => handleInputChange('address_line1', sanitizeTextInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="Shop address, market yard"
                  />
                </div>
                <div>
                  <label htmlFor="shop_city" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    City / Town
                  </label>
                  <input
                    id="shop_city"
                    type="text"
                    value={formData.city || ''}
                    onChange={(e) => handleInputChange('city', sanitizeTextInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="shop_state" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    State
                  </label>
                  <input
                    id="shop_state"
                    type="text"
                    value={formData.state || ''}
                    onChange={(e) => handleInputChange('state', sanitizeTextInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="shop_pincode" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Pincode
                  </label>
                  <input
                    id="shop_pincode"
                    type="text"
                    maxLength={6}
                    value={formData.pincode || ''}
                    onChange={(e) => handleInputChange('pincode', sanitizePincodeInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>

            <div
              id="section-licenses"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-licenses')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">GSTIN &amp; Agricultural Licenses</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Leave any optional license blank if not applicable to your shop.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="shop_gstin" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    GSTIN
                  </label>
                  <input
                    id="shop_gstin"
                    type="text"
                    maxLength={15}
                    value={formData.gstin || ''}
                    onChange={(e) => handleInputChange('gstin', sanitizeCodeInput(e.target.value.toUpperCase()))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="36ABCDE1234F1Z5"
                  />
                </div>
                <div>
                  <label htmlFor="fert_lic" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Fertilizer License No.
                  </label>
                  <input
                    id="fert_lic"
                    type="text"
                    value={formData.fertilizer_license_no || ''}
                    onChange={(e) => handleInputChange('fertilizer_license_no', sanitizeCodeInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="pest_lic" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Pesticide License No.
                  </label>
                  <input
                    id="pest_lic"
                    type="text"
                    value={formData.pesticide_license_no || ''}
                    onChange={(e) => handleInputChange('pesticide_license_no', sanitizeCodeInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="seed_lic" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Seed License No.
                  </label>
                  <input
                    id="seed_lic"
                    type="text"
                    value={formData.seed_license_no || ''}
                    onChange={(e) => handleInputChange('seed_license_no', sanitizeCodeInput(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Store Logo + Collapsible Tools */}
          <div className="space-y-4">
            <div
              id="section-logo"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-logo')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">Store Logo</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Displayed above your shop name on invoices.
                </p>
              </div>
              <div className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 min-h-[140px]">
                {formData.logo_path ? (
                  <img
                    src={formData.logo_path}
                    alt={formData.shop_name || 'Store Logo'}
                    className="max-h-24 w-auto object-contain rounded-lg"
                  />
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                    Upload a PNG or JPG shop logo.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="store_logo_upload"
                  className="flex-1 cursor-pointer px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold text-center inline-flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo</span>
                </label>
                <input
                  id="store_logo_upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleLogoUpload(e)}
                  className="sr-only"
                />
                {formData.logo_path && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteLogo()}
                    className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>

            <details
              id="section-utilities"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 shadow-xs group ${sectionHighlightClass('section-utilities')}`}
            >
              <summary className="cursor-pointer list-none flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>More Tools (Test Slip, Backup, Reset)</span>
                <ChevronDown className="w-4 h-4 text-slate-400 group-open:rotate-180 transition-transform" />
              </summary>
              <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={handlePrintTestSlip}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-2"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Print 80mm Test Slip PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-sky-600" />
                  <span>Download Backup (JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                  <span>Discard Unsaved Edits</span>
                </button>
              </div>
            </details>
          </div>
        </div>
      )}

      {/* TAB 2: INVOICE DESIGN & CUSTOM TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Controls Column */}
          <div className="xl:col-span-5 space-y-4">
            {/* Step 1: Choose Template */}
            <div
              id="section-template-layout"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-3 shadow-xs ${sectionHighlightClass('section-template-layout')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">1. Choose Invoice Template</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Select an A4 GST bill design or narrow 80mm POS receipt slip.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TEMPLATE_CARDS.map((tpl) => {
                  const active = selectedTemplate === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        handleInputChange('invoice_template', tpl.id);
                        handleInputChange('thermal_print', tpl.id === 'THERMAL_80MM');
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        active
                          ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/50 ring-2 ring-emerald-600/25'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{tpl.title}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {tpl.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{tpl.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Colors & Branding Text */}
            <div
              id="section-template-text"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-template-text')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">2. Brand Color &amp; Invoice Text</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preview updates live on the right as you type or pick a color.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Accent Color</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <label htmlFor="invoice_accent_color" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {selectedAccent}
                    </label>
                    <input
                      id="invoice_accent_color"
                      type="color"
                      value={selectedAccent}
                      onChange={(e) => handleInputChange('invoice_accent_color', e.target.value)}
                      className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      aria-label={preset.label}
                      title={preset.label}
                      onClick={() => handleInputChange('invoice_accent_color', preset.hex)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        selectedAccent.toLowerCase() === preset.hex.toLowerCase()
                          ? 'scale-110 border-slate-900 dark:border-white'
                          : 'border-white dark:border-slate-800'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="invoice_prefix" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Invoice Prefix
                  </label>
                  <input
                    id="invoice_prefix"
                    type="text"
                    maxLength={12}
                    value={formData.invoice_prefix || ''}
                    onChange={(e) => handleInputChange('invoice_prefix', sanitizeCodeInput(e.target.value.toUpperCase()))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="KSK"
                  />
                </div>
                <div>
                  <label htmlFor="invoice_signature_label" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Signature Label
                  </label>
                  <input
                    id="invoice_signature_label"
                    type="text"
                    value={formData.invoice_signature_label || ''}
                    onChange={(e) => handleInputChange('invoice_signature_label', sanitizeTextInput(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="Authorized Signatory"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="invoice_header_tagline" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Header Tagline
                  </label>
                  <input
                    id="invoice_header_tagline"
                    type="text"
                    value={formData.invoice_header_tagline || ''}
                    onChange={(e) => handleInputChange('invoice_header_tagline', sanitizeTextInput(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="e.g. Authorized Agri Input Dealer"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="invoice_footer_note" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Footer Message
                  </label>
                  <input
                    id="invoice_footer_note"
                    type="text"
                    value={formData.invoice_footer_note || ''}
                    onChange={(e) => handleInputChange('invoice_footer_note', sanitizeTextInput(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="Thank you for shopping with us!"
                  />
                </div>
              </div>

              <details className="pt-2 border-t border-slate-100 dark:border-slate-800 group">
                <summary className="cursor-pointer list-none flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>Edit Invoice Terms &amp; Conditions</span>
                  <ChevronDown className="w-4 h-4 text-slate-400 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="mt-2.5">
                  <label htmlFor="terms_conditions" className="sr-only">
                    Terms and Conditions
                  </label>
                  <textarea
                    id="terms_conditions"
                    rows={3}
                    value={formData.terms_conditions || ''}
                    onChange={(e) => handleInputChange('terms_conditions', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    placeholder="1. Goods once sold will not be returned without bill."
                  />
                </div>
              </details>
            </div>

            {/* Step 3: Section Toggles */}
            <div
              id="section-template-toggles"
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-3 shadow-xs ${sectionHighlightClass('section-template-toggles')}`}
            >
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">3. What to Show on Invoices</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Turn optional details on or off cleanly.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label htmlFor="toggle_logo" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_logo"
                    type="checkbox"
                    checked={formData.invoice_show_logo !== false}
                    onChange={(e) => handleInputChange('invoice_show_logo', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Store Logo</span>
                </label>
                <label htmlFor="toggle_licenses" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_licenses"
                    type="checkbox"
                    checked={formData.invoice_show_licenses !== false}
                    onChange={(e) => handleInputChange('invoice_show_licenses', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Trade Licenses</span>
                </label>
                <label htmlFor="toggle_bank" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_bank"
                    type="checkbox"
                    checked={formData.invoice_show_bank_details !== false}
                    onChange={(e) => handleInputChange('invoice_show_bank_details', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Bank &amp; UPI QR</span>
                </label>
                <label htmlFor="toggle_batch" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_batch"
                    type="checkbox"
                    checked={formData.invoice_show_batch_expiry !== false}
                    onChange={(e) => handleInputChange('invoice_show_batch_expiry', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Batch &amp; Expiry</span>
                </label>
                <label htmlFor="toggle_hsn" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_hsn"
                    type="checkbox"
                    checked={Boolean(formData.invoice_show_hsn)}
                    onChange={(e) => handleInputChange('invoice_show_hsn', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>HSN Codes</span>
                </label>
                <label htmlFor="toggle_thermal" className="flex items-center gap-2 cursor-pointer p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    id="toggle_thermal"
                    type="checkbox"
                    checked={Boolean(formData.thermal_print)}
                    onChange={(e) => handleInputChange('thermal_print', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Default to 80mm Slip</span>
                </label>
              </div>
            </div>
          </div>

          {/* Live Preview Column */}
          <div className="xl:col-span-7 xl:sticky xl:top-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Live Invoice Preview
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Updates instantly as you customize your template. Click Save Changes when ready.
                </p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                {selectedTemplate}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 sm:p-4 bg-slate-100 dark:bg-slate-950 overflow-x-auto">
              <InvoiceDocumentView sale={SAMPLE_PREVIEW_SALE} settings={previewSettings} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BANK & UPI QR */}
      {activeTab === 'bank' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div
            id="section-bank-account"
            className={`lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-bank-account')}`}
          >
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">Settlement Bank &amp; UPI Details</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Customers can pay you using bank transfer or by scanning your UPI QR on invoices.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="bank_name" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Bank Name
                </label>
                <input
                  id="bank_name"
                  type="text"
                  value={formData.bank_name || ''}
                  onChange={(e) => handleInputChange('bank_name', sanitizeTextInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder="e.g. State Bank of India"
                />
              </div>
              <div>
                <label htmlFor="bank_account_no" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Account Number
                </label>
                <input
                  id="bank_account_no"
                  type="text"
                  value={formData.bank_account_no || ''}
                  onChange={(e) => handleInputChange('bank_account_no', sanitizeCodeInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label htmlFor="bank_ifsc" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  IFSC Code
                </label>
                <input
                  id="bank_ifsc"
                  type="text"
                  maxLength={11}
                  value={formData.bank_ifsc || ''}
                  onChange={(e) => handleInputChange('bank_ifsc', sanitizeCodeInput(e.target.value.toUpperCase()))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder="SBIN0001234"
                />
              </div>
              <div>
                <label htmlFor="bank_branch" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Branch Name
                </label>
                <input
                  id="bank_branch"
                  type="text"
                  value={formData.bank_branch || ''}
                  onChange={(e) => handleInputChange('bank_branch', sanitizeTextInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="upi_id" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Merchant UPI VPA
                </label>
                <input
                  id="upi_id"
                  type="text"
                  value={formData.upi_id || ''}
                  onChange={(e) => handleInputChange('upi_id', e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder="shopname@okicici"
                />
              </div>
            </div>
          </div>

          <div
            id="section-upi-qr"
            className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col items-center justify-between gap-4 shadow-xs ${sectionHighlightClass('section-upi-qr')}`}
          >
            <div className="text-center space-y-1">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-600" />
                <span>UPI QR Preview</span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Printed automatically on invoices when Bank &amp; UPI QR is turned on.
              </p>
            </div>
            <div className="p-3 bg-white rounded-xl border border-slate-200 min-h-[168px] flex items-center justify-center">
              {qrLoading && <span className="text-xs text-slate-500">Generating QR...</span>}
              {!qrLoading && liveQrSvg && (
                <img src={liveQrSvg} alt="Merchant UPI QR" className="w-36 h-36 object-contain" />
              )}
              {!qrLoading && !liveQrSvg && (
                <span className="text-xs text-slate-400 text-center max-w-[160px]">
                  Enter a valid UPI VPA (e.g. name@bank) to preview QR
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handlePrintUpiStandee}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4 text-emerald-600" />
              <span>View / Download Counter UPI Standee PDF</span>
            </button>
          </div>

          {/* WhatsApp Auto-Invoice PDF (Meta Cloud API) */}
          <div
            id="section-whatsapp-auto"
            className={`lg:col-span-3 bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-whatsapp-auto')}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  WhatsApp Auto-Invoice PDF Delivery
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Automatically send Tax Invoice PDFs when billing a customer mobile. Connect Meta WhatsApp Cloud API for zero-click server delivery.
                </p>
              </div>
              {formData.whatsapp_token_configured && (
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Meta Token Configured ✓
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              <div className="sm:col-span-2 lg:col-span-4">
                <label
                  htmlFor="whatsapp_auto_send_invoice"
                  className="inline-flex items-center gap-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <input
                    id="whatsapp_auto_send_invoice"
                    type="checkbox"
                    checked={formData.whatsapp_auto_send_invoice !== false}
                    onChange={(e) => handleInputChange('whatsapp_auto_send_invoice', e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Auto-send Invoice PDF on WhatsApp whenever customer mobile number is entered at POS</span>
                </label>
              </div>

              <div>
                <label htmlFor="whatsapp_phone_number_id" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Meta Phone Number ID
                </label>
                <input
                  id="whatsapp_phone_number_id"
                  type="text"
                  value={formData.whatsapp_phone_number_id || ''}
                  onChange={(e) => handleInputChange('whatsapp_phone_number_id', e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder="e.g. 104298765432100"
                />
              </div>

              <div>
                <label htmlFor="whatsapp_api_version" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Graph API Version
                </label>
                <input
                  id="whatsapp_api_version"
                  type="text"
                  value={formData.whatsapp_api_version || 'v21.0'}
                  onChange={(e) => handleInputChange('whatsapp_api_version', e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder="v21.0"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="whatsapp_access_token" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Meta Permanent Access Token (Write-Only)
                </label>
                <input
                  id="whatsapp_access_token"
                  type="password"
                  autoComplete="new-password"
                  value={formData.whatsapp_access_token || ''}
                  onChange={(e) => handleInputChange('whatsapp_access_token', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  placeholder={
                    formData.whatsapp_token_configured
                      ? '•••••••••••• (leave blank to keep stored token)'
                      : 'Paste Meta Cloud API Bearer token (optional)'
                  }
                />
              </div>
            </div>

            {/* 1-Click Test & Setup Steps for Direct Background PDF Delivery */}
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Test Direct WhatsApp Connection (Save Changes First)
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="wa-test-phone-input" className="sr-only">
                    Test WhatsApp mobile number
                  </label>
                  <input
                    id="wa-test-phone-input"
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    value={waTestPhone}
                    onChange={(e) => setWaTestPhone(e.target.value)}
                    placeholder="Enter your 10-digit WhatsApp mobile"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    disabled={waTestBusy}
                    onClick={() => void handleTestWhatsApp()}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer"
                  >
                    {waTestBusy ? 'Sending Test...' : 'Send Test Message'}
                  </button>
                </div>
                {waTestResult && (
                  <p
                    className={`text-[11px] font-medium ${
                      waTestResult.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {waTestResult.text}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                <p className="font-bold text-emerald-900 dark:text-emerald-300">
                  Quick 2-Min Meta Cloud API Setup (Sends Real PDFs Without Opening WhatsApp Web):
                </p>
                <ol className="list-decimal list-inside space-y-0.5 leading-relaxed">
                  <li>Open <strong>developers.facebook.com</strong> → Create App (Business) → Add <strong>WhatsApp</strong>.</li>
                  <li>Open <strong>WhatsApp → API Setup</strong> and copy your <strong>Phone Number ID</strong>.</li>
                  <li>In Meta Business Settings → <strong>System Users</strong>, generate a permanent token with <code>whatsapp_business_messaging</code>.</li>
                  <li>Paste both above, click <strong>Save Changes</strong>, and run <strong>Send Test Message</strong>.</li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TEAM & ACCESS */}
      {activeTab === 'staff' && (
        <div
          id="section-staff-access"
          className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 space-y-4 shadow-xs ${sectionHighlightClass('section-staff-access')}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">Shop Operators &amp; Role Access</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Owners manage settings and bill discounts; staff operate POS billing and stock refills.
              </p>
            </div>
            {isOwner && (
              <button
                type="button"
                onClick={handleOpenAddUser}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add Operator</span>
              </button>
            )}
          </div>

          {loadingUsers ? (
            <p className="text-xs text-slate-500 py-4">Loading operators...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 pr-3">Name</th>
                    <th className="py-2.5 pr-3">Username</th>
                    <th className="py-2.5 pr-3">Role</th>
                    <th className="py-2.5 pr-3">Module Access</th>
                    <th className="py-2.5 pr-3">Contact</th>
                    {isOwner && <th className="py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {iamUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-3 font-bold text-slate-900 dark:text-white">{u.name}</td>
                      <td className="py-3 pr-3 font-mono text-slate-600 dark:text-slate-300">@{u.username}</td>
                      <td className="py-3 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            u.role === 'OWNER'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        {u.role === 'OWNER' ? (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            Full Admin Access
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {STAFF_PERMISSION_OPTIONS.filter(
                              (opt) => ({ ...DEFAULT_STAFF_PERMISSIONS, ...(u.module_permissions || {}) })[opt.key]
                            ).map((opt) => (
                              <span
                                key={opt.key}
                                className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold"
                              >
                                {opt.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">
                        {u.phone || u.email || '-'}
                      </td>
                      {isOwner && (
                        <td className="py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => handleOpenEditUser(u)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          {u.role !== 'OWNER' && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteUser(u)}
                              className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-600 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Staff Add/Edit Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {editingUserId ? 'Edit Operator' : 'Add Operator'}
              </h3>
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                aria-label="Close operator dialog"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveUser(e)} className="space-y-3">
              <div>
                <label htmlFor="modal_user_name" className="block text-xs font-bold mb-1">
                  Full Name *
                </label>
                <input
                  id="modal_user_name"
                  type="text"
                  required
                  value={userName}
                  onChange={(e) => setUserName(sanitizeTextInput(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
              {!editingUserId && (
                <div>
                  <label htmlFor="modal_user_username" className="block text-xs font-bold mb-1">
                    Username *
                  </label>
                  <input
                    id="modal_user_username"
                    type="text"
                    required
                    value={userUsername}
                    onChange={(e) => setUserUsername(sanitizeCodeInput(e.target.value.toLowerCase()))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                  />
                </div>
              )}
              <div>
                <span className="block text-xs font-bold mb-1">Role</span>
                <CustomSelect
                  value={userRole}
                  onChange={(val) => setUserRole(val === 'OWNER' ? 'OWNER' : 'STAFF')}
                  options={ROLE_OPTIONS}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="modal_user_phone" className="block text-xs font-bold mb-1">
                    Phone
                  </label>
                  <input
                    id="modal_user_phone"
                    type="tel"
                    maxLength={10}
                    value={userPhone}
                    onChange={(e) => setUserPhone(sanitizePhoneInput(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="modal_user_email" className="block text-xs font-bold mb-1">
                    Email
                  </label>
                  <input
                    id="modal_user_email"
                    type="email"
                    value={userEmail}
                    onChange={(e) => setUserEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="modal_user_password" className="block text-xs font-bold mb-1">
                  {editingUserId ? 'New Password (optional)' : 'Password *'}
                </label>
                <input
                  id="modal_user_password"
                  type="password"
                  required={!editingUserId}
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              {userRole === 'STAFF' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Module Access Permissions
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Default: POS Billing + Stock &amp; Inventory (Read-Only). Enable extra modules as needed.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {STAFF_PERMISSION_OPTIONS.map((opt) => {
                      const controlId = `perm_${opt.key}`;
                      return (
                        <label
                          key={opt.key}
                          htmlFor={controlId}
                          className="flex items-center gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800"
                        >
                          <input
                            id={controlId}
                            type="checkbox"
                            checked={Boolean(userPerms[opt.key])}
                            onChange={(e) => handleToggleUserPerm(opt.key, e.target.checked)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                          />
                          <span className="truncate">{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingUser}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                >
                  {isSavingUser ? 'Saving...' : 'Save Operator'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revoke Operator Confirmation Modal */}
      {pendingDeleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-sm p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Revoke Operator Access?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Remove POS login access for <strong>{pendingDeleteUser.name}</strong> (@{pendingDeleteUser.username})?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteUser(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteUser()}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
              >
                Remove Operator
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
