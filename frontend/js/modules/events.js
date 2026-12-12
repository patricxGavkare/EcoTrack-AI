/**
 * UI Event Listeners Module (events.js)
 * Manages tab transitions, range toggles, what-if sliders, and activity deletions.
 */

import { AppState, DOM } from './state.js';
import { Storage } from './storage.js';
import { API } from './api.js';
import {
  showToast,
  renderKPIs,
  renderHistorySummary,
  renderActivityTable,
  renderTodayMiniList,
  renderBadges,
  renderChallenges,
  renderLeaderboard,
  refreshLeaderboard,
  runMLEstimateFromForm,
  updateFuturePredictions,
  refreshSummaryAndCharts
} from './dashboard.js';
import { setupModalEvents } from './modals.js';
import { renderFactorTransparency } from './eco-tools.js';
import { refreshMissions } from './missions.js';
import { refresh30DaySummary } from './report.js';

/**
 * Apple-Style Tab Switcher
 */
export function switchTab(tabKey) {
  const tabMap = {
    'dashboard': DOM.tabDashboard,
    'logger': DOM.tabLogger,
    'eco-tools': DOM.tabEcoTools,
    'ai-simulator': DOM.tabAiSimulator,
    'history': DOM.tabHistory,
    'leaderboard': DOM.tabLeaderboard
  };

  if (!tabMap[tabKey]) return;

  if (tabKey === 'leaderboard') {
    renderLeaderboard();
    refreshLeaderboard();
  } else if (tabKey === 'eco-tools') {
    renderFactorTransparency();
  } else if (tabKey === 'dashboard') {
    refreshMissions();
  } else if (tabKey === 'history') {
    refresh30DaySummary();
  }

  // 1. Update Segmented Nav Buttons
  document.querySelectorAll('.nav-segment-btn').forEach(btn => {
    if (btn.dataset.tab === tabKey) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // 2. Hide all tabs, show active with smooth fade
  document.querySelectorAll('.tab-view').forEach(view => {
    view.classList.remove('active');
  });
  tabMap[tabKey].classList.add('active');

  // 3. Smooth scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });

  // 4. Force Chart.js to recalculate dimensions cleanly
  if (window.CarbonCharts && typeof window.CarbonCharts.resizeAll === 'function') {
    window.CarbonCharts.resizeAll();
  }
}

// 300ms Debouncer for simulator slider events
let debounceTimer = null;
function debouncedUpdatePredictions() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    updateFuturePredictions();
  }, 300);
}

/**
 * Setup All Application UI Event Listeners
 */
export function setupEventListeners() {
  // 1. Setup Modals and Profile Dropdowns
  setupModalEvents(switchTab);

  // 1b. Light / Dark Theme Toggle (Apple Light default)
  const btnThemeToggle = document.getElementById('btnThemeToggle');
  btnThemeToggle?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    Storage.set('ecotrack_theme', next);
    if (window.CarbonCharts && typeof window.CarbonCharts.refreshTheme === 'function') {
      window.CarbonCharts.refreshTheme();
    }
  });

  // 2. Time Range Toggle (7D / 14D) — scoped to [data-range] so History mode toggles don't collide
  const rangeBtns = document.querySelectorAll('.btn-range-toggle[data-range]');
  rangeBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      rangeBtns.forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      AppState.timeRange = parseInt(e.currentTarget.dataset.range, 10) || 7;
      if (window.CarbonCharts) {
        window.CarbonCharts.renderTrendChart(AppState.history, AppState.timeRange);
      }
    });
  });

  // 3. What-If Simulator Sliders (Debounced ~300ms)
  DOM.sliderTransport?.addEventListener('input', (e) => {
    AppState.whatIfModifiers.transportReduction = parseInt(e.target.value, 10);
    if (DOM.valSliderTransport) DOM.valSliderTransport.textContent = `${AppState.whatIfModifiers.transportReduction}%`;
    debouncedUpdatePredictions();
  });

  DOM.sliderElectricity?.addEventListener('input', (e) => {
    AppState.whatIfModifiers.electricityReduction = parseInt(e.target.value, 10);
    if (DOM.valSliderElectricity) DOM.valSliderElectricity.textContent = `${AppState.whatIfModifiers.electricityReduction}%`;
    debouncedUpdatePredictions();
  });

  DOM.sliderDiet?.addEventListener('input', (e) => {
    AppState.whatIfModifiers.dietReduction = parseInt(e.target.value, 10);
    if (DOM.valSliderDiet) DOM.valSliderDiet.textContent = `${AppState.whatIfModifiers.dietReduction}%`;
    debouncedUpdatePredictions();
  });

  // 4. Navigation Segments
  DOM.mainTabNav?.addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-segment-btn');
    if (btn && btn.dataset.tab) {
      switchTab(btn.dataset.tab);
    }
  });

  DOM.btnQuickLogTab?.addEventListener('click', () => switchTab('logger'));
  DOM.btnViewFullHistory?.addEventListener('click', () => switchTab('history'));

  // 4b. History Filter Pills, Search, Chart Mode & CSV Export
  DOM.historyFilterPills?.addEventListener('click', (e) => {
    const pill = e.target.closest('.history-filter-pill');
    if (!pill) return;
    DOM.historyFilterPills.querySelectorAll('.history-filter-pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    AppState.historyFilterCategory = pill.dataset.cat || 'all';
    renderActivityTable();
  });

  DOM.historySearchInput?.addEventListener('input', (e) => {
    AppState.historySearchQuery = e.target.value || '';
    renderActivityTable();
  });

  document.getElementById('historyViewModeToggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-history-view]');
    if (!btn) return;
    document.querySelectorAll('#historyViewModeToggle [data-history-view]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    AppState.historyViewMode = btn.dataset.historyView || 'grouped';
    renderActivityTable();
  });

  document.getElementById('historyChartModeToggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-range-toggle');
    if (!btn) return;
    document.querySelectorAll('#historyChartModeToggle .btn-range-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    AppState.historyChartMode = btn.dataset.mode || 'stacked';
    if (window.CarbonCharts && typeof window.CarbonCharts.renderHistoryStackedChart === 'function') {
      window.CarbonCharts.renderHistoryStackedChart(AppState.history, AppState.historyChartMode);
    }
  });

  DOM.btnExportCsv?.addEventListener('click', () => {
    const rows = AppState.activities || [];
    const header = ['Date', 'Time', 'Category', 'Activity', 'Amount', 'Unit', 'CO2e_kg', 'Period'];
    const csvLines = [header.join(',')];
    rows.forEach(a => {
      const vals = [
        a.date || '',
        a.time || '',
        a.category || '',
        (a.activityName || a.subTypeLabel || a.subType || '').replace(/"/g, '""'),
        a.amount ?? '',
        a.unit || '',
        typeof a.co2e === 'number' ? a.co2e.toFixed(3) : (a.co2e || 0),
        a.period || 'daily'
      ].map(v => `"${v}"`);
      csvLines.push(vals.join(','));
    });
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ecotrack_activity_log.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Exported activity ledger to CSV.');
  });

  // 4c. Dataset-Trained ML Lifestyle Estimator Form
  const mlForm = DOM.mlEstimatorForm;
  if (mlForm) {
    const syncVehicleToggle = () => {
      const transportSel = mlForm.querySelector('#mlInputTransport');
      const vehicleSel = mlForm.querySelector('#mlInputVehicleType');
      if (transportSel && vehicleSel) {
        const isPrivate = transportSel.value === 'private';
        vehicleSel.disabled = !isPrivate;
        if (!isPrivate) vehicleSel.value = 'none';
        else if (vehicleSel.value === 'none') vehicleSel.value = 'petrol';
      }
    };
    syncVehicleToggle();

    mlForm.addEventListener('change', () => {
      syncVehicleToggle();
      runMLEstimateFromForm();
    });
    mlForm.addEventListener('submit', (e) => {
      e.preventDefault();
      syncVehicleToggle();
      runMLEstimateFromForm();
    });
  }

  // 5. Activity Table Expand/Collapse & Deletion Delegation
  DOM.activityTableBody?.addEventListener('click', async (e) => {
    const expandBtn = e.target.closest('.btn-expand-checkin');
    const summaryRow = !e.target.closest('button') ? e.target.closest('.checkin-summary-row') : null;
    if (expandBtn || summaryRow) {
      const key = (expandBtn || summaryRow).dataset.checkinKey;
      if (key) {
        AppState.hasUserToggledCheckin = true;
        AppState.expandedCheckins = AppState.expandedCheckins || {};
        AppState.expandedCheckins[key] = !AppState.expandedCheckins[key];
        renderActivityTable();
      }
      return;
    }

    const btn = e.target.closest('.btn-delete-activity');
    if (!btn) return;
    const rawId = btn.dataset.id;
    if (!rawId) return;

    btn.disabled = true;
    const numId = parseInt(rawId, 10);
    const isServerId = !isNaN(numId) && String(numId) === rawId.trim();

    const userId = AppState.userProfile.id || 1;
    if (isServerId && AppState.isOnline) {
      try {
        await API.deleteActivity(numId, userId);
        showToast(`🗑️ Activity #${numId} deleted from server.`);
      } catch (err) {
        console.warn('Server deletion failed:', err);
        showToast(`⚠️ Could not delete on server: ${err.message}`);
        btn.disabled = false;
        return;
      }
    } else {
      showToast('🗑️ Activity removed from local history.');
    }

    AppState.activities = AppState.activities.filter(a => String(a.id) !== String(rawId));
    Storage.set('ecotrack_activities', AppState.activities);

    if (AppState.isOnline) {
      await refreshSummaryAndCharts();
    } else {
      renderKPIs();
      renderHistorySummary();
      renderBadges();
      renderChallenges();
      renderActivityTable();
      renderTodayMiniList();
      renderLeaderboard();
      updateFuturePredictions();
    }
  });
}
