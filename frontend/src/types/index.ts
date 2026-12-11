export type UserRole = 'owner' | 'operator';

export type ModulePermissionKey =
  | 'billing'
  | 'inventory_view'
  | 'inventory_manage'
  | 'inventory_refill'
  | 'returns'
  | 'whatsapp_broadcast'
  | 'khata'
  | 'purchases'
  | 'reports'
  | 'expenses'
  | 'price_lists';

export type ModulePermissions = Record<ModulePermissionKey, boolean>;

export const DEFAULT_STAFF_PERMISSIONS: ModulePermissions = {
  billing: true,
  inventory_view: true,
  inventory_manage: false,
  inventory_refill: false,
  returns: false,
  whatsapp_broadcast: false,
  khata: false,
  purchases: false,
  reports: false,
  expenses: false,
  price_lists: false,
};

export type InvoiceTemplateId = 'CLASSIC_GST' | 'MODERN_CORPORATE' | 'COMPACT_RETAIL' | 'THERMAL_80MM';

export interface IamUser {
  id: number;
  name: string;
  username: string;
  email?: string | null;
  phone?: string | null;
  role: 'OWNER' | 'STAFF';
  shop_id?: number;
  shop_account_id?: string | null;
  subscription_status?: string;
  is_active: boolean;
  module_permissions?: ModulePermissions;
  created_at: string;
}

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  email?: string;
  phone?: string;
  subscription_status?: string;
  is_active: boolean;
  module_permissions?: ModulePermissions;
}

export interface ShopSettings {
  id: number;
  shop_account_id?: string;
  shop_name: string;
  proprietor_name: string;
  gstin: string;
  fertilizer_license_no?: string;
  pesticide_license_no?: string;
  seed_license_no?: string;
  address_line1: string;
  address_line2?: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email?: string;
  bank_name?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  bank_branch?: string;
  upi_id?: string;
  invoice_prefix: string;
  invoice_counter?: number;
  default_gst_rate?: number;
  currency?: string;
  thermal_print?: boolean;
  logo_path?: string | null;
  subscription_status?: string;
  terms_conditions?: string;
  invoice_template?: InvoiceTemplateId;
  invoice_accent_color?: string;
  invoice_header_tagline?: string;
  invoice_footer_note?: string;
  invoice_signature_label?: string;
  invoice_show_logo?: boolean;
  invoice_show_licenses?: boolean;
  invoice_show_bank_details?: boolean;
  invoice_show_batch_expiry?: boolean;
  invoice_show_hsn?: boolean;
  whatsapp_auto_send_invoice?: boolean;
  whatsapp_phone_number_id?: string | null;
  whatsapp_api_version?: string | null;
  whatsapp_token_configured?: boolean;
  whatsapp_access_token?: string | null;
}

export interface WhatsAppDispatchResult {
  status: string;
  sent: boolean;
  whatsapp_unsupported?: boolean;
  cloud_api_configured?: boolean;
  fallback_channel?: string;
  provider?: string;
  phone?: string;
  filename?: string;
  pdf_endpoint?: string;
  pdf_download_url?: string | null;
  sms_url?: string | null;
  wa_me_url?: string | null;
  message_id?: string | null;
  error_code?: string;
  reason?: string;
  error?: string;
  message: string;
}

export interface WhatsAppUnsupportedEntry {
  id: number;
  phone: string;
  customer_name?: string | null;
  status: string;
  failure_reason?: string | null;
  error_code?: string | null;
  failed_count: number;
  last_failed_at?: string | null;
}

export interface CustomerLeaderboardItem {
  rank: number;
  customer_key: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_address?: string | null;
  bill_count: number;
  total_spend: number;
  avg_bill_value: number;
  outstanding_khata: number;
  last_purchase_date?: string | null;
  days_since_last_visit: number;
  favorite_category: string;
  top_products: string[];
  crops: string[];
  relationship_tier: 'PLATINUM' | 'GOLD' | 'SILVER' | 'REGULAR' | string;
  whatsapp_unsupported: boolean;
  whatsapp_failure_reason?: string | null;
}

export interface CustomerLeaderboardResponse {
  from_date?: string | null;
  to_date?: string | null;
  total_ranked_customers: number;
  filtered_total?: number;
  limit?: number;
  offset?: number;
  repeat_buyer_count: number;
  total_leaderboard_revenue: number;
  top_10_revenue_share_pct: number;
  top_buyer_name?: string | null;
  top_buyer_spend: number;
  customers: CustomerLeaderboardItem[];
}

export interface ProductBatch {
  id: number;
  product_id: number;
  batch_number: string;
  trade_name?: string;
  company_name?: string;
  manufacture_date?: string;
  expiry_date?: string | null;
  purchase_price: number;
  selling_price: number;
  mrp?: number;
  current_stock: number;
  is_active?: boolean;
}

export interface ProductVariant {
  id?: number;
  product_id?: number;
  variant_name: string;
  unit_size: number;
  unit: string;
  purchase_price: number;
  selling_price: number;
  mrp: number;
  stock: number;
  barcode?: string;
  is_active?: boolean;
}

export interface Product {
  id: number;
  name: string;
  product_name?: string;
  product_code?: string;
  company_name?: string;
  trade_name?: string;
  category: string;
  hsn_code: string;
  unit: string;
  net_content?: number | string | null;
  barcode?: string;
  current_stock: number;
  cost_price: number;
  purchase_price?: number;
  base_selling_price?: number;
  selling_price: number;
  price_list_id?: number | null;
  price_list_name?: string | null;
  price_list_type?: 'DISCOUNT' | 'INCREMENT' | string | null;
  price_list_mode?: 'PERCENTAGE' | 'FIXED' | string | null;
  price_list_value?: number | null;
  price_list_active?: boolean;
  mrp: number;
  gst_rate: number;
  batch_number: string;
  manufacture_date?: string;
  expiry_date?: string;
  category_attributes?: Record<string, string | number | boolean | undefined>;
  manufacturer?: string;
  min_stock_level: number;
  minimum_stock?: number;
  is_active: boolean;
  days_until_expiry?: number | null;
  is_low_stock?: boolean;
  is_near_expiry?: boolean;
  variants?: ProductVariant[];
  batches?: ProductBatch[];
}

export interface PriceList {
  id: number;
  shop_id: number;
  name: string;
  description?: string;
  adjustment_type: 'DISCOUNT' | 'INCREMENT';
  calculation_mode: 'PERCENTAGE' | 'FIXED';
  adjustment_value: number;
  is_active: boolean;
  product_count: number;
  product_ids: number[];
  products: {
    id: number;
    product_name: string;
    trade_name?: string;
    company_name?: string;
    category: string;
    unit: string;
    base_selling_price: number;
    selling_price: number;
    current_stock: number;
  }[];
  created_at?: string;
  updated_at?: string;
}

export interface CategoryAnalyticsItem {
  category: string;
  product_count: number;
  stock_units: number;
  stock_value: number;
  units_sold: number;
  orders: number;
  revenue: number;
  cogs: number;
  profit: number;
  percentage: number;
  products: {
    id: number;
    product_name: string;
    trade_name?: string;
    company_name?: string;
    category: string;
    barcode?: string;
    batch_number?: string;
    unit: string;
    current_stock: number;
    selling_price: number;
    cost_price: number;
    units_sold: number;
    revenue: number;
    profit: number;
    orders: number;
  }[];
}

export interface RefillRecommendation {
  product_id: number;
  product_name: string;
  company_name?: string;
  trade_name?: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  purchase_price?: number;
  selling_price?: number;
  barcode?: string;
  units_sold_30d: number;
  times_sold_30d?: number;
  sales_velocity_per_day: number;
  daily_velocity?: number;
  days_of_stock_left: number;
  days_stock_remaining?: number;
  urgency: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  urgency_reason: string;
  reason?: string;
  suggested_refill_quantity: number;
  recommended_refill_quantity?: number;
  product?: Partial<Product>;
}

export interface AnalyticsData {
  period: {
    start: string;
    end: string;
    preset: string;
  };
  summary: {
    total_revenue: number;
    total_returns?: number;
    total_taxable: number;
    total_gst: number;
    total_bills: number;
    average_bill_value: number;
    total_cogs: number;
    gross_profit: number;
    gross_margin_percent: number;
  };
  day_wise: {
    date: string;
    label: string;
    revenue: number;
    bills: number;
    gst: number;
    profit: number;
    cogs: number;
  }[];
  monthly: {
    month: string;
    label: string;
    revenue: number;
    bills: number;
    gst: number;
    profit: number;
  }[];
  hourly: {
    hour: number;
    label: string;
    orders: number;
    revenue: number;
  }[];
  payment_breakdown: {
    method: string;
    count: number;
    amount: number;
    percentage: number;
  }[];
  category_breakdown?: CategoryAnalyticsItem[];
  top_products: {
    product_name: string;
    category?: string;
    quantity: number;
    revenue: number;
    cogs: number;
    profit: number;
    orders: number;
    unit: string;
  }[];
}


export interface SaleItem {
  id?: number;
  product_id: number;
  batch_id?: number;
  product_name: string;
  company_name?: string;
  trade_name?: string;
  batch_number: string;
  expiry_date?: string;
  hsn_code: string;
  unit: string;
  quantity: number;
  unit_price: number;
  price?: number;
  mrp: number;
  discount_percent: number;
  discount_amount: number;
  discount_mode?: 'PERCENT' | 'AMOUNT';
  taxable_amount: number;
  gst_rate: number;
  gst_amount?: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  total_amount: number;
  total?: number;
}

export interface Sale {
  id: number;
  invoice_number: string;
  invoice_date: string;
  sale_date?: string;
  customer_name: string;
  customer_phone?: string;
  customer_address?: string;
  customer_aadhar?: string;
  customer_gstin?: string;
  payment_mode: 'Cash' | 'UPI' | 'Card' | 'Credit' | 'Split' | 'Bank Transfer' | string;
  payment_method?: string;
  cash_paid?: number;
  upi_paid?: number;
  credit_amount?: number;
  customer_crops?: string;
  is_interstate: boolean;
  subtotal: number;
  gst_amount?: number;
  total_discount: number;
  bill_discount_percent?: number;
  bill_discount_amount?: number;
  total_taxable: number;
  total_cgst: number;
  total_sgst: number;
  total_igst: number;
  round_off: number;
  grand_total: number;
  vehicle_no?: string;
  eway_bill_no?: string;
  eway_bill_date?: string;
  notes?: string;
  status: 'Completed' | 'Cancelled' | 'Refunded' | string;
  created_by?: number | null;
  created_by_name?: string | null;
  created_by_username?: string | null;
  created_by_role?: 'ADMIN' | 'STAFF' | 'COUNTER' | string;
  billed_by?: string | null;
  whatsapp_dispatch?: WhatsAppDispatchResult | null;
  items: SaleItem[];
}

export interface PurchaseItem {
  id?: number;
  product_id?: number | null;
  product_name?: string;
  company_name?: string;
  trade_name?: string;
  batch_number: string;
  expiry_date?: string;
  hsn_code?: string;
  quantity: number;
  purchase_price: number;
  mrp: number;
  selling_price: number;
  gst_rate: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  total_amount: number;
}

export interface Purchase {
  id: number;
  supplier_name: string;
  supplier_gstin?: string;
  supplier_phone?: string;
  bill_number: string;
  bill_date: string;
  total_amount: number;
  total_tax: number;
  status: string;
  items: PurchaseItem[];
}

export interface Expense {
  id: number;
  category: 'Rent' | 'Electricity' | 'Transport' | 'Labor' | 'Packaging' | 'Office' | 'Internet' | 'Maintenance' | 'Misc';
  amount: number;
  expense_date: string;
  description: string;
  payment_mode: string;
}

export interface OCRCandidate {
  product_id?: number;
  product_name: string;
  category?: string;
  hsn_code: string;
  batch_number: string;
  expiry_date?: string;
  mrp: number;
  selling_price: number;
  cost_price: number;
  unit: string;
  gst_rate: number;
  current_stock?: number;
  confidence: number;
  raw_text: string;
}

export interface DashboardSummary {
  today_sales: number;
  today_bills: number;
  month_sales: number;
  month_purchases: number;
  total_inventory_value: number;
  low_stock_count: number;
  near_expiry_count: number;
  month_expenses: number;
  month_net_profit: number;
  recent_sales: Sale[];
  low_stock_products: Product[];
  near_expiry_products: Product[];
}

export interface ReturnEligibleItem {
  sale_item_id: number;
  product_id?: number;
  batch_id?: number;
  batch_number?: string;
  product_name: string;
  company_name?: string;
  net_content?: string;
  unit?: string;
  sold_quantity: number;
  previously_returned_quantity: number;
  available_return_quantity: number;
  unit_price: number;
  gst_rate: number;
  total_price: number;
}

export interface InvoiceReturnLookup {
  sale_id: number;
  invoice_number: string;
  sale_date: string;
  customer_name?: string;
  customer_phone?: string;
  original_grand_total: number;
  original_payment_method: string;
  items: ReturnEligibleItem[];
  existing_returns_count: number;
}

export interface SalesReturnItem {
  id?: number;
  sales_return_id?: number;
  sale_item_id?: number;
  product_id?: number;
  batch_id?: number;
  batch_number?: string;
  product_name: string;
  company_name?: string;
  net_content?: string;
  returned_quantity: number;
  unit_price: number;
  gst_rate: number;
  refund_taxable: number;
  refund_gst: number;
  refund_total: number;
}

export interface SalesReturn {
  id: number;
  return_number: string;
  sale_id: number;
  invoice_number: string;
  customer_name?: string;
  customer_phone?: string;
  refund_subtotal: number;
  refund_gst_amount: number;
  refund_grand_total: number;
  refund_payment_method: string;
  reason?: string;
  notes?: string;
  return_date: string;
  created_at: string;
  items: SalesReturnItem[];
}

export interface SalesReturnCreatePayload {
  sale_id: number;
  invoice_number: string;
  refund_payment_method?: string;
  reason?: string;
  notes?: string;
  items: {
    sale_item_id: number;
    returned_quantity: number;
  }[];
}

// ── Agri Doctor & Advisory ─────────────────────────────────────────
export interface AgriDoctorMatchingProduct {
  id: number;
  product_name: string;
  trade_name?: string;
  company_name?: string;
  category?: string;
  unit?: string;
  hsn_code?: string;
  gst_rate?: number;
  selling_price: number;
  mrp?: number;
  current_stock: number;
  batch_number?: string;
  expiry_date?: string;
  in_stock: boolean;
  matched_molecule?: string;
}

export interface AgriDoctorAdvisory {
  crop_name: string;
  hindi_name: string;
  pest_disease: string;
  disease_hindi: string;
  category: string;
  technical_molecule: string;
  dosage_per_pump: string;
  dosage_per_acre: string;
  symptoms: string;
  root_cause?: string;
  crop_safety_warning?: string;
  advisory_notes: string;
  matching_products: AgriDoctorMatchingProduct[];
}

export interface AgriDoctorCrop {
  crop_name: string;
  hindi_name: string;
  pest_count: number;
  pests: string[];
}

export interface PublicAgriQuestionResponse {
  is_agriculture_related: boolean;
  topic: string;
  answer: string;
  key_recommendations: string[];
  safety_note: string;
  provider: string;
}

export interface AgriDoctorApprovedMolecule {
  technical_molecule: string;
  active_keywords: string[];
  verified_brands: string[];
  dosage_per_pump: string;
  dosage_per_acre: string;
  phi_and_application: string;
}

export interface AgriDoctorDiagnosisResponse {
  is_agriculture_related: boolean;
  detected_crop: string;
  likely_condition: string;
  confidence: string;
  treatment_category: string;
  root_cause_explanation: string;
  approved_molecules: AgriDoctorApprovedMolecule[];
  verification_checklist: string[];
  crop_safety_warnings: string[];
  matching_products: AgriDoctorMatchingProduct[];
  out_of_stock_notice?: string | null;
  provider: string;
}

// ── Marketing & Seasonal WhatsApp Broadcast ─────────────────────────
export interface FarmerSegmentItem {
  customer_name: string;
  customer_phone: string;
  customer_address?: string;
  village?: string;
  total_bills: number;
  total_spend: number;
  last_visit_date?: string;
  preferred_categories: string[];
  pending_khata_balance: number;
  whatsapp_unsupported?: boolean;
  whatsapp_failure_reason?: string | null;
}

export interface SegmentSummaryResponse {
  total_farmers: number;
  total_matching: number;
  villages: string[];
  farmers: FarmerSegmentItem[];
}

export interface CampaignTemplate {
  id: string;
  title: string;
  season: string;
  category: string;
  template: string;
  description: string;
}

export interface MarketingCampaign {
  id: number;
  campaign_name: string;
  season: string;
  target_crop?: string;
  target_village?: string;
  template_text: string;
  total_recipients: number;
  sent_count: number;
  read_count?: number;
  revenue_attributed?: number;
  created_at: string;
}

// ── GST E-Way Bill ──────────────────────────────────────────────────
export interface EWayBillGeneratePayload {
  vehicle_no: string;
  trans_distance_km?: number;
  trans_mode?: string;
  vehicle_type?: string;
  transporter_id?: string;
  transporter_name?: string;
}

export interface EWayBillGenerateResponse {
  success: boolean;
  invoice_number: string;
  filename: string;
  eway_bill_data: Record<string, unknown>;
  portal_upload_url: string;
  instructions: string;
}

export type NotificationSeverity = 'critical' | 'warning' | 'info' | 'success';

export interface StoreNotification {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  category: string;
  route: string;
  count: number;
  created_at: string;
}

export interface StoreNotificationsResponse {
  unread_count: number;
  total_count: number;
  generated_at: string;
  notifications: StoreNotification[];
}

export interface FarmerUsedMolecule {
  molecule: string;
  product_name: string;
  category: string;
  last_purchased_at: string;
  days_since_last_use: number;
  purchase_count: number;
  resistance_risk: boolean;
}

export interface FarmerLookupSaleItem {
  product_id?: number;
  product_name: string;
  trade_name?: string | null;
  category?: string | null;
  batch_number?: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  gst_rate: number;
  hsn_code?: string | null;
}

export interface FarmerLookupSale {
  id: number;
  invoice_number: string;
  sale_date?: string | null;
  grand_total: number;
  payment_method: string;
  cash_paid?: number;
  upi_paid?: number;
  credit_amount?: number;
  customer_crops?: string | null;
  created_by_role?: string;
  billed_by?: string | null;
  items: FarmerLookupSaleItem[];
}

export interface FarmerLookupResponse {
  found: boolean;
  customer_name?: string;
  customer_phone: string;
  customer_address?: string | null;
  customer_aadhar?: string | null;
  customer_gstin?: string | null;
  bill_count: number;
  total_billed?: number;
  total_credit_billed?: number;
  total_repaid?: number;
  outstanding_balance: number;
  crops: string[];
  used_molecules: FarmerUsedMolecule[];
  recent_sales: FarmerLookupSale[];
  whatsapp_unsupported?: boolean;
  whatsapp_failure_reason?: string | null;
  whatsapp_failed_at?: string | null;
  whatsapp_failed_count?: number;
  ai_summary?: string | null;
  resistance_alerts?: string[];
  recommended_products?: FarmerRecommendedProduct[];
}

export interface AccountingExportSummary {
  from_date: string;
  to_date: string;
  shop_name: string;
  gstin: string;
  sales_count: number;
  sales_total: number;
  purchases_count: number;
  purchases_total: number;
  returns_count: number;
  returns_total: number;
  khata_receipts_count: number;
  khata_receipts_total: number;
  supplier_payouts_count: number;
  supplier_payouts_total: number;
  total_vouchers: number;
}

export interface GstProductSaleItem {
  product_id?: number | null;
  product_name: string;
  trade_name?: string;
  company_name?: string;
  category: string;
  hsn_code?: string;
  unit: string;
  gst_rate: number;
  invoice_count: number;
  quantity_sold: number;
  avg_unit_price: number;
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  total_gst: number;
  gross_sales: number;
  last_sold_date?: string | null;
}

export interface GstCategorySlabSummary {
  category: string;
  product_count: number;
  invoice_count: number;
  total_quantity: number;
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  total_gst: number;
  gross_sales: number;
}

export interface GstSlabProductGroup {
  gst_rate: number;
  slab_label: string;
  product_count: number;
  invoice_count: number;
  total_quantity: number;
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  total_gst: number;
  gross_sales: number;
  categories: GstCategorySlabSummary[];
  products: GstProductSaleItem[];
}

export interface GstProductsReportResponse {
  from_date?: string | null;
  to_date?: string | null;
  applied_gst_rate?: number | null;
  applied_category?: string | null;
  total_slabs_with_sales: number;
  total_products_sold: number;
  total_quantity: number;
  total_taxable: number;
  total_cgst: number;
  total_sgst: number;
  total_igst: number;
  total_gst: number;
  total_gross_sales: number;
  available_categories: string[];
  slabs: GstSlabProductGroup[];
}

export interface FarmerTopProduct {
  product_id?: number | null;
  product_name: string;
  purchase_count: number;
  total_qty: number;
  total_spend: number;
}

export interface FarmerRecentSaleItem {
  product_id?: number | null;
  product_name: string;
  trade_name?: string | null;
  quantity: number;
  unit?: string | null;
  total: number;
}

export interface FarmerRecentSale {
  id: number;
  invoice_number: string;
  sale_date: string;
  payment_method: string;
  grand_total: number;
  invoice_pdf_url?: string;
  items: FarmerRecentSaleItem[];
}

export interface FarmerDirectoryEntry {
  farmer_key: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_address?: string | null;
  customer_aadhar?: string | null;
  customer_gstin?: string | null;
  crops: string[];
  total_spend: number;
  bill_count: number;
  avg_bill_value: number;
  outstanding_balance: number;
  total_paid_khata: number;
  first_visit_date: string;
  last_visit_date: string;
  days_since_last_visit: number;
  loyalty_tier: string;
  visit_urgency: string;
  avg_days_between_visits?: number | null;
  predicted_next_visit_date?: string | null;
  estimated_next_basket_value: number;
  quick_prediction: string;
  top_products: FarmerTopProduct[];
  used_molecules: FarmerUsedMolecule[];
  recent_sales: FarmerRecentSale[];
  whatsapp_supported: boolean;
  whatsapp_unsupported: boolean;
  whatsapp_failure_reason?: string | null;
  whatsapp_failed_at?: string | null;
  whatsapp_me_url?: string | null;
}

export interface FarmersDirectorySummary {
  total_farmers: number;
  top_buyers_count: number;
  khata_due_count: number;
  reorder_due_count: number;
  whatsapp_ready_count: number;
  whatsapp_unsupported_count: number;
  total_khata_outstanding: number;
}

export interface FarmersDirectoryResponse {
  summary: FarmersDirectorySummary;
  total: number;
  limit: number;
  offset: number;
  farmers: FarmerDirectoryEntry[];
}

export interface FarmerAiPredictionItem {
  item_or_category: string;
  category: string;
  confidence: string;
  reason: string;
  suggested_timing: string;
}

export interface FarmerRecommendedProduct {
  product_id: number;
  product_name: string;
  trade_name?: string | null;
  category: string;
  batch_number?: string | null;
  expiry_date?: string | null;
  selling_price: number;
  current_stock: number;
  unit: string;
  reason?: string;
}

export interface FarmerAiInsightsResponse {
  farmer_key: string;
  customer_name: string;
  ai_provider: string;
  generated_at: string;
  loyalty_tier: string;
  visit_urgency: string;
  predicted_next_visit_date?: string | null;
  estimated_next_basket_value: number;
  summary: string;
  next_purchase_predictions: FarmerAiPredictionItem[];
  recommended_in_stock_products: FarmerRecommendedProduct[];
  resistance_alerts: string[];
  agronomic_tips: string[];
  khata_risk_note: string;
  whatsapp_draft: string;
}

export interface FarmerWhatsAppSendResponse {
  status: string;
  sent: boolean;
  whatsapp_unsupported: boolean;
  provider?: string;
  phone?: string | null;
  wa_me_url?: string | null;
  message_id?: string | null;
  reason?: string | null;
  error_code?: string | null;
  error?: string | null;
  message: string;
}

export interface SupportTicketMessage {
  id: number;
  ticket_id: number;
  sender_type: 'CUSTOMER' | 'PLATFORM_ADMIN';
  sender_name: string;
  message: string;
  created_at?: string | null;
}

export interface SupportTicket {
  id: number;
  ticket_number: string;
  shop_id: number;
  requester_name: string;
  requester_phone?: string | null;
  requester_email?: string | null;
  preferred_contact: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  unread_by_customer: boolean;
  last_message_at?: string | null;
  resolved_at?: string | null;
  created_at?: string | null;
  message_count: number;
  messages: SupportTicketMessage[];
}

export interface SupportTicketListResponse {
  total: number;
  open_count: number;
  unread_replies_count: number;
  tickets: SupportTicket[];
}

export interface SupportTicketCreatePayload {
  subject: string;
  description: string;
  category: string;
  priority: string;
  requester_phone?: string;
  preferred_contact: string;
}

export interface DocArticle {
  id: string;
  section_id: string;
  title: string;
  route: string;
  badge: string;
  keywords?: string[];
  summary: string;
  steps?: string[];
  tips?: string[];
}

export interface DocSection {
  id: string;
  title: string;
  subtitle: string;
  route: string;
  articles: DocArticle[];
}

export interface DocFaq {
  id: string;
  category: string;
  question: string;
  answer: string;
  route: string;
  article_id: string;
  keywords?: string[];
}

export interface SupportDocsResponse {
  sections: DocSection[];
  faqs: DocFaq[];
  quick_prompts: string[];
  total_articles: number;
  total_faqs: number;
}

export interface SupportAssistantTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface SupportAssistantTicketSnapshot {
  id: number;
  ticket_number: string;
  status: string;
  priority: string;
  category: string;
  subject: string;
  unread_by_customer: boolean;
  last_message_at?: string | null;
}

export interface SupportAssistantSuggestedTicket {
  subject: string;
  category: string;
  priority: string;
  description: string;
}

export interface SupportAssistantResponse {
  answer: string;
  steps: string[];
  matched_docs: DocArticle[];
  matched_faqs: DocFaq[];
  ticket_status_snapshot: SupportAssistantTicketSnapshot[];
  recommend_escalation: boolean;
  provider: string;
  suggested_ticket: SupportAssistantSuggestedTicket;
}


