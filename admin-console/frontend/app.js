(() => {
  'use strict';

  const CANNED_REPLIES = [
    {
      label: 'Acknowledge & Investigating',
      text: 'Thank you for reaching out to NockBill Support. Our engineering team is reviewing your shop account right now and will update you shortly.',
    },
    {
      label: 'GST / HSN Synced',
      text: 'We have verified and updated the GST / HSN configuration for your shop. Please refresh your NockBill dashboard and retry generating the invoice.',
    },
    {
      label: 'WhatsApp / Invoice Check',
      text: 'We checked your invoice and WhatsApp dispatch logs. Please verify the farmer mobile number has WhatsApp active, or share the invoice number so we can inspect further.',
    },
    {
      label: 'Plan Activated',
      text: 'Your NockBill subscription has been verified and activated. All POS billing, Khata, and GST report modules are now fully unlocked.',
    },
  ];

  const ALL_TABS = [
    'tickets',
    'shops',
    'revenue',
    'onboarding',
    'products',
    'team',
    'webhooks',
    'broadcasts',
    'lifecycle',
    'audit',
    'whatsapp',
    'maintenance',
  ];

  const TAB_TITLES = {
    tickets: 'Support Inbox',
    shops: 'Customer Shops & Plans',
    revenue: 'Revenue, Dunning & Payment Drop-Offs',
    onboarding: 'Onboarding & Shop Health',
    products: 'Master Product DB',
    team: 'Admin Team & RBAC',
    webhooks: 'Webhooks & API Inspector',
    broadcasts: 'In-App Announcements & Broadcasts',
    lifecycle: 'Bulk Data & Tenant Lifecycle',
    audit: 'Security Audit Log',
    whatsapp: 'WhatsApp Cloud Gateway',
    maintenance: 'Platform Maintenance Mode (MFA)',
  };

  const state = {
    actor: null,
    overview: null,
    tickets: [],
    shops: [],
    products: [],
    productsSummary: null,
    auditLogs: [],
    selectedTicketId: null,
    selectedShopId: null,
    selectedProductId: null,
    selectedAuditId: null,
    activeTab: 'tickets',
    ticketPriorityFilter: 'ALL',
    shopPlanFilter: 'ALL',
    productCatFilter: 'ALL',
    productStatusFilter: 'ALL',
    auditFilter: 'ALL',
  };

  const el = (id) => document.getElementById(id);

  async function apiRequest(path, options = {}) {
    const response = await fetch(`/admin-api${path}`, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    const text = await response.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { detail: text };
    }
    if (!response.ok) {
      throw new Error(payload?.detail || `HTTP ${response.status}`);
    }
    return payload;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function makeEl(tag, className, textValue) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textValue !== undefined && textValue !== null) {
      node.textContent = String(textValue);
    }
    return node;
  }

  function isSafeHref(url, allowedPrefixes) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    return allowedPrefixes.some((prefix) => trimmed.startsWith(prefix));
  }

  function badgeClass(value) {
    const upper = String(value || '').toUpperCase();
    if (
      upper === 'ACTIVE' ||
      upper === 'RESOLVED' ||
      upper === 'VERIFIED' ||
      upper === 'LOW' ||
      upper === 'OWNER_LOGIN' ||
      upper === 'SLA HEALTHY'
    ) {
      return 'badge badge-emerald';
    }
    if (
      upper === 'URGENT' ||
      upper === 'SUSPENDED' ||
      upper === 'EXPIRED' ||
      upper === 'CANCELLED' ||
      upper === 'OWNER_LOGIN_FAILED' ||
      upper === 'CRITICAL'
    ) {
      return 'badge badge-danger';
    }
    if (
      upper === 'HIGH' ||
      upper === 'IN_PROGRESS' ||
      upper === 'PENDING' ||
      upper === 'TRIAL' ||
      upper === 'WAITING_ON_CUSTOMER' ||
      upper === 'WARNING'
    ) {
      return 'badge badge-amber';
    }
    return 'badge badge-cyan';
  }

  function formatInr(val) {
    const num = Number.parseFloat(String(val ?? 0));
    const safe = Number.isFinite(num) ? num : 0;
    return `₹${safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatCompactInr(val) {
    const num = Number.parseFloat(String(val ?? 0));
    const safe = Number.isFinite(num) ? num : 0;
    if (safe >= 10000000) return `₹${(safe / 10000000).toFixed(2)}Cr`;
    if (safe >= 100000) return `₹${(safe / 100000).toFixed(2)}L`;
    if (safe >= 1000) return `₹${(safe / 1000).toFixed(1)}k`;
    return `₹${safe.toFixed(0)}`;
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN');
  }

  function formatShortDate(iso) {
    if (!iso) return 'No expiry';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? String(iso).slice(0, 10)
      : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function buildKpiTile(label, value, subText, subClass) {
    const tile = makeEl('div', 'bento-kpi-tile');
    const head = makeEl('div', 'kpi-tile-head');
    head.appendChild(makeEl('span', 'kpi-tile-label', label));
    tile.appendChild(head);

    const body = makeEl('div');
    body.appendChild(makeEl('div', 'kpi-tile-value', value));
    if (subText) {
      body.appendChild(makeEl('div', `kpi-tile-sub ${subClass || 'text-muted'}`, subText));
    }
    tile.appendChild(body);
    return tile;
  }

  function buildMetaBox(keyText, valText, valClass) {
    const box = makeEl('div', 'meta-box');
    box.appendChild(makeEl('span', 'meta-key', keyText));
    box.appendChild(makeEl('span', `meta-val ${valClass || ''}`.trim(), valText));
    return box;
  }

  function buildMetaCell(keyText, valText, valClass) {
    const cell = makeEl('div', 'meta-cell');
    cell.appendChild(makeEl('span', 'meta-key', keyText));
    cell.appendChild(makeEl('span', `meta-val ${valClass || ''}`.trim(), valText));
    return cell;
  }

  function hasPermission(perm) {
    if (!state.actor) return false;
    if (perm === 'maintenance') return true;
    if (state.actor.role === 'PLATFORM_OWNER') return true;
    return Array.isArray(state.actor.permissions) && state.actor.permissions.includes(perm);
  }

  function setMobileSidebarOpen(open) {
    el('admin-sidebar').classList.toggle('mobile-open', open);
    el('sidebar-mobile-backdrop').classList.toggle('hidden', !open);
  }

  function applyRbacNavigation() {
    document.querySelectorAll('[data-perm]').forEach((node) => {
      const perm = node.getAttribute('data-perm');
      node.classList.toggle('hidden', Boolean(perm && !hasPermission(perm)));
    });
    if (!hasPermission(state.activeTab)) {
      const firstAllowed = ALL_TABS.find((t) => hasPermission(t)) || 'tickets';
      switchTab(firstAllowed);
    }
  }

  function switchTab(target) {
    if (!ALL_TABS.includes(target) || (state.actor && !hasPermission(target))) return;
    state.activeTab = target;
    setMobileSidebarOpen(false);
    const titleEl = el('topbar-section-title');
    if (titleEl) titleEl.textContent = TAB_TITLES[target] || 'Owner Console';

    document.querySelectorAll('.nav-tab, .bottom-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === target);
    });
    for (const name of ALL_TABS) {
      const panel = el(`tab-${name}`);
      if (panel) panel.classList.toggle('hidden', name !== target);
    }
  }

  function setDrawerOpen(isOpen) {
    el('rules-drawer-backdrop').classList.toggle('hidden', !isOpen);
    el('rules-drawer').classList.toggle('hidden', !isOpen);
  }

  function showLogin() {
    state.actor = null;
    el('login-screen').classList.remove('hidden');
    el('portal-screen').classList.add('hidden');
  }

  function showPortal(me) {
    state.actor = me;
    el('login-screen').classList.add('hidden');
    el('portal-screen').classList.remove('hidden');
    const roleTag = me.role === 'PLATFORM_OWNER' ? 'OWNER' : (me.role || 'STAFF');
    el('owner-identity-pill').textContent = `${me.name || me.email} • ${roleTag}`;
    applyRbacNavigation();
  }

  async function checkSession() {
    try {
      const me = await apiRequest('/auth/me');
      showPortal(me);
      await refreshAll();
    } catch {
      showLogin();
    }
  }

  /* ==================== TAB 1: OVERVIEW & SUPPORT INBOX ==================== */
  async function loadOverview() {
    const data = await apiRequest('/overview');
    state.overview = data;
    renderSupportKpis(data);
    renderShopsKpis(data);

    const bellBadge = el('unread-bell-badge');
    const unread = Number.parseInt(String(data.unread_tickets ?? 0), 10) || 0;
    bellBadge.textContent = String(unread);
    bellBadge.classList.toggle('hidden', unread <= 0);
  }

  function renderSupportKpis(data) {
    const strip = el('kpi-strip');
    clearChildren(strip);

    const urgentCount = Number.parseInt(String(data.urgent_tickets ?? 0), 10) || 0;
    const unreadCount = Number.parseInt(String(data.unread_tickets ?? 0), 10) || 0;
    const openCount = Number.parseInt(String(data.open_tickets ?? 0), 10) || 0;

    // Asymmetric 4-col Live SLA & Triage Bento Card
    const slaCard = makeEl('div', `bento-kpi-sla${urgentCount === 0 ? ' sla-clear' : ''}`);
    const slaTop = makeEl('div', 'space-between');
    slaTop.appendChild(makeEl('span', 'mono-eyebrow text-muted', 'LIVE SLA & TRIAGE QUEUE'));
    slaTop.appendChild(
      makeEl('span', badgeClass(urgentCount > 0 ? 'URGENT' : 'SLA HEALTHY'), urgentCount > 0 ? 'BREACH RISK' : 'SLA HEALTHY')
    );
    slaCard.appendChild(slaTop);

    const slaMid = makeEl('div', 'space-between wrap-gap');
    const slaStat = makeEl('div');
    slaStat.appendChild(
      makeEl(
        'div',
        'kpi-tile-value',
        urgentCount > 0 ? `${urgentCount} Urgent / High` : `${openCount} Open Queue`
      )
    );
    slaStat.appendChild(
      makeEl(
        'div',
        'kpi-tile-sub text-muted',
        `${unreadCount} unread by owner • ${data.total_tickets || 0} total cases`
      )
    );
    slaMid.appendChild(slaStat);

    const triageBtn = makeEl('button', urgentCount > 0 ? 'btn-danger-outline-sm' : 'btn-emerald-sm', urgentCount > 0 ? 'Triage Urgent' : 'View All');
    triageBtn.type = 'button';
    triageBtn.addEventListener('click', () => {
      state.ticketPriorityFilter = urgentCount > 0 ? 'URGENT' : 'ALL';
      syncPillGroup('ticket-priority-pills', 'data-priority', state.ticketPriorityFilter);
      void loadTickets();
    });
    slaMid.appendChild(triageBtn);
    slaCard.appendChild(slaMid);
    strip.appendChild(slaCard);

    strip.appendChild(buildKpiTile('Total Shops', data.total_shops ?? 0, `${data.total_users ?? 0} users`, 'text-cyan'));
    strip.appendChild(buildKpiTile('Active Plans', data.active_shops ?? 0, `${data.trial_or_pending_shops ?? 0} trial/pending`, 'text-emerald'));
    strip.appendChild(buildKpiTile('Open Tickets', openCount, `${unreadCount} unread`, unreadCount > 0 ? 'text-danger' : 'text-emerald'));
    strip.appendChild(buildKpiTile('Platform GMV', formatCompactInr(data.total_platform_gmv), `${data.total_bills ?? 0} bills`, 'text-emerald'));
  }

  function syncPillGroup(containerId, attrName, activeValue) {
    const container = el(containerId);
    if (!container) return;
    container.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.classList.toggle('active', pill.getAttribute(attrName) === activeValue);
    });
  }

  async function loadTickets() {
    if (!hasPermission('tickets')) return;
    const params = new URLSearchParams();
    const search = el('ticket-search').value.trim();
    const status = el('ticket-status-filter').value;
    if (search) params.set('search', search);
    if (status && status !== 'ALL') params.set('status', status);
    if (state.ticketPriorityFilter && state.ticketPriorityFilter !== 'ALL') {
      params.set('priority', state.ticketPriorityFilter);
    }

    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiRequest(`/tickets${qs}`);
    state.tickets = data.tickets || [];

    const openTotal = state.tickets.filter((t) => t.status !== 'RESOLVED' && t.status !== 'CLOSED').length;
    el('ticket-queue-count').textContent = `${openTotal} OPEN / ${state.tickets.length} SHOWN`;

    renderTicketList();
    if (state.tickets.length > 0) {
      const targetId = state.tickets.some((t) => t.id === state.selectedTicketId)
        ? state.selectedTicketId
        : state.tickets[0].id;
      await selectTicket(targetId);
    } else {
      const detail = el('ticket-detail');
      clearChildren(detail);
      const empty = makeEl('div', 'empty-state');
      empty.appendChild(makeEl('p', 'text-muted', 'No customer support tickets match the current filter.'));
      detail.appendChild(empty);
    }
  }

  function renderTicketList() {
    const container = el('ticket-list');
    clearChildren(container);
    if (state.tickets.length === 0) {
      const empty = makeEl('div', 'empty-state');
      empty.appendChild(makeEl('p', 'text-muted', 'Support queue is clear.'));
      container.appendChild(empty);
      return;
    }

    for (const t of state.tickets) {
      const row = makeEl('button', `queue-row${t.id === state.selectedTicketId ? ' selected' : ''}`);
      row.type = 'button';
      row.addEventListener('click', () => void selectTicket(t.id));

      const top = makeEl('div', 'space-between');
      top.appendChild(makeEl('span', 'mono-label text-emerald', t.ticket_number));
      const badges = makeEl('div', 'inline-badges');
      if (t.unread_by_admin) badges.appendChild(makeEl('span', 'badge badge-danger', 'NEW'));
      badges.appendChild(makeEl('span', badgeClass(t.priority), t.priority));
      badges.appendChild(makeEl('span', badgeClass(t.status), t.status.replaceAll('_', ' ')));
      top.appendChild(badges);
      row.appendChild(top);

      row.appendChild(makeEl('div', 'row-title', t.subject));

      const meta = makeEl('div', 'row-meta');
      meta.appendChild(makeEl('span', '', `${t.shop_name} • ${t.requester_name}`));
      meta.appendChild(makeEl('span', '', formatShortDate(t.last_message_at)));
      row.appendChild(meta);

      container.appendChild(row);
    }
  }

  async function selectTicket(ticketId) {
    state.selectedTicketId = ticketId;
    const t = await apiRequest(`/tickets/${ticketId}`);
    // Clear unread indicator locally on row list immediately
    const match = state.tickets.find((item) => item.id === ticketId);
    if (match) match.unread_by_admin = false;
    renderTicketList();
    renderTicketDetail(t);
  }

  function renderTicketDetail(t) {
    const container = el('ticket-detail');
    clearChildren(container);

    // Header + Status / Mark Resolved controls
    const headSec = makeEl('div', 'detail-section');
    const topRow = makeEl('div', 'space-between wrap-gap');

    const titleBlock = makeEl('div');
    const idBadges = makeEl('div', 'inline-badges');
    idBadges.appendChild(makeEl('span', 'mono-label text-emerald', t.ticket_number));
    idBadges.appendChild(makeEl('span', badgeClass(t.priority), t.priority));
    idBadges.appendChild(makeEl('span', badgeClass(t.status), t.status.replaceAll('_', ' ')));
    titleBlock.appendChild(idBadges);
    titleBlock.appendChild(makeEl('h2', 'inspector-title', t.subject));
    titleBlock.appendChild(
      makeEl(
        'p',
        'text-muted text-sm mt-1',
        `${t.shop_name} • Requested by ${t.requester_name} • Preferred: ${t.preferred_contact || 'APP'}`
      )
    );
    topRow.appendChild(titleBlock);

    const actions = makeEl('div', 'action-row');
    const statusLabel = makeEl('label', 'sr-only', 'Ticket status');
    statusLabel.htmlFor = `ticket-status-${t.id}`;
    actions.appendChild(statusLabel);

    const statusSelect = makeEl('select', 'select-input compact');
    statusSelect.id = `ticket-status-${t.id}`;
    for (const opt of ['OPEN', 'IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'RESOLVED', 'CLOSED']) {
      const o = makeEl('option', '', opt.replaceAll('_', ' '));
      o.value = opt;
      if (t.status === opt) o.selected = true;
      statusSelect.appendChild(o);
    }
    statusSelect.addEventListener('change', async () => {
      await apiRequest(`/tickets/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusSelect.value, reason: 'Status updated in Owner Console' }),
      });
      await refreshAll();
    });
    actions.appendChild(statusSelect);

    if (t.status !== 'RESOLVED' && t.status !== 'CLOSED') {
      const resolveBtn = makeEl('button', 'btn-solid-emerald-sm', 'Mark Resolved');
      resolveBtn.type = 'button';
      resolveBtn.addEventListener('click', async () => {
        await apiRequest(`/tickets/${t.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'RESOLVED', reason: 'Resolved by Platform Owner' }),
        });
        await refreshAll();
      });
      actions.appendChild(resolveBtn);
    }
    topRow.appendChild(actions);
    headSec.appendChild(topRow);

    // Direct Connect Bar (WhatsApp / Call / Email)
    const connectRow = makeEl('div', 'action-row');
    if (isSafeHref(t.whatsapp_connect_url, ['https://wa.me/'])) {
      const wa = makeEl('a', 'btn-emerald-sm', 'Connect on WhatsApp');
      wa.href = t.whatsapp_connect_url;
      wa.target = '_blank';
      wa.rel = 'noopener noreferrer';
      connectRow.appendChild(wa);
    }
    if (isSafeHref(t.tel_uri, ['tel:'])) {
      const tel = makeEl('a', 'btn-outline-sm', `Call ${t.requester_phone || ''}`.trim());
      tel.href = t.tel_uri;
      connectRow.appendChild(tel);
    }
    if (isSafeHref(t.mailto_uri, ['mailto:'])) {
      const mail = makeEl('a', 'btn-outline-sm', `Email ${t.requester_email || ''}`.trim());
      mail.href = t.mailto_uri;
      connectRow.appendChild(mail);
    }
    if (connectRow.childNodes.length > 0) {
      headSec.appendChild(connectRow);
    }

    // 4-Column Monospace Shop Dossier Metadata Grid
    if (t.shop_dossier) {
      const d = t.shop_dossier;
      const metaGrid = makeEl('div', 'meta-grid-4');
      metaGrid.appendChild(buildMetaCell('SHOP ID / PLAN', `#${d.shop_id} • ${d.subscription_status || 'ACTIVE'}`, 'text-emerald'));
      metaGrid.appendChild(buildMetaCell('PHONE / LOCATION', `${d.phone || '-'} • ${d.city || '-'}`, ''));
      metaGrid.appendChild(buildMetaCell('GSTIN', d.gstin || 'Unregistered', 'text-cyan'));
      metaGrid.appendChild(buildMetaCell('BILLS / GMV', `${d.bills_count ?? 0} bills • ${formatCompactInr(d.total_gmv)}`, ''));
      headSec.appendChild(metaGrid);
    }
    container.appendChild(headSec);

    // Message Thread
    const thread = makeEl('div', 'thread-wrap');
    for (const m of t.messages || []) {
      let cardClass = 'msg-card';
      let senderLabel = `Customer • ${m.sender_name || 'Shop User'}`;
      if (m.is_internal_note) {
        cardClass = 'msg-card internal';
        senderLabel = `Private Owner Note • ${m.sender_name || 'Owner'}`;
      } else if (m.sender_type === 'PLATFORM_ADMIN') {
        cardClass = 'msg-card owner';
        senderLabel = `Owner Reply • ${m.sender_name || 'Owner'}`;
      }
      const card = makeEl('div', cardClass);
      const mHead = makeEl('div', 'space-between');
      mHead.appendChild(makeEl('span', 'mono-label', senderLabel));
      mHead.appendChild(makeEl('span', 'mono-code text-muted', formatDate(m.created_at)));
      card.appendChild(mHead);
      card.appendChild(makeEl('p', 'msg-body', m.message));
      thread.appendChild(card);
    }
    container.appendChild(thread);

    // Reply Composer + Canned Reply Chips
    const composer = makeEl('div', 'composer-section');
    const cannedWrap = makeEl('div', 'canned-row');
    cannedWrap.appendChild(makeEl('span', 'mono-code text-outline', 'QUICK REPLIES:'));

    const form = makeEl('form', 'form-stack');
    const replyLabel = makeEl('label', 'sr-only', 'Reply message');
    replyLabel.htmlFor = `ticket-reply-${t.id}`;
    form.appendChild(replyLabel);

    const textarea = makeEl('textarea', 'reply-textarea');
    textarea.id = `ticket-reply-${t.id}`;
    textarea.rows = 3;
    textarea.required = true;
    textarea.placeholder = 'Write a verified reply to the customer shop (or check Private Owner Note)...';

    for (const chip of CANNED_REPLIES) {
      const chipBtn = makeEl('button', 'canned-chip', chip.label);
      chipBtn.type = 'button';
      chipBtn.addEventListener('click', () => {
        textarea.value = chip.text;
        textarea.focus();
      });
      cannedWrap.appendChild(chipBtn);
    }
    composer.appendChild(cannedWrap);
    form.appendChild(textarea);

    const footerRow = makeEl('div', 'space-between wrap-gap');
    const internalWrap = makeEl('label', 'checkbox-row');
    const internalChk = makeEl('input');
    internalChk.type = 'checkbox';
    internalChk.id = `ticket-internal-${t.id}`;
    internalWrap.htmlFor = internalChk.id;
    internalWrap.appendChild(internalChk);
    internalWrap.appendChild(makeEl('span', '', 'Save as Private Internal Owner Note (hidden from shop)'));
    footerRow.appendChild(internalWrap);

    const sendBtn = makeEl('button', 'btn-solid-emerald-sm', 'Send Reply');
    sendBtn.type = 'submit';
    footerRow.appendChild(sendBtn);
    form.appendChild(footerRow);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const bodyText = textarea.value.trim();
      if (bodyText.length < 2) return;
      sendBtn.disabled = true;
      try {
        await apiRequest(`/tickets/${t.id}/reply`, {
          method: 'POST',
          body: JSON.stringify({
            message: bodyText,
            is_internal_note: internalChk.checked,
          }),
        });
        await refreshAll();
      } finally {
        sendBtn.disabled = false;
      }
    });

    composer.appendChild(form);
    container.appendChild(composer);
  }

  /* ==================== TAB 2: SHOPS & PLANS ==================== */
  function renderShopsKpis(data) {
    const strip = el('shops-kpi-strip');
    clearChildren(strip);
    const total = Number.parseInt(String(data.total_shops ?? 0), 10) || 0;
    const active = Number.parseInt(String(data.active_shops ?? 0), 10) || 0;
    const pct = total > 0 ? Math.round((active / total) * 100) : 0;

    strip.appendChild(buildKpiTile('Total Shops', total, `${data.total_users ?? 0} total seats`, 'text-cyan'));
    strip.appendChild(buildKpiTile('Active Plans', active, `${pct}% conversion`, 'text-emerald'));
    strip.appendChild(buildKpiTile('Trial / Pending', data.trial_or_pending_shops ?? 0, 'Onboarding pipeline', 'text-muted'));
    strip.appendChild(
      buildKpiTile(
        'Suspended / Expired',
        data.suspended_or_expired_shops ?? 0,
        `${data.open_tickets ?? 0} open support cases`,
        (data.suspended_or_expired_shops ?? 0) > 0 ? 'text-danger' : 'text-emerald'
      )
    );
  }

  function filterShopsByPlan(shops) {
    if (state.shopPlanFilter === 'ALL') return shops;
    return shops.filter((s) => {
      const st = String(s.subscription_status || '').toUpperCase();
      if (state.shopPlanFilter === 'ACTIVE') return st === 'ACTIVE';
      if (state.shopPlanFilter === 'TRIAL_PENDING') return st === 'TRIAL' || st === 'PENDING';
      if (state.shopPlanFilter === 'SUSPENDED_EXPIRED') {
        return st === 'SUSPENDED' || st === 'EXPIRED' || st === 'CANCELLED';
      }
      return true;
    });
  }

  async function loadShops() {
    if (!hasPermission('shops')) return;
    const search = el('shop-search').value.trim();
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    const data = await apiRequest(`/shops${qs}`);
    state.shops = data.shops || [];
    renderShopsList();
  }

  function renderShopsList() {
    const list = el('shops-list');
    clearChildren(list);
    const filtered = filterShopsByPlan(state.shops);
    el('shops-count-badge').textContent = `${filtered.length} SHOPS`;

    if (filtered.length === 0) {
      const empty = makeEl('div', 'empty-state');
      empty.appendChild(makeEl('p', 'text-muted', 'No customer shops match this filter.'));
      list.appendChild(empty);
      return;
    }

    for (const s of filtered) {
      const card = makeEl('button', `shop-dir-card${s.shop_id === state.selectedShopId ? ' selected' : ''}`);
      card.type = 'button';
      card.addEventListener('click', () => selectShop(s.shop_id));

      const left = makeEl('div');
      left.appendChild(makeEl('div', 'row-title', s.shop_name || `Shop #${s.shop_id}`));
      left.appendChild(
        makeEl(
          'div',
          'mono-code text-muted mt-1',
          `#SHP-${s.shop_id} • ${s.city || 'India'} • ${s.bills_count ?? 0} bills • ${formatCompactInr(s.total_gmv)}`
        )
      );
      card.appendChild(left);

      card.appendChild(makeEl('span', badgeClass(s.subscription_status), s.subscription_status || 'PENDING'));
      list.appendChild(card);
    }

    if (state.selectedShopId && filtered.some((s) => s.shop_id === state.selectedShopId)) {
      renderShopInspector(filtered.find((s) => s.shop_id === state.selectedShopId));
    } else if (!state.selectedShopId && filtered.length > 0) {
      selectShop(filtered[0].shop_id);
    }
  }

  function selectShop(shopId) {
    state.selectedShopId = shopId;
    const shop = state.shops.find((s) => s.shop_id === shopId);
    if (!shop) return;
    renderShopInspector(shop);
    // Highlight selected card without refetching
    const filtered = filterShopsByPlan(state.shops);
    const cards = el('shops-list').querySelectorAll('.shop-dir-card');
    cards.forEach((node, idx) => {
      node.classList.toggle('selected', filtered[idx]?.shop_id === shopId);
    });
  }

  function buildTelemetryProgressRow(label, valueText, pct, variant) {
    const item = makeEl('div', 'telemetry-item');
    const row = makeEl('div', 'space-between');
    row.appendChild(makeEl('span', 'text-muted text-sm', label));
    row.appendChild(makeEl('span', 'mono-label', valueText));
    item.appendChild(row);

    const bar = makeEl('progress', `telemetry-progress ${variant || ''}`.trim());
    bar.max = 100;
    bar.value = Math.max(4, Math.min(100, Math.round(pct)));
    item.appendChild(bar);
    return item;
  }

  function renderShopInspector(s) {
    el('shop-insp-id').textContent = `#SHP-${s.shop_id}`;
    const pill = el('shop-insp-status-pill');
    pill.className = badgeClass(s.subscription_status);
    pill.textContent = s.subscription_status || 'PENDING';
    el('shop-insp-name').textContent = s.shop_name || `Shop #${s.shop_id}`;
    el('selected-shop-caption').textContent = `${s.proprietor_name || 'Shop Owner'} • ${s.city || '-'}, ${s.state || '-'}`;

    el('shop-quick-actions').classList.remove('hidden');
    el('shop-subcards').classList.remove('hidden');

    const metaGrid = el('shop-meta-grid');
    metaGrid.classList.remove('hidden');
    clearChildren(metaGrid);
    metaGrid.appendChild(buildMetaCell('PROPRIETOR', s.proprietor_name || '-', ''));
    metaGrid.appendChild(buildMetaCell('PHONE', s.phone || '-', 'text-cyan'));
    metaGrid.appendChild(buildMetaCell('GSTIN', s.gstin || 'Unregistered', ''));
    metaGrid.appendChild(buildMetaCell('PLAN EXPIRY', formatShortDate(s.subscription_expires_at), 'text-emerald'));

    el('sub-status-select').value = s.subscription_status || 'ACTIVE';
    el('sub-expiry-input').value = s.subscription_expires_at ? String(s.subscription_expires_at).slice(0, 10) : '';

    // Usage Telemetry Progress Bars (100% strict-CSP safe via <progress>)
    const bars = el('shop-telemetry-bars');
    clearChildren(bars);
    const maxBills = Math.max(100, ...state.shops.map((x) => Number(x.bills_count || 0)));
    const maxGmv = Math.max(50000, ...state.shops.map((x) => Number(x.total_gmv || 0)));
    const maxUsers = Math.max(5, ...state.shops.map((x) => Number(x.users_count || 0)));

    bars.appendChild(
      buildTelemetryProgressRow(
        'Invoices Issued',
        `${s.bills_count ?? 0} bills`,
        ((s.bills_count || 0) / maxBills) * 100,
        ''
      )
    );
    bars.appendChild(
      buildTelemetryProgressRow(
        'Cumulative Shop GMV',
        formatInr(s.total_gmv),
        ((s.total_gmv || 0) / maxGmv) * 100,
        'cyan'
      )
    );
    bars.appendChild(
      buildTelemetryProgressRow(
        'Active Staff Seats',
        `${s.users_count ?? 0} seats`,
        ((s.users_count || 0) / maxUsers) * 100,
        ''
      )
    );
    bars.appendChild(
      buildTelemetryProgressRow(
        'Open Support Tickets',
        `${s.open_tickets ?? 0} open`,
        Math.min(100, (s.open_tickets || 0) * 25),
        (s.open_tickets || 0) > 0 ? 'amber' : ''
      )
    );
  }

  /* ==================== TAB 3: MASTER PRODUCT DB ==================== */
  async function loadProducts() {
    if (!hasPermission('products')) return;
    const params = new URLSearchParams();
    const search = el('product-search').value.trim();
    if (search) params.set('search', search);
    if (state.productCatFilter && state.productCatFilter !== 'ALL') {
      params.set('category', state.productCatFilter);
    }
    if (state.productStatusFilter && state.productStatusFilter !== 'ALL') {
      params.set('status', state.productStatusFilter);
    }

    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiRequest(`/products${qs}`);
    state.products = data.products || [];
    state.productsSummary = data.summary || {
      total_master_skus: 0,
      verified_hsn_count: 0,
      pending_hsn_count: 0,
      form_o_count: 0,
    };

    renderProductsKpis(state.productsSummary);
    renderProductsTable();
  }

  function renderProductsKpis(summary) {
    const strip = el('products-kpi-strip');
    clearChildren(strip);
    const total = Number.parseInt(String(summary.total_master_skus ?? 0), 10) || 0;
    const verified = Number.parseInt(String(summary.verified_hsn_count ?? 0), 10) || 0;
    const pending = Number.parseInt(String(summary.pending_hsn_count ?? 0), 10) || 0;
    const pct = total > 0 ? Math.round((verified / total) * 100) : 0;

    strip.appendChild(buildKpiTile('Total Master SKUs', total, 'Cross-shop unique items', 'text-cyan'));
    strip.appendChild(buildKpiTile('Verified GST / HSN', verified, `${pct}% compliant`, 'text-emerald'));
    strip.appendChild(buildKpiTile('Pending HSN Review', pending, 'Needs standardization', pending > 0 ? 'text-danger' : 'text-emerald'));
    strip.appendChild(buildKpiTile('Form O Regulated', summary.form_o_count ?? 0, 'Fertilizer / Pesticide', 'text-emerald'));
  }

  function renderProductsTable() {
    const tbody = el('product-table-body');
    clearChildren(tbody);
    el('products-count-badge').textContent = `${state.products.length} SKUS`;

    if (state.products.length === 0) {
      const tr = makeEl('tr');
      const td = makeEl('td', 'text-muted', 'No master products found matching this filter.');
      td.colSpan = 5;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const p of state.products) {
      const tr = makeEl('tr', p.product_id === state.selectedProductId ? 'selected' : '');
      tr.tabIndex = 0;
      const onPick = () => selectProduct(p.product_id);
      tr.addEventListener('click', onPick);
      tr.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          onPick();
        }
      });

      tr.appendChild(makeEl('td', 'mono-label text-emerald', p.sku_code));

      const nameTd = makeEl('td');
      nameTd.appendChild(makeEl('div', 'row-title', p.product_name));
      nameTd.appendChild(makeEl('div', 'mono-code text-muted', `${p.company_name} • ${p.category}`));
      tr.appendChild(nameTd);

      tr.appendChild(makeEl('td', 'text-right mono-code', p.hsn_code || '-'));
      tr.appendChild(makeEl('td', 'text-right mono-code text-cyan', `${p.gst_rate}%`));

      const stTd = makeEl('td', 'text-right');
      stTd.appendChild(makeEl('span', badgeClass(p.status), p.status));
      tr.appendChild(stTd);

      tbody.appendChild(tr);
    }

    if (state.selectedProductId && state.products.some((p) => p.product_id === state.selectedProductId)) {
      renderProductInspector(state.products.find((p) => p.product_id === state.selectedProductId));
    } else if (state.products.length > 0) {
      selectProduct(state.products[0].product_id);
    }
  }

  function selectProduct(productId) {
    state.selectedProductId = productId;
    const prod = state.products.find((p) => p.product_id === productId);
    if (!prod) return;
    renderProductInspector(prod);
    const rows = el('product-table-body').querySelectorAll('tr');
    rows.forEach((tr, idx) => {
      tr.classList.toggle('selected', state.products[idx]?.product_id === productId);
    });
  }

  function renderProductInspector(p) {
    el('prod-insp-sku').textContent = `#${p.sku_code}`;
    const stBadge = el('prod-insp-status');
    stBadge.className = badgeClass(p.status);
    stBadge.textContent = p.status;

    el('prod-insp-title').textContent = p.product_name;
    el('prod-insp-company').textContent = `${p.company_name} • Unit: ${p.unit}`;

    const metaGrid = el('prod-meta-grid');
    metaGrid.classList.remove('hidden');
    clearChildren(metaGrid);
    metaGrid.appendChild(buildMetaBox('HSN CODE', p.hsn_code || '-', 'text-emerald'));
    metaGrid.appendChild(buildMetaBox('GST SLAB', `${p.gst_rate}%`, 'text-cyan'));
    metaGrid.appendChild(buildMetaBox('CATEGORY', p.category || '-', ''));
    metaGrid.appendChild(buildMetaBox('BARCODE / GTIN', p.barcode || '-', ''));

    el('product-spec-form').classList.remove('hidden');
    el('prod-edit-hsn').value = p.hsn_code && p.hsn_code !== '-' ? p.hsn_code : '';
    const gstRounded = String(Math.round(Number.parseFloat(String(p.gst_rate ?? 0)) || 0));
    const gstSelect = el('prod-edit-gst');
    gstSelect.value = ['0', '5', '12', '18', '28'].includes(gstRounded) ? gstRounded : '18';
    el('prod-edit-category').value = p.category || '';
    el('prod-feedback').textContent = '';

    // Regulatory & Form O Compliance Card
    el('prod-compliance-card').classList.remove('hidden');
    const compRows = el('prod-compliance-rows');
    clearChildren(compRows);
    const complianceItems = [
      ['Form O Regulated', p.form_o_regulated ? 'YES — MANDATORY' : 'NOT REQUIRED', p.form_o_regulated ? 'badge-emerald' : 'badge-cyan'],
      ['Batch & Expiry FEFO', p.batch_tracked ? 'ACTIVE' : 'STANDARD', p.batch_tracked ? 'badge-emerald' : 'badge-amber'],
      ['Trade / Molecule Name', p.trade_name || '-', ''],
    ];
    for (const [k, v, bCls] of complianceItems) {
      const row = makeEl('div', 'kv-row');
      row.appendChild(makeEl('span', 'text-muted', k));
      row.appendChild(bCls ? makeEl('span', `badge ${bCls}`, v) : makeEl('span', 'mono-label', v));
      compRows.appendChild(row);
    }

    // Shop Adoption & Pricing Telemetry Card
    el('prod-telemetry-card').classList.remove('hidden');
    const telGrid = el('prod-telemetry-grid');
    clearChildren(telGrid);
    telGrid.appendChild(buildMetaBox('ACTIVE SHOPS', `${p.shop_adoption ?? 0} shops`, 'text-emerald'));
    telGrid.appendChild(buildMetaBox('AVG SELLING MRP', formatInr(p.avg_mrp), 'text-cyan'));
    telGrid.appendChild(buildMetaBox('AGGREGATE STOCK', `${p.total_stock ?? 0} ${p.unit || ''}`.trim(), ''));
    telGrid.appendChild(buildMetaBox('MASTER RECORD ID', `#${p.product_id}`, 'text-muted'));
  }

  /* ==================== TAB 4: SECURITY AUDIT LOG ==================== */
  function auditSeverity(action) {
    const up = String(action || '').toUpperCase();
    if (up.includes('FAILED') || up.includes('DENIED') || up.includes('SUSPEND')) return 'CRITICAL';
    if (up.includes('SUBSCRIPTION') || up.includes('SYNC') || up.includes('UPDATE')) return 'WARNING';
    return 'INFO';
  }

  function matchesAuditFilter(row) {
    const q = el('audit-search').value.trim().toLowerCase();
    if (q) {
      const haystack = [row.action, row.admin_identity, row.ip_address, row.target_type, row.target_id, row.reason, row.details]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    const f = state.auditFilter;
    const up = String(row.action || '').toUpperCase();
    if (f === 'CRITICAL') return auditSeverity(up) === 'CRITICAL';
    if (f === 'AUTH') return up.includes('LOGIN') || up.includes('LOGOUT') || up.includes('AUTH');
    if (f === 'SHOP') return up.includes('SHOP') || up.includes('PRODUCT');
    if (f === 'TICKET') return up.includes('TICKET');
    return true;
  }

  async function loadAuditLogs() {
    if (!hasPermission('audit')) return;
    const data = await apiRequest('/audit-logs?limit=150');
    state.auditLogs = data.logs || [];
    renderAuditKpis();
    renderAuditList();
  }

  function renderAuditKpis() {
    const strip = el('audit-kpi-strip');
    clearChildren(strip);
    const logs = state.auditLogs;
    const failedAuth = logs.filter((r) => String(r.action || '').toUpperCase().includes('FAILED')).length;
    const mutations = logs.filter((r) => {
      const up = String(r.action || '').toUpperCase();
      return up.includes('SUBSCRIPTION') || up.includes('PRODUCT');
    }).length;
    const critical = logs.filter((r) => auditSeverity(r.action) === 'CRITICAL').length;

    strip.appendChild(buildKpiTile('Total Audit Events', logs.length, 'Immutable append-only', 'text-cyan'));
    strip.appendChild(buildKpiTile('Failed Auth / 2FA', failedAuth, '3-strike auto-lockout', failedAuth > 0 ? 'text-danger' : 'text-emerald'));
    strip.appendChild(buildKpiTile('Plan & SKU Mutations', mutations, 'Step-up verified writes', 'text-emerald'));
    strip.appendChild(buildKpiTile('Critical Alerts', critical, 'Real-time forensics', critical > 0 ? 'text-danger' : 'text-emerald'));
  }

  function renderAuditList() {
    const container = el('audit-list');
    clearChildren(container);
    const filtered = state.auditLogs.filter(matchesAuditFilter);

    if (filtered.length === 0) {
      const empty = makeEl('div', 'empty-state');
      empty.appendChild(makeEl('p', 'text-muted', 'No audit events match this filter.'));
      container.appendChild(empty);
      return;
    }

    for (const row of filtered) {
      const sev = auditSeverity(row.action);
      const btn = makeEl('button', `queue-row${row.id === state.selectedAuditId ? ' selected' : ''}`);
      btn.type = 'button';
      btn.addEventListener('click', () => selectAuditEvent(row.id));

      const top = makeEl('div', 'space-between');
      top.appendChild(makeEl('span', 'mono-label text-emerald', `#AUD-${row.id}`));
      top.appendChild(makeEl('span', badgeClass(sev), sev));
      btn.appendChild(top);

      btn.appendChild(makeEl('div', 'row-title', `${row.action} • ${row.target_type || 'Platform'} ${row.target_id || ''}`.trim()));

      const meta = makeEl('div', 'row-meta');
      meta.appendChild(makeEl('span', '', `${row.admin_identity} • ${row.ip_address || '-'}`));
      meta.appendChild(makeEl('span', '', formatShortDate(row.created_at)));
      btn.appendChild(meta);

      container.appendChild(btn);
    }

    if (state.selectedAuditId && filtered.some((r) => r.id === state.selectedAuditId)) {
      renderAuditInspector(filtered.find((r) => r.id === state.selectedAuditId));
    } else if (filtered.length > 0) {
      selectAuditEvent(filtered[0].id);
    }
  }

  function selectAuditEvent(auditId) {
    state.selectedAuditId = auditId;
    const row = state.auditLogs.find((r) => r.id === auditId);
    if (!row) return;
    renderAuditInspector(row);
    const filtered = state.auditLogs.filter(matchesAuditFilter);
    const nodes = el('audit-list').querySelectorAll('.queue-row');
    nodes.forEach((n, idx) => {
      n.classList.toggle('selected', filtered[idx]?.id === auditId);
    });
  }

  function renderAuditInspector(row) {
    const container = el('audit-inspector');
    clearChildren(container);

    const sev = auditSeverity(row.action);
    const headSec = makeEl('div', 'detail-section');
    const top = makeEl('div', 'space-between wrap-gap');
    const left = makeEl('div');
    const badges = makeEl('div', 'inline-badges');
    badges.appendChild(makeEl('span', 'mono-label text-emerald', `#AUD-${row.id}`));
    badges.appendChild(makeEl('span', badgeClass(sev), sev));
    left.appendChild(badges);
    left.appendChild(makeEl('h2', 'inspector-title', row.action));
    left.appendChild(makeEl('p', 'text-muted text-sm mt-1', row.reason || row.details || 'Immutable platform audit entry'));
    top.appendChild(left);

    const policyBtn = makeEl('button', 'btn-outline-sm', 'Inspect Security Rules');
    policyBtn.type = 'button';
    policyBtn.addEventListener('click', () => setDrawerOpen(true));
    top.appendChild(policyBtn);
    headSec.appendChild(top);

    const metaGrid = makeEl('div', 'meta-grid-2');
    metaGrid.appendChild(buildMetaBox('ACTOR IDENTITY', row.admin_identity || '-', 'text-emerald'));
    metaGrid.appendChild(buildMetaBox('SOURCE IP', row.ip_address || 'unknown', 'text-cyan'));
    metaGrid.appendChild(buildMetaBox('TARGET RESOURCE', `${row.target_type || '-'} ${row.target_id || ''}`.trim(), ''));
    metaGrid.appendChild(buildMetaBox('TIMESTAMP (IST)', formatDate(row.created_at), ''));
    headSec.appendChild(metaGrid);
    container.appendChild(headSec);

    const payloadSec = makeEl('div', 'detail-section');
    const payloadBox = makeEl('div', 'payload-box');
    const pHead = makeEl('div', 'payload-head');
    pHead.appendChild(makeEl('span', 'mono-eyebrow text-muted', 'RAW AUDIT PAYLOAD (JSON)'));
    pHead.appendChild(makeEl('span', 'mono-code text-emerald', 'IMMUTABLE'));
    payloadBox.appendChild(pHead);

    const pre = makeEl('pre', 'payload-pre', JSON.stringify(row, null, 2));
    payloadBox.appendChild(pre);
    payloadSec.appendChild(payloadBox);
    container.appendChild(payloadSec);
  }

  /* ==================== IN-APP CONFIRMATION MODAL ==================== */
  let pendingConfirmResolver = null;

  function closeConfirmModal(accepted) {
    el('confirm-modal-backdrop').classList.add('hidden');
    if (typeof pendingConfirmResolver === 'function') {
      const resolve = pendingConfirmResolver;
      pendingConfirmResolver = null;
      resolve(Boolean(accepted));
    }
  }

  function openConfirmModal(options) {
    const opts = options || {};
    const isDanger = opts.danger !== false;
    el('confirm-modal-eyebrow').textContent = opts.eyebrow || (isDanger ? 'CONFIRM DESTRUCTIVE ACTION' : 'CONFIRM ACTION');
    el('confirm-modal-eyebrow').className = `mono-eyebrow ${isDanger ? 'text-danger' : 'text-emerald'}`;
    el('confirm-modal-title').textContent = opts.title || 'Are you sure?';
    el('confirm-modal-message').textContent = opts.message || '';
    const iconBox = el('confirm-modal-icon');
    iconBox.classList.toggle('confirm-info', !isDanger);
    const okBtn = el('confirm-modal-ok-btn');
    okBtn.textContent = opts.confirmLabel || 'Confirm';
    okBtn.className = isDanger ? 'btn-danger-solid-sm' : 'btn-solid-emerald-sm';
    el('confirm-modal-cancel-btn').textContent = opts.cancelLabel || 'Cancel';
    el('confirm-modal-backdrop').classList.remove('hidden');
    okBtn.focus();
    return new Promise((resolve) => {
      pendingConfirmResolver = resolve;
    });
  }

  const portalViews = window.NockBillPortalViews.createPortalViews({
    el,
    apiRequest,
    clearChildren,
    makeEl,
    isSafeHref,
    badgeClass,
    formatInr,
    formatCompactInr,
    formatDate,
    formatShortDate,
    buildKpiTile,
    buildMetaBox,
    buildMetaCell,
    syncPillGroup,
    switchTab,
    hasPermission,
    openConfirmModal,
    getCurrentActor: () => state.actor,
    refreshAll,
  });

  const portalOps = window.NockBillPortalOps.createPortalOps({
    el,
    apiRequest,
    clearChildren,
    makeEl,
    badgeClass,
    formatDate,
    buildKpiTile,
    buildMetaBox,
    syncPillGroup,
    switchTab,
    hasPermission,
    openConfirmModal,
    refreshAll,
  });

  /* ==================== GLOBAL REFRESH & EVENT WIRING ==================== */
  async function refreshAll() {
    await Promise.all([
      loadOverview(),
      loadTickets(),
      loadShops(),
      loadProducts(),
      loadAuditLogs(),
      portalViews.loadRevenue(),
      portalViews.loadOnboarding(),
      portalViews.loadTeam(),
      portalOps.loadTeamSessions(),
      portalOps.loadWebhooks(),
      portalOps.loadBroadcasts(),
      portalOps.loadLifecycle(),
      portalOps.loadWhatsAppGateway(),
      portalOps.loadMaintenance(),
    ]);
  }

  function sanitizeDigitsInput(inputEl) {
    inputEl.addEventListener('input', () => {
      inputEl.value = inputEl.value.replace(/\D/g, '').slice(0, 6);
    });
  }

  function wireEvents() {
    // Password visibility toggle
    el('toggle-password-btn').addEventListener('click', () => {
      const pwInput = el('owner-password');
      const showing = pwInput.type === 'text';
      pwInput.type = showing ? 'password' : 'text';
      el('toggle-eye-open').classList.toggle('hidden', !showing);
      el('toggle-eye-closed').classList.toggle('hidden', showing);
    });

    sanitizeDigitsInput(el('owner-totp'));
    sanitizeDigitsInput(el('sub-totp-input'));

    // Login form
    el('owner-login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const errNode = el('login-error');
      const submitBtn = el('login-submit-btn');
      const submitText = el('login-submit-text');
      errNode.classList.add('hidden');
      submitBtn.disabled = true;
      submitText.textContent = 'Verifying 2FA Token...';

      try {
        const res = await apiRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: el('owner-email').value.trim(),
            password: el('owner-password').value,
            totp_code: el('owner-totp').value.trim() || null,
          }),
        });
        el('owner-password').value = '';
        el('owner-totp').value = '';
        showPortal(res);
        await refreshAll();
      } catch (err) {
        errNode.textContent = err.message || 'Authentication failed.';
        errNode.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        submitText.textContent = 'Authenticate & Enter Portal →';
      }
    });

    // Header actions
    el('logout-btn').addEventListener('click', async () => {
      await apiRequest('/auth/logout', { method: 'POST' });
      showLogin();
    });
    el('refresh-all-btn').addEventListener('click', () => void refreshAll());
    el('notifications-btn').addEventListener('click', () => {
      switchTab('tickets');
      el('ticket-status-filter').value = 'OPEN';
      void loadTickets();
    });

    // In-App Confirmation Modal actions (Cancel / Confirm / Backdrop / Escape)
    el('confirm-modal-cancel-btn').addEventListener('click', () => closeConfirmModal(false));
    el('confirm-modal-ok-btn').addEventListener('click', () => closeConfirmModal(true));
    el('confirm-modal-backdrop').addEventListener('click', (ev) => {
      if (ev.target === el('confirm-modal-backdrop')) closeConfirmModal(false);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !el('confirm-modal-backdrop').classList.contains('hidden')) {
        closeConfirmModal(false);
      }
    });

    // Collapsible Left Sidebar (Desktop icons-only collapse + Mobile slide-over drawer)
    el('sidebar-collapse-btn').addEventListener('click', () => {
      el('admin-sidebar').classList.toggle('sidebar-collapsed');
    });
    el('mobile-sidebar-btn').addEventListener('click', () => setMobileSidebarOpen(true));
    el('sidebar-mobile-close-btn').addEventListener('click', () => setMobileSidebarOpen(false));
    el('sidebar-mobile-backdrop').addEventListener('click', () => setMobileSidebarOpen(false));

    // Multi-viewport Tab Switching (Left Sidebar + Mobile Bottom Nav)
    document.querySelectorAll('.nav-tab, .bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        if (target) switchTab(target);
      });
    });

    // Support Inbox Filters
    el('ticket-search').addEventListener('input', () => void loadTickets());
    el('ticket-status-filter').addEventListener('change', () => void loadTickets());
    el('ticket-priority-pills').querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.ticketPriorityFilter = pill.getAttribute('data-priority') || 'ALL';
        syncPillGroup('ticket-priority-pills', 'data-priority', state.ticketPriorityFilter);
        void loadTickets();
      });
    });

    // Shops Filters & Quick Actions + Assisted Manual Shop Onboarding
    const ONBOARD_PLAN_PRESETS = {
      ANNUAL: { days: 365, base: 5999, status: 'ACTIVE' },
      SEMI_ANNUAL: { days: 180, base: 3499, status: 'ACTIVE' },
      MONTHLY: { days: 30, base: 699, status: 'ACTIVE' },
      TRIAL: { days: 30, base: 0, status: 'TRIAL' },
      CUSTOM: { days: 365, base: 4999, status: 'ACTIVE' },
    };

    function updateOnboardTotalPreview() {
      const baseRaw = Number.parseFloat(el('ob-base-amount').value || '0');
      const base = Number.isNaN(baseRaw) || baseRaw < 0 ? 0 : baseRaw;
      const gstOn = el('ob-gst-check').checked && base > 0;
      const gst = gstOn ? Math.round(base * 18) / 100 : 0;
      const total = Math.round((base + gst) * 100) / 100;
      el('ob-total-preview').textContent = gstOn
        ? `TOTAL COLLECTED: ${formatInr(total)} (incl. ${formatInr(gst)} GST)`
        : `TOTAL COLLECTED: ${formatInr(total)} (No GST)`;
    }

    function renderOnboardedCredentialsCard(res) {
      const card = el('onboard-credentials-card');
      clearChildren(card);

      const top = makeEl('div', 'space-between wrap-gap');
      const left = makeEl('div');
      const badges = makeEl('div', 'inline-badges');
      badges.appendChild(makeEl('span', 'badge badge-emerald', 'SHOP ONBOARDED & ACTIVE'));
      badges.appendChild(makeEl('span', 'mono-label text-cyan', `#SHP-${res.shop_id}`));
      left.appendChild(badges);
      left.appendChild(makeEl('h2', 'inspector-title mt-1', `${res.shop_name} — Share Owner Login Credentials`));
      left.appendChild(
        makeEl(
          'p',
          'text-muted text-sm mt-1',
          'Save or share this temporary password now. For security, passwords are stored bcrypt-hashed and cannot be viewed again.'
        )
      );
      top.appendChild(left);

      const dismissBtn = makeEl('button', 'btn-outline-xs', 'Dismiss');
      dismissBtn.type = 'button';
      dismissBtn.addEventListener('click', () => card.classList.add('hidden'));
      top.appendChild(dismissBtn);
      card.appendChild(top);

      const grid = makeEl('div', 'meta-grid-4 mt-3');
      grid.appendChild(buildMetaBox('PORTAL LOGIN URL', res.login_url || 'https://nockbill.com/login', 'text-emerald'));
      grid.appendChild(buildMetaBox('OWNER LOGIN EMAIL', res.login_email, 'text-cyan'));
      grid.appendChild(buildMetaBox('OWNER MOBILE / USERNAME', `+91 ${res.login_phone} • ${res.username}`, ''));
      grid.appendChild(buildMetaBox('TEMPORARY PASSWORD', res.temporary_password, 'text-danger'));
      grid.appendChild(buildMetaBox('SUBSCRIPTION PLAN', `${res.plan_name} (${res.subscription_status})`, 'text-emerald'));
      grid.appendChild(buildMetaBox('VALID UNTIL', formatShortDate(res.subscription_expires_at), 'text-cyan'));
      grid.appendChild(buildMetaBox('PAYMENT COLLECTED', `${formatInr(res.total_amount)} via ${res.payment_mode}`, 'text-emerald'));
      grid.appendChild(buildMetaBox('RECEIPT / UTR REF', res.payment_ref || '-', ''));
      card.appendChild(grid);

      const actions = makeEl('div', 'action-row mt-3');
      const copyBtn = makeEl('button', 'btn-solid-emerald-sm', 'Copy Credentials Message');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        if (navigator.clipboard && res.share_message) {
          try {
            await navigator.clipboard.writeText(res.share_message);
            copyBtn.textContent = 'Copied to Clipboard!';
            window.setTimeout(() => {
              copyBtn.textContent = 'Copy Credentials Message';
            }, 2500);
          } catch {
            copyBtn.textContent = 'Copy blocked by browser';
          }
        }
      });
      actions.appendChild(copyBtn);

      if (isSafeHref(res.whatsapp_share_url)) {
        const waLink = makeEl('a', 'btn-emerald-sm', 'Share Credentials on WhatsApp');
        waLink.href = res.whatsapp_share_url;
        waLink.target = '_blank';
        waLink.rel = 'noopener noreferrer';
        actions.appendChild(waLink);
      }
      if (isSafeHref(res.mailto_share_url)) {
        const mailLink = makeEl('a', 'btn-outline-sm', 'Send via Email');
        mailLink.href = res.mailto_share_url;
        actions.appendChild(mailLink);
      }
      card.appendChild(actions);
      card.classList.remove('hidden');
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    el('open-onboard-shop-btn').addEventListener('click', () => {
      el('onboard-shop-card').classList.toggle('hidden');
      updateOnboardTotalPreview();
    });
    el('close-onboard-shop-btn').addEventListener('click', () => {
      el('onboard-shop-card').classList.add('hidden');
    });
    el('ob-gen-pw-btn').addEventListener('click', () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
      const arr = new Uint32Array(9);
      window.crypto.getRandomValues(arr);
      let out = 'Nb@';
      for (let i = 0; i < arr.length; i += 1) {
        out += chars[arr[i] % chars.length];
      }
      el('ob-password').value = out;
    });
    el('ob-plan-key').addEventListener('change', () => {
      const preset = ONBOARD_PLAN_PRESETS[el('ob-plan-key').value] || ONBOARD_PLAN_PRESETS.ANNUAL;
      el('ob-duration-days').value = String(preset.days);
      el('ob-base-amount').value = String(preset.base);
      el('ob-sub-status').value = preset.status;
      updateOnboardTotalPreview();
    });
    el('ob-base-amount').addEventListener('input', updateOnboardTotalPreview);
    el('ob-gst-check').addEventListener('change', updateOnboardTotalPreview);
    sanitizeDigitsInput(el('ob-totp'));

    el('onboard-shop-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fb = el('ob-feedback');
      const btn = el('ob-submit-btn');
      btn.disabled = true;
      fb.textContent = 'Verifying MFA & provisioning shop account...';
      try {
        const durVal = Number.parseInt(el('ob-duration-days').value || '365', 10);
        const baseVal = Number.parseFloat(el('ob-base-amount').value || '0');
        const res = await apiRequest('/shops/onboard', {
          method: 'POST',
          body: JSON.stringify({
            shop_name: el('ob-shop-name').value.trim(),
            proprietor_name: el('ob-owner-name').value.trim(),
            phone: el('ob-phone').value.trim(),
            email: el('ob-email').value.trim(),
            address_line1: el('ob-address').value.trim() || null,
            city: el('ob-city').value.trim() || null,
            state: el('ob-state').value.trim() || null,
            pincode: el('ob-pincode').value.trim() || null,
            gstin: el('ob-gstin').value.trim() || null,
            fertilizer_license_no: el('ob-fert-lic').value.trim() || null,
            pesticide_license_no: el('ob-pest-lic').value.trim() || null,
            seed_license_no: el('ob-seed-lic').value.trim() || null,
            upi_id: el('ob-upi').value.trim() || null,
            invoice_prefix: el('ob-prefix').value.trim() || 'INV',
            owner_username: el('ob-username').value.trim() || null,
            owner_password: el('ob-password').value.trim() || null,
            plan_key: el('ob-plan-key').value,
            subscription_status: el('ob-sub-status').value,
            duration_days: Number.isNaN(durVal) ? 365 : durVal,
            base_amount: Number.isNaN(baseVal) ? 0 : baseVal,
            gst_applicable: Boolean(el('ob-gst-check').checked),
            payment_mode: el('ob-pay-mode').value,
            payment_ref: el('ob-pay-ref').value.trim() || null,
            reason: el('ob-reason').value.trim(),
            totp_code: el('ob-totp').value.trim() || null,
          }),
        });
        el('onboard-shop-form').reset();
        el('ob-prefix').value = 'INV';
        el('ob-duration-days').value = '365';
        el('ob-base-amount').value = '5999';
        el('ob-gst-check').checked = true;
        el('ob-reason').value = 'Assisted field onboarding with verified offline payment';
        updateOnboardTotalPreview();
        el('onboard-shop-card').classList.add('hidden');
        fb.textContent = '';
        renderOnboardedCredentialsCard(res);
        state.selectedShopId = res.shop_id;
        await refreshAll();
      } catch (err) {
        fb.textContent = err.message || 'Shop onboarding failed.';
      } finally {
        btn.disabled = false;
      }
    });

    el('shop-search').addEventListener('input', () => void loadShops());
    el('shop-plan-pills').querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.shopPlanFilter = pill.getAttribute('data-shop-filter') || 'ALL';
        syncPillGroup('shop-plan-pills', 'data-shop-filter', state.shopPlanFilter);
        renderShopsList();
      });
    });
    el('quick-activate-shop-btn').addEventListener('click', () => {
      el('sub-status-select').value = 'ACTIVE';
      el('sub-reason-input').value = 'Owner verified active subscription';
      el('sub-totp-input').focus();
    });
    el('quick-suspend-shop-btn').addEventListener('click', () => {
      el('sub-status-select').value = 'SUSPENDED';
      el('sub-reason-input').value = 'Owner administrative hold';
      el('sub-totp-input').focus();
    });

    el('subscription-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedShopId) return;
      const fb = el('sub-feedback');
      fb.textContent = 'Applying step-up verified plan change...';
      try {
        const expiryVal = el('sub-expiry-input').value.trim();
        const res = await apiRequest(`/shops/${state.selectedShopId}/subscription`, {
          method: 'PATCH',
          body: JSON.stringify({
            subscription_status: el('sub-status-select').value,
            subscription_expires_at: expiryVal ? `${expiryVal}T23:59:59` : null,
            reason: el('sub-reason-input').value.trim(),
            totp_code: el('sub-totp-input').value.trim() || null,
          }),
        });
        fb.textContent = `Updated ${res.shop_name} to ${res.subscription_status}.`;
        el('sub-reason-input').value = '';
        el('sub-totp-input').value = '';
        await refreshAll();
      } catch (err) {
        fb.textContent = err.message || 'Subscription update failed.';
      }
    });

    // Master Product DB Filters & Spec Form
    el('product-search').addEventListener('input', () => void loadProducts());
    el('product-filter-pills').querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.productCatFilter = pill.getAttribute('data-prod-cat') || 'ALL';
        state.productStatusFilter = pill.getAttribute('data-prod-status') || 'ALL';
        el('product-filter-pills').querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        void loadProducts();
      });
    });

    el('product-spec-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedProductId) return;
      const fb = el('prod-feedback');
      fb.textContent = 'Syncing standardized catalog spec...';
      try {
        const res = await apiRequest(`/products/${state.selectedProductId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            hsn_code: el('prod-edit-hsn').value.trim(),
            gst_rate: Number.parseFloat(el('prod-edit-gst').value),
            category: el('prod-edit-category').value.trim(),
            sync_matching: el('prod-sync-matching').checked,
            reason: 'Owner Master Catalog HSN/GST approval',
          }),
        });
        fb.textContent = `Synced ${res.product_name} across ${res.updated_count} record(s).`;
        await refreshAll();
      } catch (err) {
        fb.textContent = err.message || 'Failed to update product spec.';
      }
    });

    // Security Audit Filters & Policy Drawer
    el('audit-search').addEventListener('input', () => renderAuditList());
    el('audit-filter-pills').querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.auditFilter = pill.getAttribute('data-audit-filter') || 'ALL';
        syncPillGroup('audit-filter-pills', 'data-audit-filter', state.auditFilter);
        renderAuditList();
      });
    });
    el('open-rules-drawer-btn').addEventListener('click', () => setDrawerOpen(true));
    el('close-rules-drawer-btn').addEventListener('click', () => setDrawerOpen(false));
    el('rules-drawer-backdrop').addEventListener('click', () => setDrawerOpen(false));
    portalViews.wireExtendedEvents();
    portalOps.wireOpsEvents();
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        setDrawerOpen(false);
        el('impersonate-backdrop').classList.add('hidden');
        el('impersonate-drawer').classList.add('hidden');
        el('more-sheet-backdrop').classList.add('hidden');
        el('more-sheet').classList.add('hidden');
      }
    });
  }

  wireEvents();
  void checkSession();
})();
