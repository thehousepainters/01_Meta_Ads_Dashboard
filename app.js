/* ===================================================
   Meta Ads Dashboard — The House Painters
   app.js — Data fetching, processing, rendering
   =================================================== */

// ── Constants ─────────────────────────────────────
const WINDSOR_BASE  = 'https://connectors.windsor.ai';
const FIELDS        = 'campaign,date,spend,impressions,clicks,ctr,actions_lead,actions_onsite_conversion_lead_grouped,cost_per_action_type_lead,website_purchase_roas_offsite_conversion_fb_pixel_purchase';
const DEFAULT_PERIOD = '30d';

// ── State ─────────────────────────────────────────
let cfg            = {};
let activePeriod   = DEFAULT_PERIOD;
let rawData        = [];
let tableData      = [];
let sortCol        = 'spend';
let sortDir        = 'desc';
let lineChart      = null;
let cplChart       = null;
let spendChart     = null;
let refreshTimer   = null;

// ── Config bootstrap ──────────────────────────────
function loadConfig() {
  if (typeof CONFIG !== 'undefined' && CONFIG.WINDSOR_API_KEY) {
    cfg = { ...CONFIG };
    return true;
  }
  // Fall back to localStorage (for GitHub Pages deploy without config.js)
  const saved = localStorage.getItem('windsor_cfg');
  if (saved) {
    try { cfg = JSON.parse(saved); return !!cfg.WINDSOR_API_KEY; } catch(_) {}
  }
  return false;
}

function saveApiKey() {
  const key       = document.getElementById('modal-api-key').value.trim();
  const connector = document.getElementById('modal-connector').value.trim() || 'facebook';
  if (!key) { alert('Please enter your Windsor.ai API key.'); return; }
  cfg = {
    WINDSOR_API_KEY:    key,
    CONNECTOR:          connector,
    CPL_ALERT_THRESHOLD: 80,
    CURRENCY_SYMBOL:    '$',
    REFRESH_INTERVAL:   86400000
  };
  localStorage.setItem('windsor_cfg', JSON.stringify(cfg));
  hideModal();
  init();
}

// ── Date helpers ──────────────────────────────────
function getDateRange(period) {
  const today = new Date();
  const fmt   = d => d.toISOString().slice(0, 10);
  const sub   = (d, n) => { const x = new Date(d); x.setDate(x.getDate() - n); return x; };

  switch (period) {
    case 'yesterday': {
      const y = fmt(sub(today, 1));
      return { dateFrom: y, dateTo: y, label: 'Yesterday' };
    }
    case '7d':
      return { dateFrom: fmt(sub(today, 7)), dateTo: fmt(sub(today, 1)), label: 'Last 7 days' };
    case '30d':
    default:
      return { dateFrom: fmt(sub(today, 30)), dateTo: fmt(sub(today, 1)), label: 'Last 30 days' };
  }
}

// ── Windsor.ai API ────────────────────────────────
async function fetchWindsorData(dateFrom, dateTo) {
  const connector = cfg.CONNECTOR || 'facebook';
  const url = new URL(`${WINDSOR_BASE}/${connector}`);
  url.searchParams.set('api_key',   cfg.WINDSOR_API_KEY);
  url.searchParams.set('date_from', dateFrom);
  url.searchParams.set('date_to',   dateTo);
  url.searchParams.set('fields',    FIELDS);

  const res = await fetch(url.toString());
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Windsor.ai API error ${res.status}: ${txt.slice(0, 200)}`);
  }

  const json = await res.json();

  // Windsor.ai returns { data: [...] } or just [...]
  if (Array.isArray(json))       return json;
  if (Array.isArray(json.data))  return json.data;
  if (Array.isArray(json.results)) return json.results;
  return [];
}

// ── Data processing ───────────────────────────────
function num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function processData(rows) {
  if (!rows || rows.length === 0) return { byCampaign: [], byDate: [], totals: {} };

  // Aggregate by campaign
  const campMap = {};
  rows.forEach(row => {
    const name = row.campaign || row.campaign_name || 'Unknown';
    if (!campMap[name]) {
      campMap[name] = { campaign: name, spend: 0, leads: 0, impressions: 0, clicks: 0, cpl_sum: 0, cpl_count: 0, roas_sum: 0, roas_count: 0 };
    }
    const c = campMap[name];
    c.spend       += num(row.spend);
    // leads: prefer actions_lead, fall back to onsite_conversion_lead_grouped
    c.leads       += num(row.actions_lead) || num(row.actions_onsite_conversion_lead_grouped);
    c.impressions += num(row.impressions);
    c.clicks      += num(row.clicks);
    // CPL: use Windsor.ai's pre-calculated value if available, else accumulate for averaging
    if (num(row.cost_per_action_type_lead) > 0) {
      c.cpl_sum   += num(row.cost_per_action_type_lead);
      c.cpl_count += 1;
    }
    if (num(row.website_purchase_roas_offsite_conversion_fb_pixel_purchase) > 0) {
      c.roas_sum   += num(row.website_purchase_roas_offsite_conversion_fb_pixel_purchase);
      c.roas_count += 1;
    }
  });

  const byCampaign = Object.values(campMap).map(c => ({
    ...c,
    // Use Windsor's pre-calculated CPL average if available, else derive from spend/leads
    cpl:  c.cpl_count > 0 ? c.cpl_sum / c.cpl_count : (c.leads > 0 ? c.spend / c.leads : null),
    ctr:  c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0,
    roas: c.roas_count > 0 ? c.roas_sum / c.roas_count : null
  }));

  // Aggregate by date (for line chart)
  const dateMap = {};
  rows.forEach(row => {
    const d = (row.date || '').slice(0, 10);
    if (!d) return;
    if (!dateMap[d]) dateMap[d] = { date: d, spend: 0, leads: 0 };
    dateMap[d].spend += num(row.spend);
    dateMap[d].leads += num(row.actions_lead) || num(row.actions_onsite_conversion_lead_grouped);
  });
  const byDate = Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));

  // Totals
  const totals = byCampaign.reduce((acc, c) => {
    acc.spend       += c.spend;
    acc.leads       += c.leads;
    acc.impressions += c.impressions;
    acc.clicks      += c.clicks;
    return acc;
  }, { spend: 0, leads: 0, impressions: 0, clicks: 0 });

  totals.cpl = totals.leads > 0 ? totals.spend / totals.leads : null;
  totals.ctr = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;

  return { byCampaign, byDate, totals };
}

// ── Formatters ────────────────────────────────────
const sym = () => cfg.CURRENCY_SYMBOL || '$';

function fmtCurrency(v, decimals = 0) {
  if (v === null || v === undefined) return '—';
  return sym() + num(v).toLocaleString('en-NZ', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
function fmtNumber(v) {
  if (v === null || v === undefined || v === 0) return '0';
  return num(v).toLocaleString('en-NZ');
}
function fmtPct(v) {
  if (v === null || v === undefined) return '—';
  return num(v).toFixed(2) + '%';
}
function fmtROAS(v) {
  if (v === null || v === undefined || v === 0) return '—';
  return num(v).toFixed(2) + 'x';
}

// ── Render: Summary Cards ─────────────────────────
function renderCards(totals, byCampaign) {
  document.getElementById('card-spend').textContent = fmtCurrency(totals.spend);
  document.getElementById('card-spend-sub').textContent =
    `Across ${byCampaign.length} campaign${byCampaign.length !== 1 ? 's' : ''}`;

  document.getElementById('card-leads').textContent = fmtNumber(totals.leads);
  document.getElementById('card-leads-sub').textContent =
    `Avg CTR: ${fmtPct(totals.ctr)}`;

  document.getElementById('card-cpl').textContent =
    totals.cpl !== null ? fmtCurrency(totals.cpl, 2) : '—';
  document.getElementById('card-cpl-sub').textContent =
    totals.leads > 0 ? `${fmtNumber(totals.leads)} leads · ${fmtCurrency(totals.spend)} spend` : 'No leads tracked';

  // Best campaign = lowest CPL (must have leads)
  const withLeads = byCampaign.filter(c => c.leads > 0 && c.cpl !== null);
  if (withLeads.length > 0) {
    const best = withLeads.reduce((a, b) => a.cpl < b.cpl ? a : b);
    document.getElementById('card-best').textContent = best.campaign;
    document.getElementById('card-best-sub').textContent = `CPL: ${fmtCurrency(best.cpl, 2)} · ${fmtNumber(best.leads)} leads`;
  } else {
    document.getElementById('card-best').textContent = '—';
    document.getElementById('card-best-sub').textContent = 'No leads data';
  }
}

// ── Render: Alert Banner ──────────────────────────
function renderAlerts(byCampaign) {
  const threshold = num(cfg.CPL_ALERT_THRESHOLD) || 80;
  document.getElementById('table-cpl-threshold').textContent = threshold;

  const alerts = byCampaign.filter(c => c.cpl !== null && c.cpl > threshold);
  const banner = document.getElementById('alert-banner');
  const container = document.getElementById('alert-campaigns');

  if (alerts.length === 0) {
    banner.classList.remove('visible');
    return;
  }

  container.innerHTML = alerts
    .sort((a, b) => b.cpl - a.cpl)
    .map(c => `<span title="${c.campaign}">${truncate(c.campaign, 40)} — CPL: ${fmtCurrency(c.cpl, 2)}</span>`)
    .join('');

  banner.classList.add('visible');
}

// ── Render: Line Chart ────────────────────────────
function renderLineChart(byDate, label) {
  const ctx = document.getElementById('line-chart').getContext('2d');
  document.getElementById('line-chart-subtitle').textContent = label;

  const labels = byDate.map(d => {
    const dt = new Date(d.date + 'T00:00:00');
    return dt.toLocaleDateString('en-NZ', { month: 'short', day: 'numeric' });
  });
  const spendVals = byDate.map(d => +d.spend.toFixed(2));
  const leadsVals = byDate.map(d => d.leads);

  if (lineChart) lineChart.destroy();

  lineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Spend',
          data: spendVals,
          borderColor: '#58a6ff',
          backgroundColor: 'rgba(88,166,255,0.1)',
          borderWidth: 2,
          pointRadius: byDate.length > 14 ? 2 : 4,
          pointHoverRadius: 6,
          tension: 0.3,
          fill: true,
          yAxisID: 'ySpend'
        },
        {
          label: 'Leads',
          data: leadsVals,
          borderColor: '#3fb950',
          backgroundColor: 'rgba(63,185,80,0.1)',
          borderWidth: 2,
          pointRadius: byDate.length > 14 ? 2 : 4,
          pointHoverRadius: 6,
          tension: 0.3,
          fill: true,
          yAxisID: 'yLeads'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#21262d',
          borderColor: '#30363d',
          borderWidth: 1,
          titleColor: '#e6edf3',
          bodyColor: '#8b949e',
          callbacks: {
            label: ctx => {
              if (ctx.dataset.label === 'Spend') return ` Spend: ${fmtCurrency(ctx.parsed.y, 2)}`;
              return ` Leads: ${ctx.parsed.y}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: '#21262d' },
          ticks: { color: '#8b949e', font: { size: 11 }, maxTicksLimit: 10 }
        },
        ySpend: {
          position: 'left',
          grid: { color: '#21262d' },
          ticks: { color: '#58a6ff', font: { size: 11 }, callback: v => sym() + v.toLocaleString() }
        },
        yLeads: {
          position: 'right',
          grid: { display: false },
          ticks: { color: '#3fb950', font: { size: 11 }, stepSize: 1 }
        }
      }
    }
  });
}

// ── Render: CPL Bar Chart ─────────────────────────
function renderCplChart(byCampaign) {
  const ctx = document.getElementById('cpl-chart').getContext('2d');
  const threshold = num(cfg.CPL_ALERT_THRESHOLD) || 80;

  const sorted = [...byCampaign]
    .filter(c => c.cpl !== null)
    .sort((a, b) => (b.cpl || 0) - (a.cpl || 0))
    .slice(0, 10);

  const labels = sorted.map(c => truncate(c.campaign, 22));
  const values = sorted.map(c => +(c.cpl || 0).toFixed(2));
  const colours = values.map(v => v > threshold ? 'rgba(248,81,73,0.8)' : 'rgba(63,185,80,0.8)');
  const borders = values.map(v => v > threshold ? '#f85149' : '#3fb950');

  if (cplChart) cplChart.destroy();

  cplChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'CPL',
        data: values,
        backgroundColor: colours,
        borderColor: borders,
        borderWidth: 1,
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#21262d',
          borderColor: '#30363d',
          borderWidth: 1,
          titleColor: '#e6edf3',
          bodyColor: '#8b949e',
          callbacks: { label: ctx => ` CPL: ${fmtCurrency(ctx.parsed.x, 2)}` }
        },
        // Draw threshold annotation manually
        afterDraw: null
      },
      scales: {
        x: {
          grid: { color: '#21262d' },
          ticks: { color: '#8b949e', font: { size: 11 }, callback: v => sym() + v },
          afterDataLimits(scale) {
            scale.max = Math.max(scale.max, threshold * 1.1);
          }
        },
        y: {
          grid: { display: false },
          ticks: { color: '#e6edf3', font: { size: 11 } }
        }
      }
    },
    plugins: [{
      id: 'threshold-line',
      afterDraw(chart) {
        const { ctx: c, scales: { x, y } } = chart;
        const xPx = x.getPixelForValue(threshold);
        c.save();
        c.beginPath();
        c.setLineDash([5, 4]);
        c.strokeStyle = 'rgba(248,81,73,0.6)';
        c.lineWidth = 1.5;
        c.moveTo(xPx, y.top);
        c.lineTo(xPx, y.bottom);
        c.stroke();
        c.fillStyle = 'rgba(248,81,73,0.8)';
        c.font = '10px sans-serif';
        c.fillText(`$${threshold} threshold`, xPx + 4, y.top + 12);
        c.restore();
      }
    }]
  });
}

// ── Render: Spend Bar Chart ───────────────────────
function renderSpendChart(byCampaign) {
  const ctx = document.getElementById('spend-chart').getContext('2d');

  const sorted = [...byCampaign]
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 10);

  const labels = sorted.map(c => truncate(c.campaign, 22));
  const values = sorted.map(c => +c.spend.toFixed(2));

  if (spendChart) spendChart.destroy();

  spendChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Spend',
        data: values,
        backgroundColor: 'rgba(88,166,255,0.7)',
        borderColor: '#58a6ff',
        borderWidth: 1,
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#21262d',
          borderColor: '#30363d',
          borderWidth: 1,
          titleColor: '#e6edf3',
          bodyColor: '#8b949e',
          callbacks: { label: ctx => ` Spend: ${fmtCurrency(ctx.parsed.x, 2)}` }
        }
      },
      scales: {
        x: {
          grid: { color: '#21262d' },
          ticks: { color: '#8b949e', font: { size: 11 }, callback: v => sym() + v.toLocaleString() }
        },
        y: {
          grid: { display: false },
          ticks: { color: '#e6edf3', font: { size: 11 } }
        }
      }
    }
  });
}

// ── Render: Table ─────────────────────────────────
function renderTable(byCampaign) {
  tableData = byCampaign;
  renderSortedTable();
}

function renderSortedTable() {
  const threshold = num(cfg.CPL_ALERT_THRESHOLD) || 80;
  const sorted = [...tableData].sort((a, b) => {
    let av = a[sortCol], bv = b[sortCol];
    if (av === null) av = sortDir === 'asc' ? Infinity : -Infinity;
    if (bv === null) bv = sortDir === 'asc' ? Infinity : -Infinity;
    if (typeof av === 'string') return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    return sortDir === 'asc' ? av - bv : bv - av;
  });

  const tbody = document.getElementById('table-body');
  if (sorted.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No campaign data available for this date range.</td></tr>';
    return;
  }

  tbody.innerHTML = sorted.map(c => {
    const isAlert = c.cpl !== null && c.cpl > threshold;
    const cplClass = c.cpl === null ? '' : c.cpl > threshold ? 'cpl-high' : c.cpl > threshold * 0.75 ? 'cpl-mid' : 'cpl-ok';
    return `<tr class="${isAlert ? 'alert-row' : ''}">
      <td class="campaign-name" title="${esc(c.campaign)}">${esc(truncate(c.campaign, 45))}${isAlert ? '<span class="badge-alert">HIGH CPL</span>' : ''}</td>
      <td>${fmtCurrency(c.spend, 2)}</td>
      <td>${fmtNumber(c.leads)}</td>
      <td class="${cplClass}">${c.cpl !== null ? fmtCurrency(c.cpl, 2) : '—'}</td>
      <td>${fmtNumber(c.impressions)}</td>
      <td>${fmtNumber(c.clicks)}</td>
      <td>${fmtPct(c.ctr)}</td>
      <td>${fmtROAS(c.roas)}</td>
    </tr>`;
  }).join('');

  // Update sort indicators
  document.querySelectorAll('#campaign-table thead th').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.col === sortCol) th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
  });
}

// ── Table sort ────────────────────────────────────
function setupTableSort() {
  document.querySelectorAll('#campaign-table thead th[data-col]').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (sortCol === col) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortCol = col;
        sortDir = th.dataset.type === 'string' ? 'asc' : 'desc';
      }
      renderSortedTable();
    });
  });
}

// ── CSV Export ────────────────────────────────────
function exportCSV() {
  const headers = ['Campaign','Spend','Leads','CPL','Impressions','Clicks','CTR','ROAS'];
  const rows = tableData.map(c => [
    `"${(c.campaign || '').replace(/"/g, '""')}"`,
    (c.spend || 0).toFixed(2),
    c.leads || 0,
    c.cpl !== null ? c.cpl.toFixed(2) : '',
    c.impressions || 0,
    c.clicks || 0,
    c.ctr !== null ? c.ctr.toFixed(4) : '',
    c.roas !== null ? c.roas.toFixed(2) : ''
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `meta-ads-${activePeriod}-${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── UI helpers ────────────────────────────────────
function showLoading(on) {
  document.getElementById('loading-overlay').classList.toggle('hidden', !on);
}
function showModal()  { document.getElementById('api-modal').classList.remove('hidden'); }
function hideModal()  { document.getElementById('api-modal').classList.add('hidden'); }
function showError(msg) {
  document.getElementById('error-message').textContent = msg;
  document.getElementById('error-banner').classList.add('visible');
}
function dismissError() {
  document.getElementById('error-banner').classList.remove('visible');
}
function truncate(str, n) { return str && str.length > n ? str.slice(0, n) + '…' : (str || ''); }
function esc(str) { return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function setActiveButton(period) {
  document.querySelectorAll('.date-range-group button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });
}

function updateLastUpdated() {
  const now = new Date();
  document.getElementById('last-updated').textContent =
    'Updated ' + now.toLocaleTimeString('en-NZ', { hour: '2-digit', minute: '2-digit' });
}

// ── Main data load ────────────────────────────────
async function loadData(period) {
  activePeriod = period;
  setActiveButton(period);
  showLoading(true);
  dismissError();

  const { dateFrom, dateTo, label } = getDateRange(period);

  try {
    rawData = await fetchWindsorData(dateFrom, dateTo);

    if (!rawData || rawData.length === 0) {
      showError(`No data returned from Windsor.ai for ${label}. Check your connector is active and the date range has data.`);
      // Still render empty state
      const empty = { byCampaign: [], byDate: [], totals: { spend: 0, leads: 0, impressions: 0, clicks: 0, cpl: null, ctr: 0 } };
      renderCards(empty.totals, []);
      renderAlerts([]);
      renderLineChart([], label);
      renderCplChart([]);
      renderSpendChart([]);
      renderTable([]);
      return;
    }

    const { byCampaign, byDate, totals } = processData(rawData);

    renderCards(totals, byCampaign);
    renderAlerts(byCampaign);
    renderLineChart(byDate, label);
    renderCplChart(byCampaign);
    renderSpendChart(byCampaign);
    renderTable(byCampaign);
    updateLastUpdated();

  } catch (err) {
    console.error('Dashboard error:', err);
    showError(`Failed to load data: ${err.message}`);
  } finally {
    showLoading(false);
  }
}

// ── Refresh ───────────────────────────────────────
async function refreshData() {
  await loadData(activePeriod);
}

function setupAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  const interval = (cfg.REFRESH_INTERVAL) || 86400000;
  refreshTimer = setInterval(() => loadData(activePeriod), interval);
}

// ── Event listeners ───────────────────────────────
function setupDateButtons() {
  document.querySelectorAll('.date-range-group button').forEach(btn => {
    btn.addEventListener('click', () => loadData(btn.dataset.period));
  });
}

// ── Initialise ────────────────────────────────────
async function init() {
  if (!loadConfig()) {
    showLoading(false);
    showModal();
    return;
  }
  setupDateButtons();
  setupTableSort();
  setupAutoRefresh();
  await loadData(DEFAULT_PERIOD);
}

// Kick off
document.addEventListener('DOMContentLoaded', init);
