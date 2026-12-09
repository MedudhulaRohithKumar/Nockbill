(() => {
  'use strict';

  const state = {
    tickets: [],
    shops: [],
    selectedTicketId: null,
    selectedShopId: null,
    activeTab: 'tickets',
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

  function statusPillClass(st) {
    const upper = String(st || '').toUpperCase();
    if (upper === 'RESOLVED' || upper === 'ACTIVE' || upper === 'LOW') return 'pill pill-green';
    if (upper === 'URGENT' || upper === 'SUSPENDED' || upper === 'EXPIRED') return 'pill pill-rose';
    if (upper === 'HIGH' || upper === 'IN_PROGRESS' || upper === 'PENDING' || upper === 'TRIAL') {
      return 'pill pill-amber';
    }
    return 'pill pill-sky';
  }

  function formatInr(val) {
    return `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN');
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

  function showLogin() {
    el('login-screen').classList.remove('hidden');
    el('portal-screen').classList.add('hidden');
  }

  function showPortal(me) {
    el('login-screen').classList.add('hidden');
    el('portal-screen').classList.remove('hidden');
    el('owner-identity-pill').textContent = `${me.name || me.email} • ${me.totp_required ? 'MFA Active' : 'Dev Mode'}`;
  }

  async function loadOverview() {
    const data = await apiRequest('/overview');
    const strip = el('kpi-strip');
    clearChildren(strip);
    const items = [
      ['Total Shops', data.total_shops],
      ['Active Plans', data.active_shops],
      ['Open Tickets', data.open_tickets],
      ['Unread by Owner', data.unread_tickets],
      ['Urgent / High', data.urgent_tickets],
      ['Platform GMV', formatInr(data.total_platform_gmv)],
    ];
    for (const [label, val] of items) {
      const card = makeEl('div', 'kpi-card');
      card.appendChild(makeEl('span', 'kpi-label', label));
      card.appendChild(makeEl('span', 'kpi-value', val));
      strip.appendChild(card);
    }
  }

  async function loadTickets() {
    const params = new URLSearchParams();
    const search = el('ticket-search').value.trim();
    const status = el('ticket-status-filter').value;
    const priority = el('ticket-priority-filter').value;
    if (search) params.set('search', search);
    if (status && status !== 'ALL') params.set('status', status);
    if (priority && priority !== 'ALL') params.set('priority', priority);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiRequest(`/tickets${qs}`);
    state.tickets = data.tickets || [];
    renderTicketList();
    if (state.tickets.length > 0) {
      const targetId = state.tickets.some((t) => t.id === state.selectedTicketId)
        ? state.selectedTicketId
        : state.tickets[0].id;
      await selectTicket(targetId);
    } else {
      const detail = el('ticket-detail');
      clearChildren(detail);
      detail.appendChild(makeEl('p', 'muted', 'No tickets match the current filter.'));
    }
  }

  function renderTicketList() {
    const container = el('ticket-list');
    clearChildren(container);
    if (state.tickets.length === 0) {
      container.appendChild(makeEl('p', 'muted', 'No customer support tickets yet.'));
      return;
    }
    for (const t of state.tickets) {
      const row = makeEl('button', `ticket-row${t.id === state.selectedTicketId ? ' selected' : ''}`);
      row.type = 'button';
      row.addEventListener('click', () => void selectTicket(t.id));

      const head = makeEl('div', 'row-head');
      head.appendChild(makeEl('strong', '', `${t.ticket_number} • ${t.shop_name}`));
      const badges = makeEl('div', 'row-head');
      if (t.unread_by_admin) badges.appendChild(makeEl('span', 'pill pill-rose', 'NEW'));
      badges.appendChild(makeEl('span', statusPillClass(t.priority), t.priority));
      badges.appendChild(makeEl('span', statusPillClass(t.status), t.status));
      head.appendChild(badges);
      row.appendChild(head);

      row.appendChild(makeEl('div', '', t.subject));
      row.appendChild(
        makeEl(
          'div',
          'muted',
          `${t.requester_name} • ${t.requester_phone || 'No phone'} • ${formatDate(t.last_message_at)}`
        )
      );
      container.appendChild(row);
    }
  }

  async function selectTicket(ticketId) {
    state.selectedTicketId = ticketId;
    const t = await apiRequest(`/tickets/${ticketId}`);
    renderTicketList();
    renderTicketDetail(t);
  }

  function renderTicketDetail(t) {
    const container = el('ticket-detail');
    clearChildren(container);

    const top = makeEl('div', 'row-head');
    const titleWrap = makeEl('div');
    titleWrap.appendChild(makeEl('h2', '', `${t.ticket_number}: ${t.subject}`));
    titleWrap.appendChild(
      makeEl(
        'p',
        'muted',
        `${t.shop_name} • Requested by ${t.requester_name} • Preferred Contact: ${t.preferred_contact}`
      )
    );
    top.appendChild(titleWrap);

    const actionWrap = makeEl('div', 'row-head');
    const statusSelect = makeEl('select');
    for (const opt of ['OPEN', 'IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'RESOLVED', 'CLOSED']) {
      const o = makeEl('option', '', opt);
      o.value = opt;
      if (t.status === opt) o.selected = true;
      statusSelect.appendChild(o);
    }
    statusSelect.addEventListener('change', async () => {
      await apiRequest(`/tickets/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusSelect.value, reason: 'Status updated in Owner Portal' }),
      });
      await refreshAll();
    });
    actionWrap.appendChild(statusSelect);
    if (t.status !== 'RESOLVED' && t.status !== 'CLOSED') {
      const resolveBtn = makeEl('button', 'btn btn-primary', 'Mark Resolved');
      resolveBtn.type = 'button';
      resolveBtn.addEventListener('click', async () => {
        await apiRequest(`/tickets/${t.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'RESOLVED', reason: 'Resolved by Platform Owner' }),
        });
        await refreshAll();
      });
      actionWrap.appendChild(resolveBtn);
    }
    top.appendChild(actionWrap);
    container.appendChild(top);

    // Direct Customer Connect Buttons (WhatsApp / Call / Email)
    const connectBar = makeEl('div', 'connect-bar');
    if (t.whatsapp_connect_url) {
      const waLink = makeEl('a', 'btn btn-connect', 'Connect on WhatsApp');
      waLink.href = t.whatsapp_connect_url;
      waLink.target = '_blank';
      waLink.rel = 'noopener noreferrer';
      connectBar.appendChild(waLink);
    }
    if (t.tel_uri) {
      const callLink = makeEl('a', 'btn btn-secondary', `Call ${t.requester_phone}`);
      callLink.href = t.tel_uri;
      connectBar.appendChild(callLink);
    }
    if (t.mailto_uri) {
      const mailLink = makeEl('a', 'btn btn-secondary', `Email ${t.requester_email}`);
      mailLink.href = t.mailto_uri;
      connectBar.appendChild(mailLink);
    }
    container.appendChild(connectBar);

    // Shop Dossier
    if (t.shop_dossier) {
      const d = t.shop_dossier;
      const dossier = makeEl('div', 'dossier-box');
      dossier.appendChild(
        makeEl(
          'strong',
          '',
          `Shop #${d.shop_id} • Plan: ${d.subscription_status || 'ACTIVE'} • Bills: ${d.bills_count} • GMV: ${formatInr(d.total_gmv)}`
        )
      );
      dossier.appendChild(
        makeEl(
          'div',
          'muted',
          `Location: ${d.city || '-'}, ${d.state || '-'} • GSTIN: ${d.gstin || '-'} • Users: ${d.users_count}`
        )
      );
      container.appendChild(dossier);
    }

    // Message Thread
    const thread = makeEl('div', 'thread-box');
    for (const m of t.messages || []) {
      const cls = m.is_internal_note
        ? 'msg-bubble internal'
        : m.sender_type === 'PLATFORM_ADMIN'
        ? 'msg-bubble admin'
        : 'msg-bubble';
      const bubble = makeEl('div', cls);
      const label = m.is_internal_note
        ? `Private Owner Note (${m.sender_name})`
        : m.sender_type === 'PLATFORM_ADMIN'
        ? `Owner Reply (${m.sender_name})`
        : `Customer (${m.sender_name})`;
      const header = makeEl('div', 'row-head');
      header.appendChild(makeEl('strong', '', label));
      header.appendChild(makeEl('span', 'muted', formatDate(m.created_at)));
      bubble.appendChild(header);
      bubble.appendChild(makeEl('div', '', m.message));
      thread.appendChild(bubble);
    }
    container.appendChild(thread);

    // Reply Form
    const form = makeEl('form', 'form-stack');
    const txt = makeEl('textarea');
    txt.rows = 3;
    txt.required = true;
    txt.placeholder = 'Write a reply to the customer shop (or check Private Internal Note below)...';
    form.appendChild(txt);

    const internalWrap = makeEl('label', 'checkbox-row');
    const internalChk = makeEl('input');
    internalChk.type = 'checkbox';
    internalWrap.appendChild(internalChk);
    internalWrap.appendChild(makeEl('span', '', 'Save as Private Internal Owner Note (hidden from customer app)'));
    form.appendChild(internalWrap);

    const sendBtn = makeEl('button', 'btn btn-primary', 'Send Response');
    sendBtn.type = 'submit';
    form.appendChild(sendBtn);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (txt.value.trim().length < 2) return;
      await apiRequest(`/tickets/${t.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          message: txt.value.trim(),
          is_internal_note: internalChk.checked,
        }),
      });
      await refreshAll();
    });
    container.appendChild(form);
  }

  async function loadShops() {
    const search = el('shop-search').value.trim();
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    const data = await apiRequest(`/shops${qs}`);
    state.shops = data.shops || [];
    const list = el('shops-list');
    clearChildren(list);
    if (state.shops.length === 0) {
      list.appendChild(makeEl('p', 'muted', 'No customer shops found.'));
      return;
    }
    for (const s of state.shops) {
      const btn = makeEl('button', `ticket-row${s.shop_id === state.selectedShopId ? ' selected' : ''}`);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        state.selectedShopId = s.shop_id;
        el('selected-shop-caption').textContent = `${s.shop_name} (#${s.shop_id}) • Current Plan: ${s.subscription_status}`;
        el('sub-status-select').value = s.subscription_status || 'ACTIVE';
        el('subscription-form').classList.remove('hidden');
        void loadShops();
      });
      const head = makeEl('div', 'row-head');
      head.appendChild(makeEl('strong', '', `${s.shop_name} (#${s.shop_id})`));
      head.appendChild(makeEl('span', statusPillClass(s.subscription_status), s.subscription_status));
      btn.appendChild(head);
      btn.appendChild(
        makeEl(
          'div',
          'muted',
          `${s.proprietor_name || 'Owner'} • ${s.phone || '-'} • Bills: ${s.bills_count} • GMV: ${formatInr(s.total_gmv)} • Open Tickets: ${s.open_tickets}`
        )
      );
      list.appendChild(btn);
    }
  }

  async function loadAuditLogs() {
    const data = await apiRequest('/audit-logs');
    const container = el('audit-list');
    clearChildren(container);
    for (const row of data.logs || []) {
      const card = makeEl('div', 'msg-bubble');
      const head = makeEl('div', 'row-head');
      head.appendChild(makeEl('strong', '', `${row.action} • ${row.target_type} ${row.target_id || ''}`));
      head.appendChild(makeEl('span', 'muted', `${row.admin_identity} • ${row.ip_address || '-'} • ${formatDate(row.created_at)}`));
      card.appendChild(head);
      if (row.reason || row.details) {
        card.appendChild(makeEl('div', 'muted', [row.reason, row.details].filter(Boolean).join(' — ')));
      }
      container.appendChild(card);
    }
  }

  async function refreshAll() {
    await Promise.all([loadOverview(), loadTickets(), loadShops(), loadAuditLogs()]);
  }

  function wireEvents() {
    el('owner-login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      el('login-error').classList.add('hidden');
      try {
        const res = await apiRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: el('owner-email').value.trim(),
            password: el('owner-password').value,
            totp_code: el('owner-totp').value.trim() || null,
          }),
        });
        showPortal(res);
        await refreshAll();
      } catch (err) {
        el('login-error').textContent = err.message || 'Authentication failed.';
        el('login-error').classList.remove('hidden');
      }
    });

    el('logout-btn').addEventListener('click', async () => {
      await apiRequest('/auth/logout', { method: 'POST' });
      showLogin();
    });

    el('refresh-all-btn').addEventListener('click', () => void refreshAll());
    el('ticket-search').addEventListener('input', () => void loadTickets());
    el('ticket-status-filter').addEventListener('change', () => void loadTickets());
    el('ticket-priority-filter').addEventListener('change', () => void loadTickets());
    el('shop-search').addEventListener('input', () => void loadShops());

    el('subscription-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedShopId) return;
      try {
        const res = await apiRequest(`/shops/${state.selectedShopId}/subscription`, {
          method: 'PATCH',
          body: JSON.stringify({
            subscription_status: el('sub-status-select').value,
            reason: el('sub-reason-input').value.trim(),
            totp_code: el('sub-totp-input').value.trim() || null,
          }),
        });
        el('sub-feedback').textContent = `Updated ${res.shop_name} to ${res.subscription_status}.`;
        el('sub-reason-input').value = '';
        el('sub-totp-input').value = '';
        await refreshAll();
      } catch (err) {
        el('sub-feedback').textContent = err.message || 'Subscription update failed.';
      }
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        state.activeTab = target;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        ['tickets', 'shops', 'audit'].forEach((name) => {
          el(`tab-${name}`).classList.toggle('hidden', name !== target);
        });
      });
    });
  }

  wireEvents();
  void checkSession();
})();
