import type { VersionInfo } from "../version.js";

export function renderOpsHtml(version: VersionInfo): string {
  const safeCommit = version.commit.replace(/[^a-zA-Z0-9._-]/g, "");
  const safeTag = version.tag.replace(/[^a-zA-Z0-9._-]/g, "");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LeeTKOB — Observability Console (/ops)</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@picocss/pico@2/css/pico.min.css" />
  <style>
    body { padding: 1.5rem 1rem; max-width: 1280px; margin: 0 auto; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .card { border: 1px solid var(--pico-muted-border-color); border-radius: 8px; padding: 1rem; background: var(--pico-card-background-color); }
    .metric { font-size: 1.6rem; font-weight: bold; }
    .badge { display: inline-block; padding: 0.15rem 0.5rem; border-radius: 4px; font-weight: bold; font-size: 0.8rem; color: #fff; }
    .ok { background: #2e7d32; }
    .warn { background: #ef6c00; }
    .err { background: #c62828; }
    .bar-wrap { background: #e9ecef; height: 14px; border-radius: 4px; overflow: hidden; position: relative; min-width: 180px; }
    .bar { height: 100%; background: #1565c0; position: absolute; }
    .bar.err { background: #c62828; }
    pre { max-height: 360px; overflow-y: auto; font-size: 0.8rem; }
  </style>
</head>
<body>
  <header style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:1rem; border-bottom:2px solid var(--pico-muted-border-color); padding-bottom:1rem; margin-bottom:1.5rem;">
    <div>
      <h2>LeeTKOB · Observability Console</h2>
      <p><small>Read-only Logs, Distributed Traces, Metrics, SLO &amp; Alert History · <a href="/ui">Back to /ui</a> · Commit <code>${safeCommit}</code> (${safeTag})</small></p>
    </div>
    <div style="display:flex; gap:0.5rem; align-items:end;">
      <label style="margin:0;">Read-Only Token (ACCESS.md)
        <input type="password" id="obsToken" placeholder="Enter observer token" style="margin:0; width:240px;" />
      </label>
      <button id="connectBtn" style="margin:0;">Connect</button>
    </div>
  </header>

  <main>
    <div id="authStatus"></div>

    <section>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <h3>1. Live Metrics &amp; SLO Dashboard</h3>
        <button id="refreshBtn" class="outline" style="width:auto;">Refresh Now</button>
      </div>
      <div id="dashboardCards" class="cards"></div>
      <div id="spendByLab"></div>
    </section>

    <hr />

    <section>
      <h3>2. Distributed Trace &amp; Structured Logs by Submission ID</h3>
      <div style="display:flex; gap:0.75rem; flex-wrap:wrap; align-items:end;">
        <label style="margin:0;">Submission ID or Trace ID
          <input type="text" id="lookupId" placeholder="e.g. 100" style="margin:0; width:240px;" />
        </label>
        <button id="lookupBtn" style="margin:0; width:auto;">Search Logs &amp; Trace</button>
      </div>
      <div id="traceView" style="margin-top:1rem;"></div>
      <div id="logsView" style="margin-top:1rem;"></div>
    </section>

    <hr />

    <section>
      <h3>3. SLO Alert History</h3>
      <div id="alertsView"></div>
    </section>
  </main>

  <script>
    function esc(v) {
      return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    let token = sessionStorage.getItem('leetkob_obs_token') || '';
    if (token) document.getElementById('obsToken').value = token;

    async function api(url) {
      const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    }

    async function loadDashboard() {
      if (!token) return;
      const r = await api('/v1/ops/dashboard');
      const statusEl = document.getElementById('authStatus');
      if (!r.ok) {
        statusEl.innerHTML = '<p style="color:red;">Auth failed (HTTP ' + esc(r.status) + '): ' + esc(r.data.detail || r.data.title) + '</p>';
        return;
      }
      statusEl.innerHTML = '<p><small>Connected (read-only) · Updated ' + esc(r.data.generatedAt) + '</small></p>';
      const d = r.data;
      const sloBadge = d.slo.ok ? '<span class="badge ok">SLO OK</span>' : '<span class="badge err">SLO BREACHED</span>';
      document.getElementById('dashboardCards').innerHTML =
        '<div class="card"><small>HTTP Requests</small><div class="metric">' + esc(d.requests.total) + '</div><small>' + esc(d.requests.ratePerMin) + '/min · 4xx: ' + esc(d.requests.status4xx) + ' · 5xx: ' + esc(d.requests.status5xx) + ' (' + esc(d.requests.errorRatePct) + '%)</small></div>' +
        '<div class="card"><small>Queue Depth &amp; Oldest Job</small><div class="metric">' + esc(d.queue.depth) + ' queued</div><small>Processing: ' + esc(d.queue.processing) + ' · Oldest age: ' + esc(d.queue.oldestJobAgeMs) + ' ms</small></div>' +
        '<div class="card"><small>Judge Latency (End-to-End)</small><div class="metric">p95: ' + esc(d.judge.endToEndP95Ms) + ' ms</div><small>p50: ' + esc(d.judge.endToEndP50Ms) + ' ms · Sandbox p95: ' + esc(d.judge.p95Ms) + ' ms · Judged: ' + esc(d.judge.count) + '</small></div>' +
        '<div class="card"><small>Model Calls &amp; Errors</small><div class="metric">' + esc(d.model.calls) + ' calls</div><small>Avg: ' + esc(d.model.avgLatencyMs) + ' ms · Err: ' + esc(d.model.errors) + ' · Timeout: ' + esc(d.model.timeouts) + '</small></div>' +
        '<div class="card"><small>Verdicts &amp; Unsure Share</small><div class="metric">' + esc(d.verdicts.unsureRatePct) + '% unsure</div><small>Pass: ' + esc(d.verdicts.pass) + ' · Viol: ' + esc(d.verdicts.violation) + ' · Unsure: ' + esc(d.verdicts.unsure) + '</small></div>' +
        '<div class="card"><small>Model Spend vs Cap</small><div class="metric">$' + esc(d.model.spendUsd) + '</div><small>Cap/lab: $' + esc(d.model.capUsdPerLab) + ' · Tokens: ' + esc(d.model.totalTokens) + '</small></div>' +
        '<div class="card"><small>SLO (' + esc(d.slo.windowMinutes) + 'm)</small><div class="metric">' + esc(d.slo.compliancePct) + '% ' + sloBadge + '</div><small>' + esc(d.slo.name) + ' (' + esc(d.slo.sampleCount) + ' samples)</small></div>';

      const labEntries = Object.entries(d.model.spendByLab || {});
      document.getElementById('spendByLab').innerHTML = labEntries.length
        ? '<p><small><strong>Spend by Lab:</strong> ' + labEntries.map(([k, v]) => 'Lab #' + esc(k) + ': $' + esc(v) + ' / $' + esc(d.model.capUsdPerLab)).join(' · ') + '</small></p>'
        : '';

      const a = await api('/v1/ops/alerts');
      if (a.ok) {
        const list = a.data.alerts || [];
        document.getElementById('alertsView').innerHTML = list.length === 0
          ? '<p><em>No alerts recorded yet.</em></p>'
          : '<table role="grid"><thead><tr><th>Time</th><th>Rule</th><th>Status</th><th>Measured / Threshold</th><th>Detail</th></tr></thead><tbody>' +
            list.map(x => '<tr><td>' + esc(x.time) + '</td><td><code>' + esc(x.rule) + '</code></td><td><span class="badge ' + (x.status === 'firing' ? 'err' : 'ok') + '">' + esc(x.status) + '</span></td><td>' + esc(x.value) + esc(x.unit) + ' / ' + esc(x.threshold) + esc(x.unit) + '</td><td>' + esc(x.detail) + '</td></tr>').join('') +
            '</tbody></table>';
      }
    }

    async function lookup() {
      const id = document.getElementById('lookupId').value.trim();
      if (!token || !id) return;
      const isNum = /^[1-9][0-9]*$/.test(id);
      const [traceRes, logRes] = await Promise.all([
        api('/v1/ops/traces/' + encodeURIComponent(id)),
        api('/v1/ops/logs?' + (isNum ? 'submissionId=' : 'traceId=') + encodeURIComponent(id))
      ]);
      const traceEl = document.getElementById('traceView');
      if (!traceRes.ok) {
        traceEl.innerHTML = '<p><em>No trace found for ' + esc(id) + '.</em></p>';
      } else {
        const spans = traceRes.data.spans || [];
        const minStart = Math.min(...spans.map(s => s.startTimeMs));
        const maxEnd = Math.max(...spans.map(s => s.endTimeMs), minStart + 1);
        const total = maxEnd - minStart;
        traceEl.innerHTML = '<p><strong>Trace ID:</strong> <code>' + esc(traceRes.data.traceId) + '</code> (Total: ' + esc(total) + ' ms)</p>' +
          '<table role="grid"><thead><tr><th>Span</th><th>Service</th><th>Duration</th><th>Timeline</th><th>Attributes</th></tr></thead><tbody>' +
          spans.map(s => {
            const left = ((s.startTimeMs - minStart) / total * 100).toFixed(1);
            const width = Math.max(2, ((s.durationMs) / total * 100)).toFixed(1);
            return '<tr><td><code>' + esc(s.name) + '</code></td><td>' + esc(s.service) + '</td><td>' + esc(s.durationMs) + ' ms</td>' +
              '<td><div class="bar-wrap"><div class="bar ' + (s.status === 'error' ? 'err' : '') + '" style="left:' + left + '%;width:' + width + '%;"></div></div></td>' +
              '<td><small><code>' + esc(JSON.stringify(s.attributes || {})) + '</code></small></td></tr>';
          }).join('') + '</tbody></table>';
      }

      const logsEl = document.getElementById('logsView');
      if (!logRes.ok || (logRes.data.entries || []).length === 0) {
        logsEl.innerHTML = '<p><em>No logs found for ' + esc(id) + '.</em></p>';
      } else {
        logsEl.innerHTML = '<h4>Structured Logs (' + esc(logRes.data.count) + ')</h4><pre>' +
          logRes.data.entries.map(e => esc(JSON.stringify(e))).join('\\n') + '</pre>';
      }
    }

    document.getElementById('connectBtn').addEventListener('click', () => {
      token = document.getElementById('obsToken').value.trim();
      sessionStorage.setItem('leetkob_obs_token', token);
      loadDashboard();
    });
    document.getElementById('refreshBtn').addEventListener('click', loadDashboard);
    document.getElementById('lookupBtn').addEventListener('click', lookup);
    if (token) loadDashboard();
  </script>
</body>
</html>`;
}

