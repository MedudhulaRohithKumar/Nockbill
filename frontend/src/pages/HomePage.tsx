import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  Sprout, 
  ArrowRight, 
  Play, 
  ShieldCheck, 
  ChevronRight, 
  ChevronDown,
  Layers, 
  CheckCircle2, 
  Stethoscope, 
  Bug, 
  Search, 
  X,
  Award, 
  Send, 
  Sparkles, 
  AlertTriangle,
  Check, 
  Zap,
  Cpu,
  Sun,
  Moon
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agriDoctorApi, getErrorMessage } from '../api';
import { PublicAgriQuestionResponse } from '../types';

// ─── PLATFORM FEATURE ITEM CONTRACT ──────────────────────────────────────────
export interface PlatformFeatureItem {
  id: string;
  code: string;
  name: string;
  path: string;
  badge: string;
  badgeColor: string;
  summary: string;
  detail: string;
  gstRate?: string;
  shortcut?: string;
}

// ─── STACKED CARD CONTRACT ───────────────────────────────────────────────────
export interface StackedCard {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  iconName: string;
  themeColor: string;
  accentBorder: string;
  features: PlatformFeatureItem[];
}

export const STACKED_CARDS: StackedCard[] = [
  {
    id: 'card-pos',
    index: '01',
    title: 'Fast Counter POS, Rapid Billing & Sales Returns',
    subtitle: 'High-speed counter checkout built for agricultural and retail input dealers.',
    iconName: 'pos',
    themeColor: 'from-emerald-950 via-emerald-900 to-emerald-950',
    accentBorder: 'border-emerald-500/40',
    features: [
      {
        id: 'dashboard',
        code: 'MOD-01',
        name: 'Executive Live Dashboard',
        path: '/dashboard',
        badge: 'Real-Time Telemetry',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Live daily revenue, gross profit margins, outstanding credit totals, and cashier drawer balances.',
        detail: 'Instant graphical overview of counter footfall, fast-moving fertilizer rankings, and cashier till status updated with zero page refresh.',
      },
      {
        id: 'billing',
        code: 'MOD-02',
        name: 'New Bill (POS) Quick Checkout',
        path: '/billing',
        badge: '3-Sec Billing',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'High-speed keyboard billing with barcode gun scanning, split Cash + UPI payments, and batch auto-allocation.',
        detail: 'Single-keystroke F1 counter checkout. Automatically computes statutory HSN taxes and prints 80mm ESC/POS thermal slips or full A4 GST invoices.',
        shortcut: 'F1 Key',
      },
      {
        id: 'returns',
        code: 'MOD-03',
        name: 'Sales Returns & Credit Vouchers',
        path: '/returns',
        badge: 'Auto-Restock',
        badgeColor: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/60',
        summary: 'Instant original invoice lookup, partial bag returns, inventory auto-restock, and farmer refund notes.',
        detail: 'Enables smooth customer returns of unused seed or fertilizer bags with batch verification, automatically restoring godown stock and adjusting the farmer credit ledger.',
      },
    ],
  },
  {
    id: 'card-khata',
    index: '02',
    title: 'Digital Khata Ledgers, Shift Handover & Statutory Form O',
    subtitle: 'Farmer credit recovery, distributor payables, till balancing, and FCO 1985 compliance.',
    iconName: 'khata',
    themeColor: 'from-slate-950 via-emerald-950 to-slate-900',
    accentBorder: 'border-amber-500/40',
    features: [
      {
        id: 'farmer-khata',
        code: 'MOD-04',
        name: 'Farmer Credit Ledger (Khata)',
        path: '/khata?tab=farmers',
        badge: 'Credit Recovery',
        badgeColor: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/60',
        summary: 'Farmer-wise credit tracking, repayment receipts, and 1-click WhatsApp payment reminders with dynamic UPI QR.',
        detail: 'Eliminates paper credit diaries. Tracks season-long agricultural credit, partial repayments, and dispatches automated payment reminders with direct UPI payment links.',
      },
      {
        id: 'supplier-khata',
        code: 'MOD-05',
        name: 'Supplier Payables Ledger (Khata)',
        path: '/khata?tab=suppliers',
        badge: 'Payables Control',
        badgeColor: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-700/60',
        summary: 'Inward distributor invoices, pending supplier payables, payout logs, and vendor balance reconciliations.',
        detail: 'Records credit days and payment due dates for major fertilizer and agrochemical manufacturing companies, avoiding overdue interest charges.',
      },
      {
        id: 'catalog-clearance',
        code: 'MOD-06',
        name: '1-Click Agri Catalog & Clearance',
        path: '/khata?tab=catalog',
        badge: 'Expiry Watch',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: '500+ pre-seeded fertilizers, seeds, and agrochemicals with automated 90-day expiry clearance alerts.',
        detail: 'Instantly imports verified products with pre-configured HSN codes and GST rates. Automated clearance warnings alert store owners to discount near-expiry batches.',
      },
      {
        id: 'shift-handover',
        code: 'MOD-07',
        name: 'Cashier Shift Handover',
        path: '/khata?tab=handover',
        badge: 'Till Security',
        badgeColor: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
        summary: 'Morning/evening cash drawer reconciliation, denomination counting, and cash handover audit trails.',
        detail: 'Prevents register leakage between shifts. Cashiers log exact physical currency denominations and reconcile with billed cash sales before closing the till.',
      },
      {
        id: 'form-o',
        code: 'MOD-08',
        name: 'Agri Inspector Register (Form O)',
        path: '/khata?tab=compliance',
        badge: 'Statutory FCO',
        badgeColor: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/60',
        summary: 'Fertilizer Control Order (FCO 1985) digital statutory register for Agriculture Officers and inspections.',
        detail: 'Mandatory statutory register capturing manufacturer license numbers, batch numbers, expiry dates, chemical active percentages, and farmer landholding records.',
      },
    ],
  },
  {
    id: 'card-inventory',
    index: '03',
    title: 'Complete 8-Tier Inventory with Regulated GST Slabs',
    subtitle: 'Category-governed GST slabs, FEFO/FIFO batch rotation, and multi-pack stock control.',
    iconName: 'inventory',
    themeColor: 'from-emerald-950 via-slate-900 to-emerald-950',
    accentBorder: 'border-teal-500/40',
    features: [
      {
        id: 'inv-fertilizer',
        code: 'MOD-09',
        name: 'Fertilizer Category',
        path: '/inventory?category=Fertilizer',
        badge: '5% GST Rate',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Urea, DAP, MOP, SSP, NPK complexes, and water-soluble fertilizers with strict batch tracking.',
        detail: 'Category-assigned 5% GST with HSN 3102/3105. Batch-wise tracking of 45kg/50kg bags with FEFO/FIFO rotation.',
        gstRate: '5%',
      },
      {
        id: 'inv-pesticide',
        code: 'MOD-10',
        name: 'Pesticide Category',
        path: '/inventory?category=Pesticide',
        badge: '18% GST Rate',
        badgeColor: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/60',
        summary: 'Insecticides, fungicides, herbicides, and weedicides with technical chemical active tracking.',
        detail: 'Category-assigned 18% GST with HSN 3808. Strict FEFO expiry enforcement under the Insecticides Act 1968.',
        gstRate: '18%',
      },
      {
        id: 'inv-seeds',
        code: 'MOD-11',
        name: 'Seeds Category',
        path: '/inventory?category=Seeds',
        badge: '0% GST (Exempt)',
        badgeColor: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/80 dark:text-teal-300 dark:border-teal-700/60',
        summary: 'Hybrid seeds, certified field crop varieties with lot numbers, purity, and germination validity.',
        detail: 'Zero tax (0% GST) with HSN 1209. FEFO lot-number rotation, germination validity periods, and seed certification registry.',
        gstRate: '0%',
      },
      {
        id: 'inv-micronutrients',
        code: 'MOD-12',
        name: 'Micronutrients Category',
        path: '/inventory?category=Micronutrients',
        badge: '5% GST Rate',
        badgeColor: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/60',
        summary: 'Chelated zinc, boron, ferrous, magnesium, and multi-micronutrient foliar spray formulations.',
        detail: 'Category-assigned 5% GST rate with HSN 3824 and FEFO shelf-life rotation for foliar and basal nutrition.',
        gstRate: '5%',
      },
      {
        id: 'inv-bio-fertilizer',
        code: 'MOD-13',
        name: 'Bio-Fertilizer Category',
        path: '/inventory?category=Bio-Fertilizer',
        badge: '5% GST Rate',
        badgeColor: 'bg-lime-100 text-lime-800 border-lime-200 dark:bg-lime-950/80 dark:text-lime-300 dark:border-lime-700/60',
        summary: 'Rhizobium, Azotobacter, PSB, mycorrhiza, and living organic microbial inoculants.',
        detail: 'Eco-friendly bio-fertilizers with 5% GST rate and strict FEFO shelf-life rotation for live microbial cultures.',
        gstRate: '5%',
      },
      {
        id: 'inv-microgreens',
        code: 'MOD-14',
        name: 'Microgreens Category',
        path: '/inventory?category=Microgreens',
        badge: '5% GST Rate',
        badgeColor: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/80 dark:text-cyan-300 dark:border-cyan-700/60',
        summary: 'Microgreen seed kits, live punnets, growing trays, and harvest-dated specialty greens.',
        detail: 'Category-assigned 5% GST rate with FEFO harvest/lot expiry priority across punnets, trays, packets, and gram packs.',
        gstRate: '5%',
      },
      {
        id: 'inv-organic',
        code: 'MOD-15',
        name: 'Organic Category',
        path: '/inventory?category=Organic',
        badge: '0% GST (Exempt)',
        badgeColor: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950/80 dark:text-green-300 dark:border-green-700/60',
        summary: 'Neem cake, vermicompost, city compost, and organic soil health boosters.',
        detail: 'Zero GST rate on organic compost and soil enrichers with automatic FIFO/FEFO batch allocation.',
        gstRate: '0%',
      },
      {
        id: 'inv-others',
        code: 'MOD-16',
        name: 'Agri Equipment & Others',
        path: '/inventory?category=Others',
        badge: '0% GST (Exempt)',
        badgeColor: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
        summary: 'Knapsack sprayers, battery pumps, safety masks, greenhouse tarpaulins, and irrigation fittings.',
        detail: 'General agri-implements and accessories with 0% GST and strict FIFO inward stock rotation.',
        gstRate: '0%',
      },
    ],
  },
  {
    id: 'card-marketing',
    index: '04',
    title: 'WhatsApp Broadcast Marketing & Customer Growth',
    subtitle: 'Seasonal crop-stage broadcasts, disease alerts, new arrival broadcasts, and payment collections.',
    iconName: 'marketing',
    themeColor: 'from-emerald-950 via-slate-900 to-emerald-950',
    accentBorder: 'border-emerald-400/40',
    features: [
      {
        id: 'campaigns',
        code: 'MOD-16',
        name: 'WhatsApp Broadcast Marketing',
        path: '/campaigns',
        badge: 'Seasonal Growth',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Crop-stage seasonal broadcasts, disease alerts, new arrival broadcasts, and payment collections.',
        detail: 'Segment farmers by crop (Cotton, Paddy, Wheat, Chilli), village, or credit status. Dispatch personalized English advisory and payment reminder templates with one click.',
      },
    ],
  },
  {
    id: 'card-management',
    index: '05',
    title: 'Tiered Price Lists, FIFO Purchases & Executive Analytics',
    subtitle: 'Owner-locked margins, landed purchase costing, GSTR tax exports, and role-based access.',
    iconName: 'management',
    themeColor: 'from-slate-950 via-purple-950 to-slate-900',
    accentBorder: 'border-purple-500/40',
    features: [
      {
        id: 'price-lists',
        code: 'MOD-17',
        name: 'Tiered Price Lists (Owner Locked)',
        path: '/price-lists',
        badge: 'Owner Locked',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: 'Multi-tier pricing rules: Farmer Retail, Cooperative Wholesale, Volume Discounts, and Special Sub-Dealer rates.',
        detail: 'Restricted to store owners. Prevents cashiers from altering negotiated wholesale or retail pricing margins at the counter.',
      },
      {
        id: 'purchases',
        code: 'MOD-18',
        name: 'Inward / Purchases & Landed Costing',
        path: '/purchases',
        badge: 'FIFO Costing',
        badgeColor: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-700/60',
        summary: 'Supplier purchase invoice entry, batch creation, landed cost computation, and inventory auto-update.',
        detail: 'Automated FIFO cost accounting. Records transport freight charges, distributor invoice numbers, and auto-generates scannable product batches.',
      },
      {
        id: 'reports',
        code: 'MOD-19',
        name: 'GST & Financial Reports',
        path: '/reports',
        badge: 'GSTR-1 & 3B',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Official monthly GSTR-1, GSTR-3B tax returns, HSN-wise sales summaries, and P&L balances.',
        detail: 'One-click export of GST-compliant Excel and PDF reports for your chartered accountant. Complete audit trails of all financial entries.',
      },
      {
        id: 'analytics',
        code: 'MOD-20',
        name: 'Live Analytics & Heatmaps',
        path: '/analytics',
        badge: 'Real-Time Telemetry',
        badgeColor: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/60',
        summary: 'Category market share breakdowns, sales velocity curves, and aging credit recovery analytics.',
        detail: 'Visual representation of store performance, top farmer spending cohorts, seasonal demand forecasting, and inventory turnover ratios.',
      },
      {
        id: 'settings',
        code: 'MOD-21',
        name: 'Shop Management & IAM RBAC',
        path: '/settings',
        badge: 'Staff RBAC Access',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: 'Multi-user roles (Owner, Manager, Cashier, Agronomist), invoice template builder, and statutory licenses.',
        detail: 'Granular permissions, custom logo upload, thermal 80mm vs A4 template switcher, and statutory fertilizer, seed, and pesticide license registrations.',
      },
    ],
  },
];

// ─── PUBLIC AGRI DOCTOR ADVISORY KNOWLEDGE BASE ───────────────────────────────
export interface PublicAdvisory {
  crop: string;
  pest: string;
  scientificName: string;
  category: string;
  symptoms: string;
  molecule: string;
  dosagePump: string;
  dosageAcre: string;
  applicationNotes: string;
}

export const PUBLIC_ADVISORIES: PublicAdvisory[] = [
  {
    crop: 'Cotton',
    pest: 'Pink Bollworm',
    scientificName: 'Pectinophora gossypiella',
    category: 'Insect Pest',
    symptoms: 'Rosetted flowers, small bore holes on green bolls with brown frass, premature boll drop and stained lint.',
    molecule: 'Emamectin Benzoate 5% SG',
    dosagePump: '8 - 10 g / 15L pump',
    dosageAcre: '88 - 100 g / acre',
    applicationNotes: 'Spray in late afternoon when moth activity begins. Ensure complete coverage of developing squares and bolls.',
  },
  {
    crop: 'Cotton',
    pest: 'Whitefly & Leaf Hopper',
    scientificName: 'Bemisia tabaci / Amrasca biguttula',
    category: 'Sucking Pest',
    symptoms: 'Downward curling and yellowing of leaves, sticky honeydew secretion with sooty mold growth.',
    molecule: 'Diafenthiuron 50% WP / Acetamiprid 20% SP',
    dosagePump: '20 g / 15L pump',
    dosageAcre: '200 - 250 g / acre',
    applicationNotes: 'Target the undersides of leaves where nymphs cluster. Rotate with insect growth regulators to prevent resistance.',
  },
  {
    crop: 'Paddy',
    pest: 'Rice Blast',
    scientificName: 'Magnaporthe oryzae',
    category: 'Fungal Disease',
    symptoms: 'Spindle-shaped elliptical lesions with reddish-brown margins and ash-grey centres on leaves and neck choking.',
    molecule: 'Tricyclazole 75% WP',
    dosagePump: '15 - 18 g / 15L pump',
    dosageAcre: '120 - 150 g / acre',
    applicationNotes: 'Apply preventatively at boot leaf stage or upon first appearance of leaf spots. Avoid excessive nitrogen fertilizer.',
  },
  {
    crop: 'Paddy',
    pest: 'Brown Planthopper (BPH)',
    scientificName: 'Nilaparvata lugens',
    category: 'Insect Pest',
    symptoms: 'Circular patches of drying plants turning yellow-brown (hopper burn) at the base of the paddy tillers.',
    molecule: 'Pymetrozine 50% WDG / Dinotefuran 20% SG',
    dosagePump: '12 - 15 g / 15L pump',
    dosageAcre: '100 - 120 g / acre',
    applicationNotes: 'Drain excess standing field water before spraying. Direct the nozzle towards the base of the paddy tillers.',
  },
  {
    crop: 'Wheat',
    pest: 'Yellow Stripe Rust',
    scientificName: 'Puccinia striiformis',
    category: 'Fungal Disease',
    symptoms: 'Linear yellow chlorotic pustules arranged parallel along leaf veins that shed bright yellow powder.',
    molecule: 'Propiconazole 25% EC',
    dosagePump: '15 - 20 ml / 15L pump',
    dosageAcre: '200 ml / acre',
    applicationNotes: 'Spray immediately upon detection of the first pustule stripe in the field during cool, humid winter mornings.',
  },
  {
    crop: 'Chilli',
    pest: 'Chilli Leaf Curl & Thrips',
    scientificName: 'Scirtothrips dorsalis',
    category: 'Sucking Pest / Virus',
    symptoms: 'Upward curling (boat-shaped) of tender leaves, stunted apical growth, crinkling and blossom drop.',
    molecule: 'Fipronil 5% SC / Spinetoram 11.7% SC',
    dosagePump: '25 ml / 15L pump',
    dosageAcre: '300 ml / acre',
    applicationNotes: 'Spray during early vegetative and flowering stages. Combine with neem oil for synergistic vector control.',
  },
  {
    crop: 'Tomato',
    pest: 'Early Blight & Fruit Rot',
    scientificName: 'Alternaria solani',
    category: 'Fungal Disease',
    symptoms: 'Dark brown concentric target-board rings on lower leaves, yellow chlorotic halo, stem cankers and sunken fruit rot.',
    molecule: 'Mancozeb 75% WP / Azoxystrobin 23% SC',
    dosagePump: '30 g / 15L pump',
    dosageAcre: '400 - 500 g / acre',
    applicationNotes: 'Ensure good air circulation between plants and avoid overhead sprinkler irrigation during spore formation.',
  },
  {
    crop: 'Maize',
    pest: 'Fall Armyworm (FAW)',
    scientificName: 'Spodoptera frugiperda',
    category: 'Insect Pest',
    symptoms: 'Pinholes and window-paning on whorl leaves with ragged feeding holes and abundant moist sawdust frass.',
    molecule: 'Chlorantraniliprole 18.5% SC',
    dosagePump: '6 - 7 ml / 15L pump',
    dosageAcre: '60 - 80 ml / acre',
    applicationNotes: 'Direct spray into the central plant whorl where the caterpillar feeds. Apply early in the morning.',
  },
];

export const HomePage: React.FC = () => {
  const { isAuthenticated } = useAuth();

  // Stacking Card state
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const [expandedFeatureId, setExpandedFeatureId] = useState<string | null>('billing');
  const stackCardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') || !document.cookie.includes('theme=light');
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

  // Public Agri Doctor Q&A + Reference Directory state
  const [selectedCrop, setSelectedCrop] = useState<string>('Cotton');
  const [searchSymptom, setSearchSymptom] = useState<string>('');
  const [publicQuestion, setPublicQuestion] = useState<string>('');
  const [isAskingPublic, setIsAskingPublic] = useState<boolean>(false);
  const [publicQaError, setPublicQaError] = useState<string | null>(null);
  const [publicQaResult, setPublicQaResult] = useState<PublicAgriQuestionResponse | null>(null);
  const lastCompositionEndRef = useRef<number | null>(null);

  // Defer decorative background video until after initial page load to protect LCP & network budget
  const [enableAmbientVideo, setEnableAmbientVideo] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const saveData = (navigator as any)?.connection?.saveData === true;
    if (prefersReducedMotion || saveData) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const scheduleVideo = () => {
      timerId = setTimeout(() => setEnableAmbientVideo(true), 1200);
    };

    if (document.readyState === 'complete') {
      scheduleVideo();
    } else {
      window.addEventListener('load', scheduleVideo, { once: true });
    }
    return () => {
      window.removeEventListener('load', scheduleVideo);
      if (timerId) clearTimeout(timerId);
    };
  }, []);

  const scrollToDeckCard = (idx: number) => {
    setActiveCardIndex(idx);
    const targetCard = STACKED_CARDS[idx];
    const anchor = targetCard ? document.getElementById(`stack-anchor-${targetCard.id}`) : null;
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let frameId: number | null = null;
    const syncActiveStackCard = () => {
      frameId = null;
      const thresholdY = 170;
      let currentIdx = 0;
      for (let i = 0; i < stackCardRefs.current.length; i += 1) {
        const node = stackCardRefs.current[i];
        if (!node) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top <= thresholdY + i * 18) {
          currentIdx = i;
        }
      }
      setActiveCardIndex((prev) => (prev === currentIdx ? prev : currentIdx));
    };

    const handleScroll = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(syncActiveStackCard);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, []);

  const availableCrops = Array.from(new Set(PUBLIC_ADVISORIES.map((a) => a.crop)));

  const currentCropAdvisories = PUBLIC_ADVISORIES.filter((adv) => {
    const matchesCrop = adv.crop === selectedCrop;
    const matchesSearch = !searchSymptom || 
      adv.pest.toLowerCase().includes(searchSymptom.toLowerCase()) ||
      adv.symptoms.toLowerCase().includes(searchSymptom.toLowerCase()) ||
      adv.molecule.toLowerCase().includes(searchSymptom.toLowerCase());
    return matchesCrop && matchesSearch;
  });

  const buildWhatsAppShareUrl = (adv: PublicAdvisory) => {
    const text = `*NockBill Agri Doctor Advisory*\n` +
      `🌾 *Crop:* ${adv.crop}\n` +
      `🐛 *Target Pest / Disease:* ${adv.pest} (${adv.scientificName})\n` +
      `📋 *Symptoms:* ${adv.symptoms}\n` +
      `🧪 *Approved Molecule:* ${adv.molecule}\n` +
      `💧 *Dosage (15L Pump):* ${adv.dosagePump}\n` +
      `🚜 *Dosage (Per Acre):* ${adv.dosageAcre}\n` +
      `📌 *Application Note:* ${adv.applicationNotes}\n\n` +
      `_Generated by NockBill Agricultural Advisory System._`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const submitPublicAgriQuestion = async (overrideQuestion?: string) => {
    const q = (overrideQuestion ?? publicQuestion).trim();
    if (q.length < 3) {
      setPublicQaError('Please enter an agriculture question (at least 3 characters).');
      return;
    }
    if (overrideQuestion !== undefined) {
      setPublicQuestion(overrideQuestion);
    }
    setPublicQaError(null);
    setIsAskingPublic(true);
    try {
      const res = await agriDoctorApi.askPublic(q);
      setPublicQaResult(res);
    } catch (err: unknown) {
      setPublicQaError(getErrorMessage(err, 'Unable to reach Agri Doctor right now. Please try again.'));
    } finally {
      setIsAskingPublic(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf8ff] dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans selection:bg-emerald-700 selection:text-white transition-colors">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-emerald-900 focus:text-white focus:rounded-xl font-bold text-xs shadow-lg"
      >
        Skip to main content
      </a>

      {/* ─── FLOATING TOP NAVIGATION BAR ─────────────────────────────────────── */}
      <header className="fixed top-0 left-0 right-0 z-40 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 lg:px-8 py-3 sm:py-3.5 transition-all duration-300">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand Mark: Strictly NockBill */}
          <Link
            to="/"
            aria-label="NockBill Agri ERP Home"
            className="flex items-center gap-2 sm:gap-2.5 bg-white/95 dark:bg-slate-900/95 hover:bg-white dark:hover:bg-slate-900 backdrop-blur-md px-3 sm:px-4 py-1.5 sm:py-2 rounded-full border border-slate-200/80 dark:border-slate-700/80 shadow-sm transition-all group shrink-0"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-emerald-900 flex items-center justify-center text-emerald-200 shadow-inner shrink-0">
              <Sprout className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-baseline gap-1">
                <span className="font-['Grandstander'] font-black text-lg sm:text-xl text-emerald-950 dark:text-white leading-none tracking-tight">
                  Nock<span className="text-emerald-800 dark:text-emerald-400">Bill</span>
                </span>
                <span className="hidden xs:inline text-[10px] font-mono uppercase tracking-widest text-emerald-900 dark:text-emerald-300 font-black">
                  Agri ERP
                </span>
              </div>
            </div>
          </Link>

          {/* High-Contrast Frosted Dark Forest Pill Menu */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-6 px-6 py-2 rounded-full bg-emerald-950/90 border border-emerald-700/60 shadow-md backdrop-blur-md"
          >
            <a
              href="#mission-vision"
              className="text-xs font-semibold text-white hover:text-emerald-200 transition-colors flex items-center gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
              Mission &amp; Vision
            </a>
            <span className="text-emerald-400/60 text-xs" aria-hidden="true">·</span>
            <a
              href="#platform-features"
              className="text-xs font-semibold text-white hover:text-emerald-200 transition-colors flex items-center gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />
              All Features
            </a>
            <span className="text-emerald-400/60 text-xs" aria-hidden="true">·</span>
            <a
              href="#agri-doctor-section"
              className="text-xs font-semibold text-white hover:text-emerald-200 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-sky-300" />
              Free Agri Doctor
            </a>
          </nav>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-amber-300 border border-slate-200/80 dark:border-slate-700/80 shadow-sm hover:bg-white dark:hover:bg-slate-800 transition-all cursor-pointer shrink-0"
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full font-bold text-xs bg-emerald-800 text-white shadow-md hover:bg-emerald-900 transition-all whitespace-nowrap"
              >
                <span>Store Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3 sm:px-4 py-2 rounded-full text-xs font-bold text-white bg-emerald-950/85 hover:bg-emerald-900 backdrop-blur-md border border-emerald-700/60 transition-all shadow-sm whitespace-nowrap"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  data-keep-light="true"
                  className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-2 rounded-full font-bold text-xs bg-white dark:bg-emerald-400 text-emerald-800 dark:text-emerald-950 shadow-md hover:bg-emerald-50 dark:hover:bg-emerald-300 border border-emerald-200 dark:border-emerald-300 transition-all transform hover:-translate-y-0.5 whitespace-nowrap"
                >
                  <span>Open Store</span>
                  <ArrowRight className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-950 shrink-0" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content">
      {/* ─── HERO CANVAS (PASTORAL SUNNY SKY + ANIMATED VIDEO OVERLAY) ────────── */}
      <section className="relative w-full overflow-hidden bg-emerald-950 min-h-[640px] sm:min-h-[720px] lg:min-h-[820px] flex flex-col justify-between pt-24 sm:pt-28 pb-16 lg:pb-24">
        {/* Layer 1: Hand-painted pastoral plate + Deferred Looping Video Overlay */}
        <div className="absolute inset-0 z-0 select-none pointer-events-none overflow-hidden">
          <img
            src="https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/3ca5d10d-ea2f-4907-876f-33bde169469e.jpg"
            alt="Sunny pastoral meadow hillside with soft cumulus clouds and gentle breeze"
            width={1920}
            height={1080}
            decoding="sync"
            {...({ fetchPriority: 'high' } as any)}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />

          <video
            autoPlay={enableAmbientVideo}
            loop
            muted
            playsInline
            preload="none"
            aria-label="Ambient pastoral meadow clouds drifting across sunlit sky"
            className="hero-ambient-video absolute inset-0 w-full h-full object-cover pointer-events-none opacity-35 transition-opacity duration-1000"
          >
            {enableAmbientVideo && (
              <source
                src="https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/d2cb5bef-f92b-4e91-ae93-8dc6555e56ac.mp4"
                type="video/mp4"
              />
            )}
            <track
              kind="captions"
              src="/captions/hero-ambient.vtt"
              srcLang="en"
              label="English (Ambient Visual Description)"
            />
          </video>

          <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/90 via-emerald-950/30 to-black/30" />
          <div className="absolute inset-0 bg-radial-at-c from-transparent via-transparent to-emerald-950/40" />
        </div>

        {/* Layer 2: Real NockBill Value Proposition Copy (Split: Left Display + Opposite Right Description/CTA) */}
        <div className="relative z-20 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-8 my-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Top-Left Header & Display Typography in Open Sky */}
            <div className="lg:col-span-7 flex flex-col items-start select-none">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-950/85 backdrop-blur-md border border-emerald-400/40 shadow-sm mb-3 sm:mb-4">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <span className="text-[11px] font-mono text-white uppercase tracking-widest font-black">
                  INDIA&apos;S LEADING AGRI-FINTECH &amp; POS PLATFORM
                </span>
              </div>

              <h1 className="flex flex-col font-['Grandstander'] text-5xl sm:text-6xl md:text-7xl lg:text-[80px] font-black leading-[0.92] tracking-tight">
                <span className="text-white drop-shadow-[0_6px_22px_rgba(20,83,45,0.85)]">
                  EMPOWERING
                </span>
                <span className="text-emerald-200 drop-shadow-[0_6px_26px_rgba(20,83,45,0.9)] mt-1">
                  AGRI COMMERCE &amp; RETAIL
                </span>
              </h1>
            </div>

            {/* Right Column: Highlighted Content Moved to Opposite Side */}
            <div className="lg:col-span-5 flex flex-col items-start lg:items-end justify-center pt-2 lg:pt-0">
              <div className="max-w-lg bg-emerald-950/85 backdrop-blur-md p-6 sm:p-7 rounded-3xl border border-emerald-500/35 shadow-2xl">
                <p className="text-sm sm:text-base md:text-lg text-white font-medium leading-relaxed">
                  Built for fertilizer, seeds, and pesticide retailers. Rapid 3-second counter billing, 80mm thermal receipts, digital Farmer Khata credit recovery, automated Form O statutory registers, and field-grade agronomic AI.
                </p>

                <div className="flex flex-wrap items-center gap-3.5 mt-6">
                  <Link
                    to="/register"
                    data-keep-light="true"
                    className="flex items-center justify-center px-7 py-3 rounded-full bg-white dark:bg-emerald-400 text-emerald-800 dark:text-emerald-950 font-black text-xs sm:text-sm shadow-xl hover:bg-emerald-50 dark:hover:bg-emerald-300 transition-all duration-200 transform hover:-translate-y-0.5 cursor-pointer"
                  >
                    Open Your Store
                  </Link>

                  <a
                    href="#platform-features"
                    className="group flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-emerald-200 hover:bg-emerald-100 border border-emerald-300 shadow-lg transition-all duration-200 transform hover:-translate-y-0.5 cursor-pointer"
                  >
                    <div data-keep-light="true" className="w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-sm">
                      <Play className="w-3 h-3 fill-emerald-900 text-emerald-900 ml-0.5" />
                    </div>
                    <span className="font-bold text-emerald-950 text-xs sm:text-sm">
                      Explore All Features
                    </span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── CORE PILLARS OF NOCKBILL (Dedicated Section Below Hero Frame) ───────── */}
      <section className="relative z-20 bg-gradient-to-b from-[#02180c] via-slate-900 to-slate-950 border-t border-emerald-900/40 border-b border-slate-800 py-14 sm:py-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-8">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <h2 className="font-mono text-xs sm:text-sm font-black text-white uppercase tracking-wider">
                CORE PILLARS OF NOCKBILL
              </h2>
            </div>
            <a
              href="#platform-features"
              className="font-mono text-[11px] sm:text-xs text-emerald-300 hover:text-white flex items-center gap-1 transition-colors group"
            >
              <span>browse all 21 modules</span>
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </a>
          </div>

          {/* 3 Compact 3D Pastoral Feature Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Card 1: 3D POS Counter */}
            <button
              type="button"
              onClick={() => scrollToDeckCard(0)}
              className="group relative rounded-2xl overflow-hidden shadow-2xl bg-slate-900/95 transition-all duration-300 hover:-translate-y-1.5 hover:shadow-emerald-950/50 cursor-pointer border border-white/20 text-left w-full"
            >
              <div className="h-36 sm:h-40 w-full overflow-hidden relative bg-emerald-950/60">
                <picture>
                  <source srcSet="/images/pos_3d.webp" type="image/webp" />
                  <img
                    src="/images/pos_3d.jpg"
                    alt="3D POS billing counter with 80mm thermal printer, barcode gun, and fertilizer sack in sunny pastoral meadow"
                    width={800}
                    height={450}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </picture>
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-emerald-800 text-white border border-emerald-400/40 font-mono text-[9px] font-black uppercase shadow-xs">
                  RETAIL CHECKOUT
                </div>
              </div>
              <div className="p-4 bg-slate-900 border-t border-white/10">
                <span className="font-mono text-[10px] text-emerald-300 uppercase tracking-wider font-bold block">
                  Fast Counter POS
                </span>
                <h3 className="text-sm font-bold text-white line-clamp-1 group-hover:text-emerald-300 transition-colors mt-0.5">
                  3-Second Rapid Billing &amp; 80mm ESC/POS
                </h3>
                <p className="text-xs text-slate-300 line-clamp-2 mt-1">
                  Barcode gun scanning, split Cash + UPI payments in one receipt.
                </p>
              </div>
            </button>

            {/* Card 2: 3D Agri Doctor */}
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('agri-doctor-section');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
              className="group relative rounded-2xl overflow-hidden shadow-2xl bg-slate-900/95 transition-all duration-300 hover:-translate-y-1.5 hover:shadow-sky-950/50 cursor-pointer border border-white/20 text-left w-full"
            >
              <div className="h-36 sm:h-40 w-full overflow-hidden relative bg-emerald-950/60">
                <picture>
                  <source srcSet="/images/agri_doctor_3d.webp" type="image/webp" />
                  <img
                    src="/images/agri_doctor_3d.jpg"
                    alt="3D Agri Doctor laboratory setup with modern microscope and leaf telemetry rings in sunny oak meadow"
                    width={800}
                    height={450}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </picture>
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-sky-800 text-white border border-sky-400/40 font-mono text-[9px] font-black uppercase shadow-xs">
                  AI TELEMETRY
                </div>
              </div>
              <div className="p-4 bg-slate-900 border-t border-white/10">
                <span className="font-mono text-[10px] text-sky-300 uppercase tracking-wider font-bold block">
                  Crop Diagnostic Engine
                </span>
                <h3 className="text-sm font-bold text-white line-clamp-1 group-hover:text-sky-300 transition-colors mt-0.5">
                  Agri Doctor &amp; Chemical Formulations
                </h3>
                <p className="text-xs text-slate-300 line-clamp-2 mt-1">
                  Instant pest/disease diagnosis and approved spray dosage guidelines.
                </p>
              </div>
            </button>

            {/* Card 3: 3D Khata & Compliance */}
            <button
              type="button"
              onClick={() => scrollToDeckCard(1)}
              className="group relative rounded-2xl overflow-hidden shadow-2xl bg-slate-900/95 transition-all duration-300 hover:-translate-y-1.5 hover:shadow-amber-950/50 cursor-pointer border border-white/20 text-left w-full"
            >
              <div className="h-36 sm:h-40 w-full overflow-hidden relative bg-emerald-950/60">
                <picture>
                  <source srcSet="/images/compliance_3d.webp" type="image/webp" />
                  <img
                    src="/images/compliance_3d.jpg"
                    alt="3D agricultural compliance emblem with Form O certificate, ledger book, rupee coin, and UPI smartphone in sunny meadow"
                    width={800}
                    height={450}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </picture>
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-amber-300 text-slate-950 font-mono text-[9px] font-black uppercase shadow-xs">
                  STATUTORY RECOVERY
                </div>
              </div>
              <div className="p-4 bg-slate-900 border-t border-white/10">
                <span className="font-mono text-[10px] text-amber-300 uppercase tracking-wider font-bold block">
                  Statutory &amp; Credit Ledger
                </span>
                <h3 className="text-sm font-bold text-white line-clamp-1 group-hover:text-amber-300 transition-colors mt-0.5">
                  Farmer Khata &amp; Form O Register
                </h3>
                <p className="text-xs text-slate-300 line-clamp-2 mt-1">
                  WhatsApp payment reminders, shift handovers, and FCO Form O ledgers.
                </p>
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* ─── COMPANY MISSION & VISION SECTION (Stats removed per user request) ─── */}
      <section id="mission-vision" className="w-full py-16 px-4 sm:px-6 lg:px-8 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-mono text-xs uppercase tracking-widest font-black mb-3 border border-emerald-200 dark:border-emerald-700/60">
              <Award className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Our Purpose &amp; Horizon</span>
            </div>
            <h2 className="font-['Grandstander'] text-3xl sm:text-4xl text-emerald-950 dark:text-white font-black tracking-tight">
              Company Mission &amp; Vision
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm md:text-base mt-2 leading-relaxed">
              NockBill is built on the ground with agro-dealers, input centers, and agricultural communities across India. Here is what drives every line of code we ship.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
            {/* Mission Card */}
            <div className="bg-gradient-to-br from-emerald-900 to-emerald-950 rounded-3xl p-7 sm:p-9 text-white shadow-xl relative overflow-hidden flex flex-col justify-between">
              <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
                <Sprout className="w-48 h-48 text-emerald-300" />
              </div>
              <div className="relative z-10">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center mb-5">
                  <Sprout className="w-5 h-5 text-emerald-300" />
                </div>
                <span className="font-mono text-xs uppercase tracking-widest text-emerald-300 font-bold block mb-2">
                  OUR MISSION
                </span>
                <h3 className="font-['Grandstander'] text-2xl sm:text-3xl font-black text-white tracking-tight leading-snug">
                  Modernize &amp; Protect India&apos;s Agri-Retailers &amp; Dealers
                </h3>
                <p className="text-emerald-100/90 text-xs sm:text-sm mt-3 leading-relaxed font-normal">
                  To empower, protect, and digitize fertilizer, seed, and pesticide dealers across India with lightning-fast point-of-sale hardware integration, airtight statutory compliance (FCO 1985 &amp; Form O), and automated credit recovery that bridges mutual trust between growers and merchants.
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-emerald-800/80 relative z-10 flex items-center gap-3">
                <ShieldCheck className="w-6 h-6 text-emerald-300 shrink-0" />
                <div>
                  <span className="text-sm font-black font-mono text-white block">100% Statutory Compliance</span>
                  <span className="text-xs text-emerald-300">Fertilizer Control Order 1985 &amp; Insecticides Act</span>
                </div>
              </div>
            </div>

            {/* Vision Card */}
            <div className="bg-gradient-to-br from-slate-900 to-emerald-950 rounded-3xl p-7 sm:p-9 text-white shadow-xl relative overflow-hidden flex flex-col justify-between">
              <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
                <ShieldCheck className="w-48 h-48 text-emerald-300" />
              </div>
              <div className="relative z-10">
                <div className="w-11 h-11 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center mb-5">
                  <ShieldCheck className="w-5 h-5 text-sky-300" />
                </div>
                <span className="font-mono text-xs uppercase tracking-widest text-sky-300 font-bold block mb-2">
                  OUR VISION
                </span>
                <h3 className="font-['Grandstander'] text-2xl sm:text-3xl font-black text-white tracking-tight leading-snug">
                  The Sovereign Digital Backbone of Modern Agri-Commerce
                </h3>
                <p className="text-slate-200 text-xs sm:text-sm mt-3 leading-relaxed font-normal">
                  To build the sovereign digital infrastructure for modern agri-commerce—unifying agricultural input retailers, cooperative banks, distributors, and farming communities on an intelligent, transparent platform that safeguards food security from soil to store.
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-800 relative z-10 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-sky-300 shrink-0" />
                <div>
                  <span className="text-sm font-black font-mono text-white block">Zero-Conflict Transparency</span>
                  <span className="text-xs text-sky-300">Real-time ledger parity for merchants &amp; growers</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── ALL PLATFORM FEATURES: STACKING CARDS & LINE-BY-LINE REVEAL ───────── */}
      <section id="platform-features" className="w-full py-20 px-4 sm:px-6 lg:px-8 bg-[#faf8ff] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto">
          {/* Section Header */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-700/60 font-mono text-xs uppercase tracking-widest font-black mb-2.5">
                <Layers className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Stacking Feature Deck</span>
              </div>
              <h2 className="font-['Grandstander'] text-3xl sm:text-4xl text-emerald-950 dark:text-white font-black tracking-tight">
                All Platform Features
              </h2>
              <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm md:text-base mt-1.5 max-w-2xl">
                Interactive stacking cards showcasing every module line-by-line. Click on any line to expand detailed specifications.
              </p>
            </div>

            {/* Quick Card Stepper */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-700 dark:text-slate-300 font-bold uppercase tracking-wider hidden lg:inline">
                Jump to Deck:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {STACKED_CARDS.map((card, idx) => (
                  <button
                    key={card.id}
                    type="button"
                    aria-label={`Select feature deck ${card.index}: ${card.title}`}
                    onClick={() => scrollToDeckCard(idx)}
                    className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer ${
                      activeCardIndex === idx
                        ? 'bg-emerald-800 dark:bg-emerald-500 text-white dark:text-slate-950 shadow-sm ring-2 ring-emerald-500/30'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {card.index}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ─── INTERACTIVE STICKY STACKING CARDS CONTAINER ─────────────────── */}
          <div className="relative space-y-8 sm:space-y-10 pb-8">
            {STACKED_CARDS.map((card, cardIdx) => {
              const isSelected = activeCardIndex === cardIdx;
              const isStackedBehind = cardIdx < activeCardIndex;
              return (
                <div
                  key={card.id}
                  id={`stack-anchor-${card.id}`}
                  ref={(el) => {
                    stackCardRefs.current[cardIdx] = el;
                  }}
                  className="scroll-mt-24"
                >
                  <div
                    style={{ '--stack-index': cardIdx, zIndex: 10 + cardIdx } as React.CSSProperties}
                    className={`stacking-feature-card rounded-3xl border overflow-hidden ${
                      isSelected
                        ? `bg-white dark:bg-slate-900 shadow-2xl ${card.accentBorder} ring-2 ring-emerald-500/30 scale-100 opacity-100`
                        : isStackedBehind
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-lg md:scale-[0.985] opacity-95'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-md scale-100 opacity-100'
                    }`}
                  >
                    {/* Card Header Banner */}
                    <button
                      type="button"
                      aria-expanded={true}
                      onClick={() => scrollToDeckCard(cardIdx)}
                      className={`w-full text-left p-5 sm:p-6 flex items-center justify-between cursor-pointer border-b transition-colors ${
                        isSelected
                          ? 'bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white border-emerald-800/60'
                          : 'bg-gradient-to-r from-slate-800 via-slate-900 to-emerald-950/90 text-white border-slate-700/80 hover:from-slate-900 hover:via-emerald-950 hover:to-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono font-black text-sm shrink-0 shadow-sm ${
                            isSelected
                              ? 'bg-emerald-400 text-emerald-950'
                              : 'bg-emerald-900 text-emerald-200 border border-emerald-500/40'
                          }`}
                        >
                          {card.index}
                        </div>
                        <div>
                          <h3 className="text-base sm:text-lg font-bold tracking-tight text-white">
                            {card.title}
                          </h3>
                          <p className="text-xs mt-0.5 line-clamp-1 text-emerald-200">
                            {card.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-full hidden sm:inline bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                          {card.features.length} Features
                        </span>
                        <ChevronDown
                          className={`w-5 h-5 transition-transform duration-200 ${
                            isSelected ? 'rotate-180 text-emerald-300' : 'text-emerald-200/80'
                          }`}
                        />
                      </div>
                    </button>

                    {/* Line-by-Line Reveal Items (All decks stay visible to stack smoothly on scroll) */}
                    <div
                      className={`p-4 sm:p-6 bg-white dark:bg-slate-900 ${
                        card.features.length > 4
                          ? 'grid grid-cols-1 lg:grid-cols-2 gap-2.5'
                          : 'divide-y divide-slate-100 dark:divide-slate-800 space-y-2'
                      }`}
                    >
                      {card.features.map((feat) => {
                        const isExpanded = expandedFeatureId === feat.id;
                        return (
                          <div
                            key={feat.id}
                            className={`rounded-2xl transition-all duration-200 border ${
                              isExpanded
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-700/60 shadow-xs'
                                : 'bg-slate-50/60 dark:bg-slate-800/75 hover:bg-slate-50 dark:hover:bg-slate-800 border-transparent dark:border-slate-700/60 hover:border-slate-200 dark:hover:border-slate-600'
                            }`}
                          >
                            {/* Line Header Row */}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => setExpandedFeatureId(isExpanded ? null : feat.id)}
                              className="w-full text-left p-4 sm:p-4.5 flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="flex items-start sm:items-center gap-3 min-w-0">
                                <span className="font-mono text-xs font-bold text-slate-600 dark:text-slate-400 shrink-0 mt-0.5 sm:mt-0">
                                  {feat.code}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-sm font-bold text-slate-900 dark:text-white hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors">
                                      {feat.name}
                                    </h4>
                                    <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${feat.badgeColor}`}>
                                      {feat.badge}
                                    </span>
                                    {feat.gstRate && (
                                      <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/90 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60">
                                        GST: {feat.gstRate}
                                      </span>
                                    )}
                                    {feat.shortcut && (
                                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 border border-transparent dark:border-slate-600">
                                        {feat.shortcut}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 line-clamp-1">
                                    {feat.summary}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                                <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-900 dark:text-emerald-300 font-bold bg-emerald-100 dark:bg-emerald-950/90 border border-transparent dark:border-emerald-700/60 px-2.5 py-1 rounded-lg">
                                  <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
                                  <span>Active Module</span>
                                </div>
                                <span className="text-xs text-slate-600 dark:text-slate-300 font-mono font-semibold">
                                  {isExpanded ? 'Hide Specs ▲' : 'Details ▼'}
                                </span>
                              </div>
                            </button>

                            {/* Line-by-Line Expanded Details */}
                            {isExpanded && (
                              <div className="px-4 pb-4 pt-1 sm:px-5 sm:pb-5 text-xs text-slate-700 dark:text-slate-200 border-t border-emerald-100/60 dark:border-emerald-800/50 mt-1">
                                <div className="p-3.5 bg-white dark:bg-slate-950 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 shadow-inner space-y-2">
                                  <div className="flex items-center gap-2 font-mono text-[11px] text-emerald-900 dark:text-emerald-300 font-bold">
                                    <Zap className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                    <span>Detailed Operational Capability:</span>
                                  </div>
                                  <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                                    {feat.detail}
                                  </p>
                                  <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                                    <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400">
                                      System Endpoint: <code className="text-slate-800 dark:text-emerald-300 font-bold">{feat.path}</code>
                                    </span>
                                    <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-400">
                                      Ready on Retail POS
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── PUBLIC AGRI DOCTOR ADVISORY & UPCOMING AI INTEGRATION ───────────── */}
      <section id="agri-doctor-section" className="w-full py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto">
          {/* Section Heading */}
          <div className="text-center max-w-3xl mx-auto mb-12">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-mono text-xs uppercase tracking-widest font-black mb-3 border border-sky-200 dark:border-sky-800">
              <Stethoscope className="w-4 h-4 text-sky-700 dark:text-sky-400" />
              <span>Public Agronomic Intelligence</span>
            </div>
            <h2 className="font-['Grandstander'] text-3xl sm:text-4xl md:text-5xl text-emerald-950 dark:text-white font-black tracking-tight">
              Free Agri Doctor Advisory Engine
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm md:text-base mt-2">
              Any farmer, dealer, or guest can freely look up disease diagnoses, observed field symptoms, and government-approved chemical molecules with exact spray dosages. (No store login or stock required).
            </p>
          </div>

          {/* ─── LIVE PUBLIC AGRI DOCTOR INFORMATIONAL Q&A ASSISTANT ─────────────── */}
          <div className="mb-12 bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-950 rounded-3xl p-6 sm:p-9 text-white border border-emerald-500/30 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
              <Stethoscope className="w-64 h-64 text-emerald-400" />
            </div>

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Description & Sample Agriculture Prompts (5 Cols) */}
              <div className="lg:col-span-5 space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-mono text-xs font-black uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Informational Agronomy Q&amp;A · Agriculture Only</span>
                </div>
                <h3 className="font-['Grandstander'] text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight">
                  Ask Anything About Crops, Soil, Seeds &amp; Plant Care
                </h3>
                <p className="text-xs sm:text-sm text-emerald-100 leading-relaxed">
                  Farmers, students, and growers can ask any question about crop symptoms, soil pH, NPK fertilizer scheduling, pest management, irrigation, or microgreens. Off-topic non-agricultural questions are strictly declined.
                </p>

                <div className="space-y-2 pt-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-300 font-bold block">
                    Try an Agriculture Question:
                  </span>
                  <div className="flex flex-col gap-2">
                    {[
                      'Why do paddy lower leaves turn rusty brown 3 weeks after transplanting?',
                      'Upward vs downward leaf curl in chilli — what causes each and how to treat?',
                      'How do I prevent damping-off mold in indoor microgreen trays without chemicals?',
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          void submitPublicAgriQuestion(sample);
                        }}
                        className="text-left text-xs px-3.5 py-2.5 rounded-xl bg-slate-900/80 hover:bg-emerald-900/70 border border-white/15 hover:border-emerald-400/50 text-slate-100 transition-all cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span className="line-clamp-2">{sample}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Q&A Form & Guardrailed Response (7 Cols) */}
              <div className="lg:col-span-7 bg-slate-900/90 backdrop-blur-md rounded-2xl p-5 sm:p-6 border border-white/20 space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitPublicAgriQuestion();
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label
                      htmlFor="public-agri-question-input"
                      className="block text-xs font-bold uppercase tracking-wider text-emerald-200 mb-1"
                    >
                      Your Agriculture Question
                    </label>
                    <p id="public-agri-question-hint" className="text-[11px] text-slate-300 mb-2">
                      Press Enter to submit or Shift+Enter for a new line (3–600 characters).
                    </p>
                    <textarea
                      id="public-agri-question-input"
                      name="question"
                      rows={3}
                      maxLength={600}
                      value={publicQuestion}
                      aria-describedby="public-agri-question-hint"
                      aria-invalid={Boolean(publicQaError)}
                      onChange={(e) => {
                        setPublicQuestion(e.target.value);
                        if (publicQaError) setPublicQaError(null);
                      }}
                      onCompositionEnd={(e) => {
                        lastCompositionEndRef.current = e.timeStamp;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (e.nativeEvent.isComposing) return;
                          if (
                            lastCompositionEndRef.current !== null &&
                            Math.abs(e.timeStamp - lastCompositionEndRef.current) < 50
                          ) {
                            return;
                          }
                          void submitPublicAgriQuestion();
                        }
                      }}
                      placeholder="Ask about crop diseases, pests, soil pH, fertilizers, seeds, microgreens, or irrigation..."
                      className="w-full rounded-xl bg-slate-950/90 border border-emerald-700/60 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Strictly answers agriculture &amp; agronomy topics only</span>
                    </span>
                    <button
                      type="submit"
                      disabled={isAskingPublic}
                      className="px-5 py-2.5 rounded-xl font-bold text-xs bg-emerald-400 hover:bg-emerald-300 text-emerald-950 shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isAskingPublic ? (
                        <>
                          <Cpu className="w-4 h-4 animate-spin" />
                          <span>Analyzing Agronomy Query...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>Ask Agri Doctor</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {publicQaError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500/50 text-xs text-rose-200 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{publicQaError}</span>
                  </div>
                )}

                {publicQaResult && (
                  <div
                    role="status"
                    className={`p-4 sm:p-5 rounded-2xl border space-y-3 animate-in fade-in duration-200 ${
                      publicQaResult.is_agriculture_related
                        ? 'bg-emerald-950/85 border-emerald-500/40'
                        : 'bg-amber-950/80 border-amber-500/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {publicQaResult.is_agriculture_related ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <h4 className="text-sm font-black text-white">
                          {publicQaResult.topic}
                        </h4>
                      </div>
                      <span
                        className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border ${
                          publicQaResult.is_agriculture_related
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                            : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                        }`}
                      >
                        {publicQaResult.is_agriculture_related ? 'ICAR / CIB&RC Agronomy' : 'Outside Agriculture Scope'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
                      {publicQaResult.answer}
                    </p>

                    {publicQaResult.is_agriculture_related && publicQaResult.key_recommendations.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-emerald-800/70">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-300 block">
                          Actionable Field Steps:
                        </span>
                        <ul className="space-y-1 text-xs text-emerald-100">
                          {publicQaResult.key_recommendations.map((rec, rIdx) => (
                            <li key={rIdx} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{rec}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="p-2.5 rounded-xl bg-slate-900/80 border border-white/10 text-[11px] text-amber-200 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <span>
                        <strong>Field Safety Note:</strong> {publicQaResult.safety_note}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ─── PUBLIC ADVISORIES DIRECTORY (SEARCH & FILTERS) ───────────────── */}
          <div className="bg-slate-50 dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 mb-8 shadow-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              {/* Crop Selector Pills */}
              <div>
                <span id="crop-select-label" className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2.5">
                  Select Target Crop:
                </span>
                <div role="group" aria-labelledby="crop-select-label" className="flex flex-wrap gap-2">
                  {availableCrops.map((crop) => (
                    <button
                      key={crop}
                      type="button"
                      aria-pressed={selectedCrop === crop}
                      onClick={() => setSelectedCrop(crop)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        selectedCrop === crop
                          ? 'bg-emerald-800 dark:bg-emerald-500 text-white dark:text-slate-950 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {crop}
                    </button>
                  ))}
                </div>
              </div>

              {/* Symptom Search Bar */}
              <div className="w-full lg:w-80">
                <label htmlFor="search-symptom-input" className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2.5">
                  Search Pest / Symptom:
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="search-symptom-input"
                    name="symptomSearch"
                    type="text"
                    value={searchSymptom}
                    onChange={(e) => setSearchSymptom(e.target.value)}
                    placeholder="e.g. Bollworm, Blast, Rust, Curl..."
                    className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-700 dark:focus:border-emerald-400"
                  />
                  {searchSymptom && (
                    <button
                      type="button"
                      aria-label="Clear symptom search"
                      onClick={() => setSearchSymptom('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Public Advisories List */}
          <div className="space-y-4">
            {currentCropAdvisories.length === 0 ? (
              <div className="p-12 text-center bg-slate-50 dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                <Bug className="w-8 h-8 text-slate-600 dark:text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">No matching advisory found for this query.</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Try clearing your search query or selecting a different crop.</p>
              </div>
            ) : (
              currentCropAdvisories.map((adv, idx) => (
                <div
                  key={`${adv.crop}-${adv.pest}-${idx}`}
                  className="bg-white dark:bg-slate-900 rounded-2xl p-6 sm:p-7 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-emerald-300 dark:hover:border-emerald-700 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                >
                  <div className="max-w-2xl">
                    <div className="flex items-center gap-2.5 mb-2">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-900 dark:text-sky-300 bg-sky-100 dark:bg-sky-950/80 px-2.5 py-0.5 rounded-full border border-sky-200 dark:border-sky-800">
                        {adv.category}
                      </span>
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-400 italic">
                        {adv.scientificName}
                      </span>
                    </div>

                    <h3 className="text-lg font-black text-emerald-950 dark:text-white">
                      {adv.pest} on {adv.crop}
                    </h3>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-2 leading-relaxed">
                      <strong className="text-slate-900 dark:text-white">Symptoms:</strong> {adv.symptoms}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 italic">
                      <strong className="text-slate-800 dark:text-slate-100 not-italic">Application Guidance:</strong> {adv.applicationNotes}
                    </p>
                  </div>

                  {/* Recommendation Dosage Box */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-4 shrink-0 p-4 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700">
                    <div className="text-left lg:text-right">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
                        Approved Technical Molecule
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-300 block mt-0.5">
                        {adv.molecule}
                      </span>
                      <div className="flex items-center gap-2 mt-1 text-[11px] font-mono text-slate-800 dark:text-slate-200">
                        <span className="bg-emerald-100 dark:bg-emerald-950/90 text-emerald-900 dark:text-emerald-300 border border-transparent dark:border-emerald-700/60 font-bold px-2 py-0.5 rounded">
                          Pump: {adv.dosagePump}
                        </span>
                        <span className="bg-sky-100 dark:bg-sky-950/90 text-sky-900 dark:text-sky-300 border border-transparent dark:border-sky-700/60 font-bold px-2 py-0.5 rounded">
                          Acre: {adv.dosageAcre}
                        </span>
                      </div>
                    </div>

                    <a
                      href={buildWhatsAppShareUrl(adv)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Share ${adv.pest} on ${adv.crop} advisory via WhatsApp`}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white shadow-xs transition-colors shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Share via WhatsApp</span>
                    </a>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
      </main>

      {/* ─── PUBLIC FOOTER (STRICTLY NOCKBILL) ─────────────────────────────────── */}
      <footer className="w-full bg-emerald-950 text-slate-100 pt-16 pb-12 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-12 border-b border-white/10">
            <div className="md:col-span-1">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-7 h-7 rounded-full bg-emerald-400 flex items-center justify-center text-emerald-950 font-bold">
                  <Sprout className="w-4 h-4 text-emerald-950" />
                </div>
                <span className="font-['Grandstander'] font-bold text-xl text-white">NockBill</span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">
                The next-generation agri retail operating system and agricultural billing standard designed for resilient cooperatives and input dealers across India.
              </p>
              <div className="flex items-center gap-2 mt-4 text-xs text-emerald-300">
                <ShieldCheck className="w-4 h-4" />
                <span>CIB&amp;RC &amp; FCO 1985 Certified</span>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-300 mb-3">Core Modules</h3>
              <ul className="space-y-2 text-xs text-slate-200">
                <li><Link to="/billing" className="hover:text-white transition-colors">Fast Counter POS</Link></li>
                <li><Link to="/khata?tab=compliance" className="hover:text-white transition-colors">Fertilizer Form O Records</Link></li>
                <li><Link to="/khata" className="hover:text-white transition-colors">Farmer Credit Khata</Link></li>
                <li><a href="#agri-doctor-section" className="hover:text-white transition-colors">Agri Doctor Disease AI</a></li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-300 mb-3">Statutory Standards</h3>
              <ul className="space-y-2 text-xs text-slate-200">
                <li><span>Fertilizer Control Order (FCO 1985)</span></li>
                <li><span>Insecticides Act 1968 Compliance</span></li>
                <li><span>Seeds Act 1966 Certification</span></li>
                <li><span>State NIC Ag-Stack Direct API</span></li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-300 mb-3">Dealership Support</h3>
              <p className="text-xs text-slate-200 mb-3">Need on-site terminal setup, ESC/POS printer driver packs, or barcode rolls?</p>
              <Link
                to="/register"
                className="inline-block w-full text-center py-2.5 px-4 rounded-full bg-emerald-400 text-emerald-950 font-bold text-xs hover:bg-white transition-all"
              >
                Contact Support Desk
              </Link>
            </div>
          </div>

          <div className="pt-8 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-300 gap-4">
            <span>&copy; 2026 NockBill Technologies Pvt Ltd. All rights reserved.</span>
            <div className="flex items-center gap-6">
              <a href="#mission-vision" className="hover:text-white transition-colors">Our Mission</a>
              <a href="#platform-features" className="hover:text-white transition-colors">Platform Modules</a>
              <Link to="/login" className="hover:text-white transition-colors">Dealer Console</Link>
            </div>
          </div>
        </div>
      </footer>

      {/* ─── FLOATING AGRI DOCTOR ICON IN RIGHT BOTTOM CORNER ─────────────────── */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2 group">
        <div className="bg-emerald-950 text-white text-[11px] font-bold px-3 py-1.5 rounded-full shadow-lg border border-emerald-500/40 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none duration-200 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span>Agri Doctor AI · Free Crop Diagnosis</span>
        </div>

        <button
          type="button"
          id="floating-agri-doctor-btn"
          aria-label="Open Agri Doctor AI Crop Advisory"
          onClick={() => {
            const el = document.getElementById('agri-doctor-section');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }}
          className="relative w-14 h-14 rounded-full bg-emerald-800 hover:bg-emerald-900 text-white shadow-2xl flex items-center justify-center transition-transform duration-200 hover:scale-105 active:scale-95 border-2 border-white cursor-pointer"
        >
          <div className="relative z-10 flex items-center justify-center">
            <Stethoscope className="w-6 h-6 text-white stroke-[2.2]" />
            <Sprout className="w-3.5 h-3.5 text-emerald-200 absolute -top-1 -right-1" />
          </div>
          <span className="absolute top-1 right-1 w-3 h-3 bg-amber-400 border-2 border-white rounded-full" />
        </button>
      </div>
    </div>
  );
};
