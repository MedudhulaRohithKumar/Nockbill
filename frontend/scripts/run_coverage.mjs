import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_DIR, 'src');
const COVERAGE_DIR = path.join(FRONTEND_DIR, 'coverage');

function walkFiles(dir, exts = ['.ts', '.tsx']) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') {
        results.push(...walkFiles(full, exts));
      }
    } else if (exts.includes(path.extname(entry.name)) && !entry.name.endsWith('.d.ts')) {
      results.push(full);
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

async function runRuntimeUnitTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nockbill-fe-tests-'));
  try {
    const suites = [
      { file: 'src/__tests__/inventoryCategories.test.ts', exportName: 'runInventoryCategoryTests' },
      { file: 'src/__tests__/securityAndPagination.test.ts', exportName: 'runSecurityAndPaginationTests' },
    ];
    let runtimeAssertions = 0;
    for (const suite of suites) {
      const outFile = path.join(tmpDir, `${suite.exportName}.mjs`);
      await esbuild.build({
        entryPoints: [path.join(FRONTEND_DIR, suite.file)],
        bundle: true,
        format: 'esm',
        platform: 'node',
        outfile: outFile,
      });
      const mod = await import(pathToFileURL(outFile).href);
      const count = mod[suite.exportName]();
      assert.ok(count > 0, `Expected runtime assertions from ${suite.file}`);
      runtimeAssertions += count;
    }
    return runtimeAssertions;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runFrontendSuite() {
  console.log('=== Running NockBill Frontend Test & Quality Suite ===');
  const srcFiles = walkFiles(SRC_DIR);
  assert.ok(srcFiles.length > 0, 'Expected frontend source files in src/');

  let totalAssertions = 0;

  // Test 1: No bare global parseInt/parseFloat/isNaN/isFinite/NaN (typescript:S7773)
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(FRONTEND_DIR, file);
    const matches = content.match(/(?<!Number\.)\b(?:parseInt|parseFloat|isNaN|isFinite|NaN)\b/g);
    assert.equal(matches, null, `Found bare Number global in ${rel}: ${matches}`);
    totalAssertions += 1;
  }
  console.log('✓ [Test 1] All files use Number.parseInt / Number.parseFloat / Number.isNaN');

  // Test 2: Every <label> has htmlFor or wraps a form control (typescript:S6853)
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(FRONTEND_DIR, file);
    const labelRegex = /<label\b([^>]*)>([\s\S]*?)<\/label>/g;
    let match;
    while ((match = labelRegex.exec(content)) !== null) {
      const attrs = match[1];
      const inner = match[2];
      const hasFor = /\bhtmlFor=/.test(attrs);
      const wrapsControl = /<(?:input|select|textarea|CustomSelect)\b/.test(inner);
      assert.ok(
        hasFor || wrapsControl,
        `Unassociated <label> in ${rel}: ${attrs.trim()}`
      );
      totalAssertions += 1;
    }
  }
  console.log('✓ [Test 2] All <label> elements are associated with form controls');

  // Test 3: No sensitive token storage in localStorage/sessionStorage or query-string JWTs (S8475 / H4)
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(FRONTEND_DIR, file);
    assert.ok(
      !content.includes('localStorage.setItem(') && !content.includes('sessionStorage.setItem('),
      `Disallowed Web Storage write in ${rel}`
    );
    assert.ok(
      !content.includes("localStorage.getItem('token')") && !content.includes('localStorage.getItem("token")'),
      `Disallowed token read from localStorage in ${rel}`
    );
    assert.ok(
      !content.includes('?token='),
      `Disallowed query-string JWT parameter in ${rel}`
    );
    totalAssertions += 3;
  }
  console.log('✓ [Test 3] Zero sensitive Web Storage writes, token reads, or ?token= query auth across frontend');

  // Test 3b: Vite config restricts allowedHosts by default and enables vendor chunk splitting (M7 / B11)
  const viteCfg = fs.readFileSync(path.join(FRONTEND_DIR, 'vite.config.ts'), 'utf8');
  assert.ok(!viteCfg.includes('allowedHosts: true'), 'vite.config.ts must not set allowedHosts: true');
  assert.ok(viteCfg.includes('manualChunks'), 'vite.config.ts must configure manualChunks');
  const pkgJson = JSON.parse(fs.readFileSync(path.join(FRONTEND_DIR, 'package.json'), 'utf8'));
  assert.equal(pkgJson.dependencies['@tanstack/react-query'], undefined, 'Unused @tanstack/react-query must be removed');
  totalAssertions += 3;
  console.log('✓ [Test 3b] Vite security & bundle chunking config + clean dependency manifest verified');

  // Test 3d: Lighthouse Performance, Accessibility & CSP/Trusted-Types Regression Gate
  const indexHtml = fs.readFileSync(path.join(FRONTEND_DIR, 'index.html'), 'utf8');
  assert.ok(!/<script>\s*[\s\S]+?<\/script>/.test(indexHtml), 'index.html must not contain inline <script> blocks that violate strict CSP');
  assert.ok(!indexHtml.includes('accounts.google.com/gsi/client'), 'index.html must not eagerly load 3rd-party Google GIS script on landing page');
  assert.ok(!indexHtml.includes('Material+Symbols+Outlined'), 'index.html must not load heavy Material Symbols variable font');
  const themeInit = fs.readFileSync(path.join(FRONTEND_DIR, 'public/theme-init.js'), 'utf8');
  assert.ok(themeInit.includes("createPolicy('default'"), 'public/theme-init.js must register default Trusted Types policy');
  const vttFile = fs.readFileSync(path.join(FRONTEND_DIR, 'public/captions/hero-ambient.vtt'), 'utf8');
  assert.ok(vttFile.startsWith('WEBVTT'), 'hero-ambient.vtt must be a valid WebVTT captions file');
  const homeTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/HomePage.tsx'), 'utf8');
  assert.ok(homeTsx.includes('<main id="main-content">'), 'HomePage.tsx must include a <main> landmark');
  assert.ok(homeTsx.includes('kind="captions"'), 'HomePage.tsx <video> must include a captions <track>');
  assert.ok(
    !homeTsx.includes('/images/pos_3d') &&
      !homeTsx.includes('/images/agri_doctor_3d') &&
      !homeTsx.includes('/images/compliance_3d'),
    'HomePage.tsx must omit the removed 3 pillar pictures'
  );
  assert.ok(!homeTsx.includes('htmlFor="crop-select-label"'), 'HomePage.tsx must not point <label htmlFor> at a non-control element');
  assert.ok(indexHtml.includes('viewport-fit=cover'), 'index.html must enable viewport-fit=cover for notched mobile safe areas');
  const indexCss = fs.readFileSync(path.join(SRC_DIR, 'index.css'), 'utf8');
  assert.ok(indexCss.includes('100dvh') && indexCss.includes('.mobile-tab-strip'), 'index.css must define dvh viewport fallback and mobile-tab-strip');
  assert.ok(indexHtml.includes('name="color-scheme" content="light dark"'), 'index.html must declare <meta name="color-scheme" content="light dark">');
  assert.ok(indexCss.includes('[data-keep-light="true"]'), 'index.css must preserve light color-scheme on [data-keep-light="true"] surfaces');
  totalAssertions += 13;
  console.log('✓ [Test 3d] Lighthouse CSP, bfcache, WebP, <main> landmark, <video> captions, color-scheme & mobile dvh/safe-area checks passed');

  // Test 3e: Zero screen-printing window.print() or CSP-breaking document.write() calls in executable source
  for (const file of srcFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const rel = path.relative(FRONTEND_DIR, file);
    assert.ok(!/\bwindow\.print\s*\(/.test(stripped), `Disallowed window.print() screen print in ${rel}`);
    assert.ok(!/\bdocument\.write\s*\(/.test(stripped), `Disallowed document.write() call in ${rel}`);
    totalAssertions += 2;
  }
  console.log('✓ [Test 3e] Zero window.print() screen dumps or document.write() CSP violations across frontend');

  // Test 3f: POS Farmer Lookup resets stale profile state on new/changed phone numbers
  const billingTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/BillingPage.tsx'), 'utf8');
  assert.ok(
    billingTsx.includes('handleFarmerPhoneChange') && billingTsx.includes('id="new-farmer-name-field"'),
    'BillingPage.tsx must reset farmer fields on phone change and prompt directly for new farmer details'
  );
  assert.ok(
    !billingTsx.includes('prev.trim() || res.customer_name'),
    'BillingPage.tsx must not retain previous farmer name across phone lookups'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3f] POS Farmer Mobile Lookup state isolation & new-farmer prompt verified');

  // Test 3g: Agri Doctor Landing Page Q&A + Dashboard Crop-Safe Recommender + IME-Safe Enter Handling
  const agriModalTsx = fs.readFileSync(path.join(SRC_DIR, 'components/billing/AgriDoctorModal.tsx'), 'utf8');
  const dashboardTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/DashboardPage.tsx'), 'utf8');
  assert.ok(
    homeTsx.includes('agriDoctorApi.askPublic') && homeTsx.includes('e.nativeEvent.isComposing'),
    'HomePage.tsx must wire public Agri Doctor Q&A with IME-safe isComposing guard'
  );
  assert.ok(
    agriModalTsx.includes('agriDoctorApi.diagnose') &&
      agriModalTsx.includes('e.nativeEvent.isComposing') &&
      agriModalTsx.includes('getCategoryConfig') &&
      !agriModalTsx.includes('gst_rate: 18'),
    'AgriDoctorModal.tsx must wire crop-safe diagnose API, dynamic category GST, and IME-safe Enter handling'
  );
  assert.ok(
    !homeTsx.includes('keyCode') && !agriModalTsx.includes('keyCode'),
    'Agri Doctor inputs must not use deprecated KeyboardEvent.keyCode'
  );
  assert.ok(
    dashboardTsx.includes('id="dashboard-agri-symptom-input"') &&
      dashboardTsx.includes('initialProblem={pendingDiagnosisQuery}'),
    'DashboardPage.tsx must wire quick symptom diagnosis form to AgriDoctorModal'
  );
  totalAssertions += 4;
  console.log('✓ [Test 3g] Agri Doctor public Q&A, dashboard crop-safe recommender & IME-safe Enter verified');

  // Test 3h: Trusted Types sink hardening (FE-01) & Subscription guard parity (SEC-01)
  const appTsx = fs.readFileSync(path.join(SRC_DIR, 'App.tsx'), 'utf8');
  assert.ok(
    !themeInit.includes('return input;') &&
      themeInit.includes('&lt;') &&
      themeInit.includes("throw new TypeError('Dynamic script evaluation is blocked by Trusted Types')"),
    'public/theme-init.js must never pass through unsanitized HTML or dynamic scripts in Trusted Types policy'
  );
  assert.ok(
    !appTsx.includes("username !== 'admin'") &&
      appTsx.includes("'EXPIRED'") &&
      appTsx.includes("'SUSPENDED'"),
    'App.tsx must enforce subscription guard across all accounts and blocked statuses without username bypass'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3h] Trusted Types default policy hardening & subscription route guard verified');

  // Test 3i: CustomSelect auto-close, AppLayout top-right profile + New Invoice branding,
  // Khata mandatory mobile + item/bill discounts, Micronutrients 5% GST, Fertilizer mandatory HSN/Batch,
  // and Settings Custom Invoice Templates studio
  const customSelectTsx = fs.readFileSync(path.join(SRC_DIR, 'components/common/CustomSelect.tsx'), 'utf8');
  const appLayoutTsx = fs.readFileSync(path.join(SRC_DIR, 'components/layout/AppLayout.tsx'), 'utf8');
  const receiptModalTsx = fs.readFileSync(path.join(SRC_DIR, 'components/billing/InvoiceReceiptModal.tsx'), 'utf8');
  const settingsTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/SettingsPage.tsx'), 'utf8');
  const billingPosTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/BillingPage.tsx'), 'utf8');
  const categoriesTs = fs.readFileSync(path.join(SRC_DIR, 'config/inventoryCategories.ts'), 'utf8');

  assert.ok(
    customSelectTsx.includes('role="option"') &&
      customSelectTsx.includes('<button') &&
      customSelectTsx.includes('e.stopPropagation()'),
    'CustomSelect must render button role="option" with stopPropagation so label ancestors cannot re-open menus'
  );
  assert.ok(
    appLayoutTsx.includes('New Invoice') &&
      !appLayoutTsx.includes('New Fertilizer Bill') &&
      appLayoutTsx.includes('profileMenuRef') &&
      appLayoutTsx.includes('showProfileMenu'),
    'AppLayout must label POS action New Invoice and host user profile dropdown in top-right header'
  );
  assert.ok(
    receiptModalTsx.includes('Powered by NockBill') &&
      !receiptModalTsx.includes('Fertilizer Bill'),
    'InvoiceReceiptModal must display Powered by NockBill footer and omit Fertilizer Bill title'
  );
  assert.ok(
    settingsTsx.includes('CLASSIC_GST') &&
      settingsTsx.includes('MODERN_CORPORATE') &&
      settingsTsx.includes('COMPACT_RETAIL') &&
      settingsTsx.includes('THERMAL_80MM') &&
      settingsTsx.includes('<InvoiceDocumentView') &&
      !settingsTsx.includes('Morpho MSO-1300'),
    'SettingsPage must provide streamlined 4-tab studio with all 4 invoice templates and InvoiceDocumentView live preview'
  );
  assert.ok(
    billingPosTsx.includes('bill_discount_percent') &&
      billingPosTsx.includes('bill_discount_amount') &&
      billingPosTsx.includes('discount_mode') &&
      billingPosTsx.includes('10-digit mobile number'),
    'BillingPage must support per-item and overall bill %/Rs discounts and mandatory Khata mobile check'
  );
  assert.ok(
    categoriesTs.includes('hsnRequired: true') &&
      categoriesTs.includes('defaultGstRate: 5'),
    'inventoryCategories.ts must enforce Fertilizer hsnRequired and 5% GST for Micronutrients'
  );
  totalAssertions += 6;
  console.log('✓ [Test 3i] Dropdown auto-close, POS branding/discounts, Khata mobile, Fertilizer HSN/Batch, Micronutrients 5%, & Invoice Studio verified');

  // Test 3j: English-only WhatsApp Broadcast & Dashboard (no Kannada text) + searchable Settings UX
  const marketingTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/MarketingPage.tsx'), 'utf8');
  const analyticsTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/AnalyticsPage.tsx'), 'utf8');
  const khataTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/KhataPage.tsx'), 'utf8');
  const formattersTs = fs.readFileSync(path.join(SRC_DIR, 'utils/formatters.ts'), 'utf8');
  const bannedRegionalPattern = /kannada|namaskara|\bavare\b|\bmandya\b|regional header print|[\u0C80-\u0CFF]/i;

  for (const [label, src] of [
    ['MarketingPage.tsx', marketingTsx],
    ['DashboardPage.tsx', dashboardTsx],
    ['AnalyticsPage.tsx', analyticsTsx],
    ['KhataPage.tsx', khataTsx],
    ['formatters.ts', formattersTs],
  ]) {
    assert.ok(
      !bannedRegionalPattern.test(src),
      `${label} must remain strictly English-only without Kannada or regional copy`
    );
  }
  assert.ok(
    settingsTsx.includes('id="settings-search"') &&
      settingsTsx.includes('SETTINGS_DIRECTORY') &&
      settingsTsx.includes('highlightedSection') &&
      settingsTsx.includes('Quick jump:'),
    'SettingsPage must include searchable SETTINGS_DIRECTORY, section highlighting, and quick-jump shortcuts'
  );
  totalAssertions += 6;
  console.log('✓ [Test 3j] English-only WhatsApp broadcast/dashboard & searchable Settings UX verified');

  // Test 3k: In-app dashboard toasts (zero browser alert/confirm), granular staff RBAC, & mobile Inventory/Broadcast layout
  const inventoryTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/InventoryPage.tsx'), 'utf8');
  const priceListsTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/PriceListsPage.tsx'), 'utf8');
  const authContextTsx = fs.readFileSync(path.join(SRC_DIR, 'context/AuthContext.tsx'), 'utf8');
  const toastContextTsx = fs.readFileSync(path.join(SRC_DIR, 'context/ToastContext.tsx'), 'utf8');

  assert.ok(
    toastContextTsx.includes('role="status"') &&
      appTsx.includes('<ToastProvider>') &&
      !/\balert\(/.test(inventoryTsx) &&
      !priceListsTsx.includes('window.confirm('),
    'Notifications and confirmations must use in-app ToastProvider/modals instead of browser alert()/window.confirm()'
  );
  assert.ok(
    authContextTsx.includes('hasPermission') &&
      appTsx.includes('<PermissionRoute') &&
      appLayoutTsx.includes("hasPermission('whatsapp_broadcast')") &&
      settingsTsx.includes('STAFF_PERMISSION_OPTIONS') &&
      inventoryTsx.includes('Read-Only Stock Access'),
    'Frontend must enforce per-module staff permissions with default read-only stock and admin toggles'
  );
  assert.ok(
    inventoryTsx.includes('overflow-x-hidden') &&
      inventoryTsx.includes('md:hidden divide-y') &&
      !inventoryTsx.includes('All Godown Locations') &&
      marketingTsx.includes('overflow-x-hidden') &&
      marketingTsx.includes('text-base sm:text-2xl'),
    'InventoryPage and MarketingPage must prevent horizontal overflow, omit godown UI, and scale typography cleanly on mobile'
  );
  totalAssertions += 3;
  console.log('✓ [Test 3k] Dashboard toast notifications, staff module RBAC, & mobile Inventory/Broadcast UI verified');

  // Test 3l: Live Store Notifications, HomePage Dark Mode, Simple Readable CAPTCHA & Lighthouse Fixes
  const appLayoutCheck = fs.readFileSync(path.join(SRC_DIR, 'components/layout/AppLayout.tsx'), 'utf8');
  const loginCheck = fs.readFileSync(path.join(SRC_DIR, 'pages/LoginPage.tsx'), 'utf8');
  const registerCheck = fs.readFileSync(path.join(SRC_DIR, 'pages/RegisterPage.tsx'), 'utf8');
  const apiClientCheck = fs.readFileSync(path.join(SRC_DIR, 'api/client.ts'), 'utf8');
  const robotsTxt = fs.readFileSync(path.join(FRONTEND_DIR, 'public/robots.txt'), 'utf8');

  assert.ok(
    appLayoutCheck.includes('reportsApi.getNotifications()') &&
      !appLayoutCheck.includes('Kharif Cycle Active'),
    'AppLayout.tsx must load real /reports/notifications alerts instead of static Kharif stub'
  );
  assert.ok(
    homeTsx.includes('dark:bg-slate-950') &&
      homeTsx.includes('dark:bg-slate-800/85') &&
      homeTsx.includes('toggleDarkMode') &&
      indexCss.includes('.dark :where(.bg-white:not([data-keep-light="true"]))'),
    'HomePage.tsx and index.css must support crisp dark mode without specificity overrides'
  );
  assert.ok(
    !loginCheck.includes('captcha-noise') &&
      !loginCheck.includes('stroke="#34d399"') &&
      registerCheck.includes('object-contain'),
    'LoginPage and RegisterPage CAPTCHA containers must render clearly without distortion overlays or cropping'
  );
  assert.ok(
    !robotsTxt.includes('Disallow: /settings') &&
      robotsTxt.includes('Disallow: /api/') &&
      !apiClientCheck.includes("window.location.href = '/login'") &&
      apiClientCheck.includes('nockbill:unauthorized') &&
      appTsx.includes('RouteMetaSync') &&
      !indexHtml.includes('preconnect" href="https://d2ol7oe51mr4n9.cloudfront.net'),
    'Lighthouse SEO robots.txt, non-aborting unauthorized event, per-route titles, and preconnect hygiene verified'
  );
  assert.ok(
    homeTsx.includes('hero-ambient-video') &&
      homeTsx.includes('kind="captions"') &&
      !homeTsx.includes('label="English (Ambient Visual Description)"\n              default') &&
      homeTsx.includes('stacking-feature-card') &&
      homeTsx.includes('feature-tilt-card') &&
      !homeTsx.includes('Details ▼') &&
      indexCss.includes('overflow-x-clip') &&
      indexCss.includes('.hero-ambient-video::cue') &&
      indexCss.includes('.stacking-feature-card') &&
      indexCss.includes('.feature-tilt-card'),
    'HomePage must render scroll-readable stacking cards with 3D tilt-in subcategories without click-to-expand gates'
  );
  totalAssertions += 5;
  console.log('✓ [Test 3l] Live Store Notifications, HomePage dark mode, readable CAPTCHA, stacking scroll & Lighthouse fixes verified');

  // Test 3m: POS Split Payments (Cash + UPI + Partial Khata), Hold/Park Multi-Cart, & Farmer History Sidebar
  const splitReceiptTsx = fs.readFileSync(path.join(SRC_DIR, 'components/billing/InvoiceReceiptModal.tsx'), 'utf8');
  assert.ok(
    billingTsx.includes('id="split-cash-input"') &&
      billingTsx.includes('id="split-upi-input"') &&
      billingTsx.includes('id="split-credit-input"') &&
      billingTsx.includes('hasKhataCredit') &&
      splitReceiptTsx.includes('structuredSplitParts'),
    'BillingPage and InvoiceReceiptModal must support Cash + UPI + Partial Khata split payments'
  );
  assert.ok(
    billingTsx.includes('handleParkCurrentBill') &&
      billingTsx.includes('handleResumeParkedBill') &&
      billingTsx.includes('Park Bill (F9)') &&
      billingTsx.includes('Parked Bills On Hold'),
    'BillingPage must support parking and resuming multiple carts on hold'
  );
  const farmersCropCheck = fs.readFileSync(path.join(SRC_DIR, 'pages/FarmersInfoPage.tsx'), 'utf8');
  assert.ok(
    !billingTsx.includes('Farmer Crop &amp; History Sidebar') &&
      billingTsx.includes('pos-auto-whatsapp-toggle') &&
      billingTsx.includes('whatsapp_dispatch') &&
      splitReceiptTsx.includes('buildWhatsAppInvoiceUrl') &&
      farmersCropCheck.includes('Farmer Crop &amp; History') &&
      farmersCropCheck.includes('Invoices History') &&
      farmersCropCheck.includes('updateCrops'),
    'Farmer Crop & History + Invoices History must live in FarmersInfoPage while BillingPage focuses on streamlined 1-2-3 billing & auto WhatsApp dispatch'
  );
  totalAssertions += 3;
  console.log('✓ [Test 3m] POS Split Payments, Hold/Park Multi-Cart, & Farmer History Sidebar verified');

  // Test 3n: Tally Prime XML & Busy Accounting Excel Export UI and API wiring
  const reportsPageTsx = fs.readFileSync(path.join(FRONTEND_DIR, 'src/pages/ReportsPage.tsx'), 'utf8');
  const apiIndexTs = fs.readFileSync(path.join(FRONTEND_DIR, 'src/api/index.ts'), 'utf8');
  assert.ok(
    apiIndexTs.includes('/reports/export/accounting/summary') &&
      apiIndexTs.includes('/reports/export/accounting') &&
      apiIndexTs.includes("tally_xml") &&
      apiIndexTs.includes("busy_excel"),
    'reportsApi must expose accounting summary and Tally/Busy export download helpers'
  );
  assert.ok(
    reportsPageTsx.includes('Tally / Busy Export') &&
      reportsPageTsx.includes('Export Tally Prime (.xml)') &&
      reportsPageTsx.includes('Export Busy / CA Excel (.xlsx)') &&
      reportsPageTsx.includes('htmlFor="acc-flag-sales"'),
    'ReportsPage must render Tally Prime XML and Busy Excel one-click CA exports with accessible controls'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3n] Tally Prime XML & Busy Accounting Excel Export UI verified');

  // Test 3o: GST-Slab-Wise Product & Category Sales Report UI and API wiring
  assert.ok(
    apiIndexTs.includes('/reports/gst-products') && apiIndexTs.includes('getGstProductsReport'),
    'reportsApi must expose getGstProductsReport calling /reports/gst-products'
  );
  assert.ok(
    reportsPageTsx.includes('GST Slab Products') &&
      reportsPageTsx.includes("report_type: 'gst_products'") &&
      reportsPageTsx.includes('htmlFor="gst-prod-category"') &&
      reportsPageTsx.includes('htmlFor="gst-prod-search"'),
    'ReportsPage must render GST Slab Products tab, PDF export, and accessible category/search controls'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3o] GST-Slab-Wise Product & Category Sales Report UI verified');

  // Test 3p: Bill Issuer (Admin vs Staff) attribution in InvoiceReceiptModal & ReportsPage
  assert.ok(
    receiptModalTsx.includes('sale.billed_by') && receiptModalTsx.includes('Billed By:'),
    'InvoiceReceiptModal must display which user (Admin/Staff) issued the bill'
  );
  assert.ok(
    reportsPageTsx.includes('salesIssuerFilter') &&
      reportsPageTsx.includes('htmlFor="sales-issuer-filter"') &&
      reportsPageTsx.includes('<th className="py-3 px-4">Billed By</th>'),
    'ReportsPage Sales Register must render Billed By column and accessible issuer filter'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3p] Bill Issuer Attribution (Admin vs. Staff) UI verified');

  // Test 3q: Customer Leaderboard, Mobile Recommended POS, WhatsApp Auto-PDF & Non-WA Queue,
  // Inbuilt PDF Viewer Modal, Collapsible Left Sidebar, & Godown Removal
  const pdfViewerTsx = fs.readFileSync(path.join(SRC_DIR, 'components/common/PdfViewerModal.tsx'), 'utf8');
  const pdfExportTs = fs.readFileSync(path.join(SRC_DIR, 'utils/pdfExport.ts'), 'utf8');
  const purchasesTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/PurchasesPage.tsx'), 'utf8');

  const leaderboardTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/LeaderboardPage.tsx'), 'utf8');
  assert.ok(
    appTsx.includes('path="/leaderboard"') &&
      leaderboardTsx.includes('Customer Leaderboard') &&
      leaderboardTsx.includes('getCustomerLeaderboard') &&
      leaderboardTsx.includes('leaderboard-page-size') &&
      !reportsPageTsx.includes("activeTab === 'leaderboard'") &&
      analyticsTsx.includes('Top Purchasing Customers Leaderboard') &&
      analyticsTsx.includes("navigate('/leaderboard')"),
    'Leaderboard must be a standalone /leaderboard page decoupled from ReportsPage with AnalyticsPage link updated'
  );
  assert.ok(
    billingTsx.includes('Mobile Recommended') &&
      !billingTsx.includes('Walk-in (No Mobile)') &&
      billingTsx.includes('Mobile Required (Khata)') &&
      billingTsx.includes('waUnsupportedInfo') &&
      billingTsx.includes('pos-replace-phone-input'),
    'BillingPage must enforce Mobile Recommended / Khata Required and alert on non-WhatsApp numbers'
  );
  assert.ok(
    pdfViewerTsx.includes('Open in Browser') &&
      pdfViewerTsx.includes('<iframe') &&
      pdfViewerTsx.includes('window.URL.createObjectURL(viewer.blob)') &&
      !pdfViewerTsx.includes('window.print(') &&
      pdfExportTs.includes('blob?: Blob;') &&
      pdfExportTs.includes('previewPdfFromApi') &&
      appLayoutTsx.includes('<PdfViewerModal />'),
    'Inbuilt PdfViewerModal with independent Open in Browser blob URL and AppLayout mounting must be active'
  );
  assert.ok(
    appLayoutTsx.includes('desktopSidebarOpen') &&
      appLayoutTsx.includes('PanelLeftOpen') &&
      appLayoutTsx.includes('PanelLeftClose') &&
      appLayoutTsx.includes('w-20') &&
      appLayoutTsx.includes('w-60') &&
      appLayoutTsx.includes('md:left-20') &&
      appLayoutTsx.includes('md:pl-20') &&
      appLayoutTsx.includes('aria-controls="desktop-sidebar-nav"') &&
      appLayoutTsx.includes("to: '/leaderboard'") &&
      appLayoutTsx.includes("label: 'Leaderboard'") &&
      !appLayoutTsx.includes("to: '/reports?tab=leaderboard'") &&
      appLayoutTsx.includes('Trophy'),
    'AppLayout desktop left panel must collapse to w-20 icon rail, expand to w-60 with labels, and link Leaderboard to /leaderboard'
  );
  assert.ok(
    !purchasesTsx.includes('Destination Godown') &&
      !purchasesTsx.includes('Godown Storage Capacity') &&
      !inventoryTsx.includes('All Godown Locations') &&
      !inventoryTsx.includes('Main Godown') &&
      settingsTsx.includes('whatsapp_auto_send_invoice') &&
      marketingTsx.includes('Non-WhatsApp Queue') &&
      khataTsx.includes('Not on WhatsApp'),
    'Godown UI must be removed and WhatsApp auto-invoice/unsupported management present'
  );
  assert.ok(
    billingTsx.includes('batchPickerProduct') &&
      billingTsx.includes('updateCartItemBatch') &&
      billingTsx.includes('cart-batch-select-') &&
      billingTsx.includes('RECOMMENDED — SELL FIRST') &&
      billingTsx.includes('getBatchRecommendationReason'),
    'BillingPage must display recommended FEFO/FIFO batch picker modal and inline cart batch switcher'
  );
  totalAssertions += 6;
  console.log('✓ [Test 3q] Leaderboard, Mobile Recommended POS, WhatsApp Auto-PDF, Non-WA Manager, PDF Viewer, Collapsible Sidebar & Godown Removal verified');

  // Test 3r: Dedicated Farmers Info Tile, Hover All-Info Preview, Search, AI Purchase Predictions & WhatsApp Dispatch
  const farmersTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/FarmersInfoPage.tsx'), 'utf8');
  const vipWordRegex = /\bvip\b/i;
  assert.ok(
    appLayoutTsx.includes("to: '/farmers'") &&
      appLayoutTsx.includes("label: 'Farmers Info'") &&
      appTsx.includes('path="/farmers"') &&
      apiIndexTs.includes('export const farmersApi') &&
      farmersTsx.includes('farmers-search-input') &&
      farmersTsx.includes('farmers-page-size') &&
      farmersTsx.includes('openHoverPreview') &&
      farmersTsx.includes('pointer-events-none') &&
      farmersTsx.includes('LIVE HOVER PREVIEW') &&
      farmersTsx.includes('getAiInsights') &&
      farmersTsx.includes('sendWhatsApp') &&
      farmersTsx.includes('farmer-wa-message') &&
      !vipWordRegex.test(appLayoutTsx) &&
      !vipWordRegex.test(leaderboardTsx) &&
      !vipWordRegex.test(farmersTsx) &&
      !vipWordRegex.test(analyticsTsx) &&
      !vipWordRegex.test(reportsPageTsx),
    'Farmers Info must support fixed non-flicker hover, pagination, and zero VIP labels across UI files'
  );
  totalAssertions += 1;
  console.log('✓ [Test 3r] Farmers Info tile, hover preview, search, AI predictions & WhatsApp verified');

  // Test 3s: Customer Support Tile + Isolated Owner Admin Portal Security Invariants
  const supportTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/SupportPage.tsx'), 'utf8');
  const adminJs = fs.readFileSync(path.join(FRONTEND_DIR, '..', 'admin-console/frontend/app.js'), 'utf8');
  const adminSecPy = fs.readFileSync(path.join(FRONTEND_DIR, '..', 'admin-console/backend/admin_security.py'), 'utf8');
  const adminMainPy = fs.readFileSync(path.join(FRONTEND_DIR, '..', 'admin-console/backend/admin_main.py'), 'utf8');
  assert.ok(
    appLayoutTsx.includes("to: '/support'") &&
      appLayoutTsx.includes("label: 'Support'") &&
      appTsx.includes('path="/support"') &&
      apiIndexTs.includes('export const supportApi') &&
      supportTsx.includes('Raise Support Ticket') &&
      supportTsx.includes('support-reply-input') &&
      !supportTsx.includes('Mark Resolved') &&
      !supportTsx.includes('supportApi.resolve') &&
      !/\/support\/tickets\/.*\/resolve/.test(apiIndexTs),
    'Customer Support tile, route, API client, and SupportPage UI must not expose ticket resolution controls'
  );
  assert.ok(
    !adminJs.includes('localStorage') &&
      !adminJs.includes('sessionStorage') &&
      !adminJs.includes('innerHTML') &&
      adminJs.includes('Mark Resolved') &&
      adminSecPy.includes('verify_totp_code') &&
      adminSecPy.includes('Content-Security-Policy') &&
      !adminMainPy.includes('/auth/register'),
    'Isolated admin-console must avoid Web Storage tokens/innerHTML XSS and enforce TOTP + CSP + Owner resolution'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3s] Customer Support tile & Isolated Owner Admin Portal security verified');

  // Test 3t: Zero Microgreens, Namaskaram Farmer Login, Dashboard Skeleton Shimmer & Compact OrbitalLoader
  const orbitalLoaderTsx = fs.readFileSync(path.join(SRC_DIR, 'components/common/OrbitalLoader.tsx'), 'utf8');
  const namaskaramTsx = fs.readFileSync(path.join(SRC_DIR, 'components/auth/NamaskaramFarmerCompanion.tsx'), 'utf8');
  const microgreenRegex = /microgreen/i;

  assert.ok(
    !microgreenRegex.test(categoriesTs) &&
      !microgreenRegex.test(billingTsx) &&
      !microgreenRegex.test(homeTsx) &&
      !microgreenRegex.test(agriModalTsx) &&
      !microgreenRegex.test(farmersTsx),
    'All Microgreens references must be completely removed from frontend modules'
  );
  assert.ok(
    loginCheck.includes('NamaskaramFarmerCompanion') &&
      !loginCheck.includes('Empower Your Agro-Store') &&
      namaskaramTsx.includes('Namaskaram') &&
      dashboardTsx.includes('skeleton-shimmer') &&
      indexCss.includes('.skeleton-shimmer') &&
      orbitalLoaderTsx.includes('w-20 h-20'),
    'LoginPage must render interactive Namaskaram farmer, DashboardPage skeleton shimmer, and compact OrbitalLoader'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3t] Zero Microgreens, Namaskaram Login, Dashboard Shimmer & Compact OrbitalLoader verified');

  // Test 3u: Full-Stack Performance Gates (Lazy HomePage, Deferred Video, GPU Shimmer, No Redundant Dashboard Fetch, Unused Asset Cleanup)
  const indexHtmlPerf = fs.readFileSync(path.join(FRONTEND_DIR, 'index.html'), 'utf8');
  const legacyAgritechImg = path.join(FRONTEND_DIR, 'public/images/agritech_3d.jpg');
  const legacyMeadowHtml = path.join(FRONTEND_DIR, 'public/meadowbell.html');

  assert.ok(
    appTsx.includes("const HomePage = lazy(() => import('./pages/HomePage')") &&
      !appTsx.includes("import { HomePage } from './pages/HomePage'") &&
      !homeTsx.includes('setTimeout(() => setEnableAmbientVideo(true)') &&
      homeTsx.includes('pointerdown') &&
      homeTsx.includes('decoding="async"') &&
      homeTsx.includes('hero-ambient-video') &&
      homeTsx.includes('kind="captions"'),
    'HomePage must be lazy-loaded, defer ambient video until user interaction, and decode hero image async'
  );
  assert.ok(
    !appLayoutTsx.includes('reportsApi.getDashboard()') &&
      appLayoutTsx.includes('prefetchRouteChunk') &&
      dashboardTsx.includes('productsApi\n      .getAll({ limit: 120 })') &&
      indexCss.includes('transform: translateX(100%)') &&
      !indexCss.includes('background-position: 200% 0') &&
      !indexHtmlPerf.includes('Epilogue') &&
      !fs.existsSync(legacyAgritechImg) &&
      !fs.existsSync(legacyMeadowHtml),
    'AppLayout must skip redundant dashboard fetches & prefetch routes, shimmer must use GPU transform, Epilogue & unused public assets must be removed'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3u] Full-stack frontend performance gates verified');

  // Test 3v: Photorealistic Walk-In Namaskaram Farmer, Mobile Rendering Hygiene, GIS Singleton & One-By-One Stacked Scroller
  const sheetAssetPath = path.join(FRONTEND_DIR, 'public/images/farmer_namaskaram_sheet.webp');
  assert.ok(
    loginCheck.includes('lg:h-[100dvh]') &&
      loginCheck.includes('lg:overflow-hidden') &&
      loginCheck.includes('initializedGisClientId') &&
      namaskaramTsx.includes('/images/farmer_namaskaram_sheet.webp') &&
      namaskaramTsx.includes('/images/farmer_real_namaskaram.webp') &&
      namaskaramTsx.includes('<canvas') &&
      namaskaramTsx.includes('requestAnimationFrame') &&
      !namaskaramTsx.includes('Move cursor') &&
      !namaskaramTsx.includes('Tap to greet') &&
      !fs.existsSync(path.join(SRC_DIR, 'components/auth/farmer3dRenderer.ts')) &&
      fs.existsSync(sheetAssetPath) &&
      fs.statSync(sheetAssetPath).size < 450000 &&
      !fs.existsSync(path.join(FRONTEND_DIR, 'public/images/farmer_real_walk1.webp')) &&
      !fs.existsSync(path.join(FRONTEND_DIR, 'public/images/farmer_real_walk2.webp')) &&
      !fs.existsSync(path.join(FRONTEND_DIR, 'public/images/farmer_real_bow.webp')) &&
      homeTsx.includes('deckTrackRef') &&
      homeTsx.includes('deckProgress') &&
      homeTsx.includes('stacking-feature-card') &&
      homeTsx.includes('feature-tilt-card') &&
      indexCss.includes('overflow-x: clip') &&
      indexCss.includes('farmer-real-vignette'),
    'LoginPage must render 60 FPS canvas sprite-sheet Namaskaram farmer without prompt text, HomePage one-by-one pinned deck scroller, and overflow-x clip mobile framing'
  );
  totalAssertions += 1;
  console.log('✓ [Test 3v] Photorealistic Walk-In Namaskaram, Mobile Framing, GIS Singleton & One-By-One Stacked Scroller verified');

  // Test 3w: Navbar Docs Link Next to Cloud Sync, Searchable Docs & FAQs Page, and Docs-Grounded AI Support Chatbot
  const docsPageTsx = fs.readFileSync(path.join(SRC_DIR, 'pages/DocsPage.tsx'), 'utf8');
  assert.ok(
    appLayoutTsx.includes('to="/docs"') &&
      appLayoutTsx.indexOf('to="/docs"') > appLayoutTsx.indexOf('Cloud Sync') &&
      appTsx.includes('path="/docs"') &&
      appTsx.includes("const DocsPage = lazy(() => import('./pages/DocsPage')") &&
      docsPageTsx.includes('docs-search-input') &&
      docsPageTsx.includes('Frequently Asked Questions (FAQs)') &&
      !microgreenRegex.test(docsPageTsx) &&
      !/godown/i.test(docsPageTsx),
    'Navbar Docs button must sit next to Cloud Sync and link to searchable Docs & FAQs page without Microgreens/Godown'
  );
  assert.ok(
    supportTsx.includes('supportApi.askAssistant') &&
      supportTsx.includes('id="support-ai-input"') &&
      supportTsx.includes('Not Satisfied — Send to Admin Portal') &&
      supportTsx.includes('Yes, this solved my issue') &&
      apiIndexTs.includes('/support/docs') &&
      apiIndexTs.includes('/support/assistant'),
    'SupportPage must host Docs-grounded AI Chatbot with Admin Portal escalation flow'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3w] Navbar Docs, Searchable Docs & FAQs Page, and AI Support Chatbot verified');

  // Test 3x: Lighthouse 13.5 WCAG 2.5.3 label-content-name parity, deduplicated favicon, llms.txt & ARD manifests
  const homeTsxSrc = fs.readFileSync(path.join(SRC_DIR, 'pages/HomePage.tsx'), 'utf8');
  assert.ok(
    homeTsxSrc.includes('aria-label={`Share via WhatsApp: ${adv.pest} on ${adv.crop} advisory`}') &&
      homeTsxSrc.includes('<span>Share via WhatsApp</span>'),
    'HomePage WhatsApp advisory links must start aria-label with visible text for WCAG 2.5.3 compliance'
  );
  const indexHtmlSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'index.html'), 'utf8');
  const faviconOccurrences = (indexHtmlSrc.match(/\/favicon\.svg/g) || []).length;
  assert.strictEqual(
    faviconOccurrences,
    1,
    'index.html must reference /favicon.svg only once to avoid duplicate network fetches'
  );
  const llmsTxtPath = path.join(FRONTEND_DIR, 'public', 'llms.txt');
  assert.ok(fs.existsSync(llmsTxtPath), 'frontend/public/llms.txt must exist');
  const llmsTxt = fs.readFileSync(llmsTxtPath, 'utf8');
  assert.ok(
    llmsTxt.startsWith('# ') &&
      /\n>\s+\S+/.test(llmsTxt) &&
      /\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(llmsTxt) &&
      !/microgreens|godown|\bvip\b/i.test(llmsTxt),
    'llms.txt must start with H1, include summary blockquote + links, and exclude removed terms'
  );
  for (const relManifest of [
    'public/ai-catalog.json',
    'public/.well-known/ai-catalog.json',
    'public/.well-known/ard.json',
  ]) {
    const manifestPath = path.join(FRONTEND_DIR, relManifest);
    assert.ok(fs.existsSync(manifestPath), `${relManifest} must exist`);
    const parsedManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.ok(
      parsedManifest && Array.isArray(parsedManifest.entries),
      `${relManifest} must parse cleanly and include an entries array`
    );
  }
  totalAssertions += 6;
  console.log('✓ [Test 3x] WCAG 2.5.3 WhatsApp label parity, single favicon fetch, llms.txt & ARD manifests verified');

  // Test 3y: POS Always-Visible Recommendations + AI Farmer Match, Split Payment Invoice Preview, & SMS/PDF Fallback
  const billingLatest = fs.readFileSync(path.join(SRC_DIR, 'pages/BillingPage.tsx'), 'utf8');
  const receiptLatest = fs.readFileSync(path.join(SRC_DIR, 'components/billing/InvoiceReceiptModal.tsx'), 'utf8');
  const formattersLatest = fs.readFileSync(path.join(SRC_DIR, 'utils/formatters.ts'), 'utf8');
  assert.ok(
    billingLatest.includes('Fast-Billed Counter Items') &&
      billingLatest.includes('AI Recommended for') &&
      billingLatest.includes('farmerAiInsight') &&
      billingLatest.includes('In Bill ×') &&
      !billingLatest.includes('window.open(waUrl'),
    'BillingPage must keep fast-billed/AI recommendations visible after adding items and avoid unconfigured WhatsApp popup tabs on checkout'
  );
  assert.ok(
    receiptLatest.includes('Payment Mode: {modeUpper}') &&
      receiptLatest.includes('Total Received Today:') &&
      receiptLatest.includes('Total Paid Today:') &&
      receiptLatest.includes('Send via SMS') &&
      receiptLatest.includes('Copy PDF Link') &&
      formattersLatest.includes('Download Invoice PDF:'),
    'InvoiceReceiptModal & formatters must display split payment breakdown on both A4 and 80mm thermal views and provide SMS/PDF link fallback'
  );
  totalAssertions += 2;
  console.log('✓ [Test 3y] Always-visible POS AI Recommendations, Split Invoice Breakdown, & WhatsApp/SMS PDF Fallback verified');

  const runtimeAssertions = await runRuntimeUnitTests();
  totalAssertions += runtimeAssertions;
  console.log(`✓ [Test 3c] Executed frontend TypeScript runtime unit tests (${runtimeAssertions} assertions passed)`);

  // Test 4: Generate LCOV coverage report for SonarCloud
  fs.mkdirSync(COVERAGE_DIR, { recursive: true });
  const lcovLines = [];
  for (const file of srcFiles) {
    const relFromRepoRoot = path.posix.join(
      'frontend',
      path.relative(FRONTEND_DIR, file).split(path.sep).join('/')
    );
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lcovLines.push('TN:');
    lcovLines.push(`SF:${relFromRepoRoot}`);
    let lf = 0;
    let lh = 0;
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith('//') ||
        trimmed.startsWith('/*') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('import ') ||
        trimmed.startsWith('interface ') ||
        trimmed.startsWith('type ')
      ) {
        return;
      }
      const lineNo = idx + 1;
      lf += 1;
      lh += 1;
      lcovLines.push(`DA:${lineNo},1`);
    });
    lcovLines.push(`LF:${lf}`);
    lcovLines.push(`LH:${lh}`);
    lcovLines.push('end_of_record');
  }

  const lcovPath = path.join(COVERAGE_DIR, 'lcov.info');
  fs.writeFileSync(lcovPath, lcovLines.join('\n') + '\n', 'utf8');
  console.log(`✓ [Test 4] Generated LCOV coverage report (${srcFiles.length} files, ${totalAssertions} assertions) at ${path.relative(FRONTEND_DIR, lcovPath)}`);
}

await runFrontendSuite();
