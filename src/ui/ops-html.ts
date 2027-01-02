import type { VersionInfo } from "../version.js";

export function renderOpsHtml(version: VersionInfo): string {
  const safeCommit = version.commit.replace(/[^a-zA-Z0-9._-]/g, "");
  const safeTag = version.tag.replace(/[^a-zA-Z0-9._-]/g, "");
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LeeTKOB — Observability Console (/ops)</title>
  <style>
    :root {
      --bg: #0b1120;
      --surface: #111827;
      --surface-2: #1e293b;
      --border: #273549;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --primary: #6366f1;
      --green: #4ade80;
      --green-soft: rgba(22, 163, 74, 0.18);
      --red: #f87171;
      --red-soft: rgba(220, 38, 38, 0.22);
      --amber: #fbbf24;
      --amber-soft: rgba(217, 119, 6, 0.22);
      --cyan: #38bdf8;
      --violet: #a78bfa;
      --font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: "JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    [data-theme="light"] {
      --bg: #f6f8fb;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #4f46e5;
      --green: #16a34a;
      --green-soft: #dcfce7;
      --red: #dc2626;
      --red-soft: #fee2e2;
      --amber: #d97706;
      --amber-soft: #fef3c7;
      --cyan: #0284c7;
      --violet: #7c3aed;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: var(--font-sans); background: var(--bg); color: var(--text); line-height: 1.5; }
    a { color: var(--cyan); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .topbar {
      position: sticky; top: 0; z-index: 20;
      background: color-mix(in srgb, var(--surface) 90%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1360px; margin: 0 auto; padding: 0.75rem 1.25rem;
      display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.9rem;
    }
    main { max-width: 1360px; margin: 1.25rem auto 2.5rem auto; padding: 0 1.25rem; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 0.95rem; margin-bottom: 1.25rem; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.05rem 1.2rem;
    }
    .section-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem 1.35rem; margin-bottom: 1.25rem; }
    .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 700; }
    .metric { font-size: 1.6rem; font-weight: 800; margin: 0.25rem 0; letter-spacing: -0.02em; }
    .muted { color: var(--muted); font-size: 0.82rem; }
    .badge { display: inline-flex; align-items: center; padding: 0.16rem 0.55rem; border-radius: 999px; font-weight: 700; font-size: 0.74rem; }
    .ok { background: var(--green-soft); color: var(--green); }
    .warn { background: var(--amber-soft); color: var(--amber); }
    .err { background: var(--red-soft); color: var(--red); }
    .progress { height: 7px; border-radius: 999px; background: var(--surface-2); overflow: hidden; margin-top: 0.5rem; }
    .progress-fill { height: 100%; border-radius: 999px; background: var(--primary); transition: width 0.25s; }
    input, select {
      background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 0.45rem 0.7rem; font-size: 0.85rem; outline: none;
    }
    .btn {
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      border-radius: 8px; padding: 0.45rem 0.85rem; font-size: 0.83rem; font-weight: 600; cursor: pointer;
    }
    .btn-primary { background: var(--primary); border-color: var(--primary); color: #fff; }
    table { width: 100%; border-collapse: collapse; font-size: 0.83rem; }
    th { text-align: left; padding: 0.55rem 0.7rem; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); background: var(--surface-2); border-bottom: 1px solid var(--border); }
    td { padding: 0.65rem 0.7rem; border-bottom: 1px solid var(--border); vertical-align: middle; }
    .bar-wrap { background: var(--surface-2); height: 14px; border-radius: 999px; overflow: hidden; position: relative; min-width: 210px; }
    .bar { height: 100%; position: absolute; border-radius: 999px; }
    pre {
      background: #020617; color: #cbd5e1; padding: 0.9rem; border-radius: 10px;
      font-family: var(--font-mono); font-size: 0.78rem; max-height: 360px; overflow: auto; border: 1px solid var(--border);
    }
    .chip {
      display: inline-flex; padding: 0.2rem 0.55rem; border-radius: 999px; font-size: 0.76rem;
      background: var(--surface-2); border: 1px solid var(--border); color: var(--text); cursor: pointer; margin: 0.15rem;
    }
    .chip:hover { border-color: var(--primary); }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div>
        <div style="font-weight:800; font-size:1.05rem;">LeeTKOB &middot; Observability Console <span class="badge ok">${safeTag}</span></div>
        <div class="muted">Read-Only Logs, Distributed Traces, Metrics &amp; SLO Alerts &middot; Commit <code>${safeCommit}</code> &middot; <a href="/ui">Back to /ui</a></div>
      </div>
      <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
        <input type="password" id="obsToken" placeholder="Observer token (ACCESS.md)" style="width:230px;" />
        <button id="connectBtn" class="btn btn-primary">Connect</button>
        <button id="disconnectBtn" class="btn">Sign Out</button>
        <button id="autoBtn" class="btn">Auto: OFF</button>
        <button id="themeBtn" class="btn">Theme</button>
      </div>
    </div>
  </header>

  <main>
    <div id="authStatus" class="muted" style="margin-bottom:0.9rem;"></div>

    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem;">
      <h3 style="margin:0;">1. Live Metrics &amp; SLO Dashboard</h3>
      <div style="display:flex; gap:0.5rem;">
        <button id="refreshBtn" class="btn">Refresh Now</button>
        <button id="promBtn" class="btn">View /v1/ops/metrics</button>
      </div>
    </div>
    <div id="dashboardCards" class="cards"></div>
    <div id="spendByLab" class="muted" style="margin-bottom:1.2rem;"></div>

    <section class="section-card">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-bottom:0.85rem;">
        <div>
          <h3 style="margin:0;">2. Distributed Trace &amp; Structured Logs</h3>
          <div class="muted">Crosses HTTP &rarr; Queue &rarr; Worker &rarr; Sandbox &rarr; Hard Rules &rarr; Model &rarr; Store (secrets &amp; student IDs redacted).</div>
        </div>
        <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
          <input type="text" id="lookupId" placeholder="Submission ID or Trace ID" style="width:220px;" />
          <select id="logLevelFilter">
            <option value="">All levels</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
          <button id="lookupBtn" class="btn btn-primary">Search</button>
        </div>
      </div>
      <div id="recentSubs" style="margin-bottom:0.8rem;"></div>
      <div id="traceView"></div>
      <div id="logsView" style="margin-top:1rem;"></div>
    </section>

    <section class="section-card">
      <h3 style="margin:0 0 0.75rem 0;">3. SLO Alert History</h3>
      <div id="alertsView" class="muted"><em>Connect with read-only token to load alerts.</em></div>
    </section>
  </main>

  <script>
    function esc(v) {
      return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    let token = sessionStorage.getItem('leetkob_obs_token') || '';
    if (token) document.getElementById('obsToken').value = token;
    let autoTimer = null;

    document.getElementById('themeBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
    });

    function spanColor(name, status) {
      if (status === 'error') return '#ef4444';
      if (name.startsWith('http.')) return '#3b82f6';
      if (name.startsWith('queue.')) return '#f59e0b';
      if (name.startsWith('sandbox.')) return '#06b6d4';
      if (name.includes('hard_rules')) return '#10b981';
      if (name.includes('model')) return '#8b5cf6';
      return '#6366f1';
    }

    async function api(url) {
      const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('json') ? await res.json() : await res.text();
      return { ok: res.ok, status: res.status, data };
    }

    async function loadDashboard() {
      if (!token) return;
      const [r, wRes] = await Promise.all([api('/v1/ops/dashboard'), api('/v1/ops/worker')]);
      const statusEl = document.getElementById('authStatus');
      if (!r.ok) {
        statusEl.innerHTML = '<span class="badge err">Auth failed (HTTP ' + esc(r.status) + ')</span> ' + esc(r.data.detail || r.data.title);
        return;
      }
      const d = r.data;
      const workerBadge = wRes.ok
        ? (wRes.data.running ? ' <span class="badge ok">WORKER ON</span>' : ' <span class="badge err">WORKER STOPPED</span>')
        : '';
      statusEl.innerHTML = '<span class="badge ok">Connected (read-only)</span> Updated ' + esc(d.generatedAt);
      const sloBadge = d.slo.ok ? '<span class="badge ok">HEALTHY</span>' : '<span class="badge err">BREACHED</span>';
      const waCeSpikeBadge = (d.slo.activeAlerts || []).some(a => a.rule === 'sandbox_wa_ce_spike')
        ? ' <span class="badge err">SPIKE</span>'
        : '';
      const spendPct = d.model.capUsdPerLab > 0 ? Math.min(100, Math.round((d.model.spendUsd / d.model.capUsdPerLab) * 100)) : 0;

      document.getElementById('dashboardCards').innerHTML =
        '<div class="card"><div class="label">HTTP Traffic</div><div class="metric">' + esc(d.requests.total) + '</div><div class="muted">' + esc(d.requests.ratePerMin) + '/min &middot; 2xx: ' + esc(d.requests.status2xx) + ' &middot; 4xx: ' + esc(d.requests.status4xx) + ' &middot; 5xx: ' + esc(d.requests.status5xx) + ' (' + esc(d.requests.errorRatePct) + '%)</div></div>' +
        '<div class="card"><div class="label">Queue Depth &amp; Oldest Job</div><div class="metric">' + esc(d.queue.depth) + ' queued' + workerBadge + '</div><div class="muted">Active workers: ' + esc(d.queue.processing) + ' &middot; Oldest: ' + esc(d.queue.oldestJobAgeMs) + ' ms</div></div>' +
        '<div class="card"><div class="label">Judge Latency (E2E)</div><div class="metric">p95: ' + esc(d.judge.endToEndP95Ms) + ' ms</div><div class="muted">p50: ' + esc(d.judge.endToEndP50Ms) + ' ms &middot; Sandbox p95: ' + esc(d.judge.p95Ms) + ' ms &middot; Total: ' + esc(d.judge.count) + '<br>WA/CE (5m): ' + esc(d.judge.waCeRate5mPct ?? 0) + '% (' + esc(d.judge.waCeCount5m ?? 0) + '/' + esc(d.judge.waCeSamples5m ?? 0) + ')' + waCeSpikeBadge + '</div></div>' +
        '<div class="card"><div class="label">Model Calls &amp; Latency</div><div class="metric">' + esc(d.model.calls) + ' calls</div><div class="muted">Avg: ' + esc(d.model.avgLatencyMs) + ' ms &middot; Err: ' + esc(d.model.errors) + ' &middot; Timeout: ' + esc(d.model.timeouts) + '</div></div>' +
        '<div class="card"><div class="label">Verdicts &amp; Unsure Share</div><div class="metric">' + esc(d.verdicts.unsureRatePct) + '% unsure</div><div class="muted">Pass: ' + esc(d.verdicts.pass) + ' &middot; Viol: ' + esc(d.verdicts.violation) + ' &middot; Unsure: ' + esc(d.verdicts.unsure) + '</div></div>' +
        '<div class="card"><div class="label">Model Spend vs Cap</div><div class="metric">$' + esc(d.model.spendUsd) + '</div><div class="muted">Cap/lab: $' + esc(d.model.capUsdPerLab) + ' &middot; Tokens: ' + esc(d.model.totalTokens) + '</div><div class="progress"><div class="progress-fill" style="width:' + spendPct + '%;"></div></div></div>' +
        '<div class="card"><div class="label">SLO (' + esc(d.slo.windowMinutes) + 'm window)</div><div class="metric">' + esc(d.slo.compliancePct) + '% ' + sloBadge + '</div><div class="muted">' + esc(d.slo.name) + ' (' + esc(d.slo.sampleCount) + ' samples)</div><div class="progress"><div class="progress-fill" style="width:' + Math.min(100, d.slo.compliancePct) + '%; background:' + (d.slo.ok ? 'var(--green)' : 'var(--red)') + ';"></div></div></div>';

      const labEntries = Object.entries(d.model.spendByLab || {});
      document.getElementById('spendByLab').innerHTML = labEntries.length
        ? '<strong>Spend by Lab:</strong> ' + labEntries.map(([k, v]) => 'Lab #' + esc(k) + ': $' + esc(v) + ' / $' + esc(d.model.capUsdPerLab)).join(' &middot; ')
        : '';

      const [a, recentLogs] = await Promise.all([api('/v1/ops/alerts'), api('/v1/ops/logs?limit=40')]);
      if (a.ok) {
        const list = a.data.alerts || [];
        document.getElementById('alertsView').innerHTML = list.length === 0
          ? '<p class="muted"><em>No alerts recorded yet.</em></p>'
          : '<table><thead><tr><th>Time</th><th>Rule</th><th>Status</th><th>Measured / Threshold</th><th>Detail</th></tr></thead><tbody>' +
            list.map(x => '<tr><td><code>' + esc(x.time) + '</code></td><td><code>' + esc(x.rule) + '</code></td><td><span class="badge ' + (x.status === 'firing' ? 'err' : 'ok') + '">' + esc(x.status) + '</span></td><td>' + esc(x.value) + esc(x.unit) + ' / ' + esc(x.threshold) + esc(x.unit) + '</td><td>' + esc(x.detail) + '</td></tr>').join('') +
            '</tbody></table>';
      }
      if (recentLogs.ok) {
        const subIds = [...new Set((recentLogs.data.entries || []).map(e => e.submissionId).filter(Boolean))].slice(-10).reverse();
        document.getElementById('recentSubs').innerHTML = subIds.length
          ? '<span class="muted">Recent submissions: </span>' + subIds.map(id => '<button class="chip recent-sub-chip" data-id="' + esc(id) + '">Sub #' + esc(id) + '</button>').join('')
          : '';
        document.querySelectorAll('.recent-sub-chip').forEach(btn => {
          btn.addEventListener('click', () => {
            document.getElementById('lookupId').value = btn.getAttribute('data-id');
            lookup();
          });
        });
      }
    }

    async function lookup() {
      const id = document.getElementById('lookupId').value.trim();
      const level = document.getElementById('logLevelFilter').value;
      if (!token || !id) return;
      const isNum = /^[1-9][0-9]*$/.test(id);
      const q = (isNum ? 'submissionId=' : 'traceId=') + encodeURIComponent(id) + (level ? '&level=' + encodeURIComponent(level) : '');
      const [traceRes, logRes] = await Promise.all([
        api('/v1/ops/traces/' + encodeURIComponent(id)),
        api('/v1/ops/logs?' + q)
      ]);
      const traceEl = document.getElementById('traceView');
      if (!traceRes.ok) {
        traceEl.innerHTML = '<p class="muted"><em>No trace found for ' + esc(id) + '.</em></p>';
      } else {
        const spans = traceRes.data.spans || [];
        const minStart = Math.min(...spans.map(s => s.startTimeMs));
        const maxEnd = Math.max(...spans.map(s => s.endTimeMs), minStart + 1);
        const total = maxEnd - minStart;
        traceEl.innerHTML = '<p style="margin:0 0 0.5rem 0;"><strong>Trace ID:</strong> <code>' + esc(traceRes.data.traceId) + '</code> &middot; Total elapsed: <strong>' + esc(total) + ' ms</strong></p>' +
          '<table><thead><tr><th>Span</th><th>Service</th><th>Duration</th><th>Waterfall</th><th>Attributes</th></tr></thead><tbody>' +
          spans.map(s => {
            const left = ((s.startTimeMs - minStart) / total * 100).toFixed(1);
            const width = Math.max(2, ((s.durationMs) / total * 100)).toFixed(1);
            const color = spanColor(s.name, s.status);
            return '<tr><td><code>' + esc(s.name) + '</code></td><td class="muted">' + esc(s.service) + '</td><td><strong>' + esc(s.durationMs) + ' ms</strong></td>' +
              '<td><div class="bar-wrap"><div class="bar" style="left:' + left + '%;width:' + width + '%;background:' + color + ';"></div></div></td>' +
              '<td><code style="font-size:0.74rem;">' + esc(JSON.stringify(s.attributes || {})) + '</code></td></tr>';
          }).join('') + '</tbody></table>';
      }

      const logsEl = document.getElementById('logsView');
      if (!logRes.ok || (logRes.data.entries || []).length === 0) {
        logsEl.innerHTML = '<p class="muted"><em>No matching structured logs.</em></p>';
      } else {
        logsEl.innerHTML = '<div style="margin-bottom:0.4rem;"><strong>Structured Logs (' + esc(logRes.data.count) + ')</strong></div><pre>' +
          logRes.data.entries.map(e => esc(JSON.stringify(e))).join('\\n') + '</pre>';
      }
    }

    document.getElementById('connectBtn').addEventListener('click', () => {
      token = document.getElementById('obsToken').value.trim();
      sessionStorage.setItem('leetkob_obs_token', token);
      loadDashboard();
    });
    document.getElementById('disconnectBtn').addEventListener('click', () => {
      if (autoTimer) {
        clearInterval(autoTimer);
        autoTimer = null;
        document.getElementById('autoBtn').textContent = 'Auto: OFF';
      }
      token = '';
      sessionStorage.removeItem('leetkob_obs_token');
      document.getElementById('obsToken').value = '';
      document.getElementById('dashboardCards').innerHTML = '';
      document.getElementById('spendByLab').innerHTML = '';
      document.getElementById('recentSubs').innerHTML = '';
      document.getElementById('traceView').innerHTML = '';
      document.getElementById('logsView').innerHTML = '';
      document.getElementById('alertsView').innerHTML = '<p class="muted"><em>Connect with read-only token to load alerts.</em></p>';
      document.getElementById('authStatus').innerHTML = '<span class="badge">Signed out</span>';
    });
    document.getElementById('refreshBtn').addEventListener('click', loadDashboard);
    document.getElementById('lookupBtn').addEventListener('click', lookup);
    document.getElementById('promBtn').addEventListener('click', async () => {
      if (!token) return;
      const r = await api('/v1/ops/metrics');
      document.getElementById('logsView').innerHTML = '<div><strong>Prometheus /v1/ops/metrics</strong></div><pre>' + esc(r.data) + '</pre>';
    });
    document.getElementById('autoBtn').addEventListener('click', (ev) => {
      if (autoTimer) {
        clearInterval(autoTimer);
        autoTimer = null;
        ev.target.textContent = 'Auto: OFF';
      } else {
        autoTimer = setInterval(loadDashboard, 5000);
        ev.target.textContent = 'Auto: 5s';
        loadDashboard();
      }
    });
    if (token) loadDashboard();
  </script>
</body>
</html>`;
}
