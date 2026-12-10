"""
Comprehensive Single-Source-of-Truth Documentation & FAQs for NockBill Agro ERP.

Used by:
1. `GET /api/support/docs` -> Rendered interactively inside the in-app `/docs` Knowledge Base.
2. `POST /api/support/assistant` -> Grounds the AI Support Chatbot so it can answer any
   user question about any minute feature or workflow before escalating unresolved cases
   to the isolated Platform Owner Admin Portal.
"""
from typing import Any, Dict, List


QUICK_SUPPORT_PROMPTS: List[str] = [
    "How do I take Cash + UPI + Partial Khata split payment on one bill?",
    "How does Park / Hold Bill (F9) multi-cart work?",
    "Why is a batch selected automatically and how do I pick another batch?",
    "How do automatic WhatsApp invoice PDFs and non-WhatsApp numbers work?",
    "How do I export Tally Prime XML or Busy Excel for my CA?",
    "How do I view GST-slab-wise product and category sales reports?",
    "Check status of my open support tickets",
]


DOC_SECTIONS: List[Dict[str, Any]] = [
    {
        "id": "getting-started",
        "title": "Getting Started, Login & Store Settings",
        "subtitle": "Owner & Staff terminal sign-in, license setup, custom invoice themes, and workspace controls.",
        "route": "/settings",
        "articles": [
            {
                "id": "owner-vs-staff-login",
                "section_id": "getting-started",
                "title": "Store Owner vs Staff / Cashier Terminal Login",
                "route": "/login",
                "badge": "Authentication",
                "keywords": [
                    "login", "sign in", "staff", "cashier", "shop id", "SHOP-00001",
                    "forgot password", "otp", "google", "captcha", "reset password",
                ],
                "summary": "Owners log in directly with Mobile, Email, GSTIN, or Google; Staff/Cashier operators use their Shop Account ID plus staff credentials.",
                "steps": [
                    "Open `/login` and choose either **Shop Owner (Root)** or **Staff / Cashier User**.",
                    "For **Shop Owner**, click **Sign in with Google** or enter your registered Mobile Number, Email, or GSTIN, password, and the 6-character security CAPTCHA.",
                    "For **Staff / Cashier**, enter your store's **Shop Account ID** (e.g., `SHOP-00001`), your assigned Staff Username, Staff Password, and the 6-character CAPTCHA.",
                    "If you forget your master password, click **Forgot Password?**, enter your email or mobile, verify the 6-digit OTP, and set a new password.",
                ],
                "tips": [
                    "Clicking **Lock Counter & Logout** revokes all active JWT sessions server-side for complete counter security.",
                    "Never refresh the browser mid-CAPTCHA without clicking **Refresh** on the security image if a code expires.",
                ],
            },
            {
                "id": "store-profile-licenses",
                "section_id": "getting-started",
                "title": "Configuring GSTIN, Fertilizer / Pesticide / Seed Licenses & Bank UPI",
                "route": "/settings",
                "badge": "Store Setup",
                "keywords": [
                    "settings", "gstin", "license", "fertilizer license", "pesticide license",
                    "seed license", "upi", "upi id", "qr", "shop name", "address", "state",
                ],
                "summary": "Set your legal store identity, FCO & Insecticide Act license numbers, and Merchant UPI ID so every invoice and Form O report carries valid statutory headers.",
                "steps": [
                    "Navigate to **Settings** (`/settings`) using the left sidebar.",
                    "Under **Store Profile & Statutory Licenses**, enter your Shop Name, Legal Name, 15-character GSTIN, Registered State (used to auto-switch CGST+SGST vs IGST), Phone, Email, and Address.",
                    "Fill in your **Fertilizer License No.**, **Pesticide License No.**, and **Seed License No.** — these print on thermal receipts, PDF invoices, and display live in the top navbar.",
                    "Enter your store **UPI ID** (VPA) so POS billing automatically generates scannable UPI QR codes for instant farmer payments.",
                    "Click **Save Store Settings** to sync immediately across all terminals.",
                ],
                "tips": [
                    "Your Top Navigation Bar **Cloud Sync** indicator shows your active synchronization status; use the **Docs** button right next to it anytime for help.",
                    "Shop Staff do not have access to Settings by default unless explicitly permitted by the Store Owner.",
                ],
            },
            {
                "id": "invoice-templates-theme-sidebar",
                "section_id": "getting-started",
                "title": "Invoice Templates Studio, Dark/Light Theme & Collapsible Sidebar",
                "route": "/settings",
                "badge": "Workspace UI",
                "keywords": [
                    "template", "classic gst", "modern corporate", "compact retail", "logo",
                    "dark mode", "light mode", "sidebar", "collapse", "left panel", "navigation",
                ],
                "summary": "Customize invoice layout styles and tailor your counter display with Dark/Light mode and a collapsible left navigation rail.",
                "steps": [
                    "In **Settings -> Invoice Templates**, pick from **Classic GST (`CLASSIC_GST`)**, **Modern Corporate (`MODERN_CORPORATE`)**, or **Compact Retail (`COMPACT_RETAIL`)**, upload your shop logo, and save.",
                    "Click the **Moon / Sun** button in the top navbar to switch between Dark Mode and Crisp Light Mode; your preference is saved automatically.",
                    "Click the **Collapse Panel** icon next to your store name in the left sidebar to minimize the sidebar into a compact symbol rail; click the expand icon or hover when closed to expand names again.",
                ],
                "tips": [
                    "Compact Retail saves paper on 80mm thermal rolls during peak sowing rush.",
                ],
            },
        ],
    },
    {
        "id": "overview-dashboard",
        "title": "Executive Overview & Fast-Till Dashboard",
        "subtitle": "Live counter KPIs, progressive skeleton shimmer loading, Fast-Till staging, and expiry radar.",
        "route": "/dashboard",
        "articles": [
            {
                "id": "dashboard-kpis-and-shimmer",
                "section_id": "overview-dashboard",
                "title": "Reading Counter KPIs, Expiry Radar & Live Store Notifications",
                "route": "/dashboard",
                "badge": "Overview",
                "keywords": [
                    "overview", "dashboard", "today gross", "monthly sales", "stock valuation",
                    "khata exposure", "counter velocity", "notifications", "bell", "expiry radar",
                ],
                "summary": "Track daily counter turnover, monthly sales, inventory value, Khata receivables, and actionable low-stock/near-expiry alerts in real time.",
                "steps": [
                    "Open **Overview** (`/dashboard`) to inspect the four primary metrics: **Today's Gross**, **Monthly Sales**, **Stock Valuation**, and **Khata Exposure**.",
                    "Each widget loads progressively with a shimmer animation so key numbers appear right away without blocking on slower tables.",
                    "Click the **Bell** icon in the top header to view live alerts (near-expiry batches, low stock items, unread support replies) and jump straight to the relevant screen.",
                    "Use the **Expiry Radar** table at the bottom to toggle between `<30 Days (Critical)` and all upcoming expiries, or print Form O / open AI Lens.",
                ],
                "tips": [
                    "Hover over the info **(i)** icon on any KPI card to see its exact formula and accounting definition.",
                ],
            },
            {
                "id": "dashboard-fast-till",
                "section_id": "overview-dashboard",
                "title": "Fast-Till Product Search & Staging into POS",
                "route": "/dashboard",
                "badge": "Counter Speed",
                "keywords": [
                    "fast till", "omnibar", "quick stage", "dashboard cart", "f1", "shortcut",
                    "tender", "proceed to billing", "80mm test slip",
                ],
                "summary": "Search products by molecule, brand, batch, or HSN right on the Overview screen, pre-select Cash/UPI/Credit, and push straight into POS checkout.",
                "steps": [
                    "Type a product name, molecule, barcode, batch number, or HSN code inside the **Fast-Till Omnibar** on `/dashboard`.",
                    "Click a matching product to stage it into your quick cart with automatic FEFO/FIFO oldest-batch selection.",
                    "Choose the preferred payment mode (`F4` UPI, `F5` Cash, `F6` Credit/Khata) and enter farmer mobile if needed.",
                    "Click **Proceed to Billing (`F1`)** to transfer the staged cart directly into `/billing` with one tap.",
                ],
                "tips": [
                    "If Credit/Khata is selected, a valid 10-digit farmer mobile number is mandatory.",
                ],
            },
        ],
    },
    {
        "id": "pos-billing",
        "title": "1-2-3 Guided POS Billing, Split Payments & Auto WhatsApp",
        "subtitle": "Rapid barcode billing, Cash + UPI + Partial Khata splits, Park/Hold Multi-Cart, FEFO batches, and automatic WhatsApp PDFs.",
        "route": "/billing",
        "articles": [
            {
                "id": "guided-pos-flow",
                "section_id": "pos-billing",
                "title": "Complete a Bill Using the 1-2-3 POS Flow & Keyboard Shortcuts",
                "route": "/billing",
                "badge": "Core POS",
                "keywords": [
                    "pos", "billing", "invoice", "barcode", "scanner", "1-2-3", "gst",
                    "discount", "mobile recommended", "walkin", "tax inclusive", "checkout",
                ],
                "summary": "Generate GST-compliant tax invoices in seconds using guided Step 1 (Add Items), Step 2 (Farmer Details), and Step 3 (Payment & Complete).",
                "steps": [
                    "**Step 1 — Scan or Add Items:** Scan a product barcode with your USB scanner or search by trade name, active molecule, or HSN in `/billing`. Adjust quantity or line/bill discount (%) if needed.",
                    "**Step 2 — Farmer Details:** Enter the farmer's 10-digit mobile number (`Mobile Recommended`). Existing farmer profiles auto-load; for new numbers, fill in the prompted name and village right inline. Walk-ins without mobile are supported for Cash/UPI only.",
                    "**Step 3 — Payment & Complete:** Pick Cash, UPI, Credit (Khata), or Split Settlement, review the tax-inclusive payable total (retail price already includes GST — tax is never added on top), and click **Complete & Issue Bill**.",
                    "Use keyboard shortcuts `F1` (open POS), `F9` (Park current cart), and review/print using the inbuilt PDF viewer or 80mm thermal PDF.",
                ],
                "tips": [
                    "Every completed invoice records who issued it (Admin vs exact Staff username) for shift accountability.",
                ],
            },
            {
                "id": "split-payments-one-bill",
                "section_id": "pos-billing",
                "title": "Split Payments on One Bill (Cash + UPI + Partial Khata)",
                "route": "/billing",
                "badge": "Split Tender",
                "keywords": [
                    "split payment", "partial khata", "cash and upi", "mixed payment",
                    "part payment", "credit split", "multi payment",
                ],
                "summary": "Let a farmer pay any combination of Cash + UPI + Partial Khata on a single invoice (e.g., Rs 1,000 Cash + Rs 500 UPI + Rs 700 Khata).",
                "steps": [
                    "In **POS Billing -> Step 3 (Payment)**, choose **Split Payment (Cash + UPI + Khata)**.",
                    "Enter the exact amount collected in the **Cash** field, **UPI** field, and remaining balance in **Khata (Credit)** so the total matches the grand bill amount.",
                    "Whenever any non-zero amount goes to **Khata (Credit)**, a valid 10-digit farmer mobile number is strictly required in Step 2 so the unpaid credit ledger posts accurately.",
                    "Complete the bill — both the printed invoice and Khata ledger log the exact split breakdown.",
                ],
                "tips": [
                    "Cash + UPI splits without any Khata balance do not require mandatory farmer registration, though mobile is still recommended for WhatsApp receipts.",
                ],
            },
            {
                "id": "park-hold-multicart",
                "section_id": "pos-billing",
                "title": "Hold / Park Bill (Multi-Cart F9)",
                "route": "/billing",
                "badge": "Multi-Cart",
                "keywords": [
                    "hold bill", "park bill", "multi cart", "f9", "resume bill", "queue",
                    "wait customer", "pause billing",
                ],
                "summary": "Park an in-progress farmer cart with one click when someone steps aside to check dosage or fetch cash, bill the next customer, and resume without re-scanning.",
                "steps": [
                    "While items are staged in the POS cart, click **Park Bill (F9)** (or press `F9`) at the top of `/billing`.",
                    "NockBill saves the full cart, farmer details, selected batches, and discounts into the **Parked Bills On Hold** tray and clears the active counter for the next farmer.",
                    "After billing the next customer, open **Parked Bills On Hold** and click **Resume** on the paused cart to restore every line item instantaneously.",
                ],
                "tips": [
                    "You can hold multiple farmer carts simultaneously during rush hours.",
                ],
            },
            {
                "id": "fefo-fifo-batch-selection",
                "section_id": "pos-billing",
                "title": "Oldest / Earliest-Expiring Batch Selection (FEFO / FIFO)",
                "route": "/billing",
                "badge": "Batch Rotation",
                "keywords": [
                    "fefo", "fifo", "oldest batch", "expiry", "batch selector", "lot number",
                    "recommended batch", "manual batch",
                ],
                "summary": "NockBill automatically picks the recommended oldest or earliest-expiring stock batch first while allowing manual override when needed.",
                "steps": [
                    "When you add a multi-batch product in POS Billing, NockBill applies category-aware rotation: **FEFO (First-Expired, First-Out)** for Pesticides, Bio-Fertilizers, Micronutrients, Seeds & Organic; **FIFO (Oldest Added First)** for Fertilizers & Farm Equipment.",
                    "The **Recommended** badge marks the automatically selected batch.",
                    "To sell a different batch/lot manually, use the **Batch Selector dropdown** right on the cart row to switch to any available active batch.",
                    "If a sale quantity exceeds one batch's remaining stock, NockBill automatically cascades across batches oldest-first so stock stays accurate.",
                ],
                "tips": [
                    "Expired batches cannot be recommended for crop spraying when healthier batches exist.",
                ],
            },
            {
                "id": "auto-whatsapp-and-non-wa",
                "section_id": "pos-billing",
                "title": "Auto WhatsApp PDF Dispatch, Inbuilt PDF Viewer & Non-WhatsApp Numbers",
                "route": "/billing",
                "badge": "WhatsApp & PDF",
                "keywords": [
                    "whatsapp", "auto send", "invoice pdf", "non whatsapp", "not delivered",
                    "landline", "pdf viewer", "inbuilt pdf", "open in browser", "blob",
                ],
                "summary": "Automatically send GST invoice PDFs to farmer WhatsApp numbers on checkout, preview PDFs inside the app, and track undeliverable numbers.",
                "steps": [
                    "Ensure the **Auto-Send Invoice to WhatsApp** toggle in `/billing` is turned on and enter a 10-digit customer mobile number.",
                    "When you complete the bill, NockBill dispatches the Tax Invoice PDF to the customer's WhatsApp automatically (or opens a pre-filled WhatsApp share link with PDF when Cloud API isn't connected).",
                    "If WhatsApp delivery fails (e.g., landline or non-WhatsApp keypad phone), the number is flagged as **Non-WhatsApp** in **Farmers Info** (`/farmers`) so counter staff can ask for an updated WhatsApp number on the customer's next visit.",
                    "Clicking **Preview PDF** opens invoices and reports inside NockBill's **Inbuilt PDF Viewer Modal**, where you can inspect, download with standardized filenames, or click **Open in Browser Tab** (uses safe same-origin Blob URLs authenticated via your session).",
                ],
                "tips": [
                    "`blob:https://nockbill.com/...` URLs are generated locally in browser memory from authorized PDF streams and cannot be accessed outside your device.",
                ],
            },
        ],
    },
    {
        "id": "inventory-batches",
        "title": "Inventory, Batch Refills, Barcodes & Purchases",
        "subtitle": "Agro categories, multi-batch lot refilling, Code-128 thermal labels, OCR inward purchase entry, and price lists.",
        "route": "/inventory",
        "articles": [
            {
                "id": "agro-categories-gst",
                "section_id": "inventory-batches",
                "title": "Supported Agro Categories, HSN Defaults & Multi-Batch Stock Refill",
                "route": "/inventory",
                "badge": "Inventory",
                "keywords": [
                    "inventory", "category", "fertilizer", "pesticide", "seeds", "micronutrients",
                    "bio-fertilizer", "organic", "farm equipment", "refill", "add batch", "lot number",
                ],
                "summary": "Manage Fertilizers (5% GST), Pesticides (18% GST), Seeds (0% GST), Micronutrients (5% GST), Bio-Fertilizers, Organic inputs, and Farm Equipment with per-batch lot & expiry tracking.",
                "steps": [
                    "Open **Inventory** (`/inventory`) and click **Add Product** to create a SKU with Brand, Trade Name/Molecule, Category, HSN Code, Unit, Minimum Stock threshold, and optional Pack Variants (e.g., 250ml, 500ml, 1L).",
                    "To replenish an existing SKU with a fresh shipment at a new batch number, expiry date, or purchase price, click **Refill / Add Batch** on that product instead of duplicating the SKU.",
                    "Each refill creates a distinct **Batch / Lot** entry with its own receipt date (`created_at`), `expiry_date`, cost price, and selling price while syncing total stock cleanly.",
                    "Use the **Low Stock** and **Near Expiry** toggles at the top of Inventory to audit items needing immediate reorder or clearance discounts.",
                ],
                "tips": [
                    "NockBill maintains a single unified store shelf inventory so stock counts, batches, and billing stay synchronized and audit-ready.",
                ],
            },
            {
                "id": "barcodes-and-inward-purchases",
                "section_id": "inventory-batches",
                "title": "Code-128 Thermal Barcode Labels, Supplier Purchases & OCR",
                "route": "/purchases",
                "badge": "Purchases & Labels",
                "keywords": [
                    "barcode", "code-128", "thermal label", "print barcode", "purchase",
                    "inward", "supplier", "ocr", "scan bill", "price list", "wholesale",
                ],
                "summary": "Print Code-128 barcode stickers for products/variants, record distributor purchases with OCR bill extraction, and manage bulk price lists.",
                "steps": [
                    "In **Inventory** (`/inventory`), click **Barcode Label** on any product or variant to generate crisp **Code-128** labels ready for thermal sticker printers.",
                    "Open **Purchases** (`/purchases`) to log distributor inward bills or upload a distributor invoice photo/PDF for OCR item extraction into stock batches.",
                    "Visit **Price Lists** (`/price-lists`) to configure retail, dealer, or bulk discount tiers applied automatically when matching buyers shop.",
                ],
                "tips": [
                    "Auto-generated store barcodes (`10001`, `10002`...) are isolated per shop so multiple stores never collide.",
                ],
            },
        ],
    },
    {
        "id": "returns-credit-notes",
        "title": "Sales Returns & Credit Notes",
        "subtitle": "Look up original invoices, restock returned batches, refund or adjust Khata, and print credit notes.",
        "route": "/returns",
        "articles": [
            {
                "id": "process-sales-return",
                "section_id": "returns-credit-notes",
                "title": "Processing Partial or Full Farmer Sales Returns",
                "route": "/returns",
                "badge": "Returns",
                "keywords": [
                    "return", "sales return", "refund", "credit note", "restock", "damage", "partial return",
                ],
                "summary": "Look up any completed invoice by invoice number, return partial or full quantities, restore batch inventory, and reverse Khata credit cleanly.",
                "steps": [
                    "Navigate to **Returns** (`/returns`) and enter the original **Invoice Number** (e.g., `INV-S1-202612-00001`).",
                    "Select the items and exact quantities being returned, choose Refund Mode (`Cash`, `UPI`, or `Khata Credit Adjustment`), and enter a brief reason.",
                    "Submit the return — NockBill automatically restocks the returned quantity into the matching product & batch, adjusts farmer Khata balance if applicable, and generates a downloadable Credit Note PDF.",
                ],
                "tips": [
                    "GST summaries and Dashboard Net Sales automatically subtract Sales Returns so tax filings stay 100% accurate.",
                ],
            },
        ],
    },
    {
        "id": "farmers-leaderboard-khata",
        "title": "Farmers Info AI, Customer Leaderboard & Khata",
        "subtitle": "Paginated farmer directory, AI purchase predictions, crop/molecule history, standalone Leaderboard, and Form O / Form M.",
        "route": "/farmers",
        "articles": [
            {
                "id": "farmers-info-ai-and-crops",
                "section_id": "farmers-leaderboard-khata",
                "title": "Farmers Info Directory, Crop Profile, Invoices History & AI Predictions",
                "route": "/farmers",
                "badge": "Farmer CRM + AI",
                "keywords": [
                    "farmers info", "farmer", "hover", "click farmer", "pagination", "search farmer",
                    "crop profile", "invoices history", "used molecules", "ai prediction",
                    "whatsapp farmer", "non whatsapp",
                ],
                "summary": "Search across 1,000+ paginated farmers, hover for quick metrics, click any farmer to view their Crops, Used Molecules, Invoice History, and AI reorder predictions.",
                "steps": [
                    "Open **Farmers Info** (`/farmers`) from the sidebar. Use the search bar (name, mobile, village) and pagination controls (`Page 1`, `2`, ...) to browse large farmer bases smoothly.",
                    "**Hover** over any farmer card to see a stable summary popover without layout flicker.",
                    "**Click** a farmer to open their full detail panel containing **Crop Profile** tags (update Cotton, Paddy, Chilli, etc.), **Previously Used Molecules** (avoid repeating identical chemicals to prevent pest resistance), **Invoices History** (re-view any past PDF), and **AI Purchase Predictions** (likely next input & timing).",
                    "Send WhatsApp follow-ups directly from the panel, or update a flagged **Non-WhatsApp** phone number when the farmer visits again.",
                ],
                "tips": [
                    "Recording crops for each grower powers both Agri Doctor resistance safety checks and AI seasonal demand predictions.",
                ],
            },
            {
                "id": "standalone-leaderboard",
                "section_id": "farmers-leaderboard-khata",
                "title": "Customer Purchase Leaderboard & Relationship Tracking",
                "route": "/leaderboard",
                "badge": "Loyalty",
                "keywords": [
                    "leaderboard", "top customers", "best buyers", "ranking", "repeat buyers", "loyalty",
                ],
                "summary": "View your top-purchasing farmers ranked by lifetime spend and visit count in a dedicated Leaderboard page to nurture long-term relationships.",
                "steps": [
                    "Click **Leaderboard** (`/leaderboard`) in the left navigation panel (dedicated standalone view separate from GST & Reports).",
                    "Filter by date range or search by grower name/mobile to see Rank, Total Spend, Bill Count, Last Visit, and Khata Status.",
                    "Click any top customer to send a thank-you or seasonal advisory message on WhatsApp.",
                ],
                "tips": [
                    "Leaderboard rankings exclude anonymous walk-in entries with no phone number so relationship data stays clean.",
                ],
            },
            {
                "id": "khata-and-statutory-registers",
                "section_id": "farmers-leaderboard-khata",
                "title": "Khata Credit Recovery, Shift Handover & Form O / Form M Registers",
                "route": "/khata",
                "badge": "Credit & FCO",
                "keywords": [
                    "khata", "udhar", "credit", "payment recovery", "reminder", "shift handover",
                    "form o", "form m", "fco 1985", "license register",
                ],
                "summary": "Record farmer credit repayments, send WhatsApp balance reminders, reconcile daily counter cash shifts, and download Form O / Form M PDFs.",
                "steps": [
                    "Open **Khata** (`/khata`) to view all active credit balances, log partial or full repayments (Cash/UPI), and trigger WhatsApp payment reminders.",
                    "Use the **Shift Handover** tab at day-end to tally opening cash, Cash/UPI/Khata collections, cash drops, and issuer variance.",
                    "Switch to the **Compliance (Form O & Form M)** tab to download government-inspection-ready **Form O (Fertilizer Control Order 1985)** and **Form M (Insecticides Act)** PDFs.",
                ],
                "tips": [
                    "Credit repayments update farmer balances atomically with row locking so double-submissions never corrupt totals.",
                ],
            },
        ],
    },
    {
        "id": "reports-accounting-analytics",
        "title": "GST Reports, Tally/Busy Accounting Export & Analytics",
        "subtitle": "GST-slab-wise product reports, Tally Prime XML & Busy Excel exports, standardized PDF filenames, and category analytics.",
        "route": "/reports",
        "articles": [
            {
                "id": "gst-slab-wise-reports",
                "section_id": "reports-accounting-analytics",
                "title": "GST-Slab-Wise Product & Category Sales Reports (0%, 5%, 12%, 18%, 28%)",
                "route": "/reports",
                "badge": "GST Filing",
                "keywords": [
                    "gst report", "gst slab", "18% gst", "5% gst", "0% gst", "gstr-1", "gstr-3b",
                    "cgst", "sgst", "igst", "p&l", "profit and loss", "pdf naming", "issuer",
                ],
                "summary": "Break down exact product and category sales grouped by GST rate slab (e.g., all 18% pesticide SKUs vs 5% fertilizer SKUs), alongside GSTR-1, GSTR-3B, Cashbook, and P&L.",
                "steps": [
                    "Navigate to **GST & Reports** (`/reports`) and pick your Date Range (Today, This Month, Quarter, or Custom).",
                    "Select the **GST Slab Breakdown** tab to inspect exact quantities, taxable values, CGST, SGST, and IGST grouped per GST percentage slab (`0%`, `5%`, `12%`, `18%`, `28%`) and drill down into the underlying products.",
                    "Review **Bill Issuer Attribution** (Admin vs Staff name) across invoice registers, and click **Preview PDF** or **Download Excel** — every exported file uses a standardized naming convention (`NockBill_<Shop>_<ReportType>_<Period>.pdf`).",
                ],
                "tips": [
                    "Profit & Loss computes true COGS using each sold item's batch purchase price and subtracts store expenses and returns.",
                ],
            },
            {
                "id": "tally-busy-accounting-export",
                "section_id": "reports-accounting-analytics",
                "title": "One-Click Tally Prime (.xml) & Busy Accounting (.xlsx) CA Export",
                "route": "/reports",
                "badge": "CA Export",
                "keywords": [
                    "tally", "tally prime", "tally xml", "busy", "busy accounting", "ca export",
                    "voucher", "accounting export",
                ],
                "summary": "Export Sales Vouchers, Purchases, Credit Notes, and Khata Receipts directly in Tally Prime XML or Busy Excel format so your CA never re-enters bills manually.",
                "steps": [
                    "Open **GST & Reports -> Tally / Busy Export** (`/reports`).",
                    "Choose the period Start Date and End Date and preview voucher counts in the summary cards.",
                    "Click **Export Tally Prime (.xml)** to download a Tally-importable voucher XML, or **Export Busy / CA Excel (.xlsx)** for formatted multi-sheet CA workbooks.",
                ],
                "tips": [
                    "Always verify your Store State & GSTIN in **Settings** before exporting so intra-state CGST/SGST and inter-state IGST ledgers map cleanly in Tally.",
                ],
            },
            {
                "id": "store-analytics",
                "section_id": "reports-accounting-analytics",
                "title": "Store Category Mix, Margin & Credit Aging Analytics",
                "route": "/analytics",
                "badge": "Insights",
                "keywords": [
                    "analytics", "charts", "margin", "profit", "category share", "revenue trend",
                ],
                "summary": "Visualize category-wise revenue share, cost-of-goods margins, daily sales trends, and stock turnover across periods.",
                "steps": [
                    "Open **Analytics** (`/analytics`) from the sidebar.",
                    "Inspect revenue vs profit breakdown by Fertilizer, Pesticide, Seeds, Micronutrients, Bio-Fertilizer, and Farm Equipment.",
                    "Identify high-margin categories and fast-moving SKUs to prioritize purchase orders.",
                ],
                "tips": [
                    "Analytics respects Role-Based Access Control (`reports` permission).",
                ],
            },
        ],
    },
    {
        "id": "agri-doctor-campaigns",
        "title": "Agri Doctor AI & WhatsApp Broadcast Campaigns",
        "subtitle": "Crop-safe pest & disease molecule recommendations matched to shop stock, plus English WhatsApp campaigns.",
        "route": "/campaigns",
        "articles": [
            {
                "id": "agri-doctor-usage",
                "section_id": "agri-doctor-campaigns",
                "title": "Using Agri Doctor AI Lens for Crop-Safe Stock Recommendations",
                "route": "/dashboard",
                "badge": "Agronomy AI",
                "keywords": [
                    "agri doctor", "ai lens", "crop disease", "pest", "dosage", "molecule",
                    "crop safety", "herbicide quarantine", "15l pump",
                ],
                "summary": "Diagnose crop pests/diseases and match only crop-safe, unexpired in-stock shop products with ICAR/CIB&RC 15L pump and per-acre dosages.",
                "steps": [
                    "Click **AI Lens / Agri Doctor** from Overview (`/dashboard`) or **Agri Doctor** inside **POS Billing** (`/billing`).",
                    "Select the Crop (e.g., Cotton, Paddy, Chilli, Tomato) and describe the symptoms (e.g., *leaves curling with whitefly*). Press Enter or click **Diagnose**.",
                    "Review root cause, approved technical molecules, pump/acre dosages, and **verified in-stock matching items** from your inventory.",
                    "Click **Stage to POS** to add safe recommended items directly to an active farmer bill.",
                ],
                "tips": [
                    "Built-in safety guardrails block crop-destroying herbicides like 2,4-D from ever being suggested on broadleaf crops.",
                ],
            },
            {
                "id": "whatsapp-campaigns",
                "section_id": "agri-doctor-campaigns",
                "title": "Running Targeted WhatsApp Campaigns for Farmer Segments",
                "route": "/campaigns",
                "badge": "Broadcasts",
                "keywords": [
                    "campaign", "broadcast", "whatsapp campaign", "marketing", "segment", "crop alert",
                ],
                "summary": "Send English seasonal advisories, stock arrival alerts, and clearance offers to targeted farmer crop segments via WhatsApp.",
                "steps": [
                    "Go to **Campaigns** (`/campaigns`).",
                    "Select a target segment (by Crop, Recent Buyers, Khata Balance, or All WhatsApp-Verified Growers).",
                    "Compose or pick a template message and click **Launch / Dispatch Campaign** (non-WhatsApp numbers are automatically skipped).",
                ],
                "tips": [
                    "Clear non-WhatsApp flagged numbers in **Farmers Info** regularly to maximize delivery reach.",
                ],
            },
        ],
    },
    {
        "id": "rbac-hardware-support",
        "title": "Staff Permissions, Hardware Setup & Support Escalation",
        "subtitle": "Granular staff module permissions, 80mm thermal printers, USB barcode scanners, and Support -> Admin Portal escalation.",
        "route": "/support",
        "articles": [
            {
                "id": "staff-rbac-permissions",
                "section_id": "rbac-hardware-support",
                "title": "Creating Staff Accounts & Assigning Granular Module Permissions",
                "route": "/settings",
                "badge": "RBAC Security",
                "keywords": [
                    "staff", "iam", "permissions", "rbac", "cashier", "role", "access control", "create user",
                ],
                "summary": "Create Cashier/Staff operator accounts and toggle module access individually across POS Billing, Inventory, Returns, Purchases, Khata, Reports, and Campaigns.",
                "steps": [
                    "Log in as **Store Owner** and open **Settings -> Staff & Counter Access** (`/settings`).",
                    "Click **Add Staff User**, enter full name, username, mobile, and initial password, then pick permission checkboxes (staff default to POS Billing + Inventory View).",
                    "Give staff your **Shop Account ID** (`SHOP-XXXXX`) shown at the top so they can log in under the **Staff / Cashier User** tab.",
                    "You can revoke or update any staff member's permissions or deactivate their account at any time.",
                ],
                "tips": [
                    "Only the Store Owner can access **Settings**, manage staff accounts, or change statutory licenses.",
                ],
            },
            {
                "id": "thermal-printer-and-barcode-gun",
                "section_id": "rbac-hardware-support",
                "title": "Setting Up 80mm ESC/POS Thermal Printers & USB Barcode Scanners",
                "route": "/dashboard",
                "badge": "Hardware",
                "keywords": [
                    "printer", "80mm", "thermal", "esc pos", "usb scanner", "barcode gun", "print slip", "tvs",
                ],
                "summary": "Calibrate 80mm thermal bill printers via crisp PDF slip printing and use plug-and-play USB HID barcode guns.",
                "steps": [
                    "Connect your 80mm thermal printer via USB/LAN and install your OS printer driver.",
                    "On **Overview** (`/dashboard`) -> Hardware Dock, click **Print 80mm Test Slip** to open the calibrated 80mm PDF slip inside the inbuilt viewer and send it to your thermal printer at 100% scale (no fit-to-page shrinking).",
                    "Plug in any standard USB 1D/2D barcode scanner (HID keyboard mode with trailing Enter key). Click inside the POS search bar on `/billing` and scan a bottle or bag to add it instantly.",
                ],
                "tips": [
                    "Disable browser headers & footers in the print dialog so receipts print crisp from edge to edge.",
                ],
            },
            {
                "id": "ai-support-and-admin-escalation",
                "section_id": "rbac-hardware-support",
                "title": "Using AI Support Chatbot & Escalating Tickets to the Admin Portal",
                "route": "/support",
                "badge": "Support Desk",
                "keywords": [
                    "support", "ticket", "chatbot", "ai assistant", "escalate", "admin portal", "help",
                ],
                "summary": "Get instant Docs-grounded answers from the NockBill AI Support Chatbot; if you are still not satisfied, escalate with one click straight to the NockBill Admin Portal.",
                "steps": [
                    "Click **Support** in the left sidebar (`/support`) or click **Ask Support AI** from `/docs`.",
                    "Type your question inside the **NockBill AI Support Assistant** box (e.g., how a feature works, why a validation error appeared, or open ticket status).",
                    "Review the AI's step-by-step instructions and linked Docs articles. If the answer solves your issue, click **Yes, this solved my issue**.",
                    "If you are still not satisfied or need manual account/database help, click **Not Satisfied — Send to Admin Portal**. Your question and troubleshooting context pre-fill the Support Ticket form — submit to route it straight to the company Owner's Admin Portal.",
                ],
                "tips": [
                    "Once escalated, you can track replies in real time on `/support` and receive a bell alert badge when the support team responds.",
                ],
            },
        ],
    },
]


DOC_FAQS: List[Dict[str, Any]] = [
    {
        "id": "faq-gst-inclusive-pricing",
        "category": "Billing & GST",
        "question": "Does NockBill add GST on top of my Selling Price?",
        "answer": "No. In Indian agro-retail, MRP and counter selling prices are tax-inclusive. NockBill automatically back-calculates Taxable Value + CGST + SGST (or IGST for inter-state) from your selling price so the farmer always pays the exact final retail price.",
        "route": "/billing",
        "article_id": "guided-pos-flow",
        "keywords": ["gst", "tax inclusive", "selling price", "mrp", "cgst", "sgst", "added on top"],
    },
    {
        "id": "faq-split-payment-khata",
        "category": "Billing & GST",
        "question": "Can a farmer pay part Cash, part UPI, and put the rest on Khata in one bill?",
        "answer": "Yes. In POS Billing Step 3, select **Split Payment (Cash + UPI + Khata)** and enter exact amounts for each mode. If any portion is on Khata (Credit), make sure the farmer's valid 10-digit mobile number is entered in Step 2.",
        "route": "/billing",
        "article_id": "split-payments-one-bill",
        "keywords": ["split payment", "cash", "upi", "partial khata", "credit", "one bill"],
    },
    {
        "id": "faq-park-bill-f9",
        "category": "Billing & GST",
        "question": "How do I pause a farmer's cart while they step aside without losing scanned items?",
        "answer": "Press **F9** or click **Park Bill (F9)** at the top of the POS page (`/billing`). You can bill the next customer immediately and click **Resume** under **Parked Bills On Hold** whenever the first farmer returns.",
        "route": "/billing",
        "article_id": "park-hold-multicart",
        "keywords": ["park", "hold", "pause", "multi cart", "f9", "resume"],
    },
    {
        "id": "faq-fefo-batch-order",
        "category": "Inventory & Batches",
        "question": "Which stock batch is sold first when a product has multiple batches?",
        "answer": "Pesticides, Seeds, Micronutrients, Bio-Fertilizers, and Organic inputs follow **FEFO (First-Expired, First-Out)** so earliest-expiring stock clears first. Fertilizers and Farm Equipment follow **FIFO (oldest added stock first)**. You can still manually switch batches in the cart's Batch dropdown.",
        "route": "/inventory",
        "article_id": "fefo-fifo-batch-selection",
        "keywords": ["fefo", "fifo", "oldest batch", "expiry", "batch selection", "refill"],
    },
    {
        "id": "faq-refill-vs-duplicate",
        "category": "Inventory & Batches",
        "question": "Should I create a new product when fresh stock arrives with a new batch number?",
        "answer": "No! Keep one clean SKU and click **Refill / Add Batch** in Inventory (`/inventory`) to add the new Batch/Lot Number, Expiry Date, and Purchase Price. That preserves unified stock reports and FEFO batch rotation.",
        "route": "/inventory",
        "article_id": "agro-categories-gst",
        "keywords": ["refill", "duplicate", "new batch", "restock", "stock arrival"],
    },
    {
        "id": "faq-category-gst-rates",
        "category": "Inventory & Batches",
        "question": "What GST rates are applied by default for Fertilizers, Pesticides, Seeds, and Micronutrients?",
        "answer": "Default GST rates follow standard Indian agri tax slabs: **Seeds = 0%**, **Fertilizer = 5%**, **Micronutrients = 5%**, **Bio-Fertilizer = 5%**, **Organic = 5%**, **Farm Equipment = 12%**, and **Pesticide = 18%**. You can override per SKU if needed.",
        "route": "/inventory",
        "article_id": "agro-categories-gst",
        "keywords": ["gst rate", "fertilizer 5%", "pesticide 18%", "seeds 0%", "micronutrients 5%"],
    },
    {
        "id": "faq-whatsapp-non-supported",
        "category": "WhatsApp & Farmers",
        "question": "What happens if an invoice is billed to a phone number that does not use WhatsApp?",
        "answer": "When WhatsApp delivery fails, NockBill flags that phone number as **Non-WhatsApp** inside **Farmers Info** (`/farmers`) so your staff can ask the farmer for a WhatsApp-enabled number on their next store visit.",
        "route": "/farmers",
        "article_id": "auto-whatsapp-and-non-wa",
        "keywords": ["whatsapp", "non whatsapp", "not delivered", "landline", "failed delivery"],
    },
    {
        "id": "faq-blob-pdf-safe",
        "category": "WhatsApp & Farmers",
        "question": "Is a `blob:https://nockbill.com/...` URL safe when opening a PDF in a browser tab?",
        "answer": "Yes! A `blob:` URL is temporary memory created inside your own browser from an authenticated API download. No one else on the internet can open that URL, and it vanishes automatically when the tab closes.",
        "route": "/reports",
        "article_id": "auto-whatsapp-and-non-wa",
        "keywords": ["blob", "url safe", "pdf browser", "security", "pdf viewer"],
    },
    {
        "id": "faq-farmer-crop-history",
        "category": "WhatsApp & Farmers",
        "question": "Where do I see a farmer's crops, past invoices, used molecules, and AI predictions?",
        "answer": "Open **Farmers Info** (`/farmers`) from the left sidebar and click any farmer row/card. You will see their **Crop Profile**, **Previously Used Molecules**, full **Invoices History**, and **AI Purchase Predictions**.",
        "route": "/farmers",
        "article_id": "farmers-info-ai-and-crops",
        "keywords": ["farmer history", "crop profile", "invoices history", "used molecules", "ai prediction"],
    },
    {
        "id": "faq-tally-busy-export",
        "category": "Reports & CA Export",
        "question": "How do I send all monthly Sales, Purchases, Returns & Khata entries to my CA?",
        "answer": "Open **GST & Reports -> Tally / Busy Export** (`/reports`), pick the date range, and click **Export Tally Prime (.xml)** or **Export Busy / CA Excel (.xlsx)**.",
        "route": "/reports",
        "article_id": "tally-busy-accounting-export",
        "keywords": ["tally", "busy", "ca", "accounting", "xml", "excel export"],
    },
    {
        "id": "faq-gst-18-products",
        "category": "Reports & CA Export",
        "question": "How can I list all 18% GST products sold (or filter sales by 0% / 5% / 12% / 18% slab)?",
        "answer": "Go to **GST & Reports** (`/reports`), pick your date range, and open the **GST Slab Breakdown** tab to see slab-by-slab totals and drill down into exact SKUs sold per slab.",
        "route": "/reports",
        "article_id": "gst-slab-wise-reports",
        "keywords": ["18% gst", "5% gst", "slab", "category gst", "products sold"],
    },
    {
        "id": "faq-bill-issuer-audit",
        "category": "Reports & CA Export",
        "question": "How do I check whether a bill was created by Admin or a specific Staff member?",
        "answer": "Every invoice row in **GST & Reports** (`/reports`), **Dashboard Recent Sales**, and printed PDF receipts displays the **Issued By** tag showing whether the Store Owner (`Admin`) or a specific staff username created the bill.",
        "route": "/reports",
        "article_id": "guided-pos-flow",
        "keywords": ["who made bill", "staff bill", "issuer", "admin vs staff", "audit"],
    },
    {
        "id": "faq-staff-cant-open-settings",
        "category": "Staff & Security",
        "question": "Why can't my Staff/Cashier account open Settings, Reports, or Khata?",
        "answer": "For store security, new Staff accounts default to **POS Billing** and **Read-Only Inventory**. The Store Owner can grant or revoke additional module permissions anytime in **Settings -> Staff & Counter Access** (`/settings`).",
        "route": "/settings",
        "article_id": "staff-rbac-permissions",
        "keywords": ["staff permission", "403", "forbidden", "rbac", "module access", "settings locked"],
    },
    {
        "id": "faq-leaderboard-missing-walkins",
        "category": "WhatsApp & Farmers",
        "question": "Why isn't an anonymous walk-in bill shown on the Customer Leaderboard?",
        "answer": "Only customers identified with a phone number or registered profile are ranked on the **Leaderboard** (`/leaderboard`) so your loyalty rankings stay accurate for real farmers.",
        "route": "/leaderboard",
        "article_id": "standalone-leaderboard",
        "keywords": ["leaderboard", "walkin", "ranking", "missing customer"],
    },
    {
        "id": "faq-sales-return-stock",
        "category": "Inventory & Batches",
        "question": "What happens to stock and Khata balance when I process a Sales Return?",
        "answer": "Returned quantities are immediately added back into inventory batches, and if the original sale involved Khata Credit (or refund mode is Khata Adjustment), the farmer's unpaid Khata balance is reduced automatically.",
        "route": "/returns",
        "article_id": "process-sales-return",
        "keywords": ["sales return", "restock", "khata refund", "credit note"],
    },
    {
        "id": "faq-agri-doctor-herbicide",
        "category": "Agri Doctor & Campaigns",
        "question": "Why does Agri Doctor refuse to match certain weedicides on Cotton or Chilli?",
        "answer": "Agri Doctor enforces strict crop-safety guardrails (such as blocking broadleaf herbicides like 2,4-D from cotton/chilli recommendations) and refuses expired batches so farmers never receive unsafe spray advice.",
        "route": "/dashboard",
        "article_id": "agri-doctor-usage",
        "keywords": ["agri doctor", "herbicide", "2,4-d", "not matching", "safety"],
    },
    {
        "id": "faq-80mm-printer-cut-off",
        "category": "Hardware & Support",
        "question": "My 80mm thermal receipt looks zoomed out or cut off when printing — how do I fix it?",
        "answer": "Open the invoice/test slip in NockBill's inbuilt PDF viewer, set printer paper size to **80mm Roll**, choose **100% / Actual Size** scale, and uncheck **Headers & Footers** in your OS print dialog.",
        "route": "/dashboard",
        "article_id": "thermal-printer-and-barcode-gun",
        "keywords": ["thermal", "80mm", "cut off", "scale", "printer setup"],
    },
    {
        "id": "faq-escalate-to-admin",
        "category": "Hardware & Support",
        "question": "If the AI Support Chatbot cannot solve my problem, how do I reach a human?",
        "answer": "Click **Not Satisfied — Send to Admin Portal** right below the AI reply on `/support` (or click **Raise Support Ticket**). Your issue details and troubleshooting summary are routed directly to the NockBill Owner's Admin Portal for direct resolution.",
        "route": "/support",
        "article_id": "ai-support-and-admin-escalation",
        "keywords": ["escalate", "human", "admin portal", "not satisfied", "ticket", "support team"],
    },
]
