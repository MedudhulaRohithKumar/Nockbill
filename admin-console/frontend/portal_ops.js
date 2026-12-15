(() => {
  'use strict';

  function createPortalOps(ctx) {
    const {
      el,
      apiRequest,
      clearChildren,
      makeEl,
      badgeClass,
      formatDate,
      buildKpiTile,
      buildMetaBox,
      syncPillGroup,
      hasPermission,
      openConfirmModal,
      refreshAll,
    } = ctx;

    const opsState = {
      webhookProvider: 'ALL',
      lifecycleShops: [],
      stagedPublishRows: [],
    };

    /* ==================== 1. ACTIVE ADMIN SESSIONS ==================== */
    async function loadTeamSessions() {
      if (!hasPermission('team')) return;
      const data = await apiRequest('/team/sessions');
      const sessions = data.sessions || [];
      el('team-sessions-badge').textContent = `${sessions.length} LIVE`;
      const list = el('team-sessions-list');
      clearChildren(list);

      if (sessions.length === 0) {
        list.appendChild(makeEl('p', 'text-muted text-sm', 'No active admin sessions recorded yet.'));
        return;
      }

      for (const s of sessions) {
        const row = makeEl('div', 'kv-row');
        const left = makeEl('div');
        const l1 = makeEl('div', 'inline-badges');
        l1.appendChild(makeEl('strong', '', s.admin_name));
        l1.appendChild(makeEl('span', badgeClass(s.is_current ? 'ACTIVE' : 'CYAN'), s.is_current ? `${s.role} • CURRENT` : s.role));
        left.appendChild(l1);
        left.appendChild(
          makeEl(
            'div',
            'mono-code text-muted mt-1',
            `${s.admin_email} • IP ${s.ip_address} • Started ${formatDate(s.created_at)}`
          )
        );
        row.appendChild(left);

        const revokeBtn = makeEl('button', 'btn-danger-outline-sm', 'Revoke Session');
        revokeBtn.type = 'button';
        revokeBtn.addEventListener('click', async () => {
          revokeBtn.disabled = true;
          try {
            await apiRequest(`/team/sessions/${s.id}/revoke`, { method: 'POST' });
            await loadTeamSessions();
          } catch {
            revokeBtn.disabled = false;
          }
        });
        row.appendChild(revokeBtn);
        list.appendChild(row);
      }
    }

    /* ==================== 2. WEBHOOKS & API INSPECTOR ==================== */
    async function loadWebhooks() {
      if (!hasPermission('webhooks')) return;
      const qs = opsState.webhookProvider && opsState.webhookProvider !== 'ALL'
        ? `?provider=${encodeURIComponent(opsState.webhookProvider)}`
        : '';
      const data = await apiRequest(`/webhooks/overview${qs}`);
      renderWebhookKpis(data.kpis || {});
      renderWebhookEvents(data.events || []);
      renderWebhookQuotas(data.tenant_quotas || []);
    }

    function renderWebhookKpis(kpis) {
      const strip = el('webhooks-kpi-strip');
      clearChildren(strip);
      strip.appendChild(buildKpiTile('Webhook Delivery', `${kpis.delivery_rate_pct ?? 100}%`, 'Live delivery ratio', 'text-emerald'));
      strip.appendChild(
        buildKpiTile(
          'Failed Payloads',
          kpis.failed_payloads ?? 0,
          (kpis.failed_payloads ?? 0) > 0 ? 'Requires inspection' : 'All clear',
          (kpis.failed_payloads ?? 0) > 0 ? 'text-danger' : 'text-emerald'
        )
      );
      strip.appendChild(buildKpiTile('API Events (24H)', kpis.api_events_24h ?? 0, 'Audit + POS + Webhooks', 'text-cyan'));
      strip.appendChild(buildKpiTile('Rate-Limited Keys', kpis.rate_limited_tenants ?? 0, '24h guard alerts', 'text-cyan'));
    }

    function renderWebhookEvents(events) {
      const list = el('webhook-events-list');
      clearChildren(list);
      el('webhook-events-count').textContent = `${events.length} EVENTS`;

      if (events.length === 0) {
        const empty = makeEl('div', 'empty-state');
        empty.appendChild(
          makeEl('p', 'text-muted', 'No webhook events logged yet. Click "Test Endpoint Ping" above or trigger a live payment/WhatsApp event.')
        );
        list.appendChild(empty);
        return;
      }

      for (const e of events) {
        const isFail = String(e.status || '').toUpperCase() === 'FAILED';
        const card = makeEl('div', `dunning-card ${isFail ? 'failed' : 'converted'}`);
        const top = makeEl('div', 'space-between wrap-gap');
        const badges = makeEl('div', 'inline-badges');
        badges.appendChild(makeEl('span', 'mono-label text-emerald', e.event_type));
        badges.appendChild(makeEl('span', badgeClass(isFail ? 'URGENT' : 'ACTIVE'), `HTTP ${e.http_status} • ${e.status}`));
        badges.appendChild(makeEl('span', 'badge badge-cyan', e.provider));
        top.appendChild(badges);
        top.appendChild(makeEl('span', 'mono-code text-muted tabular-nums', `${e.latency_ms}ms`));
        card.appendChild(top);

        card.appendChild(
          makeEl('div', 'mono-code text-muted', `${e.shop_name} • ${e.event_id} • ${e.endpoint} • ${formatDate(e.created_at)}`)
        );
        if (e.detail) {
          card.appendChild(makeEl('p', 'text-sm text-muted', e.detail));
        }

        if (e.replayable && e.id) {
          const actions = makeEl('div', 'action-row');
          const replayBtn = makeEl('button', 'btn-emerald-sm', `Replay Payload (${e.retry_count || 0} retries)`);
          replayBtn.type = 'button';
          replayBtn.addEventListener('click', async () => {
            replayBtn.disabled = true;
            try {
              await apiRequest(`/webhooks/${e.id}/replay`, { method: 'POST' });
              await loadWebhooks();
            } finally {
              replayBtn.disabled = false;
            }
          });
          actions.appendChild(replayBtn);
          card.appendChild(actions);
        }
        list.appendChild(card);
      }
    }

    function renderWebhookQuotas(quotas) {
      const list = el('webhook-quotas-list');
      clearChildren(list);
      if (quotas.length === 0) {
        list.appendChild(makeEl('p', 'text-muted text-sm', 'No active shops to monitor yet.'));
        return;
      }

      for (const q of quotas) {
        const box = makeEl('div', 'policy-card');
        const top = makeEl('div', 'space-between');
        const left = makeEl('div');
        left.appendChild(makeEl('strong', '', q.shop_name));
        left.appendChild(makeEl('div', 'mono-code text-muted', `#SHP-${q.shop_id} • ${q.key_hint}`));
        top.appendChild(left);
        top.appendChild(makeEl('span', badgeClass(q.usage_pct >= 80 ? 'URGENT' : 'ACTIVE'), `${q.usage_pct}%`));
        box.appendChild(top);

        const bar = makeEl('progress', `telemetry-progress mt-2 ${q.usage_pct >= 80 ? 'amber' : ''}`.trim());
        bar.max = 100;
        bar.value = Math.max(2, Math.min(100, Math.round(q.usage_pct)));
        box.appendChild(bar);

        const foot = makeEl('div', 'space-between mt-2');
        foot.appendChild(makeEl('span', 'mono-code text-muted', `${q.used_24h} / ${q.quota_24h} events (24h)`));
        const rotBtn = makeEl('button', 'btn-outline-xs', 'Rotate Key');
        rotBtn.type = 'button';
        rotBtn.addEventListener('click', async () => {
          rotBtn.disabled = true;
          try {
            const res = await apiRequest(`/webhooks/tenants/${q.shop_id}/rotate-key`, { method: 'POST' });
            rotBtn.textContent = `Rotated: ${res.key_hint}`;
          } catch {
            rotBtn.disabled = false;
          }
        });
        foot.appendChild(rotBtn);
        box.appendChild(foot);
        list.appendChild(box);
      }
    }

    /* ==================== 3. IN-APP ANNOUNCEMENTS & BROADCASTS ==================== */
    async function loadBroadcasts() {
      if (!hasPermission('broadcasts')) return;
      const data = await apiRequest('/broadcasts');
      renderBroadcastKpis(data.kpis || {});
      populateBroadcastStates(data.available_states || []);
      renderBroadcastList(data.broadcasts || []);
    }

    function renderBroadcastKpis(kpis) {
      const strip = el('broadcasts-kpi-strip');
      clearChildren(strip);
      strip.appendChild(buildKpiTile('Active Broadcasts', kpis.active_count ?? 0, `${kpis.scheduled_count ?? 0} scheduled`, 'text-emerald'));
      strip.appendChild(buildKpiTile('Targeted Shops', kpis.targeted_shops ?? 0, 'Live matching shops', 'text-cyan'));
      strip.appendChild(buildKpiTile('Avg Read Rate', `${kpis.avg_read_rate_pct ?? 0}%`, 'Real shop receipts', 'text-emerald'));
    }

    function populateBroadcastStates(states) {
      const sel = el('bcast-state');
      const prev = sel.value || 'ALL';
      clearChildren(sel);
      const allOpt = makeEl('option', '', 'All States');
      allOpt.value = 'ALL';
      sel.appendChild(allOpt);
      for (const st of states) {
        const o = makeEl('option', '', st);
        o.value = st;
        sel.appendChild(o);
      }
      sel.value = states.includes(prev) ? prev : 'ALL';
    }

    function renderBroadcastList(items) {
      const list = el('broadcasts-list');
      clearChildren(list);
      if (items.length === 0) {
        const empty = makeEl('div', 'empty-state');
        empty.appendChild(makeEl('p', 'text-muted', 'No broadcasts published yet. Use the composer on the left to notify shops.'));
        list.appendChild(empty);
        return;
      }

      for (const b of items) {
        const card = makeEl('div', `dunning-card ${b.status === 'ACTIVE' ? 'converted' : 'exited'}`);
        const top = makeEl('div', 'space-between wrap-gap');
        const badges = makeEl('div', 'inline-badges');
        badges.appendChild(makeEl('span', badgeClass(b.status === 'ACTIVE' ? 'ACTIVE' : b.status === 'ENDED' ? 'SUSPENDED' : 'HIGH'), b.status));
        badges.appendChild(makeEl('span', 'badge badge-cyan', b.display_type.replaceAll('_', ' ')));
        badges.appendChild(makeEl('span', 'mono-code text-muted', `${b.target_state} • ${b.target_plan}`));
        top.appendChild(badges);
        top.appendChild(makeEl('span', 'mono-code text-outline', formatDate(b.created_at)));
        card.appendChild(top);

        card.appendChild(makeEl('div', 'row-title', b.title));
        card.appendChild(makeEl('p', 'text-sm text-muted', b.message));

        const foot = makeEl('div', 'space-between wrap-gap');
        foot.appendChild(
          makeEl('span', 'mono-label text-emerald', `Reach: ${b.read_count} / ${b.targeted_shops} (${b.read_rate_pct}% read)`)
        );

        const btns = makeEl('div', 'action-row');
        if (b.status !== 'ENDED') {
          const nextToggle = b.status === 'PAUSED' || b.status === 'SCHEDULED' ? 'ACTIVE' : 'PAUSED';
          const toggleLabel = nextToggle === 'ACTIVE' ? 'Activate / Resume' : 'Pause';
          const toggleBtn = makeEl('button', 'btn-outline-xs', toggleLabel);
          toggleBtn.type = 'button';
          toggleBtn.addEventListener('click', async () => {
            await apiRequest(`/broadcasts/${b.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ status: nextToggle }),
            });
            await loadBroadcasts();
          });
          btns.appendChild(toggleBtn);

          const endBtn = makeEl('button', 'btn-danger-outline-sm', 'End');
          endBtn.type = 'button';
          endBtn.addEventListener('click', async () => {
            await apiRequest(`/broadcasts/${b.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ status: 'ENDED' }),
            });
            await loadBroadcasts();
          });
          btns.appendChild(endBtn);
        }
        foot.appendChild(btns);
        card.appendChild(foot);
        list.appendChild(card);
      }
    }

    /* ==================== 4. BULK DATA & TENANT LIFECYCLE ==================== */
    async function loadLifecycle() {
      if (!hasPermission('lifecycle')) return;
      const data = await apiRequest('/lifecycle/overview');
      opsState.lifecycleShops = data.shops || [];
      renderLifecycleShopSelector();
      renderArchivedTenants(data.archived_tenants || []);
    }

    function renderLifecycleShopSelector() {
      const sel = el('lifecycle-shop-select');
      const prev = sel.value;
      clearChildren(sel);
      if (opsState.lifecycleShops.length === 0) {
        const opt = makeEl('option', '', 'No customer shops available');
        opt.value = '';
        sel.appendChild(opt);
        clearChildren(el('lifecycle-shop-summary'));
        return;
      }
      for (const s of opsState.lifecycleShops) {
        const opt = makeEl('option', '', `${s.shop_name} (#SHP-${s.shop_id}) — ${s.city}, ${s.state} [${s.subscription_status}]`);
        opt.value = String(s.shop_id);
        sel.appendChild(opt);
      }
      if (prev && opsState.lifecycleShops.some((s) => String(s.shop_id) === prev)) {
        sel.value = prev;
      }
      renderLifecycleShopSummary();
    }

    function renderLifecycleShopSummary() {
      const selId = Number.parseInt(el('lifecycle-shop-select').value, 10);
      const shop = opsState.lifecycleShops.find((s) => s.shop_id === selId);
      const box = el('lifecycle-shop-summary');
      clearChildren(box);
      if (!shop) return;
      box.appendChild(buildMetaBox('GSTIN', shop.gstin, 'text-cyan'));
      box.appendChild(buildMetaBox('INVOICES / PRODUCTS / KHATA', `${shop.bills_count} / ${shop.products_count} / ${shop.khata_count}`, 'text-emerald'));
    }

    function renderArchivedTenants(archived) {
      el('archived-count-badge').textContent = `${archived.length} ARCHIVED`;
      const list = el('archived-tenants-list');
      clearChildren(list);
      if (archived.length === 0) {
        list.appendChild(makeEl('p', 'text-muted text-sm', 'No suspended or archived tenant accounts.'));
        return;
      }
      for (const s of archived) {
        const row = makeEl('div', 'kv-row');
        const left = makeEl('div');
        left.appendChild(makeEl('strong', '', `${s.shop_name} (#SHP-${s.shop_id})`));
        left.appendChild(makeEl('div', 'mono-code text-muted', `${s.city}, ${s.state} • ${s.subscription_status}`));
        row.appendChild(left);

        const restoreBtn = makeEl('button', 'btn-emerald-sm', 'Restore Account');
        restoreBtn.type = 'button';
        restoreBtn.addEventListener('click', async () => {
          restoreBtn.disabled = true;
          try {
            await apiRequest(`/lifecycle/shops/${s.shop_id}/restore`, {
              method: 'POST',
              body: JSON.stringify({ reason: 'Restored via Bulk Data & Lifecycle console' }),
            });
            await refreshAll();
          } finally {
            restoreBtn.disabled = false;
          }
        });
        row.appendChild(restoreBtn);
        list.appendChild(row);
      }
    }

    function renderStagedCatalogPreview(res) {
      const kpis = el('lifecycle-stage-kpis');
      clearChildren(kpis);
      kpis.appendChild(buildMetaBox('VALID SKUS', String(res.valid_count ?? 0), 'text-emerald'));
      kpis.appendChild(buildMetaBox('HSN WARNINGS', String(res.hsn_warnings ?? 0), (res.hsn_warnings ?? 0) > 0 ? 'text-danger' : 'text-cyan'));
      kpis.appendChild(buildMetaBox('ERRORS', String(res.error_count ?? 0), (res.error_count ?? 0) > 0 ? 'text-danger' : 'text-emerald'));

      const tbody = el('lifecycle-diff-body');
      clearChildren(tbody);
      const preview = res.preview_rows || [];
      if (preview.length === 0) {
        const tr = makeEl('tr');
        const td = makeEl('td', 'text-muted', 'No valid SKU rows found in CSV.');
        td.colSpan = 4;
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else {
        for (const r of preview) {
          const tr = makeEl('tr');
          const nameTd = makeEl('td');
          nameTd.appendChild(makeEl('div', 'row-title', r.product_name));
          nameTd.appendChild(makeEl('div', 'mono-code text-muted', `${r.sku_code} • ${r.category}`));
          tr.appendChild(nameTd);
          tr.appendChild(makeEl('td', 'text-right mono-code', r.hsn_code));
          tr.appendChild(makeEl('td', 'text-right mono-code text-cyan', `${r.gst_rate}%`));
          const diffTd = makeEl('td', 'text-right');
          diffTd.appendChild(makeEl('span', badgeClass(r.diff === '+ New' ? 'ACTIVE' : 'CYAN'), r.diff));
          tr.appendChild(diffTd);
          tbody.appendChild(tr);
        }
      }

      opsState.stagedPublishRows = res.publishable_rows || [];
      el('lifecycle-publish-btn').disabled = opsState.stagedPublishRows.length === 0;
      el('lifecycle-import-feedback').textContent = `Staged ${res.filename || 'CSV'}: ${res.valid_count} valid rows ready for Master DB sync.`;
    }

    /* ==================== 5. MFA-GATED PLATFORM MAINTENANCE MODE ==================== */
    function toLocalDatetimeInputValue(isoStr) {
      if (!isoStr) return '';
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function formatDisplayEta(dateObj) {
      if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
      return dateObj.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    }

    function syncMaintenanceEndFromDuration(minutesVal) {
      const mins = Number.parseInt(String(minutesVal || ''), 10);
      if (Number.isNaN(mins) || mins <= 0) {
        el('maint-end-datetime').value = '';
        el('maint-duration-input').value = '';
        el('maint-eta-input').value = '';
        return;
      }
      const startRaw = el('maint-start-datetime').value;
      const baseDate = startRaw ? new Date(startRaw) : new Date();
      if (Number.isNaN(baseDate.getTime())) return;
      const endDate = new Date(baseDate.getTime() + mins * 60 * 1000);
      el('maint-duration-input').value = String(mins);
      el('maint-end-datetime').value = toLocalDatetimeInputValue(endDate.toISOString());
      el('maint-eta-input').value = formatDisplayEta(endDate);
    }

    function syncMaintenanceDurationFromRange() {
      const endRaw = el('maint-end-datetime').value;
      if (!endRaw) {
        el('maint-duration-input').value = '';
        return;
      }
      const endDate = new Date(endRaw);
      const startRaw = el('maint-start-datetime').value;
      const startDate = startRaw ? new Date(startRaw) : new Date();
      if (Number.isNaN(endDate.getTime()) || Number.isNaN(startDate.getTime())) return;
      const diffMins = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 60000));
      el('maint-duration-input').value = String(diffMins);
      el('maint-eta-input').value = formatDisplayEta(endDate);
    }

    async function loadMaintenance() {
      const data = await apiRequest('/system/maintenance');
      renderMaintenanceState(data);
    }

    function renderMaintenanceState(data) {
      const enabled = Boolean(data.enabled);
      const activeNow = data.active_now !== undefined ? Boolean(data.active_now) : enabled;
      const scheduledFuture = Boolean(data.scheduled_future);

      const pill = el('topbar-maintenance-pill');
      const pillText = el('topbar-maint-text');
      pill.classList.toggle('maintenance-on', activeNow || scheduledFuture);
      if (activeNow) {
        pillText.textContent = 'MAINTENANCE ON';
      } else if (scheduledFuture) {
        pillText.textContent = 'MAINT SCHEDULED';
      } else {
        pillText.textContent = 'SYSTEM LIVE';
      }

      const badge = el('maint-status-badge');
      badge.className = badgeClass(activeNow ? 'URGENT' : scheduledFuture ? 'PENDING' : 'ACTIVE');
      badge.textContent = activeNow ? 'MAINTENANCE ACTIVE' : scheduledFuture ? 'SCHEDULED WINDOW' : 'OPERATIONAL';

      el('maint-live-headline').textContent = activeNow
        ? (data.title || 'Maintenance Mode Active')
        : scheduledFuture
          ? `Scheduled: ${data.title || 'Platform Maintenance'}`
          : 'User Portal is Live & Operational';
      el('maint-live-message').textContent = (activeNow || scheduledFuture)
        ? (data.message || 'Customer traffic is paused with HTTP 503 during this window.')
        : 'All shop owners and counter staff can access POS billing, inventory, Khata, and GST reports normally.';

      const durationText = data.duration_minutes ? `${data.duration_minutes} min` : 'Not set';
      const metaGrid = el('maint-meta-grid');
      clearChildren(metaGrid);
      metaGrid.appendChild(buildMetaBox('WINDOW START', data.started_at_iso ? formatDate(data.started_at_iso) : 'Immediate', scheduledFuture ? 'text-cyan' : ''));
      metaGrid.appendChild(buildMetaBox('ESTIMATED RETURN', data.expected_end_at || (data.expected_end_iso ? formatDate(data.expected_end_iso) : 'Not set'), activeNow ? 'text-danger' : 'text-muted'));
      metaGrid.appendChild(buildMetaBox('DURATION & AUTO-RESUME', `${durationText} • ${data.auto_disable_at_end ? 'Auto-ON' : 'Manual'}`, 'text-cyan'));
      metaGrid.appendChild(buildMetaBox('API GUARD', activeNow ? 'HTTP 503 LOCKED' : '200 OPEN', activeNow ? 'text-danger' : 'text-emerald'));
      metaGrid.appendChild(buildMetaBox('LAST UPDATED BY', data.updated_by || 'System default', 'text-cyan'));
      metaGrid.appendChild(buildMetaBox('LAST UPDATED AT', formatDate(data.updated_at), ''));

      el('maint-enabled-select').value = enabled ? 'false' : 'true';
      if (data.title) el('maint-title-input').value = data.title;
      if (data.message) el('maint-message-input').value = data.message;
      el('maint-eta-input').value = data.expected_end_at || '';
      el('maint-start-datetime').value = toLocalDatetimeInputValue(data.started_at_iso);
      el('maint-end-datetime').value = toLocalDatetimeInputValue(data.expected_end_iso);
      el('maint-duration-input').value = data.duration_minutes ? String(data.duration_minutes) : '';
      el('maint-auto-disable').checked = data.auto_disable_at_end !== undefined ? Boolean(data.auto_disable_at_end) : true;

      const canToggle = Boolean(data.can_toggle);
      el('maint-readonly-banner').classList.toggle('hidden', canToggle);
      el('maintenance-form').classList.toggle('hidden', !canToggle);
    }

    function wireOpsEvents() {
      // Maintenance Mode MFA Form + Time Presets + Topbar shortcut
      el('topbar-maintenance-pill').addEventListener('click', () => {
        ctx.switchTab('maintenance');
      });
      el('maint-duration-presets').querySelectorAll('[data-maint-mins]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mins = Number.parseInt(btn.getAttribute('data-maint-mins') || '0', 10);
          syncMaintenanceEndFromDuration(mins);
        });
      });
      el('maint-duration-input').addEventListener('input', () => {
        syncMaintenanceEndFromDuration(el('maint-duration-input').value);
      });
      el('maint-start-datetime').addEventListener('change', () => {
        const currentMins = Number.parseInt(el('maint-duration-input').value || '0', 10);
        if (!Number.isNaN(currentMins) && currentMins > 0) {
          syncMaintenanceEndFromDuration(currentMins);
        } else {
          syncMaintenanceDurationFromRange();
        }
      });
      el('maint-end-datetime').addEventListener('change', () => {
        syncMaintenanceDurationFromRange();
      });
      el('maint-totp-input').addEventListener('input', () => {
        el('maint-totp-input').value = el('maint-totp-input').value.replace(/\D/g, '').slice(0, 6);
      });
      el('maintenance-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('maint-feedback');
        const btn = el('maint-submit-btn');
        btn.disabled = true;
        fb.textContent = 'Verifying MFA TOTP and updating maintenance state...';
        try {
          const startRaw = el('maint-start-datetime').value;
          const endRaw = el('maint-end-datetime').value;
          const durParsed = Number.parseInt(el('maint-duration-input').value || '', 10);
          const startIso = startRaw && !Number.isNaN(new Date(startRaw).getTime()) ? new Date(startRaw).toISOString() : null;
          const endIso = endRaw && !Number.isNaN(new Date(endRaw).getTime()) ? new Date(endRaw).toISOString() : null;

          const res = await apiRequest('/system/maintenance', {
            method: 'POST',
            body: JSON.stringify({
              enabled: el('maint-enabled-select').value === 'true',
              title: el('maint-title-input').value.trim(),
              message: el('maint-message-input').value.trim(),
              started_at_iso: startIso,
              expected_end_iso: endIso,
              duration_minutes: !Number.isNaN(durParsed) && durParsed > 0 ? durParsed : null,
              expected_end_at: el('maint-eta-input').value.trim() || null,
              auto_disable_at_end: Boolean(el('maint-auto-disable').checked),
              reason: el('maint-reason-input').value.trim(),
              totp_code: el('maint-totp-input').value.trim(),
            }),
          });
          el('maint-totp-input').value = '';
          el('maint-reason-input').value = '';
          renderMaintenanceState(res);
          fb.textContent = res.active_now
            ? 'Maintenance Mode ENABLED — User portal now displays the Maintenance page & countdown.'
            : res.scheduled_future
              ? 'Maintenance Window SCHEDULED — User portal will automatically lock at the scheduled start time.'
              : 'Maintenance Mode DISABLED — User portal is live again.';
          await refreshAll();
        } catch (err) {
          fb.textContent = err.message || 'Maintenance toggle failed.';
        } finally {
          btn.disabled = false;
        }
      });
      // Webhooks provider filter + Test Endpoint Ping
      el('webhook-provider-pills').querySelectorAll('.filter-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
          opsState.webhookProvider = pill.getAttribute('data-wh-provider') || 'ALL';
          syncPillGroup('webhook-provider-pills', 'data-wh-provider', opsState.webhookProvider);
          void loadWebhooks();
        });
      });
      el('webhook-test-ping-btn').addEventListener('click', async () => {
        const btn = el('webhook-test-ping-btn');
        btn.disabled = true;
        try {
          const res = await apiRequest('/webhooks/test-ping', { method: 'POST' });
          const banner = el('webhook-ping-banner');
          clearChildren(banner);
          banner.appendChild(
            makeEl(
              'strong',
              'text-emerald',
              `Synthetic Endpoint Ping: HTTP ${res.http_status} OK (${res.latency_ms}ms) • Event ${res.event_id}`
            )
          );
          banner.classList.remove('hidden');
          await loadWebhooks();
        } finally {
          btn.disabled = false;
        }
      });

      // Broadcasts Publish & Schedule
      const submitBroadcast = async (statusVal) => {
        const fb = el('bcast-feedback');
        const title = el('bcast-title').value.trim();
        const message = el('bcast-message').value.trim();
        if (title.length < 3 || message.length < 4) {
          fb.textContent = 'Enter both a broadcast title and message body.';
          return;
        }
        fb.textContent = statusVal === 'SCHEDULED' ? 'Saving scheduled broadcast...' : 'Publishing live broadcast...';
        try {
          await apiRequest('/broadcasts', {
            method: 'POST',
            body: JSON.stringify({
              title,
              message,
              display_type: el('bcast-display-type').value,
              target_state: el('bcast-state').value,
              target_plan: el('bcast-plan').value,
              status: statusVal,
            }),
          });
          el('bcast-title').value = '';
          el('bcast-message').value = '';
          fb.textContent = statusVal === 'SCHEDULED' ? 'Broadcast saved as Scheduled.' : 'Broadcast published live to matching shops.';
          await loadBroadcasts();
        } catch (err) {
          fb.textContent = err.message || 'Broadcast creation failed.';
        }
      };

      el('broadcast-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        void submitBroadcast('ACTIVE');
      });
      el('bcast-schedule-btn').addEventListener('click', () => void submitBroadcast('SCHEDULED'));

      // Bulk Data Export & Archival
      el('lifecycle-shop-select').addEventListener('change', renderLifecycleShopSummary);
      el('lifecycle-export-zip-btn').addEventListener('click', () => {
        const sid = el('lifecycle-shop-select').value;
        if (!sid) return;
        const params = new URLSearchParams({
          include_invoices: String(el('exp-scope-invoices').checked),
          include_khata: String(el('exp-scope-khata').checked),
          include_catalog: String(el('exp-scope-catalog').checked),
        });
        window.location.assign(`/admin-api/lifecycle/shops/${encodeURIComponent(sid)}/export-zip?${params.toString()}`);
        el('lifecycle-export-feedback').textContent = `Downloading full ZIP archive for Shop #${sid}...`;
      });
      el('lifecycle-archive-btn').addEventListener('click', async () => {
        const sid = el('lifecycle-shop-select').value;
        if (!sid) return;
        const confirmed = await openConfirmModal({
          eyebrow: 'SOFT-ARCHIVE TENANT ACCOUNT',
          title: `Soft-Archive Shop #${sid}?`,
          message: `Users belonging to Shop #${sid} will be suspended immediately until you restore the account. Billing records and GST archives remain intact.`,
          confirmLabel: 'Soft-Archive Shop',
          danger: true,
        });
        if (!confirmed) return;
        await apiRequest(`/lifecycle/shops/${encodeURIComponent(sid)}/archive`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'Owner soft-archived tenant via Bulk Data console' }),
        });
        el('lifecycle-export-feedback').textContent = `Shop #${sid} soft-archived.`;
        await refreshAll();
      });

      // Staged CSV Catalog Upload & Publish
      el('lifecycle-csv-file').addEventListener('change', async (ev) => {
        const file = ev.target.files?.[0];
        if (!file) return;
        const fb = el('lifecycle-import-feedback');
        fb.textContent = `Validating ${file.name}...`;
        try {
          const text = await file.text();
          const res = await apiRequest('/lifecycle/catalog/stage-csv', {
            method: 'POST',
            body: JSON.stringify({ csv_text: text, filename: file.name }),
          });
          renderStagedCatalogPreview(res);
        } catch (err) {
          fb.textContent = err.message || 'CSV validation failed.';
        }
      });

      el('lifecycle-publish-btn').addEventListener('click', async () => {
        if (opsState.stagedPublishRows.length === 0) return;
        const btn = el('lifecycle-publish-btn');
        const fb = el('lifecycle-import-feedback');
        btn.disabled = true;
        fb.textContent = 'Publishing validated HSN/GST updates to Master DB...';
        try {
          const res = await apiRequest('/lifecycle/catalog/publish', {
            method: 'POST',
            body: JSON.stringify({
              rows: opsState.stagedPublishRows.map((r) => ({
                product_name: r.product_name,
                hsn_code: r.hsn_code,
                gst_rate: r.gst_rate,
                category: r.category,
              })),
            }),
          });
          fb.textContent = `Synced ${res.matched_skus} SKU(s) across ${res.updated_records} shop record(s).`;
          opsState.stagedPublishRows = [];
          await refreshAll();
        } catch (err) {
          fb.textContent = err.message || 'Publish failed.';
          btn.disabled = false;
        }
      });

      // Centralized WhatsApp Cloud API Gateway (RBAC + MFA + Per-Shop Allowlist)
      el('wa-gw-totp').addEventListener('input', () => {
        el('wa-gw-totp').value = el('wa-gw-totp').value.replace(/\D/g, '').slice(0, 6);
      });
      el('wa-gw-access-mode').addEventListener('change', () => {
        const isAllowlist = el('wa-gw-access-mode').value === 'ALLOWLIST';
        el('wa-gw-allowlist-wrap').classList.toggle('hidden', !isAllowlist);
      });
      el('wa-gw-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('wa-gw-feedback');
        const btn = el('wa-gw-submit-btn');
        btn.disabled = true;
        fb.textContent = 'Verifying MFA TOTP and encrypting credentials...';
        try {
          const allowedShopIds = [];
          el('wa-gw-shops-grid').querySelectorAll('input[type="checkbox"]:checked').forEach((chk) => {
            const sid = Number.parseInt(chk.value, 10);
            if (!Number.isNaN(sid) && sid > 0) allowedShopIds.push(sid);
          });
          const res = await apiRequest('/system/whatsapp', {
            method: 'POST',
            body: JSON.stringify({
              enabled: el('wa-gw-enabled').value === 'true',
              phone_number_id: el('wa-gw-phone-id').value.trim(),
              access_token: el('wa-gw-token').value.trim() || null,
              api_version: el('wa-gw-version').value.trim() || 'v21.0',
              template_name: el('wa-gw-template').value.trim(),
              template_lang: el('wa-gw-lang').value.trim() || 'en',
              access_mode: el('wa-gw-access-mode').value,
              allowed_shop_ids: allowedShopIds,
              reason: el('wa-gw-reason').value.trim(),
              totp_code: el('wa-gw-totp').value.trim(),
            }),
          });
          el('wa-gw-token').value = '';
          el('wa-gw-totp').value = '';
          el('wa-gw-reason').value = '';
          renderWhatsAppGateway(res);
          fb.textContent = res.enabled
            ? `Saved & Encrypted! Centralized WhatsApp PDF delivery is ACTIVE for ${res.eligible_shops_count}/${res.total_shops_count} shop(s).`
            : 'Saved! Centralized WhatsApp gateway is currently DISABLED.';
          await refreshAll();
        } catch (err) {
          fb.textContent = err.message || 'Failed to update WhatsApp gateway settings.';
        } finally {
          btn.disabled = false;
        }
      });

      el('wa-gw-test-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fb = el('wa-gw-test-feedback');
        const btn = el('wa-gw-test-btn');
        btn.disabled = true;
        fb.textContent = 'Sending live test message via Meta Graph API...';
        try {
          const res = await apiRequest('/system/whatsapp/test', {
            method: 'POST',
            body: JSON.stringify({ phone: el('wa-gw-test-phone').value.trim() }),
          });
          fb.textContent = res.message || (res.sent ? 'Test WhatsApp sent!' : 'Test dispatch failed.');
        } catch (err) {
          fb.textContent = err.message || 'Test dispatch failed.';
        } finally {
          btn.disabled = false;
        }
      });
    }

    /* ==================== 6. CENTRALIZED WHATSAPP CLOUD GATEWAY ==================== */
    async function loadWhatsAppGateway() {
      if (!hasPermission('whatsapp')) return;
      const data = await apiRequest('/system/whatsapp');
      renderWhatsAppGateway(data);
    }

    function renderWhatsAppGateway(data) {
      const configured = Boolean(data.phone_number_id && data.token_configured);
      const enabled = Boolean(data.enabled && configured);

      const badge = el('wa-gw-status-badge');
      badge.className = badgeClass(enabled ? 'ACTIVE' : configured ? 'PENDING' : 'CLOSED');
      badge.textContent = enabled ? 'GATEWAY ACTIVE' : configured ? 'PAUSED' : 'NOT CONFIGURED';

      el('wa-gw-live-headline').textContent = enabled
        ? `Centralized WhatsApp Active (${data.eligible_shops_count}/${data.total_shops_count} Shops)`
        : configured
          ? 'Centralized Credentials Saved (Gateway Paused)'
          : 'Centralized WhatsApp Gateway Inactive';
      el('wa-gw-live-sub').textContent = enabled
        ? `Policy: ${data.access_mode} • Template: ${data.template_name || 'Direct Document (24h window)'} • Token encrypted at rest.`
        : 'Enter your Meta Phone Number ID, Permanent Access Token, and Utility Template on the right to activate zero-setup PDF delivery.';

      const metaGrid = el('wa-gw-meta-grid');
      clearChildren(metaGrid);
      metaGrid.appendChild(buildMetaBox('PHONE NUMBER ID', data.phone_number_id || 'Not set', data.phone_number_id ? 'text-cyan' : 'text-muted'));
      metaGrid.appendChild(buildMetaBox('ACCESS TOKEN', data.token_configured ? (data.token_masked || 'ENCRYPTED') : 'Not stored', data.token_configured ? 'text-emerald' : 'text-danger'));
      metaGrid.appendChild(buildMetaBox('UTILITY TEMPLATE', data.template_name ? `${data.template_name} (${data.template_lang})` : 'None (Direct PDF)', 'text-cyan'));
      metaGrid.appendChild(buildMetaBox('SHOP ACCESS POLICY', `${data.access_mode} (${data.eligible_shops_count}/${data.total_shops_count})`, enabled ? 'text-emerald' : 'text-muted'));
      metaGrid.appendChild(buildMetaBox('LAST UPDATED BY', data.updated_by || 'Never configured', 'text-cyan'));
      metaGrid.appendChild(buildMetaBox('LAST UPDATED AT', formatDate(data.updated_at), ''));

      el('wa-gw-enabled').value = data.enabled ? 'true' : 'false';
      el('wa-gw-phone-id').value = data.phone_number_id || '';
      el('wa-gw-version').value = data.api_version || 'v21.0';
      el('wa-gw-template').value = data.template_name || '';
      el('wa-gw-lang').value = data.template_lang || 'en';
      el('wa-gw-access-mode').value = data.access_mode || 'ALL_ACTIVE';
      el('wa-gw-token').placeholder = data.token_configured
        ? `Stored encrypted (${data.token_masked || '••••'}) — leave blank to keep`
        : 'Paste Meta EAAG... Permanent Access Token';

      const isAllowlist = (data.access_mode || 'ALL_ACTIVE') === 'ALLOWLIST';
      el('wa-gw-allowlist-wrap').classList.toggle('hidden', !isAllowlist);

      const shopsGrid = el('wa-gw-shops-grid');
      clearChildren(shopsGrid);
      const shops = data.shops || [];
      if (shops.length === 0) {
        shopsGrid.appendChild(makeEl('span', 'text-muted text-sm', 'No shops onboarded yet.'));
      } else {
        for (const s of shops) {
          const wrap = makeEl('label', 'checkbox-row');
          const chk = makeEl('input');
          chk.type = 'checkbox';
          chk.value = String(s.shop_id);
          chk.id = `wa-allow-shop-${s.shop_id}`;
          chk.checked = Boolean(s.in_allowlist);
          wrap.htmlFor = chk.id;
          wrap.appendChild(chk);
          wrap.appendChild(makeEl('span', '', `#${s.shop_id} ${s.shop_name} (${s.subscription_status})`));
          shopsGrid.appendChild(wrap);
        }
      }

      const canEdit = Boolean(data.can_edit);
      el('wa-gw-readonly-banner').classList.toggle('hidden', canEdit);
      el('wa-gw-form').classList.toggle('hidden', !canEdit);
    }

    return {
      loadTeamSessions,
      loadWebhooks,
      loadBroadcasts,
      loadLifecycle,
      loadMaintenance,
      loadWhatsAppGateway,
      wireOpsEvents,
    };
  }

  window.NockBillPortalOps = { createPortalOps };
})();
