import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Scan,
  Search,
  Plus,
  Trash2,
  Printer,
  RotateCcw,
  User,
  Phone,
  CreditCard,
  QrCode,
  IndianRupee,
  CheckCircle,
  AlertCircle,
  Sparkles,
  Barcode,
  Zap,
  Package,
  Eraser,
  Sprout,
  X,
  ChevronRight,
  ShieldCheck,
  Send,
  Smartphone,
  Layers,
  ArrowUpDown,
  FileCheck2,
  CheckCircle2,
  MapPin,
  Clock,
  History,
  Pencil,
  Radio,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  Wallet
} from 'lucide-react';
import { productsApi, salesApi, khataApi, settingsApi, getErrorMessage } from '../api';
import { Product, ProductVariant, ProductBatch, SaleItem, Sale, FarmerLookupResponse } from '../types';
import { useShop } from '../context/ShopContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { CameraScannerModal } from '../components/ocr/CameraScannerModal';
import { InvoiceReceiptModal } from '../components/billing/InvoiceReceiptModal';
import { AgriDoctorModal } from '../components/billing/AgriDoctorModal';
import { MetricInfoTooltip } from '../components/common/MetricInfoTooltip';
import {
  INVENTORY_CATEGORIES,
  getCategoryConfig,
  normalizeCategory,
  sortBatchesByCategoryRule,
} from '../config/inventoryCategories';
import {
  safeNumber,
  safeString,
  formatCurrency,
  sanitizeTextInput as sanitizeText,
  sanitizeCodeInput as sanitizeCode,
  sanitizePhoneInput,
  isValidPhone,
  generateBillIdempotencyKey,
  mergeProductSearchResults,
} from '../utils/formatters';

type PaymentType = 'Cash' | 'UPI' | 'Card' | 'Credit' | 'Split';
interface PaymentSplit {
  method: PaymentType;
  amount: number;
}

interface ParkedBill {
  id: string;
  label: string;
  parkedAt: string;
  cart: SaleItem[];
  customerPhone: string;
  customerName: string;
  customerAddress: string;
  customerAadhar: string;
  customerGstin: string;
  customerCrops: string[];
  isWalkIn: boolean;
  selectedTender: PaymentType;
  splitCash: string;
  splitUpi: string;
  splitCredit: string;
  billDiscountMode: 'PERCENT' | 'AMOUNT';
  billDiscountInput: string;
  isInterstate: boolean;
}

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
  'Microgreens',
];

const getSellableBatches = (product: Product): ProductBatch[] =>
  sortBatchesByCategoryRule(product.batches ?? [], product.category);

const getInStockSellableBatches = (product: Product): ProductBatch[] =>
  getSellableBatches(product).filter((b) => (b.current_stock ?? 0) > 0);

const getBatchRecommendationReason = (
  batch: ProductBatch,
  category?: string | null
): string => {
  if (normalizeCategory(category) === 'Others' || !batch.expiry_date) {
    return 'Oldest Stock First (FIFO)';
  }
  return `Earliest Expiry First (FEFO • Exp: ${batch.expiry_date})`;
};

export const BillingPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { settings } = useShop();
  const { showToast } = useToast();

  // ─── CUSTOMER / FARMER STATE ────────────────────────────────────────────────
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerAadhar, setCustomerAadhar] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerCrops, setCustomerCrops] = useState<string[]>([]);
  const [isFarmerEditing, setIsFarmerEditing] = useState(false);
  const [isWalkIn, setIsWalkIn] = useState(true);
  const [isSearchingFarmer, setIsSearchingFarmer] = useState(false);
  const [waUnsupportedInfo, setWaUnsupportedInfo] = useState<{ phone: string; reason: string } | null>(null);
  const [showReplacePhoneForm, setShowReplacePhoneForm] = useState(false);
  const [replacementPhoneInput, setReplacementPhoneInput] = useState('');
  const [isUpdatingPhone, setIsUpdatingPhone] = useState(false);
  const [isHistorySidebarOpen, setIsHistorySidebarOpen] = useState(false);
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>([]);

  // Returning Customer Profile & Purchase History from Backend
  const [customerLookup, setCustomerLookup] = useState<FarmerLookupResponse | null>(null);

  // ─── CART & INVENTORY STATE ─────────────────────────────────────────────────
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [inventory, setInventory] = useState<Product[]>([]);
  const [frequentlySold, setFrequentlySold] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [selectedCategoryChip, setSelectedCategoryChip] = useState<string>('ALL');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState<string | null>(null);
  const [barcodeError, setBarcodeError] = useState(false);

  // ─── PAYMENT & BILL SETTINGS ────────────────────────────────────────────────
  const [selectedTender, setSelectedTender] = useState<PaymentType>('UPI');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [splitCash, setSplitCash] = useState<string>('');
  const [splitUpi, setSplitUpi] = useState<string>('');
  const [splitCredit, setSplitCredit] = useState<string>('');
  const [paymentSplits, setPaymentSplits] = useState<PaymentSplit[]>([{ method: 'UPI', amount: 0 }]);
  const [isInterstate, setIsInterstate] = useState(false);
  const [autoSendWhatsApp, setAutoSendWhatsApp] = useState(true);
  const [billDiscountMode, setBillDiscountMode] = useState<'PERCENT' | 'AMOUNT'>('PERCENT');
  const [billDiscountInput, setBillDiscountInput] = useState<string>('');

  // ─── MODALS & SELECTION STATE ───────────────────────────────────────────────
  const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);
  const [batchPickerProduct, setBatchPickerProduct] = useState<{
    product: Product;
    variant?: ProductVariant;
  } | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isAgriDoctorOpen, setIsAgriDoctorOpen] = useState(false);
  const [savedSale, setSavedSale] = useState<Sale | null>(null);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [billIdempotencyKey, setBillIdempotencyKey] = useState<string>(() =>
    generateBillIdempotencyKey()
  );

  const omnibarInputRef = useRef<HTMLInputElement>(null);
  const omnibarContainerRef = useRef<HTMLDivElement>(null);
  const isOwnerUser = (user?.role || '').toLowerCase() === 'owner';

  // Close omnibar dropdown automatically when clicking outside (Requirement #1)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (omnibarContainerRef.current && !omnibarContainerRef.current.contains(e.target as Node)) {
        setSearchResults([]);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ─── TAX & LINE CALCULATIONS ────────────────────────────────────────────────
  const calculateItemTaxes = (
    price: number,
    qty: number,
    discountPercent: number,
    gstRate: number,
    interstate: boolean,
    discountAmountOverride?: number,
    discountMode: 'PERCENT' | 'AMOUNT' = 'PERCENT'
  ) => {
    const gross = Math.round(price * qty * 100) / 100;
    const discountAmt =
      discountMode === 'AMOUNT'
        ? Math.min(gross, Math.max(0, Math.round((discountAmountOverride || 0) * 100) / 100))
        : Math.min(gross, Math.max(0, Math.round(((gross * Math.min(100, Math.max(0, discountPercent))) / 100) * 100) / 100));
    const netGross = Math.max(0, Math.round((gross - discountAmt) * 100) / 100);
    const taxable = netGross / (1 + gstRate / 100);
    const totalTax = netGross - taxable;

    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (interstate) {
      igst = totalTax;
    } else {
      cgst = totalTax / 2;
      sgst = totalTax / 2;
    }

    return {
      discount_amount: Math.round(discountAmt * 100) / 100,
      taxable_amount: Math.round(taxable * 100) / 100,
      cgst_amount: Math.round(cgst * 100) / 100,
      sgst_amount: Math.round(sgst * 100) / 100,
      igst_amount: Math.round(igst * 100) / 100,
      total_amount: Math.round(netGross * 100) / 100,
    };
  };

  // ─── FARMER MOBILE NUMBER LOOKUP (Automatic on 10 Digits) ───────────────────
  const handleFarmerPhoneChange = (rawInput: string) => {
    const val = sanitizePhoneInput(rawInput);
    if (val === customerPhone) return;
    setCustomerPhone(val);
    setCustomerLookup(null);
    setWaUnsupportedInfo(null);
    setShowReplacePhoneForm(false);
    setReplacementPhoneInput('');
    setCustomerName('');
    setCustomerAddress('');
    setCustomerAadhar('');
    setCustomerGstin('');
    setCustomerCrops([]);
    setIsFarmerEditing(false);
    setIsWalkIn(val.length === 0);
  };

  const handleReplaceUnsupportedPhone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const oldClean = sanitizePhoneInput(waUnsupportedInfo?.phone || customerPhone);
    const newClean = sanitizePhoneInput(replacementPhoneInput);
    if (newClean.length !== 10 || !isValidPhone(newClean)) {
      setErrorMsg('Please enter a valid 10-digit WhatsApp-active mobile number.');
      return;
    }
    if (newClean === oldClean) {
      setErrorMsg('New mobile number must differ from the flagged number.');
      return;
    }
    setIsUpdatingPhone(true);
    setErrorMsg(null);
    try {
      await khataApi.updateCustomerPhone({
        old_phone: oldClean,
        new_phone: newClean,
        customer_name: customerName.trim() || undefined,
      });
      setWaUnsupportedInfo(null);
      setShowReplacePhoneForm(false);
      setReplacementPhoneInput('');
      setCustomerPhone(newClean);
      setIsWalkIn(false);
      showToast(`Updated customer mobile to +91 ${newClean} (WhatsApp enabled).`, 'success');
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to update customer mobile number.'));
    } finally {
      setIsUpdatingPhone(false);
    }
  };

  useEffect(() => {
    const cleanDigits = sanitizePhoneInput(customerPhone);
    if (cleanDigits.length !== 10) {
      setCustomerLookup(null);
      setWaUnsupportedInfo(null);
      setIsSearchingFarmer(false);
      return;
    }

    let active = true;
    setIsSearchingFarmer(true);
    setCustomerLookup(null);

    khataApi
      .lookupCustomer(cleanDigits)
      .then((res) => {
        if (!active) return;
        setIsSearchingFarmer(false);
        if (res?.whatsapp_unsupported) {
          setWaUnsupportedInfo({
            phone: cleanDigits,
            reason: res.whatsapp_failure_reason || 'Previously undeliverable on WhatsApp',
          });
        } else {
          setWaUnsupportedInfo(null);
        }
        if (res && res.found) {
          setCustomerLookup(res);
          setIsWalkIn(false);
          setCustomerName(res.customer_name || '');
          setCustomerAddress(res.customer_address || '');
          setCustomerAadhar(res.customer_aadhar || '');
          setCustomerGstin(res.customer_gstin || '');
          setCustomerCrops(Array.isArray(res.crops) ? res.crops : []);
          setIsHistorySidebarOpen(true);
          setIsFarmerEditing(false);
        } else {
          setCustomerLookup(null);
          setIsWalkIn(false);
          setCustomerName('');
          setCustomerAddress('');
          setCustomerAadhar('');
          setCustomerGstin('');
          setCustomerCrops([]);
          setIsFarmerEditing(true);
          if (document.activeElement?.id === 'farmer-mobile-input') {
            window.requestAnimationFrame(() => {
              document.getElementById('new-farmer-name-field')?.focus();
            });
          }
        }
      })
      .catch(() => {
        if (active) {
          setIsSearchingFarmer(false);
          setCustomerLookup(null);
          setIsWalkIn(false);
          setCustomerName('');
          setCustomerAddress('');
          setCustomerAadhar('');
          setCustomerGstin('');
          setIsFarmerEditing(true);
        }
      });

    return () => {
      active = false;
    };
  }, [customerPhone]);

  // ─── KEYBOARD SHORTCUTS (F1-F6, Enter, Escape) ──────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        omnibarInputRef.current?.focus();
        omnibarInputRef.current?.select();
      } else if (e.key === 'F2') {
        e.preventDefault();
        omnibarInputRef.current?.focus();
      } else if (e.key === 'F3') {
        e.preventDefault();
        setIsFarmerEditing((prev) => !prev);
      } else if (e.key === 'F4') {
        e.preventDefault();
        handleSelectTender('UPI');
      } else if (e.key === 'F5') {
        e.preventDefault();
        handleSelectTender('Cash');
      } else if (e.key === 'F6') {
        e.preventDefault();
        handleSelectTender('Credit');
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleParkCurrentBill();
      } else if (e.key === 'Escape') {
        if (batchPickerProduct) setBatchPickerProduct(null);
        else if (variantPickerProduct) setVariantPickerProduct(null);
        else if (isHistorySidebarOpen) setIsHistorySidebarOpen(false);
        else setSearchResults([]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [batchPickerProduct, variantPickerProduct]);

  // ─── LOAD REAL PRODUCTS & FREQUENTLY BOUGHT DATA ────────────────────────────
  const loadData = async () => {
    try {
      const [list, freq] = await Promise.all([
        productsApi.getAll().catch(() => []),
        salesApi.getFrequentlySold(8).catch(() => []),
      ]);
      setInventory(Array.isArray(list) ? list : []);
      setFrequentlySold(Array.isArray(freq) ? freq : []);
    } catch {
      setInventory([]);
      setFrequentlySold([]);
    }
  };

  useEffect(() => {
    if (user?.id) {
      void loadData();
    }

    const state = location.state as any;
    if (state?.pendingBillItem) {
      addItemToCart(state.pendingBillItem);
      navigate(location.pathname, { replace: true, state: null });
    } else if (Array.isArray(state?.stagedCartItems) && state.stagedCartItems.length > 0) {
      state.stagedCartItems.forEach((item: any) => addItemToCart(item));
      if (state.selectedTender) {
        setSelectedTender(state.selectedTender);
        if (state.selectedTender === 'Credit') {
          setIsWalkIn(false);
        }
      }
      if (state.customerPhone) {
        handleFarmerPhoneChange(String(state.customerPhone));
      }
      if (state.customerName) {
        setCustomerName(String(state.customerName));
      }
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [user?.id, location.state]);

  // ─── LIVE OMNIBAR SEARCH & CATEGORY CHIP FILTERING ──────────────────────────
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const invList = Array.isArray(inventory) ? inventory : [];

    if (!trimmed) {
      if (selectedCategoryChip !== 'ALL') {
        const byCat = invList
          .filter((p) => normalizeCategory(p.category) === selectedCategoryChip)
          .slice(0, 30);
        setSearchResults(byCat);
      } else {
        setSearchResults([]);
      }
      return;
    }
    const q = trimmed.toLowerCase();
    const filtered = invList.filter((p) => {
      if (selectedCategoryChip !== 'ALL' && normalizeCategory(p.category) !== selectedCategoryChip) {
        return false;
      }
      const pName = safeString(p.name || p.product_name).toLowerCase();
      const pTrade = safeString(p.trade_name).toLowerCase();
      const pCat = safeString(p.category).toLowerCase();
      const pBatch = safeString(p.batch_number || p.product_code).toLowerCase();
      const pHsn = safeString(p.hsn_code).toLowerCase();
      const pBarcode = safeString(p.barcode).toLowerCase();
      const pCompany = safeString(p.company_name).toLowerCase();
      const hasBatchMatch = (p.batches ?? []).some((b) =>
        safeString(b.batch_number).toLowerCase().includes(q)
      );
      return (
        pName.includes(q) ||
        pTrade.includes(q) ||
        pCat.includes(q) ||
        pBatch.includes(q) ||
        pHsn.includes(q) ||
        pBarcode.includes(q) ||
        pCompany.includes(q) ||
        hasBatchMatch
      );
    });

    const localSlice = filtered.slice(0, 30);
    setSearchResults(localSlice);

    if (trimmed.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void productsApi
        .search(trimmed)
        .then((remoteMatches) => {
          if (!cancelled && remoteMatches.length > 0) {
            const catFiltered =
              selectedCategoryChip === 'ALL'
                ? remoteMatches
                : remoteMatches.filter((p) => normalizeCategory(p.category) === selectedCategoryChip);
            setSearchResults(mergeProductSearchResults(localSlice, catFiltered, 30));
          }
        })
        .catch(() => {});
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, inventory, selectedCategoryChip]);

  // ─── BARCODE LOOKUP HANDLER ─────────────────────────────────────────────────
  const handleBarcodeLookup = async (codeToLookup?: string) => {
    const code = (codeToLookup || barcodeInput).trim();
    if (!code) return;

    setBarcodeStatus('Searching...');
    setBarcodeError(false);
    try {
      const product = await productsApi.getByBarcode(code);
      if (product) {
        setBarcodeStatus(`Found ${product.product_name || product.name}`);
        setTimeout(() => setBarcodeStatus(null), 2500);
        setBarcodeInput('');
        if (product.variants && product.variants.length > 1) {
          setVariantPickerProduct(product);
        } else {
          const matchedBatch = (product.batches || []).find(
            (b) =>
              (b.current_stock ?? 0) > 0 &&
              (b.batch_number || '').trim().toUpperCase() === code.toUpperCase()
          );
          addProductToCart(product, undefined, matchedBatch);
        }
      }
    } catch {
      setBarcodeError(true);
      setBarcodeStatus('Barcode not found in inventory');
      setTimeout(() => setBarcodeStatus(null), 3000);
    }
  };

  // ─── ADD PRODUCT TO CART (Auto-allocates priority FEFO/FIFO batch across all categories) ───
  const addProductToCart = (
    product: Product,
    variant?: ProductVariant,
    batch?: ProductBatch
  ) => {
    if (!variant && product.variants && product.variants.length > 1) {
      setVariantPickerProduct(product);
      return;
    }

    const inStockBatches = getInStockSellableBatches(product);
    if (!batch && inStockBatches.length > 1) {
      setBatchPickerProduct({ product, variant });
      return;
    }

    const activeBatches = inStockBatches.length > 0 ? inStockBatches : getSellableBatches(product);
    const selectedBatch = batch || activeBatches[0];
    const pName = variant
      ? `${product.product_name || product.name} (${variant.variant_name || `${variant.unit_size} ${variant.unit}`})`
      : product.product_name || product.name;

    const price = safeNumber(
      selectedBatch?.selling_price ||
        (variant ? variant.selling_price : undefined) ||
        product.selling_price,
      0
    );

    const mrp = safeNumber(
      selectedBatch?.mrp || (variant ? variant.mrp : undefined) || product.mrp,
      price
    );

    const unit = variant ? variant.unit : product.unit || 'Bags';
    const batchNo =
      selectedBatch?.batch_number || product.batch_number || product.product_code || 'DEFAULT';
    const expiryDate = selectedBatch?.expiry_date || product.expiry_date || undefined;
    const tradeName = selectedBatch?.trade_name || product.trade_name || undefined;
    const categoryGst = getCategoryConfig(product.category).defaultGstRate;

    addItemToCart({
      product_id: product.id,
      batch_id: selectedBatch?.id || undefined,
      product_name: pName,
      trade_name: tradeName,
      batch_number: batchNo,
      expiry_date: expiryDate,
      hsn_code: product.hsn_code || '',
      unit: unit,
      unit_price: price,
      mrp: mrp,
      gst_rate: product.gst_rate ?? categoryGst,
      quantity: 1,
    });
  };

  const addItemToCart = (item: Partial<SaleItem>) => {
    const price = safeNumber(item.unit_price ?? item.mrp, 0);
    const gstRate = safeNumber(item.gst_rate, 0);
    const qty = safeNumber(item.quantity, 1) || 1;
    const discountMode = item.discount_mode === 'AMOUNT' ? 'AMOUNT' : 'PERCENT';
    const discount = discountMode === 'PERCENT' ? safeNumber(item.discount_percent, 0) : 0;
    const discountAmtOverride = discountMode === 'AMOUNT' ? safeNumber(item.discount_amount, 0) : undefined;

    setCart((prevCart) => {
      const existingIndex = prevCart.findIndex(
        (c) =>
          c.product_id === item.product_id &&
          c.product_name === item.product_name &&
          c.batch_number === (item.batch_number || 'DEFAULT')
      );

      if (existingIndex >= 0) {
        const updated = [...prevCart];
        const existingItem = updated[existingIndex];
        const newQty = existingItem.quantity + qty;
        const mode = existingItem.discount_mode === 'AMOUNT' ? 'AMOUNT' : 'PERCENT';
        const updatedTaxes = calculateItemTaxes(
          existingItem.unit_price,
          newQty,
          mode === 'PERCENT' ? existingItem.discount_percent : 0,
          existingItem.gst_rate,
          isInterstate,
          mode === 'AMOUNT' ? existingItem.discount_amount : undefined,
          mode
        );
        updated[existingIndex] = {
          ...existingItem,
          quantity: newQty,
          ...updatedTaxes,
        };
        return updated;
      }

      const taxes = calculateItemTaxes(
        price,
        qty,
        discount,
        gstRate,
        isInterstate,
        discountAmtOverride,
        discountMode
      );
      const newItem: SaleItem = {
        product_id: item.product_id || 1,
        batch_id: item.batch_id,
        product_name: item.product_name || 'Agri Input Product',
        trade_name: item.trade_name,
        batch_number: item.batch_number || 'DEFAULT',
        expiry_date: item.expiry_date,
        hsn_code: item.hsn_code || '',
        unit: item.unit || 'Bags',
        quantity: qty,
        unit_price: price,
        mrp: item.mrp || price,
        discount_mode: discountMode,
        discount_percent: discount,
        discount_amount: taxes.discount_amount,
        taxable_amount: taxes.taxable_amount,
        gst_rate: gstRate,
        cgst_amount: taxes.cgst_amount,
        sgst_amount: taxes.sgst_amount,
        igst_amount: taxes.igst_amount,
        total_amount: taxes.total_amount,
      };
      return [...prevCart, newItem];
    });

    setSearchQuery('');
    setSelectedCategoryChip('ALL');
    setSearchResults([]);
  };

  const updateCartItemQty = (index: number, newQty: number) => {
    if (newQty <= 0) {
      removeFromCart(index);
      return;
    }
    const updated = [...cart];
    const item = updated[index];
    const mode = item.discount_mode === 'AMOUNT' ? 'AMOUNT' : 'PERCENT';
    const taxes = calculateItemTaxes(
      item.unit_price,
      newQty,
      mode === 'PERCENT' ? item.discount_percent : 0,
      item.gst_rate,
      isInterstate,
      mode === 'AMOUNT' ? item.discount_amount : undefined,
      mode
    );
    updated[index] = {
      ...item,
      quantity: newQty,
      ...taxes,
    };
    setCart(updated);
  };

  const updateCartItemDiscount = (
    index: number,
    mode: 'PERCENT' | 'AMOUNT',
    rawValue: number
  ) => {
    setCart((prev) => {
      const updated = [...prev];
      const item = updated[index];
      if (!item) return prev;
      const numeric = Number.isNaN(rawValue) ? 0 : Math.max(0, rawValue);
      const nextPct = mode === 'PERCENT' ? Math.min(100, numeric) : 0;
      const nextAmtOverride = mode === 'AMOUNT' ? numeric : undefined;
      const taxes = calculateItemTaxes(
        item.unit_price,
        item.quantity,
        nextPct,
        item.gst_rate,
        isInterstate,
        nextAmtOverride,
        mode
      );
      updated[index] = {
        ...item,
        discount_mode: mode,
        discount_percent: nextPct,
        ...taxes,
      };
      return updated;
    });
  };

  const updateCartItemBatch = (index: number, nextBatchId: number) => {
    setCart((prev) => {
      const updated = [...prev];
      const item = updated[index];
      if (!item) return prev;
      const catalogProduct = inventory.find((p) => p.id === item.product_id);
      if (!catalogProduct) return prev;
      const sellable = getInStockSellableBatches(catalogProduct);
      const nextBatch = sellable.find((b) => b.id === nextBatchId);
      if (!nextBatch) return prev;

      const nextPrice = safeNumber(nextBatch.selling_price, item.unit_price) || item.unit_price;
      const nextMrp = safeNumber(nextBatch.mrp || nextBatch.selling_price, nextPrice) || nextPrice;
      const mode = item.discount_mode === 'AMOUNT' ? 'AMOUNT' : 'PERCENT';
      const taxes = calculateItemTaxes(
        nextPrice,
        item.quantity,
        mode === 'PERCENT' ? item.discount_percent : 0,
        item.gst_rate,
        isInterstate,
        mode === 'AMOUNT' ? item.discount_amount : undefined,
        mode
      );
      updated[index] = {
        ...item,
        batch_id: nextBatch.id,
        batch_number: nextBatch.batch_number,
        expiry_date: nextBatch.expiry_date || undefined,
        trade_name: nextBatch.trade_name || item.trade_name,
        unit_price: nextPrice,
        mrp: nextMrp,
        ...taxes,
      };
      return updated;
    });
  };

  const removeFromCart = (index: number) => {
    setCart(cart.filter((_, i) => i !== index));
  };

  const clearBill = () => {
    setCart([]);
    setCustomerPhone('');
    setCustomerName('');
    setCustomerAddress('');
    setCustomerAadhar('');
    setCustomerGstin('');
    setCustomerCrops([]);
    setCustomerLookup(null);
    setIsFarmerEditing(false);
    setIsHistorySidebarOpen(false);
    setIsWalkIn(true);
    setWaUnsupportedInfo(null);
    setShowReplacePhoneForm(false);
    setReplacementPhoneInput('');
    setErrorMsg(null);
    setCashTendered('');
    setSplitCash('');
    setSplitUpi('');
    setSplitCredit('');
    setBillDiscountMode('PERCENT');
    setBillDiscountInput('');
    setBillIdempotencyKey(generateBillIdempotencyKey());
  };

  const toggleCustomerCrop = (cropName: string) => {
    setCustomerCrops((prev) =>
      prev.some((c) => c.toLowerCase() === cropName.toLowerCase())
        ? prev.filter((c) => c.toLowerCase() !== cropName.toLowerCase())
        : [...prev, cropName]
    );
  };

  const buildCurrentParkedSnapshot = (): ParkedBill => ({
    id: `park-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label:
      customerName.trim() ||
      (customerPhone ? `+91 ${customerPhone}` : `Counter Cart #${parkedBills.length + 1}`),
    parkedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    cart,
    customerPhone,
    customerName,
    customerAddress,
    customerAadhar,
    customerGstin,
    customerCrops,
    isWalkIn,
    selectedTender,
    splitCash,
    splitUpi,
    splitCredit,
    billDiscountMode,
    billDiscountInput,
    isInterstate,
  });

  const handleParkCurrentBill = () => {
    if (cart.length === 0) {
      showToast('Add at least one item before parking a bill.', 'info');
      return;
    }
    const snapshot = buildCurrentParkedSnapshot();
    setParkedBills((prev) => [snapshot, ...prev].slice(0, 8));
    clearBill();
    showToast(`Parked bill for "${snapshot.label}". Ready for next customer.`, 'info');
  };

  const handleResumeParkedBill = (billId: string) => {
    const target = parkedBills.find((b) => b.id === billId);
    if (!target) return;
    let nextParked = parkedBills.filter((b) => b.id !== billId);
    if (cart.length > 0) {
      nextParked = [buildCurrentParkedSnapshot(), ...nextParked].slice(0, 8);
    }
    setParkedBills(nextParked);
    setCart(target.cart);
    setCustomerPhone(target.customerPhone);
    setCustomerName(target.customerName);
    setCustomerAddress(target.customerAddress);
    setCustomerAadhar(target.customerAadhar);
    setCustomerGstin(target.customerGstin);
    setCustomerCrops(target.customerCrops);
    setIsWalkIn(target.isWalkIn);
    setSelectedTender(target.selectedTender);
    setSplitCash(target.splitCash);
    setSplitUpi(target.splitUpi);
    setSplitCredit(target.splitCredit);
    setBillDiscountMode(target.billDiscountMode);
    setBillDiscountInput(target.billDiscountInput);
    setIsInterstate(target.isInterstate);
    setBillIdempotencyKey(generateBillIdempotencyKey());
    setErrorMsg(null);
    showToast(`Resumed bill for "${target.label}".`, 'success');
  };

  const handleDiscardParkedBill = (billId: string) => {
    setParkedBills((prev) => prev.filter((b) => b.id !== billId));
    showToast('Removed parked cart.', 'info');
  };

  const parseSplitInput = (raw: string): number => {
    const val = Number.parseFloat(raw);
    return Number.isNaN(val) || val < 0 ? 0 : Math.round(val * 100) / 100;
  };
  const parsedSplitCash = parseSplitInput(splitCash);
  const parsedSplitUpi = parseSplitInput(splitUpi);
  const parsedSplitCredit = parseSplitInput(splitCredit);
  const splitTotalAllocated = Math.round((parsedSplitCash + parsedSplitUpi + parsedSplitCredit) * 100) / 100;
  const hasKhataCredit =
    selectedTender === 'Credit' || (selectedTender === 'Split' && parsedSplitCredit > 0);

  const handleSelectTender = (tender: PaymentType) => {
    setSelectedTender(tender);
    if (tender === 'Credit') {
      setIsWalkIn(false);
    }
    if (tender === 'Split' && splitTotalAllocated === 0 && roundedGrandTotal > 0) {
      setSplitCash(String(roundedGrandTotal));
      setSplitUpi('');
      setSplitCredit('');
    }
    setPaymentSplits([{ method: tender, amount: roundedGrandTotal }]);
  };

  // Re-add a previously purchased product by the farmer
  const handleReaddPastProduct = (pastItem: any) => {
    const matched = inventory.find(
      (p) =>
        (pastItem.product_id && p.id === pastItem.product_id) ||
        (p.product_name || p.name || '').toLowerCase() === pastItem.product_name.toLowerCase()
    );
    if (matched) {
      addProductToCart(matched);
    } else {
      addItemToCart({
        product_id: pastItem.product_id || 1,
        product_name: pastItem.product_name,
        batch_number: pastItem.batch_number || 'DEFAULT',
        unit: pastItem.unit || 'Bags',
        unit_price: pastItem.unit_price,
        mrp: pastItem.unit_price,
        gst_rate: pastItem.gst_rate ?? 5,
        quantity: pastItem.quantity || 1,
      });
    }
  };

  // ─── TOTALS & MATH (Product-level + Overall Bill-level Discounts) ──────────
  const grossSubtotal = cart.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const totalItemDiscount = cart.reduce((sum, item) => sum + item.discount_amount, 0);
  const netAfterItemDiscounts = Math.max(0, cart.reduce((sum, item) => sum + item.total_amount, 0));

  const parsedBillDiscInput = Number.parseFloat(billDiscountInput);
  const safeBillDiscVal = Number.isNaN(parsedBillDiscInput) ? 0 : Math.max(0, parsedBillDiscInput);
  const clampedBillDiscPercent = billDiscountMode === 'PERCENT' ? Math.min(100, safeBillDiscVal) : 0;
  const overallBillDiscountAmount =
    !isOwnerUser || netAfterItemDiscounts <= 0 || safeBillDiscVal <= 0
      ? 0
      : billDiscountMode === 'PERCENT'
      ? Math.min(
          netAfterItemDiscounts,
          Math.round(((netAfterItemDiscounts * clampedBillDiscPercent) / 100) * 100) / 100
        )
      : Math.min(netAfterItemDiscounts, Math.round(safeBillDiscVal * 100) / 100);

  const totalClearanceDiscount = Math.round((totalItemDiscount + overallBillDiscountAmount) * 100) / 100;

  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  if (cart.length > 0) {
    let allocatedBillDisc = 0;
    let largestIdx = 0;
    for (let i = 1; i < cart.length; i += 1) {
      if (cart[i].total_amount > cart[largestIdx].total_amount) largestIdx = i;
    }
    const lineTotalsAfterBill = cart.map((item, idx) => {
      if (overallBillDiscountAmount <= 0 || netAfterItemDiscounts <= 0 || idx === largestIdx) {
        return item.total_amount;
      }
      const share = Math.min(
        item.total_amount,
        Math.round(((overallBillDiscountAmount * item.total_amount) / netAfterItemDiscounts) * 100) / 100
      );
      allocatedBillDisc += share;
      return Math.max(0, Math.round((item.total_amount - share) * 100) / 100);
    });
    if (overallBillDiscountAmount > 0 && netAfterItemDiscounts > 0) {
      const remShare = Math.min(
        lineTotalsAfterBill[largestIdx],
        Math.max(0, Math.round((overallBillDiscountAmount - allocatedBillDisc) * 100) / 100)
      );
      lineTotalsAfterBill[largestIdx] = Math.max(
        0,
        Math.round((lineTotalsAfterBill[largestIdx] - remShare) * 100) / 100
      );
    }

    cart.forEach((item, idx) => {
      const finalLineTotal = lineTotalsAfterBill[idx];
      const gstRate = safeNumber(item.gst_rate, 0);
      const taxable =
        gstRate > 0 ? Math.round((finalLineTotal / (1 + gstRate / 100)) * 100) / 100 : finalLineTotal;
      const tax = Math.round((finalLineTotal - taxable) * 100) / 100;
      totalTaxable += taxable;
      if (isInterstate) {
        totalIgst += tax;
      } else {
        const half = Math.round((tax / 2) * 100) / 100;
        totalCgst += half;
        totalSgst += Math.round((tax - half) * 100) / 100;
      }
    });
  }

  const rawGrandTotal = Math.max(0, netAfterItemDiscounts - overallBillDiscountAmount);
  const roundedGrandTotal = Math.round(rawGrandTotal);
  const roundOff = Math.round((roundedGrandTotal - rawGrandTotal) * 100) / 100;
  const splitRemaining = Math.round((roundedGrandTotal - splitTotalAllocated) * 100) / 100;

  const fillRemainingSplitLeg = (leg: 'Cash' | 'UPI' | 'Credit') => {
    const rem = Math.max(0, roundedGrandTotal - splitTotalAllocated);
    if (rem <= 0) return;
    if (leg === 'Cash') setSplitCash(String(Math.round((parsedSplitCash + rem) * 100) / 100));
    if (leg === 'UPI') setSplitUpi(String(Math.round((parsedSplitUpi + rem) * 100) / 100));
    if (leg === 'Credit') {
      setIsWalkIn(false);
      setSplitCredit(String(Math.round((parsedSplitCredit + rem) * 100) / 100));
    }
  };

  const resistanceWarnings = React.useMemo(() => {
    const riskMolecules = (customerLookup?.used_molecules || []).filter((m) => m.resistance_risk);
    if (!riskMolecules.length || !cart.length) return [];
    const hits: Array<{ itemName: string; molecule: string; daysAgo: number }> = [];
    for (const item of cart) {
      const targetText = `${item.trade_name || ''} ${item.product_name || ''}`.toLowerCase();
      const matched = riskMolecules.find((m) => {
        const mol = m.molecule.toLowerCase();
        return targetText.includes(mol) || mol.includes((item.trade_name || item.product_name).toLowerCase());
      });
      if (matched) {
        hits.push({
          itemName: item.product_name,
          molecule: matched.molecule,
          daysAgo: matched.days_since_last_use,
        });
      }
    }
    return hits;
  }, [cart, customerLookup?.used_molecules]);

  // Change Return for Cash
  const numericCashTendered = Number.parseFloat(cashTendered) || 0;
  const changeDue = Math.max(0, numericCashTendered - roundedGrandTotal);

  // Dynamic SVG UPI QR Code
  const [posUpiQrSvg, setPosUpiQrSvg] = useState<string | null>(null);
  const upiQrAmount =
    selectedTender === 'Split' ? parsedSplitUpi : selectedTender === 'UPI' ? roundedGrandTotal : 0;
  useEffect(() => {
    const vpa = (settings.upi_id || '').trim();
    if (!vpa || cart.length === 0 || upiQrAmount <= 0) {
      setPosUpiQrSvg(null);
      return;
    }
    let active = true;
    settingsApi
      .getUpiQr({
        amount: upiQrAmount,
        invoice_number: `${settings.invoice_prefix || 'INV'}-POS`,
        upi_id: vpa,
      })
      .then((res) => {
        if (active && res?.qr_svg_data_uri) {
          setPosUpiQrSvg(res.qr_svg_data_uri);
        }
      })
      .catch(() => {
        if (active) setPosUpiQrSvg(null);
      });
    return () => {
      active = false;
    };
  }, [settings.upi_id, settings.invoice_prefix, cart.length, upiQrAmount]);

  // ─── FINALIZE SALE & PRINT ESC/POS THERMAL RECEIPT ───────────────────────────
  const handleSaveAndPrint = async () => {
    if (cart.length === 0) {
      setErrorMsg('Please add at least one product to the staged bill.');
      return;
    }

    if (selectedTender === 'Split' && Math.abs(splitTotalAllocated - roundedGrandTotal) > 0.5) {
      setErrorMsg(
        `Split payment total (₹${formatCurrency(splitTotalAllocated)}) must match Net Payable (₹${formatCurrency(roundedGrandTotal)}). Remaining: ₹${formatCurrency(splitRemaining)}.`
      );
      return;
    }

    const cleanPhone = sanitizePhoneInput(customerPhone);
    const requiresMobile = hasKhataCredit;
    if (requiresMobile && (cleanPhone.length !== 10 || !isValidPhone(cleanPhone))) {
      setIsWalkIn(false);
      setErrorMsg(
        'Mobile number is required for Khata (Credit) billing. Enter a valid 10-digit mobile number to proceed.'
      );
      document.getElementById('farmer-mobile-input')?.focus();
      return;
    }
    if (!requiresMobile && !isWalkIn && cleanPhone.length > 0 && (cleanPhone.length < 10 || !isValidPhone(cleanPhone))) {
      setErrorMsg('Please enter a valid 10-digit mobile number or clear the mobile field to skip.');
      document.getElementById('farmer-mobile-input')?.focus();
      return;
    }
    if ((requiresMobile || (!isWalkIn && cleanPhone.length === 10)) && !customerLookup?.found && !customerName.trim()) {
      setIsFarmerEditing(true);
      setErrorMsg(`Please enter Farmer Full Name for mobile number +91 ${cleanPhone}.`);
      window.requestAnimationFrame(() => {
        document.getElementById('new-farmer-name-field')?.focus();
      });
      return;
    }

    setErrorMsg(null);
    setIsSaving(true);

    const effectiveWalkIn = !requiresMobile && (isWalkIn || cleanPhone.length === 0);
    const activeSplits: PaymentSplit[] =
      selectedTender === 'Split'
        ? ([
            ...(parsedSplitCash > 0 ? [{ method: 'Cash' as PaymentType, amount: parsedSplitCash }] : []),
            ...(parsedSplitUpi > 0 ? [{ method: 'UPI' as PaymentType, amount: parsedSplitUpi }] : []),
            ...(parsedSplitCredit > 0 ? [{ method: 'Credit' as PaymentType, amount: parsedSplitCredit }] : []),
          ] as PaymentSplit[])
        : [{ method: selectedTender, amount: roundedGrandTotal }];

    const salePayload = {
      idempotency_key: billIdempotencyKey,
      customer_name: sanitizeText(customerName, 120) || (effectiveWalkIn ? 'Walk-in Cash Customer' : 'Farmer'),
      customer_phone: cleanPhone || undefined,
      customer_address: sanitizeText(customerAddress, 300),
      customer_aadhar: customerAadhar.replace(/\D/g, '').slice(0, 12),
      customer_gstin: sanitizeCode(customerGstin, 15, true),
      customer_crops: customerCrops.length > 0 ? customerCrops.join(', ') : undefined,
      payment_method: selectedTender === 'Split' ? 'SPLIT' : selectedTender,
      payment_mode: selectedTender === 'Split' ? 'SPLIT' : selectedTender,
      ...(selectedTender === 'Split'
        ? {
            cash_paid: parsedSplitCash,
            upi_paid: parsedSplitUpi,
            credit_amount: parsedSplitCredit,
          }
        : {}),
      payment_details: JSON.stringify(activeSplits),
      is_interstate: isInterstate,
      subtotal: Math.round(grossSubtotal * 100) / 100,
      total_discount: Math.round(totalClearanceDiscount * 100) / 100,
      bill_discount_percent:
        isOwnerUser && billDiscountMode === 'PERCENT' ? clampedBillDiscPercent : 0,
      bill_discount_amount:
        isOwnerUser && billDiscountMode === 'AMOUNT' ? overallBillDiscountAmount : 0,
      total_taxable: Math.round(totalTaxable * 100) / 100,
      total_cgst: Math.round(totalCgst * 100) / 100,
      total_sgst: Math.round(totalSgst * 100) / 100,
      total_igst: Math.round(totalIgst * 100) / 100,
      round_off: roundOff,
      grand_total: roundedGrandTotal,
      items: cart.map((item) => ({
        product_id: item.product_id,
        batch_id: item.batch_id,
        product_name: item.product_name,
        trade_name: item.trade_name,
        batch_number: item.batch_number,
        expiry_date: item.expiry_date,
        hsn_code: item.hsn_code,
        unit: item.unit,
        quantity: item.quantity,
        price: item.unit_price,
        unit_price: item.unit_price,
        mrp: item.mrp,
        discount_percent: item.discount_mode === 'AMOUNT' ? 0 : item.discount_percent,
        discount_amount: item.discount_amount,
        taxable_amount: item.taxable_amount,
        gst_rate: item.gst_rate,
        cgst_amount: item.cgst_amount,
        sgst_amount: item.sgst_amount,
        igst_amount: item.igst_amount,
        total_amount: item.total_amount,
      })),
    };

    try {
      const response = await salesApi.create(salePayload);
      const wa = response.whatsapp_dispatch;
      if (wa?.sent) {
        showToast(`Invoice #${response.invoice_number} PDF auto-sent via WhatsApp to +91 ${wa.phone}.`, 'success');
      } else if (wa?.whatsapp_unsupported) {
        showToast(wa.message, 'warning');
      } else if (wa?.status === 'READY_CLIENT_SHARE' && autoSendWhatsApp && wa.phone) {
        showToast(`Invoice PDF prepared for WhatsApp (+91 ${wa.phone}). Tap WhatsApp PDF on the receipt to send.`, 'info');
      }
      setSavedSale(response);
      setIsReceiptOpen(true);
      clearBill();
    } catch (err: any) {
      setErrorMsg(`Could not finalize bill: ${getErrorMessage(err, 'Failed to save bill')}`);
    } finally {
      setIsSaving(false);
    }
  };

  const userName = user?.full_name || user?.username || 'Cashier Counter';
  const shopName = settings.shop_name || 'Agro Kendra';
  const upiId = (settings.upi_id || 'store@upi').trim();

  return (
    <div className="w-full min-h-screen bg-surface font-sans text-on-surface antialiased">
      <div className="flex flex-col w-full">
        {/* ─── POS QUICK BILLING WORKSPACE CONTAINER ─── */}
        <div className="w-full flex flex-col gap-4 px-3 py-4 sm:p-6 max-w-[1600px] mx-auto">
          
          {/* TOP COMMAND & HOTKEY STRIP */}
          <div className="w-full bg-surface-container-lowest/80 backdrop-blur-xl rounded-2xl p-4 shadow-xs border border-surface-container flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 bg-sprout-tint dark:bg-emerald-950/60 text-primary dark:text-emerald-300 border border-primary/20 dark:border-emerald-800/60 px-3 py-1.5 rounded-xl text-[10px] font-bold tracking-wider uppercase">
                <span className="w-2 h-2 rounded-full bg-forest-emerald animate-pulse" />
                LIVE COUNTER #01
              </div>
              <div className="flex items-center gap-2 text-xs sm:text-sm">
                <span className="text-on-surface-variant font-medium">POS Billing</span>
                <span className="text-outline-variant font-mono">/</span>
                <span className="text-on-surface font-bold tracking-tight">
                  Active Terminal • {userName}
                </span>
                <span className="text-outline-variant font-mono">·</span>
                <span className="text-xs text-primary dark:text-emerald-400 font-semibold">{shopName}</span>
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap ml-auto xl:ml-0">
              <button
                type="button"
                onClick={handleParkCurrentBill}
                disabled={cart.length === 0}
                title="Hold / Park active cart and serve next farmer (F9)"
                className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900 border border-amber-300/70 dark:border-amber-800/60 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                <span>Park Bill (F9)</span>
              </button>
              <button
                type="button"
                onClick={() => setIsHistorySidebarOpen((prev) => !prev)}
                className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900 border border-sky-200 dark:border-sky-800/60 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer relative"
              >
                <History className="w-3.5 h-3.5" />
                <span>Crop &amp; History</span>
                {customerLookup?.found && (
                  <span className="text-[10px] font-mono font-black px-1.5 py-0.2 rounded-full bg-sky-700 text-white">
                    {customerLookup.recent_sales.length}
                  </span>
                )}
                {resistanceWarnings.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsAgriDoctorOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-sprout-tint dark:bg-emerald-950/60 text-primary dark:text-emerald-300 hover:bg-secondary-container dark:hover:bg-emerald-900 border border-primary/20 dark:border-emerald-800/60 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Sprout className="w-3.5 h-3.5" />
                <span>Agri Doctor</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/returns')}
                className="px-3 py-1.5 rounded-xl bg-surface-container dark:bg-slate-800 text-on-surface dark:text-slate-200 hover:bg-surface-container-high dark:hover:bg-slate-700 border border-surface-container dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Return</span>
              </button>
              <button
                type="button"
                onClick={clearBill}
                className="p-2 text-on-surface-variant hover:text-critical-rose rounded-xl hover:bg-surface-container transition-colors cursor-pointer"
                title="Clear current bill"
              >
                <Eraser className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* ─── HOLD / PARKED BILLS STRIP (Multi-Cart Switcher) ────────────── */}
          {parkedBills.length > 0 && (
            <div className="w-full bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 dark:text-amber-300">
                <span className="flex items-center gap-1.5 uppercase tracking-wider font-mono">
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Parked Bills On Hold ({parkedBills.length})</span>
                </span>
                <span className="text-[10px] font-normal text-amber-800 dark:text-amber-400">
                  Click Resume to switch back without re-scanning
                </span>
              </div>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-none">
                {parkedBills.map((pb) => {
                  const parkedTotal = Math.round(pb.cart.reduce((acc, it) => acc + it.total_amount, 0));
                  return (
                    <div
                      key={pb.id}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/70 shadow-xs shrink-0"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-on-surface truncate max-w-[140px]">
                          {pb.label}
                        </p>
                        <p className="text-[10px] font-mono text-on-surface-variant">
                          {pb.cart.length} item{pb.cart.length === 1 ? '' : 's'} · ₹{formatCurrency(parkedTotal)} · {pb.parkedAt}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleResumeParkedBill(pb.id)}
                        className="px-2.5 py-1 rounded-lg bg-forest-emerald hover:bg-primary text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <PlayCircle className="w-3 h-3" />
                        <span>Resume</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Discard parked bill for ${pb.label}`}
                        onClick={() => handleDiscardParkedBill(pb.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-critical-rose hover:bg-surface-container cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-4 bg-critical-rose-bg text-critical-rose border border-critical-rose/30 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-critical-rose" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-critical-rose hover:opacity-80 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* MAIN 2-COLUMN LAYOUT: Left (8 Cols) Billing & Cart, Right (4 Cols) Calculation & Payment */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* ══════════ LEFT COLUMN: Omnibar + Dynamic Farmer Card + Staged Cart (8 Cols) ══════════ */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              
              {/* 1. OMNIBAR PRODUCT SEARCH & BARCODE SCANNER */}
              <div
                ref={omnibarContainerRef}
                className="bg-surface-container-lowest rounded-2xl p-4 shadow-xs border border-surface-container flex flex-col gap-3 relative overflow-visible"
              >
                <div className="flex items-center gap-3 bg-surface-container-low rounded-xl px-4 py-2.5 transition-all focus-within:bg-sprout-tint focus-within:ring-2 focus-within:ring-primary">
                  <Barcode className="w-6 h-6 text-forest-emerald shrink-0" />
                  <label htmlFor="sku-omnibar-input" className="sr-only">
                    Scan Barcode or Search Molecule, Brand, HSN
                  </label>
                  <input
                    id="sku-omnibar-input"
                    ref={omnibarInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (searchResults.length > 0) {
                          addProductToCart(searchResults[0]);
                          setSearchQuery('');
                          setSearchResults([]);
                        } else if (searchQuery.trim()) {
                          void handleBarcodeLookup(searchQuery.trim());
                        }
                      }
                    }}
                    placeholder="Scan Barcode or Search Molecule, Brand, HSN (e.g. Neem Coated Urea, Ridomil, Regent)..."
                    className="w-full bg-transparent text-on-surface text-xs sm:text-sm placeholder:text-on-surface-variant/60 outline-none"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsScannerOpen(true)}
                      className="flex items-center gap-1 text-forest-emerald bg-surface-container-lowest px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold hover:bg-forest-emerald hover:text-on-primary transition-all shadow-xs cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>AUTO-SCAN ON</span>
                    </button>
                  </div>
                </div>

                {/* Auto-suggest dropdown when typing in omnibar */}
                {searchResults.length > 0 && (
                  <div className="absolute z-50 left-4 right-4 top-16 bg-surface-container-lowest border border-surface-container rounded-2xl shadow-2xl overflow-hidden divide-y divide-surface-container max-h-80 overflow-y-auto">
                    {searchResults.map((product) => {
                      const inStockBatches = getInStockSellableBatches(product);
                      const catCfg = getCategoryConfig(product.category);
                      return (
                        <button
                          type="button"
                          key={product.id}
                          onClick={() => {
                            addProductToCart(product);
                            setSearchQuery('');
                            setSearchResults([]);
                          }}
                          className="w-full text-left p-3.5 hover:bg-sprout-tint/60 flex items-center justify-between text-xs transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 pr-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-on-surface truncate">
                                {product.name || product.product_name}
                              </span>
                              {product.category && (
                                <span className="text-[10px] font-semibold bg-surface-container text-on-surface-variant px-2 py-0.5 rounded-full">
                                  {product.category}
                                </span>
                              )}
                              {inStockBatches.length > 1 ? (
                                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-800">
                                  {inStockBatches.length} {catCfg.batchField.shortLabel}s · Rec: {inStockBatches[0].batch_number}
                                </span>
                              ) : (
                                product.batch_number && (
                                  <span className="font-mono text-[10px] text-outline">
                                    {catCfg.batchField.shortLabel}: {product.batch_number}
                                  </span>
                                )
                              )}
                            </div>
                            <p className="text-[11px] text-on-surface-variant mt-0.5">
                              HSN: {product.hsn_code || '380891'} • Stock:{' '}
                              <strong className="text-forest-emerald">
                                {product.current_stock} {product.unit}
                              </strong>
                              {product.expiry_date && ` • Exp: ${product.expiry_date}`}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-mono font-bold text-sm text-on-surface block">
                              ₹{formatCurrency(product.selling_price)}
                            </span>
                            <span className="font-mono text-[10px] text-primary font-semibold">
                              Per {product.unit || 'Unit'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Categorical Filter Chips */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {INVENTORY_CATEGORIES.map((cat) => {
                    const isSelected = selectedCategoryChip === cat;
                    return (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => {
                          setSelectedCategoryChip((prev) => (prev === cat ? 'ALL' : cat));
                        }}
                        className={`text-xs px-3.5 py-1.5 rounded-full font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-forest-emerald text-white shadow-xs'
                            : 'bg-surface-container-low hover:bg-sprout-tint hover:text-primary text-on-surface'
                        }`}
                      >
                        <Sprout className="w-4 h-4" />
                        <span>{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. DYNAMIC FARMER LOOKUP & PROFILE CARD (Connected to real Khata & purchase history) */}
              <div className="bg-surface-container-lowest rounded-2xl p-4 sm:p-5 shadow-xs border border-surface-container flex flex-col gap-3">
                {/* Farmer Mobile Number Input Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container">
                  <div className="flex-1 flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      hasKhataCredit
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                        : 'bg-sprout-tint text-primary'
                    }`}>
                      <Phone className="w-4 h-4" />
                    </div>
                    <div className="flex-1 relative">
                      <label htmlFor="farmer-mobile-input" className="sr-only">
                        Customer Mobile Number {hasKhataCredit ? '(Required for Khata)' : '(Mobile Recommended)'}
                      </label>
                      <input
                        id="farmer-mobile-input"
                        name="customer_phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        required={hasKhataCredit}
                        aria-required={hasKhataCredit}
                        maxLength={10}
                        value={customerPhone}
                        onChange={(e) => handleFarmerPhoneChange(e.target.value)}
                        placeholder={
                          hasKhataCredit
                            ? 'Enter 10-Digit Mobile * (Required for Khata)...'
                            : 'Enter 10-Digit Mobile Number (Mobile Recommended)...'
                        }
                        className={`w-full h-9 px-3 rounded-xl bg-surface-container-low text-xs sm:text-sm font-mono text-on-surface placeholder:text-on-surface-variant/60 focus:bg-sprout-tint focus:ring-2 focus:outline-none ${
                          hasKhataCredit && customerPhone.length < 10
                            ? 'ring-1 ring-amber-400 focus:ring-amber-500'
                            : 'focus:ring-primary'
                        }`}
                      />
                      {isSearchingFarmer && (
                        <div className="absolute right-3 top-2.5 w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {hasKhataCredit ? (
                      <span className="text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 px-2.5 py-1 rounded-full shrink-0">
                        * Mobile Required (Khata)
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-full shrink-0">
                        Mobile Recommended
                      </span>
                    )}
                    {customerLookup?.found && (
                      <button
                        type="button"
                        aria-expanded={isFarmerEditing}
                        aria-controls="farmer-details-panel"
                        onClick={() => setIsFarmerEditing((prev) => !prev)}
                        className="text-xs px-3 py-2 rounded-xl font-bold bg-surface-container-low hover:bg-surface-container text-on-surface-variant border border-surface-container transition-colors cursor-pointer flex items-center gap-1"
                        title="Update Registered Farmer Details"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{isFarmerEditing ? 'Done' : 'Edit Details'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Non-WhatsApp Number Alert + Inline Replacement Form */}
                {waUnsupportedInfo && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-3 text-xs text-rose-900 dark:text-rose-200 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>
                          <strong>Not on WhatsApp (+91 {waUnsupportedInfo.phone}):</strong>{' '}
                          {waUnsupportedInfo.reason}. Ask customer to provide an active WhatsApp number.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowReplacePhoneForm((prev) => !prev)}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {showReplacePhoneForm ? 'Cancel' : 'Update Mobile Number'}
                      </button>
                    </div>
                    {showReplacePhoneForm && (
                      <form onSubmit={handleReplaceUnsupportedPhone} className="flex flex-wrap items-end gap-2 pt-1">
                        <div className="flex-1 min-w-[180px]">
                          <label htmlFor="pos-replace-phone-input" className="block text-[10px] font-bold uppercase mb-1">
                            New WhatsApp-Active 10-Digit Mobile *
                          </label>
                          <input
                            id="pos-replace-phone-input"
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            required
                            value={replacementPhoneInput}
                            onChange={(e) => setReplacementPhoneInput(sanitizePhoneInput(e.target.value))}
                            placeholder="Enter new 10-digit WhatsApp number"
                            className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isUpdatingPhone}
                          className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isUpdatingPhone ? 'Updating...' : 'Save & Replace'}
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Farmer Profile / New Number Details Flow */}
                {isWalkIn ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-1 px-1 text-xs text-on-surface-variant">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      <span className="font-bold text-on-surface">Counter Customer · Mobile Recommended</span>
                      <span className="text-outline-variant">•</span>
                      <span>
                        {hasKhataCredit
                          ? 'Mobile number is required for Khata (Credit) billing'
                          : 'Enter mobile to auto-send PDF invoice on WhatsApp, track loyalty tier & past bills'}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-outline">Counter POS</span>
                  </div>
                ) : customerPhone.length < 10 ? (
                  <div role="status" className="flex items-center justify-between py-1 px-1 text-xs text-on-surface-variant">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                      <span>
                        Enter all 10 digits (<strong className="font-mono text-on-surface">{customerPhone.length}/10</strong>) to check existing farmer profile...
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-outline">+91 {customerPhone}</span>
                  </div>
                ) : isSearchingFarmer ? (
                  <div role="status" className="flex items-center gap-2 py-1 px-1 text-xs text-on-surface-variant">
                    <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>Looking up farmer record for <strong className="font-mono text-on-surface">+91 {customerPhone}</strong>...</span>
                  </div>
                ) : customerLookup?.found ? (
                  <>
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pt-1">
                      {/* Existing Registered Farmer Identity */}
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-sprout-tint border border-primary/20 text-primary flex items-center justify-center shrink-0 font-['Grandstander'] font-black text-xl shadow-xs">
                          {(customerName || 'F').charAt(0).toUpperCase()}
                        </div>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm sm:text-base font-bold text-on-surface">
                              {customerName || 'Registered Farmer'}
                            </span>
                            <span className="font-mono text-xs bg-surface-container-high text-on-surface-variant px-2 py-0.5 rounded-md font-semibold">
                              +91 {customerPhone}
                            </span>
                            <span className="text-[10px] font-bold bg-sprout-tint text-primary px-2 py-0.5 rounded-full flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> REGISTERED FARMER
                            </span>
                          </div>
                          <p className="text-xs text-on-surface-variant mt-0.5">
                            {customerAddress || 'No village / address on file'}
                            {customerAadhar ? ` • Aadhaar: XXXX-XXXX-${customerAadhar.slice(-4)}` : ''}
                            {customerGstin ? ` • GSTIN: ${customerGstin}` : ''}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            {customerCrops.map((crop) => (
                              <span
                                key={crop}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                              >
                                {crop}
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => setIsHistorySidebarOpen(true)}
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 cursor-pointer flex items-center gap-1"
                            >
                              <History className="w-3 h-3" />
                              <span>Crops &amp; Last {customerLookup.recent_sales.length} Bills</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Khata Balance & Purchase Telemetry Box */}
                      <div className="flex items-center gap-4 self-stretch md:self-auto justify-between md:justify-end bg-surface-container-low px-4 py-2.5 rounded-xl border border-surface-container">
                        <div className="flex flex-col">
                          <span className="font-mono text-[10px] text-khata-amber font-bold uppercase tracking-wider flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-khata-amber" />
                            Khata Outstanding
                          </span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono text-base font-bold text-on-surface leading-tight">
                              ₹{formatCurrency(customerLookup.outstanding_balance || 0)}
                            </span>
                            <span className="font-mono text-[11px] text-on-surface-variant">
                              / Due
                            </span>
                          </div>
                        </div>

                        <div className="w-px h-8 bg-surface-container-highest" />

                        <div className="flex flex-col">
                          <span className="font-mono text-[10px] text-primary font-bold uppercase tracking-wider">
                            Lifetime Purchases
                          </span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono text-base font-bold text-on-surface leading-tight">
                              ₹{formatCurrency(customerLookup.total_billed || 0)}
                            </span>
                            <span className="font-mono text-[11px] text-on-surface-variant">
                              ({customerLookup.bill_count || 0} Bills)
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Previously Purchased Products Chips (1-Click Re-Add for Returning Farmers) */}
                    {customerLookup.recent_sales && customerLookup.recent_sales.length > 0 && (
                      <div className="pt-2 border-t border-surface-container flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-on-surface-variant flex items-center gap-1">
                            <History className="w-3.5 h-3.5 text-primary" />
                            <span>Previously Bought by this Farmer (1-Click Re-Add):</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                          {customerLookup.recent_sales.flatMap((s) => s.items).slice(0, 8).map((pItem, idx) => (
                            <button
                              type="button"
                              key={`${pItem.product_name}-${idx}`}
                              onClick={() => handleReaddPastProduct(pItem)}
                              className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-sprout-tint text-on-surface hover:text-primary text-xs font-medium border border-surface-container flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3 h-3 text-primary" />
                              <span>{pItem.product_name}</span>
                              <span className="font-mono text-[10px] text-outline-variant font-semibold">
                                ₹{formatCurrency(pItem.unit_price)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Optional Edit Panel for Existing Registered Farmer */}
                    {isFarmerEditing && (
                      <div
                        id="farmer-details-panel"
                        className="bg-surface-container-low p-4 rounded-xl border border-surface-container grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 animate-in fade-in duration-150"
                      >
                        <div>
                          <label htmlFor="farmer-name-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                            Farmer Full Name *
                          </label>
                          <input
                            id="farmer-name-field"
                            name="customer_name"
                            type="text"
                            autoComplete="name"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="e.g. Ramesh Patel"
                            className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs text-on-surface font-semibold border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="farmer-address-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                            Village / Plot Address
                          </label>
                          <input
                            id="farmer-address-field"
                            name="customer_address"
                            type="text"
                            autoComplete="street-address"
                            value={customerAddress}
                            onChange={(e) => setCustomerAddress(e.target.value)}
                            placeholder="e.g. Rampur Village, Survey #12"
                            className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="farmer-aadhar-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                            Aadhaar / Farmer UID (Optional)
                          </label>
                          <input
                            id="farmer-aadhar-field"
                            name="customer_aadhar"
                            type="text"
                            inputMode="numeric"
                            autoCorrect="off"
                            spellCheck={false}
                            maxLength={12}
                            value={customerAadhar}
                            onChange={(e) => setCustomerAadhar(e.target.value.replace(/\D/g, ''))}
                            placeholder="12-digit Aadhaar number"
                            className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs font-mono text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="farmer-gstin-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                            Buyer GSTIN (Optional)
                          </label>
                          <input
                            id="farmer-gstin-field"
                            name="customer_gstin"
                            type="text"
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellCheck={false}
                            maxLength={15}
                            value={customerGstin}
                            onChange={(e) => setCustomerGstin(sanitizeCode(e.target.value, 15, true))}
                            placeholder="15-character GSTIN"
                            className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs font-mono text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  /* Brand-New Mobile Number -> Prompt directly for New Farmer Details (never show stale data) */
                  <div
                    id="farmer-details-panel"
                    role="status"
                    className="bg-surface-container-low p-4 rounded-xl border border-primary/25 dark:border-emerald-800/60 flex flex-col gap-3 animate-in fade-in duration-150"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800/60 px-2.5 py-0.5 rounded-full">
                          NEW FARMER
                        </span>
                        <span className="font-mono text-xs bg-surface-container-high text-on-surface px-2 py-0.5 rounded-md font-semibold">
                          +91 {customerPhone}
                        </span>
                        <span className="text-xs font-semibold text-on-surface">
                          Enter farmer details below (saved automatically with this bill)
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label htmlFor="new-farmer-name-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                          Farmer Full Name *
                        </label>
                        <input
                          id="new-farmer-name-field"
                          name="customer_name"
                          type="text"
                          autoComplete="name"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Enter farmer name"
                          className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs text-on-surface font-semibold border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-farmer-address-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                          Village / Plot Address
                        </label>
                        <input
                          id="new-farmer-address-field"
                          name="customer_address"
                          type="text"
                          autoComplete="street-address"
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          placeholder="Enter village or address"
                          className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-farmer-aadhar-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                          Aadhaar / Farmer UID (Optional)
                        </label>
                        <input
                          id="new-farmer-aadhar-field"
                          name="customer_aadhar"
                          type="text"
                          inputMode="numeric"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={12}
                          value={customerAadhar}
                          onChange={(e) => setCustomerAadhar(e.target.value.replace(/\D/g, ''))}
                          placeholder="12-digit Aadhaar number"
                          className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs font-mono text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-farmer-gstin-field" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                          Buyer GSTIN (Optional)
                        </label>
                        <input
                          id="new-farmer-gstin-field"
                          name="customer_gstin"
                          type="text"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={15}
                          value={customerGstin}
                          onChange={(e) => setCustomerGstin(sanitizeCode(e.target.value, 15, true))}
                          placeholder="15-character GSTIN"
                          className="w-full h-9 px-2.5 rounded-lg bg-surface-container-lowest text-xs font-mono text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. STAGED BILLING ITEMS (REAL LIVE CART LEDGER) */}
              <div className="bg-surface-container-lowest rounded-2xl p-4 sm:p-5 shadow-xs border border-surface-container flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-surface-container">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-on-surface">Staged Billing Items</span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-sprout-tint dark:bg-emerald-950/60 text-primary dark:text-emerald-300 border border-primary/20 dark:border-emerald-800/60">
                      {cart.length} {cart.length === 1 ? 'ITEM' : 'ITEMS'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-forest-emerald dark:text-emerald-400 font-semibold">
                    <Zap className="w-3.5 h-3.5" />
                    <span>FEFO Batch Allocation Active</span>
                    <MetricInfoTooltip
                      title="FEFO Batch Allocation Active"
                      description="First-Expiry-First-Out (FEFO) automated rule automatically allocates stock from batches with the closest expiry date to minimize store wastage."
                      tip="Guarantees older chemical and seed stocks are dispensed before newer shipments."
                      align="right"
                    />
                  </div>
                </div>

                {/* Cart Items List */}
                {cart.length === 0 ? (
                  <div className="py-8 text-center flex flex-col items-center justify-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-surface-container-low flex items-center justify-center text-outline">
                      <Package className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-on-surface">
                        Staged cart is empty
                      </p>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        Scan a product barcode with gun or search SKU above to add products to the bill.
                      </p>
                    </div>

                    {/* Frequently Sold Quick Add Cards */}
                    {frequentlySold && frequentlySold.length > 0 && (
                      <div className="w-full pt-4 border-t border-surface-container text-left space-y-2">
                        <span className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider flex items-center gap-1">
                          <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                          Fast-Billed Counter Items (1-Click Add):
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {frequentlySold.map((fItem) => (
                            <button
                              type="button"
                              key={fItem.id}
                              onClick={() => {
                                const matched = inventory.find((p) => p.id === fItem.id);
                                if (matched) addProductToCart(matched);
                              }}
                              className="p-2.5 rounded-xl bg-surface-container-low hover:bg-sprout-tint border border-surface-container text-left transition-all cursor-pointer flex flex-col justify-between"
                            >
                              <span className="font-bold text-xs text-on-surface truncate block">
                                {fItem.product_name}
                              </span>
                              <div className="flex items-center justify-between mt-1 text-[11px]">
                                <span className="font-mono font-bold text-primary">
                                  ₹{formatCurrency(fItem.selling_price)}
                                </span>
                                <span className="text-[10px] font-bold text-forest-emerald flex items-center gap-0.5">
                                  <Plus className="w-3 h-3" /> Add
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {cart.map((item, idx) => {
                      const catalogProduct = inventory.find((p) => p.id === item.product_id);
                      const inStockBatches = catalogProduct
                        ? getInStockSellableBatches(catalogProduct)
                        : [];
                      const catCfg = getCategoryConfig(catalogProduct?.category);
                      const recommendedBatch = inStockBatches[0];
                      const isRecommendedSelected =
                        !recommendedBatch ||
                        (item.batch_id
                          ? item.batch_id === recommendedBatch.id
                          : item.batch_number === recommendedBatch.batch_number);

                      return (
                        <div
                          key={`${item.product_id}-${item.batch_number}-${idx}`}
                          className="p-3 sm:p-3.5 rounded-xl bg-surface-container-low/80 border border-surface-container flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-container-low transition-colors"
                        >
                          {/* Item Details */}
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-sprout-tint text-primary flex items-center justify-center shrink-0 font-bold">
                              <Package className="w-4 h-4" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="font-bold text-xs sm:text-sm text-on-surface truncate">
                                {item.product_name}
                              </span>
                              <div className="flex items-center gap-2 text-[11px] text-on-surface-variant flex-wrap mt-0.5">
                                {item.hsn_code && <span>HSN: {item.hsn_code}</span>}
                                <span>•</span>
                                {inStockBatches.length > 1 ? (
                                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    <label htmlFor={`cart-batch-select-${idx}`} className="sr-only">
                                      Select {catCfg.batchField.shortLabel} for {item.product_name}
                                    </label>
                                    <select
                                      id={`cart-batch-select-${idx}`}
                                      value={item.batch_id || recommendedBatch?.id || ''}
                                      onChange={(e) => {
                                        const parsedId = Number.parseInt(e.target.value, 10);
                                        if (!Number.isNaN(parsedId)) {
                                          updateCartItemBatch(idx, parsedId);
                                        }
                                      }}
                                      className="h-6 px-2 rounded-lg bg-surface-container-lowest border border-emerald-300 dark:border-emerald-700 font-mono text-[11px] font-bold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                                    >
                                      {inStockBatches.map((b, bIdx) => (
                                        <option key={b.id} value={b.id}>
                                          {bIdx === 0 ? '★ ' : ''}
                                          {b.batch_number} ({bIdx === 0 ? 'Recommended · ' : ''}Qty{' '}
                                          {b.current_stock}
                                          {b.expiry_date ? ` · Exp ${b.expiry_date}` : ''})
                                        </option>
                                      ))}
                                    </select>
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                        isRecommendedSelected
                                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                      }`}
                                    >
                                      {isRecommendedSelected ? '★ Recommended' : 'Manual Batch'}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="font-mono">
                                    {catCfg.batchField.shortLabel}: {item.batch_number}
                                  </span>
                                )}
                                {item.expiry_date && (
                                  <>
                                    <span>•</span>
                                    <span className="font-mono text-outline">Exp: {item.expiry_date}</span>
                                  </>
                                )}
                                <span>•</span>
                                <span className="font-mono text-primary font-semibold">
                                  Rate: ₹{formatCurrency(item.unit_price)} / {item.unit}
                                </span>
                              </div>
                            {(() => {
                              const targetText = `${item.trade_name || ''} ${item.product_name || ''}`.toLowerCase();
                              const riskMatch = (customerLookup?.used_molecules || []).find(
                                (m) =>
                                  m.resistance_risk &&
                                  (targetText.includes(m.molecule.toLowerCase()) ||
                                    m.molecule.toLowerCase().includes((item.trade_name || item.product_name).toLowerCase()))
                              );
                              if (!riskMatch) return null;
                              return (
                                <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 border border-amber-300/70 dark:border-amber-800/60 px-2 py-0.5 rounded-md w-fit">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>
                                    Resistance Risk: Used {riskMatch.days_since_last_use}d ago — consider rotating molecule
                                  </span>
                                </span>
                              );
                            })()}
                          </div>
                        </div>

                        {/* Quantity Stepper, Per-Product Discount (% / ₹) & Price */}
                        <div className="flex items-center gap-3 justify-between sm:justify-end shrink-0 flex-wrap">
                          {isOwnerUser && (
                            <div className="flex items-center bg-surface-container-lowest rounded-xl border border-surface-container overflow-hidden">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextMode = item.discount_mode === 'AMOUNT' ? 'PERCENT' : 'AMOUNT';
                                  const seedVal = nextMode === 'AMOUNT' ? item.discount_amount : item.discount_percent;
                                  updateCartItemDiscount(idx, nextMode, seedVal || 0);
                                }}
                                title="Switch item discount between % and ₹"
                                className="px-2 h-7 text-[10px] font-black bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-r border-surface-container hover:bg-emerald-100 dark:hover:bg-emerald-900 cursor-pointer"
                              >
                                {item.discount_mode === 'AMOUNT' ? '₹' : '%'}
                              </button>
                              <label htmlFor={`item-discount-${idx}`} className="sr-only">
                                Discount for {item.product_name}
                              </label>
                              <input
                                id={`item-discount-${idx}`}
                                type="number"
                                min="0"
                                max={item.discount_mode === 'AMOUNT' ? item.unit_price * item.quantity : 100}
                                step="0.01"
                                value={
                                  item.discount_mode === 'AMOUNT'
                                    ? item.discount_amount || ''
                                    : item.discount_percent || ''
                                }
                                onChange={(e) =>
                                  updateCartItemDiscount(
                                    idx,
                                    item.discount_mode === 'AMOUNT' ? 'AMOUNT' : 'PERCENT',
                                    Number.parseFloat(e.target.value) || 0
                                  )
                                }
                                placeholder={item.discount_mode === 'AMOUNT' ? '₹ Off' : '% Off'}
                                className="w-16 h-7 px-1.5 text-center font-mono text-[11px] font-bold bg-transparent text-on-surface focus:outline-none"
                              />
                            </div>
                          )}

                          {/* Stepper */}
                          <div className="flex items-center bg-surface-container-lowest rounded-xl border border-surface-container p-0.5">
                            <button
                              type="button"
                              onClick={() => updateCartItemQty(idx, item.quantity - 1)}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-container text-on-surface-variant transition-colors cursor-pointer"
                              title="Decrease quantity"
                            >
                              -
                            </button>
                            <span className="w-8 text-center font-mono text-xs font-bold text-on-surface">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartItemQty(idx, item.quantity + 1)}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-container text-on-surface-variant transition-colors cursor-pointer"
                              title="Increase quantity"
                            >
                              +
                            </button>
                          </div>

                          {/* Line Total */}
                          <div className="text-right min-w-[80px]">
                            <span className="font-mono font-bold text-sm sm:text-base text-on-surface block">
                              ₹{formatCurrency(item.total_amount)}
                            </span>
                            {item.discount_amount > 0 ? (
                              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold block">
                                -₹{formatCurrency(item.discount_amount)} off
                              </span>
                            ) : (
                              <span className="text-[10px] text-on-surface-variant block">
                                Inc. Tax
                              </span>
                            )}
                          </div>

                          {/* Delete Item */}
                          <button
                            type="button"
                            onClick={() => removeFromCart(idx)}
                            className="p-1.5 text-on-surface-variant hover:text-critical-rose rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
                            title="Remove item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* ══════════ RIGHT COLUMN: Tax Invoice Summary & Payment Tender (4 Cols) ══════════ */}
            <div className="lg:col-span-4 flex flex-col gap-4">
              
              {/* TAX INVOICE CALCULATION PANEL */}
              <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-xs border border-surface-container flex flex-col gap-4">
                <div className="flex items-center justify-between pb-3 border-b border-surface-container">
                  <span className="font-bold text-sm text-on-surface">Tax Invoice Calculation</span>
                  <span className="font-mono text-xs font-bold text-primary bg-sprout-tint px-2 py-0.5 rounded-md">
                    BILL #{settings.invoice_prefix || 'NB'}-LIVE
                  </span>
                </div>

                {/* Subtotal Breakdowns */}
                <div className="flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <div className="flex items-center gap-1.5">
                      <span>Subtotal (Items Gross Value)</span>
                      <MetricInfoTooltip
                        title="Subtotal (Items Gross Value)"
                        description="Total pre-tax value of all items in the staged cart calculated from unit selling prices before discounts."
                        formula="Sum(Item Quantity × Unit Selling Price)"
                        align="right"
                      />
                    </div>
                    <span className="font-mono font-semibold text-on-surface">
                      ₹{formatCurrency(grossSubtotal)}
                    </span>
                  </div>

                  {totalItemDiscount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                      <div className="flex items-center gap-1.5">
                        <span>Product Discounts</span>
                        <MetricInfoTooltip
                          title="Product-Level Discounts"
                          description="Total percentage or rupee discounts applied to individual line items and clearance batches."
                          formula="Sum(Item % or ₹ Discounts)"
                          align="right"
                        />
                      </div>
                      <span className="font-mono font-bold">
                        -₹{formatCurrency(totalItemDiscount)}
                      </span>
                    </div>
                  )}

                  {isOwnerUser && (
                    <div className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-xl bg-surface-container-low border border-surface-container">
                      <label htmlFor="overall-bill-discount-input" className="text-[11px] font-bold text-on-surface shrink-0">
                        Bill Discount
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="flex rounded-lg border border-surface-container bg-surface-container-lowest overflow-hidden">
                          <button
                            type="button"
                            onClick={() => {
                              setBillDiscountMode('PERCENT');
                              setBillDiscountInput('');
                            }}
                            className={`px-2 py-1 text-[10px] font-black cursor-pointer ${
                              billDiscountMode === 'PERCENT'
                                ? 'bg-forest-emerald text-on-primary'
                                : 'text-on-surface-variant hover:bg-surface-container'
                            }`}
                          >
                            %
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBillDiscountMode('AMOUNT');
                              setBillDiscountInput('');
                            }}
                            className={`px-2 py-1 text-[10px] font-black cursor-pointer ${
                              billDiscountMode === 'AMOUNT'
                                ? 'bg-forest-emerald text-on-primary'
                                : 'text-on-surface-variant hover:bg-surface-container'
                            }`}
                          >
                            ₹
                          </button>
                        </div>
                        <input
                          id="overall-bill-discount-input"
                          type="number"
                          min="0"
                          max={billDiscountMode === 'PERCENT' ? 100 : netAfterItemDiscounts}
                          step="0.01"
                          value={billDiscountInput}
                          onChange={(e) => setBillDiscountInput(e.target.value)}
                          placeholder={billDiscountMode === 'PERCENT' ? '0%' : '₹0'}
                          className="w-20 h-7 px-2 rounded-lg bg-surface-container-lowest border border-surface-container text-right font-mono text-xs font-bold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                  )}

                  {overallBillDiscountAmount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>Overall Bill Discount ({billDiscountMode === 'PERCENT' ? `${clampedBillDiscPercent}%` : 'Flat ₹'})</span>
                      <span className="font-mono font-bold">
                        -₹{formatCurrency(overallBillDiscountAmount)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-on-surface-variant">
                    <div className="flex items-center gap-1.5">
                      <span>Taxable Value</span>
                      <MetricInfoTooltip
                        title="Taxable Value"
                        description="The net value of goods subject to statutory GST after deducting all item-level trade discounts."
                        formula="Taxable Value = Subtotal - Total Discounts"
                        align="right"
                      />
                    </div>
                    <span className="font-mono text-on-surface">
                      ₹{formatCurrency(totalTaxable)}
                    </span>
                  </div>

                  {isInterstate ? (
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <div className="flex items-center gap-1.5">
                        <span>IGST (Integrated Tax)</span>
                        <MetricInfoTooltip
                          title="IGST (Integrated GST)"
                          description="Integrated Goods & Services Tax applied when goods are sold across state borders to interstate farmers or businesses."
                          formula="Taxable Value × Statutory IGST Rate"
                          align="right"
                        />
                      </div>
                      <span className="font-mono text-on-surface">
                        ₹{formatCurrency(totalIgst)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <div className="flex items-center gap-1.5">
                        <span>GST (CGST ₹{formatCurrency(totalCgst)} + SGST ₹{formatCurrency(totalSgst)})</span>
                        <MetricInfoTooltip
                          title="GST (CGST + SGST)"
                          description="Statutory Goods and Services Tax split equally into Central GST and State GST based on product HSN classification (e.g. 5% fertilizer, 18% pesticide)."
                          formula="CGST = Taxable × Rate/2 | SGST = Taxable × Rate/2"
                          align="right"
                        />
                      </div>
                      <span className="font-mono text-on-surface">
                        ₹{formatCurrency(totalCgst + totalSgst)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-on-surface-variant">
                    <div className="flex items-center gap-1.5">
                      <span>Auto Round-off (50-Paisa Rule)</span>
                      <MetricInfoTooltip
                        title="Auto Round-off (50-Paisa Rule)"
                        description="Statutory cash rounding under Indian GST law to the nearest whole rupee (+/- 50 paise) for clean counter cash & digital settlement."
                        formula="Round-off = Math.round(Invoice Total) - Invoice Total"
                        align="right"
                      />
                    </div>
                    <span className="font-mono text-on-surface">
                      {roundOff >= 0 ? `+₹${roundOff.toFixed(2)}` : `-₹${Math.abs(roundOff).toFixed(2)}`}
                    </span>
                  </div>
                </div>

                {/* NET PAYABLE GRAND TOTAL */}
                <div className="p-4 rounded-xl bg-sprout-tint/60 dark:bg-emerald-950/60 border border-primary/20 dark:border-emerald-800/60 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-primary dark:text-emerald-300">
                      NET PAYABLE TOTAL
                    </span>
                    <MetricInfoTooltip
                      title="Net Payable Total"
                      description="The final settlement amount due from the farmer after all statutory taxes, trade discounts, and 50-paisa rounding."
                      formula="Net Payable = Taxable Value + CGST + SGST ± Round-off"
                      tip="Farmer receipt and thermal print slip will reflect this exact settlement figure."
                      align="right"
                    />
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono text-2xl sm:text-3xl font-black text-forest-emerald dark:text-emerald-400">
                      ₹{formatCurrency(roundedGrandTotal)}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-primary dark:text-emerald-300">
                      INC. ALL TAXES
                    </span>
                  </div>
                </div>

                {/* SELECT PAYMENT MODE */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Select Payment Mode:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectTender('UPI')}
                      className={`p-2.5 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer border ${
                        selectedTender === 'UPI'
                          ? 'bg-forest-emerald text-on-primary border-forest-emerald shadow-xs'
                          : 'bg-surface-container-low text-on-surface border-surface-container hover:bg-surface-container'
                      }`}
                    >
                      <QrCode className="w-4 h-4" />
                      <span>UPI QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTender('Cash')}
                      className={`p-2.5 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer border ${
                        selectedTender === 'Cash'
                          ? 'bg-forest-emerald text-on-primary border-forest-emerald shadow-xs'
                          : 'bg-surface-container-low text-on-surface border-surface-container hover:bg-surface-container'
                      }`}
                    >
                      <IndianRupee className="w-4 h-4" />
                      <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTender('Credit')}
                      className={`p-2.5 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer border ${
                        selectedTender === 'Credit'
                          ? 'bg-khata-amber text-on-primary border-khata-amber shadow-xs'
                          : 'bg-surface-container-low text-on-surface border-surface-container hover:bg-surface-container'
                      }`}
                    >
                      <Layers className="w-4 h-4" />
                      <span>Khata</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTender('Split')}
                      className={`p-2.5 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer border ${
                        selectedTender === 'Split'
                          ? 'bg-sky-700 text-white border-sky-700 shadow-xs'
                          : 'bg-surface-container-low text-on-surface border-surface-container hover:bg-surface-container'
                      }`}
                    >
                      <Wallet className="w-4 h-4" />
                      <span>Split</span>
                    </button>
                  </div>
                </div>

                {/* SPLIT PAYMENT BREAKDOWN (Cash + UPI + Partial Khata) */}
                {selectedTender === 'Split' && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-sky-200 dark:border-sky-800/70 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-on-surface flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        <span>Split Payment (Cash + UPI + Khata)</span>
                      </span>
                      <span
                        className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          Math.abs(splitRemaining) <= 0.5
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                        }`}
                      >
                        {Math.abs(splitRemaining) <= 0.5
                          ? 'Balanced ✓'
                          : `Remaining ₹${formatCurrency(splitRemaining)}`}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {/* Cash Leg */}
                      <div className="flex items-center gap-2">
                        <label htmlFor="split-cash-input" className="w-16 font-semibold text-on-surface-variant shrink-0">
                          Cash (₹)
                        </label>
                        <input
                          id="split-cash-input"
                          type="number"
                          min="0"
                          step="1"
                          value={splitCash}
                          onChange={(e) => setSplitCash(e.target.value)}
                          placeholder="0"
                          className="flex-1 h-8 px-2.5 rounded-lg bg-surface-container-lowest border border-surface-container font-mono font-bold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <button
                          type="button"
                          onClick={() => fillRemainingSplitLeg('Cash')}
                          className="px-2 py-1 rounded-lg bg-surface-container hover:bg-sprout-tint text-[10px] font-bold text-primary cursor-pointer shrink-0"
                        >
                          Fill Rem
                        </button>
                      </div>

                      {/* UPI Leg */}
                      <div className="flex items-center gap-2">
                        <label htmlFor="split-upi-input" className="w-16 font-semibold text-on-surface-variant shrink-0">
                          UPI (₹)
                        </label>
                        <input
                          id="split-upi-input"
                          type="number"
                          min="0"
                          step="1"
                          value={splitUpi}
                          onChange={(e) => setSplitUpi(e.target.value)}
                          placeholder="0"
                          className="flex-1 h-8 px-2.5 rounded-lg bg-surface-container-lowest border border-surface-container font-mono font-bold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <button
                          type="button"
                          onClick={() => fillRemainingSplitLeg('UPI')}
                          className="px-2 py-1 rounded-lg bg-surface-container hover:bg-sprout-tint text-[10px] font-bold text-primary cursor-pointer shrink-0"
                        >
                          Fill Rem
                        </button>
                      </div>

                      {/* Partial Khata Credit Leg */}
                      <div className="flex items-center gap-2">
                        <label htmlFor="split-credit-input" className="w-16 font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                          Khata (₹)
                        </label>
                        <input
                          id="split-credit-input"
                          type="number"
                          min="0"
                          step="1"
                          value={splitCredit}
                          onChange={(e) => {
                            setSplitCredit(e.target.value);
                            if (Number.parseFloat(e.target.value) > 0) {
                              setIsWalkIn(false);
                            }
                          }}
                          placeholder="0"
                          className="flex-1 h-8 px-2.5 rounded-lg bg-surface-container-lowest border border-amber-300/70 dark:border-amber-800/70 font-mono font-bold text-on-surface focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => fillRemainingSplitLeg('Credit')}
                          className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 hover:bg-amber-200 text-[10px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer shrink-0"
                        >
                          Fill Rem
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-surface-container text-[11px] font-mono">
                      <span className="text-on-surface-variant">
                        Allocated: ₹{formatCurrency(splitTotalAllocated)} / ₹{formatCurrency(roundedGrandTotal)}
                      </span>
                      {parsedSplitUpi > 0 && (
                        <span className="text-sky-700 dark:text-sky-300 font-bold">
                          UPI QR below: ₹{formatCurrency(parsedSplitUpi)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* DYNAMIC UPI QR DISPLAY */}
                {(selectedTender === 'UPI' || (selectedTender === 'Split' && parsedSplitUpi > 0)) && (
                  <div className="p-4 rounded-xl bg-surface-container-low border border-surface-container flex flex-col items-center text-center gap-2">
                    {posUpiQrSvg ? (
                      <div data-keep-light="true" className="w-44 h-44 bg-white p-2 rounded-xl shadow-xs flex items-center justify-center">
                        <img
                          src={posUpiQrSvg}
                          alt="Dynamic UPI QR Code"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    ) : (
                      <div data-keep-light="true" className="w-44 h-44 bg-white p-2 rounded-xl shadow-xs flex flex-col items-center justify-center text-on-surface-variant">
                        <QrCode className="w-10 h-10 text-primary mb-1" />
                        <span className="text-[11px] font-bold">UPI ID: {upiId}</span>
                        <span className="text-[10px] text-outline mt-0.5">Scan with GPay / PhonePe</span>
                      </div>
                    )}
                    <span className="text-xs font-bold text-on-surface">
                      Scan to Pay ₹{formatCurrency(upiQrAmount)}
                    </span>
                    <span className="text-[10px] text-on-surface-variant">
                      Instant reconciliation with counter till
                    </span>
                  </div>
                )}

                {/* CASH TENDER & CHANGE CALCULATION */}
                {selectedTender === 'Cash' && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container flex flex-col gap-2">
                    <label htmlFor="cash-tendered-input" className="text-xs font-bold text-on-surface">
                      Cash Received from Farmer
                    </label>
                    <div className="relative">
                      <IndianRupee className="w-4 h-4 absolute left-3 top-2.5 text-primary" />
                      <input
                        id="cash-tendered-input"
                        type="number"
                        value={cashTendered}
                        onChange={(e) => setCashTendered(e.target.value)}
                        placeholder={`e.g. ₹${roundedGrandTotal}`}
                        className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-lowest text-sm font-mono font-bold text-on-surface border border-surface-container focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                    {numericCashTendered > 0 && (
                      <div className="flex items-center justify-between pt-1 text-xs font-bold">
                        <span className="text-on-surface-variant">Change Due to Return:</span>
                        <span className="font-mono text-sm text-forest-emerald">
                          ₹{formatCurrency(changeDue)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* KHATA CREDIT WARNING */}
                {hasKhataCredit && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-xs flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                      <span>Booking to Farmer Credit Ledger</span>
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-tight">
                      {selectedTender === 'Split'
                        ? `₹${formatCurrency(parsedSplitCredit)} of this ₹${formatCurrency(roundedGrandTotal)} bill will be booked to `
                        : `This bill of ₹${formatCurrency(roundedGrandTotal)} will be debited to `}
                      <strong>{customerName || 'Farmer Khata'}</strong>. An automated payment reminder with UPI QR can be dispatched via WhatsApp.
                    </p>
                  </div>
                )}

                {/* COMPLETE BILL & PRINT BUTTON */}
                <button
                  type="button"
                  disabled={isSaving || cart.length === 0}
                  onClick={() => void handleSaveAndPrint()}
                  className="w-full py-3.5 rounded-xl bg-forest-emerald hover:bg-primary active:scale-[0.99] text-on-primary font-bold text-sm shadow-md shadow-forest-emerald/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer min-h-[48px]"
                >
                  {isSaving ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Saving &amp; Printing...</span>
                    </>
                  ) : (
                    <>
                      <Printer className="w-4 h-4" />
                      <span>Complete Bill &amp; Print ESC/POS</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── FARMER CROP & PURCHASE HISTORY SIDEBAR DRAWER ──────────────────── */}
      {isHistorySidebarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Farmer Crop Profile and Purchase History"
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
        >
          <aside className="w-full max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-on-surface flex items-center gap-2">
                  <History className="w-4 h-4 text-primary" />
                  <span>Farmer Crop &amp; History Sidebar</span>
                </h2>
                <p className="text-[11px] text-on-surface-variant mt-0.5">
                  {customerLookup?.found
                    ? `${customerName || 'Registered Farmer'} · +91 ${customerPhone}`
                    : customerPhone
                    ? `+91 ${customerPhone} · Select crops for this farmer`
                    : 'Enter a 10-digit mobile number or tag crops for this bill'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Farmer History Sidebar"
                onClick={() => setIsHistorySidebarOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
              {/* Active Cart Resistance Risk Banner */}
              {resistanceWarnings.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Chemical Resistance Risk Alert</span>
                  </div>
                  <p className="text-[11px] leading-snug">
                    This farmer purchased the same pesticide active ingredient within the last 45 days. Consider recommending an alternate mode of action:
                  </p>
                  <ul className="space-y-1 text-[11px] font-semibold">
                    {resistanceWarnings.map((rw, idx) => (
                      <li key={`${rw.molecule}-${idx}`}>
                        • {rw.itemName} ({rw.molecule}) — used {rw.daysAgo}d ago
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Farmer Telemetry Summary */}
              {customerLookup?.found && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container">
                    <span className="text-[10px] font-mono uppercase text-khata-amber font-bold block">
                      Khata Due
                    </span>
                    <span className="font-mono text-base font-black text-on-surface">
                      ₹{formatCurrency(customerLookup.outstanding_balance || 0)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container">
                    <span className="text-[10px] font-mono uppercase text-primary font-bold block">
                      Lifetime Spend
                    </span>
                    <span className="font-mono text-base font-black text-on-surface">
                      ₹{formatCurrency(customerLookup.total_billed || 0)} ({customerLookup.bill_count} Bills)
                    </span>
                  </div>
                </div>
              )}

              {/* Crop Profile Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Farmer Crop Profile
                  </span>
                  <span className="text-[10px] text-primary font-semibold">
                    {customerCrops.length} selected
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_CROP_OPTIONS.map((crop) => {
                    const active = customerCrops.some((c) => c.toLowerCase() === crop.toLowerCase());
                    return (
                      <button
                        key={crop}
                        type="button"
                        onClick={() => toggleCustomerCrop(crop)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-surface-container-low text-on-surface-variant border-surface-container hover:bg-sprout-tint'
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
                <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant block">
                  Previously Used Molecules ({customerLookup?.used_molecules?.length || 0})
                </span>
                {!customerLookup?.used_molecules?.length ? (
                  <p className="text-[11px] text-on-surface-variant p-3 rounded-xl bg-surface-container-low border border-surface-container">
                    No prior molecule history recorded for this mobile number yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {customerLookup.used_molecules.map((mol, idx) => (
                      <div
                        key={`${mol.molecule}-${idx}`}
                        className="p-2.5 rounded-xl bg-surface-container-low border border-surface-container flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-on-surface truncate">{mol.molecule}</p>
                          <p className="text-[10px] text-on-surface-variant">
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

              {/* Last 5 Bills */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant block">
                  Last 5 Bills ({customerLookup?.recent_sales?.length || 0})
                </span>
                {!customerLookup?.recent_sales?.length ? (
                  <p className="text-[11px] text-on-surface-variant p-3 rounded-xl bg-surface-container-low border border-surface-container">
                    Recent bills will appear here once a registered farmer mobile number is looked up.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {customerLookup.recent_sales.map((rs) => (
                      <div
                        key={rs.id}
                        className="p-3 rounded-xl bg-surface-container-low border border-surface-container space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-bold text-primary">{rs.invoice_number}</span>
                            <span className="text-[10px] text-on-surface-variant block">
                              {rs.sale_date ? new Date(rs.sale_date).toLocaleDateString('en-IN') : '-'} · {rs.payment_method}
                            </span>
                          </div>
                          <span className="font-mono font-black text-sm text-on-surface">
                            ₹{formatCurrency(rs.grand_total)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {rs.items.map((it, iIdx) => (
                            <button
                              key={`${rs.id}-${iIdx}`}
                              type="button"
                              onClick={() => handleReaddPastProduct(it)}
                              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-sprout-tint text-[11px] font-semibold border border-surface-container flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3 text-primary" />
                              <span>{it.product_name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ─── MODALS ─────────────────────────────────────────────────────────── */}
      {/* 1. Barcode / Document Camera Scanner */}
      {isScannerOpen && (
        <CameraScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onAddProductToBill={(item: Partial<SaleItem>) => {
            setIsScannerOpen(false);
            addItemToCart(item);
          }}
        />
      )}

      {/* 2. Agri Doctor Pathology Modal */}
      {isAgriDoctorOpen && (
        <AgriDoctorModal
          isOpen={isAgriDoctorOpen}
          onClose={() => setIsAgriDoctorOpen(false)}
          onAddToCart={(p: Product) => addProductToCart(p)}
          customerPhone={customerPhone}
        />
      )}

      {/* 3. Packaging Variant Selector Modal (when a product has multiple pack sizes) */}
      {variantPickerProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="variant-picker-title"
          className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 id="variant-picker-title" className="font-bold text-sm text-slate-900 dark:text-white">
                  Select Pack Size — {variantPickerProduct.name || variantPickerProduct.product_name}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Choose the packaging size to add to the bill
                </p>
              </div>
              <button
                type="button"
                aria-label="Close pack size selector"
                onClick={() => setVariantPickerProduct(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(variantPickerProduct.variants || []).map((v, vIdx) => (
                <button
                  key={v.id || vIdx}
                  type="button"
                  onClick={() => {
                    const target = variantPickerProduct;
                    setVariantPickerProduct(null);
                    addProductToCart(target, v);
                  }}
                  className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-slate-800 flex items-center justify-between text-xs transition"
                >
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block">
                      {v.variant_name || `${v.unit_size} ${v.unit}`}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Net: {v.unit_size} {v.unit}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                    ₹{formatCurrency(v.selling_price)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3b. Multi-Batch / Lot Selector Modal (FEFO/FIFO Recommended First + Manual Selection) */}
      {batchPickerProduct && (() => {
        const targetProduct = batchPickerProduct.product;
        const targetVariant = batchPickerProduct.variant;
        const catCfg = getCategoryConfig(targetProduct.category);
        const batches = getInStockSellableBatches(targetProduct);
        const recommended = batches[0];
        const todayIso = new Date().toISOString().slice(0, 10);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-picker-title"
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-5 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 dark:border-slate-800 pb-3 gap-3">
                <div>
                  <h3 id="batch-picker-title" className="font-bold text-sm text-slate-900 dark:text-white">
                    Select {catCfg.batchField.shortLabel} — {targetProduct.name || targetProduct.product_name}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {catCfg.label} • {catCfg.rotationRuleLabel}. Oldest / earliest-expiring stock is shown first, or choose any batch manually.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close batch selector"
                  onClick={() => setBatchPickerProduct(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {batches.map((b, bIdx) => {
                  const isRecommended = bIdx === 0;
                  const isExpired = Boolean(b.expiry_date && b.expiry_date < todayIso);
                  return (
                    <button
                      key={b.id || `${b.batch_number}-${bIdx}`}
                      type="button"
                      onClick={() => {
                        setBatchPickerProduct(null);
                        addProductToCart(targetProduct, targetVariant, b);
                      }}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isRecommended
                          ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 shadow-xs'
                          : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                            {catCfg.batchField.shortLabel}: {b.batch_number}
                          </span>
                          {isRecommended && (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-700 text-white">
                              ★ RECOMMENDED — SELL FIRST
                            </span>
                          )}
                          {isExpired && (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                              EXPIRED
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Available:{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {b.current_stock} {targetVariant ? targetVariant.unit : targetProduct.unit || 'Units'}
                          </strong>
                          {' • '}
                          {isRecommended
                            ? getBatchRecommendationReason(b, targetProduct.category)
                            : b.expiry_date
                            ? `Exp: ${b.expiry_date}`
                            : 'No Expiry'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 block">
                          ₹{formatCurrency(b.selling_price || targetProduct.selling_price)}
                        </span>
                        {b.mrp && b.mrp > (b.selling_price || 0) && (
                          <span className="text-[10px] font-mono text-slate-400 line-through block">
                            MRP ₹{formatCurrency(b.mrp)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setBatchPickerProduct(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                {recommended && (
                  <button
                    type="button"
                    onClick={() => {
                      setBatchPickerProduct(null);
                      addProductToCart(targetProduct, targetVariant, recommended);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    Sell Recommended ({catCfg.batchField.shortLabel}: {recommended.batch_number})
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 4. 80mm ESC/POS Thermal Receipt & A4 Tax Invoice Modal */}
      {isReceiptOpen && savedSale && (
        <InvoiceReceiptModal
          isOpen={isReceiptOpen}
          sale={savedSale}
          settings={settings}
          onClose={() => {
            setIsReceiptOpen(false);
            setSavedSale(null);
          }}
        />
      )}
    </div>
  );
};
