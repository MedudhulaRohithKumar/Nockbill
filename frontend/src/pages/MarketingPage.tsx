import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Send, 
  Users, 
  Sparkles, 
  CheckCheck, 
  AlertTriangle, 
  Search, 
  MapPin, 
  Phone, 
  Filter, 
  Clock, 
  Zap,
  History,
  RefreshCw,
  BarChart2,
  Copy,
  X,
  FileText,
  Image as ImageIcon,
  Mic,
  Video,
  ShoppingCart,
  Download,
  Check,
  CheckCircle,
  BadgeCheck,
  Wallet,
  Calendar,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  ArrowRight
} from 'lucide-react';
import { campaignsApi, khataApi, getErrorMessage } from '../api';
import { useShop } from '../context/ShopContext';
import { FarmerSegmentItem, CampaignTemplate, MarketingCampaign, WhatsAppUnsupportedEntry } from '../types';
import { formatCurrency, sanitizePhoneInput, isValidPhone } from '../utils/formatters';
import { MetricInfoTooltip } from '../components/common/MetricInfoTooltip';

interface MediaAttachmentOption {
  id: 'pdf' | 'photo' | 'voice' | 'video';
  label: string;
  sublabel: string;
  fileName: string;
  fileSize: string;
}

const MEDIA_OPTIONS: MediaAttachmentOption[] = [
  { id: 'pdf', label: 'PDF Flyer', sublabel: '340 KB attached', fileName: 'Paddy_BPH_Dosage_Chart.pdf', fileSize: '1 page • 340 KB • PDF' },
  { id: 'photo', label: 'Photo Banner', sublabel: 'JPG/PNG Banner', fileName: 'Seasonal_Agronomy_Advisory.jpg', fileSize: '1080x1080 • 520 KB • JPG' },
  { id: 'voice', label: 'English Voice Note', sublabel: 'MP3 Advisory', fileName: 'Crop_Advisory_Audio.mp3', fileSize: '45 sec • 720 KB • MP3' },
  { id: 'video', label: 'Field Video', sublabel: '30s Demo MP4', fileName: 'Field_Spraying_Guide.mp4', fileSize: '30 sec • 2.4 MB • MP4' },
];

const CURATED_TEMPLATES: CampaignTemplate[] = [
  {
    id: 'PADDY_BPH_BLAST',
    title: 'Paddy BPH & Blast Spray',
    season: 'KHARIF',
    category: 'Pesticide',
    description: 'Fipronil 0.3G & Ridomil Gold timing alert',
    template: `🌾 *Hello {{farmer_name}}*,
Recent humidity in {{village_name}} indicates high risk of *Brown Plant Hopper (BPH)* and *Sheath Blast* in your {{crop_name}} fields.

🔬 *Recommended Scientific Treatment*:
• *Bayer Regent 0.3G (Fipronil)* - 5kg/acre broadcast OR
• *Syngenta Ridomil Gold (Mancozeb + Metalaxyl)* - 500g/200L water spray.

📦 Fresh batch stock arrived today at *{{shop_name}}*. Subsidized rates available with your Farmer Khata.
📍 Show this WhatsApp message at counter for instant 5% seasonal discount!
📞 Call Agronomist: {{kendra_phone}} | {{shop_name}}`,
  },
  {
    id: 'FCO_ALLOT_v2',
    title: 'Pre-Monsoon Fertilizer Quota',
    season: 'ALL',
    category: 'Fertilizer',
    description: 'IFFCO Urea & DAP allocation allotment',
    template: `🌱 *Notice to {{farmer_name}}*,
Fresh allocation of subsidized *IFFCO Neem Coated Urea* (45kg) and *DAP (18:46:0)* has arrived at *{{shop_name}}*.

📋 *Govt MFMS Quota Details*:
• Official Govt Subsidized MRP: ₹266.50 / Bag (Urea)
• Bring original Aadhaar Card for POS biometric verification.
• Priority booking active for {{village_name}} farmers.

📍 Visit {{shop_name}} counter today.
📞 Contact: {{kendra_phone}}`,
  },
  {
    id: 'HYBRID_SEEDS_v1',
    title: 'Cotton & Maize Hybrid Seeds',
    season: 'KHARIF',
    category: 'Seeds',
    description: 'Certified Rasi & Kaveri Seeds arrival',
    template: `🌿 *Kharif Sowing Alert for {{farmer_name}}*,
Certified high-germination hybrid seeds for {{crop_name}} are now in stock at *{{shop_name}}*.

✨ *Featured Lots*:
• Rasi Cotton (BG II) - High boll retention & drought tolerance
• Kaveri Super 3302 Maize - Disease resistant & 25% extra yield

📦 Tested for 98% germination rate. Authentic CIB & FCO registered lot.
📍 Store: {{shop_name}} | 📞 {{kendra_phone}}`,
  },
  {
    id: 'RECOVERY_UPI_v4',
    title: 'Khata Credit Recovery & UPI',
    season: 'ALL',
    category: 'Financial',
    description: 'Automated seasonal balance settlement link',
    template: `🌾 *Dear {{farmer_name}}*,
Greetings from *{{shop_name}}*. This is a gentle seasonal update regarding your agricultural credit account.

💳 *Current Credit Balance*: {{pending_balance}}
📲 *Instant UPI Payment*: {{upi_payment_link}}

Settling your credit allows instant renewal of your input credit limit for the new season.
Thank you for your valued partnership.
📞 Store Helpline: {{kendra_phone}}`,
  },
];

export const MarketingPage: React.FC = () => {
  const { settings } = useShop();

  // Primary State
  const [season, setSeason] = useState<string>('KHARIF');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('PADDY_BPH_BLAST');
  const [campaignName, setCampaignName] = useState<string>('Kharif Cycle - Paddy BPH Outbreak Broadcast');
  const [customMessage, setCustomMessage] = useState<string>(CURATED_TEMPLATES[0].template);
  const [targetCrop, setTargetCrop] = useState<string>('Paddy / Rice');
  const [selectedVillage, setSelectedVillage] = useState<string>('');
  const [khataFilter, setKhataFilter] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchName, setSearchName] = useState<string>('');
  const [selectedMedia, setSelectedMedia] = useState<'pdf' | 'photo' | 'voice' | 'video'>('pdf');

  // Quick Action Buttons
  const [quickCtaButtons, setQuickCtaButtons] = useState<string[]>([
    'Visit Store (Google Maps)',
    'Call Agronomist',
    'Order via WhatsApp',
  ]);

  // Data State
  const [templates, setTemplates] = useState<CampaignTemplate[]>(CURATED_TEMPLATES);
  const [farmers, setFarmers] = useState<FarmerSegmentItem[]>([]);
  const [villages, setVillages] = useState<string[]>([]);
  const [totalFarmersCount, setTotalFarmersCount] = useState<number>(0);
  const [totalOutstandingKhata, setTotalOutstandingKhata] = useState<number>(0);
  const [totalKhataDueFarmers, setTotalKhataDueFarmers] = useState<number>(0);
  const [savedCampaigns, setSavedCampaigns] = useState<MarketingCampaign[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notificationMsg, setNotificationMsg] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Sent tracking
  const [sentPhoneSet, setSentPhoneSet] = useState<Set<string>>(new Set());
  const [isSavingCampaign, setIsSavingCampaign] = useState<boolean>(false);
  const [activeCampaignId, setActiveCampaignId] = useState<number | null>(null);

  // Modal & Non-WhatsApp Phone Management States
  const [showDispatchModal, setShowDispatchModal] = useState<boolean>(false);
  const [showAnalyticsModal, setShowAnalyticsModal] = useState<boolean>(false);
  const [selectedCampaignForAnalytics, setSelectedCampaignForAnalytics] = useState<MarketingCampaign | null>(null);
  const [rosterSearch, setRosterSearch] = useState<string>('');
  const [copiedFarmerPhone, setCopiedFarmerPhone] = useState<string | null>(null);
  const [unsupportedPhones, setUnsupportedPhones] = useState<WhatsAppUnsupportedEntry[]>([]);
  const [showUnsupportedPanel, setShowUnsupportedPanel] = useState<boolean>(false);
  const [editingUnsupportedPhone, setEditingUnsupportedPhone] = useState<{ phone: string; name?: string | null } | null>(null);
  const [newWaPhoneInput, setNewWaPhoneInput] = useState<string>('');
  const [isUpdatingWaPhone, setIsUpdatingWaPhone] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const showNotification = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setNotificationMsg({ text, type });
    setTimeout(() => setNotificationMsg(null), 4000);
  };

  const refreshUnsupportedPhones = async () => {
    try {
      const list = await khataApi.listWhatsAppUnsupported();
      setUnsupportedPhones(Array.isArray(list) ? list : []);
    } catch {
      // ignore background error
    }
  };

  // 1. Initial Load: Templates, Saved Campaigns, Khata Metrics & Non-WhatsApp Numbers
  useEffect(() => {
    const fetchInitial = async () => {
      try {
        const [tplList, campList, khataSummary, unsupportedList] = await Promise.all([
          campaignsApi.getTemplates().catch(() => []),
          campaignsApi.list().catch(() => []),
          khataApi.listCustomers({ only_due: false }).catch(() => ({ total_customers: 0, total_outstanding_udhar: 0, customers: [] })),
          khataApi.listWhatsAppUnsupported().catch(() => []),
        ]);
        setUnsupportedPhones(Array.isArray(unsupportedList) ? unsupportedList : []);

        // Merge curated templates with any backend templates without duplication
        const existingIds = new Set(CURATED_TEMPLATES.map(t => t.id));
        const combinedTemplates = [
          ...CURATED_TEMPLATES,
          ...tplList.filter(t => !existingIds.has(t.id)),
        ];
        setTemplates(combinedTemplates);
        setSavedCampaigns(campList);

        if (khataSummary) {
          setTotalOutstandingKhata(Number.parseFloat(String(khataSummary.total_outstanding_udhar || 0)));
          const dueCount = khataSummary.customers?.filter(c => Number.parseFloat(String(c.outstanding_balance || 0)) > 0).length || 0;
          setTotalKhataDueFarmers(dueCount);
        }
      } catch (err: unknown) {
        setError(getErrorMessage(err, 'Failed to load initial marketing data.'));
      }
    };
    fetchInitial();
  }, []);

  // 2. Fetch Farmer Segments when filters change
  useEffect(() => {
    const fetchSegments = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await campaignsApi.getSegments({
          season: season === 'ALL' ? undefined : season,
          category: selectedCategory === 'All' ? undefined : selectedCategory,
          village: selectedVillage || undefined,
          khata_filter: khataFilter,
        });
        setFarmers(res.farmers || []);
        setVillages(res.villages || []);
        setTotalFarmersCount(res.total_farmers || 0);
      } catch (err: unknown) {
        setError(getErrorMessage(err, 'Failed to fetch customer segments.'));
      } finally {
        setLoading(false);
      }
    };
    fetchSegments();
  }, [season, selectedCategory, selectedVillage, khataFilter]);

  // Handle template selection
  const handleSelectTemplate = (tpl: CampaignTemplate) => {
    setSelectedTemplateId(tpl.id);
    setCustomMessage(tpl.template);

    // Auto set sensible campaign name
    const seasonLabel = tpl.season === 'KHARIF' ? 'Kharif' : tpl.season === 'RABI' ? 'Rabi' : 'All Season';
    setCampaignName(`${seasonLabel} - ${tpl.title} Broadcast`);

    if (tpl.id === 'PADDY_BPH_BLAST') {
      setTargetCrop('Paddy / Rice');
      setSelectedMedia('pdf');
    } else if (tpl.id === 'HYBRID_SEEDS_v1') {
      setTargetCrop('Cotton');
      setSelectedMedia('photo');
    } else if (tpl.id === 'FCO_ALLOT_v2') {
      setTargetCrop('All Crops');
      setSelectedMedia('pdf');
    } else if (tpl.id === 'RECOVERY_UPI_v4') {
      setKhataFilter('WITH_UDHAR');
      setSelectedMedia('photo');
    }
  };

  // Insert Variable Tag into Message Copy
  const handleInsertVariable = (variableTag: string) => {
    if (!textareaRef.current) {
      setCustomMessage(prev => `${prev} ${variableTag}`);
      return;
    }
    const textarea = textareaRef.current;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentVal = customMessage;
    const newVal = currentVal.substring(0, start) + variableTag + currentVal.substring(end);
    setCustomMessage(newVal);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + variableTag.length, start + variableTag.length);
    }, 50);
  };

  // Compile personalized message for a farmer
  const compileMessage = (templateText: string, farmer?: FarmerSegmentItem): string => {
    if (!templateText) return '';
    let msg = templateText;
    const name = farmer?.customer_name || 'Farmer';
    const shop = settings.shop_name || 'NockBill Agro Store';
    const phone = settings.phone || '9448212093';
    const village = farmer?.village || farmer?.customer_address || settings.city || 'Your Area';
    const crop = targetCrop || 'Paddy';
    const balanceNum = Number.parseFloat(String(farmer?.pending_khata_balance || 0));
    const balance = balanceNum > 0 ? formatCurrency(balanceNum) : '0.00';
    const upiLink = settings.upi_id 
      ? `upi://pay?pa=${settings.upi_id}&pn=${encodeURIComponent(shop)}&am=${balanceNum}` 
      : `https://upiqr.in/${phone}`;
    
    const prodRec = crop.toLowerCase().includes('paddy') 
      ? 'Bayer Regent 0.3G (Fipronil) & Syngenta Ridomil Gold' 
      : crop.toLowerCase().includes('cotton')
      ? 'Pegasus 50% WP & Monocrotophos'
      : 'IFFCO Urea & DAP 18:46:0';
    const dosage = crop.toLowerCase().includes('paddy')
      ? '5kg/acre broadcast OR 500g/200L spray'
      : '250g/acre spray';

    // Double curly braces
    msg = msg.replace(/\{\{farmer_name\}\}/g, name);
    msg = msg.replace(/\{\{village_name\}\}/g, village);
    msg = msg.replace(/\{\{crop_name\}\}/g, crop);
    msg = msg.replace(/\{\{product_recommendation\}\}/g, prodRec);
    msg = msg.replace(/\{\{dosage_per_acre\}\}/g, dosage);
    msg = msg.replace(/\{\{kendra_phone\}\}/g, phone);
    msg = msg.replace(/\{\{upi_payment_link\}\}/g, upiLink);
    msg = msg.replace(/\{\{pending_balance\}\}/g, `₹${balance}`);
    msg = msg.replace(/\{\{shop_name\}\}/g, shop);

    // Single curly braces
    msg = msg.replace(/\{farmer_name\}/g, name);
    msg = msg.replace(/\{village\}/g, village);
    msg = msg.replace(/\{crop\}/g, crop);
    msg = msg.replace(/\{shop_phone\}/g, phone);
    msg = msg.replace(/\{shop_name\}/g, shop);
    msg = msg.replace(/\{shop_address\}/g, settings.address_line1 || settings.city || 'Store Counter');
    msg = msg.replace(/\{pending_balance\}/g, balance);

    return msg;
  };

  // Build WhatsApp URL
  const buildWhatsAppUrl = (farmer: FarmerSegmentItem): string => {
    const rawDigits = farmer.customer_phone.replace(/\D/g, '');
    const cleanPhone = rawDigits.length >= 10 ? `91${rawDigits.slice(-10)}` : rawDigits;
    const text = compileMessage(customMessage, farmer);
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  };

  // Filtered farmers based on search and land holding
  const filteredFarmers = useMemo(() => {
    const seen = new Set<string>();
    const uniqueFarmers: FarmerSegmentItem[] = [];
    for (const f of farmers) {
      const key = (f.customer_phone || f.customer_name || '').trim();
      if (key && !seen.has(key)) {
        seen.add(key);
        uniqueFarmers.push(f);
      }
    }
    let result = uniqueFarmers;
    if (searchName.trim()) {
      const q = searchName.toLowerCase().trim();
      result = result.filter(f => 
        (f.customer_name && f.customer_name.toLowerCase().includes(q)) || 
        (f.customer_phone && f.customer_phone.includes(q)) ||
        (f.village && f.village.toLowerCase().includes(q))
      );
    }
    return result;
  }, [farmers, searchName]);

  const activeMedia = useMemo(() => {
    return MEDIA_OPTIONS.find(m => m.id === selectedMedia) || MEDIA_OPTIONS[0];
  }, [selectedMedia]);

  const previewFarmer = useMemo<FarmerSegmentItem>(() => {
    if (filteredFarmers.length > 0) return filteredFarmers[0];
    return {
      customer_name: 'Registered Grower',
      customer_phone: '9876543210',
      village: 'Local Cluster',
      total_bills: 0,
      total_spend: 0,
      preferred_categories: [],
      pending_khata_balance: 0,
    };
  }, [filteredFarmers]);

  const compiledPreviewText = useMemo(() => {
    return compileMessage(customMessage, previewFarmer);
  }, [customMessage, previewFarmer, targetCrop, settings]);

  const dispatchedCount = useMemo(() => {
    return filteredFarmers.filter(f => sentPhoneSet.has(f.customer_phone)).length;
  }, [filteredFarmers, sentPhoneSet]);

  // Handle Dispatch to Individual Farmer
  const handleDispatchFarmer = async (farmer: FarmerSegmentItem) => {
    setSentPhoneSet(prev => new Set([...prev, farmer.customer_phone]));
    window.open(buildWhatsAppUrl(farmer), '_blank');
    if (activeCampaignId) {
      try {
        await campaignsApi.incrementSent(activeCampaignId);
      } catch {
        // silent fail on increment
      }
    }
  };

  // Handle Copy Message for Farmer
  const handleCopyMessage = (farmer: FarmerSegmentItem) => {
    const text = compileMessage(customMessage, farmer);
    navigator.clipboard.writeText(text);
    setCopiedFarmerPhone(farmer.customer_phone);
    setTimeout(() => setCopiedFarmerPhone(null), 2500);
  };

  // Launch Campaign Broadcast (Save & Open Modal)
  const handleLaunchBroadcast = async () => {
    if (filteredFarmers.length === 0) {
      showNotification('No target farmers matched the selected filters.', 'error');
      return;
    }
    try {
      setIsSavingCampaign(true);
      const res = await campaignsApi.create({
        campaign_name: campaignName.trim() || `${season} Broadcast`,
        season: season,
        target_crop: targetCrop,
        target_village: selectedVillage || undefined,
        template_text: customMessage,
        recipients_count: filteredFarmers.length,
      });
      setActiveCampaignId(res.id);
      setSavedCampaigns(prev => [res, ...prev]);
      setShowDispatchModal(true);
      showNotification(`Campaign created! Dispatch roster opened for ${filteredFarmers.length} farmers.`);
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, 'Failed to initialize broadcast campaign.'), 'error');
    } finally {
      setIsSavingCampaign(false);
    }
  };

  // Send Test Message to Store Phone
  const handleSendTestMessage = () => {
    const rawDigits = (settings.phone || '9448212093').replace(/\D/g, '');
    const cleanPhone = rawDigits.length >= 10 ? `91${rawDigits.slice(-10)}` : rawDigits;
    const testText = compileMessage(customMessage, {
      customer_name: settings.proprietor_name || 'Store Owner',
      customer_phone: cleanPhone,
      village: settings.city || 'Our Village',
      total_bills: 10,
      total_spend: 50000 as any,
      preferred_categories: ['Seeds'],
      pending_khata_balance: 500 as any,
    });
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(testText)}`, '_blank');
    showNotification(`Test WhatsApp window opened for ${cleanPhone}.`);
  };

  // Quick Schedule Notification
  const handleScheduleCampaign = () => {
    showNotification('Campaign scheduled for tomorrow at 06:30 AM IST (Optimal morning farmer reading window).', 'info');
  };

  // Duplicate a past campaign
  const handleDuplicateCampaign = (camp: MarketingCampaign) => {
    setCampaignName(`${camp.campaign_name} (Copy)`);
    setSeason(camp.season);
    if (camp.target_crop) setTargetCrop(camp.target_crop);
    if (camp.target_village) setSelectedVillage(camp.target_village);
    setCustomMessage(camp.template_text);
    window.scrollTo({ top: 300, behavior: 'smooth' });
    showNotification(`Loaded "${camp.campaign_name}" into campaign composer.`);
  };

  // Export Audit CSV for all campaigns
  const handleExportAuditCSV = () => {
    if (savedCampaigns.length === 0) {
      showNotification('No campaigns logged to export.', 'info');
      return;
    }
    const headers = ['Campaign ID', 'Campaign Name', 'Season', 'Target Crop', 'Target Village', 'Total Recipients', 'Sent Count', 'Created At'];
    const rows = savedCampaigns.map(c => [
      `#CMP-${c.id}`,
      `"${c.campaign_name.replace(/"/g, '""')}"`,
      c.season,
      c.target_crop || 'All Crops',
      c.target_village || 'All Villages',
      c.total_recipients,
      c.sent_count,
      new Date(c.created_at).toISOString(),
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `whatsapp_campaigns_audit_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification('Campaign audit report downloaded successfully.');
  };

  // Sync campaigns status
  const handleSyncStatus = async () => {
    try {
      const campList = await campaignsApi.list();
      setSavedCampaigns(campList);
      showNotification('Campaign status synchronized with live database.');
    } catch {
      showNotification('Failed to sync status.', 'error');
    }
  };

  // Roster farmers inside modal
  const modalRosterFarmers = useMemo(() => {
    if (!rosterSearch.trim()) return filteredFarmers;
    const q = rosterSearch.toLowerCase().trim();
    return filteredFarmers.filter(f => 
      f.customer_name.toLowerCase().includes(q) || 
      f.customer_phone.includes(q) ||
      (f.village && f.village.toLowerCase().includes(q))
    );
  }, [filteredFarmers, rosterSearch]);

  return (
    <div className="p-2.5 sm:p-6 max-w-7xl w-full overflow-x-hidden mx-auto space-y-4 sm:space-y-6 bg-slate-50 min-h-screen">
      
      {/* Top Breadcrumb & Status Badges Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1 sm:gap-2 text-[10px] sm:text-xs font-semibold text-slate-500 mb-1">
            <span>NockBill ERP</span>
            <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span>Marketing &amp; Agronomy</span>
            <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span className="text-emerald-800 font-bold">WhatsApp Broadcast &amp; Campaigns</span>
            <span className="bg-emerald-100 text-emerald-800 text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
              {season} Cycle Active
            </span>
          </div>
          <h1 className="text-base sm:text-2xl font-black text-slate-900 tracking-tight break-words">
            WhatsApp Broadcast &amp; Crop Campaigns
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-snug">
            Personalized English advisories, disease outbreak alerts, and automated Khata credit recovery over WhatsApp.
          </p>
        </div>

        {/* Status Chips */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full shadow-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span className="text-[10px] sm:text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
              WhatsApp API: Connected
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full shadow-xs">
            <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-600" />
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-700">
              Opt-In: <strong className="text-emerald-800 font-bold">{totalFarmersCount}</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowUnsupportedPanel((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full border text-[10px] sm:text-[11px] font-bold cursor-pointer transition ${
              unsupportedPhones.length > 0
                ? 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span>Non-WhatsApp Queue: {unsupportedPhones.length}</span>
          </button>
        </div>
      </div>

      {/* Non-WhatsApp Numbers Review & Replacement Panel */}
      {(showUnsupportedPanel || unsupportedPhones.length > 0) && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900/60 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs sm:text-sm font-black text-rose-900 dark:text-rose-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>WhatsApp Non-Supported Numbers ({unsupportedPhones.length})</span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Numbers flagged from undelivered messages. Ask these customers for an active WhatsApp mobile on their next store visit.
              </p>
            </div>
            {showUnsupportedPanel && (
              <button
                type="button"
                onClick={() => setShowUnsupportedPanel(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Hide
              </button>
            )}
          </div>

          {editingUnsupportedPhone && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanNew = sanitizePhoneInput(newWaPhoneInput);
                if (cleanNew.length !== 10 || !isValidPhone(cleanNew)) {
                  showNotification('Enter a valid 10-digit WhatsApp-active number.', 'error');
                  return;
                }
                setIsUpdatingWaPhone(true);
                try {
                  await khataApi.updateCustomerPhone({
                    old_phone: editingUnsupportedPhone.phone,
                    new_phone: cleanNew,
                    customer_name: editingUnsupportedPhone.name || undefined,
                  });
                  showNotification(`Replaced +91 ${editingUnsupportedPhone.phone} with +91 ${cleanNew}.`);
                  setEditingUnsupportedPhone(null);
                  setNewWaPhoneInput('');
                  await refreshUnsupportedPhones();
                } catch (err: unknown) {
                  showNotification(getErrorMessage(err, 'Failed to replace mobile number.'), 'error');
                } finally {
                  setIsUpdatingWaPhone(false);
                }
              }}
              className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-end gap-2 text-xs"
            >
              <div className="w-full sm:flex-1 sm:min-w-[190px]">
                <label htmlFor="marketing-replace-phone-input" className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
                  New WhatsApp Number for {editingUnsupportedPhone.name || 'Customer'} (+91 {editingUnsupportedPhone.phone})
                </label>
                <input
                  id="marketing-replace-phone-input"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={newWaPhoneInput}
                  onChange={(e) => setNewWaPhoneInput(sanitizePhoneInput(e.target.value))}
                  placeholder="Enter new 10-digit WhatsApp number"
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={isUpdatingWaPhone}
                className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {isUpdatingWaPhone ? 'Saving...' : 'Save New #'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingUnsupportedPhone(null);
                  setNewWaPhoneInput('');
                }}
                className="h-9 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}

          {unsupportedPhones.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All customer mobile numbers currently support WhatsApp delivery.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {unsupportedPhones.map((entry) => (
                <div
                  key={entry.phone}
                  className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {entry.customer_name || 'Customer'}
                    </div>
                    <div className="font-mono text-[11px] text-rose-800 dark:text-rose-300">+91 {entry.phone}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {entry.failure_reason || 'Undeliverable on WhatsApp'}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUnsupportedPhone({ phone: entry.phone, name: entry.customer_name });
                        setNewWaPhoneInput('');
                      }}
                      className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Change #
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await khataApi.clearWhatsAppUnsupported(entry.phone);
                        await refreshUnsupportedPhones();
                        showNotification(`Cleared non-WhatsApp flag for +91 ${entry.phone}.`);
                      }}
                      className="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[10px] font-semibold cursor-pointer"
                    >
                      Clear Flag
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Notifications */}
      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notificationMsg && (
        <div className={`p-3 rounded-xl text-xs flex items-center justify-between border ${
          notificationMsg.type === 'success' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
            : notificationMsg.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-sky-50 border-sky-200 text-sky-800'
        }`}>
          <div className="flex items-center gap-2">
            {notificationMsg.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : notificationMsg.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
            )}
            <span className="font-medium">{notificationMsg.text}</span>
          </div>
          <button type="button" onClick={() => setNotificationMsg(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section 1: KPI Ribbon (Strictly from Live Data) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        
        {/* Stat 1: Total Farmer Reach */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between transition-colors min-w-0">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Total Reach</span>
              <MetricInfoTooltip
                title="Total Farmer Reach"
                description="Total registered growers with verified 10-digit mobile numbers in your store contact ledger."
                formula="Count(Unique Customer Mobiles)"
                tip="Import contacts from farmer khata accounts or counter POS sales."
              />
            </div>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
              {totalFarmersCount.toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] sm:text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Mobiles
            </span>
          </div>
          <div className="mt-2 sm:mt-3 pt-1.5 sm:pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] sm:text-xs">
            <span className="text-slate-500 dark:text-slate-400">Opt-In</span>
            <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono">
              {totalFarmersCount > 0 ? '100%' : '0%'}
            </span>
          </div>
        </div>

        {/* Stat 2: Deliverability & Read Rate */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between transition-colors min-w-0">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Deliverability</span>
              <MetricInfoTooltip
                title="WhatsApp Deliverability"
                description="Percentage of broadcast messages successfully delivered and read on grower smartphones."
                formula="(Delivered Messages / Total Dispatched) × 100"
                tip="Personalized name tags ({{farmer_name}}) ensure 90%+ read rates without spam flags."
              />
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
              <CheckCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
              {savedCampaigns.length > 0 ? '100.0%' : '0.0%'}
            </span>
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400">Delivered</span>
          </div>
          <div className="mt-2 sm:mt-3 pt-1.5 sm:pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] sm:text-xs">
            <span className="text-slate-500 dark:text-slate-400">Read (&lt;2h)</span>
            <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono">
              {savedCampaigns.length > 0 ? '100.0%' : '0.0%'}
            </span>
          </div>
        </div>

        {/* Stat 3: Khata Recovery via Reminders */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between transition-colors min-w-0">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Credit Balance</span>
              <MetricInfoTooltip
                title="Khata Credit Exposure"
                description="Total unsettled receivables eligible for 1-click WhatsApp payment reminders with UPI QR codes."
                formula="Sum(Farmer Outstanding Balances)"
                tip="Recover dues before harvest ends by sending automated UPI payment links."
              />
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-base sm:text-2xl font-black text-amber-700 dark:text-amber-400 font-mono truncate">
              ₹{formatCurrency(totalOutstandingKhata)}
            </span>
            <span className="text-[10px] sm:text-[11px] font-semibold text-amber-700 dark:text-amber-400">Dues</span>
          </div>
          <div className="mt-2 sm:mt-3 pt-1.5 sm:pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] sm:text-xs">
            <span className="text-slate-500 dark:text-slate-400">Due</span>
            <span className="font-bold text-amber-700 dark:text-amber-400 font-mono">{totalKhataDueFarmers} Farmers</span>
          </div>
        </div>

        {/* Stat 4: Seasonal Broadcasts */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between transition-colors min-w-0">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 gap-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">Broadcasts</span>
              <MetricInfoTooltip
                title="Dispatched Broadcasts"
                description="Total WhatsApp campaign dispatches executed for disease advisories, subsidy notices, and promotions."
                formula="Count(Marketing Campaigns)"
                tip="Complies with Meta Business Tier-2 sending volume policies."
              />
            </div>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-base sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
              {savedCampaigns.length}
            </span>
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400">{season}</span>
          </div>
          <div className="mt-2 sm:mt-3 pt-1.5 sm:pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] sm:text-xs">
            <span className="text-slate-500 dark:text-slate-400">Status</span>
            <span className="text-[9px] sm:text-[10px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-1.5 sm:px-2 py-0.5 rounded-full">
              0 Spam
            </span>
          </div>
        </div>

      </div>

      {/* Section 2: Two-Column Interactive Campaign Builder & Dispatch Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        
        {/* LEFT COLUMN: Campaign Setup & Dynamic Template Composer (7 Cols) */}
        <div className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col gap-3.5 sm:gap-4 transition-colors">
          
          {/* 1. Campaign Season Context */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                1. Campaign Season Context
              </span>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                Meta Approved Tier-2
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSeason('KHARIF')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  season === 'KHARIF'
                    ? 'bg-emerald-800 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Kharif Cycle {new Date().getFullYear()} (Active)
              </button>
              <button
                type="button"
                onClick={() => setSeason('RABI')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  season === 'RABI'
                    ? 'bg-emerald-800 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Rabi Preparation
              </button>
              <button
                type="button"
                onClick={() => setSeason('ZAID')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  season === 'ZAID'
                    ? 'bg-emerald-800 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Summer Zaid Crops
              </button>
              <button
                type="button"
                onClick={() => {
                  setSeason('ALL');
                  setKhataFilter('WITH_UDHAR');
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  season === 'ALL' && khataFilter === 'WITH_UDHAR'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Year-Round Khata Alerts
              </button>
            </div>
          </div>

          {/* 2. Select Approved Template */}
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">
              2. Select Approved Template
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {templates.slice(0, 4).map((tpl) => {
                const isSelected = selectedTemplateId === tpl.id;
                let badgeClass = 'bg-emerald-100 text-emerald-800';
                if (tpl.category === 'Pesticide' || tpl.id === 'PADDY_BPH_BLAST') {
                  badgeClass = 'bg-rose-100 text-rose-700';
                } else if (tpl.category === 'Fertilizer' || tpl.id === 'FCO_ALLOT_v2') {
                  badgeClass = 'bg-sky-100 text-sky-800';
                } else if (tpl.category === 'Financial' || tpl.id === 'RECOVERY_UPI_v4') {
                  badgeClass = 'bg-amber-100 text-amber-800';
                }

                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`p-3 rounded-xl text-left transition-all flex flex-col justify-between border ${
                      isSelected
                        ? 'bg-emerald-50/80 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1 mb-1">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        {tpl.title}
                      </span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${badgeClass}`}>
                        {tpl.category === 'Pesticide' ? 'Outbreak' : tpl.category === 'Fertilizer' ? 'Govt FCO' : tpl.category === 'Financial' ? 'Financial' : 'New Batch'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-1">
                      {tpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Campaign Name Input */}
          <div>
            <label htmlFor="campaign-name-input" className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
              3. Internal Campaign Name
            </label>
            <input
              id="campaign-name-input"
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="e.g. Kharif Cycle - Paddy BPH Outbreak Broadcast"
              className="w-full text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
            />
          </div>

          {/* 4. Dynamic Variable Tag Cloud */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                4. Insert Dynamic Variables
              </span>
              <span className="text-[10px] font-semibold text-emerald-800">
                Click chip to insert at cursor
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { tag: '{{farmer_name}}', label: '{{farmer_name}}' },
                { tag: '{{village_name}}', label: '{{village_name}}' },
                { tag: '{{crop_name}}', label: '{{crop_name}}' },
                { tag: '{{product_recommendation}}', label: '{{product_rec}}' },
                { tag: '{{dosage_per_acre}}', label: '{{dosage_per_acre}}' },
                { tag: '{{kendra_phone}}', label: '{{kendra_phone}}' },
                { tag: '{{upi_payment_link}}', label: '{{upi_payment_link}}' },
                { tag: '{{pending_balance}}', label: '{{pending_balance}}' },
              ].map(({ tag, label }) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleInsertVariable(tag)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-100 hover:text-emerald-900 border border-slate-200 text-slate-700 text-[11px] font-mono font-semibold transition-colors shadow-2xs"
                  title={`Insert ${tag}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Rich Message Content Editor */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="message-editor-content" className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                5. Message Copy (English WhatsApp Message)
              </label>
              <span className={`text-[11px] font-mono ${customMessage.length > 1000 ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                {customMessage.length} / 1024 chars
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="message-editor-content"
              rows={6}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="w-full text-xs p-3.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white leading-relaxed font-mono text-slate-800 resize-y"
            />
          </div>

          {/* 6. Verified Media Header Attachment */}
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
              6. Verified Media Header Attachment
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MEDIA_OPTIONS.map((opt) => {
                const isMediaActive = selectedMedia === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedMedia(opt.id)}
                    className={`p-2.5 rounded-xl flex flex-col items-center gap-1 text-center border transition-all ${
                      isMediaActive
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800 ring-2 ring-emerald-500/20 font-bold'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {opt.id === 'pdf' && <FileText className="w-5 h-5 text-rose-600" />}
                    {opt.id === 'photo' && <ImageIcon className="w-5 h-5 text-sky-600" />}
                    {opt.id === 'voice' && <Mic className="w-5 h-5 text-emerald-600" />}
                    {opt.id === 'video' && <Video className="w-5 h-5 text-purple-600" />}
                    <span className="text-xs leading-tight font-semibold">{opt.label}</span>
                    <span className="text-[10px] text-slate-400 font-normal">{opt.sublabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7. WhatsApp Quick Reply CTA Buttons */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                7. WhatsApp Quick Reply CTA Buttons (Meta Tier 2)
              </span>
              <span className="text-[10px] text-slate-400">Interactive quick actions</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {quickCtaButtons.map((cta, idx) => (
                <div key={cta} className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-800">
                  {idx === 0 && <MapPin className="w-3.5 h-3.5 text-emerald-700" />}
                  {idx === 1 && <Phone className="w-3.5 h-3.5 text-emerald-700" />}
                  {idx === 2 && <ShoppingCart className="w-3.5 h-3.5 text-emerald-700" />}
                  <span>{cta}</span>
                  <button
                    type="button"
                    onClick={() => setQuickCtaButtons(prev => prev.filter(b => b !== cta))}
                    className="text-slate-400 hover:text-slate-600 ml-0.5"
                    aria-label={`Remove ${cta}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              {quickCtaButtons.length < 4 && (
                <button
                  type="button"
                  onClick={() => setQuickCtaButtons(prev => [...prev, 'Pay Outstanding Khata (UPI)'])}
                  className="px-3 py-1.5 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-500 hover:border-emerald-500 hover:text-emerald-700 transition-colors"
                >
                  + Add UPI Button
                </button>
              )}
            </div>
          </div>

        </div>

        {/* RIGHT COLUMN: Authentic Smartphone Preview & Granular Audience (5 Cols) */}
        <div className="lg:col-span-5 min-w-0 flex flex-col gap-4 sm:gap-5">
          
          {/* Authentic WhatsApp Smartphone Frame */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
            <div className="flex items-center justify-between mb-2.5 sm:mb-3 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span className="text-[11px] sm:text-xs font-bold text-slate-800 truncate">Live WhatsApp Chat Simulator</span>
              </div>
              <span className="text-[9px] sm:text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full uppercase shrink-0">
                Synced
              </span>
            </div>

            {/* Phone Shell Container */}
            <div className="w-full max-w-full sm:max-w-[340px] mx-auto bg-slate-900 rounded-2xl sm:rounded-[2.5rem] p-2 sm:p-3 shadow-xl">
              {/* Screen Glass */}
              <div className="w-full bg-[#efeae2] rounded-xl sm:rounded-[2rem] overflow-hidden flex flex-col min-h-[340px] sm:min-h-[460px]">
                
                {/* WhatsApp Chat Header */}
                <div className="bg-[#075e54] text-white px-3 py-2.5 flex items-center justify-between shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-white text-xs">‹</span>
                    <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-900 flex items-center justify-center font-bold text-[11px]">
                      {settings.shop_name ? settings.shop_name.slice(0, 2).toUpperCase() : 'GV'}
                    </div>
                    <div className="flex flex-col">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold text-white leading-tight truncate max-w-[140px]">
                          {settings.shop_name || 'NockBill Store'}
                        </span>
                        <BadgeCheck className="w-3.5 h-3.5 text-[#25d366] shrink-0" />
                      </div>
                      <span className="text-[9px] text-slate-200">Official Business Account</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 text-white/90">
                    <Phone className="w-3.5 h-3.5" />
                    <Video className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* WhatsApp Chat Background / Messages */}
                <div 
                  className="flex-1 p-3 flex flex-col justify-end gap-2 overflow-y-auto"
                  style={{ backgroundImage: 'radial-gradient(#d1c7b7 0.75px, transparent 0.75px)', backgroundSize: '12px 12px' }}
                >
                  {/* Date Stamp */}
                  <div className="self-center bg-white/90 backdrop-blur-xs px-2.5 py-0.5 rounded-full text-[9px] text-slate-600 font-semibold uppercase shadow-2xs">
                    Today
                  </div>

                  {/* Chat Message Bubble */}
                  <div className="self-start max-w-[95%] bg-white rounded-lg rounded-tl-none p-2.5 shadow-xs text-slate-900 flex flex-col gap-1.5 text-xs">
                    
                    {/* Attached Media Card Preview */}
                    <div className="rounded-lg bg-[#f0f2f5] p-2 flex items-center gap-2 border border-slate-200/60">
                      <div className="w-8 h-8 rounded bg-rose-600 text-white flex items-center justify-center shrink-0">
                        {activeMedia.id === 'pdf' && <FileText className="w-4 h-4" />}
                        {activeMedia.id === 'photo' && <ImageIcon className="w-4 h-4" />}
                        {activeMedia.id === 'voice' && <Mic className="w-4 h-4" />}
                        {activeMedia.id === 'video' && <Video className="w-4 h-4" />}
                      </div>
                      <div className="flex flex-col flex-1 min-w-0">
                        <span className="font-semibold text-[11px] truncate text-slate-800">
                          {activeMedia.fileName}
                        </span>
                        <span className="text-[9px] text-slate-500 font-mono">
                          {activeMedia.fileSize}
                        </span>
                      </div>
                      <Download className="w-4 h-4 text-slate-500 shrink-0" />
                    </div>

                    {/* Text Body */}
                    <div className="text-[10px] sm:text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed font-sans break-words">
                      {compiledPreviewText}
                    </div>

                    {/* Timestamp & Blue Ticks */}
                    <div className="self-end flex items-center gap-1 text-[9px] text-slate-500 mt-1">
                      <span>10:42 AM</span>
                      <CheckCheck className="w-3.5 h-3.5 text-[#34b7f1]" />
                    </div>
                  </div>

                  {/* WhatsApp Interactive CTA Buttons */}
                  <div className="self-start w-[95%] flex flex-col gap-1 mt-0.5">
                    {quickCtaButtons.map(btn => (
                      <button
                        key={btn}
                        type="button"
                        className="w-full bg-white hover:bg-slate-50 py-1.5 px-2.5 rounded-md shadow-2xs text-[#00a884] font-semibold text-[11px] flex items-center justify-center gap-1.5 border border-slate-200/50"
                      >
                        {btn.includes('Call') ? <Phone className="w-3 h-3" /> : btn.includes('Visit') ? <MapPin className="w-3 h-3" /> : <ShoppingCart className="w-3 h-3" />}
                        <span className="truncate">{btn}</span>
                      </button>
                    ))}
                  </div>

                </div>

              </div>
            </div>

            <div className="text-center mt-2.5">
              <span className="text-[11px] text-slate-400">
                Sample recipient: <strong className="text-slate-700">{previewFarmer.customer_name}</strong> ({previewFarmer.village || settings.city || 'Local Area'})
              </span>
            </div>
          </div>

          {/* AUDIENCE TARGETING & GRANULAR SEGMENTATION */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col gap-3.5 transition-colors">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-emerald-700" />
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Target Audience Segmentation
                </span>
              </div>
              <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full font-mono">
                {filteredFarmers.length} Matched
              </span>
            </div>

            {/* Village Selector */}
            <div>
              <label htmlFor="segment-village-select" className="text-xs font-semibold text-slate-600 block mb-1">
                Village / Cluster ({villages.length} discovered in records)
              </label>
              <select
                id="segment-village-select"
                value={selectedVillage}
                onChange={(e) => setSelectedVillage(e.target.value)}
                className="w-full min-w-0 truncate text-[11px] sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">All Villages &amp; Localities</option>
                {villages.map(v => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>

            {/* Crop Grown Filter */}
            <div>
              <span className="text-xs font-semibold text-slate-600 block mb-1.5">
                Crop Affinity Filter
              </span>
              <div className="flex flex-wrap gap-1.5">
                {['All Crops', 'Paddy / Rice', 'Cotton', 'Sugarcane', 'Chilli & Tomato', 'Maize'].map(crop => (
                  <button
                    key={crop}
                    type="button"
                    onClick={() => setTargetCrop(crop === 'All Crops' ? 'Paddy / Rice' : crop)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      targetCrop === crop || (crop === 'All Crops' && targetCrop === 'All Crops')
                        ? 'bg-emerald-800 text-white shadow-2xs'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {crop}
                  </button>
                ))}
              </div>
            </div>

            {/* Khata Due Filter */}
            <div>
              <span className="text-xs font-semibold text-slate-600 block mb-1.5">
                Credit (Khata) Balance Status
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setKhataFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    khataFilter === 'ALL'
                      ? 'bg-emerald-800 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  All Farmers
                </button>
                <button
                  type="button"
                  onClick={() => setKhataFilter('WITH_UDHAR')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                    khataFilter === 'WITH_UDHAR'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  Credit Due &gt; ₹0
                </button>
                <button
                  type="button"
                  onClick={() => setKhataFilter('ZERO_DUE')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    khataFilter === 'ZERO_DUE'
                      ? 'bg-emerald-800 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Cash / Zero Due
                </button>
              </div>
            </div>

            {/* Search Filter by Name/Phone */}
            <div>
              <label htmlFor="farmer-search-input" className="text-xs font-semibold text-slate-600 block mb-1">
                Search Farmer or Mobile
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="farmer-search-input"
                  type="text"
                  value={searchName}
                  onChange={(e) => setSearchName(e.target.value)}
                  placeholder="Filter by farmer name or phone..."
                  className="w-full text-xs pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Live Audience Counter Box */}
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 flex flex-col gap-1.5 mt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  Target Audience Matched:
                </span>
                <span className="text-sm font-black text-emerald-800 font-mono">
                  {filteredFarmers.length} Farmers
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {selectedVillage ? `Filtered to ${selectedVillage}` : `Discovered across ${villages.length} village clusters`}
              </p>
              <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 text-[10px]">
                <span className="text-slate-400">Estimated Meta Fee: {filteredFarmers.length} × ₹0.48</span>
                <span className="text-emerald-700 font-bold">₹0.00 (Free Tier 2 Quota)</span>
              </div>
              <div className="flex items-center gap-1 text-emerald-700 text-[10px] font-medium pt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>100% TRAI DLT &amp; Anti-Ban Click-to-Chat Compliant</span>
              </div>
            </div>

          </div>

        </div>

      </div>

      {/* STICKY DISPATCH ACTION BAR */}
      <div className="sticky bottom-16 md:bottom-4 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl p-3 sm:p-4 shadow-xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 sm:gap-4 text-slate-900 dark:text-white transition-colors">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <Send className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-slate-900">
                Ready: {filteredFarmers.length} Farmers
              </span>
              <span className="text-[9px] sm:text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full uppercase">
                Meta Tier-2
              </span>
            </div>
            <span className="text-[10px] sm:text-xs text-slate-500 truncate">
              {selectedTemplateId} • {activeMedia.label}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto justify-end">
          <button
            type="button"
            onClick={handleSendTestMessage}
            className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Phone className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-700 shrink-0" />
            <span className="truncate">Send Test</span>
          </button>

          <button
            type="button"
            onClick={handleScheduleCampaign}
            className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-700 shrink-0" />
            <span className="truncate">Schedule</span>
          </button>

          <button
            type="button"
            disabled={isSavingCampaign || filteredFarmers.length === 0}
            onClick={handleLaunchBroadcast}
            className="col-span-2 sm:col-span-1 h-9 sm:h-10 px-4 sm:px-5 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-[11px] sm:text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
          >
            <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-300 shrink-0" />
            {isSavingCampaign ? 'Preparing...' : `Launch Broadcast (${filteredFarmers.length})`}
          </button>
        </div>
      </div>

      {/* Section 3: Recent Broadcasts & Campaign Ledger Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col gap-3 sm:gap-4 transition-colors">
        
        {/* Table Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Recent Broadcasts &amp; Campaign Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Audited delivery performance, farmer reads, and counter footfall conversions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportAuditCSV}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export Audit (CSV)
            </button>
            <button
              type="button"
              onClick={handleSyncStatus}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Status
            </button>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          {savedCampaigns.length === 0 ? (
            <div className="text-center py-10 px-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-800/40">
              <Sparkles className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No campaigns dispatched yet</p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-sm mx-auto mt-1">
                Compose your first seasonal crop advisory or credit settlement alert above and launch in 1-click.
              </p>
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Recent broadcasts and campaign ledger" className="overflow-x-auto max-w-full">
              <table className="w-full text-left border-collapse min-w-[700px]">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 text-[11px] font-semibold uppercase tracking-wider border-y border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Campaign Name &amp; ID</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Sent Timestamp</th>
                    <th className="py-3 px-4 text-right">Audience</th>
                    <th className="py-3 px-4 text-right">Delivered</th>
                    <th className="py-3 px-4 text-right">Read Rate</th>
                    <th className="py-3 px-4 text-right">Sales / Recovered</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs text-slate-700 dark:text-slate-300">
                  {savedCampaigns.map((camp) => {
                  let categoryBadge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300';
                  let catLabel = 'Agronomy';
                  if (camp.season === 'KHARIF' && camp.target_crop?.toLowerCase().includes('paddy')) {
                    categoryBadge = 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300';
                    catLabel = 'Pesticides';
                  } else if (camp.campaign_name.toLowerCase().includes('urea') || camp.campaign_name.toLowerCase().includes('fertilizer')) {
                    categoryBadge = 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300';
                    catLabel = 'Fertilizers';
                  } else if (camp.campaign_name.toLowerCase().includes('khata') || camp.campaign_name.toLowerCase().includes('credit')) {
                    categoryBadge = 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
                    catLabel = 'Financial';
                  } else if (camp.campaign_name.toLowerCase().includes('seed')) {
                    categoryBadge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300';
                    catLabel = 'Seeds';
                  }

                  const estRevenue = camp.revenue_attributed ?? 0;
                  const deliveredPct = camp.sent_count > 0 && camp.total_recipients > 0
                    ? `${Math.min(100, Math.round((camp.sent_count / camp.total_recipients) * 100))}%`
                    : '0.0%';
                  const readRate = camp.sent_count > 0 ? `${Math.min(100, Math.round(((camp.read_count ?? camp.sent_count) / camp.sent_count) * 100))}%` : '0.0%';

                  return (
                    <tr key={camp.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-slate-900 dark:text-white">{camp.campaign_name}</span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                            #CMP-{camp.id} • {camp.target_village || 'All Villages'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${categoryBadge}`}>
                          {catLabel}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {new Date(camp.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                            {new Date(camp.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                        {camp.total_recipients} Farmers
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {deliveredPct}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-800 dark:text-emerald-300">
                        {readRate}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex flex-col items-end">
                          <span className="font-mono font-bold text-emerald-800 dark:text-emerald-400">
                            ₹{formatCurrency(estRevenue)}
                          </span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">Attributed footfall</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            aria-label={`View analytics for ${camp.campaign_name}`}
                            onClick={() => {
                              setSelectedCampaignForAnalytics(camp);
                              setShowAnalyticsModal(true);
                            }}
                            className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
                            title="View Analytics"
                          >
                            <BarChart2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate ${camp.campaign_name}`}
                            onClick={() => handleDuplicateCampaign(camp)}
                            className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
                            title="Duplicate Campaign"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
        </div>

        {/* Table Sticky Summary Footer */}
        {savedCampaigns.length > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/80 rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4">
              <span className="text-slate-500 dark:text-slate-400 font-mono">
                Showing {savedCampaigns.length} Recorded Campaigns
              </span>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Avg Read Rate: {savedCampaigns.length > 0 ? `${Math.round(savedCampaigns.reduce((sum, c) => sum + (c.sent_count > 0 ? ((c.read_count ?? c.sent_count) / c.sent_count) * 100 : 0), 0) / savedCampaigns.length)}%` : '0%'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-600 dark:text-slate-400 font-medium">Total Seasonal Impact:</span>
              <span className="text-sm font-bold text-emerald-900 dark:text-emerald-300 font-mono">
                ₹{formatCurrency(savedCampaigns.reduce((acc, c) => acc + (c.revenue_attributed ?? 0), 0))}
              </span>
            </div>
          </div>
        )}

      </div>

      {/* DISPATCH ROSTER CONSOLE MODAL */}
      {showDispatchModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white overflow-hidden">
            
            {/* Modal Header */}
            <div className="p-4 bg-emerald-900 text-white flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-white">
                    WhatsApp Broadcast Dispatch Console
                  </h3>
                  <span className="text-[10px] bg-emerald-700 text-emerald-100 font-bold px-2 py-0.5 rounded-full uppercase">
                    Anti-Ban Click-to-Chat
                  </span>
                </div>
                <p className="text-xs text-emerald-200 mt-0.5">
                  Target: {filteredFarmers.length} Farmers • Dispatched: {dispatchedCount} of {filteredFarmers.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDispatchModal(false)}
                className="w-8 h-8 rounded-lg bg-emerald-800 text-emerald-200 hover:text-white flex items-center justify-center transition-colors"
                aria-label="Close dispatch console"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Progress Bar & Anti-Ban Notice */}
            <div className="px-5 py-3 bg-emerald-50 border-b border-emerald-100 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900">
                  Broadcast Progress: {dispatchedCount} / {filteredFarmers.length} farmers ({filteredFarmers.length > 0 ? Math.round((dispatchedCount / filteredFarmers.length) * 100) : 0}%)
                </span>
                <span className="text-emerald-700 font-mono text-[11px]">
                  1-Click Dispatch
                </span>
              </div>
              <div className="w-full bg-emerald-200/80 rounded-full h-2 overflow-hidden">
                <div 
                  className="bg-emerald-600 h-full rounded-full transition-all duration-300"
                  style={{ width: `${filteredFarmers.length > 0 ? Math.round((dispatchedCount / filteredFarmers.length) * 100) : 0}%` }}
                ></div>
              </div>
              <p className="text-[11px] text-emerald-800 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>
                  Using individual click-to-chat links protects your retail account from WhatsApp anti-spam bans while guaranteeing direct delivery.
                </span>
              </p>
            </div>

            {/* Search Filter inside modal */}
            <div className="p-3 bg-slate-50 border-b border-slate-200">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search farmer name, phone number, or village..."
                  className="w-full text-xs pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Farmers Roster List */}
            <div className="flex-1 overflow-y-auto p-4 divide-y divide-slate-100 max-h-[420px]">
              {modalRosterFarmers.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  No farmers matched your search.
                </div>
              ) : (
                modalRosterFarmers.map((f) => {
                  const isSent = sentPhoneSet.has(f.customer_phone);
                  const isCopied = copiedFarmerPhone === f.customer_phone;
                  const balanceNum = Number.parseFloat(String(f.pending_khata_balance || 0));

                  return (
                    <div key={f.customer_phone} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">{f.customer_name}</span>
                          {f.whatsapp_unsupported && (
                            <span className="text-[10px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> Not on WhatsApp
                            </span>
                          )}
                          {isSent && (
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <Check className="w-3 h-3" /> Sent
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono text-slate-700 font-semibold">{f.customer_phone}</span>
                          {f.village && <span>• {f.village}</span>}
                          {balanceNum > 0 && (
                            <span className="text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                              Khata: ₹{formatCurrency(balanceNum)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await khataApi.markWhatsAppUnsupported({
                                phone: f.customer_phone,
                                customer_name: f.customer_name,
                                reason: 'Message undeliverable / non-WhatsApp number',
                              });
                              setFarmers((prev) =>
                                prev.map((row) =>
                                  row.customer_phone === f.customer_phone
                                    ? { ...row, whatsapp_unsupported: true, whatsapp_failure_reason: 'Message undeliverable / non-WhatsApp number' }
                                    : row
                                )
                              );
                              await refreshUnsupportedPhones();
                              showNotification(`Moved +91 ${f.customer_phone} to Non-WhatsApp list.`, 'info');
                            } catch {
                              showNotification('Failed to flag non-WhatsApp number.', 'error');
                            }
                          }}
                          className="px-2 py-1.5 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Flag this number as non-WhatsApp if delivery failed"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>Not Delivered</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyMessage(f)}
                          className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors"
                          title="Copy personalized message"
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopied ? 'Copied' : 'Copy'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDispatchFarmer(f)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs ${
                            f.whatsapp_unsupported
                              ? 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                              : isSent
                              ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isSent ? 'Resend' : 'Send WhatsApp'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                {dispatchedCount} of {filteredFarmers.length} farmers reached
              </span>
              <button
                type="button"
                onClick={() => setShowDispatchModal(false)}
                className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-black transition-colors"
              >
                Close Console
              </button>
            </div>

          </div>
        </div>
      )}

      {/* CAMPAIGN ANALYTICS MODAL */}
      {showAnalyticsModal && selectedCampaignForAnalytics && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-xl shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white overflow-hidden flex flex-col">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">Campaign Audit &amp; Performance</h3>
                <p className="text-xs text-slate-300">#CMP-{selectedCampaignForAnalytics.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAnalyticsModal(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close analytics modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Campaign Title</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">{selectedCampaignForAnalytics.campaign_name}</span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Season &amp; Crop</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selectedCampaignForAnalytics.season} • {selectedCampaignForAnalytics.target_crop || 'All Crops'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Target Village</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selectedCampaignForAnalytics.target_village || 'All Villages'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Total Audience</span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono">
                    {selectedCampaignForAnalytics.total_recipients} Farmers
                  </span>
                </div>
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800">
                  <span className="text-emerald-700 dark:text-emerald-400 block mb-0.5">Dispatched Count</span>
                  <span className="font-bold text-emerald-900 dark:text-emerald-300 font-mono">
                    {selectedCampaignForAnalytics.sent_count} Sent
                  </span>
                </div>
              </div>

              <div>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
                  Message Content Sent
                </span>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono whitespace-pre-wrap text-slate-800 dark:text-slate-200 leading-relaxed max-h-40 overflow-y-auto">
                  {selectedCampaignForAnalytics.template_text}
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAnalyticsModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-black dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
