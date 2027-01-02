import { CLIENT_HELPERS } from "./client-helpers.js";

export interface AppVersionInfo {
  commit: string;
  tag?: string | undefined;
}

export function renderAppHtml(version: AppVersionInfo = { commit: "dev" }): string {
  const safeCommit = version.commit.replace(/[^a-zA-Z0-9._-]/g, "");
  const safeTag = (version.tag ?? "pa5").replace(/[^a-zA-Z0-9._-]/g, "");
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LeeTKOB — C++ Constraint Review &amp; Sandbox Judge</title>
  <style>
    :root {
      --bg: #f6f8fb;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #4f46e5;
      --primary-hover: #4338ca;
      --primary-soft: #eef2ff;
      --green: #16a34a;
      --green-soft: #dcfce7;
      --red: #dc2626;
      --red-soft: #fee2e2;
      --amber: #d97706;
      --amber-soft: #fef3c7;
      --blue: #0284c7;
      --blue-soft: #e0f2fe;
      --code-bg: #0f172a;
      --code-text: #e2e8f0;
      --shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 16px rgba(15, 23, 42, 0.04);
      --radius: 12px;
      --font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: "JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    [data-theme="dark"] {
      --bg: #0b1120;
      --surface: #111827;
      --surface-2: #1e293b;
      --border: #273549;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --primary: #6366f1;
      --primary-hover: #818cf8;
      --primary-soft: rgba(99, 102, 241, 0.16);
      --green: #4ade80;
      --green-soft: rgba(22, 163, 74, 0.18);
      --red: #f87171;
      --red-soft: rgba(220, 38, 38, 0.2);
      --amber: #fbbf24;
      --amber-soft: rgba(217, 119, 6, 0.2);
      --blue: #38bdf8;
      --blue-soft: rgba(2, 132, 199, 0.2);
      --code-bg: #020617;
      --code-text: #e2e8f0;
      --shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--font-sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    a { color: var(--primary); text-decoration: none; }
    a:hover { text-decoration: underline; }

    /* Topbar */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: color-mix(in srgb, var(--surface) 88%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1320px;
      margin: 0 auto;
      padding: 0.75rem 1.25rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.7rem;
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: linear-gradient(135deg, #4f46e5, #06b6d4);
      display: grid;
      place-items: center;
      color: #fff;
      font-weight: 800;
      font-size: 0.95rem;
      letter-spacing: -0.04em;
      box-shadow: 0 4px 12px rgba(79, 70, 229, 0.28);
    }
    .brand-title { font-weight: 700; font-size: 1.05rem; letter-spacing: -0.02em; }
    .brand-sub { font-size: 0.78rem; color: var(--muted); }
    .topbar-controls {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .control-group {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    .control-group label {
      font-size: 0.68rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      font-weight: 600;
    }
    select, input[type="text"], input[type="password"], input[type="number"], input[type="datetime-local"], textarea {
      font-family: var(--font-sans);
      font-size: 0.875rem;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.45rem 0.7rem;
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    select:focus, input:focus, textarea:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px var(--primary-soft);
    }
    textarea { width: 100%; resize: vertical; }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 0.5rem 0.95rem;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
      font-family: var(--font-sans);
    }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
    .btn-outline { background: var(--surface); color: var(--text); border-color: var(--border); }
    .btn-outline:hover:not(:disabled) { background: var(--surface-2); }
    .btn-success { background: var(--green); color: #fff; }
    .btn-danger { background: var(--red); color: #fff; }
    .btn-sm { padding: 0.3rem 0.65rem; font-size: 0.78rem; border-radius: 6px; }
    .icon-btn {
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 8px;
      padding: 0.45rem 0.7rem;
      cursor: pointer;
      font-size: 0.82rem;
      font-weight: 600;
    }

    /* Main Layout */
    main {
      max-width: 1320px;
      width: 100%;
      margin: 1.5rem auto;
      padding: 0 1.25rem;
      flex: 1;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.25rem 1.4rem;
      box-shadow: var(--shadow);
      margin-bottom: 1.25rem;
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .card-title { margin: 0; font-size: 1.05rem; font-weight: 700; letter-spacing: -0.01em; }
    .muted { color: var(--muted); font-size: 0.84rem; }

    /* KPI Strip */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 0.9rem;
      margin-bottom: 1.25rem;
    }
    .kpi {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1rem 1.15rem;
      box-shadow: var(--shadow);
    }
    .kpi-label { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.55rem; font-weight: 800; margin-top: 0.25rem; letter-spacing: -0.02em; }
    .kpi-sub { font-size: 0.78rem; color: var(--muted); margin-top: 0.15rem; }

    /* Tabs */
    .tabs {
      display: flex;
      gap: 0.4rem;
      border-bottom: 1px solid var(--border);
      margin-bottom: 1.25rem;
      flex-wrap: wrap;
    }
    .tab-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      padding: 0.65rem 1rem;
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      margin-bottom: -1px;
    }
    .tab-btn.active {
      color: var(--primary);
      border-bottom-color: var(--primary);
    }
    .pill-count {
      background: var(--surface-2);
      color: var(--text);
      border-radius: 999px;
      padding: 0.1rem 0.45rem;
      font-size: 0.72rem;
      font-weight: 700;
    }

    /* Badges */
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
      letter-spacing: 0.01em;
    }
    .badge-pass { background: var(--green-soft); color: var(--green); }
    .badge-violation { background: var(--red-soft); color: var(--red); }
    .badge-unsure { background: var(--amber-soft); color: var(--amber); }
    .badge-ac { background: var(--blue-soft); color: var(--blue); }
    .badge-wa { background: var(--red-soft); color: var(--red); }
    .badge-neutral { background: var(--surface-2); color: var(--muted); }

    /* Split Grids */
    .split-2 {
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.25fr);
      gap: 1.25rem;
      align-items: start;
    }
    .form-grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.85rem;
      margin-bottom: 0.9rem;
    }
    .field { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.85rem; }
    .field label { font-size: 0.82rem; font-weight: 600; }

    /* Code Editor & Evidence */
    .code-editor {
      font-family: var(--font-mono);
      font-size: 0.84rem;
      line-height: 1.55;
      background: var(--code-bg);
      color: var(--code-text);
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 0.9rem 1rem;
      min-height: 280px;
      tab-size: 2;
    }
    .evidence-box {
      background: var(--code-bg);
      color: #fca5a5;
      border-left: 3px solid var(--red);
      border-radius: 6px;
      padding: 0.45rem 0.7rem;
      margin: 0.35rem 0;
      font-family: var(--font-mono);
      font-size: 0.8rem;
      white-space: pre-wrap;
      overflow-x: auto;
    }
    .notice-box {
      background: var(--primary-soft);
      border-left: 4px solid var(--primary);
      border-radius: 8px;
      padding: 0.8rem 1rem;
      margin: 0.9rem 0;
      font-size: 0.84rem;
    }

    /* Tables */
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }
    th {
      text-align: left;
      padding: 0.65rem 0.75rem;
      font-size: 0.73rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      border-bottom: 1px solid var(--border);
      background: var(--surface-2);
    }
    td {
      padding: 0.75rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    tr:last-child td { border-bottom: none; }

    /* Real-time SSE Stepper */
    .stepper {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.85rem 1rem;
      background: var(--surface-2);
      border-radius: 10px;
      border: 1px solid var(--border);
      margin-top: 0.85rem;
      flex-wrap: wrap;
    }
    .step {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--muted);
    }
    .step-dot {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      background: var(--border);
      color: var(--muted);
      display: grid;
      place-items: center;
      font-size: 0.72rem;
      font-weight: 700;
    }
    .step.active { color: var(--primary); }
    .step.active .step-dot { background: var(--primary); color: #fff; box-shadow: 0 0 0 4px var(--primary-soft); }
    .step.done { color: var(--green); }
    .step.done .step-dot { background: var(--green); color: #fff; }
    .step-line { flex: 1; min-width: 24px; height: 2px; background: var(--border); }
    .step-line.done { background: var(--green); }

    /* Submission / Mark Card */
    .sub-card {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 1rem 1.15rem;
      margin-bottom: 0.85rem;
      background: var(--surface-2);
    }
    .mark-pill {
      font-size: 1.15rem;
      font-weight: 800;
      padding: 0.25rem 0.75rem;
      border-radius: 10px;
      background: var(--primary-soft);
      color: var(--primary);
    }
    .timeline-item {
      border-left: 2px solid var(--border);
      padding-left: 0.65rem;
      margin: 0.4rem 0;
      font-size: 0.78rem;
      color: var(--muted);
    }

    /* Dialog Modal & Toast */
    dialog {
      border: 1px solid var(--border);
      border-radius: 14px;
      background: var(--surface);
      color: var(--text);
      padding: 1.4rem;
      max-width: 480px;
      width: calc(100% - 2rem);
      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35);
    }
    dialog::backdrop { background: rgba(15, 23, 42, 0.55); backdrop-filter: blur(3px); }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1rem; }
    .toast-stack {
      position: fixed;
      bottom: 1.25rem;
      right: 1.25rem;
      z-index: 50;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      max-width: 360px;
    }
    .toast {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-left: 4px solid var(--primary);
      border-radius: 10px;
      padding: 0.75rem 1rem;
      font-size: 0.84rem;
      box-shadow: var(--shadow);
    }
    .toast.ok { border-left-color: var(--green); }
    .toast.err { border-left-color: var(--red); }

    footer {
      border-top: 1px solid var(--border);
      background: var(--surface);
      padding: 0.9rem 1.25rem;
      font-size: 0.8rem;
      color: var(--muted);
    }
    .footer-inner {
      max-width: 1320px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    @media (max-width: 900px) {
      .split-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-logo">&lt;/&gt;</div>
        <div>
          <div class="brand-title">LeeTKOB <span class="badge badge-ac">${safeTag}</span></div>
          <div class="brand-sub">Hard Rules &middot; Verified LLM &middot; Human Gate &middot; Appeals &middot; Real-Time SSE</div>
        </div>
      </div>

      <div class="topbar-controls">
        <div class="control-group">
          <label for="userSelect">Sign in as</label>
          <select id="userSelect" onchange="onPresetSelect()">
            <option value="tok-ta-a">ta_a &middot; TA (Class 1 &mdash; NMLT 23CTT1)</option>
            <option value="tok-ta-b">ta_b &middot; TA (Class 2 &mdash; NMLT 23CTT2)</option>
            <option value="tok-stu1">stu1 &middot; Student (Class 1)</option>
            <option value="tok-stu2">stu2 &middot; Student (Class 1)</option>
            <option value="tok-admin">admin &middot; Admin</option>
            <option value="__custom__" selected>Custom token (ACCESS.md)</option>
          </select>
        </div>
        <div class="control-group">
          <label for="customTokenInput">ACCESS.md Token</label>
          <div style="display:flex; gap:0.35rem;">
            <input type="password" id="customTokenInput" placeholder="Paste bearer token..." style="width:155px;" />
            <button type="button" class="btn btn-outline btn-sm" onclick="applyCustomToken()">Sign In</button>
            <button type="button" id="signOutBtn" class="btn btn-outline btn-sm" onclick="signOut()">Sign Out</button>
          </div>
        </div>
        <div class="control-group">
          <label for="labSelect">Active Lab</label>
          <select id="labSelect" onchange="selectLab()"></select>
        </div>
        <a href="/ops" class="btn btn-outline btn-sm">Observability /ops</a>
        <button id="themeToggle" class="icon-btn" type="button" title="Toggle Dark/Light Theme">Theme</button>
      </div>
    </div>
  </header>

  <main>
    <!-- TA WORKSPACE -->
    <div id="taSection">
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">TA Scope</div>
          <div class="kpi-value" id="taClassLabel">Class 1</div>
          <div class="kpi-sub">Class-isolated labs &amp; queues (FAQ-01)</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Pending Reviews</div>
          <div class="kpi-value" id="kpiPendingReviews">0</div>
          <div class="kpi-sub" id="kpiSampleSub">Violations, unsures &amp; 10% pass sample</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Open Appeals</div>
          <div class="kpi-value" id="kpiPendingAppeals">0</div>
          <div class="kpi-sub">Post-publish student appeals (FAQ-13)</div>
        </div>
        <div class="kpi" style="display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div class="kpi-label">Publication Gate (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12" target="_blank" rel="noopener">FAQ-12</a>)</div>
            <div id="publishStatus" class="kpi-sub" style="margin-top:0.3rem;">Ready after close &amp; 0 pending reviews.</div>
          </div>
          <div style="display:flex; gap:0.4rem; margin-top:0.6rem;">
            <button id="closeLabNowBtn" type="button" onclick="closeLabNow()" class="btn btn-outline btn-sm" style="flex:1;">Close Now</button>
            <button type="button" onclick="publishLab()" class="btn btn-primary btn-sm" style="flex:1;">Publish Marks</button>
          </div>
        </div>
      </div>

      <div class="tabs">
        <button class="tab-btn active" data-tab="reviews" onclick="switchTaTab('reviews')">
          Review Queue <span class="pill-count" id="tabReviewsCount">0</span>
        </button>
        <button class="tab-btn" data-tab="appeals" onclick="switchTaTab('appeals')">
          Appeals Queue <span class="pill-count" id="tabAppealsCount">0</span>
        </button>
        <button class="tab-btn" data-tab="create" onclick="switchTaTab('create')">
          + Create Lab
        </button>
      </div>

      <!-- TA Tab 1: Review Queue -->
      <div id="taTabReviews" class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">TA Review Queue</h3>
            <div class="muted">Verdicts appear with exact evidence lines &amp; TA-declared deductions. Hidden from students until Publish (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08" target="_blank" rel="noopener">FAQ-08</a>).</div>
          </div>
          <button class="btn btn-outline btn-sm" onclick="fetchReviewQueue()">Refresh</button>
        </div>
        <div id="reviewQueueContainer">
          <p class="muted"><em>Loading review queue...</em></p>
        </div>
      </div>

      <!-- TA Tab 2: Appeals Queue -->
      <div id="taTabAppeals" class="card" style="display:none;">
        <div class="card-header">
          <div>
            <h3 class="card-title">Post-Publish Appeals (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13" target="_blank" rel="noopener">FAQ-13</a> / <a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14" target="_blank" rel="noopener">FAQ-14</a>)</h3>
            <div class="muted">Accepting removes the deduction and updates the published mark immediately with an audit trail. TAs may reopen a rejected appeal with a reason (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12" target="_blank" rel="noopener">FAQ-12</a>).</div>
          </div>
          <button class="btn btn-outline btn-sm" onclick="fetchAppealsQueue()">Refresh</button>
        </div>
        <div id="appealsQueueContainer">
          <p class="muted"><em>Loading appeals...</em></p>
        </div>
      </div>

      <!-- TA Tab 3: Create Lab -->
      <div id="taTabCreate" class="card" style="display:none;">
        <div class="card-header">
          <div>
            <h3 class="card-title">Create a New Lab in Your Class</h3>
            <div class="muted">Load any problem's <code>statement.md</code>, <code>constraints.json</code>, and <code>tests/*.in</code> + <code>*.out</code>. Every field stays editable before creating.</div>
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="labClassId">Class ID</label>
            <input type="number" id="labClassId" min="1" step="1" />
          </div>
          <div class="field">
            <label for="labName">Lab Name</label>
            <input type="text" id="labName" placeholder="Lab 1 — Sorting" />
          </div>
          <div class="field">
            <label for="labClosesAt">Closes At</label>
            <input type="datetime-local" id="labClosesAt" />
          </div>
          <div class="field">
            <label for="labCostCapUsd">Cost Cap USD (optional, G4)</label>
            <input type="number" id="labCostCapUsd" min="0.0001" step="any" placeholder="Default 0.20 (e.g. 0.001)" />
          </div>
        </div>

        <div class="split-2">
          <div>
            <div class="field">
              <label for="labStatementFile">Statement (<code>statement.md</code>)</label>
              <input type="file" id="labStatementFile" accept=".md,.txt,text/markdown,text/plain" />
              <textarea id="labStatement" rows="7" placeholder="Problem statement (Markdown)"></textarea>
            </div>
            <div class="field">
              <label for="labTestFiles">Test Cases (select every <code>.in</code> and <code>.out</code>)</label>
              <input type="file" id="labTestFiles" accept=".in,.out" multiple />
              <div id="labTestsPreview" class="muted"><em>No test files chosen.</em></div>
            </div>
          </div>
          <div>
            <div class="field">
              <label for="labConstraintsFile">Constraints (<code>constraints.json</code>)</label>
              <input type="file" id="labConstraintsFile" accept=".json,application/json" />
              <textarea id="labConstraints" rows="7" placeholder='[{ "id": "C1", "text": "Do not call ...", "deduction": 3 }]'></textarea>
              <div id="labConstraintsPreview"></div>
            </div>
          </div>
        </div>

        <div style="display:flex; align-items:center; gap:1rem; flex-wrap:wrap;">
          <button id="createLabButton" class="btn btn-primary">Create Lab</button>
          <div id="labCreatedStatus"></div>
        </div>
      </div>
    </div>

    <!-- STUDENT PORTAL -->
    <div id="studentSection" style="display:none;">
      <div class="split-2">
        <!-- Left: Lab Problem Statement & FAQ-06 -->
        <div>
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Student Portal (<span id="studentUserLabel">stu1</span>)</h3>
              <span class="badge badge-neutral">C++17 &middot; Sandbox</span>
            </div>
            <div id="studentLabDetails">
              <p class="muted"><em>Select an open lab in your class.</em></p>
            </div>
            <div class="notice-box">
              <strong>Review Notice (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-06" target="_blank" rel="noopener">FAQ-06</a>):</strong>
              Your code compiles and runs inside an isolated Docker sandbox, then passes hard rules and an AI constraint check.
              Only the statement, constraints, and code with comments, names, and student IDs stripped are sent to the model.
              The model never sets deductions; your TA reviews verdicts before marks are published.
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">My Submissions, Published Marks &amp; Appeals</h3>
              <button class="btn btn-outline btn-sm" onclick="fetchMySubmissions()">Refresh</button>
            </div>
            <div id="studentSubmissionsContainer">
              <p class="muted"><em>No submissions yet.</em></p>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Submit Appeal by Submission ID (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13" target="_blank" rel="noopener">FAQ-13</a> / <a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14" target="_blank" rel="noopener">FAQ-14</a>)</h3>
                <div class="muted">Appeal a deducted constraint on your published submission. Early appeals before Publish (<code>409</code>) and cross-student appeals (<code>404</code>) are refused by contract.</div>
              </div>
            </div>
            <div class="form-grid-3">
              <div class="field" style="margin-bottom:0;">
                <label for="directAppealSubId">Submission ID</label>
                <input type="number" id="directAppealSubId" min="1" step="1" placeholder="e.g. 101" />
              </div>
              <div class="field" style="margin-bottom:0;">
                <label for="directAppealConstraintId">Constraint ID</label>
                <input type="text" id="directAppealConstraintId" placeholder="e.g. C1" />
              </div>
            </div>
            <div class="field">
              <label for="directAppealReason">Explanation (at least one sentence)</label>
              <textarea id="directAppealReason" rows="2" placeholder="Explain why your code satisfies this constraint..."></textarea>
            </div>
            <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" onclick="submitDirectAppeal()">Submit Appeal Request</button>
              <div id="directAppealStatus" class="muted"></div>
            </div>
          </div>
        </div>

        <!-- Right: Code Editor + Real-time SSE Judge Pipeline -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">C++ Submission Editor</h3>
              <div class="muted" id="codeSizeMeter">0 / 65,536 bytes (FAQ-05)</div>
            </div>
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              Load .cpp file
              <input type="file" id="codeFile" accept=".cpp,.cc,.cxx,.h,.hpp,text/plain" style="display:none;" />
            </label>
          </div>
          <textarea id="codeEditor" class="code-editor" rows="14" placeholder="// Paste or load your C++17 solution here..."></textarea>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.85rem; flex-wrap:wrap; gap:0.5rem;">
            <span class="muted">Status updates live via Server-Sent Events (no reload).</span>
            <button onclick="submitStudentCode()" class="btn btn-primary">Submit Code to Queue</button>
          </div>
          <div id="submissionResult"></div>
        </div>
      </div>
    </div>

    <!-- ADMIN CONSOLE (F1: dedicated Admin screen, Q1: live worker control) -->
    <div id="adminSection" style="display:none;">
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">Admin Scope</div>
          <div class="kpi-value">All Classes</div>
          <div class="kpi-sub">Read-only oversight across classes; TA grading actions stay restricted (403)</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Total Labs</div>
          <div class="kpi-value" id="adminTotalLabs">0</div>
          <div class="kpi-sub">Visible across Class 1 &amp; Class 2</div>
        </div>
        <div class="kpi" style="display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div class="kpi-label">Judge Worker (Rule Q1)</div>
            <div style="margin-top:0.3rem;"><span id="adminWorkerBadge" class="badge badge-pass">Running</span></div>
            <div id="adminWorkerQueueSub" class="kpi-sub">Queue depth: 0</div>
          </div>
          <button id="adminWorkerToggleBtn" type="button" onclick="toggleWorkerAdmin()" class="btn btn-outline btn-sm" style="margin-top:0.6rem; width:100%;">Stop Worker</button>
        </div>
        <div class="kpi" style="display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div class="kpi-label">Observability (F11)</div>
            <div class="kpi-sub" style="margin-top:0.3rem;">Structured logs, cross-queue traces, metrics &amp; SLO alerts.</div>
          </div>
          <a href="/ops" class="btn btn-primary btn-sm" style="margin-top:0.6rem; width:100%;">Open /ops Console</a>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">System-Wide Labs Overview</h3>
            <div class="muted">All labs across classes with closing windows and per-lab LLM cost caps.</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="refreshAdminView()">Refresh</button>
        </div>
        <div id="adminLabsTableContainer"><p class="muted"><em>Loading labs...</em></p></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Appeals Audit View (Selected Lab)</h3>
            <div class="muted">Read-only view of student appeals and TA decision audit trails (<code>appeals.md</code> &sect;4).</div>
          </div>
        </div>
        <div id="adminAppealsContainer"><p class="muted"><em>Select a lab to inspect appeals.</em></p></div>
      </div>
    </div>

    <!-- OBSERVER / AUTH STATUS BANNER -->
    <div id="observerSection" class="card" style="display:none;">
      <h3 class="card-title" id="observerBannerTitle">Read-Only Observer Session</h3>
      <p class="muted" id="observerBannerBody" style="margin:0.5rem 0 0.9rem 0;"></p>
      <a href="/ops" class="btn btn-primary btn-sm">Open Observability Console (/ops)</a>
    </div>
  </main>

  <!-- Accessible Reusable Action Modal -->
  <dialog id="actionModal">
    <h3 id="modalTitle" style="margin:0 0 0.4rem 0; font-size:1.05rem;"></h3>
    <p id="modalSubtitle" class="muted" style="margin:0 0 0.9rem 0;"></p>
    <div id="modalBody"></div>
    <div id="modalError" style="color:var(--red); font-size:0.82rem; margin-top:0.4rem;"></div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline btn-sm" id="modalCancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="modalConfirm">Submit</button>
    </div>
  </dialog>

  <div id="toastStack" class="toast-stack"></div>

  <footer>
    <div class="footer-inner">
      <div>LeeTKOB &middot; Release <code>${safeTag}</code> &middot; Commit <code id="appVersionCommit">${safeCommit}</code></div>
      <div style="display:flex; gap:1rem;">
        <a href="/v1/version">/v1/version</a>
        <a href="/ops">/ops</a>
      </div>
    </div>
  </footer>

  <script>
${CLIENT_HELPERS}
    const POLL_INTERVAL_MS = 800;
    const POLL_MAX_ATTEMPTS = 150;
    let activeToken = 'tok-ta-a';
    let currentUser = { id: 10, role: 'ta', classIds: [1] };
    let currentLabId = null;
    let cachedLabs = [];
    let adminWorkerRunning = true;
    let chosenTests = null;

    // Theme persistence
    const savedTheme = localStorage.getItem('leetkob_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    document.getElementById('themeToggle').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('leetkob_theme', next);
    });

    function showToast(msg, kind) {
      const stack = document.getElementById('toastStack');
      const div = document.createElement('div');
      div.className = 'toast ' + (kind || '');
      div.textContent = msg;
      stack.appendChild(div);
      setTimeout(() => div.remove(), 4200);
    }

    function openModal(opts) {
      return new Promise((resolve) => {
        const dlg = document.getElementById('actionModal');
        document.getElementById('modalTitle').textContent = opts.title || '';
        document.getElementById('modalSubtitle').textContent = opts.subtitle || '';
        document.getElementById('modalBody').innerHTML = opts.bodyHtml || '';
        document.getElementById('modalError').textContent = '';
        const confirmBtn = document.getElementById('modalConfirm');
        const cancelBtn = document.getElementById('modalCancel');
        confirmBtn.textContent = opts.confirmLabel || 'Confirm';

        const finish = (val) => {
          confirmBtn.onclick = null;
          cancelBtn.onclick = null;
          dlg.oncancel = null;
          if (dlg.open) dlg.close();
          resolve(val);
        };
        cancelBtn.onclick = () => finish(null);
        dlg.oncancel = () => finish(null);
        confirmBtn.onclick = () => {
          const res = opts.onConfirm ? opts.onConfirm(dlg) : true;
          if (res && res.error) {
            document.getElementById('modalError').textContent = res.error;
            return;
          }
          finish(res);
        };
        dlg.showModal();
      });
    }

    function switchTaTab(name) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === name));
      document.getElementById('taTabReviews').style.display = name === 'reviews' ? 'block' : 'none';
      document.getElementById('taTabAppeals').style.display = name === 'appeals' ? 'block' : 'none';
      document.getElementById('taTabCreate').style.display = name === 'create' ? 'block' : 'none';
    }

    function readFileText(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
      });
    }

    async function refreshLabs(preferredId) {
      const select = document.getElementById('labSelect');
      const res = await fetch('/v1/labs', { headers: { 'Authorization': 'Bearer ' + activeToken } });
      currentLabId = null;
      if (!res.ok) {
        select.innerHTML = '';
        return;
      }
      const data = await res.json();
      const labs = data.labs || [];
      cachedLabs = labs;
      select.innerHTML = labs.length
        ? labs.map(l => '<option value="' + escapeHtml(l.id) + '">#' + escapeHtml(l.id) + ' &mdash; ' + escapeHtml(l.name || 'Lab') + '</option>').join('')
        : '<option value="">(No labs in class)</option>';
      currentLabId = pickLabId(labs, preferredId);
      if (currentLabId !== null) select.value = String(currentLabId);
    }

    async function loadSelectedLabDetails() {
      const container = document.getElementById('studentLabDetails');
      if (!currentLabId) {
        container.innerHTML = '<p class="muted"><em>No lab available in your class yet.</em></p>';
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId, {
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      if (!res.ok) {
        container.innerHTML = '<p class="muted"><em>Lab unavailable for your class.</em></p>';
        return;
      }
      const lab = await res.json();
      const cHtml = (lab.constraints || []).map(c =>
        '<li style="margin:0.35rem 0;"><strong>' + escapeHtml(c.id) + '</strong> <span class="badge badge-violation">-' + escapeHtml(c.deduction) + ' pts</span> &mdash; ' + escapeHtml(c.text) + '</li>'
      ).join('');
      container.innerHTML =
        '<div style="margin-bottom:0.65rem;">' +
          '<h4 style="margin:0 0 0.35rem 0;">' + escapeHtml(lab.name || 'Lab') + '</h4>' +
          '<div style="white-space:pre-wrap; font-size:0.88rem; background:var(--surface-2); padding:0.75rem; border-radius:8px; border:1px solid var(--border);">' + escapeHtml(lab.statement || '') + '</div>' +
        '</div>' +
        '<ul style="padding-left:1.2rem; margin:0.5rem 0; font-size:0.85rem;">' + cHtml + '</ul>';
    }

    async function selectLab() {
      const val = Number(document.getElementById('labSelect').value);
      currentLabId = Number.isInteger(val) && val > 0 ? val : null;
      if (currentUser.role === 'ta') {
        await Promise.all([fetchReviewQueue(), fetchAppealsQueue()]);
      } else if (currentUser.role === 'admin') {
        await refreshAdminView();
      } else if (currentUser.role === 'student') {
        await Promise.all([loadSelectedLabDetails(), fetchMySubmissions()]);
      }
    }

    function onPresetSelect() {
      const val = document.getElementById('userSelect').value;
      if (val === '__custom__') {
        document.getElementById('customTokenInput').focus();
        return;
      }
      sessionStorage.removeItem('leetkob_custom_token');
      document.getElementById('customTokenInput').value = '';
      switchUser(val);
    }

    function applyCustomToken() {
      const tok = document.getElementById('customTokenInput').value.trim();
      if (!tok) {
        showToast('Paste a bearer token from ACCESS.md first.', 'err');
        return;
      }
      sessionStorage.setItem('leetkob_custom_token', tok);
      document.getElementById('userSelect').value = '__custom__';
      switchUser(tok);
    }

    function signOut() {
      sessionStorage.removeItem('leetkob_custom_token');
      activeToken = '';
      currentLabId = null;
      cachedLabs = [];
      document.getElementById('customTokenInput').value = '';
      document.getElementById('userSelect').value = '__custom__';
      document.getElementById('labSelect').innerHTML = '';
      switchUser('__custom__');
      showToast('Signed out.', 'ok');
    }

    async function switchUser(overrideToken) {
      const storedCustom = sessionStorage.getItem('leetkob_custom_token');
      if (overrideToken) {
        activeToken = overrideToken;
      } else if (storedCustom) {
        activeToken = storedCustom;
        document.getElementById('userSelect').value = '__custom__';
        document.getElementById('customTokenInput').value = storedCustom;
      } else {
        activeToken = document.getElementById('userSelect').value;
      }

      // No token yet (first visit on a deployment whose tokens come from ACCESS.md): ask, do not fail.
      if (!activeToken || activeToken === '__custom__') {
        document.getElementById('taSection').style.display = 'none';
        document.getElementById('studentSection').style.display = 'none';
        document.getElementById('adminSection').style.display = 'none';
        document.getElementById('observerSection').style.display = 'block';
        document.getElementById('observerBannerTitle').textContent = 'Sign in';
        document.getElementById('observerBannerBody').textContent = 'Paste a role token from ACCESS.md in the box above and press Sign In.';
        return;
      }

      let meRes;
      try {
        meRes = await fetch('/v1/me', { headers: { 'Authorization': 'Bearer ' + activeToken } });
      } catch (err) {
        showToast('Network error while checking /v1/me.', 'err');
        return;
      }

      if (!meRes.ok) {
        document.getElementById('taSection').style.display = 'none';
        document.getElementById('studentSection').style.display = 'none';
        document.getElementById('adminSection').style.display = 'none';
        document.getElementById('observerSection').style.display = 'block';
        document.getElementById('observerBannerTitle').textContent = 'Authentication Failed (HTTP ' + meRes.status + ')';
        document.getElementById('observerBannerBody').textContent = 'The current bearer token was rejected. Paste a valid role token from ACCESS.md above.';
        showToast('Authentication failed (401). Check your bearer token.', 'err');
        return;
      }

      currentUser = await meRes.json();
      const isTa = currentUser.role === 'ta';
      const isAdmin = currentUser.role === 'admin';
      const isStudent = currentUser.role === 'student';
      const isObserver = currentUser.role === 'observer';

      document.getElementById('taSection').style.display = isTa ? 'block' : 'none';
      document.getElementById('adminSection').style.display = isAdmin ? 'block' : 'none';
      document.getElementById('studentSection').style.display = isStudent ? 'block' : 'none';
      document.getElementById('observerSection').style.display = isObserver ? 'block' : 'none';

      if (isObserver) {
        document.getElementById('labSelect').innerHTML = '<option value="">(Observer read-only)</option>';
        document.getElementById('observerBannerTitle').textContent = 'Read-Only Observer (#' + currentUser.id + ')';
        document.getElementById('observerBannerBody').textContent = 'Observer tokens are strictly isolated from lab & grading endpoints (403). Use /ops to inspect logs, traces, metrics, and SLO alerts.';
        return;
      }

      await refreshLabs();
      const clsList = currentUser.classIds || [];
      if (isTa) {
        document.getElementById('taClassLabel').innerText = clsList.length
          ? 'Class ' + clsList.join(', ')
          : 'No Class';
        document.getElementById('labClassId').value = clsList.length ? String(clsList[0]) : '';
        await Promise.all([fetchReviewQueue(), fetchAppealsQueue()]);
      } else if (isAdmin) {
        await refreshAdminView();
      } else if (isStudent) {
        document.getElementById('studentUserLabel').innerText =
          'Student #' + currentUser.id + (clsList.length ? ' \u00b7 Class ' + clsList.join(', ') : '');
        await Promise.all([loadSelectedLabDetails(), fetchMySubmissions()]);
      }
    }

    function defaultClosesAt() {
      const d = new Date(Date.now() + 86400000);
      d.setSeconds(0, 0);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }

    function renderConstraintsPreview() {
      const el = document.getElementById('labConstraintsPreview');
      const text = document.getElementById('labConstraints').value;
      if (!text.trim()) { el.innerHTML = ''; return null; }
      const parsed = parseConstraintsJson(text);
      if (!parsed.ok) {
        el.innerHTML = '<small style="color:var(--red);">' + escapeHtml(parsed.error) + '</small>';
        return null;
      }
      el.innerHTML = '<ul style="padding-left:1.1rem; font-size:0.82rem; margin:0.4rem 0;">' + parsed.value.map(c =>
        '<li><strong>' + escapeHtml(c.id) + '</strong> <span class="badge badge-violation">-' + escapeHtml(c.deduction) + ' pts</span> ' + escapeHtml(c.text) + '</li>'
      ).join('') + '</ul>';
      return parsed.value;
    }

    async function onTestFilesChosen(ev) {
      const el = document.getElementById('labTestsPreview');
      const files = Array.from(ev.target.files || []);
      const read = await Promise.all(files.map(async f => ({ name: f.name, text: await readFileText(f) })));
      const paired = pairTestFiles(read);
      chosenTests = paired.ok ? paired.value : null;
      el.innerHTML = paired.ok
        ? '<small>' + paired.value.length + ' paired tests: ' + paired.value.map(t =>
            '<span class="badge badge-neutral">' + escapeHtml(t.name) + ' (' + t.input.length + 'B/' + t.expectedOutput.length + 'B)</span>'
          ).join(' ') + '</small>'
        : '<small style="color:var(--red);">' + escapeHtml(paired.error) + '</small>';
    }

    async function postJson(url, body) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      let data = {};
      try { data = await res.json(); } catch (err) { /* non-JSON */ }
      return { ok: res.ok, status: res.status, data };
    }

    async function createLab() {
      const statusEl = document.getElementById('labCreatedStatus');
      const fail = (msg) => { statusEl.innerHTML = '<span style="color:var(--red); font-size:0.84rem;">' + escapeHtml(msg) + '</span>'; };

      const classId = Number(document.getElementById('labClassId').value);
      const name = document.getElementById('labName').value.trim();
      const statement = document.getElementById('labStatement').value;
      const closesRaw = document.getElementById('labClosesAt').value;
      const closesAt = closesRaw ? new Date(closesRaw) : null;
      const rawCap = document.getElementById('labCostCapUsd').value.trim();
      let costCapUsd;
      if (rawCap !== '') {
        const parsedCap = Number(rawCap);
        if (!Number.isFinite(parsedCap) || parsedCap <= 0) {
          return fail('Cost cap USD must be a positive number (e.g. 0.001).');
        }
        costCapUsd = parsedCap;
      }
      if (!Number.isInteger(classId) || classId < 1) return fail('Class id must be a positive integer.');
      if (!name) return fail('Give the lab a name.');
      if (!statement.trim()) return fail('Load or type the statement.');
      if (!closesAt || Number.isNaN(closesAt.getTime())) return fail('Choose when the lab closes.');
      const parsedConstraints = parseConstraintsJson(document.getElementById('labConstraints').value);
      if (!parsedConstraints.ok) return fail('Constraints: ' + parsedConstraints.error);
      if (!chosenTests) return fail('Tests: choose the matching .in and .out files.');

      const button = document.getElementById('createLabButton');
      button.disabled = true;
      statusEl.innerHTML = '<span class="muted">Creating lab...</span>';
      try {
        const labPayload = { classId, name, statement, closesAt: closesAt.toISOString() };
        if (costCapUsd !== undefined) labPayload.costCapUsd = costCapUsd;
        const lab = await postJson('/v1/labs', labPayload);
        if (!lab.ok) return fail('Lab not created: ' + (lab.data.detail || lab.data.title || lab.status));
        const labId = lab.data.id;

        for (const c of parsedConstraints.value) {
          const r = await postJson('/v1/labs/' + labId + '/constraints', c);
          if (!r.ok) return fail('Lab #' + labId + ' created, but constraint ' + c.id + ' was refused: ' + (r.data.detail || r.status));
        }
        for (const t of chosenTests) {
          const r = await postJson('/v1/labs/' + labId + '/tests', { input: t.input, expectedOutput: t.expectedOutput });
          if (!r.ok) return fail('Lab #' + labId + ' created, but test ' + t.name + ' was refused: ' + (r.data.detail || r.status));
        }

        await refreshLabs(labId);
        statusEl.innerHTML = '<span style="color:var(--green); font-weight:600; font-size:0.85rem;">&#10003; Lab #' + escapeHtml(labId) + ' created (' + parsedConstraints.value.length + ' constraints, ' + chosenTests.length + ' tests).</span>';
        showToast('Lab #' + labId + ' created successfully.', 'ok');
        switchTaTab('reviews');
        await Promise.all([fetchReviewQueue(), fetchAppealsQueue()]);
      } catch (err) {
        fail('Network error while creating the lab.');
      } finally {
        button.disabled = false;
      }
    }

    document.getElementById('labStatementFile').addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (f) document.getElementById('labStatement').value = await readFileText(f);
    });
    document.getElementById('labConstraintsFile').addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (f) document.getElementById('labConstraints').value = await readFileText(f);
      renderConstraintsPreview();
    });
    document.getElementById('labConstraints').addEventListener('input', renderConstraintsPreview);
    document.getElementById('labTestFiles').addEventListener('change', onTestFilesChosen);
    document.getElementById('createLabButton').addEventListener('click', createLab);
    document.getElementById('codeFile').addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (f) {
        document.getElementById('codeEditor').value = await readFileText(f);
        updateCodeSizeMeter();
      }
    });
    function updateCodeSizeMeter() {
      const bytes = new TextEncoder().encode(document.getElementById('codeEditor').value).length;
      const el = document.getElementById('codeSizeMeter');
      el.textContent = bytes.toLocaleString() + ' / 65,536 bytes (FAQ-05)';
      el.style.color = bytes > 65536 ? 'var(--red)' : 'var(--muted)';
    }
    document.getElementById('codeEditor').addEventListener('input', updateCodeSizeMeter);
    document.getElementById('labClosesAt').value = defaultClosesAt();

    function renderLiveSubmissionStatus(resultEl, sub) {
      const isJudging = sub.status === 'judging';
      const isJudged = sub.status === 'judged';
      const s1 = isJudging || isJudged ? 'done' : 'active';
      const s2 = isJudged ? 'done' : (isJudging ? 'active' : '');
      const s3 = isJudged ? 'done' : '';
      const badge = isJudged ? testVerdictBadge(sub.testVerdict) : null;
      resultEl.innerHTML =
        '<div class="stepper">' +
          '<div class="step ' + s1 + '"><span class="step-dot">1</span> Queued</div>' +
          '<div class="step-line ' + (isJudging || isJudged ? 'done' : '') + '"></div>' +
          '<div class="step ' + s2 + '"><span class="step-dot">2</span> Judging in Sandbox</div>' +
          '<div class="step-line ' + (isJudged ? 'done' : '') + '"></div>' +
          '<div class="step ' + s3 + '"><span class="step-dot">3</span> ' +
            (isJudged ? 'Judged: <span class="badge ' + badge.cls + '">' + escapeHtml(badge.label) + '</span>' : 'Final Result') +
          '</div>' +
        '</div>' +
        '<p class="muted" style="margin:0.5rem 0 0 0;">Submission #' + escapeHtml(sub.id) +
          (isJudged
            ? ' complete. Notice (<a href="https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08" target="_blank" rel="noopener">FAQ-08</a>): constraint reviews stay hidden until your TA publishes marks.'
            : ' streaming live updates via SSE (no reload needed)...') +
        '</p>';
    }

    async function streamSubmissionStatus(subId, resultEl) {
      try {
        const res = await fetch('/v1/submissions/' + encodeURIComponent(subId) + '/events', {
          headers: { 'Authorization': 'Bearer ' + activeToken, 'Accept': 'text/event-stream' }
        });
        if (!res.ok || !res.body) throw new Error('SSE unavailable');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;
        while (!finished) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true });
          const frames = buffer.split('\\n\\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataLine = frame.split('\\n').find(l => l.startsWith('data: '));
            if (!dataLine) continue;
            const payload = JSON.parse(dataLine.slice(6));
            renderLiveSubmissionStatus(resultEl, payload);
            if (payload.status === 'judged') {
              finished = true;
              showToast('Submission #' + subId + ' judged: ' + (payload.testVerdict || 'done'), 'ok');
              await fetchMySubmissions();
              break;
            }
          }
        }
        return finished;
      } catch (err) {
        return false;
      }
    }

    async function submitStudentCode() {
      const code = document.getElementById('codeEditor').value;
      if (!code.trim()) { showToast('Please paste or load C++ code first.', 'err'); return; }
      const resultEl = document.getElementById('submissionResult');
      if (currentLabId === null) {
        showToast('No lab is open in your class yet.', 'err');
        return;
      }

      resultEl.innerHTML = '<p class="muted">Submitting to queue...</p>';
      const res = await fetch('/v1/labs/' + currentLabId + '/submissions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const data = await res.json();
      if (!res.ok) {
        resultEl.innerHTML = '<p style="color:var(--red); font-size:0.85rem;">Error: ' + escapeHtml(data.detail || data.title || res.status) + '</p>';
        showToast(data.detail || 'Submission refused', 'err');
        return;
      }

      const subId = data.id;
      renderLiveSubmissionStatus(resultEl, { id: subId, status: data.status || 'queued' });
      await fetchMySubmissions();

      const sseDone = await streamSubmissionStatus(subId, resultEl);
      if (sseDone) return;

      let attempts = 0;
      const interval = setInterval(async () => {
        attempts++;
        const fail = (msg) => {
          clearInterval(interval);
          resultEl.innerHTML = '<p style="color:var(--red);">Submission #' + escapeHtml(subId) + ': ' + escapeHtml(msg) + '</p>';
        };
        try {
          const sRes = await fetch('/v1/submissions/' + encodeURIComponent(subId), {
            headers: { 'Authorization': 'Bearer ' + activeToken }
          });
          if (!sRes.ok) return fail('could not read status (HTTP ' + sRes.status + ').');
          const sub = await sRes.json();
          renderLiveSubmissionStatus(resultEl, sub);
          if (sub.status === 'judged') {
            clearInterval(interval);
            await fetchMySubmissions();
          } else if (attempts >= POLL_MAX_ATTEMPTS) {
            fail('still not judged after 2 minutes.');
          }
        } catch (err) {
          fail('network error while checking status.');
        }
      }, POLL_INTERVAL_MS);
    }

    async function fetchMySubmissions() {
      const el = document.getElementById('studentSubmissionsContainer');
      if (currentLabId === null) {
        el.innerHTML = '<p class="muted"><em>Select a lab to view your submissions.</em></p>';
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId + '/my-submissions', {
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      if (!res.ok) {
        el.innerHTML = '<p class="muted"><em>Unable to load submissions.</em></p>';
        return;
      }
      const data = await res.json();
      const subs = data.submissions || [];
      if (subs.length === 0) {
        el.innerHTML = '<p class="muted"><em>No submissions in Lab #' + escapeHtml(currentLabId) + ' yet.</em></p>';
        return;
      }
      let html = '';
      for (const s of subs) {
        const badge = testVerdictBadge(s.testVerdict);
        html += '<div class="sub-card"><div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">' +
          '<div><strong>Submission #' + escapeHtml(s.id) + '</strong> ' +
            '<span class="badge ' + (s.status === 'judged' ? 'badge-pass' : 'badge-unsure') + '">' + escapeHtml(s.status) + '</span> ' +
            (s.testVerdict ? '<span class="badge ' + badge.cls + '">' + escapeHtml(badge.label) + '</span>' : '') +
          '</div>' +
          (s.published && s.review ? '<span class="mark-pill">' + escapeHtml(s.review.mark) + ' / ' + escapeHtml(s.review.maxMark) + '</span>' : '<span class="badge badge-neutral">Unpublished</span>') +
        '</div>';

        if (!s.published) {
          html += '<p class="muted" style="margin:0.5rem 0 0 0;">Marks &amp; constraint reviews are hidden until Publish (FAQ-08). Appeals open after Publish.</p>';
        } else if (s.review) {
          html += '<div class="muted" style="margin:0.4rem 0 0.6rem 0;">Total deduction: <strong>-' + escapeHtml(s.review.totalDeduction) + ' pts</strong> (FAQ-11)</div>';
          const appealByConstraint = {};
          for (const a of (s.appeals || [])) appealByConstraint[a.constraintId] = a;
          for (const c of (s.review.constraints || [])) {
            const ap = appealByConstraint[c.constraintId];
            html += '<div style="padding:0.55rem 0.7rem; background:var(--surface); border:1px solid var(--border); border-radius:8px; margin-bottom:0.45rem;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.4rem;">' +
                '<div><strong>' + escapeHtml(c.constraintId) + '</strong> <span class="badge ' + (c.verdict === 'pass' ? 'badge-pass' : 'badge-violation') + '">' + escapeHtml(c.verdict) + '</span>' +
                (c.deduction > 0 ? ' <span class="muted">(-' + escapeHtml(c.deduction) + ' pts)</span>' : '') + '</div>' +
                (!ap && c.verdict === 'violation'
                  ? '<button class="btn btn-outline btn-sm student-appeal-btn" data-sub="' + escapeHtml(s.id) + '" data-cid="' + escapeHtml(c.constraintId) + '">Appeal Deduction</button>'
                  : '') +
              '</div>';
            for (const ev of (c.evidence || [])) {
              html += '<div class="evidence-box">L' + escapeHtml(ev.line) + ' | ' + escapeHtml(ev.text) + '</div>';
            }
            if (ap) {
              const aCls = ap.status === 'accepted' ? 'badge-pass' : (ap.status === 'rejected' ? 'badge-violation' : 'badge-unsure');
              html += '<div style="margin-top:0.4rem; font-size:0.82rem;">Appeal #' + escapeHtml(ap.id) + ': <span class="badge ' + aCls + '">' + escapeHtml(ap.status) + '</span>' +
                (ap.decisionReason ? ' &mdash; <em>TA reason: ' + escapeHtml(ap.decisionReason) + '</em>' : ' &mdash; awaiting TA decision') + '</div>';
            }
            html += '</div>';
          }
        }
        html += '</div>';
      }
      el.innerHTML = html;
      el.querySelectorAll('.student-appeal-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          submitAppeal(btn.getAttribute('data-sub'), btn.getAttribute('data-cid'));
        });
      });
    }

    async function submitAppeal(subId, constraintId) {
      const result = await openModal({
        title: 'Appeal Deduction (' + constraintId + ')',
        subtitle: 'Submission #' + subId + ' — explain clearly why your code satisfies this constraint (FAQ-13). Each deduction can be appealed once (FAQ-14).',
        confirmLabel: 'Submit Appeal',
        bodyHtml: '<div class="field"><label for="modalReason">Explanation</label><textarea id="modalReason" rows="4" placeholder="Write at least one sentence explaining why your code did not violate the constraint..."></textarea></div>',
        onConfirm: (dlg) => {
          const reason = dlg.querySelector('#modalReason').value.trim();
          if (!reason) return { error: 'Please enter a non-empty explanation.' };
          return { reason };
        }
      });
      if (!result) return;
      const res = await fetch('/v1/submissions/' + encodeURIComponent(subId) + '/appeals', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ constraintId, reason: result.reason })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('Appeal refused: ' + (data.detail || data.title || res.status), 'err');
        return;
      }
      showToast('Appeal #' + data.id + ' submitted.', 'ok');
      await fetchMySubmissions();
    }

    async function submitDirectAppeal() {
      const statusEl = document.getElementById('directAppealStatus');
      const subId = document.getElementById('directAppealSubId').value.trim();
      const constraintId = document.getElementById('directAppealConstraintId').value.trim();
      const reason = document.getElementById('directAppealReason').value.trim();
      if (!subId || !constraintId || !reason) {
        statusEl.innerHTML = '<span style="color:var(--red);">Enter Submission ID, Constraint ID, and an explanation.</span>';
        return;
      }
      const res = await fetch('/v1/submissions/' + encodeURIComponent(subId) + '/appeals', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ constraintId, reason })
      });
      let data = {};
      try { data = await res.json(); } catch (err) { /* ignore */ }
      if (!res.ok) {
        const msg = 'HTTP ' + res.status + ' (' + (data.title || 'Refused') + '): ' + (data.detail || '');
        statusEl.innerHTML = '<span style="color:var(--red); font-weight:600;">' + escapeHtml(msg) + '</span>';
        showToast(msg, 'err');
        return;
      }
      statusEl.innerHTML = '<span style="color:var(--green); font-weight:600;">&#10003; Appeal #' + escapeHtml(data.id) + ' created (' + escapeHtml(data.status) + ').</span>';
      showToast('Appeal #' + data.id + ' submitted.', 'ok');
      await fetchMySubmissions();
    }

    async function fetchReviewQueue() {
      const el = document.getElementById('reviewQueueContainer');
      if (currentLabId === null) {
        document.getElementById('kpiPendingReviews').textContent = '0';
        document.getElementById('tabReviewsCount').textContent = '0';
        el.innerHTML = '<p class="muted"><em>No lab in your class yet. Switch to "+ Create Lab" to create one.</em></p>';
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId + '/reviews', {
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      if (!res.ok) {
        document.getElementById('kpiPendingReviews').textContent = '—';
        el.innerHTML = '<p style="color:var(--red);">Unable to load review queue (HTTP ' + escapeHtml(res.status) + '). Cross-class access is refused (404).</p>';
        return;
      }
      const data = await res.json();
      document.getElementById('kpiPendingReviews').textContent = String(data.pendingCount ?? 0);
      document.getElementById('tabReviewsCount').textContent = String(data.pendingCount ?? 0);
      document.getElementById('kpiSampleSub').textContent = data.sampleDrawn
        ? '10% pass sample drawn (' + (data.passesNotQueued || 0) + ' unsampled)'
        : 'Pass sample draws once closed & judged';

      if (!data.items || data.items.length === 0) {
        el.innerHTML = '<p class="muted"><em>No queued verdicts for Lab #' + escapeHtml(currentLabId) + '.</em></p>';
        return;
      }

      let html = '<div class="table-wrap"><table><thead><tr>' +
        '<th>Sub</th><th>Constraint</th><th>Verdict</th><th>Source</th><th>Deduction</th><th>Evidence</th><th>Action</th>' +
        '</tr></thead><tbody>';

      for (const item of data.items) {
        const vClass = item.verdict === 'pass' ? 'badge-pass' : (item.verdict === 'violation' ? 'badge-violation' : 'badge-unsure');
        let evHtml = '<span class="muted">none</span>';
        if (item.evidence && item.evidence.length > 0) {
          evHtml = item.evidence.map(e =>
            '<div class="evidence-box">L' + escapeHtml(e.line) + ' | ' + escapeHtml(e.text) + '</div>'
          ).join('');
        }
        const reasonNote = item.unsureReason
          ? '<div class="muted" style="margin-top:0.25rem; font-size:0.76rem;">' + escapeHtml(item.unsureReason) +
            (item.unsureDetail ? ': ' + escapeHtml(item.unsureDetail) : '') + '</div>'
          : '';

        const actionHtml = item.reviewed
          ? '<span class="badge badge-pass">&#10003; Confirmed</span>'
          : (item.verdict === 'unsure'
              ? '<div style="display:flex; gap:0.35rem; flex-wrap:wrap;"><button class="btn btn-outline btn-sm review-btn" data-sub="' + escapeHtml(item.submissionId) + '" data-cid="' + escapeHtml(item.constraintId) + '" data-verdict="pass">Confirm Pass</button>' +
                '<button class="btn btn-danger btn-sm review-viol-btn" data-sub="' + escapeHtml(item.submissionId) + '" data-cid="' + escapeHtml(item.constraintId) + '">Mark Violation</button></div>'
              : '<button class="btn btn-outline btn-sm review-btn" data-sub="' + escapeHtml(item.submissionId) + '" data-cid="' + escapeHtml(item.constraintId) + '" data-verdict="' + escapeHtml(item.verdict) + '">Confirm</button>');

        html += '<tr>' +
          '<td><strong>#' + escapeHtml(item.submissionId) + '</strong></td>' +
          '<td><strong>' + escapeHtml(item.constraintId) + '</strong></td>' +
          '<td><span class="badge ' + vClass + '">' + escapeHtml(item.verdict) + '</span>' + reasonNote + '</td>' +
          '<td><span class="badge badge-neutral">' + escapeHtml(item.decidedBy) + '</span></td>' +
          '<td><strong>-' + escapeHtml(item.deduction) + '</strong></td>' +
          '<td>' + evHtml + '</td>' +
          '<td>' + actionHtml + '</td>' +
        '</tr>';
      }
      html += '</tbody></table></div>';
      el.innerHTML = html;

      el.querySelectorAll('.review-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          approveReview(btn.getAttribute('data-sub'), btn.getAttribute('data-cid'), btn.getAttribute('data-verdict'));
        });
      });
      el.querySelectorAll('.review-viol-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          markViolationWithEvidence(btn.getAttribute('data-sub'), btn.getAttribute('data-cid'));
        });
      });
    }

    async function fetchAppealsQueue() {
      const el = document.getElementById('appealsQueueContainer');
      if (currentLabId === null) {
        document.getElementById('kpiPendingAppeals').textContent = '0';
        document.getElementById('tabAppealsCount').textContent = '0';
        el.innerHTML = '<p class="muted"><em>No lab selected.</em></p>';
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId + '/appeals', {
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      if (!res.ok) {
        el.innerHTML = '<p style="color:var(--red);">Unable to load appeals (HTTP ' + escapeHtml(res.status) + ').</p>';
        return;
      }
      const data = await res.json();
      const appeals = data.appeals || [];
      const pendingCount = appeals.filter(a => a.status === 'pending').length;
      document.getElementById('kpiPendingAppeals').textContent = String(pendingCount);
      document.getElementById('tabAppealsCount').textContent = String(appeals.length);
      if (appeals.length === 0) {
        el.innerHTML = '<p class="muted"><em>No appeals submitted for Lab #' + escapeHtml(currentLabId) + '.</em></p>';
        return;
      }
      let html = '<div class="table-wrap"><table><thead><tr>' +
        '<th>Appeal</th><th>Submission</th><th>Student Reason</th><th>Status &amp; Audit History</th><th>Action</th>' +
        '</tr></thead><tbody>';
      for (const ap of appeals) {
        const aCls = ap.status === 'accepted' ? 'badge-pass' : (ap.status === 'rejected' ? 'badge-violation' : 'badge-unsure');
        const histHtml = (ap.history || []).map(h =>
          '<div class="timeline-item"><strong>' + escapeHtml(h.decision) + '</strong> by TA #' + escapeHtml(h.decidedBy) +
          ' (' + escapeHtml(h.previousMark) + ' &rarr; ' + escapeHtml(h.newMark) + ') &middot; ' + escapeHtml(h.decidedAt) +
          '<div>' + escapeHtml(h.reason) + '</div></div>'
        ).join('');
        let actions = '';
        if (ap.status === 'pending') {
          actions =
            '<div style="display:flex; gap:0.35rem; flex-wrap:wrap;"><button class="btn btn-success btn-sm appeal-decide-btn" data-id="' + escapeHtml(ap.id) + '" data-decision="accepted">Accept</button>' +
            '<button class="btn btn-danger btn-sm appeal-decide-btn" data-id="' + escapeHtml(ap.id) + '" data-decision="rejected">Reject</button></div>';
        } else if (ap.status === 'rejected') {
          actions =
            '<button class="btn btn-primary btn-sm appeal-decide-btn" data-id="' + escapeHtml(ap.id) + '" data-decision="accepted">Reopen &amp; Accept (FAQ-12)</button>';
        } else {
          actions = '<span class="badge badge-pass">&#10003; Accepted</span>';
        }
        html += '<tr>' +
          '<td><strong>#' + escapeHtml(ap.id) + '</strong></td>' +
          '<td>Sub #' + escapeHtml(ap.submissionId) + ' &middot; <strong>' + escapeHtml(ap.constraintId) + '</strong> <span class="badge badge-violation">-' + escapeHtml(ap.deduction) + '</span></td>' +
          '<td>' + escapeHtml(ap.reason) + '</td>' +
          '<td><span class="badge ' + aCls + '">' + escapeHtml(ap.status) + '</span>' + histHtml + '</td>' +
          '<td>' + actions + '</td>' +
        '</tr>';
      }
      html += '</tbody></table></div>';
      el.innerHTML = html;
      el.querySelectorAll('.appeal-decide-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          decideAppealUi(btn.getAttribute('data-id'), btn.getAttribute('data-decision'));
        });
      });
    }

    async function decideAppealUi(appealId, decision) {
      const result = await openModal({
        title: (decision === 'accepted' ? 'Accept' : 'Reject') + ' Appeal #' + appealId,
        subtitle: 'A written TA reason is mandatory and logged in the immutable audit trail (FAQ-12 / FAQ-13).',
        confirmLabel: decision === 'accepted' ? 'Accept Appeal' : 'Reject Appeal',
        bodyHtml: '<div class="field"><label for="modalDecisionReason">TA Decision Reason</label><textarea id="modalDecisionReason" rows="3" placeholder="Explain your decision for the student and audit log..."></textarea></div>',
        onConfirm: (dlg) => {
          const reason = dlg.querySelector('#modalDecisionReason').value.trim();
          if (!reason) return { error: 'TA reason is required.' };
          return { reason };
        }
      });
      if (!result) return;
      const res = await fetch('/v1/labs/' + currentLabId + '/appeals/' + encodeURIComponent(appealId), {
        method: 'PUT',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason: result.reason })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('Error: ' + (data.detail || data.title || res.status), 'err');
        return;
      }
      showToast('Appeal #' + appealId + ' ' + decision + ' (mark: ' + data.mark + '/10).', 'ok');
      await Promise.all([fetchAppealsQueue(), fetchReviewQueue()]);
    }

    async function markViolationWithEvidence(subId, constrId) {
      const result = await openModal({
        title: 'Mark Violation (' + constrId + ')',
        subtitle: 'Submission #' + subId + ' — FAQ-09 requires citing an offending 1-based line number and source line.',
        confirmLabel: 'Save Violation',
        bodyHtml:
          '<div class="field"><label for="modalEvLine">Line number (1-based)</label><input type="number" id="modalEvLine" min="1" step="1" placeholder="e.g. 12" /></div>' +
          '<div class="field"><label for="modalEvText">Exact offending source line</label><input type="text" id="modalEvText" placeholder="e.g. std::sort(a.begin(), a.end());" /></div>',
        onConfirm: (dlg) => {
          const line = Number(dlg.querySelector('#modalEvLine').value);
          const text = dlg.querySelector('#modalEvText').value.trim();
          if (!Number.isInteger(line) || line < 1) return { error: 'Enter a positive integer line number.' };
          if (!text) return { error: 'Enter the exact offending line text.' };
          return { line, text };
        }
      });
      if (!result) return;
      const res = await fetch('/v1/labs/' + currentLabId + '/reviews/' + encodeURIComponent(subId) + '/' + encodeURIComponent(constrId), {
        method: 'PUT',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ verdict: 'violation', evidence: [{ line: result.line, text: result.text }] })
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.detail || 'Update failed', 'err');
        return;
      }
      showToast('Marked ' + constrId + ' as violation with evidence.', 'ok');
      await fetchReviewQueue();
    }

    async function approveReview(subId, constrId, verdict) {
      const res = await fetch('/v1/labs/' + currentLabId + '/reviews/' + encodeURIComponent(subId) + '/' + encodeURIComponent(constrId), {
        method: 'PUT',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ verdict })
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.detail || 'Could not confirm review', 'err');
        return;
      }
      showToast('Confirmed #' + subId + ' ' + constrId + ' (' + verdict + ').', 'ok');
      await fetchReviewQueue();
    }

    async function closeLabNow() {
      if (currentLabId === null) {
        showToast('No lab selected to close.', 'err');
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId + '/close', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      let data = {};
      try { data = await res.json(); } catch (err) { /* ignore */ }
      if (res.ok) {
        document.getElementById('publishStatus').innerHTML = '<span style="color:var(--blue); font-weight:600;">Submission window closed. Review remaining verdicts, then Publish.</span>';
        showToast('Lab #' + currentLabId + ' submission window closed.', 'ok');
        await fetchReviewQueue();
      } else {
        document.getElementById('publishStatus').innerHTML = '<span style="color:var(--red);">' + escapeHtml(data.detail || data.title || ('HTTP ' + res.status)) + '</span>';
        showToast('Close refused: ' + (data.detail || data.title || res.status), 'err');
      }
    }

    async function refreshAdminView() {
      document.getElementById('adminTotalLabs').textContent = String(cachedLabs.length);
      const tableEl = document.getElementById('adminLabsTableContainer');
      if (cachedLabs.length === 0) {
        tableEl.innerHTML = '<p class="muted"><em>No labs created yet across any class.</em></p>';
      } else {
        tableEl.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Lab ID</th><th>Class</th><th>Name</th><th>Closes At</th><th>Cost Cap (USD)</th></tr></thead><tbody>' +
          cachedLabs.map(l => '<tr><td><strong>#' + escapeHtml(l.id) + '</strong></td><td>Class ' + escapeHtml(l.classId) + '</td><td>' + escapeHtml(l.name || 'Lab') + '</td><td><code>' + escapeHtml(l.closesAt) + '</code></td><td>' + (l.costCapUsd !== undefined ? '$' + escapeHtml(l.costCapUsd) : '<span class="muted">default ($0.20)</span>') + '</td></tr>').join('') +
          '</tbody></table></div>';
      }

      try {
        const wRes = await fetch('/v1/ops/worker', { headers: { 'Authorization': 'Bearer ' + activeToken } });
        if (wRes.ok) {
          const w = await wRes.json();
          adminWorkerRunning = Boolean(w.running);
          const badge = document.getElementById('adminWorkerBadge');
          badge.className = 'badge ' + (adminWorkerRunning ? 'badge-pass' : 'badge-violation');
          badge.textContent = adminWorkerRunning ? 'Running' : 'Stopped';
          document.getElementById('adminWorkerQueueSub').textContent = 'Queue depth: ' + (w.queueDepth ?? 0) + ' \u00b7 Active: ' + (w.processing ?? 0);
          document.getElementById('adminWorkerToggleBtn').textContent = adminWorkerRunning ? 'Stop Worker' : 'Start Worker';
        }
      } catch (err) { /* ignore */ }

      const appEl = document.getElementById('adminAppealsContainer');
      if (currentLabId === null) {
        appEl.innerHTML = '<p class="muted"><em>No lab selected.</em></p>';
        return;
      }
      const aRes = await fetch('/v1/labs/' + currentLabId + '/appeals', {
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      if (!aRes.ok) {
        appEl.innerHTML = '<p class="muted"><em>Unable to load appeals (HTTP ' + escapeHtml(aRes.status) + ').</em></p>';
        return;
      }
      const aData = await aRes.json();
      const appeals = aData.appeals || [];
      if (appeals.length === 0) {
        appEl.innerHTML = '<p class="muted"><em>No appeals submitted for Lab #' + escapeHtml(currentLabId) + '.</em></p>';
      } else {
        appEl.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Appeal</th><th>Sub / Constraint</th><th>Status</th><th>Student Reason</th><th>Decision History</th></tr></thead><tbody>' +
          appeals.map(ap => {
            const cls = ap.status === 'accepted' ? 'badge-pass' : (ap.status === 'rejected' ? 'badge-violation' : 'badge-unsure');
            const hist = (ap.history || []).map(h => '<div class="timeline-item"><strong>' + escapeHtml(h.decision) + '</strong> by TA #' + escapeHtml(h.decidedBy) + ' (' + escapeHtml(h.previousMark) + ' &rarr; ' + escapeHtml(h.newMark) + '): ' + escapeHtml(h.reason) + '</div>').join('');
            return '<tr><td><strong>#' + escapeHtml(ap.id) + '</strong></td><td>Sub #' + escapeHtml(ap.submissionId) + ' &middot; <strong>' + escapeHtml(ap.constraintId) + '</strong></td><td><span class="badge ' + cls + '">' + escapeHtml(ap.status) + '</span></td><td>' + escapeHtml(ap.reason) + '</td><td>' + (hist || '<span class="muted">Pending</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
    }

    async function toggleWorkerAdmin() {
      const action = adminWorkerRunning ? 'stop' : 'start';
      const res = await fetch('/v1/ops/worker/' + action, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken }
      });
      let data = {};
      try { data = await res.json(); } catch (err) { /* ignore */ }
      if (!res.ok) {
        showToast('Worker control refused: ' + (data.detail || data.title || res.status), 'err');
        return;
      }
      showToast(data.running ? 'Judge worker started — draining queued submissions.' : 'Judge worker stopped — new submissions stay queued (Rule Q1).', 'ok');
      await refreshAdminView();
    }

    async function publishLab() {
      if (currentLabId === null) {
        showToast('No lab in this class to publish.', 'err');
        return;
      }
      const res = await fetch('/v1/labs/' + currentLabId + '/publish', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + activeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true })
      });
      const data = await res.json();
      if (res.ok) {
        document.getElementById('publishStatus').innerHTML = '<span style="color:var(--green); font-weight:700;">&#10003; Published!</span>';
        showToast('Lab #' + currentLabId + ' marks published.', 'ok');
        await fetchAppealsQueue();
      } else {
        document.getElementById('publishStatus').innerHTML = '<span style="color:var(--red);">' + escapeHtml(data.detail || data.title) + '</span>';
        showToast('Publish refused: ' + (data.detail || data.title), 'err');
      }
    }

    switchUser();
  </script>
</body>
</html>`;
}
