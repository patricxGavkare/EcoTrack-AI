/**
 * Sustainability Snapshot Report & Export Module (report.js)
 * Generates printable PDF view (@media print) and downloadable .txt sustainability reports.
 */

import { AppState, DOM, formatLocalDate } from './state.js';
import { API } from './api.js';
import { showToast } from './dashboard.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function refresh30DaySummary() {
  const userId = AppState.userProfile.id || 1;
  if (AppState.isOnline) {
    try {
      const data = await API.getSummary(30, userId);
      if (Array.isArray(data)) {
        AppState.summary30Days = data;
      }
    } catch (err) {
      console.warn('Could not load 30-day summary:', err);
    }
  } else {
    AppState.summary30Days = AppState.history || [];
  }

  if (DOM.hist30DayCo2) {
    const sum30 = (AppState.summary30Days || []).reduce((acc, d) => acc + (Number(d.total) || 0), 0);
    DOM.hist30DayCo2.textContent = `${sum30.toFixed(1)} kg`;
  }
}

function buildReportData() {
  const profile = AppState.userProfile || {};
  const hist14 = AppState.history || [];
  const hist30 = (AppState.summary30Days && AppState.summary30Days.length > 0) ? AppState.summary30Days : hist14;
  const acts = AppState.activities || [];

  const todayEntry = hist14[hist14.length - 1] || { total: 0 };
  const last7 = hist14.slice(-7);
  const sum7 = last7.reduce((s, d) => s + (Number(d.total) || 0), 0);
  const sum14 = hist14.reduce((s, d) => s + (Number(d.total) || 0), 0);
  const sum30 = hist30.reduce((s, d) => s + (Number(d.total) || 0), 0);
  const avg14 = hist14.length > 0 ? sum14 / hist14.length : 0;

  const greenScore = (window.AIEngine && acts.length > 0)
    ? window.AIEngine.calculateGreenScore(avg14)
    : { score: '—', rating: 'Awaiting Logs' };

  const missionsState = AppState.missionsState || {};
  const levelInfo = missionsState.levelInfo || { level: 1, title: 'Seedling Explorer', points: profile.greenPoints || 0 };
  const grove = missionsState.grove || { treesGrown: Math.floor((profile.greenPoints || 0) / 100) };
  const tools = AppState.ecoToolSnapshots || {};

  return {
    generatedAt: new Date().toLocaleString('en-IN'),
    userName: profile.name || 'Explorer',
    college: profile.college || 'VIT Pune',
    greenPoints: Number(profile.greenPoints) || 0,
    streakDays: Number(profile.streakDays) || 0,
    levelLabel: `Level ${levelInfo.level} · ${levelInfo.title}`,
    treesGrown: grove.treesGrown || 0,
    greenScore: `${greenScore.score} / 100 (${greenScore.rating})`,
    todayKg: (Number(todayEntry.total) || 0).toFixed(2),
    last7Kg: sum7.toFixed(2),
    last14Kg: sum14.toFixed(2),
    last30Kg: sum30.toFixed(2),
    dailyAvgKg: avg14.toFixed(2),
    activityCount: acts.length,
    tools
  };
}

export function downloadSustainabilityReportTxt() {
  const r = buildReportData();
  const toolLines = Object.entries(r.tools).length > 0
    ? Object.entries(r.tools).map(([k, v]) => `  - ${k}: ${v}`).join('\n')
    : '  - Open Eco Tools calculators to populate custom household estimates.';

  const content = [
    '====================================================================',
    'ECOTRACK AI — PERSONAL SUSTAINABILITY & CARBON SNAPSHOT REPORT',
    '====================================================================',
    `Generated:         ${r.generatedAt}`,
    `Explorer:          ${r.userName} (${r.college})`,
    `Level & Rank:      ${r.levelLabel}`,
    `Eco Points:        ${r.greenPoints} XP | Streak: ${r.streakDays} days`,
    `Virtual Grove:     ${r.treesGrown} virtual tree(s) (milestone counter)`,
    '',
    'CARBON TELEMETRY SUMMARY',
    '--------------------------------------------------------------------',
    `Unified Green Score:  ${r.greenScore}`,
    `Today's Footprint:    ${r.todayKg} kg CO2e`,
    `Last 7 Days Total:    ${r.last7Kg} kg CO2e`,
    `Last 14 Days Total:   ${r.last14Kg} kg CO2e (Daily avg: ${r.dailyAvgKg} kg/day)`,
    `Last 30 Days Total:   ${r.last30Kg} kg CO2e`,
    `Logged Activities:    ${r.activityCount} records`,
    '',
    'ECO TOOLS CALCULATOR SNAPSHOTS',
    '--------------------------------------------------------------------',
    toolLines,
    '',
    'METHODOLOGY & REFERENCES',
    '--------------------------------------------------------------------',
    '  - Grid Electricity: CEA India CO2 Baseline Database v20.0 / IPCC',
    '  - Transport Fuel:   UK DEFRA GHG Conversion Factors',
    '  - Rooftop Solar:    MNRE India / PM Surya Ghar Benchmark & CFA',
    '  - Rainwater & Water:CGWB Runoff Manual & CPHEEO 135 LPCD Norm',
    '  - Recycling:        US EPA WARM Avoided Emissions & DEFRA Scope',
    '  - Product Lookup:   Open Food Facts API v2 (Agribalyse LCA)',
    '====================================================================',
    ''
  ].join('\n');

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ecotrack-sustainability-report-${formatLocalDate()}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('Downloaded sustainability snapshot (.txt).');
}

export function printSustainabilityReport() {
  const container = document.getElementById('printableReportContainer');
  if (container) {
    const r = buildReportData();
    const toolItems = Object.entries(r.tools).map(
      ([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`
    ).join('');
    container.innerHTML = `
      <div class="print-report-sheet">
        <div class="print-report-header">
          <div>
            <h1>EcoTrack AI — Sustainability Report</h1>
            <p>${escapeHtml(r.userName)} · ${escapeHtml(r.college)} · Generated ${escapeHtml(r.generatedAt)}</p>
          </div>
          <div class="print-report-badge">${escapeHtml(r.levelLabel)}</div>
        </div>
        <div class="print-report-kpis">
          <div><span>Green Score</span><strong>${escapeHtml(r.greenScore)}</strong></div>
          <div><span>Today</span><strong>${escapeHtml(r.todayKg)} kg CO₂e</strong></div>
          <div><span>7-Day Total</span><strong>${escapeHtml(r.last7Kg)} kg CO₂e</strong></div>
          <div><span>30-Day Total</span><strong>${escapeHtml(r.last30Kg)} kg CO₂e</strong></div>
          <div><span>Eco Points</span><strong>${r.greenPoints} XP (${r.treesGrown} virtual trees)</strong></div>
          <div><span>Logged Records</span><strong>${r.activityCount} entries</strong></div>
        </div>
        <div class="print-report-section">
          <h3>Household Eco Tools Snapshots</h3>
          <ul>${toolItems || '<li>No calculator snapshots recorded yet.</li>'}</ul>
        </div>
        <p class="print-report-foot">
          Sources: CEA India v20.0, UK DEFRA, IPCC, MNRE PM Surya Ghar, CGWB/CPHEEO, US EPA WARM, Open Food Facts (Agribalyse).
        </p>
      </div>
    `;
  }
  window.print();
}

export function setupReportListeners() {
  DOM.btnExportTxtReport?.addEventListener('click', downloadSustainabilityReportTxt);
  DOM.btnPrintPdfReport?.addEventListener('click', printSustainabilityReport);
  DOM.btnHistoryTxtReport?.addEventListener('click', downloadSustainabilityReportTxt);
  DOM.btnHistoryPrintReport?.addEventListener('click', printSustainabilityReport);
}
