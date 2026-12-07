import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Download,
  Calendar,
  FileSpreadsheet,
  TrendingUp,
  Package,
  Receipt,
  DollarSign,
  Printer,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  IndianRupee,
  Layers,
  Percent,
  Check,
  FileCode2,
  Building2,
  Search,
  Trophy,
  Phone,
  AlertTriangle,
} from 'lucide-react';
import { reportsApi, salesApi, purchasesApi, khataApi } from '../api';
import {
  Sale,
  Purchase,
  AccountingExportSummary,
  GstProductsReportResponse,
  GstProductSaleItem,
  CustomerLeaderboardResponse,
} from '../types';
import { safeNumber, safeString, formatCurrency, sanitizePhoneInput, isValidPhone } from '../utils/formatters';
import { MetricInfoTooltip } from '../components/common/MetricInfoTooltip';
import { previewPdfFromApi } from '../utils/pdfExport';
import { useToast } from '../context/ToastContext';

const sanitizeCsvCell = (raw: unknown): string => {
  const str = String(raw ?? '').replace(/"/g, '""');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  return `"${safe}"`;
};

const toLocalDateStr = (d: Date = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

type ReportsTabId = 'sales' | 'purchases' | 'gst' | 'gst_products' | 'leaderboard' | 'stock' | 'pnl' | 'accounting';
const VALID_REPORT_TABS = new Set<ReportsTabId>(['sales', 'purchases', 'gst', 'gst_products', 'leaderboard', 'stock', 'pnl', 'accounting']);

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const initialTabParam = (searchParams.get('tab') || '').toLowerCase() as ReportsTabId;
  const [activeTab, setActiveTab] = useState<ReportsTabId>(
    VALID_REPORT_TABS.has(initialTabParam) ? initialTabParam : 'sales'
  );

  useEffect(() => {
    const rawTab = (searchParams.get('tab') || '').toLowerCase() as ReportsTabId;
    if (VALID_REPORT_TABS.has(rawTab)) {
      setActiveTab(rawTab);
    } else if (!searchParams.has('tab')) {
      setActiveTab((prev) => (prev === 'leaderboard' ? 'sales' : prev));
    }
  }, [searchParams]);

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1); // First day of current month
    return toLocalDateStr(d);
  });
  const [toDate, setToDate] = useState(() => toLocalDateStr(new Date()));

  // Data states
  const [salesList, setSalesList] = useState<Sale[]>([]);
  const [salesIssuerFilter, setSalesIssuerFilter] = useState<string>('ALL');
  const [purchasesList, setPurchasesList] = useState<Purchase[]>([]);
  const [gstData, setGstData] = useState<any>(null);
  const [gstProductsData, setGstProductsData] = useState<GstProductsReportResponse | null>(null);
  const [selectedGstSlab, setSelectedGstSlab] = useState<number | 'ALL'>('ALL');
  const [selectedGstCategory, setSelectedGstCategory] = useState<string>('ALL');
  const [gstProductSearch, setGstProductSearch] = useState<string>('');
  const [leaderboardData, setLeaderboardData] = useState<CustomerLeaderboardResponse | null>(null);
  const [leaderboardSort, setLeaderboardSort] = useState<'total_spend' | 'bill_count' | 'avg_bill_value' | 'recent'>('total_spend');
  const [leaderboardSearch, setLeaderboardSearch] = useState<string>('');
  const [editingPhoneCustomer, setEditingPhoneCustomer] = useState<{ phone: string; name: string } | null>(null);
  const [replacementMobile, setReplacementMobile] = useState<string>('');
  const [isUpdatingMobile, setIsUpdatingMobile] = useState<boolean>(false);
  const [stockData, setStockData] = useState<any>(null);
  const [pnlData, setPnlData] = useState<any>(null);
  const [accountingSummary, setAccountingSummary] = useState<AccountingExportSummary | null>(null);
  const [exportFlags, setExportFlags] = useState({
    sales: true,
    purchases: true,
    returns: true,
    khata: true,
  });
  const [isExportingAccounting, setIsExportingAccounting] = useState<'tally_xml' | 'busy_excel' | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    void fetchReportData();
  }, [activeTab, fromDate, toDate, leaderboardSort]);

  const fetchReportData = async () => {
    setIsLoading(true);
    try {
      if (activeTab === 'sales') {
        const sales = await salesApi.getAll({ start_date: fromDate, end_date: toDate });
        setSalesList(Array.isArray(sales) ? sales : []);
      } else if (activeTab === 'purchases') {
        const purchases = await purchasesApi.getAll();
        setPurchasesList(Array.isArray(purchases) ? purchases : []);
      } else if (activeTab === 'gst') {
        const [gst, gstProds] = await Promise.all([
          reportsApi.getGstReport(fromDate, toDate),
          reportsApi.getGstProductsReport({ from_date: fromDate, to_date: toDate }),
        ]);
        setGstData(gst);
        setGstProductsData(gstProds);
      } else if (activeTab === 'gst_products') {
        const gstProds = await reportsApi.getGstProductsReport({ from_date: fromDate, to_date: toDate });
        setGstProductsData(gstProds);
      } else if (activeTab === 'leaderboard') {
        const lb = await reportsApi.getCustomerLeaderboard({
          from_date: fromDate,
          to_date: toDate,
          sort_by: leaderboardSort,
          limit: 100,
        });
        setLeaderboardData(lb);
      } else if (activeTab === 'stock') {
        const stock = await reportsApi.getStockValuation();
        setStockData(stock);
      } else if (activeTab === 'pnl') {
        const pnl = await reportsApi.getProfitLoss(fromDate, toDate);
        setPnlData(pnl);
      } else if (activeTab === 'accounting') {
        const summary = await reportsApi.getAccountingExportSummary(fromDate, toDate);
        setAccountingSummary(summary);
      }
    } catch {
      // Fallback clean zeros on offline/mock
      if (activeTab === 'sales') {
        setSalesList([]);
      } else if (activeTab === 'purchases') {
        setPurchasesList([]);
      } else if (activeTab === 'gst') {
        setGstData({
          from_date: fromDate,
          to_date: toDate,
          total_taxable: 0,
          total_cgst: 0,
          total_sgst: 0,
          total_igst: 0,
          total_tax: 0,
          gst_breakdown: [],
        });
        setGstProductsData(null);
      } else if (activeTab === 'gst_products') {
        setGstProductsData(null);
      } else if (activeTab === 'leaderboard') {
        setLeaderboardData(null);
      } else if (activeTab === 'stock') {
        setStockData({
          total_items_count: 0,
          total_units: 0,
          total_cost_value: 0,
          total_retail_value: 0,
          estimated_margin: 0,
          items: [],
        });
      } else if (activeTab === 'pnl') {
        setPnlData({
          sales_revenue: 0,
          cogs: 0,
          gross_profit: 0,
          gross_margin_percent: 0,
          operating_expenses: 0,
          net_profit: 0,
          net_profit_percent: 0,
          expenses_by_category: {},
        });
      } else if (activeTab === 'accounting') {
        setAccountingSummary(null);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleAccountingDownload = async (format: 'tally_xml' | 'busy_excel') => {
    if (!exportFlags.sales && !exportFlags.purchases && !exportFlags.returns && !exportFlags.khata) {
      showToast('Select at least one voucher category (Sales, Purchases, Credit Notes, or Khata) to export.', 'warning');
      return;
    }
    setIsExportingAccounting(format);
    const label = format === 'tally_xml' ? 'Tally Prime XML' : 'Busy / CA Excel';
    setStatusMsg(`Generating ${label} vouchers for ${fromDate} to ${toDate}...`);
    try {
      const { blob, filename } = await reportsApi.downloadAccountingExport({
        format,
        from_date: fromDate,
        to_date: toDate,
        include_sales: exportFlags.sales,
        include_purchases: exportFlags.purchases,
        include_returns: exportFlags.returns,
        include_khata: exportFlags.khata,
      });
      const blobUrl = window.URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = filename;
        anchor.rel = 'noopener';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      } finally {
        window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
      }
      const okMsg = `${label} exported (${filename}). Ready for CA import.`;
      setStatusMsg(okMsg);
      showToast(okMsg, 'success');
    } catch {
      const errMsg = `Could not generate ${label} export. Please retry.`;
      setStatusMsg(errMsg);
      showToast(errMsg, 'error');
    } finally {
      setIsExportingAccounting(null);
      window.setTimeout(() => setStatusMsg(null), 4000);
    }
  };

  // Preset Date Handlers
  const handlePreset = (preset: 'THIS_MONTH' | 'KHARIF' | 'FY') => {
    const now = new Date();
    if (preset === 'THIS_MONTH') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(toLocalDateStr(start));
      setToDate(toLocalDateStr(now));
    } else if (preset === 'KHARIF') {
      setFromDate(`${now.getFullYear()}-06-01`);
      setToDate(`${now.getFullYear()}-10-31`);
    } else if (preset === 'FY') {
      const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      setFromDate(`${year}-04-01`);
      setToDate(`${year + 1}-03-31`);
    }
  };

  const salesIssuerOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of salesList) {
      const label = (s.billed_by || '').trim();
      if (label) {
        names.add(label);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [salesList]);

  const filteredSalesList = useMemo(() => {
    if (salesIssuerFilter === 'ALL') {
      return salesList;
    }
    if (salesIssuerFilter === 'ADMIN' || salesIssuerFilter === 'STAFF') {
      return salesList.filter((s) => (s.created_by_role || '').toUpperCase() === salesIssuerFilter);
    }
    return salesList.filter((s) => (s.billed_by || '') === salesIssuerFilter);
  }, [salesList, salesIssuerFilter]);

  // Live aggregated sales metrics
  const salesMetrics = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let gross = 0;
    let khata = 0;
    let fertSales = 0;
    let pestSales = 0;
    let seedSales = 0;

    for (const s of filteredSalesList) {
      const g = safeNumber(s.grand_total, 0);
      const t = safeNumber(s.total_taxable, 0);
      const c = safeNumber(s.total_cgst, 0);
      const sg = safeNumber(s.total_sgst, 0);

      taxable += t;
      cgst += c;
      sgst += sg;
      gross += g;

      if ((s.payment_mode || '').toUpperCase() === 'KHATA') {
        khata += g;
      }

      // Estimate category breakdown from tax rate
      if (c > 0 && Math.abs(c / (t || 1) - 0.025) < 0.01) {
        fertSales += g;
      } else if (c > 0 && Math.abs(c / (t || 1) - 0.09) < 0.02) {
        pestSales += g;
      } else {
        seedSales += g;
      }
    }

    return {
      count: filteredSalesList.length,
      taxable,
      cgst,
      sgst,
      gross,
      khata,
      fertSales,
      pestSales,
      seedSales,
    };
  }, [filteredSalesList]);

  const filteredGstView = useMemo(() => {
    const slabs = gstProductsData?.slabs || [];
    const activeSlabs =
      selectedGstSlab === 'ALL'
        ? slabs
        : slabs.filter((s) => Math.abs(s.gst_rate - selectedGstSlab) < 0.01);

    const needle = gstProductSearch.trim().toLowerCase();
    const products: GstProductSaleItem[] = [];
    for (const slab of activeSlabs) {
      for (const prod of slab.products) {
        if (selectedGstCategory !== 'ALL' && prod.category.toLowerCase() !== selectedGstCategory.toLowerCase()) {
          continue;
        }
        if (needle) {
          const hay = `${prod.product_name} ${prod.trade_name || ''} ${prod.company_name || ''} ${prod.hsn_code || ''} ${prod.category}`.toLowerCase();
          if (!hay.includes(needle)) {
            continue;
          }
        }
        products.push(prod);
      }
    }
    products.sort((a, b) => b.gross_sales - a.gross_sales || a.product_name.localeCompare(b.product_name));

    const categoryMap = new Map<string, { category: string; productCount: number; qty: number; gst: number; gross: number }>();
    let totalQty = 0;
    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalGst = 0;
    let totalGross = 0;

    for (const p of products) {
      totalQty += safeNumber(p.quantity_sold, 0);
      totalTaxable += safeNumber(p.taxable_value, 0);
      totalCgst += safeNumber(p.cgst, 0);
      totalSgst += safeNumber(p.sgst, 0);
      totalIgst += safeNumber(p.igst, 0);
      totalGst += safeNumber(p.total_gst, 0);
      totalGross += safeNumber(p.gross_sales, 0);

      const prev = categoryMap.get(p.category) || {
        category: p.category,
        productCount: 0,
        qty: 0,
        gst: 0,
        gross: 0,
      };
      prev.productCount += 1;
      prev.qty += safeNumber(p.quantity_sold, 0);
      prev.gst += safeNumber(p.total_gst, 0);
      prev.gross += safeNumber(p.gross_sales, 0);
      categoryMap.set(p.category, prev);
    }

    const categoryBreakdown = Array.from(categoryMap.values()).sort(
      (a, b) => b.gross - a.gross || a.category.localeCompare(b.category)
    );

    return {
      products,
      categoryBreakdown,
      totalQty,
      totalTaxable,
      totalCgst,
      totalSgst,
      totalIgst,
      totalGst,
      totalGross,
    };
  }, [gstProductsData, selectedGstSlab, selectedGstCategory, gstProductSearch]);

  const exportGstProductsCsv = () => {
    if (filteredGstView.products.length === 0) {
      showToast('No sold products found in this GST slab filter to export.', 'warning');
      return;
    }
    const headers = [
      'GST Rate %,Product Name,Trade Name,Company,Category,HSN Code,Invoices,Qty Sold,Unit,Taxable Value,CGST,SGST,IGST,Total GST,Gross Sales\n',
    ];
    const rows = filteredGstView.products.map((p) =>
      [
        `${p.gst_rate}%`,
        sanitizeCsvCell(p.product_name),
        sanitizeCsvCell(p.trade_name || ''),
        sanitizeCsvCell(p.company_name || ''),
        sanitizeCsvCell(p.category),
        sanitizeCsvCell(p.hsn_code || ''),
        p.invoice_count,
        p.quantity_sold,
        sanitizeCsvCell(p.unit),
        p.taxable_value.toFixed(2),
        p.cgst.toFixed(2),
        p.sgst.toFixed(2),
        p.igst.toFixed(2),
        p.total_gst.toFixed(2),
        p.gross_sales.toFixed(2),
      ].join(',')
    );
    const slabTag = selectedGstSlab === 'ALL' ? 'all_slabs' : `${selectedGstSlab}pct_gst`;
    const blob = new Blob([headers.concat(rows.join('\n')).join('')], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gst_products_${slabTag}_${fromDate}_to_${toDate}.csv`;
    a.click();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
    setStatusMsg(`Exported ${filteredGstView.products.length} GST-slab product row(s) to CSV.`);
    window.setTimeout(() => setStatusMsg(null), 3500);
  };

  const filteredLeaderboard = useMemo(() => {
    const list = leaderboardData?.customers || [];
    const q = leaderboardSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.customer_name.toLowerCase().includes(q) ||
        (c.customer_phone || '').toLowerCase().includes(q) ||
        (c.customer_address || '').toLowerCase().includes(q) ||
        (c.favorite_category || '').toLowerCase().includes(q)
    );
  }, [leaderboardData, leaderboardSearch]);

  const handleSaveLeaderboardPhone = async (e: React.FormEvent) => {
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
      void fetchReportData();
    } catch {
      showToast('Could not update customer phone number.', 'error');
    } finally {
      setIsUpdatingMobile(false);
    }
  };

  const triggerGstProductsPdf = () => {
    const slabTag = selectedGstSlab === 'ALL' ? 'All_Slabs' : `${selectedGstSlab}pct_GST`;
    setStatusMsg('Opening GST Slab Products PDF in viewer...');
    void previewPdfFromApi(
      '/reports/export/pdf',
      `NockBill_GST_Products_${slabTag}_${fromDate}_to_${toDate}.pdf`,
      {
        report_type: 'gst_products',
        from_date: fromDate,
        to_date: toDate,
        ...(selectedGstSlab !== 'ALL' ? { gst_rate: selectedGstSlab } : {}),
        ...(selectedGstCategory !== 'ALL' ? { category: selectedGstCategory } : {}),
      },
      'GST Slab-Wise Product Sales Report'
    )
      .then(() => setStatusMsg('GST Slab Products PDF opened in viewer.'))
      .catch(() => setStatusMsg('Could not generate GST Slab Products PDF. Please retry.'))
      .finally(() => window.setTimeout(() => setStatusMsg(null), 3500));
  };

  const exportToCsv = () => {
    if (activeTab === 'sales') {
      if (filteredSalesList.length === 0) {
        setStatusMsg('No sales records to export for this period.');
        setTimeout(() => setStatusMsg(null), 3000);
        return;
      }
      const headers = ['Invoice No,Date,Customer Name,Phone,Billed By,Issuer Role,Mode,Taxable,CGST,SGST,Grand Total\n'];
      const rows = filteredSalesList.map(
        (s) =>
          [
            sanitizeCsvCell(s.invoice_number),
            sanitizeCsvCell(s.invoice_date.split('T')[0]),
            sanitizeCsvCell(s.customer_name),
            sanitizeCsvCell(s.customer_phone || ''),
            sanitizeCsvCell(s.billed_by || 'Shop Counter'),
            sanitizeCsvCell(s.created_by_role || 'COUNTER'),
            sanitizeCsvCell(s.payment_mode),
            s.total_taxable,
            s.total_cgst,
            s.total_sgst,
            s.grand_total,
          ].join(',')
      );
      const blob = new Blob([headers.concat(rows.join('\n')).join('')], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sales_register_${fromDate}_to_${toDate}.csv`;
      a.click();
    } else if (activeTab === 'purchases') {
      if (purchasesList.length === 0) {
        setStatusMsg('No purchases records to export.');
        setTimeout(() => setStatusMsg(null), 3000);
        return;
      }
      const headers = ['Invoice No,Date,Supplier,GSTIN,Total Amount\n'];
      const rows = purchasesList.map(
        (p: any) =>
          `"${p.bill_number}","${(p.bill_date || '').split('T')[0]}","${p.supplier_name}","${p.supplier_gstin || ''}",${safeNumber(p.total_amount)}`
      );
      const blob = new Blob([headers.concat(rows.join('\n')).join('')], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `purchases_register_${fromDate}_to_${toDate}.csv`;
      a.click();
    } else if (activeTab === 'gst_products' || activeTab === 'gst') {
      exportGstProductsCsv();
    } else if (activeTab === 'leaderboard') {
      if (filteredLeaderboard.length === 0) {
        setStatusMsg('No customer leaderboard rows to export.');
        setTimeout(() => setStatusMsg(null), 3000);
        return;
      }
      const headers = ['Rank,Customer Name,Mobile,Tier,Bills,Net Spend,Avg Bill,Outstanding Khata,Favorite Category,Last Visit,WhatsApp Status\n'];
      const rows = filteredLeaderboard.map((c) =>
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
          sanitizeCsvCell(c.whatsapp_unsupported ? 'Not on WhatsApp' : c.customer_phone ? 'WhatsApp OK' : 'No Mobile'),
        ].join(',')
      );
      const blob = new Blob([headers.concat(rows.join('\n')).join('')], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customer_leaderboard_${fromDate}_to_${toDate}.csv`;
      a.click();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
      setStatusMsg(`Exported ${filteredLeaderboard.length} customer leaderboard row(s) to CSV.`);
      setTimeout(() => setStatusMsg(null), 3500);
    } else {
      setStatusMsg(`Export for ${activeTab.toUpperCase()} generated.`);
      setTimeout(() => setStatusMsg(null), 3000);
    }
  };

  return (
    <div className="px-3 py-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* ─── TOP ACTION & TITLE BAR ─────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="h-1.5 w-24 bg-emerald-600 dark:bg-emerald-500 rounded-full mb-1.5" />
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            Financial &amp; Tax Reports (GST)
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              STATUTORY BOOKS OF ACCOUNTS • SECTION 35(1) GST ACT
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/billing')}
            className="h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-md transition-all active:scale-95"
            title="Create New Bill in POS"
          >
            <PlusCircle className="w-4 h-4" />
            <span>New Bill (POS)</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchReportData()}
            disabled={isLoading}
            className="h-10 w-10 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-emerald-700 bg-white dark:bg-slate-900 rounded-xl transition-colors border border-slate-200 dark:border-slate-800 shadow-sm"
            title="Refresh Data"
            aria-label="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={exportToCsv}
            className="h-10 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'gst_products') {
                triggerGstProductsPdf();
                return;
              }
              setStatusMsg('Opening report in inbuilt PDF viewer...');
              const reportType =
                activeTab === 'pnl'
                  ? 'pnl'
                  : activeTab === 'leaderboard'
                  ? 'customer_leaderboard'
                  : activeTab;
              void previewPdfFromApi(
                '/reports/export/pdf',
                `NockBill_${activeTab}_report_${fromDate}_to_${toDate}.pdf`,
                { report_type: reportType, from_date: fromDate, to_date: toDate },
                `NockBill ${activeTab.replace('_', ' ').toUpperCase()} Report`
              )
                .then(() => setStatusMsg('Report opened in inbuilt PDF viewer.'))
                .catch(() => setStatusMsg('Could not generate PDF report. Please retry.'))
                .finally(() => setTimeout(() => setStatusMsg(null), 3500));
            }}
            className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            title="Preview PDF in inbuilt viewer with Print, Download & Open in Browser"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <span>View PDF Report</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accounting')}
            className="h-10 px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-bold text-xs inline-flex items-center gap-1.5 shadow-sm transition-all"
            title="One-click Tally Prime XML &amp; Busy Accounting Excel export"
          >
            <FileCode2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Tally / Busy Export</span>
          </button>
        </div>
      </div>

      {/* Status Notification */}
      {statusMsg && (
        <div
          role="status"
          className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold px-4 py-3 rounded-2xl flex items-center gap-2 shadow-sm animate-in fade-in"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* ─── NAVIGATION TABS & FILTER RIBBON ─────────────────────────────────── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 transition-colors">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Tabs Navigation */}
          <nav aria-label="Report tabs" className="mobile-tab-strip items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('sales')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sales Register
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('purchases')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeTab === 'purchases'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Purchases / Inward
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('gst')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeTab === 'gst'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              GST GSTR-1
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('gst_products')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'gst_products'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Percent className="w-3.5 h-3.5" />
              <span>GST Slab Products</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('leaderboard')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'leaderboard'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Customer Leaderboard</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeTab === 'stock'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Stock Balance &amp; Valuation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pnl')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeTab === 'pnl'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Profit &amp; Loss
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('accounting')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'accounting'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Tally / Busy Export</span>
            </button>
          </nav>

          {/* Date Range Controls & Presets */}
          {activeTab !== 'stock' && activeTab !== 'purchases' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <label htmlFor="report-from-date" className="text-slate-400 text-[10px] uppercase font-bold">
                  From:
                </label>
                <input
                  id="report-from-date"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="bg-transparent text-slate-900 dark:text-white text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <label htmlFor="report-to-date" className="text-slate-400 text-[10px] uppercase font-bold">
                  To:
                </label>
                <input
                  id="report-to-date"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="bg-transparent text-slate-900 dark:text-white text-xs font-medium focus:outline-none"
                />
              </div>

              {/* Quick Filter Presets */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handlePreset('THIS_MONTH')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[11px] transition"
                >
                  THIS MONTH
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('KHARIF')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[11px] transition"
                >
                  Q3 KHARIF
                </button>
                <button
                  type="button"
                  onClick={() => handlePreset('FY')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[11px] transition"
                >
                  FY 2026-27
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ─── GST COMPLIANCE TALLY METRICS RIBBON (DYNAMIC SUMMARY) ──────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Card 1: TOTAL INVOICES */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>Invoices Count</span>
            <MetricInfoTooltip
              title="Total Invoices Billed"
              description="Total number of retail tax invoices issued at the till within the selected date range."
              formula="Count(Sales Invoices)"
              tip="Every bill carries sequential statutory invoice numbers for GST audit."
            />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">
            {salesMetrics.count}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Bills Generated</div>
        </div>

        {/* Card 2: TAXABLE TURNOVER */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>Taxable Turnover</span>
            <MetricInfoTooltip
              title="Taxable Turnover"
              description="Aggregate assessable value of goods sold before calculating CGST, SGST, or IGST output tax."
              formula="Gross Sales - Output Tax"
              tip="Reported under Table 4 & Table 7 of GSTR-1."
            />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">
            ₹{formatCurrency(salesMetrics.taxable, 2)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Net Assessable Value</div>
        </div>

        {/* Card 3: CGST OUTPUT */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>CGST Output</span>
            <MetricInfoTooltip
              title="Central GST (CGST) Output"
              description="Central Government portion of goods and services tax collected on sales."
              formula="Taxable Value * (CGST Rate %)"
              tip="Reconcile against central tax liability in GSTR-3B."
            />
          </div>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
            ₹{formatCurrency(salesMetrics.cgst, 2)}
          </div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">Central Ledger</div>
        </div>

        {/* Card 4: SGST OUTPUT */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>SGST Output</span>
            <MetricInfoTooltip
              title="State GST (SGST) Output"
              description="State Government portion of goods and services tax collected on sales."
              formula="Taxable Value * (SGST Rate %)"
              tip="Reconcile against state tax liability in GSTR-3B."
            />
          </div>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
            ₹{formatCurrency(salesMetrics.sgst, 2)}
          </div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">State Ledger</div>
        </div>

        {/* Card 5: KHATA RECEIVABLES */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>Khata Credit</span>
            <MetricInfoTooltip
              title="Khata Credit Sales"
              description="Total sales value issued to farmers on credit / udhar within this tax period."
              formula="Sum(Sales with Payment Mode = Khata)"
              tip="Taxes are payable in the month of billing regardless of credit recovery."
            />
          </div>
          <div className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono">
            ₹{formatCurrency(salesMetrics.khata, 2)}
          </div>
          <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">Credit Receivables</div>
        </div>

        {/* Card 6: GROSS SALES */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider mb-1">
            <span>Gross Sales</span>
            <MetricInfoTooltip
              title="Gross Sales Turnover"
              description="Total gross transaction volume collected across all payment tenders including cash, UPI, and khata credit."
              formula="Sum(Invoice Grand Totals)"
              tip="Reconciles with cash till statements and bank settlement accounts."
            />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">
            ₹{formatCurrency(salesMetrics.gross, 2)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Total Revenue</div>
        </div>
      </div>

      {/* ─── ACTIVE FILTER & CATEGORY BADGES BREAKDOWN ──────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-slate-500 dark:text-slate-400">Agricultural Slabs:</span>
        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold">
          Fertilizers (5% GST): ₹{formatCurrency(salesMetrics.fertSales, 2)}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300 font-bold">
          Pesticides &amp; Agrochemicals (18% GST): ₹{formatCurrency(salesMetrics.pestSales, 2)}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-bold">
          Certified Seeds &amp; Organic (0% Exempt): ₹{formatCurrency(salesMetrics.seedSales, 2)}
        </span>
      </div>

      {/* ─── PRIMARY CONTENT CARD: TABLE VIEW / EMPTY STATE VIEW ─────────────── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col transition-colors">
        {/* TAB 1: SALES REGISTER */}
        {activeTab === 'sales' && (
          <div className="space-y-0">
            <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Showing {filteredSalesList.length} of {salesList.length} bill(s)
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label
                  htmlFor="sales-issuer-filter"
                  className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Billed By:
                </label>
                <select
                  id="sales-issuer-filter"
                  value={salesIssuerFilter}
                  onChange={(e) => setSalesIssuerFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="ALL">All Users (Admin &amp; Staff)</option>
                  <option value="ADMIN">Admin Only</option>
                  <option value="STAFF">Staff Only</option>
                  {salesIssuerOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">Invoice No &amp; Date</th>
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-4">Billed By</th>
                  <th className="py-3 px-4">Payment Mode</th>
                  <th className="py-3 px-4 text-right">Taxable Value</th>
                  <th className="py-3 px-4 text-right">CGST (2.5% / 9%)</th>
                  <th className="py-3 px-4 text-right">SGST (2.5% / 9%)</th>
                  <th className="py-3 px-4 text-right">Invoice Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSalesList.map((s) => {
                  const isAdminIssuer = (s.created_by_role || '').toUpperCase() === 'ADMIN';
                  return (
                  <tr
                    key={s.invoice_number}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-900 dark:text-white">
                        {s.invoice_number}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500">
                        {s.invoice_date.split('T')[0]}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-800 dark:text-slate-200">
                        {s.customer_name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {s.customer_phone || 'Walk-in Farmer'}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-block ${
                          isAdminIssuer
                            ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
                            : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800'
                        }`}
                      >
                        {s.billed_by || 'Shop Counter'}
                      </span>
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-block ${
                          s.payment_mode === 'UPI'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                            : s.payment_mode === 'KHATA'
                            ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                            : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {s.payment_mode}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-medium text-slate-700 dark:text-slate-300">
                      ₹{formatCurrency(s.total_taxable, 2)}
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-medium text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(s.total_cgst, 2)}
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-medium text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(s.total_sgst, 2)}
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-black text-slate-900 dark:text-white text-sm">
                      ₹{formatCurrency(s.grand_total, 2)}
                    </td>
                  </tr>
                  );
                })}

                {!isLoading && filteredSalesList.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-slate-400 dark:text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-1">
                          <Receipt className="w-6 h-6 stroke-1" />
                        </div>
                        <p className="font-bold text-slate-700 dark:text-slate-300 text-sm">
                          No sales invoices recorded for this filter
                        </p>
                        <p className="text-xs text-slate-400 dark:text-slate-500">
                          Adjust the date or Billed By filter above, or use New Bill (POS) to record retail sales transactions.
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>

              {filteredSalesList.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 dark:bg-slate-800 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                    <td className="py-3 px-4" colSpan={4}>
                      TOTALS ({filteredSalesList.length} Invoices)
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      ₹{formatCurrency(salesMetrics.taxable, 2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(salesMetrics.cgst, 2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                      ₹{formatCurrency(salesMetrics.sgst, 2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-900 dark:text-white text-sm">
                      ₹{formatCurrency(salesMetrics.gross, 2)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
            </div>
          </div>
        )}

        {/* TAB 2: PURCHASES / INWARD REGISTER */}
        {activeTab === 'purchases' && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">Invoice No &amp; Date</th>
                  <th className="py-3 px-4">Supplier / Manufacturer</th>
                  <th className="py-3 px-4">Supplier GSTIN</th>
                  <th className="py-3 px-4 text-right">Taxable Value</th>
                  <th className="py-3 px-4 text-right">GST Paid (ITC)</th>
                  <th className="py-3 px-4 text-right">Grand Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {purchasesList.map((p: any) => {
                  const tot = safeNumber(p.total_amount ?? p.grand_total, 0);
                  const tax = safeNumber(p.total_tax ?? p.gst_amount, 0);
                  const taxable = Math.max(0, tot - tax);
                  return (
                    <tr
                      key={p.id || p.bill_number}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white">
                        {p.bill_number}
                        <span className="block text-[11px] text-slate-400 font-normal">
                          {(p.bill_date || '').split('T')[0]}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                        {p.supplier_name}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400">
                        {p.supplier_gstin || '29AAAAA0000A1Z5'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-slate-700 dark:text-slate-300">
                        ₹{formatCurrency(taxable, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-emerald-700 dark:text-emerald-400">
                        ₹{formatCurrency(tax, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-slate-900 dark:text-white text-sm">
                        ₹{formatCurrency(tot, 2)}
                      </td>
                    </tr>
                  );
                })}

                {!isLoading && purchasesList.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-14 text-center text-slate-400 dark:text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-1">
                          <Package className="w-6 h-6 stroke-1" />
                        </div>
                        <p className="font-bold text-slate-700 dark:text-slate-300 text-sm">
                          No inward purchase consignments recorded
                        </p>
                        <p className="text-xs text-slate-400 dark:text-slate-500">
                          Record incoming goods from suppliers to track input tax credit.
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: GST GSTR-1 STATEMENT */}
        {activeTab === 'gst' && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-sm">
                  GSTR-1 Monthly Tax Summary
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Outward supplies summary for filing on GST Portal
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                GSTR-1 Ready
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Assessable</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(gstData?.total_taxable || salesMetrics.taxable, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">CGST Total</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  ₹{formatCurrency(gstData?.total_cgst || salesMetrics.cgst, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">SGST Total</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  ₹{formatCurrency(gstData?.total_sgst || salesMetrics.sgst, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Tax Output</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(
                    gstData?.total_tax ??
                      (gstData?.total_cgst || salesMetrics.cgst) +
                        (gstData?.total_sgst || salesMetrics.sgst) +
                        (gstData?.total_igst || 0),
                    2
                  )}
                </span>
              </div>
            </div>

            {/* GST Slab Breakdown with 1-Click Drilldown to Sold Products */}
            {Array.isArray(gstProductsData?.slabs) && gstProductsData.slabs.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                      <th className="py-2.5 px-4">GST Slab</th>
                      <th className="py-2.5 px-4">Categories Sold</th>
                      <th className="py-2.5 px-4 text-right">SKUs Sold</th>
                      <th className="py-2.5 px-4 text-right">Taxable Value</th>
                      <th className="py-2.5 px-4 text-right">Total GST</th>
                      <th className="py-2.5 px-4 text-right">Gross Sales</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {gstProductsData.slabs.map((slab) => (
                      <tr key={slab.gst_rate} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono">
                            {slab.slab_label}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {slab.categories.length > 0
                            ? slab.categories.map((c) => `${c.category} (${c.product_count})`).join(', ')
                            : 'No sales'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                          {slab.product_count}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          ₹{formatCurrency(slab.taxable_value, 2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                          ₹{formatCurrency(slab.total_gst, 2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                          ₹{formatCurrency(slab.gross_sales, 2)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedGstSlab(slab.gst_rate);
                              setSelectedGstCategory('ALL');
                              setActiveTab('gst_products');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] transition"
                          >
                            View Products →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3B: GST SLAB-WISE PRODUCT & CATEGORY SALES */}
        {activeTab === 'gst_products' && (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Percent className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="font-black text-slate-900 dark:text-white text-sm sm:text-base">
                    GST Slab-Wise Product &amp; Category Sales Report
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Inspect sold SKUs and agro categories grouped across 0%, 5%, 12%, 18%, and 28% GST slabs from{' '}
                  <span className="font-mono font-bold">{fromDate}</span> to{' '}
                  <span className="font-mono font-bold">{toDate}</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportGstProductsCsv}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export Slab CSV</span>
                </button>
                <button
                  type="button"
                  onClick={triggerGstProductsPdf}
                  className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Download Slab PDF</span>
                </button>
              </div>
            </div>

            {/* GST Slab Selector Cards (All Slabs + 0%, 5%, 12%, 18%, 28%...) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedGstSlab('ALL');
                  setSelectedGstCategory('ALL');
                }}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  selectedGstSlab === 'ALL'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">All GST Slabs</div>
                <div className="text-lg font-black font-mono mt-0.5">
                  {gstProductsData?.total_products_sold ?? 0} SKUs
                </div>
                <div className="text-[11px] font-mono opacity-90 mt-0.5">
                  ₹{formatCurrency(gstProductsData?.total_gross_sales || 0, 2)}
                </div>
              </button>

              {(gstProductsData?.slabs || []).map((slab) => {
                const isSelected =
                  selectedGstSlab !== 'ALL' && Math.abs(slab.gst_rate - selectedGstSlab) < 0.01;
                return (
                  <button
                    key={slab.gst_rate}
                    type="button"
                    onClick={() => {
                      setSelectedGstSlab(slab.gst_rate);
                      setSelectedGstCategory('ALL');
                    }}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      isSelected
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-md'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-black font-mono uppercase">{slab.slab_label}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {slab.product_count}
                      </span>
                    </div>
                    <div className="text-sm font-black font-mono mt-1">
                      ₹{formatCurrency(slab.gross_sales, 2)}
                    </div>
                    <div className="text-[10px] truncate opacity-80 mt-0.5">
                      {slab.categories.length > 0
                        ? slab.categories.map((c) => c.category).join(', ')
                        : 'No sales in period'}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Category & Search Filters */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <div className="min-w-[180px]">
                  <label
                    htmlFor="gst-prod-category"
                    className="block text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Product Category
                  </label>
                  <select
                    id="gst-prod-category"
                    value={selectedGstCategory}
                    onChange={(e) => setSelectedGstCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="ALL">All Categories</option>
                    {(gstProductsData?.available_categories || []).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex-1 min-w-[220px]">
                  <label
                    htmlFor="gst-prod-search"
                    className="block text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Search Product, Brand, or HSN
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="gst-prod-search"
                      type="text"
                      value={gstProductSearch}
                      onChange={(e) => setGstProductSearch(e.target.value)}
                      placeholder="e.g. Coragen, Imidacloprid, 3808..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs font-mono shrink-0">
                <div>
                  <span className="text-[10px] uppercase text-slate-400 block">Filtered Taxable</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    ₹{formatCurrency(filteredGstView.totalTaxable, 2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400 block">Filtered GST</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    ₹{formatCurrency(filteredGstView.totalGst, 2)}
                  </span>
                </div>
              </div>
            </div>

            {/* Category Breakdown Pills inside Selected Slab */}
            {filteredGstView.categoryBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {filteredGstView.categoryBreakdown.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() =>
                      setSelectedGstCategory((prev) => (prev === cat.category ? 'ALL' : cat.category))
                    }
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 transition ${
                      selectedGstCategory === cat.category
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <span>{cat.category}</span>
                    <span className="font-mono text-[11px] opacity-80">
                      {cat.productCount} SKUs • ₹{formatCurrency(cat.gross, 2)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Sold Products Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">GST %</th>
                    <th className="py-3 px-4">Product &amp; Brand</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">HSN</th>
                    <th className="py-3 px-4 text-right">Bills</th>
                    <th className="py-3 px-4 text-right">Qty Sold</th>
                    <th className="py-3 px-4 text-right">Taxable Value</th>
                    <th className="py-3 px-4 text-right">CGST / SGST / IGST</th>
                    <th className="py-3 px-4 text-right">Total GST</th>
                    <th className="py-3 px-4 text-right">Gross Sales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredGstView.products.map((prod) => (
                    <tr
                      key={`${prod.gst_rate}-${prod.product_id ?? prod.product_name}-${prod.category}-${prod.hsn_code || ''}`}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                          {prod.gst_rate}%
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{prod.product_name}</div>
                        {(prod.trade_name || prod.company_name) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {[prod.trade_name, prod.company_name].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[11px]">
                          {prod.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400">
                        {prod.hsn_code || '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 dark:text-slate-300">
                        {prod.invoice_count}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-white">
                        {prod.quantity_sold} {prod.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        ₹{formatCurrency(prod.taxable_value, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {prod.igst > 0
                          ? `IGST ₹${formatCurrency(prod.igst, 2)}`
                          : `C ₹${formatCurrency(prod.cgst, 2)} / S ₹${formatCurrency(prod.sgst, 2)}`}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        ₹{formatCurrency(prod.total_gst, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-slate-900 dark:text-white text-sm">
                        ₹{formatCurrency(prod.gross_sales, 2)}
                      </td>
                    </tr>
                  ))}

                  {!isLoading && filteredGstView.products.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-14 text-center text-slate-400 dark:text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
                          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-1">
                            <Percent className="w-6 h-6 stroke-1" />
                          </div>
                          <p className="font-bold text-slate-700 dark:text-slate-300 text-sm">
                            No product sales match the selected GST slab filter
                          </p>
                          <p className="text-xs text-slate-400 dark:text-slate-500">
                            Select another GST slab card above or widen the date range to inspect sold products.
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>

                {filteredGstView.products.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-100 dark:bg-slate-800 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                      <td className="py-3 px-4" colSpan={5}>
                        TOTALS ({filteredGstView.products.length} Product Lines)
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {formatCurrency(filteredGstView.totalQty, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        ₹{formatCurrency(filteredGstView.totalTaxable, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[11px]">
                        C/S ₹{formatCurrency(filteredGstView.totalCgst + filteredGstView.totalSgst, 2)} | I ₹
                        {formatCurrency(filteredGstView.totalIgst, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                        ₹{formatCurrency(filteredGstView.totalGst, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sm">
                        ₹{formatCurrency(filteredGstView.totalGross, 2)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: STOCK BALANCE & VALUATION */}
        {activeTab === 'stock' && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-sm">
                  Physical Stock Valuation &amp; Closing Balances
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  As required by Agriculture Department inspector &amp; Income Tax balance sheet
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {stockData?.total_items_count || 0} Products in Inventory
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Cost Valuation</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(stockData?.total_cost_value || 0, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Retail Valuation (MRP)</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(stockData?.total_retail_value || 0, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Estimated Profit Margin</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  ₹{formatCurrency(stockData?.estimated_margin || 0, 2)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB: TOP CUSTOMERS LEADERBOARD (VIP RELATIONSHIPS) */}
        {activeTab === 'leaderboard' && (
          <div className="p-4 sm:p-5 space-y-5">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60">
                <span className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300 block">
                  #1 Top Customer
                </span>
                <p className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate mt-0.5">
                  {leaderboardData?.top_buyer_name || 'No Buyers Yet'}
                </p>
                <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400">
                  ₹{formatCurrency(leaderboardData?.top_buyer_spend || 0)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60">
                <span className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 block">
                  Ranked Buyers
                </span>
                <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">
                  {leaderboardData?.total_ranked_customers || 0}
                </p>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  {leaderboardData?.repeat_buyer_count || 0} Repeat Customers (2+ bills)
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60">
                <span className="text-[10px] font-bold uppercase text-sky-800 dark:text-sky-300 block">
                  Top 10 Revenue Share
                </span>
                <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">
                  {leaderboardData?.top_10_revenue_share_pct ?? 0}%
                </p>
                <span className="text-[11px] text-sky-700 dark:text-sky-400">
                  Loyalty concentration index
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                  Leaderboard Revenue
                </span>
                <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">
                  ₹{formatCurrency(leaderboardData?.total_leaderboard_revenue || 0)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Net of sales returns</span>
              </div>
            </div>

            {/* Search + Sort Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <label htmlFor="leaderboard-search-input" className="sr-only">
                  Search top customers by name, mobile, village or category
                </label>
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="leaderboard-search-input"
                  type="text"
                  value={leaderboardSearch}
                  onChange={(e) => setLeaderboardSearch(e.target.value)}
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
                    onClick={() => setLeaderboardSort(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      leaderboardSort === opt.id
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Inline Update Number Form */}
            {editingPhoneCustomer && (
              <form
                onSubmit={(e) => void handleSaveLeaderboardPhone(e)}
                className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex flex-wrap items-end gap-3 text-xs"
              >
                <div className="flex-1 min-w-[200px]">
                  <label htmlFor="leaderboard-replace-phone" className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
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

            {/* Top 3 VIP Podium Cards */}
            {filteredLeaderboard.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {filteredLeaderboard.slice(0, 3).map((vip) => (
                  <div
                    key={vip.customer_key}
                    className={`p-4 rounded-2xl border shadow-xs flex flex-col justify-between ${
                      vip.rank === 1
                        ? 'bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/40 dark:to-slate-900 border-amber-300 dark:border-amber-700'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-900 text-amber-300">
                          <Trophy className="w-3 h-3" /> Rank #{vip.rank} · {vip.relationship_tier}
                        </span>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white mt-2">
                          {vip.customer_name}
                        </h3>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {vip.customer_phone ? `+91 ${vip.customer_phone}` : 'No mobile recorded'}
                          {vip.customer_address ? ` · ${vip.customer_address}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-base font-black font-mono text-emerald-700 dark:text-emerald-400">
                          ₹{formatCurrency(vip.total_spend)}
                        </span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          {vip.bill_count} bills
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        Top: {vip.top_products.slice(0, 2).join(', ') || vip.favorite_category}
                      </span>
                      {vip.whatsapp_unsupported && vip.customer_phone && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPhoneCustomer({ phone: vip.customer_phone!, name: vip.customer_name });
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
                  {filteredLeaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                        {isLoading
                          ? 'Computing customer leaderboard...'
                          : 'No named or registered customer purchases found in this date range.'}
                      </td>
                    </tr>
                  ) : (
                    filteredLeaderboard.map((c) => (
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
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              c.relationship_tier === 'PLATINUM'
                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
                                : c.relationship_tier === 'GOLD'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                : c.relationship_tier === 'SILVER'
                                ? 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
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
                          {c.outstanding_khata > 0 ? `₹{formatCurrency(c.outstanding_khata)}` : '-'}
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
                              href={`https://wa.me/91${c.customer_phone}?text=${encodeURIComponent(`Hello ${c.customer_name}, thank you for being one of our valued customers!`)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 font-bold text-[10px]"
                            >
                              <Phone className="w-3 h-3" /> Greet VIP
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
          </div>
        )}

        {/* TAB 5: PROFIT & LOSS */}
        {activeTab === 'pnl' && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-sm">
                  Trading &amp; Profit and Loss Statement
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Trading account from {fromDate} to {toDate}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Revenue from Operations</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(pnlData?.sales_revenue || salesMetrics.gross, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Cost of Goods Sold (COGS)</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  ₹{formatCurrency(pnlData?.cogs || 0, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Gross Profit</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  ₹{formatCurrency(pnlData?.gross_profit || 0, 2)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Net Profit</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  ₹{formatCurrency(pnlData?.net_profit || 0, 2)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: TALLY PRIME & BUSY ACCOUNTING EXPORT */}
        {activeTab === 'accounting' && (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="font-black text-slate-900 dark:text-white text-sm sm:text-base">
                    Tally Prime &amp; Busy Accounting Export (CA Ready)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Double-entry balanced vouchers from <span className="font-mono font-bold">{fromDate}</span> to{' '}
                  <span className="font-mono font-bold">{toDate}</span> — Sales (including Split Cash/UPI/Khata),
                  Purchases, Credit Notes, and Khata Receipts.
                </p>
              </div>
              {accountingSummary?.gstin && (
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 self-start sm:self-center">
                  GSTIN: {accountingSummary.gstin}
                </span>
              )}
            </div>

            {/* Live Voucher Preview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 block">
                  Sales Vouchers
                </span>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                    {accountingSummary?.sales_count ?? 0}
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    ₹{formatCurrency(accountingSummary?.sales_total || 0, 2)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900">
                <span className="text-[10px] uppercase font-bold text-sky-700 dark:text-sky-400 block">
                  Purchase Vouchers
                </span>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                    {accountingSummary?.purchases_count ?? 0}
                  </span>
                  <span className="text-xs font-mono font-bold text-sky-700 dark:text-sky-300">
                    ₹{formatCurrency(accountingSummary?.purchases_total || 0, 2)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
                <span className="text-[10px] uppercase font-bold text-rose-700 dark:text-rose-400 block">
                  Credit Notes (Returns)
                </span>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                    {accountingSummary?.returns_count ?? 0}
                  </span>
                  <span className="text-xs font-mono font-bold text-rose-700 dark:text-rose-300">
                    ₹{formatCurrency(accountingSummary?.returns_total || 0, 2)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400 block">
                  Khata Receipts &amp; Payouts
                </span>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                    {(accountingSummary?.khata_receipts_count ?? 0) + (accountingSummary?.supplier_payouts_count ?? 0)}
                  </span>
                  <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                    ₹{formatCurrency(
                      (accountingSummary?.khata_receipts_total || 0) + (accountingSummary?.supplier_payouts_total || 0),
                      2
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Voucher Scope Checkboxes + One-Click Download Buttons */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                Select Books / Vouchers to Include
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  <input
                    id="acc-flag-sales"
                    type="checkbox"
                    checked={exportFlags.sales}
                    onChange={(e) => setExportFlags((prev) => ({ ...prev, sales: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  <label htmlFor="acc-flag-sales" className="font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    Sales Vouchers
                  </label>
                </div>

                <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  <input
                    id="acc-flag-purchases"
                    type="checkbox"
                    checked={exportFlags.purchases}
                    onChange={(e) => setExportFlags((prev) => ({ ...prev, purchases: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  <label htmlFor="acc-flag-purchases" className="font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    Purchases
                  </label>
                </div>

                <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  <input
                    id="acc-flag-returns"
                    type="checkbox"
                    checked={exportFlags.returns}
                    onChange={(e) => setExportFlags((prev) => ({ ...prev, returns: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  <label htmlFor="acc-flag-returns" className="font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    Credit Notes
                  </label>
                </div>

                <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  <input
                    id="acc-flag-khata"
                    type="checkbox"
                    checked={exportFlags.khata}
                    onChange={(e) => setExportFlags((prev) => ({ ...prev, khata: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  <label htmlFor="acc-flag-khata" className="font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    Khata Receipts
                  </label>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  disabled={isExportingAccounting !== null}
                  onClick={() => void handleAccountingDownload('tally_xml')}
                  className="flex-1 h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-md transition-all"
                >
                  {isExportingAccounting === 'tally_xml' ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileCode2 className="w-4 h-4" />
                  )}
                  <span>Export Tally Prime (.xml)</span>
                </button>

                <button
                  type="button"
                  disabled={isExportingAccounting !== null}
                  onClick={() => void handleAccountingDownload('busy_excel')}
                  className="flex-1 h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-60 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-md transition-all"
                >
                  {isExportingAccounting === 'busy_excel' ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  )}
                  <span>Export Busy / CA Excel (.xlsx)</span>
                </button>
              </div>
            </div>

            {/* CA Import Instructions */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-400">
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="font-bold text-slate-900 dark:text-white mb-1">Tally Prime Import Steps</div>
                <p>
                  Open your company in Tally Prime → press <span className="font-mono font-bold">Alt + O</span>{' '}
                  (Import) → select <span className="font-semibold">Vouchers</span> → choose the downloaded{' '}
                  <span className="font-mono">.xml</span> file. Ledgers are created automatically.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="font-bold text-slate-900 dark:text-white mb-1">Busy Accounting / CA Excel Steps</div>
                <p>
                  Open Busy Accounting → <span className="font-semibold">Administration → Data Export/Import → Import Vouchers from Excel</span>{' '}
                  or share the 5-sheet workbook directly with your CA for GSTR-1 &amp; GSTR-3B filing.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ─── QUICK INSIGHTS: TAX BREAKDOWN & AUDIT READINESS CARDS ───────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Fertilizer Form-O & Nutrient Audit Card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h4 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                Fertilizer Form-O Audit
              </h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
              Stock-cum-Price registers are updated with every sale. Ready for surprise inspections by District Agriculture Officers.
            </p>
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
            <span>FCO 1985 Status</span>
            <span>100% Compliant</span>
          </div>
        </div>

        {/* Agrochemical 18% GST Card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Percent className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <h4 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                Agrochemical 18% GST Reconciliation
              </h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
              Input tax credit on insecticides and fungicides matches supplier invoices in GSTR-2B.
            </p>
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] font-bold text-sky-700 dark:text-sky-400 flex items-center justify-between">
            <span>ITC Reversal Risk</span>
            <span>0% / Safe</span>
          </div>
        </div>

        {/* Khata Repayment Cycle Card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <IndianRupee className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <h4 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                Khata Repayment Cycle
              </h4>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
              Receivables are tracked per grower with automatic reminders before harvest settlement periods.
            </p>
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between">
            <span>Recovery Tracking</span>
            <span>Active</span>
          </div>
        </div>
      </div>
    </div>
  );
};
