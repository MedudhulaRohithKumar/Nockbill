import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  FlaskConical,
  History,
  IndianRupee,
  MapPin,
  MessageSquare,
  Phone,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Sprout,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { farmersApi, getErrorMessage, khataApi } from '../api';
import { useShop } from '../context/ShopContext';
import { useToast } from '../context/ToastContext';
import {
  FarmerAiInsightsResponse,
  FarmerDirectoryEntry,
  FarmersDirectorySummary,
  FarmerWhatsAppSendResponse,
} from '../types';
import { formatCurrency, isValidPhone, sanitizePhoneInput } from '../utils/formatters';
import { previewPdfFromApi } from '../utils/pdfExport';

type FarmerSegmentFilter =
  | 'all'
  | 'top_buyers'
  | 'reorder_due'
  | 'khata_due'
  | 'wa_ready'
  | 'wa_unsupported';

const URGENCY_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  DUE_NOW: {
    label: 'Reorder Due Now',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300/70 dark:border-amber-800',
  },
  UPCOMING: {
    label: 'Upcoming Visit',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-300/70 dark:border-sky-800',
  },
  AT_RISK: {
    label: 'Follow-Up Due',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-300/70 dark:border-rose-800',
  },
  ACTIVE: {
    label: 'Active Buyer',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300/70 dark:border-emerald-800',
  },
  NEW_FARMER: {
    label: 'New Farmer',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const SEGMENT_TABS: Array<{ id: FarmerSegmentFilter; label: string }> = [
  { id: 'all', label: 'All Farmers' },
  { id: 'top_buyers', label: 'Top Buyers' },
  { id: 'reorder_due', label: 'AI Reorder Due' },
  { id: 'khata_due', label: 'Khata Due' },
  { id: 'wa_ready', label: 'WhatsApp Ready' },
  { id: 'wa_unsupported', label: 'Not on WhatsApp' },
];

const COMMON_CROP_OPTIONS = [
  'Cotton',
  'Paddy',
  'Wheat',
  'Chilli',
  'Tomato',
  'Maize',
  'Soybean',
  'Sugarcane',
  'Groundnut',
  'Onion',
  'Potato',
  'Grapes',
];

type FarmerDetailTab = 'history' | 'ai' | 'whatsapp';

const EMPTY_SUMMARY: FarmersDirectorySummary = {
  total_farmers: 0,
  top_buyers_count: 0,
  khata_due_count: 0,
  reorder_due_count: 0,
  whatsapp_ready_count: 0,
  whatsapp_unsupported_count: 0,
  total_khata_outstanding: 0,
};

interface HoveredFarmerPreview {
  farmer: FarmerDirectoryEntry;
  left: number;
  top: number;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildQuickWhatsAppTemplate(
  kind: 'reorder' | 'advisory' | 'khata',
  farmer: FarmerDirectoryEntry,
  shopName: string
): string {
  const firstName = (farmer.customer_name || 'Farmer').split(' ')[0];
  const cropLabel = farmer.crops.length > 0 ? farmer.crops.slice(0, 2).join(' & ') : 'your crop';
  const topProd = farmer.top_products[0]?.product_name || 'recommended agri inputs';

  if (kind === 'khata') {
    return (
      `Hello ${firstName}, gentle reminder from ${shopName}. Your pending Khata balance is ` +
      `Rs.${formatCurrency(farmer.outstanding_balance)}. Kindly settle at your convenience or pay via UPI on your next visit.`
    );
  }
  if (kind === 'advisory') {
    return (
      `Hello ${firstName}, seasonal crop advisory from ${shopName}: For ${cropLabel}, ` +
      `check field foliage & moisture this week and rotate active molecules if spraying again. Reply here for Agri Doctor dosage guidance.`
    );
  }
  return (
    `Hello ${firstName}, greetings from ${shopName}! Based on your earlier purchase of ${topProd} for ${cropLabel}, ` +
    `fresh stocks are available at our counter. Let us know when you would like to pick up or reserve your order.`
  );
}

export const FarmersInfoPage: React.FC = () => {
  const navigate = useNavigate();
  const { settings } = useShop();
  const { showToast } = useToast();

  const [farmers, setFarmers] = useState<FarmerDirectoryEntry[]>([]);
  const [totalFarmers, setTotalFarmers] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [summary, setSummary] = useState<FarmersDirectorySummary>(EMPTY_SUMMARY);
  const [searchQuery, setSearchQuery] = useState('');
  const [segment, setSegment] = useState<FarmerSegmentFilter>('all');
  const [loading, setLoading] = useState(true);

  // Out-of-flow hover preview + active selected farmer state
  const [hoveredPreview, setHoveredPreview] = useState<HoveredFarmerPreview | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const [selectedFarmerKey, setSelectedFarmerKey] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<FarmerDetailTab>('history');
  const [savingCrops, setSavingCrops] = useState(false);

  // AI prediction state per selected farmer
  const [aiInsights, setAiInsights] = useState<FarmerAiInsightsResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Direct WhatsApp composer state
  const [waMessage, setWaMessage] = useState('');
  const [waSending, setWaSending] = useState(false);
  const [lastWaResult, setLastWaResult] = useState<FarmerWhatsAppSendResponse | null>(null);

  // Non-WhatsApp inline phone replacement
  const [editingPhoneKey, setEditingPhoneKey] = useState<string | null>(null);
  const [replacementPhone, setReplacementPhone] = useState('');
  const [updatingPhone, setUpdatingPhone] = useState(false);

  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const shopNameDisplay = settings.shop_name || 'NockBill Agro Store';

  const loadDirectory = useCallback(
    async (opts?: { q?: string; seg?: FarmerSegmentFilter; preserveKey?: string | null; targetPage?: number; targetLimit?: number }) => {
      const targetSearch = opts?.q !== undefined ? opts.q : searchQuery;
      const targetSegment = opts?.seg !== undefined ? opts.seg : segment;
      const activeLimit = opts?.targetLimit ?? pageSize;
      const activePage = opts?.targetPage ?? page;
      setLoading(true);
      try {
        const res = await farmersApi.list({
          search: targetSearch.trim() || undefined,
          segment: targetSegment,
          limit: activeLimit,
          offset: (activePage - 1) * activeLimit,
        });
        const rows = Array.isArray(res.farmers) ? res.farmers : [];
        const totalCount = typeof res.total === 'number' ? res.total : rows.length;
        setFarmers(rows);
        setTotalFarmers(totalCount);
        setSummary(res.summary || EMPTY_SUMMARY);
        if (totalCount > 0 && rows.length === 0 && activePage > 1) {
          setPage(Math.max(1, Math.ceil(totalCount / activeLimit)));
        }
        setSelectedFarmerKey((prev) => {
          const desired = opts?.preserveKey !== undefined ? opts.preserveKey : prev;
          if (desired && rows.some((r) => r.farmer_key === desired)) {
            return desired;
          }
          return rows[0]?.farmer_key || null;
        });
      } catch (err) {
        showToast(getErrorMessage(err, 'Failed to load Farmers Info directory.'), 'error');
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, segment, page, pageSize, showToast]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDirectory();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadDirectory]);

  useEffect(() => {
    setHoveredPreview(null);
  }, [page, pageSize, searchQuery, segment]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  const openHoverPreview = useCallback((farmer: FarmerDirectoryEntry, anchorEl: HTMLElement) => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    const rect = anchorEl.getBoundingClientRect();
    const popoverWidth = Math.min(440, window.innerWidth - 32);
    const fitsOnRight = rect.right + 14 + popoverWidth <= window.innerWidth - 12;
    const left = fitsOnRight
      ? rect.right + 14
      : Math.max(16, window.innerWidth - popoverWidth - 16);
    const top = Math.max(76, Math.min(window.innerHeight - 360, rect.top));
    setHoveredPreview({ farmer, left, top });
  }, []);

  const scheduleCloseHoverPreview = useCallback((farmerKey: string) => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredPreview((prev) => (prev?.farmer.farmer_key === farmerKey ? null : prev));
      hoverCloseTimerRef.current = null;
    }, 90);
  }, []);

  const hoveredFarmer = hoveredPreview?.farmer || null;

  const selectedFarmer = useMemo(
    () => farmers.find((f) => f.farmer_key === selectedFarmerKey) || farmers[0] || null,
    [farmers, selectedFarmerKey]
  );

  const runAiPredictionForFarmer = useCallback(
    async (farmer: FarmerDirectoryEntry, seedDraftIfEmpty: boolean = true) => {
      setAiLoading(true);
      try {
        const res = await farmersApi.getAiInsights(farmer.farmer_key);
        setAiInsights(res);
        if (seedDraftIfEmpty && res.whatsapp_draft) {
          setWaMessage(res.whatsapp_draft);
        }
      } catch (err) {
        showToast(getErrorMessage(err, 'Unable to run AI purchase prediction.'), 'error');
      } finally {
        setAiLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!selectedFarmer) {
      setAiInsights(null);
      return;
    }
    setLastWaResult(null);
    setEditingPhoneKey(null);
    setReplacementPhone('');
    void runAiPredictionForFarmer(selectedFarmer, true);
  }, [selectedFarmer?.farmer_key, runAiPredictionForFarmer]);

  const handleSelectFarmer = (
    farmer: FarmerDirectoryEntry,
    targetTab: FarmerDetailTab = 'history'
  ) => {
    setSelectedFarmerKey(farmer.farmer_key);
    setDetailTab(targetTab);
    if (targetTab === 'whatsapp') {
      window.setTimeout(() => composerTextareaRef.current?.focus(), 80);
    }
  };

  const handleToggleFarmerCrop = async (cropName: string) => {
    if (!selectedFarmer || savingCrops) return;
    const prevCrops = selectedFarmer.crops || [];
    const exists = prevCrops.some((c) => c.toLowerCase() === cropName.toLowerCase());
    const nextCrops = exists
      ? prevCrops.filter((c) => c.toLowerCase() !== cropName.toLowerCase())
      : [...prevCrops, cropName];

    setSavingCrops(true);
    setFarmers((prev) =>
      prev.map((f) => (f.farmer_key === selectedFarmer.farmer_key ? { ...f, crops: nextCrops } : f))
    );
    try {
      const updated = await farmersApi.updateCrops(selectedFarmer.farmer_key, nextCrops);
      setFarmers((prev) =>
        prev.map((f) =>
          f.farmer_key === selectedFarmer.farmer_key ? { ...f, crops: updated.crops } : f
        )
      );
      showToast(`Saved crop profile for ${selectedFarmer.customer_name}.`, 'success');
    } catch (err) {
      setFarmers((prev) =>
        prev.map((f) => (f.farmer_key === selectedFarmer.farmer_key ? { ...f, crops: prevCrops } : f))
      );
      showToast(getErrorMessage(err, 'Could not update farmer crop profile.'), 'error');
    } finally {
      setSavingCrops(false);
    }
  };

  const handleSendWhatsApp = async (forceResend: boolean = false) => {
    if (!selectedFarmer) return;
    if (!selectedFarmer.customer_phone) {
      showToast('This farmer does not have a valid 10-digit mobile number yet.', 'warning');
      return;
    }
    const cleanMsg = waMessage.trim();
    if (cleanMsg.length < 2) {
      showToast('Enter a WhatsApp message before sending.', 'warning');
      return;
    }

    setWaSending(true);
    try {
      const res = await farmersApi.sendWhatsApp(selectedFarmer.farmer_key, {
        message: cleanMsg,
        phone: selectedFarmer.customer_phone,
        force: forceResend,
      });
      setLastWaResult(res);
      if (res.sent) {
        showToast(res.message, 'success');
      } else if (res.whatsapp_unsupported) {
        showToast(res.message, 'warning');
        await loadDirectory({ preserveKey: selectedFarmer.farmer_key });
      } else {
        showToast(res.message, 'info');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to dispatch WhatsApp message.'), 'error');
    } finally {
      setWaSending(false);
    }
  };

  const handleReplaceUnsupportedPhone = async (farmer: FarmerDirectoryEntry) => {
    if (!farmer.customer_phone) return;
    const cleaned = sanitizePhoneInput(replacementPhone);
    if (!isValidPhone(cleaned)) {
      showToast('Enter a valid 10-digit Indian mobile number.', 'warning');
      return;
    }
    setUpdatingPhone(true);
    try {
      const res = await khataApi.updateCustomerPhone({
        old_phone: farmer.customer_phone,
        new_phone: cleaned,
        customer_name: farmer.customer_name,
      });
      showToast(res.message || `Updated mobile number to +91 ${cleaned}.`, 'success');
      setEditingPhoneKey(null);
      setReplacementPhone('');
      await loadDirectory({ preserveKey: cleaned });
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to replace customer mobile number.'), 'error');
    } finally {
      setUpdatingPhone(false);
    }
  };

  const directWaMeUrl = useMemo(() => {
    if (!selectedFarmer?.customer_phone || selectedFarmer.whatsapp_unsupported) return null;
    if (lastWaResult?.wa_me_url) return lastWaResult.wa_me_url;
    const text =
      waMessage.trim() ||
      aiInsights?.whatsapp_draft ||
      buildQuickWhatsAppTemplate('reorder', selectedFarmer, shopNameDisplay);
    return `https://wa.me/91${selectedFarmer.customer_phone}?text=${encodeURIComponent(text)}`;
  }, [selectedFarmer, lastWaResult, waMessage, aiInsights, shopNameDisplay]);

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* ─── HEADER & SUMMARY METRICS ───────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-sm">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-2xl font-black text-on-surface dark:text-white tracking-tight">
                Farmers Info &amp; AI Purchase Intelligence
              </h1>
              <p className="text-xs text-on-surface-variant dark:text-slate-400">
                Hover over any farmer for complete profile &amp; prediction, search directory, run AI demand insights, or send WhatsApp messages.
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadDirectory()}
          disabled={loading}
          className="self-start md:self-auto px-3.5 py-2 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-lowest dark:bg-slate-900 text-xs font-bold text-on-surface dark:text-slate-200 hover:text-primary flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Directory</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant dark:text-slate-400 block">
            Total Farmers
          </span>
          <span className="text-xl font-black font-mono text-on-surface dark:text-white">
            {summary.total_farmers}
          </span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
            Top Buyers
          </span>
          <span className="text-xl font-black font-mono text-emerald-700 dark:text-emerald-300">
            {summary.top_buyers_count}
          </span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400 block">
            AI Reorder Due
          </span>
          <span className="text-xl font-black font-mono text-sky-700 dark:text-sky-300">
            {summary.reorder_due_count}
          </span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400 block">
            Khata Outstanding
          </span>
          <span className="text-xl font-black font-mono text-amber-700 dark:text-amber-300">
            ₹{formatCurrency(summary.total_khata_outstanding)}
          </span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 col-span-2 sm:col-span-1">
          <span className="text-[10px] font-bold uppercase text-primary block">
            WhatsApp Reachable
          </span>
          <span className="text-xl font-black font-mono text-on-surface dark:text-white">
            {summary.whatsapp_ready_count}
            {summary.whatsapp_unsupported_count > 0 && (
              <span className="text-xs text-rose-600 dark:text-rose-400 font-semibold ml-1.5">
                ({summary.whatsapp_unsupported_count} flagged)
              </span>
            )}
          </span>
        </div>
      </div>

      {/* ─── SEARCH BAR & SEGMENT PILLS ─────────────────────────────────────── */}
      <div className="bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="farmers-search-input" className="sr-only">
              Search farmers by name, mobile, village, crop, or product
            </label>
            <Search className="w-4 h-4 text-on-surface-variant dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="farmers-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search farmer by name, 10-digit mobile, village, crop, molecule, or product..."
              className="w-full h-10 pl-10 pr-9 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-low dark:bg-slate-800 text-xs sm:text-sm text-on-surface dark:text-white placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear farmer search"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="text-[11px] font-mono font-semibold text-on-surface-variant dark:text-slate-400 px-1 shrink-0">
            {totalFarmers === 0
              ? 'Showing 0 farmers'
              : `Showing ${(page - 1) * pageSize + 1}–${Math.min(totalFarmers, (page - 1) * pageSize + farmers.length)} of ${totalFarmers} farmer${totalFarmers === 1 ? '' : 's'}`}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {SEGMENT_TABS.map((tab) => {
            const active = segment === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSegment(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-surface-container-low dark:bg-slate-800 text-on-surface-variant dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── MAIN WORKSPACE: LEFT DIRECTORY + HOVER CARD | RIGHT AI & WHATSAPP ─ */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 7 Cols: Searchable Farmer Directory + Fixed Floating Hover Preview */}
        <div className="xl:col-span-7 space-y-3 relative">
          {/* Out-of-Flow Fixed All-Info Hover Preview Popover (zero layout shift / zero flicker) */}
          {hoveredPreview && hoveredFarmer && (
            <div
              role="status"
              aria-live="polite"
              style={{ left: `${hoveredPreview.left}px`, top: `${hoveredPreview.top}px` }}
              className="hidden lg:block fixed z-50 pointer-events-none w-[440px] max-w-[calc(100vw-2rem)] rounded-2xl border-2 border-emerald-500/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-700 text-white">
                      LIVE HOVER PREVIEW
                    </span>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white truncate">
                      {hoveredFarmer.customer_name}
                    </h2>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      {hoveredFarmer.loyalty_tier}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 flex-wrap mt-1">
                    <span className="font-mono font-semibold flex items-center gap-1">
                      <Phone className="w-3 h-3 text-emerald-600" />
                      {hoveredFarmer.customer_phone ? `+91 ${hoveredFarmer.customer_phone}` : 'No Mobile'}
                    </span>
                    {hoveredFarmer.customer_address && (
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        {hoveredFarmer.customer_address}
                      </span>
                    )}
                    {hoveredFarmer.customer_gstin && (
                      <span className="font-mono text-[10px]">GSTIN: {hoveredFarmer.customer_gstin}</span>
                    )}
                    {hoveredFarmer.customer_aadhar && (
                      <span className="font-mono text-[10px]">Aadhaar: {hoveredFarmer.customer_aadhar}</span>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                    (URGENCY_BADGE_MAP[hoveredFarmer.visit_urgency] || URGENCY_BADGE_MAP.ACTIVE).cls
                  }`}
                >
                  {(URGENCY_BADGE_MAP[hoveredFarmer.visit_urgency] || URGENCY_BADGE_MAP.ACTIVE).label}
                </span>
              </div>

              {/* Financial & Cadence Metrics Row */}
              <div className="grid grid-cols-4 gap-2 text-xs">
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Lifetime Spend</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">
                    ₹{formatCurrency(hoveredFarmer.total_spend)}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Bills / Avg</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">
                    {hoveredFarmer.bill_count} / ₹{formatCurrency(hoveredFarmer.avg_bill_value)}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Khata Due</span>
                  <span className={`font-mono font-black ${hoveredFarmer.outstanding_balance > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    ₹{formatCurrency(hoveredFarmer.outstanding_balance)}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Next Predicted Visit</span>
                  <span className="font-mono font-black text-sky-700 dark:text-sky-300">
                    {hoveredFarmer.predicted_next_visit_date || `${hoveredFarmer.days_since_last_visit}d ago`}
                  </span>
                </div>
              </div>

              {/* Crops, Top Products & AI Quick Prediction */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                    Crops &amp; Top Purchases
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {hoveredFarmer.crops.length > 0 ? (
                      hoveredFarmer.crops.map((c) => (
                        <span
                          key={c}
                          className="px-2 py-0.5 rounded-full bg-emerald-100/80 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 font-semibold"
                        >
                          {c}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-400">No crops tagged yet</span>
                    )}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 truncate">
                    Top:{' '}
                    <strong>
                      {hoveredFarmer.top_products.length > 0
                        ? hoveredFarmer.top_products.map((p) => `${p.product_name} (${p.purchase_count}x)`).slice(0, 3).join(', ')
                        : 'No items'}
                    </strong>
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                    Molecules &amp; AI Quick Prediction
                  </span>
                  <p className="text-slate-700 dark:text-slate-300 truncate">
                    Molecules:{' '}
                    <strong>
                      {hoveredFarmer.used_molecules.length > 0
                        ? hoveredFarmer.used_molecules.map((m) => m.molecule).slice(0, 3).join(', ')
                        : 'None'}
                    </strong>
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300 font-semibold leading-snug">
                    AI Hint: {hoveredFarmer.quick_prediction}
                  </p>
                </div>
              </div>

              {hoveredFarmer.whatsapp_unsupported && (
                <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Non-WhatsApp Number: {hoveredFarmer.whatsapp_failure_reason || 'Delivery failed previously — click farmer to update mobile.'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Directory List */}
          {loading && farmers.length === 0 ? (
            <div className="p-10 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 text-center text-xs text-on-surface-variant dark:text-slate-400">
              Loading farmer profiles &amp; purchase intelligence...
            </div>
          ) : farmers.length === 0 ? (
            <div className="p-10 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 text-center space-y-2">
              <Sprout className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold text-on-surface dark:text-white">
                No matching farmers found
              </p>
              <p className="text-xs text-on-surface-variant dark:text-slate-400">
                Try clearing filters or bill farmers with their 10-digit mobile number at POS to build rich AI profiles automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {farmers.map((farmer) => {
                const isSelected = selectedFarmer?.farmer_key === farmer.farmer_key;
                const urgencyBadge = URGENCY_BADGE_MAP[farmer.visit_urgency] || URGENCY_BADGE_MAP.ACTIVE;

                return (
                  <article
                    key={farmer.farmer_key}
                    className={`rounded-2xl border p-3.5 sm:p-4 transition-all ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-600 shadow-sm'
                        : 'bg-surface-container-lowest dark:bg-slate-900 border-outline-variant/30 dark:border-slate-800 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <button
                        type="button"
                        onMouseEnter={(e) => openHoverPreview(farmer, e.currentTarget)}
                        onMouseLeave={() => scheduleCloseHoverPreview(farmer.farmer_key)}
                        onFocus={(e) => openHoverPreview(farmer, e.currentTarget)}
                        onBlur={() => scheduleCloseHoverPreview(farmer.farmer_key)}
                        onClick={() => handleSelectFarmer(farmer, 'history')}
                        className="text-left flex-1 min-w-0 space-y-1.5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-on-surface dark:text-white truncate">
                            {farmer.customer_name}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-container dark:bg-slate-800 text-on-surface-variant dark:text-slate-300">
                            {farmer.loyalty_tier}
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${urgencyBadge.cls}`}>
                            {urgencyBadge.label}
                          </span>
                          {farmer.whatsapp_unsupported && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
                              Not on WhatsApp
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-[11px] text-on-surface-variant dark:text-slate-300 flex-wrap">
                          <span className="font-mono font-semibold flex items-center gap-1">
                            <Phone className="w-3 h-3 text-emerald-600" />
                            {farmer.customer_phone ? `+91 ${farmer.customer_phone}` : 'No Mobile'}
                          </span>
                          {farmer.customer_address && (
                            <span className="flex items-center gap-1 truncate max-w-[200px]">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              {farmer.customer_address}
                            </span>
                          )}
                          <span>
                            Spent: <strong className="font-mono text-on-surface dark:text-white">₹{formatCurrency(farmer.total_spend)}</strong> ({farmer.bill_count} bills)
                          </span>
                          {farmer.outstanding_balance > 0 && (
                            <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                              Khata: ₹{formatCurrency(farmer.outstanding_balance)}
                            </span>
                          )}
                        </div>

                        {farmer.crops.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {farmer.crops.slice(0, 5).map((crop) => (
                              <span
                                key={crop}
                                className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100/70 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300"
                              >
                                {crop}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span className="line-clamp-1">{farmer.quick_prediction}</span>
                        </p>
                      </button>

                      {/* Action Buttons */}
                      <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectFarmer(farmer, 'ai')}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          <span>AI Insights</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectFarmer(farmer, 'whatsapp')}
                          className="px-2.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>
                        {farmer.customer_phone && (
                          <button
                            type="button"
                            onClick={() => navigate(`/pos?phone=${encodeURIComponent(farmer.customer_phone || '')}`)}
                            className="px-2.5 py-1 rounded-xl text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>Bill in POS</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Server-Backed Directory Pagination Controls */}
          {totalFarmers > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(totalFarmers / pageSize));
            const safePage = Math.min(page, totalPages);
            const rangeStart = (safePage - 1) * pageSize + 1;
            const rangeEnd = Math.min(totalFarmers, (safePage - 1) * pageSize + farmers.length);
            const startPage = Math.max(1, safePage - 2);
            const endPage = Math.min(totalPages, startPage + 4);
            const pageNumbers: number[] = [];
            for (let p = startPage; p <= endPage; p += 1) {
              pageNumbers.push(p);
            }
            return (
              <div className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-on-surface-variant dark:text-slate-400 font-medium">
                    Showing <strong className="text-on-surface dark:text-white">{rangeStart}</strong>–
                    <strong className="text-on-surface dark:text-white">{rangeEnd}</strong> of{' '}
                    <strong className="text-on-surface dark:text-white">{totalFarmers}</strong> farmers
                  </span>
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="farmers-page-size" className="text-on-surface-variant dark:text-slate-400 font-semibold">
                      Per page
                    </label>
                    <select
                      id="farmers-page-size"
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number.parseInt(e.target.value, 10) || 25);
                        setPage(1);
                      }}
                      className="h-8 px-2 rounded-lg border border-outline-variant/40 dark:border-slate-700 bg-surface-container-low dark:bg-slate-800 font-semibold text-on-surface dark:text-slate-200"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 rounded-lg border border-outline-variant/40 dark:border-slate-700 bg-surface-container-lowest dark:bg-slate-800 text-on-surface dark:text-slate-200 font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  {pageNumbers.map((num) => (
                    <button
                      key={num}
                      type="button"
                      disabled={loading}
                      onClick={() => setPage(num)}
                      className={`h-8 min-w-[32px] px-2 rounded-lg font-bold cursor-pointer ${
                        num === safePage
                          ? 'bg-emerald-700 text-white'
                          : 'bg-surface-container-low dark:bg-slate-800 text-on-surface-variant dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={safePage >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-2.5 rounded-lg border border-outline-variant/40 dark:border-slate-700 bg-surface-container-lowest dark:bg-slate-800 text-on-surface dark:text-slate-200 font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Right 5 Cols: Selected Farmer Full Profile + AI Predictions + Direct WhatsApp Sender */}
        <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-20">
          {!selectedFarmer ? (
            <div className="p-8 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 text-center text-xs text-on-surface-variant dark:text-slate-400">
              Select a farmer card to inspect complete purchase history, AI predictions, and WhatsApp messaging.
            </div>
          ) : (
            <>
              {/* 1. Selected Farmer Full Profile & Non-WA Phone Updater */}
              <section className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <h2 className="text-base font-black text-on-surface dark:text-white">
                        {selectedFarmer.customer_name}
                      </h2>
                    </div>
                    <p className="text-[11px] text-on-surface-variant dark:text-slate-400 mt-0.5 font-mono">
                      {selectedFarmer.customer_phone ? `+91 ${selectedFarmer.customer_phone}` : 'No Mobile Recorded'}
                      {selectedFarmer.customer_address ? ` • ${selectedFarmer.customer_address}` : ''}
                    </p>
                  </div>
                  <div className="text-right font-mono text-[11px]">
                    <span className="block font-black text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(selectedFarmer.total_spend)}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {selectedFarmer.bill_count} bill{selectedFarmer.bill_count === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                {/* Extra Statutory / Address Badges */}
                <div className="flex flex-wrap gap-2 text-[10px]">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Last visit: {formatShortDate(selectedFarmer.last_visit_date)}
                  </span>
                  {selectedFarmer.customer_gstin && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-slate-700 dark:text-slate-300">
                      GSTIN: {selectedFarmer.customer_gstin}
                    </span>
                  )}
                  {selectedFarmer.customer_aadhar && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-slate-700 dark:text-slate-300">
                      Aadhaar: {selectedFarmer.customer_aadhar}
                    </span>
                  )}
                  {selectedFarmer.outstanding_balance > 0 && (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono font-bold flex items-center gap-1">
                      <IndianRupee className="w-3 h-3" />
                      Khata Due: ₹{formatCurrency(selectedFarmer.outstanding_balance)}
                    </span>
                  )}
                </div>

                {/* Non-WhatsApp Flag Warning + Inline Replacement */}
                {selectedFarmer.whatsapp_unsupported && selectedFarmer.customer_phone && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-rose-800 dark:text-rose-200">
                        <strong className="block">WhatsApp Unsupported Number</strong>
                        <span className="text-[11px]">
                          {selectedFarmer.whatsapp_failure_reason || 'Messages failed on WhatsApp.'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPhoneKey((prev) =>
                            prev === selectedFarmer.farmer_key ? null : selectedFarmer.farmer_key
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Update Number
                      </button>
                    </div>
                    {editingPhoneKey === selectedFarmer.farmer_key && (
                      <div className="flex items-center gap-2">
                        <label htmlFor="farmer-replace-phone" className="sr-only">
                          New 10-digit WhatsApp mobile number
                        </label>
                        <input
                          id="farmer-replace-phone"
                          type="tel"
                          maxLength={10}
                          value={replacementPhone}
                          onChange={(e) => setReplacementPhone(sanitizePhoneInput(e.target.value))}
                          placeholder="Enter active 10-digit WhatsApp number"
                          className="flex-1 h-8 px-2.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 font-mono text-xs"
                        />
                        <button
                          type="button"
                          disabled={updatingPhone}
                          onClick={() => void handleReplaceUnsupportedPhone(selectedFarmer)}
                          className="px-3 h-8 rounded-lg bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                        >
                          {updatingPhone ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Previously Used Molecules */}
                {selectedFarmer.used_molecules.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-on-surface-variant dark:text-slate-400 flex items-center gap-1">
                      <FlaskConical className="w-3 h-3" />
                      Active Molecules Purchased
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedFarmer.used_molecules.slice(0, 6).map((mol) => (
                        <span
                          key={`${mol.molecule}-${mol.category}`}
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg border ${
                            mol.resistance_risk
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {mol.molecule} ({mol.days_since_last_use}d)
                          {mol.resistance_risk ? ' • Rotate' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {/* Panel Mode Switcher: Crops & Invoices | AI Predictions | WhatsApp */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-container-low dark:bg-slate-800 border border-outline-variant/20 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setDetailTab('history')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      detailTab === 'history'
                        ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                        : 'text-on-surface-variant dark:text-slate-400 hover:text-on-surface dark:hover:text-white'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Crops &amp; Invoices</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('ai')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      detailTab === 'ai'
                        ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                        : 'text-on-surface-variant dark:text-slate-400 hover:text-on-surface dark:hover:text-white'
                    }`}
                  >
                    <Brain className="w-3.5 h-3.5" />
                    <span>AI Insights</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailTab('whatsapp');
                      window.setTimeout(() => composerTextareaRef.current?.focus(), 60);
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      detailTab === 'whatsapp'
                        ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                        : 'text-on-surface-variant dark:text-slate-400 hover:text-on-surface dark:hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </section>

              {/* TAB 1: FARMER CROP & HISTORY + INVOICES HISTORY */}
              {detailTab === 'history' && (
                <section className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 p-4 space-y-4 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 dark:border-slate-800 pb-2.5">
                    <div>
                      <h3 className="text-sm font-black text-on-surface dark:text-white flex items-center gap-1.5">
                        <History className="w-4 h-4 text-emerald-600" />
                        <span>Farmer Crop &amp; History</span>
                      </h3>
                      <p className="text-[11px] text-on-surface-variant dark:text-slate-400 mt-0.5">
                        {selectedFarmer.customer_name} •{' '}
                        {selectedFarmer.customer_phone ? `+91 ${selectedFarmer.customer_phone}` : 'No Mobile'}
                      </p>
                    </div>
                    {selectedFarmer.customer_phone && (
                      <button
                        type="button"
                        onClick={() => navigate(`/pos?phone=${encodeURIComponent(selectedFarmer.customer_phone || '')}`)}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Bill in POS</span>
                      </button>
                    )}
                  </div>

                  {/* Khata Due + Lifetime Spend Telemetry */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-surface-container-low dark:bg-slate-800/70 border border-outline-variant/20 dark:border-slate-700">
                      <span className="text-[10px] font-mono uppercase text-amber-700 dark:text-amber-400 font-bold block">
                        Khata Due
                      </span>
                      <span className="font-mono text-base font-black text-on-surface dark:text-white">
                        ₹{formatCurrency(selectedFarmer.outstanding_balance)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-low dark:bg-slate-800/70 border border-outline-variant/20 dark:border-slate-700">
                      <span className="text-[10px] font-mono uppercase text-emerald-700 dark:text-emerald-400 font-bold block">
                        Lifetime Spend
                      </span>
                      <span className="font-mono text-base font-black text-on-surface dark:text-white">
                        ₹{formatCurrency(selectedFarmer.total_spend)} ({selectedFarmer.bill_count} Bills)
                      </span>
                    </div>
                  </div>

                  {/* Interactive Farmer Crop Profile */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant dark:text-slate-400">
                        Farmer Crop Profile
                      </span>
                      <span className="text-[10px] text-primary font-semibold">
                        {(selectedFarmer.crops || []).length} selected
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(
                        new Set([...COMMON_CROP_OPTIONS, ...(selectedFarmer.crops || [])])
                      ).map((crop) => {
                        const active = (selectedFarmer.crops || []).some(
                          (c) => c.toLowerCase() === crop.toLowerCase()
                        );
                        return (
                          <button
                            key={crop}
                            type="button"
                            disabled={savingCrops}
                            onClick={() => void handleToggleFarmerCrop(crop)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-60 ${
                              active
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-surface-container-low dark:bg-slate-800 text-on-surface-variant dark:text-slate-300 border-outline-variant/30 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-slate-700'
                            }`}
                          >
                            {active ? `✓ ${crop}` : crop}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Previously Used Molecules */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant dark:text-slate-400 block">
                      Previously Used Molecules ({selectedFarmer.used_molecules.length})
                    </span>
                    {selectedFarmer.used_molecules.length === 0 ? (
                      <p className="text-[11px] text-on-surface-variant dark:text-slate-400 p-3 rounded-xl bg-surface-container-low dark:bg-slate-800/60 border border-outline-variant/20 dark:border-slate-700">
                        No prior molecule history recorded for this farmer yet.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {selectedFarmer.used_molecules.map((mol, idx) => (
                          <div
                            key={`${mol.molecule}-${idx}`}
                            className="p-2.5 rounded-xl bg-surface-container-low dark:bg-slate-800/60 border border-outline-variant/20 dark:border-slate-700 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-on-surface dark:text-white truncate">{mol.molecule}</p>
                              <p className="text-[10px] text-on-surface-variant dark:text-slate-400">
                                {mol.category} · Used {mol.purchase_count}x · Last {mol.days_since_last_use}d ago
                              </p>
                            </div>
                            {mol.resistance_risk && (
                              <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 shrink-0">
                                Resistance Watch
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Full Invoices History */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant dark:text-slate-400 block">
                      Invoices History ({selectedFarmer.recent_sales.length})
                    </span>
                    {selectedFarmer.recent_sales.length === 0 ? (
                      <p className="text-[11px] text-on-surface-variant dark:text-slate-400 p-3 rounded-xl bg-surface-container-low dark:bg-slate-800/60 border border-outline-variant/20 dark:border-slate-700">
                        No past invoices recorded yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                        {selectedFarmer.recent_sales.map((rs) => (
                          <div
                            key={rs.id}
                            className="p-3 rounded-xl bg-surface-container-low dark:bg-slate-800/60 border border-outline-variant/20 dark:border-slate-700 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono font-bold text-primary">{rs.invoice_number}</span>
                                <span className="text-[10px] text-on-surface-variant dark:text-slate-400 block">
                                  {formatShortDate(rs.sale_date)} · {rs.payment_method}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-black text-sm text-on-surface dark:text-white">
                                  ₹{formatCurrency(rs.grand_total)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void previewPdfFromApi(
                                      `/invoices/${rs.id}/pdf`,
                                      `Tax_Invoice_${rs.invoice_number}.pdf`,
                                      { regenerate: true },
                                      `Invoice #${rs.invoice_number}`
                                    );
                                  }}
                                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-outline-variant/40 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-slate-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                                  title="Open invoice PDF in built-in viewer"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </div>
                            {rs.items.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {rs.items.map((it, iIdx) => (
                                  <span
                                    key={`${rs.id}-${iIdx}`}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-outline-variant/20 dark:border-slate-700 text-[10px] font-semibold text-on-surface dark:text-slate-200"
                                  >
                                    {it.product_name} × {it.quantity}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* TAB 2: AI Purchase Analysis & Predictions */}
              {detailTab === 'ai' && (
                <section className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-emerald-300/70 dark:border-emerald-800/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 dark:border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Brain className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <h3 className="text-sm font-black text-on-surface dark:text-white">
                      AI Purchase Analysis &amp; Predictions
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {aiInsights && (
                      <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                        {aiInsights.ai_provider}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void runAiPredictionForFarmer(selectedFarmer, false)}
                      className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${aiLoading ? 'animate-spin' : ''}`} />
                      <span>Re-analyze</span>
                    </button>
                  </div>
                </div>

                {aiLoading && !aiInsights ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    Analyzing crop cycles, repeat SKUs &amp; chemical rotation history...
                  </p>
                ) : aiInsights ? (
                  <div className="space-y-3 text-xs">
                    <p className="text-slate-700 dark:text-slate-200 leading-relaxed bg-emerald-50/70 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200/70 dark:border-emerald-800/50">
                      {aiInsights.summary}
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                          Predicted Next Visit
                        </span>
                        <span className="font-mono font-black text-sky-700 dark:text-sky-300">
                          {aiInsights.predicted_next_visit_date || 'Upcoming'}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                          Est. Basket Value
                        </span>
                        <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                          ₹{formatCurrency(aiInsights.estimated_next_basket_value)}
                        </span>
                      </div>
                    </div>

                    {aiInsights.resistance_alerts.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] space-y-1">
                        {aiInsights.resistance_alerts.map((alert) => (
                          <div key={alert} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                            <span>{alert}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Predicted Next Needs */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-on-surface-variant dark:text-slate-400 flex items-center gap-1">
                        <TrendingUp className="w-3 h-3 text-emerald-600" />
                        Predicted Upcoming Needs
                      </span>
                      <div className="space-y-1.5">
                        {aiInsights.next_purchase_predictions.map((pred, idx) => (
                          <div
                            key={`${pred.item_or_category}-${idx}`}
                            className="p-2.5 rounded-xl bg-surface-container-low dark:bg-slate-800/60 border border-outline-variant/20 dark:border-slate-700 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-on-surface dark:text-white">
                                {pred.item_or_category}
                              </span>
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 shrink-0">
                                {pred.confidence} • {pred.suggested_timing}
                              </span>
                            </div>
                            <p className="text-[11px] text-on-surface-variant dark:text-slate-300">
                              {pred.reason}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Verified In-Stock Recommendations */}
                    {aiInsights.recommended_in_stock_products.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-bold uppercase text-on-surface-variant dark:text-slate-400 block">
                          Matching In-Stock Counter SKUs
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {aiInsights.recommended_in_stock_products.slice(0, 4).map((prod) => (
                            <div
                              key={prod.product_id}
                              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                            >
                              <span className="font-bold text-slate-900 dark:text-white block truncate">
                                {prod.product_name}
                              </span>
                              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                                ₹{formatCurrency(prod.selling_price)} • Stock {prod.current_stock} {prod.unit}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Agronomic Tips + Load AI Draft Button */}
                    {aiInsights.agronomic_tips.length > 0 && (
                      <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {aiInsights.agronomic_tips.map((tip) => (
                          <li key={tip} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setWaMessage(aiInsights.whatsapp_draft);
                        setDetailTab('whatsapp');
                        window.setTimeout(() => composerTextareaRef.current?.focus(), 60);
                      }}
                      className="w-full py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Use AI Recommendation in WhatsApp Message</span>
                    </button>
                  </div>
                ) : null}
                </section>
              )}

              {/* TAB 3: Direct WhatsApp Message Composer */}
              {detailTab === 'whatsapp' && (
                <section className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    <h3 className="text-sm font-black text-on-surface dark:text-white">
                      Send WhatsApp Message
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {selectedFarmer.customer_phone ? `+91 ${selectedFarmer.customer_phone}` : 'Phone Missing'}
                  </span>
                </div>

                {/* Quick English Message Templates */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setWaMessage(buildQuickWhatsAppTemplate('reorder', selectedFarmer, shopNameDisplay))
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Reorder Offer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWaMessage(buildQuickWhatsAppTemplate('advisory', selectedFarmer, shopNameDisplay))
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Crop Advisory
                  </button>
                  {selectedFarmer.outstanding_balance > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWaMessage(buildQuickWhatsAppTemplate('khata', selectedFarmer, shopNameDisplay))
                      }
                      className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200/70 text-[10px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                    >
                      Khata Reminder
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="farmer-wa-message" className="block text-[11px] font-bold text-on-surface-variant dark:text-slate-300 mb-1">
                    WhatsApp Message Text
                  </label>
                  <textarea
                    ref={composerTextareaRef}
                    id="farmer-wa-message"
                    rows={4}
                    maxLength={1200}
                    value={waMessage}
                    onChange={(e) => setWaMessage(e.target.value)}
                    placeholder="Write a personalized message or load the AI prediction draft above..."
                    className="w-full p-2.5 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-low dark:bg-slate-800 text-xs text-on-surface dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={waSending || !selectedFarmer.customer_phone}
                    onClick={() => void handleSendWhatsApp(false)}
                    className="flex-1 min-w-[160px] py-2.5 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{waSending ? 'Sending...' : 'Send via WhatsApp API'}</span>
                  </button>

                  {directWaMeUrl && (
                    <a
                      href={directWaMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 px-3.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-100 dark:hover:bg-emerald-900"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open WhatsApp Web</span>
                    </a>
                  )}
                </div>

                {lastWaResult && (
                  <p
                    className={`text-[11px] font-semibold p-2.5 rounded-xl ${
                      lastWaResult.sent
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                        : lastWaResult.whatsapp_unsupported
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                        : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300'
                    }`}
                  >
                    {lastWaResult.message}
                  </p>
                )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
