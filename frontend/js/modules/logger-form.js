/**
 * Logger Form Module (logger-form.js)
 * Manages the MCQ Quick Logger, step transitions, Carbon Receipt generation, Monthly Logger, and offline sync.
 */

import { AppState, QL, DOM, formatLocalDate, formatLocalTime, toLocalISOString } from './state.js';
import { Storage } from './storage.js';
import { API } from './api.js';
import {
  showToast,
  renderUserProfile,
  renderKPIs,
  renderActivityTable,
  renderTodayMiniList,
  renderAIRecommendations,
  renderHistorySummary,
  refreshSummaryAndCharts
} from './dashboard.js';

function getEmissionFactor(category, key) {
  const factors = AppState.factors || (window.CarbonCalc ? window.CarbonCalc.factors : {});
  const catFactors = factors ? factors[category] : null;
  const factorObj = catFactors ? catFactors[key] : null;
  if (factorObj == null) return 0;
  return typeof factorObj === 'object' ? (factorObj.factor || 0) : factorObj;
}

/**
 * Step navigation helper for MCQ Quick Logger
 */
export function qlGoToStep(n) {
  document.querySelectorAll('.ql-step').forEach(s => s.classList.remove('active'));
  const stepEl = document.getElementById(`qlStep${n}`);
  if (stepEl) stepEl.classList.add('active');

  if (n === 5) {
    const receipt = document.getElementById('qlReceipt');
    if (receipt) receipt.classList.add('active');
  }

  document.querySelectorAll('.ql-progress-step').forEach(dot => {
    const s = parseInt(dot.dataset.step, 10);
    dot.classList.remove('active', 'done');
    if (s < n) dot.classList.add('done');
    else if (s === n) dot.classList.add('active');
  });

  ['pLine1', 'pLine2', 'pLine3'].forEach((id, idx) => {
    const line = document.getElementById(id);
    if (line) line.classList.toggle('done', idx + 1 < n);
  });

  QL.step = n;
}

/**
 * Carbon Receipt Builder
 */
export function qlBuildReceipt() {
  const rawKm = QL.distance.km != null ? QL.distance.km : 0;
  QL.totalTransportCO2 = parseFloat((rawKm * QL.transport.factor).toFixed(2));

  const extrasFoodCO2 = QL.foodExtras
    .filter(item => item.category === 'food')
    .reduce((sum, item) => sum + item.co2, 0);
  QL.totalFoodCO2 = parseFloat(((QL.food.co2 || 0) + extrasFoodCO2).toFixed(2));
  QL.totalGasCO2 = parseFloat(
    QL.foodExtras
      .filter(item => item.category === 'gas')
      .reduce((sum, item) => sum + item.co2, 0)
      .toFixed(2)
  );
  QL.totalEnergyCO2 = parseFloat(((QL.energy.co2 || 0) + (QL.acHours.co2 || 0)).toFixed(2));
  QL.totalHabitCO2 = parseFloat(QL.habits.reduce((sum, item) => sum + item.co2, 0).toFixed(2));

  QL.grandTotal = parseFloat(
    (QL.totalTransportCO2 + QL.totalFoodCO2 + QL.totalGasCO2 + QL.totalEnergyCO2 + QL.totalHabitCO2).toFixed(2)
  );

  const now = new Date();
  const dateEl = document.getElementById('receiptDate');
  if (dateEl) {
    dateEl.textContent = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  const items = document.getElementById('receiptItems');
  if (items) {
    items.innerHTML = '';
    const commuteLabel = rawKm === 0
      ? 'Commute: Stayed home / WFH (0 km)'
      : `Commute: ${QL.transport.label} (${rawKm.toFixed(1)} km)`;
    const foodExtrasText = QL.foodExtras.length > 0
      ? ` + ${QL.foodExtras.map(e => e.label).join(', ')}`
      : '';
    const acText = QL.acHours && QL.acHours.hrs > 0
      ? ` + ${QL.acHours.label}`
      : '';
    const habitsText = QL.habits.length > 0
      ? QL.habits.map(h => h.label).join(', ')
      : 'None logged';

    const lines = [
      { label: commuteLabel, val: QL.totalTransportCO2 },
      { label: `Food & Kitchen: ${QL.food.label}${foodExtrasText}`, val: QL.totalFoodCO2 + QL.totalGasCO2 },
      { label: `Home Energy: ${QL.energy.label}${acText}`, val: QL.totalEnergyCO2 },
      { label: `Habits & Goods: ${habitsText}`, val: QL.totalHabitCO2 }
    ];
    lines.forEach(l => {
      const row = document.createElement('div');
      row.className = 'receipt-item-row';
      row.innerHTML = `<span>${l.label}</span><span>${l.val.toFixed(2)} kg CO₂</span>`;
      items.appendChild(row);
    });
  }

  const totalEl = document.getElementById('receiptTotal');
  if (totalEl) totalEl.textContent = `${QL.grandTotal.toFixed(2)} kg CO₂`;

  const parisTarget = (AppState.config && AppState.config.benchmarks && AppState.config.benchmarks.paris_target_kg_per_day)
    ? AppState.config.benchmarks.paris_target_kg_per_day
    : 4.1;
  const natAvg = (AppState.config && AppState.config.benchmarks && AppState.config.benchmarks.national_average_kg_per_day)
    ? AppState.config.benchmarks.national_average_kg_per_day
    : 9.8;

  const statusText = QL.grandTotal <= parisTarget
    ? 'within Paris 1.5°C target'
    : (QL.grandTotal < natAvg ? 'below national avg' : 'above national avg');
  const carKmEquiv = (Math.max(0, QL.grandTotal) / 0.192).toFixed(1);
  const treeMonths = (Math.max(0, QL.grandTotal) / 21.7).toFixed(2);

  let actionTip = 'Great balance today — keeping trips transit-first and composting waste compounds your weekly savings.';
  if (QL.acHours && QL.acHours.hrs >= 2 && (QL.acHours.co2 >= QL.totalTransportCO2 || QL.acHours.hrs >= 4)) {
    actionTip = 'Action tip: Running AC 1–2 hrs less or setting it to 26°C with a ceiling fan saves ~1.1–2.1 kg CO₂ tomorrow.';
  } else if (QL.totalTransportCO2 >= QL.totalFoodCO2 && QL.totalTransportCO2 >= QL.totalEnergyCO2 && QL.totalTransportCO2 > 1.2) {
    actionTip = 'Action tip: Swapping solo car/cab rides for Metro or shared transit cuts daily travel emissions by 70%+.';
  } else if (QL.food.key === 'diet_heavy_meat' || QL.food.key === 'diet_medium_meat') {
    actionTip = 'Action tip: Replacing one meat meal with vegetarian food tomorrow trims roughly 1.8–2.4 kg CO₂.';
  } else if (QL.habits.some(h => h.key === 'shower_hot')) {
    actionTip = 'Action tip: Shortening a hot geyser shower by a few minutes saves ~0.4 kg CO₂ in water heating.';
  }

  const cmpContainer = document.getElementById('receiptComparisons');
  if (cmpContainer) {
    cmpContainer.innerHTML = '';
    const comparisons = [
      { text: `Paris target ${parisTarget} kg · National avg ${natAvg} kg/day (${statusText})` },
      { text: `Equal to ~${carKmEquiv} km petrol car drive · ${treeMonths} tree-months to absorb` },
      { text: actionTip }
    ];
    comparisons.forEach(c => {
      const row = document.createElement('div');
      row.className = 'receipt-cmp-row';
      row.innerHTML = `<span class="status-dot"></span><span>${c.text}</span>`;
      cmpContainer.appendChild(row);
    });
  }
}

let isSavingQL = false;

/**
 * Save MCQ Log to AppState, Backend (/api/activities), and LocalStorage
 */
export async function qlSaveToHistory() {
  if (isSavingQL) return false;
  isSavingQL = true;

  const now = new Date();
  const todayStr = formatLocalDate(now);
  const timeStr = formatLocalTime(now);
  const isoLoggedAt = toLocalISOString(now);

  const rawKm = parseFloat(((QL.distance.km != null ? QL.distance.km : 0)).toFixed(1));
  const entriesToSave = [];

  if (QL.transport.key && (rawKm > 0 || QL.totalTransportCO2 > 0)) {
    entriesToSave.push({
      category: 'transport',
      subType: QL.transport.key,
      activityName: QL.transport.label,
      amount: rawKm,
      unit: 'km',
      co2e: QL.totalTransportCO2,
      pointsEarned: 8,
      subTypeLabel: QL.transport.label
    });
  }

  if (QL.food.key) {
    entriesToSave.push({
      category: 'food',
      subType: QL.food.key,
      activityName: QL.food.label,
      amount: QL.food.amount || 1,
      unit: QL.food.unit || 'day',
      co2e: QL.food.co2 || 0,
      pointsEarned: 7,
      subTypeLabel: QL.food.label
    });
  }

  QL.foodExtras.forEach(extra => {
    entriesToSave.push({
      category: extra.category,
      subType: extra.key,
      activityName: extra.label,
      amount: extra.amount || 1,
      unit: extra.unit || 'meal',
      co2e: extra.co2,
      pointsEarned: 3,
      subTypeLabel: extra.label
    });
  });

  if (QL.energy.key && QL.energy.amount >= 0) {
    entriesToSave.push({
      category: 'electricity',
      subType: QL.energy.key,
      activityName: QL.energy.label,
      amount: QL.energy.amount,
      unit: QL.energy.unit || 'kWh',
      co2e: QL.energy.co2 || 0,
      pointsEarned: 5,
      subTypeLabel: QL.energy.label
    });
  }

  if (QL.acHours && QL.acHours.hrs > 0) {
    entriesToSave.push({
      category: 'electricity',
      subType: 'ac_hour',
      activityName: QL.acHours.label,
      amount: QL.acHours.hrs,
      unit: 'hours',
      co2e: QL.acHours.co2,
      pointsEarned: 4,
      subTypeLabel: QL.acHours.label
    });
  }

  QL.habits.forEach(habit => {
    entriesToSave.push({
      category: habit.category,
      subType: habit.key,
      activityName: habit.label,
      amount: habit.amount || 1,
      unit: habit.unit || 'unit',
      co2e: habit.co2,
      pointsEarned: 4,
      subTypeLabel: habit.label
    });
  });

  try {
    const userId = AppState.userProfile.id || 1;
    for (const entry of entriesToSave) {
      let savedRow = null;
      if (AppState.isOnline) {
        try {
          savedRow = await API.saveActivity({
            userId,
            category: entry.category,
            subType: entry.subType,
            amount: entry.amount,
            loggedAt: isoLoggedAt,
            period: 'daily'
          });
        } catch (err) {
          console.warn('POST /api/activities failed, storing with pending sync:', err);
        }
      }

      const activityRecord = {
        id: (savedRow && savedRow.id) ? savedRow.id : `local-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        userId,
        date: todayStr,
        time: timeStr,
        loggedAt: (savedRow && savedRow.logged_at) ? savedRow.logged_at : isoLoggedAt,
        category: entry.category,
        subType: entry.subType,
        activityName: entry.activityName,
        amount: entry.amount,
        unit: entry.unit,
        co2e: (savedRow && typeof savedRow.co2e === 'number') ? savedRow.co2e : entry.co2e,
        pointsEarned: 10,
        subTypeLabel: entry.subTypeLabel,
        period: 'daily',
        syncPending: !savedRow
      };

      AppState.activities.unshift(activityRecord);
    }

    // Update history & user profile
    const lastEntry = AppState.history[AppState.history.length - 1];
    if (lastEntry) {
      lastEntry.total = Math.max(0, parseFloat(((lastEntry.total || 0) + QL.grandTotal).toFixed(2)));
      lastEntry.transport = parseFloat(((lastEntry.transport || 0) + QL.totalTransportCO2).toFixed(2));
      lastEntry.food = parseFloat(((lastEntry.food || 0) + QL.totalFoodCO2).toFixed(2));
      lastEntry.gas = parseFloat(((lastEntry.gas || 0) + QL.totalGasCO2).toFixed(2));
      lastEntry.electricity = parseFloat(((lastEntry.electricity || 0) + QL.totalEnergyCO2).toFixed(2));
      QL.habits.forEach(habit => {
        if (habit.category && lastEntry[habit.category] !== undefined) {
          lastEntry[habit.category] = parseFloat(((lastEntry[habit.category] || 0) + habit.co2).toFixed(2));
        }
      });
    }

    if (AppState.isOnline) {
      try {
        const updatedUser = await API.awardPoints(userId, 15, true);
        if (updatedUser && updatedUser.id) {
          AppState.userProfile = { ...AppState.userProfile, ...updatedUser };
        }
      } catch (err) {
        console.warn('Could not persist streak/bonus points:', err);
      }
    } else {
      AppState.userProfile.greenPoints = (Number(AppState.userProfile.greenPoints) || 0) + (entriesToSave.length * 10) + 15;
      AppState.userProfile.streakDays = (AppState.userProfile.streakDays || 0) + 1;
    }
    Storage.set('ecotrack_user_profile', AppState.userProfile);
    Storage.set('ecotrack_history', AppState.history);
    Storage.set('ecotrack_activities', AppState.activities);

    const todayLogKey = `ql_logged_${todayStr}`;
    Storage.setRaw(todayLogKey, '1');

    if (AppState.isOnline) {
      await refreshSummaryAndCharts();
    } else {
      renderUserProfile();
      renderKPIs();
      renderActivityTable();
      renderTodayMiniList();
      renderAIRecommendations();
      renderHistorySummary();
      if (window.CarbonCharts) {
        window.CarbonCharts.renderCategoryDonut(AppState.history);
        window.CarbonCharts.renderTrendChart(AppState.history, AppState.timeRange);
        window.CarbonCharts.renderHistoryStackedChart?.(AppState.history);
        window.CarbonCharts.renderHistoryRankChart?.(AppState.history);
      }
    }

    const streakNum = document.getElementById('loggerStreakNum');
    if (streakNum) streakNum.textContent = AppState.userProfile.streakDays || 0;

    const earnedPts = (entriesToSave.length * 10) + 15;
    showToast(`✅ Logged! +${earnedPts} pts · ${QL.grandTotal.toFixed(2)} kg CO₂ today`);
    return true;
  } finally {
    isSavingQL = false;
  }
}

/**
 * Monthly Logger access window check (reads config.monthly_logger; always open if enforce_window is false)
 */
export function initMonthlyLogger() {
  const today = new Date();
  const day = today.getDate();
  const monthKey = `monthly_${today.getFullYear()}_${today.getMonth() + 1}`;
  const alreadyLogged = Storage.getRaw(monthKey);
  const monthData = Storage.get(`${monthKey}_data`, null);

  const mConfig = (AppState.config && AppState.config.monthly_logger)
    ? AppState.config.monthly_logger
    : { enforce_window: false, open_from_day: 1, open_to_day: 5 };

  let isOpen = true;
  if (mConfig.enforce_window) {
    const fromDay = mConfig.open_from_day || 1;
    const toDay = mConfig.open_to_day || 5;
    isOpen = day >= fromDay && day <= toDay;
  } else {
    // When enforce_window is false, logger is always open
    isOpen = true;
  }

  const badge = document.getElementById('monthlyAccessBadge');
  const lockedDiv = document.getElementById('monthlyLockedState');
  const unlockedDiv = document.getElementById('monthlyUnlockedState');
  const lockSub = document.getElementById('monthlyLockSub');
  const lastLogged = document.getElementById('monthlyLastLogged');
  const banner = document.getElementById('monthlyUnlockBanner') || document.querySelector('.monthly-unlock-banner');

  // Remove "Log before the 5th" when enforce_window is false
  if (banner) {
    if (!mConfig.enforce_window) {
      banner.textContent = '✅ Monthly utilities logger is open.';
    } else {
      const toDay = mConfig.open_to_day || 5;
      banner.textContent = `✅ Monthly window is open! Log before the ${toDay}th.`;
    }
  }

  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  let monthlySummaryText = '';
  if (monthData && typeof monthData.total === 'number') {
    const perDay = (monthData.total / daysInMonth).toFixed(1);
    monthlySummaryText = `Monthly total: ${monthData.total} kg (about ${perDay} kg/day)`;
  }

  if (alreadyLogged) {
    if (badge) { badge.textContent = '✅ Done'; badge.classList.add('open'); }
    if (lockedDiv) lockedDiv.classList.remove('hidden');
    if (unlockedDiv) unlockedDiv.classList.add('hidden');
    if (lockSub) {
      lockSub.textContent = monthlySummaryText
        ? `Already logged for this month ✓ · ${monthlySummaryText}`
        : 'Already logged for this month ✓';
    }
    if (lastLogged) {
      lastLogged.innerHTML = `<div>Logged on: ${alreadyLogged}</div>` +
        (monthlySummaryText ? `<div style="font-weight: 600; color: var(--accent-mint); margin-top: 4px;">${monthlySummaryText}</div>` : '');
    }
  } else if (isOpen) {
    if (badge) { badge.textContent = 'Active'; badge.classList.add('open'); }
    if (lockSub && !mConfig.enforce_window) lockSub.textContent = '';
    if (lockedDiv) lockedDiv.classList.add('hidden');
    if (unlockedDiv) unlockedDiv.classList.remove('hidden');
  } else {
    const toDay = mConfig.open_to_day || 5;
    const fromDay = mConfig.open_from_day || 1;
    const nextFirst = new Date(today.getFullYear(), today.getMonth() + (day > toDay ? 1 : 0), fromDay);
    const daysLeft = Math.ceil((nextFirst - today) / (1000 * 60 * 60 * 24));
    if (badge) badge.textContent = 'Window closed';
    const lockTitle = document.querySelector('.monthly-lock-title');
    if (lockTitle) lockTitle.textContent = `Opens on the ${fromDay}st`;
    if (lockSub) {
      lockSub.textContent = mConfig.enforce_window
        ? `Opens in ${daysLeft} day${daysLeft !== 1 ? 's' : ''} · Available ${fromDay}st–${toDay}th of every month`
        : '';
    }
    if (lockedDiv) lockedDiv.classList.remove('hidden');
    if (unlockedDiv) unlockedDiv.classList.add('hidden');
  }
}

/**
 * Idempotent sync of pending activities once reconnected
 */
let isSyncing = false;
export async function syncPendingActivities() {
  if (isSyncing || !AppState.isOnline) return;
  const pending = AppState.activities.filter(a => a.syncPending === true);
  if (pending.length === 0) return;

  isSyncing = true;
  let syncedCount = 0;
  for (const act of pending) {
    try {
      const payload = {
        userId: act.userId || AppState.userProfile.id || 1,
        category: act.category,
        subType: act.subType,
        amount: act.amount,
        loggedAt: act.loggedAt || (act.date ? `${act.date}T12:00:00` : undefined),
        period: act.period || 'daily'
      };
      const res = await API.saveActivity(payload);
      if (res && res.id) {
        act.id = res.id;
        delete act.syncPending;
        syncedCount++;
      }
    } catch (err) {
      console.warn('Sync activity failed for:', act, err);
    }
  }
  Storage.set('ecotrack_activities', AppState.activities);
  isSyncing = false;

  if (syncedCount > 0) {
    showToast(`🔄 Synced ${syncedCount} offline activit${syncedCount === 1 ? 'y' : 'ies'} to database!`);
    await refreshSummaryAndCharts();
  }
}

/**
 * Setup MCQ Quick Logger & Monthly form event listeners
 */
export function setupQLListeners() {
  const updateStep1Ready = () => {
    const next1 = document.getElementById('qlNext1');
    const ready = Boolean(QL.transport.key && QL.distance.km !== null && !Number.isNaN(QL.distance.km));
    if (next1) next1.disabled = !ready;
  };

  const updateStep4Ready = () => {
    const submit = document.getElementById('qlSubmit');
    if (submit) submit.disabled = !(QL.habits.length > 0 || QL.habitsNone);
  };

  const resetQuickLogger = () => {
    Object.assign(QL, {
      step: 1,
      transport: { key: null, val: null, factor: 0, label: '' },
      distance: { km: null, label: '' },
      food: { key: null, val: null, amount: 1, unit: 'day', co2: 0, label: '' },
      foodExtras: [],
      energy: { key: null, amount: 0, unit: 'kWh', co2: 0, label: '' },
      acHours: { hrs: 0, co2: 0, label: 'No AC · Fans only' },
      habits: [],
      habitsNone: false,
      totalTransportCO2: 0,
      totalFoodCO2: 0,
      totalGasCO2: 0,
      totalEnergyCO2: 0,
      totalHabitCO2: 0,
      grandTotal: 0
    });
    document.querySelectorAll('.ql-mcq-btn').forEach(b => b.classList.remove('selected'));
    ['qlNext1', 'qlNext2', 'qlNext3', 'qlSubmit'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = true;
    });
    const saveBtn = document.getElementById('qlSaveToHistory');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save to Database';
    }
    const distInput = document.getElementById('distCustomKm');
    if (distInput) distInput.value = '';
    const distWrap = document.getElementById('distCustomWrap');
    if (distWrap) distWrap.classList.add('hidden');
    const energyInput = document.getElementById('energyCustomKwh');
    if (energyInput) energyInput.value = '';
    const energyWrap = document.getElementById('energyCustomWrap');
    if (energyWrap) energyWrap.classList.add('hidden');
    const distHint = document.getElementById('qlDistanceHint');
    if (distHint) distHint.textContent = 'How far did you travel in total (both ways)?';
    qlGoToStep(1);
  };

  // Step 1: Commute Mode + Round-Trip Distance
  document.querySelectorAll('#transportModeGrid .ql-mcq-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#transportModeGrid .ql-mcq-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      const key = btn.dataset.key || btn.dataset.val;
      const factorVal = getEmissionFactor('transport', key);

      QL.transport = {
        key,
        val: key,
        factor: factorVal,
        label: btn.dataset.label
      };

      const distHint = document.getElementById('qlDistanceHint');
      if (distHint) {
        distHint.textContent = factorVal === 0
          ? 'Zero-emission travel — choose how far you walked or cycled'
          : 'How far did you travel in total (both ways)?';
      }

      if (key === 'bicycle_walk' && QL.distance.km === null) {
        const defaultDistBtn = document.querySelector('#distanceGrid .distance-btn[data-km="4"]');
        if (defaultDistBtn) {
          document.querySelectorAll('#distanceGrid .distance-btn').forEach(b => b.classList.remove('selected'));
          defaultDistBtn.classList.add('selected');
          QL.distance = { km: 4, label: defaultDistBtn.dataset.label || '~4 km' };
        }
      }

      updateStep1Ready();
    });
  });

  document.querySelectorAll('#distanceGrid .distance-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#distanceGrid .distance-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      const distInput = document.getElementById('distCustomKm');
      if (distInput) distInput.value = '';
      const kmVal = parseFloat(btn.dataset.km);
      QL.distance = { km: kmVal, label: btn.dataset.label };

      // Selecting Stayed home (0 km) works directly even if no mode was tapped first
      if (kmVal === 0 && !QL.transport.key) {
        const walkBtn = document.querySelector('#transportModeGrid .ql-mcq-btn[data-key="bicycle_walk"]');
        if (walkBtn) walkBtn.classList.add('selected');
        QL.transport = { key: 'bicycle_walk', val: 'bicycle_walk', factor: 0, label: 'Stayed home / WFH' };
      }

      updateStep1Ready();
    });
  });

  document.getElementById('btnShowDistCustom')?.addEventListener('click', () => {
    const wrap = document.getElementById('distCustomWrap');
    if (wrap) wrap.classList.toggle('hidden');
  });

  document.getElementById('distCustomKm')?.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isNaN(val) && val >= 0) {
      document.querySelectorAll('#distanceGrid .distance-btn').forEach(b => b.classList.remove('selected'));
      QL.distance = { km: val, label: `${val} km (custom)` };
    } else {
      QL.distance = { km: null, label: '' };
    }
    updateStep1Ready();
  });

  document.getElementById('qlNext1')?.addEventListener('click', () => qlGoToStep(2));

  // Step 2: Daily Diet + Multi-Select Kitchen / Dining Add-ons
  document.querySelectorAll('#foodGrid .food-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#foodGrid .food-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      const key = btn.dataset.key || btn.dataset.val;
      const amount = parseFloat(btn.dataset.amount || '1');
      const unit = btn.dataset.unit || 'day';
      const factorVal = getEmissionFactor('food', key);

      QL.food = {
        key,
        val: key,
        amount,
        unit,
        co2: parseFloat((amount * factorVal).toFixed(2)),
        label: btn.dataset.label
      };
      const next2 = document.getElementById('qlNext2');
      if (next2) next2.disabled = false;
    });
  });

  document.querySelectorAll('#foodExtrasGrid .food-extra-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('selected');
      const key = btn.dataset.key;
      const category = btn.dataset.cat;
      const amount = parseFloat(btn.dataset.amount || '1');
      const unit = btn.dataset.unit || 'meal';
      const factorVal = getEmissionFactor(category, key);

      if (btn.classList.contains('selected')) {
        QL.foodExtras = QL.foodExtras.filter(x => x.key !== key);
        QL.foodExtras.push({
          category,
          key,
          amount,
          unit,
          co2: parseFloat((amount * factorVal).toFixed(2)),
          label: btn.dataset.label
        });
      } else {
        QL.foodExtras = QL.foodExtras.filter(x => x.key !== key);
      }
    });
  });

  document.getElementById('qlBack2')?.addEventListener('click', () => qlGoToStep(1));
  document.getElementById('qlNext2')?.addEventListener('click', () => qlGoToStep(3));

  // Step 3: Home Energy + AC Usage
  document.querySelectorAll('#energyGrid .energy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#energyGrid .energy-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      const energyInput = document.getElementById('energyCustomKwh');
      if (energyInput) energyInput.value = '';

      const key = btn.dataset.key;
      const amount = parseFloat(btn.dataset.amount || '1');
      const unit = btn.dataset.unit || 'kWh';
      const factorVal = getEmissionFactor('electricity', key);

      QL.energy = {
        key,
        amount,
        unit,
        co2: parseFloat((amount * factorVal).toFixed(2)),
        label: btn.dataset.label
      };

      // Default AC to "No AC · Fans only" if user hasn't picked an AC option yet
      if (!document.querySelector('#acHoursGrid .ac-btn.selected')) {
        const noAcBtn = document.querySelector('#acHoursGrid .ac-btn[data-hrs="0"]');
        if (noAcBtn) noAcBtn.classList.add('selected');
        QL.acHours = { hrs: 0, co2: 0, label: 'No AC · Fans only' };
      }

      const next3 = document.getElementById('qlNext3');
      if (next3) next3.disabled = false;
    });
  });

  document.querySelectorAll('#acHoursGrid .ac-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#acHoursGrid .ac-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      const hrs = parseFloat(btn.dataset.hrs || '0');
      const acFactor = getEmissionFactor('electricity', 'ac_hour');
      QL.acHours = {
        hrs,
        co2: parseFloat((hrs * acFactor).toFixed(2)),
        label: btn.dataset.label
      };
    });
  });

  document.getElementById('btnShowEnergyCustom')?.addEventListener('click', () => {
    const wrap = document.getElementById('energyCustomWrap');
    if (wrap) wrap.classList.toggle('hidden');
  });

  document.getElementById('energyCustomKwh')?.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    const next3 = document.getElementById('qlNext3');
    if (!Number.isNaN(val) && val >= 0) {
      document.querySelectorAll('#energyGrid .energy-btn').forEach(b => b.classList.remove('selected'));
      const factorVal = getEmissionFactor('electricity', 'grid_standard');
      QL.energy = {
        key: 'grid_standard',
        amount: val,
        unit: 'kWh',
        co2: parseFloat((val * factorVal).toFixed(2)),
        label: `Metered (${val} kWh)`
      };
      if (!document.querySelector('#acHoursGrid .ac-btn.selected')) {
        const noAcBtn = document.querySelector('#acHoursGrid .ac-btn[data-hrs="0"]');
        if (noAcBtn) noAcBtn.classList.add('selected');
        QL.acHours = { hrs: 0, co2: 0, label: 'No AC · Fans only' };
      }
      if (next3) next3.disabled = false;
    } else {
      QL.energy = { key: null, amount: 0, unit: 'kWh', co2: 0, label: '' };
      if (next3) next3.disabled = true;
    }
  });

  document.getElementById('qlBack3')?.addEventListener('click', () => qlGoToStep(2));
  document.getElementById('qlNext3')?.addEventListener('click', () => qlGoToStep(4));

  // Step 4: Water, Waste & Shopping Habits (Multi-Select + Explicit None)
  document.querySelectorAll('#qlStep4 .habit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const noneBtn = document.getElementById('btnHabitNone');
      if (noneBtn) noneBtn.classList.remove('selected');
      QL.habitsNone = false;

      btn.classList.toggle('selected');
      const category = btn.dataset.cat;
      const key = btn.dataset.key;
      const amount = parseFloat(btn.dataset.amount || '1');
      const unit = btn.dataset.unit || 'unit';
      const factorVal = getEmissionFactor(category, key);

      if (btn.classList.contains('selected')) {
        QL.habits = QL.habits.filter(h => h.key !== key);
        QL.habits.push({
          category,
          key,
          amount,
          unit,
          co2: parseFloat((amount * factorVal).toFixed(2)),
          label: btn.dataset.label
        });
      } else {
        QL.habits = QL.habits.filter(h => h.key !== key);
      }
      updateStep4Ready();
    });
  });

  document.getElementById('btnHabitNone')?.addEventListener('click', (e) => {
    document.querySelectorAll('#qlStep4 .habit-btn').forEach(b => b.classList.remove('selected'));
    e.currentTarget.classList.add('selected');
    QL.habits = [];
    QL.habitsNone = true;
    updateStep4Ready();
  });

  document.getElementById('qlBack4')?.addEventListener('click', () => qlGoToStep(3));

  document.getElementById('qlSubmit')?.addEventListener('click', () => {
    qlBuildReceipt();
    qlGoToStep(5);
  });

  // Receipt Actions
  document.getElementById('qlLogAgain')?.addEventListener('click', resetQuickLogger);

  document.getElementById('qlSaveToHistory')?.addEventListener('click', async (e) => {
    const saveBtn = e.currentTarget;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
    const saved = await qlSaveToHistory();
    if (saved) {
      setTimeout(resetQuickLogger, 800);
    } else {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save to Database';
    }
  });

  // Monthly Logger MCQ Options
  ['mq1', 'mq2', 'mq3', 'mq4', 'mq5'].forEach(groupId => {
    const group = document.getElementById(groupId);
    if (!group) return;
    group.querySelectorAll('.mq-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('.mq-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
      });
    });
  });

  // Monthly Submit
  document.getElementById('btnMonthlySubmit')?.addEventListener('click', async () => {
    const today = new Date();
    const monthKey = `monthly_${today.getFullYear()}_${today.getMonth() + 1}`;
    const dateStr = today.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const todayStr = formatLocalDate(today);
    const timeStr = formatLocalTime(today);
    const isoLoggedAt = toLocalISOString(today);

    const elec = document.querySelector('#mq1 .mq-btn.selected')?.dataset.val
      || document.getElementById('mqElecUnits')?.value || '300';
    const lpg = document.querySelector('#mq2 .mq-btn.selected')?.dataset.val || '1';
    const water = document.querySelector('#mq3 .mq-btn.selected')?.dataset.val || '6000';
    const shop = document.querySelector('#mq4 .mq-btn.selected')?.dataset.val || '2000';
    const waste = document.querySelector('#mq5 .mq-btn.selected')?.dataset.val || '25';

    // Factors lookup (online / fallback)
    const factors = AppState.factors || (window.CarbonCalc ? window.CarbonCalc.factors : {});
    const elecFactor = factors.electricity?.grid_standard?.factor || 0.71;
    const lpgFactor = factors.gas?.lpg_kg?.factor || 2.98;
    const waterFactor = factors.water?.tap_water?.factor || 0.0003;
    const wasteFactor = factors.waste?.landfill_mixed?.factor || 0.58;

    // Config lookups
    const cfg = AppState.config || {};
    const cylinderKg = cfg.lpg?.cylinder_kg || 14.2;
    const shopSpendRate = cfg.shopping?.spend_kg_per_inr || 0.004;

    // Read LPG input label/unit
    const lpgGroup = document.getElementById('mq2');
    const lpgLabel = lpgGroup?.closest('.mq-group')?.querySelector('.mq-label')?.textContent || '';
    const isCylinders = lpgLabel.toLowerCase().includes('cylinder');

    const elecUnits = parseFloat(elec) || 0;
    const lpgUnits = parseFloat(lpg) || 0;
    const waterUnits = parseFloat(water) || 0;
    const shopSpend = parseFloat(shop) || 0;
    const wasteUnits = parseFloat(waste) || 0;

    const electricCO2 = parseFloat((elecUnits * elecFactor).toFixed(1));
    const lpgKg = isCylinders ? (lpgUnits * cylinderKg) : lpgUnits;
    const lpgCO2 = parseFloat((lpgKg * lpgFactor).toFixed(1));
    const waterCO2 = parseFloat((waterUnits * waterFactor).toFixed(2));
    const shopCO2 = parseFloat((shopSpend * shopSpendRate).toFixed(1));
    const wasteCO2 = parseFloat((wasteUnits * wasteFactor).toFixed(1));
    const monthlyTotal = parseFloat((electricCO2 + lpgCO2 + waterCO2 + shopCO2 + wasteCO2).toFixed(1));

    const monthData = { electricCO2, lpgCO2, waterCO2, shopCO2, wasteCO2, total: monthlyTotal, date: dateStr };
    Storage.setRaw(monthKey, dateStr);
    Storage.set(`${monthKey}_data`, monthData);

    // Singular/plural for cylinder
    const cylinderText = lpgUnits === 1 ? '1 cylinder' : `${lpgUnits} cylinders`;
    const lpgActivityName = isCylinders ? `LPG: ${cylinderText}` : `LPG: ${lpgUnits} kg`;
    const lpgUnit = isCylinders ? (lpgUnits === 1 ? 'cylinder' : 'cylinders') : 'kg';

    // Save individual activities to backend / pending sync
    const monthlyItems = [
      { category: 'electricity', subType: 'grid_standard', amount: elecUnits, co2e: electricCO2, label: `Electricity: ${elecUnits} kWh`, unit: 'kWh' },
      { category: 'gas', subType: 'lpg_kg', amount: lpgKg, co2e: lpgCO2, label: lpgActivityName, unit: lpgUnit },
      { category: 'water', subType: 'tap_water', amount: waterUnits, co2e: waterCO2, label: `Water: ${waterUnits} L`, unit: 'liters' },
      { category: 'waste', subType: 'landfill_mixed', amount: wasteUnits, co2e: wasteCO2, label: `Waste: ${wasteUnits} kg`, unit: 'kg' }
    ];

    const activeUserId = AppState.userProfile.id || 1;
    for (const item of monthlyItems) {
      if (item.amount <= 0) continue;
      let savedRow = null;
      if (AppState.isOnline) {
        try {
          savedRow = await API.saveActivity({
            userId: activeUserId,
            category: item.category,
            subType: item.subType,
            amount: item.amount,
            loggedAt: isoLoggedAt,
            period: 'monthly'
          });
        } catch (err) {
          console.warn('Monthly activity POST failed:', err);
        }
      }

      AppState.activities.unshift({
        id: (savedRow && savedRow.id) ? savedRow.id : `local-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        userId: activeUserId,
        date: todayStr,
        time: timeStr,
        loggedAt: (savedRow && savedRow.logged_at) ? savedRow.logged_at : isoLoggedAt,
        category: item.category,
        subType: item.subType,
        activityName: item.label,
        amount: item.amount,
        unit: item.unit,
        co2e: (savedRow && typeof savedRow.co2e === 'number') ? savedRow.co2e : item.co2e,
        pointsEarned: 10,
        subTypeLabel: item.label,
        period: 'monthly',
        syncPending: !savedRow
      });
    }

    if (AppState.isOnline) {
      try {
        const updatedUser = await API.awardPoints(activeUserId, 20, false);
        if (updatedUser && updatedUser.id) {
          AppState.userProfile = { ...AppState.userProfile, ...updatedUser };
        }
      } catch (err) {
        console.warn('Could not persist monthly points:', err);
      }
    } else {
      AppState.userProfile.greenPoints = (Number(AppState.userProfile.greenPoints) || 0) + 50;
    }
    Storage.set('ecotrack_user_profile', AppState.userProfile);
    Storage.set('ecotrack_activities', AppState.activities);
    renderUserProfile();

    initMonthlyLogger();
    const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const perDay = (monthlyTotal / daysInMonth).toFixed(1);
    const monthlySummaryMsg = `Monthly total: ${monthlyTotal} kg (about ${perDay} kg/day)`;
    showToast(`📅 Monthly report saved! ${monthlySummaryMsg}. +50 pts!`);

    await refreshSummaryAndCharts();
  });
}
