(() => {
  'use strict';

  const PERM_LABELS = {
    tickets: 'Support Inbox',
    shops: 'Shops & Plans',
    revenue: 'Revenue & Dunning / Leads',
    onboarding: 'Onboarding & Health',
    products: 'Master Product DB',
    team: 'Team & RBAC',
    webhooks: 'Webhooks & API Inspector',
    broadcasts: 'In-App Broadcasts',
    lifecycle: 'Bulk Data & Lifecycle',
    audit: 'Security Audit Log',
    whatsapp: 'WhatsApp Cloud Gateway',
  };

  function createSvgEl(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function createPortalViews(ctx) {
    const {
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
      hasPermission,
      openConfirmModal,
      getCurrentActor,
      refreshAll,
    } = ctx;

    const viewState = {
      revenueData: null,
      revenueStage: 'ALL',
      onboardingData: null,
      selectedHealthShopId: null,
      teamData: null,
      selectedTeamUserId: null,
    };

    /* ==================== REVENUE, DUNNING & ABANDONED CHECKOUT LEADS ==================== */
    async function loadRevenue() {
      if (!hasPermission('revenue')) return;
      const params = new URLSearchParams();
      const q = el('revenue-search').value.trim();
      if (q) params.set('search', q);
      if (viewState.revenueStage && viewState.revenueStage !== 'ALL') {
        params.set('stage', viewState.revenueStage);
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/revenue/summary${qs}`);
      viewState.revenueData = data;
      renderRevenueKpis(data.kpis || {});
      renderDunningQueue(data.dunning_queue || []);
      renderPromos(data.promos || []);
      renderGstReconciliation(data.kpis || {}, data.gateway_breakdown || []);
    }

    function renderRevenueKpis(kpis) {
      const strip = el('revenue-kpi-strip');
      clearChildren(strip);
      strip.appendChild(
        buildKpiTile('Monthly Revenue (30D)', formatCompactInr(kpis.mrr), `${kpis.captured_payments_count ?? 0} captured`, 'text-emerald')
      );
      strip.appendChild(
        buildKpiTile(
          'Drop-Offs & Dunning',
          kpis.dunning_at_risk_count ?? 0,
          `${kpis.abandoned_checkout_count ?? 0} exited • ${formatCompactInr(kpis.dunning_at_risk_amount)} at risk`,
          (kpis.dunning_at_risk_count ?? 0) > 0 ? 'text-danger' : 'text-emerald'
        )
      );
      strip.appendChild(
        buildKpiTile('Active Promos', kpis.active_promos_count ?? 0, `${kpis.total_promo_redemptions ?? 0} redemptions`, 'text-cyan')
      );
      strip.appendChild(
        buildKpiTile('GST Collected (18%)', formatCompactInr(kpis.gst_collected_18), 'HSN 998314 • Live', 'text-emerald')
      );
    }

    function buildLeadFollowupForm(item) {
      const form = makeEl('form', 'followup-inline-form');
      const staffEmailDefault = item.assigned_staff_email || getCurrentActor()?.email || '';

      const stWrap = makeEl('div', 'field-group');
      const stLabel = makeEl('label', 'field-label', 'FOLLOW-UP STATUS');
      stLabel.htmlFor = `lead-st-${item.lead_id}`;
      const stSel = makeEl('select', 'select-input compact');
      stSel.id = stLabel.htmlFor;
      for (const opt of ['NEW', 'CONTACTED', 'CALLBACK_SCHEDULED', 'CONVERTED', 'LOST']) {
        const o = makeEl('option', '', opt.replaceAll('_', ' '));
        o.value = opt;
        if (item.followup_status === opt) o.selected = true;
        stSel.appendChild(o);
      }
      stWrap.appendChild(stLabel);
      stWrap.appendChild(stSel);
      form.appendChild(stWrap);

      const asgWrap = makeEl('div', 'field-group');
      const asgLabel = makeEl('label', 'field-label', 'ASSIGNED STAFF');
      asgLabel.htmlFor = `lead-asg-${item.lead_id}`;
      const asgIn = makeEl('input', 'text-input compact');
      asgIn.id = asgLabel.htmlFor;
      asgIn.type = 'text';
      asgIn.value = staffEmailDefault;
      asgIn.placeholder = 'staff@nockbill.com';
      asgWrap.appendChild(asgLabel);
      asgWrap.appendChild(asgIn);
      form.appendChild(asgWrap);

      const noteWrap = makeEl('div', 'field-group');
      const noteLabel = makeEl('label', 'field-label', 'SALES FOLLOW-UP NOTE');
      noteLabel.htmlFor = `lead-note-${item.lead_id}`;
      const noteIn = makeEl('input', 'text-input compact');
      noteIn.id = noteLabel.htmlFor;
      noteIn.type = 'text';
      noteIn.value = item.followup_notes || '';
      noteIn.placeholder = 'e.g., Called owner, asked for UPI link tomorrow';
      noteWrap.appendChild(noteLabel);
      noteWrap.appendChild(noteIn);
      form.appendChild(noteWrap);

      const btnWrap = makeEl('div', 'field-group');
      btnWrap.appendChild(makeEl('span', 'field-label', 'SAVE FOLLOW-UP'));
      const saveBtn = makeEl('button', 'btn-emerald-sm', 'Save Follow-Up');
      saveBtn.type = 'submit';
      btnWrap.appendChild(saveBtn);
      form.appendChild(btnWrap);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        saveBtn.disabled = true;
        try {
          await apiRequest(`/revenue/leads/${item.lead_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              followup_status: stSel.value,
              assigned_staff_email: asgIn.value.trim(),
              followup_notes: noteIn.value.trim(),
            }),
          });
          await loadRevenue();
        } finally {
          saveBtn.disabled = false;
        }
      });
      return form;
    }

    function renderDunningQueue(items) {
      const list = el('dunning-queue-list');
      clearChildren(list);
      const openCount = items.filter((i) => i.stage !== 'CONVERTED').length;
      el('dunning-count-badge').textContent = `${openCount} OPEN / ${items.length} TOTAL`;

      if (items.length === 0) {
        const empty = makeEl('div', 'empty-state');
        empty.appendChild(
          makeEl(
            'p',
            'text-muted',
            'No payment drop-offs or failed renewals yet. When any user visits the payment page and exits without completing payment, their full contact details will appear here automatically.'
          )
        );
        list.appendChild(empty);
        return;
      }

      for (const item of items) {
        let stateCls = 'exited';
        if (item.stage === 'PAYMENT_FAILED') stateCls = 'failed';
        else if (item.stage === 'CONVERTED') stateCls = 'converted';

        const card = makeEl('div', `dunning-card ${stateCls}`);
        const top = makeEl('div', 'space-between wrap-gap');
        const idRow = makeEl('div', 'inline-badges');
        idRow.appendChild(makeEl('span', 'mono-label text-emerald', item.lead_id ? `#LEAD-${item.lead_id}` : `#SHP-${item.shop_id}`));
        idRow.appendChild(makeEl('span', badgeClass(item.stage === 'CONVERTED' ? 'ACTIVE' : item.stage === 'PAYMENT_FAILED' ? 'URGENT' : 'HIGH'), item.stage.replaceAll('_', ' ')));
        if (item.followup_status) {
          idRow.appendChild(makeEl('span', badgeClass(item.followup_status === 'CONVERTED' ? 'ACTIVE' : 'CYAN'), item.followup_status.replaceAll('_', ' ')));
        }
        top.appendChild(idRow);
        top.appendChild(makeEl('span', 'mono-label text-cyan', item.plan_amount > 0 ? formatInr(item.plan_amount) : item.subscription_status));
        card.appendChild(top);

        const titleRow = makeEl('div', 'space-between wrap-gap');
        const titleLeft = makeEl('div');
        titleLeft.appendChild(makeEl('div', 'row-title', `${item.shop_name} • ${item.contact_name}`));
        titleLeft.appendChild(
          makeEl(
            'div',
            'mono-code text-muted mt-1',
            `${item.plan_name} • ${item.phone || 'No phone'} • ${item.email || 'No email'} • ${item.city || '-'}`
          )
        );
        titleRow.appendChild(titleLeft);
        titleRow.appendChild(makeEl('span', 'mono-code text-outline', formatDate(item.updated_at)));
        card.appendChild(titleRow);

        card.appendChild(makeEl('p', 'text-sm text-muted', `Reason: ${item.exit_reason}`));

        // Direct Outreach & Grace Extension Controls
        const actionBar = makeEl('div', 'action-row');
        if (isSafeHref(item.whatsapp_url, ['https://wa.me/'])) {
          const wa = makeEl('a', 'btn-emerald-sm', 'Send WhatsApp Retry');
          wa.href = item.whatsapp_url;
          wa.target = '_blank';
          wa.rel = 'noopener noreferrer';
          actionBar.appendChild(wa);
        }
        if (isSafeHref(item.tel_uri, ['tel:'])) {
          const call = makeEl('a', 'btn-outline-sm', `Call ${item.phone || ''}`.trim());
          call.href = item.tel_uri;
          actionBar.appendChild(call);
        }
        if (isSafeHref(item.mailto_uri, ['mailto:'])) {
          const mail = makeEl('a', 'btn-outline-sm', 'Email');
          mail.href = item.mailto_uri;
          actionBar.appendChild(mail);
        }
        const graceBtn = makeEl('button', 'btn-outline-sm', 'Extend Grace (+7d)');
        graceBtn.type = 'button';
        graceBtn.addEventListener('click', async () => {
          graceBtn.disabled = true;
          try {
            await apiRequest(`/revenue/shops/${item.shop_id}/extend-grace`, {
              method: 'POST',
              body: JSON.stringify({ days: 7, reason: 'Owner/Staff dunning grace extension' }),
            });
            await refreshAll();
          } finally {
            graceBtn.disabled = false;
          }
        });
        actionBar.appendChild(graceBtn);
        card.appendChild(actionBar);

        if (item.lead_id) {
          card.appendChild(buildLeadFollowupForm(item));
        }
        list.appendChild(card);
      }
    }

    function renderPromos(promos) {
      const list = el('promo-list');
      clearChildren(list);
      if (promos.length === 0) {
        list.appendChild(makeEl('p', 'text-muted text-sm', 'No promo codes created yet. Click "+ Create Promo" to add a real campaign code.'));
        return;
      }
      for (const p of promos) {
        const row = makeEl('div', 'kv-row');
        const left = makeEl('div');
        const line1 = makeEl('div', 'inline-badges');
        line1.appendChild(makeEl('span', 'mono-label text-emerald', p.code));
        line1.appendChild(
          makeEl('span', 'badge badge-cyan', p.discount_type === 'PERCENT' ? `${p.discount_value}% OFF` : `₹${p.discount_value} OFF`)
        );
        line1.appendChild(makeEl('span', badgeClass(p.is_active ? 'ACTIVE' : 'SUSPENDED'), p.is_active ? 'ACTIVE' : 'PAUSED'));
        left.appendChild(line1);
        left.appendChild(
          makeEl(
            'div',
            'mono-code text-muted mt-1',
            `${p.redemptions_count} redemptions${p.max_redemptions ? ` / ${p.max_redemptions}` : ''} • ${formatInr(p.attributed_revenue)} rev`
          )
        );
        row.appendChild(left);

        const toggleBtn = makeEl('button', 'btn-outline-xs', p.is_active ? 'Pause' : 'Activate');
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', async () => {
          await apiRequest(`/revenue/promos/${p.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: !p.is_active }),
          });
          await loadRevenue();
        });
        row.appendChild(toggleBtn);
        list.appendChild(row);
      }
    }

    function renderGstReconciliation(kpis, gateways) {
      const container = el('gst-reconciliation-rows');
      clearChildren(container);
      const rows = [
        ['Gross Subscription Receipts', formatInr(kpis.gross_collected), 'text-emerald'],
        ['Taxable Subscription Value', formatInr(kpis.base_collected), ''],
        ['Subscription GST Collected (18%)', formatInr(kpis.gst_collected_18), 'text-cyan'],
      ];
      for (const gw of gateways) {
        rows.push([`${gw.gateway} Settlements`, formatInr(gw.amount), '']);
      }
      for (const [k, v, cls] of rows) {
        const row = makeEl('div', 'kv-row');
        row.appendChild(makeEl('span', 'text-muted', k));
        row.appendChild(makeEl('span', `mono-label ${cls}`.trim(), v));
        container.appendChild(row);
      }
    }

    /* ==================== ONBOARDING FUNNEL & SHOP HEALTH ==================== */
    async function loadOnboarding() {
      if (!hasPermission('onboarding')) return;
      const data = await apiRequest('/onboarding/health');
      viewState.onboardingData = data;
      renderOnboardingKpis(data.kpis || {});
      renderOnboardingFunnel(data.funnel || [], data.kpis?.activation_rate_pct ?? 0);
      renderHealthAlerts(data.shops_health || []);
    }

    function renderOnboardingKpis(kpis) {
      const strip = el('onboarding-kpi-strip');
      clearChildren(strip);
      const deltaPrefix = Number(kpis.signups_delta_pct || 0) >= 0 ? '+' : '';
      strip.appendChild(
        buildKpiTile('New Signups (30D)', kpis.new_signups_30d ?? 0, `${deltaPrefix}${kpis.signups_delta_pct ?? 0}% vs prior 30d`, 'text-emerald')
      );
      strip.appendChild(buildKpiTile('Activation Rate', `${kpis.activation_rate_pct ?? 0}%`, 'Issued ≥1 POS bill', 'text-cyan'));
      strip.appendChild(
        buildKpiTile(
          'At-Risk Shops',
          kpis.at_risk_count ?? 0,
          'Health score < 60',
          (kpis.at_risk_count ?? 0) > 0 ? 'text-danger' : 'text-emerald'
        )
      );
      strip.appendChild(
        buildKpiTile('Support Views (15m)', kpis.active_support_sessions ?? 0, 'Audited read-only', 'text-emerald')
      );
    }

    function renderOnboardingFunnel(stages, overallPct) {
      el('funnel-overall-badge').textContent = `${overallPct}% OVERALL CONVERSION`;
      const grid = el('onboarding-funnel-grid');
      clearChildren(grid);
      for (const st of stages) {
        const card = makeEl('div', 'funnel-stage-card');
        const head = makeEl('div', 'space-between');
        head.appendChild(makeEl('span', 'mono-code text-outline', st.step));
        head.appendChild(
          makeEl(
            'span',
            `mono-code ${st.drop_pct < 0 ? 'text-danger' : 'text-emerald'}`,
            st.drop_pct < 0 ? `${st.drop_pct}% drop` : `${st.pct}%`
          )
        );
        card.appendChild(head);

        const mid = makeEl('div', 'space-between');
        mid.appendChild(makeEl('span', 'funnel-count', st.count));
        mid.appendChild(makeEl('span', 'mono-code text-cyan', `${st.pct}%`));
        card.appendChild(mid);

        const bar = makeEl('progress', 'telemetry-progress');
        bar.max = 100;
        bar.value = Math.max(2, Math.min(100, Math.round(st.pct)));
        card.appendChild(bar);
        grid.appendChild(card);
      }
    }

    function renderHealthAlerts(shops) {
      const list = el('health-alerts-list');
      clearChildren(list);
      const riskCount = shops.filter((s) => s.at_risk).length;
      el('at-risk-badge').textContent = `${riskCount} AT RISK`;

      if (shops.length === 0) {
        const empty = makeEl('div', 'empty-state');
        empty.appendChild(makeEl('p', 'text-muted', 'No shops registered yet.'));
        list.appendChild(empty);
        return;
      }

      for (const s of shops) {
        const btn = makeEl('button', `shop-dir-card${s.shop_id === viewState.selectedHealthShopId ? ' selected' : ''}`);
        btn.type = 'button';
        btn.addEventListener('click', () => selectHealthShop(s.shop_id));

        const left = makeEl('div');
        left.appendChild(makeEl('div', 'row-title', `#SHP-${s.shop_id} • ${s.shop_name}`));
        left.appendChild(makeEl('div', 'mono-code text-muted mt-1', s.risk_reason));
        btn.appendChild(left);

        const scoreBadge = s.health_score < 50 ? 'badge badge-danger' : s.health_score < 75 ? 'badge badge-amber' : 'badge badge-emerald';
        btn.appendChild(makeEl('span', scoreBadge, `${s.health_score}/100`));
        list.appendChild(btn);
      }

      if (viewState.selectedHealthShopId && shops.some((s) => s.shop_id === viewState.selectedHealthShopId)) {
        renderHealthInspector(shops.find((s) => s.shop_id === viewState.selectedHealthShopId));
      } else if (shops.length > 0) {
        selectHealthShop(shops[0].shop_id);
      }
    }

    function selectHealthShop(shopId) {
      viewState.selectedHealthShopId = shopId;
      const shops = viewState.onboardingData?.shops_health || [];
      const shop = shops.find((s) => s.shop_id === shopId);
      if (!shop) return;
      renderHealthInspector(shop);
      const cards = el('health-alerts-list').querySelectorAll('.shop-dir-card');
      cards.forEach((n, idx) => n.classList.toggle('selected', shops[idx]?.shop_id === shopId));
    }

    function build14DaySvgChart(series) {
      const maxVal = Math.max(1, ...series.map((d) => Number(d.count || 0)));
      const width = 420;
      const height = 100;
      const gap = 6;
      const barW = Math.floor((width - gap * (series.length - 1)) / Math.max(1, series.length));

      const svg = createSvgEl('svg', {
        viewBox: `0 0 ${width} ${height}`,
        class: 'volume-svg',
        role: 'img',
        'aria-label': '14-Day Daily POS Billing Volume',
      });
      series.forEach((pt, idx) => {
        const val = Number(pt.count || 0);
        const h = Math.max(4, Math.round((val / maxVal) * (height - 16)));
        const x = idx * (barW + gap);
        const y = height - h;
        const rect = createSvgEl('rect', {
          x,
          y,
          width: barW,
          height: h,
          rx: 3,
          fill: val > 0 ? '#10b981' : '#1e2e29',
        });
        const title = createSvgEl('title', {});
        title.textContent = `${pt.date}: ${val} bills`;
        rect.appendChild(title);
        svg.appendChild(rect);
      });
      return svg;
    }

    function renderHealthInspector(s) {
      const container = el('health-inspector');
      clearChildren(container);

      const card = makeEl('div', 'bento-card pad-card');
      const head = makeEl('div', 'space-between wrap-gap');
      const left = makeEl('div');
      const badges = makeEl('div', 'inline-badges');
      badges.appendChild(makeEl('span', 'mono-label text-emerald', `#SHP-${s.shop_id}`));
      badges.appendChild(makeEl('span', badgeClass(s.subscription_status), s.subscription_status));
      badges.appendChild(
        makeEl('span', s.health_score < 60 ? 'badge badge-danger' : 'badge badge-emerald', `HEALTH ${s.health_score}/100`)
      );
      left.appendChild(badges);
      left.appendChild(makeEl('h2', 'inspector-title', s.shop_name));
      left.appendChild(
        makeEl('p', 'text-muted text-sm mt-1', `Owner: ${s.proprietor_name} • ${s.city}, ${s.state} • GSTIN: ${s.gstin}`)
      );
      head.appendChild(left);

      if (isSafeHref(s.whatsapp_checkin_url, ['https://wa.me/'])) {
        const wa = makeEl('a', 'btn-emerald-sm', 'Send Check-In (WhatsApp)');
        wa.href = s.whatsapp_checkin_url;
        wa.target = '_blank';
        wa.rel = 'noopener noreferrer';
        head.appendChild(wa);
      }
      card.appendChild(head);

      const meta = makeEl('div', 'meta-grid-4 mt-3');
      const dPrefix = Number(s.bills_delta_pct || 0) >= 0 ? '+' : '';
      meta.appendChild(buildMetaCell('POS BILLS (7D)', `${s.bills_7d} (${dPrefix}${s.bills_delta_pct}%)`, s.bills_7d > 0 ? 'text-emerald' : 'text-danger'));
      meta.appendChild(buildMetaCell('POS BILLS (30D)', String(s.bills_30d), 'text-cyan'));
      meta.appendChild(buildMetaCell('LAST POS BILL', s.days_since_last_bill === null ? 'Never' : `${s.days_since_last_bill}d ago`, ''));
      meta.appendChild(buildMetaCell('ACTIVE SKUS', String(s.active_skus), ''));
      card.appendChild(meta);

      const chartBox = makeEl('div', 'chart-box mt-3');
      const cHead = makeEl('div', 'space-between');
      cHead.appendChild(makeEl('span', 'mono-eyebrow text-muted', '14-DAY DAILY POS BILLING VOLUME'));
      cHead.appendChild(makeEl('span', 'mono-code text-outline', s.risk_reason));
      chartBox.appendChild(cHead);
      chartBox.appendChild(build14DaySvgChart(s.daily_volume_14d || []));
      const axis = makeEl('div', 'space-between mono-code text-outline');
      axis.appendChild(makeEl('span', '', '14d ago'));
      axis.appendChild(makeEl('span', '', '7d ago'));
      axis.appendChild(makeEl('span', '', 'Today'));
      chartBox.appendChild(axis);
      card.appendChild(chartBox);

      const impBox = makeEl('div', 'policy-card mt-3');
      const impRow = makeEl('div', 'space-between wrap-gap');
      const impLeft = makeEl('div');
      impLeft.appendChild(makeEl('strong', '', 'Read-Only Support Impersonation'));
      impLeft.appendChild(
        makeEl('p', 'text-muted text-sm mt-1', 'Logs immutable SHOP_READONLY_VIEW entry to Security Audit Log • 15m auto-expiry.')
      );
      impRow.appendChild(impLeft);

      const viewBtn = makeEl('button', 'btn-solid-emerald-sm', 'View as Shop (Read-Only)');
      viewBtn.type = 'button';
      viewBtn.addEventListener('click', () => void openReadonlyImpersonation(s.shop_id));
      impRow.appendChild(viewBtn);
      impBox.appendChild(impRow);
      card.appendChild(impBox);

      container.appendChild(card);
    }

    async function openReadonlyImpersonation(shopId) {
      const data = await apiRequest(`/onboarding/shops/${shopId}/impersonate-readonly`, { method: 'POST' });
      el('impersonate-title').textContent = `${data.shop.shop_name} (#SHP-${data.shop.shop_id})`;
      const body = el('impersonate-body');
      clearChildren(body);

      const summary = makeEl('div', 'meta-grid-2');
      summary.appendChild(buildMetaBox('CUSTOMERS / FARMERS', String(data.shop.customer_count), 'text-emerald'));
      summary.appendChild(buildMetaBox('TOTAL KHATA DUE', formatInr(data.shop.total_khata_due), 'text-cyan'));
      summary.appendChild(buildMetaBox('STAFF ACCOUNTS', String(data.shop.staff_count), ''));
      summary.appendChild(buildMetaBox('SESSION EXPIRES', formatDate(data.expires_at), 'text-muted'));
      body.appendChild(summary);

      const salesCard = makeEl('div', 'policy-card');
      salesCard.appendChild(makeEl('span', 'mono-eyebrow text-emerald', 'RECENT POS INVOICES (READ-ONLY)'));
      const sList = makeEl('div', 'kv-list mt-2');
      if ((data.recent_sales || []).length === 0) {
        sList.appendChild(makeEl('p', 'text-muted text-sm', 'No invoices recorded yet.'));
      } else {
        for (const inv of data.recent_sales) {
          const r = makeEl('div', 'kv-row');
          r.appendChild(makeEl('span', 'mono-code', `${inv.invoice_number} • ${inv.customer_name}`));
          r.appendChild(makeEl('span', 'mono-label text-emerald', `${formatInr(inv.grand_total)} (${inv.payment_method})`));
          sList.appendChild(r);
        }
      }
      salesCard.appendChild(sList);
      body.appendChild(salesCard);

      const stockCard = makeEl('div', 'policy-card');
      stockCard.appendChild(makeEl('span', 'mono-eyebrow text-cyan', 'LOWEST STOCK SKUS (READ-ONLY)'));
      const stList = makeEl('div', 'kv-list mt-2');
      if ((data.low_stock_skus || []).length === 0) {
        stList.appendChild(makeEl('p', 'text-muted text-sm', 'No active SKUs in inventory.'));
      } else {
        for (const sku of data.low_stock_skus) {
          const r = makeEl('div', 'kv-row');
          r.appendChild(makeEl('span', '', `${sku.product_name} (${sku.category})`));
          r.appendChild(makeEl('span', 'mono-label', `${sku.current_stock} ${sku.unit}`));
          stList.appendChild(r);
        }
      }
      stockCard.appendChild(stList);
      body.appendChild(stockCard);

      el('impersonate-backdrop').classList.remove('hidden');
      el('impersonate-drawer').classList.remove('hidden');
      await loadOnboarding();
    }

    /* ==================== TEAM & RBAC MANAGEMENT ==================== */
    function renderPermCheckboxes(container, prefix, selectedPerms) {
      clearChildren(container);
      const selectedSet = new Set(selectedPerms || []);
      for (const [key, label] of Object.entries(PERM_LABELS)) {
        const wrap = makeEl('label', 'checkbox-row');
        const chk = makeEl('input');
        chk.type = 'checkbox';
        chk.value = key;
        chk.id = `${prefix}-${key}`;
        chk.checked = selectedSet.has(key);
        wrap.htmlFor = chk.id;
        wrap.appendChild(chk);
        wrap.appendChild(makeEl('span', '', label));
        container.appendChild(wrap);
      }
    }

    function readCheckedPerms(container) {
      const checked = [];
      container.querySelectorAll('input[type="checkbox"]:checked').forEach((node) => {
        checked.push(node.value);
      });
      return checked;
    }

    async function loadTeam() {
      if (!hasPermission('team')) return;
      const data = await apiRequest('/team/users');
      viewState.teamData = data;
      renderTeamKpis(data.summary || {});
      renderTeamList(data.root_owner, data.users || []);
    }

    function renderTeamKpis(summary) {
      const strip = el('team-kpi-strip');
      clearChildren(strip);
      strip.appendChild(buildKpiTile('Total Operators', summary.total_members ?? 1, 'Owner + Admins + Staff', 'text-cyan'));
      strip.appendChild(buildKpiTile('Admins', summary.admin_count ?? 1, 'Elevated access', 'text-emerald'));
      strip.appendChild(buildKpiTile('Staff Operators', summary.staff_count ?? 0, 'Scoped RBAC roles', 'text-emerald'));
      strip.appendChild(buildKpiTile('Active Accounts', summary.active_count ?? 1, 'Instant revocation', 'text-emerald'));
    }

    function renderTeamList(rootOwner, users) {
      const list = el('team-users-list');
      clearChildren(list);
      el('team-count-badge').textContent = `${users.length + 1} MEMBERS`;

      // Root Owner pinned info card
      if (rootOwner) {
        const rootCard = makeEl('div', 'shop-dir-card');
        const left = makeEl('div');
        left.appendChild(makeEl('div', 'row-title', `${rootOwner.full_name} (Root Owner)`));
        left.appendChild(makeEl('div', 'mono-code text-muted mt-1', `${rootOwner.email} • All 7 Modules`));
        rootCard.appendChild(left);
        rootCard.appendChild(makeEl('span', 'badge badge-emerald', 'ROOT OWNER'));
        list.appendChild(rootCard);
      }

      const teamQuery = (el('team-search')?.value || '').trim().toLowerCase();
      const visibleUsers = teamQuery
        ? users.filter((u) =>
            [u.full_name, u.email, u.role, ...(u.permissions || [])]
              .join(' ')
              .toLowerCase()
              .includes(teamQuery)
          )
        : users;

      if (visibleUsers.length === 0) {
        const empty = makeEl('div', 'empty-state');
        empty.appendChild(
          makeEl(
            'p',
            'text-muted',
            users.length === 0
              ? 'No delegated Admin or Staff users created yet. Click "+ Create Admin / Staff User" above.'
              : 'No team operators match your search filter.'
          )
        );
        list.appendChild(empty);
        return;
      }

      for (const u of visibleUsers) {
        const btn = makeEl('button', `shop-dir-card${u.id === viewState.selectedTeamUserId ? ' selected' : ''}`);
        btn.type = 'button';
        btn.addEventListener('click', () => selectTeamUser(u.id));

        const left = makeEl('div');
        left.appendChild(makeEl('div', 'row-title', `${u.full_name} (${u.email})`));
        left.appendChild(
          makeEl(
            'div',
            'mono-code text-muted mt-1',
            `${u.role} • ${(u.permissions || []).length} permissions • ${u.totp_enabled ? '2FA ON' : 'Password'}`
          )
        );
        btn.appendChild(left);
        btn.appendChild(makeEl('span', badgeClass(u.is_active ? 'ACTIVE' : 'SUSPENDED'), u.is_active ? u.role : 'DISABLED'));
        list.appendChild(btn);
      }

      if (viewState.selectedTeamUserId && users.some((u) => u.id === viewState.selectedTeamUserId)) {
        renderTeamInspector(users.find((u) => u.id === viewState.selectedTeamUserId));
      } else if (users.length > 0) {
        selectTeamUser(users[0].id);
      }
    }

    function selectTeamUser(userId) {
      viewState.selectedTeamUserId = userId;
      const users = viewState.teamData?.users || [];
      const u = users.find((item) => item.id === userId);
      if (!u) return;
      renderTeamInspector(u);
      const btns = el('team-users-list').querySelectorAll('button.shop-dir-card');
      btns.forEach((n, idx) => n.classList.toggle('selected', users[idx]?.id === userId));
    }

    function renderTeamInspector(u) {
      const container = el('team-user-inspector');
      clearChildren(container);

      // Edit Profile, Role, Status & Granular Permissions Card
      const editCard = makeEl('div', 'bento-card pad-card');
      const head = makeEl('div', 'space-between wrap-gap');
      const hLeft = makeEl('div');
      const badges = makeEl('div', 'inline-badges');
      badges.appendChild(makeEl('span', 'mono-label text-emerald', `#USR-${u.id}`));
      badges.appendChild(makeEl('span', badgeClass(u.is_active ? 'ACTIVE' : 'SUSPENDED'), u.is_active ? 'ACTIVE' : 'DISABLED'));
      badges.appendChild(makeEl('span', 'badge badge-cyan', u.role));
      hLeft.appendChild(badges);
      hLeft.appendChild(makeEl('h2', 'inspector-title', u.full_name));
      hLeft.appendChild(makeEl('p', 'text-muted text-sm mt-1', `${u.email} • Last login: ${formatDate(u.last_login_at)}`));
      head.appendChild(hLeft);

      const delBtn = makeEl('button', 'btn-danger-outline-sm', 'Delete User');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        const confirmed = await openConfirmModal({
          eyebrow: 'PERMANENT OPERATOR REMOVAL',
          title: `Delete ${u.full_name}?`,
          message: `Permanently delete ${u.full_name} (${u.email}) from NockBill Owner Portal? All active sessions for this user will immediately lose access.`,
          confirmLabel: 'Delete User',
          danger: true,
        });
        if (!confirmed) return;
        await apiRequest(`/team/users/${u.id}`, { method: 'DELETE' });
        viewState.selectedTeamUserId = null;
        clearChildren(container);
        await loadTeam();
      });
      head.appendChild(delBtn);
      editCard.appendChild(head);

      const editForm = makeEl('form', 'form-stack mt-3');
      const g2 = makeEl('div', 'grid-2-gap');

      const nameG = makeEl('div', 'field-group');
      const nameL = makeEl('label', 'field-label', 'FULL NAME');
      nameL.htmlFor = `edit-u-name-${u.id}`;
      const nameI = makeEl('input', 'text-input compact');
      nameI.id = nameL.htmlFor;
      nameI.type = 'text';
      nameI.required = true;
      nameI.value = u.full_name;
      nameG.appendChild(nameL);
      nameG.appendChild(nameI);
      g2.appendChild(nameG);

      const phoneG = makeEl('div', 'field-group');
      const phoneL = makeEl('label', 'field-label', 'PHONE');
      phoneL.htmlFor = `edit-u-phone-${u.id}`;
      const phoneI = makeEl('input', 'text-input compact');
      phoneI.id = phoneL.htmlFor;
      phoneI.type = 'tel';
      phoneI.value = u.phone || '';
      phoneG.appendChild(phoneL);
      phoneG.appendChild(phoneI);
      g2.appendChild(phoneG);
      editForm.appendChild(g2);

      const g2b = makeEl('div', 'grid-2-gap');
      const roleG = makeEl('div', 'field-group');
      const roleL = makeEl('label', 'field-label', 'ROLE');
      roleL.htmlFor = `edit-u-role-${u.id}`;
      const roleS = makeEl('select', 'select-input compact');
      roleS.id = roleL.htmlFor;
      for (const r of ['STAFF', 'ADMIN']) {
        const opt = makeEl('option', '', r);
        opt.value = r;
        if (u.role === r) opt.selected = true;
        roleS.appendChild(opt);
      }
      roleG.appendChild(roleL);
      roleG.appendChild(roleS);
      g2b.appendChild(roleG);

      const activeG = makeEl('div', 'field-group');
      const activeL = makeEl('label', 'field-label', 'ACCOUNT STATUS');
      activeL.htmlFor = `edit-u-active-${u.id}`;
      const activeS = makeEl('select', 'select-input compact');
      activeS.id = activeL.htmlFor;
      const optOn = makeEl('option', '', 'Active (Can Sign In)');
      optOn.value = 'true';
      const optOff = makeEl('option', '', 'Suspended / Disabled');
      optOff.value = 'false';
      activeS.appendChild(optOn);
      activeS.appendChild(optOff);
      activeS.value = u.is_active ? 'true' : 'false';
      activeG.appendChild(activeL);
      activeG.appendChild(activeS);
      g2b.appendChild(activeG);
      editForm.appendChild(g2b);

      const permWrap = makeEl('div', 'field-group');
      permWrap.appendChild(makeEl('span', 'field-label', 'MODULE PERMISSIONS'));
      const permGrid = makeEl('div', 'perms-grid');
      renderPermCheckboxes(permGrid, `edit-perm-${u.id}`, u.permissions || []);
      permWrap.appendChild(permGrid);
      editForm.appendChild(permWrap);

      const editFb = makeEl('p', 'feedback-line');
      editForm.appendChild(editFb);

      const saveBtn = makeEl('button', 'btn-emerald-cta compact-cta', 'Save User & Permissions');
      saveBtn.type = 'submit';
      editForm.appendChild(saveBtn);

      editForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        editFb.textContent = 'Saving changes...';
        try {
          await apiRequest(`/team/users/${u.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              full_name: nameI.value.trim(),
              phone: phoneI.value.trim(),
              role: roleS.value,
              is_active: activeS.value === 'true',
              permissions: readCheckedPerms(permGrid),
            }),
          });
          editFb.textContent = 'Updated operator profile & RBAC permissions.';
          await loadTeam();
        } catch (err) {
          editFb.textContent = err.message || 'Update failed.';
        }
      });
      editCard.appendChild(editForm);
      container.appendChild(editCard);

      // Reset Password & TOTP Control Card
      const pwCard = makeEl('div', 'bento-card pad-card');
      pwCard.appendChild(makeEl('span', 'mono-eyebrow text-cyan', 'RESET PASSWORD & 2FA CONTROLS'));
      const pwForm = makeEl('form', 'form-stack mt-3');
      const pwGrid = makeEl('div', 'grid-2-gap');

      const npG = makeEl('div', 'field-group');
      const npL = makeEl('label', 'field-label', 'NEW PASSWORD (MIN 8 CHARS)');
      npL.htmlFor = `reset-pw-${u.id}`;
      const npI = makeEl('input', 'text-input compact');
      npI.id = npL.htmlFor;
      npI.type = 'password';
      npI.required = true;
      npI.minLength = 8;
      npI.placeholder = 'Enter new strong password';
      npG.appendChild(npL);
      npG.appendChild(npI);
      pwGrid.appendChild(npG);

      const totpG = makeEl('div', 'field-group');
      const totpL = makeEl('label', 'field-label', '2FA / TOTP ACTION');
      totpL.htmlFor = `reset-totp-${u.id}`;
      const totpS = makeEl('select', 'select-input compact');
      totpS.id = totpL.htmlFor;
      for (const [val, lbl] of [
        ['KEEP', 'Keep Current 2FA'],
        ['REGENERATE', 'Generate New 2FA Secret'],
        ['DISABLE', 'Disable 2FA (Password Only)'],
      ]) {
        const o = makeEl('option', '', lbl);
        o.value = val;
        totpS.appendChild(o);
      }
      totpG.appendChild(totpL);
      totpG.appendChild(totpS);
      pwGrid.appendChild(totpG);
      pwForm.appendChild(pwGrid);

      const pwFb = makeEl('p', 'feedback-line');
      pwForm.appendChild(pwFb);
      const pwBtn = makeEl('button', 'btn-outline-sm', 'Reset Password Now');
      pwBtn.type = 'submit';
      pwForm.appendChild(pwBtn);

      pwForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        pwFb.textContent = 'Resetting password...';
        try {
          const res = await apiRequest(`/team/users/${u.id}/reset-password`, {
            method: 'POST',
            body: JSON.stringify({
              new_password: npI.value,
              totp_action: totpS.value,
            }),
          });
          npI.value = '';
          pwFb.textContent = res.totp_secret
            ? `Password reset! New 2FA Base32 Secret (save now): ${res.totp_secret}`
            : `Password reset successfully for ${res.email}.`;
          await loadTeam();
        } catch (err) {
          pwFb.textContent = err.message || 'Password reset failed.';
        }
      });
      pwCard.appendChild(pwForm);
      container.appendChild(pwCard);
    }

    function wireExtendedEvents() {
      // Revenue filters, promos, manual payment, CSV export
      el('revenue-search').addEventListener('input', () => void loadRevenue());
      el('revenue-stage-pills').querySelectorAll('.filter-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
          viewState.revenueStage = pill.getAttribute('data-rev-stage') || 'ALL';
          syncPillGroup('revenue-stage-pills', 'data-rev-stage', viewState.revenueStage);
          void loadRevenue();
        });
      });
      el('export-gstr1-btn').addEventListener('click', () => {
        window.location.assign('/admin-api/revenue/gstr1-csv');
      });
      el('open-record-payment-btn').addEventListener('click', () => {
        el('record-payment-card').classList.toggle('hidden');
      });
      el('close-record-payment-btn').addEventListener('click', () => {
        el('record-payment-card').classList.add('hidden');
      });
      el('record-payment-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('record-payment-feedback');
        fb.textContent = 'Recording payment...';
        try {
          const res = await apiRequest('/revenue/payments', {
            method: 'POST',
            body: JSON.stringify({
              shop_id: Number.parseInt(el('pay-shop-id').value, 10),
              total_amount: Number.parseFloat(el('pay-amount').value),
              plan_name: el('pay-plan-name').value.trim(),
              gateway: el('pay-gateway').value,
              payment_ref: el('pay-ref').value.trim() || null,
              activate_days: Number.parseInt(el('pay-days').value, 10) || 0,
              promo_code: el('pay-promo').value.trim() || null,
            }),
          });
          fb.textContent = `Recorded ${res.payment_ref} (${formatInr(res.total_amount)}, GST ${formatInr(res.gst_amount)}).`;
          el('pay-ref').value = '';
          await refreshAll();
        } catch (err) {
          fb.textContent = err.message || 'Failed to record payment.';
        }
      });

      el('toggle-promo-form-btn').addEventListener('click', () => {
        el('create-promo-form').classList.toggle('hidden');
      });
      el('create-promo-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('promo-feedback');
        fb.textContent = 'Saving promo...';
        try {
          const maxRaw = el('promo-max-input').value.trim();
          await apiRequest('/revenue/promos', {
            method: 'POST',
            body: JSON.stringify({
              code: el('promo-code-input').value.trim(),
              discount_type: el('promo-type-select').value,
              discount_value: Number.parseFloat(el('promo-val-input').value),
              max_redemptions: maxRaw ? Number.parseInt(maxRaw, 10) : null,
            }),
          });
          el('promo-code-input').value = '';
          el('promo-val-input').value = '';
          el('promo-max-input').value = '';
          fb.textContent = 'Promo code saved.';
          await loadRevenue();
        } catch (err) {
          fb.textContent = err.message || 'Could not create promo.';
        }
      });

      // Onboarding CSV & Impersonation Drawer Close
      el('export-onboarding-csv-btn').addEventListener('click', () => {
        window.location.assign('/admin-api/onboarding/csv');
      });
      const closeImp = () => {
        el('impersonate-backdrop').classList.add('hidden');
        el('impersonate-drawer').classList.add('hidden');
      };
      el('close-impersonate-btn').addEventListener('click', closeImp);
      el('impersonate-backdrop').addEventListener('click', closeImp);

      // Team User Creation & Search Filter
      renderPermCheckboxes(el('team-new-perms-grid'), 'new-perm', ['tickets', 'revenue', 'onboarding']);
      el('team-search').addEventListener('input', () => {
        if (viewState.teamData) {
          renderTeamList(viewState.teamData.root_owner, viewState.teamData.users || []);
        }
      });
      el('toggle-create-user-btn').addEventListener('click', () => {
        el('create-team-user-card').classList.toggle('hidden');
      });
      el('close-create-user-btn').addEventListener('click', () => {
        el('create-team-user-card').classList.add('hidden');
      });
      el('create-team-user-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('team-create-feedback');
        const secretBanner = el('team-totp-secret-banner');
        secretBanner.classList.add('hidden');
        fb.textContent = 'Creating operator...';
        try {
          const res = await apiRequest('/team/users', {
            method: 'POST',
            body: JSON.stringify({
              full_name: el('team-new-name').value.trim(),
              email: el('team-new-email').value.trim(),
              phone: el('team-new-phone').value.trim() || null,
              role: el('team-new-role').value,
              password: el('team-new-password').value,
              permissions: readCheckedPerms(el('team-new-perms-grid')),
              enable_totp: el('team-new-totp').checked,
            }),
          });
          el('team-new-name').value = '';
          el('team-new-email').value = '';
          el('team-new-phone').value = '';
          el('team-new-password').value = '';
          fb.textContent = `Created ${res.role} operator ${res.email}.`;
          if (res.totp_secret) {
            clearChildren(secretBanner);
            secretBanner.appendChild(makeEl('strong', 'text-emerald', 'One-Time 2FA Setup Secret (copy into Authenticator app): '));
            secretBanner.appendChild(makeEl('span', 'mono-label', res.totp_secret));
            secretBanner.classList.remove('hidden');
          }
          await loadTeam();
        } catch (err) {
          fb.textContent = err.message || 'Could not create team operator.';
        }
      });

      // Mobile More Sheet
      const setMoreOpen = (open) => {
        el('more-sheet-backdrop').classList.toggle('hidden', !open);
        el('more-sheet').classList.toggle('hidden', !open);
      };
      el('mobile-more-btn').addEventListener('click', () => setMoreOpen(true));
      el('close-more-sheet-btn').addEventListener('click', () => setMoreOpen(false));
      el('more-sheet-backdrop').addEventListener('click', () => setMoreOpen(false));
      el('more-sheet').querySelectorAll('.more-nav-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = btn.getAttribute('data-tab');
          setMoreOpen(false);
          if (target) ctx.switchTab(target);
        });
      });
    }

    return {
      loadRevenue,
      loadOnboarding,
      loadTeam,
      wireExtendedEvents,
    };
  }

  window.NockBillPortalViews = { createPortalViews };
})();
