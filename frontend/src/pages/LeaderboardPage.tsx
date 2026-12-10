import React, { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Search,
  Calendar,
  Download,
  Printer,
  Phone,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Users,
  TrendingUp,
} from 'lucide-react';
import { reportsApi, khataApi } from '../api';
import { CustomerLeaderboardItem, CustomerLeaderboardResponse } from '../types';
import { formatCurrency, sanitizePhoneInput, isValidPhone } from '../utils/formatters';
import { previewPdfFromApi } from '../utils/pdfExport';
import { useToast } from '../context/ToastContext';

type LeaderboardSortKey = 'total_spend' | 'bill_count' | 'avg_bill_value' | 'recent';

const sanitizeCsvCell = (raw: unknown): string => {
  const str = String(raw ?? '').replace(/"/g, '""');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  return `"${safe}"`;
};

const toLocalDateStr = (d: Date = new Date()): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const tierBadgeClass = (tier: string): string => {
  if (tier === 'PLATINUM') {
    return 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300';
  }
  if (tier === 'GOLD') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
  }
  if (tier === 'SILVER') {
    return 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200';
  }
  return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
};

export const LeaderboardPage: React.FC = () => {
  const { showToast } = useToast();

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return toLocalDateStr(d);
  });
  const [toDate, setToDate] = useState(() => toLocalDateStr(new Date()));

  const [leaderboardData, setLeaderboardData] = useState<CustomerLeaderboardResponse | null>(null);
  const [sortBy, setSortBy] = useState<LeaderboardSortKey>('total_spend');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const [editingPhoneCustomer, setEditingPhoneCustomer] = useState<{ phone: string; name: string } | null>(null);
  const [replacementMobile, setReplacementMobile] = useState<string>('');
  const [isUpdatingMobile, setIsUpdatingMobile] = useState<boolean>(false);

  // Debounce search input before requesting paginated backend slices
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Reset to page 1 when filters, sorting, search, or page size change
  useEffect(() => {
    setPage(1);
  }, [fromDate, toDate, sortBy, debouncedSearch, pageSize]);

  const fetchLeaderboard = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await reportsApi.getCustomerLeaderboard({
        from_date: fromDate,
        to_date: toDate,
        sort_by: sortBy,
        limit: pageSize,
        offset: (page - 1) * pageSize,
        search: debouncedSearch || undefined,
      });
      setLeaderboardData(data);
    } catch {
      setLeaderboardData(null);
      showToast('Could not load customer leaderboard right now.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate, sortBy, pageSize, page, debouncedSearch, showToast]);

  useEffect(() => {
    void fetchLeaderboard();
  }, [fetchLeaderboard]);

  const applyPresetRange = (preset: 'month' | 'quarter' | 'fy') => {
    const today = new Date();
    setToDate(toLocalDateStr(today));
    if (preset === 'month') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      setFromDate(toLocalDateStr(start));
    } else if (preset === 'quarter') {
      const start = new Date(today);
      start.setDate(start.getDate() - 90);
      setFromDate(toLocalDateStr(start));
    } else {
      const fyStartYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
      setFromDate(`${fyStartYear}-04-01`);
    }
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPhoneCustomer) return;
    const cleanNew = sanitizePhoneInput(replacementMobile);
    if (cleanNew.length !== 10 || !isValidPhone(cleanNew)) {
      showToast('Enter a valid 10-digit WhatsApp-active mobile number.', 'warning');
      return;
    }
    setIsUpdatingMobile(true);
    try {
      await khataApi.updateCustomerPhone({
        old_phone: editingPhoneCustomer.phone,
        new_phone: cleanNew,
        customer_name: editingPhoneCustomer.name,
      });
      showToast(`Updated ${editingPhoneCustomer.name}'s mobile to +91 ${cleanNew}.`, 'success');
      setEditingPhoneCustomer(null);
      setReplacementMobile('');
      void fetchLeaderboard();
    } catch {
      showToast('Could not update customer phone number.', 'error');
    } finally {
      setIsUpdatingMobile(false);
    }
  };

  const handleExportPdf = () => {
    void previewPdfFromApi(
      '/reports/export/pdf',
      `NockBill_Customer_Leaderboard_${fromDate}_to_${toDate}.pdf`,
      { report_type: 'customer_leaderboard', from_date: fromDate, to_date: toDate },
      'Customer Purchase Leaderboard'
    )
      .then(() => showToast('Leaderboard PDF opened in viewer.', 'success'))
      .catch(() => showToast('Could not generate Leaderboard PDF. Please retry.', 'error'));
  };

  const handleExportCsv = async () => {
    try {
      const fullData = await reportsApi.getCustomerLeaderboard({
        from_date: fromDate,
        to_date: toDate,
        sort_by: sortBy,
        limit: 500,
        offset: 0,
        search: debouncedSearch || undefined,
      });
      const rowsList = fullData.customers || [];
      if (rowsList.length === 0) {
        showToast('No customer leaderboard rows to export.', 'warning');
        return;
      }
      const headers = [
        'Rank,Customer Name,Mobile,Tier,Bills,Net Spend,Avg Bill,Outstanding Khata,Favorite Category,Last Visit,WhatsApp Status\n',
      ];
      const rows = rowsList.map((c) =>
        [
          c.rank,
          sanitizeCsvCell(c.customer_name),
          sanitizeCsvCell(c.customer_phone || ''),
          sanitizeCsvCell(c.relationship_tier),
          c.bill_count,
          c.total_spend.toFixed(2),
          c.avg_bill_value.toFixed(2),
          c.outstanding_khata.toFixed(2),
          sanitizeCsvCell(c.favorite_category),
          sanitizeCsvCell(c.last_purchase_date || ''),
          sanitizeCsvCell(
            c.whatsapp_unsupported ? 'Not on WhatsApp' : c.customer_phone ? 'WhatsApp OK' : 'No Mobile'
          ),
        ].join(',')
      );
      const blob = new Blob([headers.concat(rows.join('\n')).join('')], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customer_leaderboard_${fromDate}_to_${toDate}.csv`;
      a.click();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
      showToast(`Exported ${rowsList.length} customer leaderboard row(s) to CSV.`, 'success');
    } catch {
      showToast('Could not export customer leaderboard CSV.', 'error');
    }
  };

  const rankedCustomers: CustomerLeaderboardItem[] = leaderboardData?.customers || [];
  const totalFiltered =
    leaderboardData?.filtered_total ?? leaderboardData?.total_ranked_customers ?? rankedCustomers.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const rangeStart = totalFiltered === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(totalFiltered, safePage * pageSize);

  const pageNumbers: number[] = [];
  const startPage = Math.max(1, safePage - 2);
  const endPage = Math.min(totalPages, startPage + 4);
  for (let p = startPage; p <= endPage; p += 1) {
    pageNumbers.push(p);
  }

  return (
    <div className="px-3 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold mb-1.5">
            <Trophy className="w-3.5 h-3.5" />
            <span>Top Buyers &amp; Repeat Retention</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Customer Leaderboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Track highest-spending farmers and repeat buyers by net purchases, visits, and basket size.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchLeaderboard()}
            disabled={isLoading}
            className="h-10 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="h-10 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="h-10 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>View PDF Report</span>
          </button>
        </div>
      </div>

      {/* Date Range & Presets */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" /> Period:
          </span>
          <label htmlFor="leaderboard-from-date" className="sr-only">
            From Date
          </label>
          <input
            id="leaderboard-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-200"
          />
          <span className="text-slate-400 font-bold">to</span>
          <label htmlFor="leaderboard-to-date" className="sr-only">
            To Date
          </label>
          <input
            id="leaderboard-to-date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-200"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => applyPresetRange('month')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => applyPresetRange('quarter')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
          >
            Last 90 Days
          </button>
          <button
            type="button"
            onClick={() => applyPresetRange('fy')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
          >
            This Financial Year
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60">
          <span className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300 block">
            #1 Top Customer
          </span>
          <p className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate mt-1">
            {leaderboardData?.top_buyer_name || 'No Buyers Yet'}
          </p>
          <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400">
            ₹{formatCurrency(leaderboardData?.top_buyer_spend || 0)}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60">
          <span className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
            <Users className="w-3 h-3" /> Ranked Buyers
          </span>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-1">
            {leaderboardData?.total_ranked_customers || 0}
          </p>
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
            {leaderboardData?.repeat_buyer_count || 0} Repeat Customers (2+ bills)
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60">
          <span className="text-[10px] font-bold uppercase text-sky-800 dark:text-sky-300 inline-flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Top 10 Revenue Share
          </span>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-1">
            {leaderboardData?.top_10_revenue_share_pct ?? 0}%
          </p>
          <span className="text-[11px] text-sky-700 dark:text-sky-400">
            Loyalty concentration index
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
            Leaderboard Revenue
          </span>
          <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-1">
            ₹{formatCurrency(leaderboardData?.total_leaderboard_revenue || 0)}
          </p>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Net of sales returns</span>
        </div>
      </div>

      {/* Search + Sort Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="leaderboard-search-input" className="sr-only">
              Search top customers by name, mobile, village or category
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              id="leaderboard-search-input"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search customer name, mobile, village or category..."
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">Rank by:</span>
            {(
              [
                { id: 'total_spend', label: 'Highest Spend' },
                { id: 'bill_count', label: 'Most Visits' },
                { id: 'avg_bill_value', label: 'Biggest Basket' },
                { id: 'recent', label: 'Most Recent' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`px-2.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  sortBy === opt.id
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Inline Update Non-WhatsApp Number Form */}
        {editingPhoneCustomer && (
          <form
            onSubmit={(e) => void handleSavePhone(e)}
            className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex flex-wrap items-end gap-3 text-xs"
          >
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <label
                htmlFor="leaderboard-replace-phone"
                className="block font-bold text-amber-900 dark:text-amber-200 mb-1"
              >
                Replace Non-WhatsApp Mobile for {editingPhoneCustomer.name} (+91 {editingPhoneCustomer.phone})
              </label>
              <input
                id="leaderboard-replace-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                required
                value={replacementMobile}
                onChange={(e) => setReplacementMobile(sanitizePhoneInput(e.target.value))}
                placeholder="Enter new 10-digit WhatsApp-active number"
                className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={isUpdatingMobile}
              className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {isUpdatingMobile ? 'Saving...' : 'Save Mobile'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingPhoneCustomer(null);
                setReplacementMobile('');
              }}
              className="h-9 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Top 3 Podium Cards (shown on Page 1 without active search filter) */}
        {safePage === 1 && !debouncedSearch && rankedCustomers.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {rankedCustomers.slice(0, 3).map((leader) => (
              <div
                key={leader.customer_key}
                className={`p-4 rounded-2xl border shadow-xs flex flex-col justify-between ${
                  leader.rank === 1
                    ? 'bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/40 dark:to-slate-900 border-amber-300 dark:border-amber-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-900 text-amber-300">
                      <Trophy className="w-3 h-3" /> Rank #{leader.rank} · {leader.relationship_tier}
                    </span>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white mt-2 truncate">
                      {leader.customer_name}
                    </h3>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {leader.customer_phone ? `+91 ${leader.customer_phone}` : 'No mobile recorded'}
                      {leader.customer_address ? ` · ${leader.customer_address}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-base font-black font-mono text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(leader.total_spend)}
                    </span>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                      {leader.bill_count} bills
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] gap-2">
                  <span className="text-slate-600 dark:text-slate-300 truncate">
                    Top: {leader.top_products.slice(0, 2).join(', ') || leader.favorite_category}
                  </span>
                  {leader.whatsapp_unsupported && leader.customer_phone && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPhoneCustomer({ phone: leader.customer_phone!, name: leader.customer_name });
                        setReplacementMobile('');
                      }}
                      className="text-rose-700 dark:text-rose-400 font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      Update Non-WA #
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Full Leaderboard Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px]">
                <th className="py-3 px-3">Rank</th>
                <th className="py-3 px-3">Customer</th>
                <th className="py-3 px-3">Tier</th>
                <th className="py-3 px-3 text-right">Bills</th>
                <th className="py-3 px-3 text-right">Avg Bill</th>
                <th className="py-3 px-3 text-right">Net Spend</th>
                <th className="py-3 px-3 text-right">Khata Due</th>
                <th className="py-3 px-3">Favorite &amp; Crops</th>
                <th className="py-3 px-3">WhatsApp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rankedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {isLoading
                      ? 'Computing customer leaderboard...'
                      : 'No named or registered customer purchases found in this date range.'}
                  </td>
                </tr>
              ) : (
                rankedCustomers.map((c) => (
                  <tr key={c.customer_key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-3 font-mono font-black text-slate-900 dark:text-white">
                      #{c.rank}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900 dark:text-white">{c.customer_name}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {c.customer_phone ? `+91 ${c.customer_phone}` : 'No Mobile'}
                        {c.customer_address ? ` · ${c.customer_address}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${tierBadgeClass(c.relationship_tier)}`}
                      >
                        {c.relationship_tier}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">{c.bill_count}</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                      ₹{formatCurrency(c.avg_bill_value)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-black text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(c.total_spend)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-rose-600 dark:text-rose-400">
                      {c.outstanding_khata > 0 ? `₹${formatCurrency(c.outstanding_khata)}` : '-'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-700 dark:text-slate-300">{c.favorite_category}</div>
                      {c.crops.length > 0 && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {c.crops.slice(0, 3).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {c.whatsapp_unsupported && c.customer_phone ? (
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-full w-fit">
                            <AlertTriangle className="w-3 h-3" /> Not on WhatsApp
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhoneCustomer({ phone: c.customer_phone!, name: c.customer_name });
                              setReplacementMobile('');
                            }}
                            className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline text-left cursor-pointer"
                          >
                            Ask &amp; Update #
                          </button>
                        </div>
                      ) : c.customer_phone ? (
                        <a
                          href={`https://wa.me/91${c.customer_phone}?text=${encodeURIComponent(
                            `Hello ${c.customer_name}, thank you for being one of our valued customers!`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 font-bold text-[10px]"
                        >
                          <Phone className="w-3 h-3" /> Message
                        </a>
                      ) : (
                        <span className="text-[10px] text-slate-400">No Mobile</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-slate-600 dark:text-slate-400 font-medium">
              Showing <strong className="text-slate-900 dark:text-white">{rangeStart}</strong>–
              <strong className="text-slate-900 dark:text-white">{rangeEnd}</strong> of{' '}
              <strong className="text-slate-900 dark:text-white">{totalFiltered}</strong> customers
            </span>

            <div className="flex items-center gap-1.5">
              <label htmlFor="leaderboard-page-size" className="text-slate-500 dark:text-slate-400 font-semibold">
                Per page
              </label>
              <select
                id="leaderboard-page-size"
                value={pageSize}
                onChange={(e) => setPageSize(Number.parseInt(e.target.value, 10) || 25)}
                className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-200"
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
              disabled={safePage <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            {pageNumbers.map((num) => (
              <button
                key={num}
                type="button"
                disabled={isLoading}
                onClick={() => setPage(num)}
                className={`h-8 min-w-[32px] px-2 rounded-lg font-bold cursor-pointer ${
                  num === safePage
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              disabled={safePage >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
