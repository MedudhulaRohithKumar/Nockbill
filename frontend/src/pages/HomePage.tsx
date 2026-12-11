import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  Sprout, 
  ArrowRight, 
  Play, 
  ShieldCheck, 
  ChevronRight, 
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
    title: 'Fast Counter POS, Split Payments & Auto WhatsApp Invoices',
    subtitle: 'High-speed checkout with multi-cart hold, FEFO batch picking, and instant WhatsApp PDF receipts.',
    iconName: 'pos',
    themeColor: 'from-emerald-950 via-emerald-900 to-emerald-950',
    accentBorder: 'border-emerald-500/40',
    features: [
      {
        id: 'dashboard',
        code: 'MOD-01',
        name: 'Executive Live Store Overview',
        path: '/dashboard',
        badge: 'Real-Time Telemetry',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Live daily revenue, counter velocity, expiry radar, Khata exposure, and shimmer-assisted loading.',
        detail: 'Instant view of store collections across UPI, Cash, and Khata credit alongside Fast-Till checkout and near-expiry clearance alerts.',
      },
      {
        id: 'billing',
        code: 'MOD-02',
        name: '1-2-3 Guided POS Billing & Split Tender',
        path: '/billing',
        badge: '3-Sec Billing',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Barcode scanning, Cash + UPI + Partial Khata split settlement, Park/Hold Multi-Cart, and FEFO batch selection.',
        detail: 'Single-keystroke F1 checkout and F9 Park Bill hold. Computes statutory HSN GST automatically and allocates oldest or earliest-expiring stock first.',
        shortcut: 'F1 Key',
      },
      {
        id: 'whatsapp-invoice',
        code: 'MOD-03',
        name: 'Auto WhatsApp Invoice PDF & Non-WA Manager',
        path: '/billing',
        badge: 'Auto Dispatch',
        badgeColor: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/80 dark:text-teal-300 dark:border-teal-700/60',
        summary: 'Automatically sends completed Tax Invoice PDFs to customer WhatsApp numbers and flags unsupported numbers.',
        detail: 'When delivery fails on a landline or non-WhatsApp mobile, NockBill flags the number for effortless replacement on the customer’s next counter visit.',
      },
      {
        id: 'returns',
        code: 'MOD-04',
        name: 'Sales Returns & Inbuilt PDF Viewer',
        path: '/returns',
        badge: 'Auto-Restock',
        badgeColor: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/60',
        summary: 'Original invoice lookup, partial returns, batch restock, bill issuer audit trail, and in-app PDF viewer.',
        detail: 'Restores returned inventory cleanly, adjusts farmer Khata credit balances automatically, and opens invoices or reports in an inbuilt PDF viewer.',
      },
    ],
  },
  {
    id: 'card-khata',
    index: '02',
    title: 'Farmers Info AI, Leaderboard, Khata Ledgers & Form O',
    subtitle: 'AI demand predictions, top-buyer relationship tracking, credit recovery, and FCO 1985 compliance.',
    iconName: 'khata',
    themeColor: 'from-slate-950 via-emerald-950 to-slate-900',
    accentBorder: 'border-amber-500/40',
    features: [
      {
        id: 'farmers-info',
        code: 'MOD-05',
        name: 'Farmers Info, Crop Profile & AI Predictions',
        path: '/farmers',
        badge: 'AI Intelligence',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: 'Search 1,000+ paginated farmers with instant hover previews, crop profiles, molecule history, and invoice logs.',
        detail: 'AI analyzes purchase cadence and active molecules to predict upcoming reorder needs, flag chemical resistance risk, and draft personalized WhatsApp outreach.',
      },
      {
        id: 'leaderboard',
        code: 'MOD-06',
        name: 'Dedicated Customer Leaderboard',
        path: '/leaderboard',
        badge: 'Top Buyers',
        badgeColor: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/60',
        summary: 'Standalone top-purchasing farmer rankings by net spend, visit frequency, basket size, and recency.',
        detail: 'Paginated retention leaderboard with one-click WhatsApp outreach, non-WA phone cleanup, and CSV/PDF export.',
      },
      {
        id: 'farmer-khata',
        code: 'MOD-07',
        name: 'Farmer & Supplier Khata Ledgers',
        path: '/khata?tab=farmers',
        badge: 'Credit Recovery',
        badgeColor: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-700/60',
        summary: 'Farmer credit balances, partial repayments, distributor payables, and 1-click WhatsApp UPI payment reminders.',
        detail: 'Replaces paper credit books with atomic transaction locks, tracking both farmer credit recovery and distributor supplier dues.',
      },
      {
        id: 'shift-form-o',
        code: 'MOD-08',
        name: 'Shift Handover, Catalog & Statutory Form O',
        path: '/khata?tab=compliance',
        badge: 'Statutory FCO',
        badgeColor: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/60',
        summary: 'FCO 1985 Form O register, Form M pesticide log, cashier denomination closing, and 500+ agri catalog.',
        detail: 'Generates inspector-ready Form O & Form M PDFs and prevents cash till shrinkage during morning and evening shift handovers.',
      },
    ],
  },
  {
    id: 'card-inventory',
    index: '03',
    title: 'Complete 7-Tier Inventory with Regulated GST Slabs',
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
        id: 'inv-organic',
        code: 'MOD-14',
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
        code: 'MOD-15',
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
    title: 'WhatsApp Campaigns, Agri Doctor AI & Merchant Support',
    subtitle: 'Crop-stage WhatsApp broadcasts, ICAR-safe agronomic diagnosis, and direct support ticketing.',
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
        detail: 'Segment farmers by crop (Cotton, Paddy, Wheat, Chilli), village, or credit status and dispatch personalized reminders while managing non-WA contacts.',
      },
      {
        id: 'agri-doctor-ai',
        code: 'MOD-17',
        name: 'Agri Doctor Crop-Safety AI',
        path: '/dashboard',
        badge: 'ICAR Guardrailed',
        badgeColor: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/60',
        summary: 'Instant symptom diagnosis with phytotoxicity shields and unexpired in-stock product matching.',
        detail: 'Blocks unsafe herbicide mismatches (like 2,4-D on cotton or non-selective sprays on standing crops) and recommends safe 15L pump & per-acre dosages.',
      },
      {
        id: 'support-desk',
        code: 'MOD-18',
        name: 'In-App Support Ticket Desk',
        path: '/support',
        badge: 'Direct Helpdesk',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: 'Raise support requests directly inside your workspace and follow live responses from our engineering desk.',
        detail: 'Dedicated ticketing thread per store owner for GST setup, printer config, or billing queries—handled securely through an isolated admin portal.',
      },
    ],
  },
  {
    id: 'card-management',
    index: '05',
    title: 'Tally/Busy CA Exports, Purchases, Analytics & Staff RBAC',
    subtitle: 'GST slab reporting, one-click CA exports, FIFO landed costing, and granular role access.',
    iconName: 'management',
    themeColor: 'from-slate-950 via-purple-950 to-slate-900',
    accentBorder: 'border-purple-500/40',
    features: [
      {
        id: 'price-lists',
        code: 'MOD-19',
        name: 'Tiered Price Lists (Owner Locked)',
        path: '/price-lists',
        badge: 'Owner Locked',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: 'Multi-tier pricing rules: Farmer Retail, Cooperative Wholesale, Volume Discounts, and Sub-Dealer rates.',
        detail: 'Restricted to store owners. Prevents cashiers from altering negotiated wholesale or retail pricing margins at the counter.',
      },
      {
        id: 'purchases',
        code: 'MOD-20',
        name: 'Inward Purchases & Batch Refill',
        path: '/purchases',
        badge: 'FEFO / FIFO Stock',
        badgeColor: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-700/60',
        summary: 'Supplier purchase invoice entry, OCR bill scan, landed cost computation, and automatic batch creation.',
        detail: 'Records transport freight charges, distributor invoice numbers, manufacturing/expiry dates, and keeps multi-batch sell priority accurate.',
      },
      {
        id: 'reports',
        code: 'MOD-21',
        name: 'GST Slabs, Tally XML & Busy CA Export',
        path: '/reports',
        badge: 'GSTR & CA Ready',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/60',
        summary: '0%/5%/12%/18%/28% GST slab sales breakdown, bill issuer filter, GSTR-1/3B, Tally Prime XML & Busy Excel.',
        detail: 'One-click statutory exports for Sales, Purchases, Credit Notes, and Khata receipts so your Chartered Accountant avoids manual voucher re-entry.',
      },
      {
        id: 'analytics',
        code: 'MOD-22',
        name: 'Live Analytics & Credit Aging',
        path: '/analytics',
        badge: 'Real-Time Telemetry',
        badgeColor: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/80 dark:text-sky-300 dark:border-sky-700/60',
        summary: 'Category market share breakdowns, sales velocity curves, and aging credit recovery analytics.',
        detail: 'Visual telemetry of store margin performance, top buyer cohorts, seasonal demand curves, and inventory turnover ratios.',
      },
      {
        id: 'settings',
        code: 'MOD-23',
        name: 'Shop Management & Staff RBAC',
        path: '/settings',
        badge: 'Granular Access',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/80 dark:text-purple-300 dark:border-purple-700/60',
        summary: 'Role-based staff accounts, custom invoice templates, dynamic UPI QR, and statutory fertilizer/pesticide licenses.',
        detail: 'Control per-module permissions per staff member, switch 80mm thermal vs A4 templates, and configure automatic WhatsApp invoice sending.',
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

  // Pinned one-by-one Stacking Deck Scroller state
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const [deckProgress, setDeckProgress] = useState<number>(0);
  const deckTrackRef = useRef<HTMLDivElement | null>(null);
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

  // Defer decorative background video until genuine desktop interaction to keep initial payload lean
  const [enableAmbientVideo, setEnableAmbientVideo] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.innerWidth < 1024) return;
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })?.connection;
    const saveData = conn?.saveData === true;
    const slowNet = ['slow-2g', '2g', '3g'].includes((conn?.effectiveType || '').toLowerCase());
    if (prefersReducedMotion || saveData || slowNet) return;

    let activated = false;
    const activateVideo = () => {
      if (activated) return;
      activated = true;
      setEnableAmbientVideo(true);
      cleanup();
    };
    const onScroll = () => {
      if (window.scrollY > 160) {
        activateVideo();
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointerdown', activateVideo);
      window.removeEventListener('keydown', activateVideo);
      window.removeEventListener('scroll', onScroll);
    };

    window.addEventListener('pointerdown', activateVideo, { passive: true, once: true });
    window.addEventListener('keydown', activateVideo, { passive: true, once: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return cleanup;
  }, []);

  const scrollToDeckCard = (idx: number) => {
    const clampedIdx = Math.max(0, Math.min(STACKED_CARDS.length - 1, idx));
    setActiveCardIndex(clampedIdx);
    const track = deckTrackRef.current;
    if (!track || typeof window === 'undefined') return;
    const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight * 0.88);
    const trackTopAbs = window.scrollY + track.getBoundingClientRect().top - 72;
    const targetY =
      trackTopAbs + (clampedIdx / Math.max(1, STACKED_CARDS.length - 1)) * maxScroll;
    window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let frameId: number | null = null;
    const syncActiveStackCard = () => {
      frameId = null;
      const track = deckTrackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight * 0.88);
      const scrolled = Math.max(0, Math.min(maxScroll, -rect.top + 80));
      const rawProgress = (scrolled / maxScroll) * (STACKED_CARDS.length - 1);
      const clamped = Math.max(0, Math.min(STACKED_CARDS.length - 1, rawProgress));
      setDeckProgress(clamped);
      const nearest = Math.min(STACKED_CARDS.length - 1, Math.round(clamped));
      setActiveCardIndex((prev) => (prev === nearest ? prev : nearest));
    };

    const handleScroll = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(syncActiveStackCard);
      }
    };

    syncActiveStackCard();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, []);

  // Scroll-triggered 3D tilt-in reveal for every subcategory card inside Platform Features
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const cards = Array.from(document.querySelectorAll<HTMLElement>('.feature-tilt-card'));
    if (cards.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      cards.forEach((c) => c.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -32px 0px', threshold: 0.08 }
    );

    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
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
      <header className="fixed top-0 left-0 right-0 z-40 pl-[max(0.6rem,env(safe-area-inset-left,0px))] pr-[max(0.6rem,env(safe-area-inset-right,0px))] pt-[max(0.6rem,env(safe-area-inset-top,0px))] pb-2.5 sm:px-6 lg:px-8 sm:py-3.5 transition-all duration-300">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-1.5 sm:gap-4 min-w-0">
          {/* Brand Mark: Strictly NockBill */}
          <Link
            to="/"
            aria-label="NockBill Agri ERP Home"
            className="flex items-center gap-1.5 sm:gap-2.5 bg-white/95 dark:bg-slate-900/95 hover:bg-white dark:hover:bg-slate-900 backdrop-blur-md px-2.5 sm:px-4 py-1 sm:py-2 rounded-full border border-slate-200/80 dark:border-slate-700/80 shadow-sm transition-all group shrink-0"
          >
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-emerald-900 flex items-center justify-center text-emerald-200 shadow-inner shrink-0">
              <Sprout className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-300" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-baseline gap-1">
                <span className="font-['Grandstander'] font-black text-sm sm:text-xl text-emerald-950 dark:text-white leading-none tracking-tight">
                  Nock<span className="text-emerald-800 dark:text-emerald-400">Bill</span>
                </span>
                <span className="hidden sm:inline text-[10px] font-mono uppercase tracking-widest text-emerald-900 dark:text-emerald-300 font-black">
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

          {/* Right Action Buttons (Guaranteed fit down to 320px wide screens) */}
          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-amber-300 border border-slate-200/80 dark:border-slate-700/80 shadow-sm hover:bg-white dark:hover:bg-slate-800 transition-all cursor-pointer shrink-0"
            >
              {isDarkMode ? <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full font-bold text-[11px] sm:text-xs bg-emerald-800 text-white shadow-md hover:bg-emerald-900 transition-all whitespace-nowrap"
              >
                <span>Dashboard</span>
                <ArrowRight className="hidden sm:block w-3.5 h-3.5 shrink-0" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-[11px] sm:text-xs font-bold text-white bg-emerald-950/85 hover:bg-emerald-900 backdrop-blur-md border border-emerald-700/60 transition-all shadow-sm whitespace-nowrap"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  data-keep-light="true"
                  className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full font-bold text-[11px] sm:text-xs bg-white dark:bg-emerald-400 text-emerald-800 dark:text-emerald-950 shadow-md hover:bg-emerald-50 dark:hover:bg-emerald-300 border border-emerald-200 dark:border-emerald-300 transition-all transform hover:-translate-y-0.5 whitespace-nowrap"
                >
                  <span>Open Store</span>
                  <ArrowRight className="hidden sm:block w-3.5 h-3.5 text-emerald-800 dark:text-emerald-950 shrink-0" />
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
            decoding="async"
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

      {/* ─── COMPANY MISSION & VISION SECTION (Stats removed per user request) ─── */}
      <section id="mission-vision" className="cv-auto w-full py-16 px-4 sm:px-6 lg:px-8 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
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

      {/* ─── ALL PLATFORM FEATURES: PINNED ONE-BY-ONE STACKED DECK SCROLLER ──── */}
      <section id="platform-features" className="w-full py-12 sm:py-16 px-3 sm:px-6 lg:px-8 bg-[#faf8ff] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto">
          <div
            ref={deckTrackRef}
            style={{ height: `${STACKED_CARDS.length * 88}vh` }}
            className="relative"
          >
            <div className="sticky top-[3.75rem] sm:top-[4.25rem] h-[calc(100dvh-4rem)] sm:h-[calc(100dvh-4.75rem)] flex flex-col justify-between py-2 sm:py-4">
              {/* Compact Sticky Section Header */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-2.5 sm:gap-4 shrink-0">
                <div>
                  <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-700/60 font-mono text-[10px] sm:text-xs uppercase tracking-widest font-black mb-1.5">
                    <Layers className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>Deck 0{activeCardIndex + 1} / 0{STACKED_CARDS.length}</span>
                  </div>
                  <h2 className="font-['Grandstander'] text-2xl sm:text-4xl text-emerald-950 dark:text-white font-black tracking-tight leading-none">
                    All Platform Features
                  </h2>
                  <p className="text-slate-600 dark:text-slate-300 text-[11px] sm:text-sm mt-1 max-w-2xl">
                    Scroll down to step smoothly through Deck 01 → 0{STACKED_CARDS.length} one deck at a time.
                  </p>
                </div>

                {/* Quick Card Stepper */}
                <div className="flex items-center justify-between sm:justify-end gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {STACKED_CARDS.map((card, idx) => (
                      <button
                        key={card.id}
                        type="button"
                        aria-label={`Select feature deck ${card.index}: ${card.title}`}
                        onClick={() => scrollToDeckCard(idx)}
                        className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer shrink-0 ${
                          activeCardIndex === idx
                            ? 'bg-emerald-800 dark:bg-emerald-500 text-white dark:text-slate-950 shadow-sm ring-2 ring-emerald-500/30'
                            : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {card.index}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={activeCardIndex === 0}
                      onClick={() => scrollToDeckCard(activeCardIndex - 1)}
                      aria-label="Previous Feature Deck"
                      className="px-2 py-1 rounded-lg text-[11px] font-bold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={activeCardIndex === STACKED_CARDS.length - 1}
                      onClick={() => scrollToDeckCard(activeCardIndex + 1)}
                      aria-label="Next Feature Deck"
                      className="px-2 py-1 rounded-lg text-[11px] font-bold border border-emerald-600 bg-emerald-700 text-white disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>

              {/* Pinned One-By-One Deck Viewport */}
              <div className="relative flex-1 min-h-0 mt-2.5 sm:mt-4 overflow-hidden rounded-3xl">
                {STACKED_CARDS.map((card, cardIdx) => {
                  const baseIdx = Math.min(STACKED_CARDS.length - 2, Math.floor(deckProgress));
                  const localFrac = Math.max(0, Math.min(1, deckProgress - baseIdx));
                  const isPassed = cardIdx < baseIdx;
                  const isBase = cardIdx === baseIdx;
                  const isIncoming = cardIdx === baseIdx + 1;
                  const isFuture = cardIdx > baseIdx + 1;

                  let translateY = '0%';
                  let scaleVal = 1;
                  let opacityVal = 1;
                  let pointerMode: 'auto' | 'none' = 'auto';

                  if (isPassed) {
                    const depth = Math.min(3, baseIdx - cardIdx + localFrac);
                    translateY = `${-(depth * 6).toFixed(1)}px`;
                    scaleVal = Number((1 - depth * 0.032).toFixed(3));
                    opacityVal = Math.max(0.45, Number((1 - depth * 0.22).toFixed(2)));
                    pointerMode = 'none';
                  } else if (isBase) {
                    translateY = `${-(localFrac * 6).toFixed(1)}px`;
                    scaleVal = Number((1 - localFrac * 0.032).toFixed(3));
                    opacityVal = Number((1 - localFrac * 0.14).toFixed(2));
                    pointerMode = localFrac > 0.55 ? 'none' : 'auto';
                  } else if (isIncoming) {
                    const slidePct = (1 - localFrac) * 105;
                    translateY = `${slidePct.toFixed(2)}%`;
                    opacityVal = localFrac > 0.01 ? 1 : 0;
                    pointerMode = localFrac >= 0.45 ? 'auto' : 'none';
                  } else if (isFuture) {
                    translateY = '112%';
                    opacityVal = 0;
                    pointerMode = 'none';
                  }

                  const isSelected = activeCardIndex === cardIdx;
                  const cardRevealed = isBase || isIncoming;

                  return (
                    <div
                      key={card.id}
                      id={`stack-anchor-${card.id}`}
                      ref={(el) => {
                        stackCardRefs.current[cardIdx] = el;
                      }}
                      style={
                        {
                          '--stack-index': cardIdx,
                          zIndex: 10 + cardIdx,
                          transform: `translate3d(0, ${translateY}, 0) scale(${scaleVal})`,
                          opacity: opacityVal,
                          pointerEvents: pointerMode,
                        } as React.CSSProperties
                      }
                      className={`stacking-feature-card absolute inset-0 rounded-3xl border origin-top flex flex-col overflow-hidden ${
                        isSelected
                          ? `bg-white dark:bg-slate-900 shadow-2xl ${card.accentBorder} ring-2 ring-emerald-500/35`
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xl'
                      }`}
                    >
                      {/* Stacked Card Header Strip */}
                      <button
                        type="button"
                        onClick={() => scrollToDeckCard(cardIdx)}
                        className={`stacking-deck-header w-full text-left px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between cursor-pointer border-b shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white border-emerald-800/60'
                            : 'bg-gradient-to-r from-slate-800 via-slate-900 to-emerald-950/90 text-white border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-black text-xs shrink-0 shadow-sm ${
                              isSelected
                                ? 'bg-emerald-400 text-emerald-950'
                                : 'bg-emerald-900 text-emerald-200 border border-emerald-500/40'
                            }`}
                          >
                            {card.index}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs sm:text-base font-bold tracking-tight text-white truncate">
                              {card.title}
                            </h3>
                            <p className="text-[10px] sm:text-[11px] text-emerald-200/85 truncate">
                              {card.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full hidden sm:inline bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                            {card.features.length} Modules
                          </span>
                        </div>
                      </button>

                      {/* Inner Scannable Deck Body */}
                      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 content-start">
                        {card.features.map((feat, fIdx) => (
                          <article
                            key={feat.id}
                            style={{ '--tilt-delay': `${Math.min(fIdx, 4) * 40}ms` } as React.CSSProperties}
                            className={`feature-tilt-card ${cardRevealed ? 'is-visible' : ''} rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/85 dark:bg-slate-800/85 p-3 flex flex-col justify-between gap-2 shadow-xs hover:shadow-md hover:border-emerald-300 dark:hover:border-emerald-600/70`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10px] font-black text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950 px-1.5 py-0.5 rounded">
                                    {feat.code}
                                  </span>
                                  <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full border ${feat.badgeColor}`}>
                                    {feat.badge}
                                  </span>
                                  {feat.gstRate && (
                                    <span className="text-[9px] font-mono font-black px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/90 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60">
                                      GST: {feat.gstRate}
                                    </span>
                                  )}
                                  {feat.shortcut && (
                                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
                                      {feat.shortcut}
                                    </span>
                                  )}
                                </div>
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                              </div>

                              <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                                {feat.name}
                              </h4>

                              <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug line-clamp-3">
                                {feat.summary}
                              </p>
                            </div>

                            <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[10px]">
                              <code className="font-mono text-slate-600 dark:text-emerald-300 font-semibold truncate">
                                {feat.path}
                              </code>
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                <Zap className="w-3 h-3" /> Ready
                              </span>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── PUBLIC AGRI DOCTOR ADVISORY & UPCOMING AI INTEGRATION ───────────── */}
      <section id="agri-doctor-section" className="cv-auto w-full py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors">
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
                  Farmers, students, and growers can ask any question about crop symptoms, soil pH, NPK fertilizer scheduling, pest management, irrigation, or organic farming. Off-topic non-agricultural questions are strictly declined.
                </p>

                <div className="space-y-2 pt-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-300 font-bold block">
                    Try an Agriculture Question:
                  </span>
                  <div className="flex flex-col gap-2">
                    {[
                      'Why do paddy lower leaves turn rusty brown 3 weeks after transplanting?',
                      'Upward vs downward leaf curl in chilli — what causes each and how to treat?',
                      'How do I prevent damping-off mold in tomato nursery trays safely?',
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
                      placeholder="Ask about crop diseases, pests, soil pH, fertilizers, seeds, organic farming, or irrigation..."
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
                      aria-label={`Share via WhatsApp: ${adv.pest} on ${adv.crop} advisory`}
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
      <footer className="cv-auto w-full bg-emerald-950 text-slate-100 pt-16 pb-12 border-t border-white/10">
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
      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] z-50 flex flex-col items-end gap-2 group">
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
