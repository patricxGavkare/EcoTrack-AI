/**
 * Dashboard & Visual Rendering Module (dashboard.js)
 * Manages KPI updates, profile displays, recommendation cards, badges, activity tables, and charts.
 * Clean, unslop-compliant rendering with tabular monospace numbers and quiet status dots.
 */

import { AppState, DOM, formatLocalDate, parseActivityTimestamp } from './state.js';
import { API } from './api.js';
import { Storage } from './storage.js';
import { refreshMissions } from './missions.js';
import { refresh30DaySummary } from './report.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Toast notification helper
 */
export function showToast(msg) {
  if (!DOM.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span class="status-dot"></span> <span>${msg}</span>`;
  DOM.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, 2800);
}

/**
 * Render Sidebar-Panel Profile Card Information
 */
export function renderUserProfile() {
  const p = AppState.userProfile;
  const initial = (p.name || 'P').trim().charAt(0).toUpperCase();

  if (DOM.headerAvatarCircle) DOM.headerAvatarCircle.textContent = initial;
  if (DOM.profileLargeAvatar) DOM.profileLargeAvatar.textContent = initial;
  if (DOM.modalAvatarPreview) DOM.modalAvatarPreview.textContent = initial;

  if (DOM.profileCardName) DOM.profileCardName.textContent = p.name || 'Pratik';

  if (DOM.profileCardEmail) {
    const college = p.college || 'VIT Pune';
    DOM.profileCardEmail.textContent = `Scholar • ${college}`;
  }

  if (DOM.switchProfileName1) DOM.switchProfileName1.textContent = '✓';

  if (DOM.profileStreakTag) DOM.profileStreakTag.textContent = `${p.streakDays || 0}d streak`;
  if (DOM.profilePointsTag) DOM.profilePointsTag.textContent = `${p.greenPoints || 0} pts`;

  if (DOM.userPointsValue) DOM.userPointsValue.textContent = p.greenPoints || 0;

  renderLeaderboard();
}

/**
 * Refresh KPI Cards and Green Score
 */
export function renderKPIs() {
  if (!window.AIEngine || !DOM.todayTotalValue) return;
  const analysis = window.AIEngine.analyzeBehavior(AppState.history);
  if (!analysis) return;

  // Today's entry (last day of history)
  const today = AppState.history[AppState.history.length - 1];
  const todayTotal = today ? today.total : 0;
  DOM.todayTotalValue.textContent = todayTotal.toFixed(1);

  const nationalAvg = (AppState.config && AppState.config.benchmarks && AppState.config.benchmarks.national_average_kg_per_day)
    ? AppState.config.benchmarks.national_average_kg_per_day
    : ((window.MockData && window.MockData.benchmarks) ? window.MockData.benchmarks.nationalAverage : 9.8);

  const diffPct = Math.round(((nationalAvg - todayTotal) / nationalAvg) * 100);
  if (diffPct >= 0) {
    DOM.todayBenchmarkBadge.className = 'trend-badge positive';
    DOM.todayBenchmarkBadge.textContent = `−${diffPct}% vs avg`;
  } else {
    DOM.todayBenchmarkBadge.className = 'trend-badge negative';
    DOM.todayBenchmarkBadge.textContent = `+${Math.abs(diffPct)}% vs avg`;
  }

  // Weekly average
  DOM.weeklyAvgValue.textContent = analysis.dailyAvg.toFixed(1);
  const weeklyTrendLabel = document.getElementById('weeklyTrendLabel');
  if (analysis.trendPercent <= 0) {
    DOM.weeklyTrendBadge.className = 'trend-badge positive';
    DOM.weeklyTrendBadge.textContent = `−${Math.abs(analysis.trendPercent)}%`;
    if (weeklyTrendLabel) weeklyTrendLabel.textContent = 'reduction vs prior period';
  } else {
    DOM.weeklyTrendBadge.className = 'trend-badge negative';
    DOM.weeklyTrendBadge.textContent = `+${analysis.trendPercent}%`;
    if (weeklyTrendLabel) weeklyTrendLabel.textContent = 'increase vs prior period';
  }

  // Green Score (0-100) — show clear empty state when user has 0 logged activities
  const hasLogs = (AppState.activities && AppState.activities.length > 0) || analysis.totalEmissions > 0;
  if (!hasLogs) {
    DOM.scoreDisplay.textContent = '—';
    DOM.scoreRatingText.textContent = 'No Logs Yet';
    DOM.scoreRatingText.style.color = 'var(--text-muted)';
    DOM.scoreBadgeText.textContent = 'Start Logging';
    DOM.scoreCircle.style.setProperty('--score-pct', 0);
    DOM.scoreSummaryDesc.textContent = 'Log your first daily or monthly activity to calculate your Green Score.';
  } else {
    const greenScore = window.AIEngine.calculateGreenScore(analysis.dailyAvg);
    DOM.scoreDisplay.textContent = greenScore.score;
    DOM.scoreRatingText.textContent = greenScore.rating;
    DOM.scoreRatingText.style.color = greenScore.color;
    DOM.scoreBadgeText.textContent = greenScore.badge;
    DOM.scoreCircle.style.setProperty('--score-pct', greenScore.score);
    DOM.scoreSummaryDesc.textContent = greenScore.description;
  }

  // User Points & Profile
  DOM.userPointsValue.textContent = AppState.userProfile.greenPoints;
  renderUserProfile();
}

/**
 * Render AI Recommendations Cards (calls /api/recommendations when online)
 */
export async function renderAIRecommendations() {
  if (!DOM.aiRecommendationsGrid) return;
  const analysis = window.AIEngine
    ? window.AIEngine.analyzeBehavior(AppState.history)
    : { dominantCategory: 'transport', dominantCategoryPercentage: 0, isImproving: true };

  const dominantCat = analysis.dominantCategory || 'transport';
  const dominantCatMeta = (window.CarbonCalc && window.CarbonCalc.categoriesMeta)
    ? window.CarbonCalc.categoriesMeta[dominantCat]
    : { name: 'Transportation' };

  if (DOM.aiBehaviorSummary) {
    DOM.aiBehaviorSummary.textContent = `Behavior insight: Dominant source is ${dominantCatMeta ? dominantCatMeta.name : 'Transportation'} (${analysis.dominantCategoryPercentage || 0}%). Trend is ${analysis.isImproving ? 'improving' : 'stable'}.`;
  }

  let recs = [];
  if (AppState.isOnline) {
    try {
      const res = await API.getRecommendations(dominantCat);
      if (res && Array.isArray(res.recommendations) && res.recommendations.length > 0) {
        recs = res.recommendations.map(r => ({
          id: r.id,
          title: r.title,
          description: r.description,
          co2eMonthlySaving: typeof r.saving_kg_per_month === 'number' ? r.saving_kg_per_month : (parseFloat(r.saving) || 15.0),
          impactScore: r.difficulty || 'High Impact',
          impactClass: (r.difficulty === 'Easy' || r.difficulty === 'Zero Cost') ? 'easy' : 'medium',
          category: dominantCat,
          actionLabel: 'Adopt habit'
        }));
      }
    } catch (err) {
      console.warn('API recommendations failed, falling back to local engine:', err);
    }
  }

  // Fallback to local heuristic recommendations if offline or empty
  if (recs.length === 0 && window.AIEngine) {
    recs = window.AIEngine.generateRecommendations(analysis);
  }

  DOM.aiRecommendationsGrid.innerHTML = '';
  recs.slice(0, 3).forEach(rec => {
    const card = document.createElement('div');
    card.className = 'rec-card';
    card.innerHTML = `
      <div class="rec-badge ${rec.impactClass}">${rec.impactScore}</div>
      <div>
        <h4 class="rec-title">${rec.title}</h4>
        <p class="rec-desc">${rec.description}</p>
      </div>
      <div>
        <div class="rec-savings-bar">
          <span style="font-size: 0.72rem; color: var(--text-muted); font-family: var(--font-mono);">Reduction:</span>
          <span class="rec-savings-val tabular-num">−${rec.co2eMonthlySaving} kg/mo</span>
        </div>
        <button class="btn-secondary btn-adopt-rec" data-rec-id="${rec.id}">
          + ${rec.actionLabel}
        </button>
      </div>
    `;
    DOM.aiRecommendationsGrid.appendChild(card);
  });

  // Attach click events to Adopt buttons
  document.querySelectorAll('.btn-adopt-rec').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.classList.add('adopted');
      b.innerHTML = '✓ Habit adopted (+30 pts)';
      b.disabled = true;

      // Reward points (persist in SQLite if online)
      const userId = AppState.userProfile.id || 1;
      if (AppState.isOnline) {
        try {
          const updatedUser = await API.awardPoints(userId, 30, false);
          if (updatedUser) {
            AppState.userProfile = { ...AppState.userProfile, ...updatedUser };
          }
          await refreshLeaderboard();
        } catch (err) {
          console.warn('Could not persist habit points to SQLite:', err);
          AppState.userProfile.greenPoints = (Number(AppState.userProfile.greenPoints) || 0) + 30;
        }
      } else {
        AppState.userProfile.greenPoints = (Number(AppState.userProfile.greenPoints) || 0) + 30;
      }

      Storage.set('ecotrack_user_profile', AppState.userProfile);
      if (DOM.userPointsValue) DOM.userPointsValue.textContent = AppState.userProfile.greenPoints;
      renderUserProfile();

      // Automatically boost simulator sliders slightly
      AppState.whatIfModifiers.transportReduction = Math.min(100, AppState.whatIfModifiers.transportReduction + 15);
      if (DOM.sliderTransport) DOM.sliderTransport.value = AppState.whatIfModifiers.transportReduction;
      if (DOM.valSliderTransport) DOM.valSliderTransport.textContent = `${AppState.whatIfModifiers.transportReduction}%`;
      updateFuturePredictions();

      showToast('Habit adopted. +30 green points saved to database.');
    });
  });
}

/**
 * Render Gamification Badges (derived dynamically from real logged activities)
 */
export function renderBadges() {
  if (!DOM.badgesContainer) return;
  DOM.badgesContainer.innerHTML = '';

  const acts = AppState.activities || [];
  const analysis = window.AIEngine ? window.AIEngine.analyzeBehavior(AppState.history) : null;
  const greenScoreVal = (analysis && acts.length > 0 && window.AIEngine)
    ? window.AIEngine.calculateGreenScore(analysis.dailyAvg).score
    : 0;

  const hasGreenCommute = acts.some(a => ['metro_train', 'bus_public', 'bicycle_walk'].includes(a.subType || a.sub_type));
  const hasElectricity = acts.some(a => a.category === 'electricity');
  const hasWasteCredit = acts.some(a => a.category === 'waste' && (Number(a.co2e) <= 0 || ['recycled_plastic_paper', 'composted_organic'].includes(a.subType || a.sub_type)));
  const hasPlantMeal = acts.some(a => a.category === 'food' && ['diet_vegetarian', 'diet_vegan', 'meal_vegetarian', 'meal_vegan'].includes(a.subType || a.sub_type));

  const unlockMap = {
    'badge-1': hasGreenCommute,
    'badge-2': hasElectricity,
    'badge-3': hasWasteCredit,
    'badge-4': hasPlantMeal,
    'badge-5': greenScoreVal >= 85 && acts.length > 0,
    'badge-6': acts.length >= 5,
  };

  let unlockedCount = 0;

  AppState.badges.forEach(b => {
    const unlocked = Boolean(unlockMap[b.id]);
    const status = unlocked ? 'unlocked' : 'in_progress';
    if (unlocked) unlockedCount += 1;
    const card = document.createElement('div');
    card.className = `badge-card ${status}`;
    card.innerHTML = `
      <div class="badge-card-top">
        <span class="cat-dot ${b.category || 'transport'}"></span>
        <span class="badge-status-pill ${unlocked ? 'unlocked' : ''}">
          ${unlocked ? '✓ Unlocked' : 'In Progress'}
        </span>
      </div>
      <div class="badge-name">${escapeHtml(b.title)}</div>
      <div class="badge-desc">${escapeHtml(b.description)}</div>
    `;
    DOM.badgesContainer.appendChild(card);
  });

  if (DOM.milestonesHeaderBadge) {
    DOM.milestonesHeaderBadge.textContent = `${unlockedCount} / ${AppState.badges.length} Unlocked`;
  }
  if (DOM.histMilestonesCount) {
    DOM.histMilestonesCount.textContent = `${unlockedCount} / ${AppState.badges.length}`;
  }
}

/**
 * Render History Summary Strip Metrics
 */
export function renderHistorySummary() {
  const acts = AppState.activities || [];
  const hist = (AppState.history || []).slice(-14);

  if (DOM.histTotalEntries) {
    DOM.histTotalEntries.textContent = String(acts.length);
  }

  const total14 = hist.reduce((s, d) => s + (typeof d.total === 'number' ? d.total : (parseFloat(d.total) || 0)), 0);
  if (DOM.histTotalCo2) {
    DOM.histTotalCo2.textContent = `${total14.toFixed(1)} kg`;
  }

  const catTotals = { transport: 0, electricity: 0, food: 0, water: 0, waste: 0, shopping: 0, gas: 0 };
  hist.forEach(d => {
    Object.keys(catTotals).forEach(k => {
      catTotals[k] += Math.max(0, d[k] || 0);
    });
  });

  let topKey = 'transport';
  let topVal = -1;
  Object.entries(catTotals).forEach(([k, v]) => {
    if (v > topVal) {
      topVal = v;
      topKey = k;
    }
  });

  const catMeta = (window.CarbonCalc && window.CarbonCalc.categoriesMeta)
    ? window.CarbonCalc.categoriesMeta[topKey] || { name: topKey }
    : { name: topKey };
  const pct = total14 > 0 ? Math.round((topVal / total14) * 100) : 0;

  if (DOM.histTopCategory) {
    DOM.histTopCategory.textContent = catMeta.name;
  }
  if (DOM.histTopCategorySub) {
    DOM.histTopCategorySub.textContent = `${topVal.toFixed(1)} kg (${pct}% of 14d total)`;
  }
}

/**
 * Render Active Challenges (computed dynamically from real logged activities)
 */
export function renderChallenges() {
  if (!DOM.challengesContainer) return;
  DOM.challengesContainer.innerHTML = '';

  const acts = AppState.activities || [];
  const countMap = {
    'ch-1': acts.filter(a => ['metro_train', 'bus_public', 'bicycle_walk'].includes(a.subType || a.sub_type)).length,
    'ch-2': acts.filter(a => a.category === 'food' && ['diet_vegetarian', 'diet_vegan', 'meal_vegetarian', 'meal_vegan'].includes(a.subType || a.sub_type)).length,
    'ch-3': acts.filter(a => a.category === 'waste' && (Number(a.co2e) <= 0 || ['recycled_plastic_paper', 'composted_organic'].includes(a.subType || a.sub_type))).length,
  };

  AppState.challenges.forEach(ch => {
    const current = Math.min(ch.target, countMap[ch.id] || 0);
    const pct = Math.min(100, Math.round((current / ch.target) * 100));
    const card = document.createElement('div');
    card.className = 'challenge-card';
    card.innerHTML = `
      <div class="challenge-top">
        <div class="challenge-title-wrap">
          <span class="cat-dot ${ch.category || 'transport'}"></span>
          <span>${escapeHtml(ch.title)}</span>
        </div>
        <span class="challenge-reward">+${ch.rewardPoints} pts</span>
      </div>
      <div class="progress-track">
        <div class="progress-bar-fill" style="width: ${pct}%"></div>
      </div>
      <div class="challenge-footer">
        <span>${current} / ${ch.target} ${escapeHtml(ch.unit)} logged (${pct}%)</span>
        <span style="color: var(--accent-mint); font-weight: 500;">${pct >= 100 ? 'Completed' : 'Live SQLite'}</span>
      </div>
    `;
    DOM.challengesContainer.appendChild(card);
  });
}

/**
 * Compute eco tier title from Green Points
 */
function getExplorerTitle(points) {
  if (points >= 600) return 'Forest Friend';
  if (points >= 500) return 'Eco Champion';
  if (points >= 400) return 'Growing every day';
  if (points >= 250) return 'Mindful Mover';
  return 'Fresh Starter';
}

/**
 * Fetch real SQLite leaderboard & dataset summary from Flask API
 */
export async function refreshLeaderboard() {
  if (!AppState.isOnline) {
    renderLeaderboard();
    return;
  }
  try {
    const data = await API.getLeaderboard();
    if (data && Array.isArray(data.explorers)) {
      AppState.leaderboard = data;
      Storage.set('ecotrack_leaderboard', data);
      const activeId = AppState.userProfile.id || 1;
      const me = data.explorers.find(u => u.id === activeId);
      if (me) {
        AppState.userProfile = {
          ...AppState.userProfile,
          id: me.id,
          name: me.name,
          email: me.email,
          college: me.college,
          greenPoints: me.greenPoints,
          streakDays: me.streakDays,
        };
        Storage.set('ecotrack_user_profile', AppState.userProfile);
      }
    }
  } catch (err) {
    console.warn('Could not load /api/leaderboard:', err);
  }
  renderLeaderboard();
}

/**
 * Render Real SQLite Community Leaderboard + 10,000-Record Dataset Benchmark
 */
export function renderLeaderboard() {
  if (!DOM.leaderboardList) return;

  const profile = AppState.userProfile || {};
  const activeId = profile.id || 1;
  const userPoints = Number(profile.greenPoints) || 0;
  const userStreak = Number(profile.streakDays) || 0;
  const userName = (profile.name || 'Pratik').trim() || 'Pratik';

  const apiExplorers = (AppState.leaderboard && Array.isArray(AppState.leaderboard.explorers))
    ? AppState.leaderboard.explorers
    : [];

  let entries = [];
  if (apiExplorers.length > 0) {
    entries = apiExplorers.map(u => ({
      id: u.id,
      name: u.name,
      college: u.college || 'VIT Pune',
      title: getExplorerTitle(Number(u.greenPoints) || 0),
      points: Number(u.greenPoints) || 0,
      streakDays: Number(u.streakDays) || 0,
      activityCount: Number(u.activityCount) || 0,
      avgDailyCo2e: Number(u.avgDailyCo2e) || 0,
      datasetBenchmark: u.datasetBenchmark || null,
      isUser: u.id === activeId,
    }));
  } else {
    // Offline fallback shows only the current real profile (zero fake demo peers)
    entries = [{
      id: activeId,
      name: userName,
      college: profile.college || 'VIT Pune',
      title: getExplorerTitle(userPoints),
      points: userPoints,
      streakDays: userStreak,
      activityCount: (AppState.activities || []).length,
      avgDailyCo2e: 0,
      datasetBenchmark: null,
      isUser: true,
    }];
  }

  entries.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.streakDays !== a.streakDays) return b.streakDays - a.streakDays;
    return (a.id || 0) - (b.id || 0);
  });

  const totalCount = entries.length;
  const userIdx = Math.max(0, entries.findIndex(e => e.isUser));
  const userRank = userIdx + 1;
  const activeEntry = entries[userIdx] || entries[0];

  if (DOM.leaderboardRankDisplay) {
    DOM.leaderboardRankDisplay.innerHTML = `#${userRank} <span class="leaderboard-rank-total">of ${totalCount} ${totalCount === 1 ? 'explorer' : 'explorers'}</span>`;
  }

  if (DOM.leaderboardUserPointsPill) {
    DOM.leaderboardUserPointsPill.textContent = `${activeEntry.points} pts`;
  }

  if (DOM.leaderboardUserStreakPill) {
    DOM.leaderboardUserStreakPill.textContent = `${activeEntry.streakDays}d streak`;
  }

  if (DOM.leaderboardRankSubtitle) {
    if (totalCount === 1) {
      DOM.leaderboardRankSubtitle.textContent = `${activeEntry.activityCount} real activities logged in SQLite. Use Profile → Switch user account to add teammates to the database board.`;
    } else if (userRank === 1) {
      DOM.leaderboardRankSubtitle.textContent = "You're #1 on the live SQLite community board! Keep logging real eco-actions to maintain your lead.";
    } else {
      const ahead = entries[userIdx - 1];
      const gap = Math.max(0, ahead.points - activeEntry.points);
      DOM.leaderboardRankSubtitle.textContent = gap === 0
        ? `Tied with ${ahead.name} — log one more activity to move into #${userRank - 1}.`
        : `Only ${gap} pts behind ${ahead.name} — log activities or adopt habits to climb the SQLite board.`;
    }
  }

  DOM.leaderboardList.innerHTML = '';
  entries.forEach((entry, idx) => {
    const rank = idx + 1;
    const initial = entry.name.charAt(0).toUpperCase() || 'E';
    const displayName = entry.isUser ? `You — ${entry.name}` : entry.name;
    const details = [
      entry.title,
      entry.college,
      `${entry.activityCount} logs`,
      entry.streakDays > 0 ? `${entry.streakDays}d streak` : null,
    ].filter(Boolean).join(' · ');

    const rankClass = rank <= 3 ? ` rank-top-${rank}` : '';
    const row = document.createElement('div');
    row.className = `leaderboard-row${entry.isUser ? ' is-user' : ''}${rankClass}`;
    row.innerHTML = `
      <div class="leaderboard-row-left">
        <span class="leaderboard-rank-num tabular-num">${rank}</span>
        <span class="leaderboard-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <div class="leaderboard-person">
          <div class="leaderboard-name">
            <span>${escapeHtml(displayName)}</span>
            ${entry.isUser ? '<span class="leaderboard-you-tag">You</span>' : ''}
          </div>
          <div class="leaderboard-role">${escapeHtml(details)}</div>
        </div>
      </div>
      <div class="leaderboard-row-right">
        <span class="leaderboard-points tabular-num">${entry.points}</span>
        <span class="leaderboard-pts-unit">pts</span>
      </div>
    `;
    DOM.leaderboardList.appendChild(row);
  });

  // Render Dataset Benchmark Card (10,000-record dataset percentiles)
  if (DOM.leaderboardDatasetBenchmark) {
    const ds = AppState.leaderboard?.datasetSummary;
    const bench = activeEntry.datasetBenchmark;
    if (ds && ds.rowCount) {
      const dailyStats = ds.targetDailyStats || {};
      const userBenchHtml = bench
        ? `<div class="ds-bench-highlight">
             <strong>Your Logged Footprint (${bench.dailyCo2e.toFixed(2)} kg/day):</strong>
             <span>Lower than <span class="tabular-num">${bench.betterThanDatasetPct}%</span> of ${ds.rowCount.toLocaleString()} real profiles (${escapeHtml(bench.standing)})</span>
           </div>`
        : `<div class="ds-bench-highlight">
             <strong>Your Logged Footprint:</strong>
             <span>Log an activity to benchmark your daily average against ${ds.rowCount.toLocaleString()} dataset profiles.</span>
           </div>`;

      DOM.leaderboardDatasetBenchmark.innerHTML = `
        <div class="ds-bench-stats-row">
          <div class="ds-bench-stat">
            <span class="ds-bench-lbl">Dataset Size</span>
            <span class="ds-bench-val tabular-num">${ds.rowCount.toLocaleString()}</span>
          </div>
          <div class="ds-bench-stat">
            <span class="ds-bench-lbl">25th Percentile</span>
            <span class="ds-bench-val tabular-num">${dailyStats.p25 ?? '—'} kg/day</span>
          </div>
          <div class="ds-bench-stat">
            <span class="ds-bench-lbl">Dataset Median</span>
            <span class="ds-bench-val tabular-num">${dailyStats.median ?? '—'} kg/day</span>
          </div>
          <div class="ds-bench-stat">
            <span class="ds-bench-lbl">75th Percentile</span>
            <span class="ds-bench-val tabular-num">${dailyStats.p75 ?? '—'} kg/day</span>
          </div>
        </div>
        ${userBenchHtml}
      `;
    } else {
      DOM.leaderboardDatasetBenchmark.innerHTML = `
        <div class="ds-bench-highlight">
          <span>Connect to the Flask backend to compare your footprint against the 10,000-record Carbon Footprint dataset.</span>
        </div>
      `;
    }
  }
}

const DAILY_STAGES = [
  { num: 1, title: 'Stage 1 · Commute & Travel', dot: 'transport', categories: ['transport'] },
  { num: 2, title: 'Stage 2 · Food & Kitchen', dot: 'food', categories: ['food', 'gas'] },
  { num: 3, title: 'Stage 3 · Home Energy & Cooling', dot: 'electricity', categories: ['electricity'] },
  { num: 4, title: 'Stage 4 · Water, Waste & Shopping', dot: 'water', categories: ['water', 'waste', 'shopping'] }
];

function formatCo2Badge(co2Val) {
  return `${co2Val > 0 ? '+' : ''}${co2Val.toFixed(2)} kg`;
}

function buildFlatActivityRow(act) {
  const tr = document.createElement('tr');
  const catMeta = (window.CarbonCalc && window.CarbonCalc.categoriesMeta)
    ? window.CarbonCalc.categoriesMeta[act.category] || { name: act.category }
    : { name: act.category };

  const monthlyBadge = act.period === 'monthly'
    ? `<span class="trend-badge" style="font-size: 0.72rem; padding: 2px 7px; margin-left: 6px;">monthly</span>`
    : '';

  const syncBadge = act.syncPending
    ? `<span class="trend-badge" style="color: var(--accent-amber); font-size: 0.72rem; padding: 2px 7px; margin-left: 6px;">pending sync</span>`
    : '';

  const co2Val = typeof act.co2e === 'number' ? act.co2e : (parseFloat(act.co2e) || 0);
  const label = escapeHtml(act.activityName || act.subTypeLabel || act.subType || '');

  tr.innerHTML = `
    <td>${escapeHtml(act.date || '')} <span style="color: var(--text-muted); font-size: 0.8rem;">${escapeHtml(act.time || '')}</span></td>
    <td>
      <span class="cat-pill">
        <span class="cat-dot ${escapeHtml(act.category)}"></span>
        <span>${escapeHtml(catMeta.name)}</span>
      </span>
    </td>
    <td style="font-weight: 500; color: var(--text-primary);">${label}${monthlyBadge}${syncBadge}</td>
    <td>${escapeHtml(act.amount)} ${escapeHtml(act.unit || '')}</td>
    <td style="color: ${co2Val <= 0 ? 'var(--accent-mint)' : 'var(--text-primary)'}; font-weight: 600;">
      ${formatCo2Badge(co2Val)}
    </td>
    <td style="color: var(--text-secondary); font-weight: 500;">+${act.pointsEarned || 10}</td>
    <td>
      <button class="btn-delete-activity" data-id="${escapeHtml(act.id)}" title="Delete activity">Delete</button>
    </td>
  `;
  return tr;
}

function buildGroupedCheckinNodes(group, isExpanded) {
  const summaryTr = document.createElement('tr');
  summaryTr.className = 'checkin-summary-row';
  summaryTr.dataset.checkinKey = group.key;

  const isMonthly = group.period === 'monthly';
  const totalCo2 = group.items.reduce((s, a) => s + (typeof a.co2e === 'number' ? a.co2e : (parseFloat(a.co2e) || 0)), 0);
  const totalPts = group.items.reduce((s, a) => s + (a.pointsEarned || 10), 0);
  const stageCount = isMonthly
    ? group.items.length
    : DAILY_STAGES.filter(st => group.items.some(a => st.categories.includes(a.category))).length;

  const summaryLabels = group.items
    .slice(0, 3)
    .map(a => a.activityName || a.subTypeLabel || a.subType || a.category)
    .join(' · ');
  const extraCount = group.items.length > 3 ? ` +${group.items.length - 3} more` : '';

  const pillLabel = isMonthly ? 'Monthly Utilities' : `Daily Check-in · ${stageCount}/4 Stages`;
  const dotClass = isMonthly ? 'electricity' : 'transport';

  summaryTr.innerHTML = `
    <td>${escapeHtml(group.date)} <span style="color: var(--text-muted); font-size: 0.8rem;">${escapeHtml(group.time)}</span></td>
    <td>
      <span class="cat-pill">
        <span class="cat-dot ${dotClass}"></span>
        <span>${pillLabel}</span>
      </span>
    </td>
    <td style="font-weight: 500; color: var(--text-primary);">
      ${escapeHtml(summaryLabels)}${extraCount ? `<span style="color: var(--text-muted); font-weight: 400;">${escapeHtml(extraCount)}</span>` : ''}
    </td>
    <td>${group.items.length} entries</td>
    <td style="color: ${totalCo2 <= 0 ? 'var(--accent-mint)' : 'var(--text-primary)'}; font-weight: 600;">
      ${formatCo2Badge(totalCo2)}
    </td>
    <td style="color: var(--text-secondary); font-weight: 500;">+${totalPts}</td>
    <td>
      <button type="button" class="btn-expand-checkin ${isExpanded ? 'expanded' : ''}" data-checkin-key="${escapeHtml(group.key)}" aria-expanded="${isExpanded}">
        ${isExpanded ? '▾ Hide Stages' : '▸ Expand 4 Stages'}
      </button>
    </td>
  `;

  if (!isExpanded) return [summaryTr];

  const detailTr = document.createElement('tr');
  detailTr.className = 'checkin-expanded-row';

  const stageCardsHtml = (isMonthly
    ? [{ num: 1, title: 'Monthly Utilities Breakdown', dot: 'electricity', items: group.items }]
    : DAILY_STAGES.map(st => ({
        ...st,
        items: group.items.filter(a => st.categories.includes(a.category))
      }))
  ).map(stage => {
    const stageCo2 = stage.items.reduce((s, a) => s + (typeof a.co2e === 'number' ? a.co2e : (parseFloat(a.co2e) || 0)), 0);
    const itemsHtml = stage.items.length > 0
      ? stage.items.map(a => {
          const itemCo2 = typeof a.co2e === 'number' ? a.co2e : (parseFloat(a.co2e) || 0);
          return `
            <div class="checkin-stage-item">
              <div class="checkin-stage-item-info">
                <span class="checkin-stage-item-name">${escapeHtml(a.activityName || a.subTypeLabel || a.subType || '')}</span>
                <span class="checkin-stage-item-meta">${escapeHtml(a.amount)} ${escapeHtml(a.unit || '')}</span>
              </div>
              <div class="checkin-stage-item-right">
                <span class="checkin-stage-co2" style="color: ${itemCo2 <= 0 ? 'var(--accent-mint)' : 'var(--text-primary)'};">${formatCo2Badge(itemCo2)}</span>
                <button class="btn-delete-activity" data-id="${escapeHtml(a.id)}" title="Delete activity" style="padding: 0.18rem 0.48rem; font-size: 0.7rem;">Delete</button>
              </div>
            </div>
          `;
        }).join('')
      : `<div class="checkin-stage-empty">No emissions logged in this stage</div>`;

    return `
      <div class="checkin-stage-card">
        <div class="checkin-stage-head">
          <span class="checkin-stage-title"><span class="cat-dot ${stage.dot}"></span>${escapeHtml(stage.title)}</span>
          <span class="checkin-stage-co2">${stage.items.length > 0 ? formatCo2Badge(stageCo2) : '—'}</span>
        </div>
        <div class="checkin-stage-items">${itemsHtml}</div>
      </div>
    `;
  }).join('');

  detailTr.innerHTML = `<td colspan="7"><div class="checkin-stages-grid" style="${isMonthly ? 'grid-template-columns: 1fr;' : ''}">${stageCardsHtml}</div></td>`;
  return [summaryTr, detailTr];
}

/**
 * Render History Activity Table (Grouped 4-Stage Check-ins or Flat Rows) with Delete button
 */
export function renderActivityTable() {
  if (!DOM.activityTableBody) return;
  DOM.activityTableBody.innerHTML = '';

  const catFilter = AppState.historyFilterCategory || 'all';
  const query = (AppState.historySearchQuery || '').trim().toLowerCase();
  const useGrouped = catFilter === 'all' && (AppState.historyViewMode || 'grouped') === 'grouped';

  const matchesQuery = (act) => {
    if (!query) return true;
    const catMeta = (window.CarbonCalc && window.CarbonCalc.categoriesMeta)
      ? window.CarbonCalc.categoriesMeta[act.category] || { name: act.category }
      : { name: act.category };
    const haystack = `${act.date || ''} ${act.time || ''} ${act.category || ''} ${catMeta.name || ''} ${act.activityName || ''} ${act.subTypeLabel || ''} ${act.subType || ''}`.toLowerCase();
    return haystack.includes(query);
  };

  if (!useGrouped) {
    const filtered = (AppState.activities || []).filter(act => {
      if (catFilter !== 'all' && act.category !== catFilter) return false;
      return matchesQuery(act);
    });

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td colspan="7" class="history-empty-state">No logged activities match the selected filter.</td>`;
      DOM.activityTableBody.appendChild(tr);
      return;
    }

    filtered.slice(0, 100).forEach(act => {
      DOM.activityTableBody.appendChild(buildFlatActivityRow(act));
    });
    return;
  }

  // Group activities sharing exact check-in timestamp + period
  const groups = [];
  const groupMap = new Map();
  (AppState.activities || []).slice(0, 100).forEach(act => {
    const stamp = act.loggedAt || `${act.date || ''}_${act.time || ''}`;
    const key = `${act.period || 'daily'}|${stamp}`;
    if (!groupMap.has(key)) {
      const grp = {
        key,
        period: act.period || 'daily',
        date: act.date || '',
        time: act.time || '',
        items: []
      };
      groupMap.set(key, grp);
      groups.push(grp);
    }
    groupMap.get(key).items.push(act);
  });

  const filteredGroups = groups.filter(g => g.items.some(matchesQuery));
  if (filteredGroups.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="7" class="history-empty-state">No logged activities match the selected filter.</td>`;
    DOM.activityTableBody.appendChild(tr);
    return;
  }

  // Auto-expand the newest multi-item check-in until the user manually toggles one
  const firstMulti = filteredGroups.find(g => g.items.length > 1);
  if (firstMulti && !AppState.hasUserToggledCheckin) {
    AppState.expandedCheckins = { [firstMulti.key]: true };
  }

  filteredGroups.forEach(group => {
    if (group.items.length === 1) {
      DOM.activityTableBody.appendChild(buildFlatActivityRow(group.items[0]));
    } else {
      const isExpanded = Boolean(AppState.expandedCheckins?.[group.key]);
      buildGroupedCheckinNodes(group, isExpanded).forEach(node => {
        DOM.activityTableBody.appendChild(node);
      });
    }
  });
}

/**
 * Render Today's Mini Activities List in the Logger Tab (Daily activities only)
 */
export function renderTodayMiniList() {
  if (!DOM.todayLogsMiniList) return;
  DOM.todayLogsMiniList.innerHTML = '';

  const todayStr = formatLocalDate(new Date());
  // Show only period === 'daily' (exclude monthly entries)
  const todayActs = AppState.activities.filter(a => a.date === todayStr && (a.period === 'daily' || !a.period));

  const panelSubtitle = DOM.todayLogsMiniList.closest('.today-logs-card')?.querySelector('.panel-subtitle');
  if (panelSubtitle) {
    const dailyRunningTotal = todayActs.reduce((sum, a) => sum + (typeof a.co2e === 'number' ? a.co2e : (parseFloat(a.co2e) || 0)), 0);
    panelSubtitle.textContent = `Running total for today: ${dailyRunningTotal.toFixed(2)} kg CO₂`;
  }

  if (todayActs.length === 0) {
    DOM.todayLogsMiniList.innerHTML = `
      <div style="text-align: center; padding: 2rem 1rem; color: var(--text-muted); font-size: 0.8rem;">
        No entries logged today yet.<br>Use the form on the left to add your first activity.
      </div>
    `;
    return;
  }

  todayActs.forEach(act => {
    const co2Val = typeof act.co2e === 'number' ? act.co2e : (parseFloat(act.co2e) || 0);

    const itemEl = document.createElement('div');
    itemEl.className = 'today-log-item';
    itemEl.innerHTML = `
      <div class="today-log-item-left">
        <span class="cat-dot ${act.category}"></span>
        <div>
          <div style="font-weight: 500; color: var(--text-primary); font-size: 0.82rem;">${act.subTypeLabel || act.activityName || act.subType}</div>
          <div style="font-size: 0.7rem; color: var(--text-muted); font-family: var(--font-mono);">${act.amount} ${act.unit || ''} • ${act.time || ''}</div>
        </div>
      </div>
      <div class="today-log-co2 tabular-num"${co2Val < 0 ? ' style="color: var(--accent-green);"' : ''}>${co2Val < 0 ? '' : '+'}${co2Val.toFixed(2)} kg</div>
    `;
    DOM.todayLogsMiniList.appendChild(itemEl);
  });
}

/**
 * Update Machine Learning Future Predictions (calls /api/predict when online)
 */
export async function updateFuturePredictions() {
  if (!window.CarbonCharts) return;
  const history = AppState.history || [];
  const modifiers = {
    transport: AppState.whatIfModifiers.transportReduction || 0,
    electricity: AppState.whatIfModifiers.electricityReduction || 0,
    diet: AppState.whatIfModifiers.dietReduction || 0
  };

  const modelBadge = DOM.predictionModelBadge || document.getElementById('predictionModelBadge');
  const modelSub = DOM.predictionModelSubtitle || document.getElementById('predictionModelSubtitle');

  let predResult = null;
  let source = 'Local fallback';

  if (AppState.isOnline) {
    try {
      const res = await API.predict(history, modifiers);
      if (res && res.baselineForecast && res.optimizedForecast) {
        const lastDate = (history.length > 0 && history[history.length - 1].date)
          ? new Date(history[history.length - 1].date)
          : new Date();

        const forecastLabels = [];
        for (let j = 1; j <= res.baselineForecast.length; j++) {
          const nextDate = new Date(lastDate);
          nextDate.setDate(lastDate.getDate() + j);
          forecastLabels.push(nextDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
        }

        predResult = {
          forecastLabels,
          baselineForecast: res.baselineForecast,
          optimizedForecast: res.optimizedForecast,
          regressionSlope: res.slope,
          regressionIntercept: res.intercept,
          projectedSavingsKg: res.projectedWeeklySavingsKg,
          modelType: res.model || 'Scikit-Learn LinearRegression (Flask)',
          rSquared: res.rSquared
        };
        source = 'Flask model';
      }
    } catch (err) {
      console.warn('API predict failed, falling back to local OLS regressor:', err);
    }
  }

  // Fallback to client-side local OLS regressor if offline or predict failed
  if (!predResult && window.AIEngine) {
    predResult = window.AIEngine.predictFutureEmissions(history, AppState.whatIfModifiers);
    source = 'Local fallback';
  }

  if (predResult) {
    if (DOM.projectedSavingsDisplay) {
      DOM.projectedSavingsDisplay.textContent = `${predResult.projectedSavingsKg} kg`;
    }
    if (modelBadge) {
      modelBadge.textContent = source;
      modelBadge.className = source === 'Flask model' ? 'trend-badge positive' : 'trend-badge';
    }
    if (modelSub) {
      modelSub.textContent = source === 'Flask model'
        ? 'Status Quo vs Optimized Scenario (Scikit-Learn OLS)'
        : 'Status Quo vs Optimized Scenario (Local OLS fallback)';
    }
    window.CarbonCharts.updatePrediction(predResult);
  }
}

/**
 * Build continuous local 14-day history spreading monthly entries across calendar month
 */
export function buildLocalHistory(days = 14) {
  const today = new Date();
  const dateList = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dateList.push(formatLocalDate(d));
  }

  const categories = ['transport', 'electricity', 'food', 'water', 'waste', 'shopping', 'gas'];
  const summaryMap = {};
  dateList.forEach(d => {
    const entry = { date: d, total: 0 };
    categories.forEach(cat => { entry[cat] = 0; });
    summaryMap[d] = entry;
  });

  const acts = AppState.activities || [];
  let hasRealData = false;

  acts.forEach(act => {
    const actDate = act.date || (act.loggedAt ? act.loggedAt.substring(0, 10) : null);
    const co2Val = typeof act.co2e === 'number' ? act.co2e : (parseFloat(act.co2e) || 0);
    if (!actDate || co2Val <= 0) return;

    if (act.period === 'monthly') {
      const y = parseInt(actDate.substring(0, 4), 10);
      const m = parseInt(actDate.substring(5, 7), 10);
      const daysInMonth = new Date(y, m, 0).getDate();
      const dailyShare = co2Val / daysInMonth;

      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const dStr = `${y}-${String(m).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        if (summaryMap[dStr]) {
          summaryMap[dStr].total += dailyShare;
          if (summaryMap[dStr][act.category] !== undefined) {
            summaryMap[dStr][act.category] += dailyShare;
          }
          hasRealData = true;
        }
      }
    } else {
      if (summaryMap[actDate]) {
        summaryMap[actDate].total += co2Val;
        if (summaryMap[actDate][act.category] !== undefined) {
          summaryMap[actDate][act.category] += co2Val;
        }
        hasRealData = true;
      }
    }
  });

  if (!hasRealData) {
    const emptyHistory = dateList.map(d => summaryMap[d]);
    return {
      history: emptyHistory,
      isSampleData: false
    };
  }

  const history = dateList.map(d => {
    const item = summaryMap[d];
    item.total = parseFloat(item.total.toFixed(3));
    categories.forEach(cat => {
      item[cat] = parseFloat(item[cat].toFixed(3));
    });
    return item;
  });
  return { history, isSampleData: false };
}

/**
 * Fetch Dataset-Trained ML Model Info and run initial prediction
 */
export async function refreshMLInfo() {
  if (!AppState.isOnline) {
    renderMLEstimator();
    return;
  }
  try {
    const info = await API.getMLInfo();
    AppState.mlInfo = info;
    if (DOM.mlModelMetaBadge && info && info.metrics) {
      DOM.mlModelMetaBadge.textContent = `${info.selectedModel} · R² ${info.metrics.r2} · ${info.rowCount.toLocaleString()} rows`;
      DOM.mlModelMetaBadge.className = 'trend-badge positive';
    }
    if (DOM.mlDriversList && info && Array.isArray(info.topFeatureDrivers)) {
      DOM.mlDriversList.innerHTML = info.topFeatureDrivers.slice(0, 5).map(d => `
        <div class="ml-driver-row">
          <span class="ml-driver-name">${escapeHtml(d.label)}</span>
          <div class="ml-driver-bar-wrap">
            <div class="ml-driver-bar" style="width: ${Math.min(100, d.sharePct * 2)}%"></div>
          </div>
          <span class="ml-driver-pct tabular-num">${d.sharePct}%</span>
        </div>
      `).join('');
    }
    await runMLEstimateFromForm();
  } catch (err) {
    console.warn('Could not load /api/ml/info:', err);
    renderMLEstimator();
  }
}

export function readMLProfileFromForm() {
  const form = DOM.mlEstimatorForm;
  if (!form) return null;
  const recycling = [];
  form.querySelectorAll('input[name="mlRecycling"]:checked').forEach(cb => recycling.push(cb.value));
  const transport = form.querySelector('#mlInputTransport')?.value || 'public';
  return {
    Diet: form.querySelector('#mlInputDiet')?.value || 'vegetarian',
    Transport: transport,
    'Vehicle Type': transport === 'private' ? (form.querySelector('#mlInputVehicleType')?.value || 'petrol') : 'none',
    'Vehicle Monthly Distance Km': parseFloat(form.querySelector('#mlInputVehicleKm')?.value || '180') || 0,
    'Heating Energy Source': form.querySelector('#mlInputHeating')?.value || 'electricity',
    'Frequency of Traveling by Air': form.querySelector('#mlInputAirTravel')?.value || 'rarely',
    'Monthly Grocery Bill': parseFloat(form.querySelector('#mlInputGrocery')?.value || '150') || 0,
    'Waste Bag Weekly Count': parseFloat(form.querySelector('#mlInputWasteCount')?.value || '2') || 0,
    'How Long TV PC Daily Hour': parseFloat(form.querySelector('#mlInputScreenHours')?.value || '5') || 0,
    'Energy efficiency': form.querySelector('#mlInputEfficiency')?.value || 'Sometimes',
    Recycling: recycling,
  };
}

export async function runMLEstimateFromForm() {
  const payload = readMLProfileFromForm();
  if (!payload) return;
  if (!AppState.isOnline) {
    renderMLEstimator();
    return;
  }
  try {
    const res = await API.estimateLifestyle(payload);
    AppState.mlEstimate = res;
    renderMLEstimator();
  } catch (err) {
    console.warn('ML estimate failed:', err);
  }
}

export function renderMLEstimator() {
  const est = AppState.mlEstimate;
  if (!est) {
    if (DOM.mlPredictedMonthly) DOM.mlPredictedMonthly.textContent = AppState.isOnline ? '—' : 'Offline';
    if (DOM.mlPredictedDaily) DOM.mlPredictedDaily.textContent = AppState.isOnline ? '—' : 'Start Flask API';
    if (DOM.mlDatasetPercentile) DOM.mlDatasetPercentile.textContent = AppState.isOnline ? 'Ready' : 'Flask required';
    if (DOM.mlScenariosList) {
      DOM.mlScenariosList.innerHTML = `<p class="panel-subtitle">Start the Flask server to run the Scikit-Learn model trained on 10,000 carbon footprint profiles.</p>`;
    }
    return;
  }

  if (DOM.mlPredictedMonthly) DOM.mlPredictedMonthly.textContent = `${est.predictedMonthlyCo2e} kg`;
  if (DOM.mlPredictedDaily) DOM.mlPredictedDaily.textContent = `${est.predictedDailyCo2e} kg/day`;
  if (DOM.mlDatasetPercentile) {
    DOM.mlDatasetPercentile.textContent = `Lower than ${est.betterThanDatasetPct}% of ${est.datasetRows.toLocaleString()} profiles`;
    DOM.mlDatasetPercentile.className = est.betterThanDatasetPct >= 50 ? 'trend-badge positive' : 'trend-badge negative';
  }

  if (DOM.mlScenariosList) {
    const scenarios = est.counterfactualScenarios || [];
    if (scenarios.length === 0) {
      DOM.mlScenariosList.innerHTML = `<p class="panel-subtitle">Your current profile already optimizes the top modeled emission levers.</p>`;
    } else {
      DOM.mlScenariosList.innerHTML = scenarios.map(s => `
        <div class="ml-scenario-item">
          <div>
            <div class="ml-scenario-title">${escapeHtml(s.title)}</div>
            <div class="ml-scenario-sub">New modeled output: ${s.newMonthlyCo2e} kg/mo</div>
          </div>
          <span class="trend-badge positive tabular-num">−${s.monthlySavingKg} kg/mo</span>
        </div>
      `).join('');
    }
  }
}

/**
 * Refresh continuous 14-day summary & real activities from SQLite, update charts & KPIs
 */
export async function refreshSummaryAndCharts() {
  const userId = AppState.userProfile.id || 1;
  if (AppState.isOnline) {
    try {
      const [summaryDays, serverActivities] = await Promise.all([
        API.getSummary(14, userId),
        API.listActivities({ limit: 100, userId })
      ]);

      if (Array.isArray(serverActivities)) {
        const pendingLocal = (AppState.activities || []).filter(a => a.syncPending);
        const normalizedServer = serverActivities.map(a => {
          const iso = a.logged_at || a.loggedAt || '';
          const { date: datePart, time: timePart } = parseActivityTimestamp(iso);
          const catMeta = window.CarbonCalc?.factors?.[a.category]?.[a.sub_type || a.subType];
          const label = catMeta?.label || a.sub_type || a.subType || a.category;
          return {
            id: a.id,
            userId: a.user_id || userId,
            date: datePart,
            time: timePart,
            loggedAt: iso,
            category: a.category,
            subType: a.sub_type || a.subType,
            activityName: label,
            amount: a.amount,
            unit: catMeta?.unit || '',
            co2e: a.co2e,
            pointsEarned: 10,
            subTypeLabel: label,
            period: a.period || 'daily',
            syncPending: false,
          };
        });
        AppState.activities = [...pendingLocal, ...normalizedServer];
        Storage.set('ecotrack_activities', AppState.activities);
      }

      if (Array.isArray(summaryDays) && summaryDays.length > 0) {
        AppState.history = summaryDays;
        AppState.isSampleData = false;
        Storage.set('ecotrack_history', AppState.history);
      }
    } catch (err) {
      console.warn('API getSummary/listActivities failed, using local history calculation:', err);
      const local = buildLocalHistory(14);
      AppState.history = local.history;
      AppState.isSampleData = local.isSampleData;
    }
  } else {
    const local = buildLocalHistory(14);
    AppState.history = local.history;
    AppState.isSampleData = local.isSampleData;
  }

  await refreshLeaderboard();
  await refreshMissions();
  await refresh30DaySummary();
  renderUserProfile();
  renderKPIs();
  renderHistorySummary();
  renderBadges();
  renderChallenges();
  renderActivityTable();
  renderTodayMiniList();
  renderAIRecommendations();

  if (window.CarbonCharts) {
    window.CarbonCharts.renderCategoryDonut(AppState.history);
    window.CarbonCharts.renderTrendChart(AppState.history, AppState.timeRange);
    window.CarbonCharts.renderHistoryStackedChart(AppState.history, AppState.historyChartMode || 'stacked');
    window.CarbonCharts.renderHistoryRankChart(AppState.history);
  }
  updateFuturePredictions();
}
