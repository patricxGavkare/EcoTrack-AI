/**
 * Daily Micro-Missions, XP Leveling & Virtual Grove Module (missions.js)
 * Backed by SQLite (/api/missions) when online, with clean localStorage fallback offline.
 */

import { AppState, DOM } from './state.js';
import { API } from './api.js';
import { Storage } from './storage.js';
import { renderUserProfile, refreshLeaderboard, showToast } from './dashboard.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeLocalProgress(points) {
  const gam = (AppState.toolsConfig && AppState.toolsConfig.gamification) || {};
  const levels = Array.isArray(gam.levels) && gam.levels.length > 0
    ? [...gam.levels].sort((a, b) => a.minXp - b.minXp)
    : [
        { level: 1, minXp: 0, title: 'Seedling Explorer' },
        { level: 2, minXp: 250, title: 'Earth Ally' },
        { level: 3, minXp: 500, title: 'Green Navigator' },
        { level: 4, minXp: 750, title: 'Climate Steward' },
        { level: 5, minXp: 1000, title: 'Forest Guardian' },
        { level: 6, minXp: 1500, title: 'Net-Zero Pioneer' }
      ];

  const pts = Math.max(0, Number(points) || 0);
  let current = levels[0];
  let next = null;
  for (let i = 0; i < levels.length; i += 1) {
    if (pts >= levels[i].minXp) {
      current = levels[i];
      next = levels[i + 1] || null;
    }
  }

  const span = next ? Math.max(1, next.minXp - current.minXp) : 1;
  const xpInLevel = pts - current.minXp;
  const pctToNextLevel = next ? Math.min(100, Math.max(0, Math.round((xpInLevel / span) * 100))) : 100;
  const xpToNextLevel = next ? Math.max(0, next.minXp - pts) : 0;

  const xpPerTree = Math.max(1, Number(gam.xpPerVirtualTree) || 100);
  const treesGrown = Math.floor(pts / xpPerTree);
  const xpIntoTree = pts % xpPerTree;
  const xpToNextTree = xpIntoTree > 0 ? xpPerTree - xpIntoTree : xpPerTree;

  return {
    levelInfo: {
      level: current.level,
      title: current.title,
      points: pts,
      xpInLevel,
      xpToNextLevel,
      pctToNextLevel,
      nextLevel: next ? next.level : current.level,
      nextTitle: next ? next.title : current.title
    },
    grove: {
      treesGrown,
      xpPerTree,
      xpToNextTree,
      pctToNextTree: Math.round((xpIntoTree / xpPerTree) * 100),
      disclaimer: gam.virtualGroveDisclaimer || 'Virtual trees track your EcoTrack XP milestones (1 tree per 100 pts).'
    }
  };
}

function getOfflineMissionsState() {
  const userId = AppState.userProfile.id || 1;
  const today = getTodayIsoDate();
  const storageKey = `ecotrack_missions_${userId}_${today}`;
  const doneIds = Storage.get(storageKey, []);
  const catalog = (AppState.toolsConfig && Array.isArray(AppState.toolsConfig.dailyMissions))
    ? AppState.toolsConfig.dailyMissions
    : [];

  let earnedTodayXp = 0;
  const missions = catalog.map(m => {
    const completed = doneIds.includes(m.id);
    if (completed) earnedTodayXp += Number(m.xp) || 0;
    return { ...m, completed };
  });

  const points = Number(AppState.userProfile.greenPoints) || 0;
  const progress = computeLocalProgress(points);

  return {
    date: today,
    userId,
    greenPoints: points,
    earnedTodayXp,
    completedCount: missions.filter(m => m.completed).length,
    totalCount: missions.length,
    missions,
    ...progress
  };
}

export async function refreshMissions() {
  const userId = AppState.userProfile.id || 1;
  const today = getTodayIsoDate();

  if (AppState.isOnline) {
    try {
      const res = await API.getMissions(userId, today);
      if (res && Array.isArray(res.missions)) {
        AppState.missionsState = res;
        if (typeof res.greenPoints === 'number') {
          AppState.userProfile.greenPoints = res.greenPoints;
          AppState.userProfile.streakDays = res.streakDays ?? AppState.userProfile.streakDays;
          Storage.set('ecotrack_user_profile', AppState.userProfile);
        }
        renderMissionsAndGrove();
        return;
      }
    } catch (err) {
      console.warn('Could not load /api/missions, using local fallback:', err);
    }
  }

  AppState.missionsState = getOfflineMissionsState();
  renderMissionsAndGrove();
}

export function renderMissionsAndGrove() {
  const state = AppState.missionsState || getOfflineMissionsState();
  const levelInfo = state.levelInfo || computeLocalProgress(AppState.userProfile.greenPoints).levelInfo;
  const grove = state.grove || computeLocalProgress(AppState.userProfile.greenPoints).grove;

  if (DOM.missionsProgressPill) {
    DOM.missionsProgressPill.textContent = `${state.completedCount || 0} / ${state.totalCount || 0} done · +${state.earnedTodayXp || 0} XP today`;
  }

  if (DOM.levelTitleText) {
    DOM.levelTitleText.textContent = `Level ${levelInfo.level} · ${levelInfo.title}`;
  }
  if (DOM.levelProgressBarFill) {
    DOM.levelProgressBarFill.style.width = `${levelInfo.pctToNextLevel}%`;
  }
  if (DOM.levelProgressText) {
    DOM.levelProgressText.textContent = levelInfo.xpToNextLevel > 0
      ? `${levelInfo.points} XP · ${levelInfo.xpToNextLevel} XP to Level ${levelInfo.nextLevel} (${levelInfo.nextTitle})`
      : `${levelInfo.points} XP · Top tier reached`;
  }

  if (DOM.groveTreesDisplay) {
    DOM.groveTreesDisplay.textContent = `${grove.treesGrown} ${grove.treesGrown === 1 ? 'tree' : 'trees'}`;
  }
  if (DOM.groveNextTreeText) {
    DOM.groveNextTreeText.textContent = `${grove.xpToNextTree} XP to next virtual tree (${grove.xpPerTree} XP / tree)`;
  }
  if (DOM.groveDisclaimerText && grove.disclaimer) {
    DOM.groveDisclaimerText.textContent = grove.disclaimer;
  }

  if (DOM.groveVisualRow) {
    const shownCount = Math.min(12, grove.treesGrown);
    const treesHtml = Array.from({ length: shownCount }, (_, i) => (
      `<span class="grove-tree-chip" title="Virtual Tree #${i + 1}" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22v-5"/>
          <path d="M17 14c0-4-2.5-8-5-11-2.5 3-5 7-5 11a5 5 0 0 0 10 0Z"/>
        </svg>
      </span>`
    )).join('');
    const overflowHtml = grove.treesGrown > 12
      ? `<span class="grove-overflow-badge">+${grove.treesGrown - 12} more</span>`
      : '';
    const emptyHtml = grove.treesGrown === 0
      ? `<span class="grove-empty-hint">Earn ${grove.xpPerTree} XP from daily logging & missions to sprout your first virtual tree.</span>`
      : '';
    DOM.groveVisualRow.innerHTML = `${treesHtml}${overflowHtml}${emptyHtml}`;
  }

  // Also keep the Dashboard KPI rank subtitle aligned with live level
  const pointsRankEl = document.getElementById('userPointsRankSub');
  if (pointsRankEl) {
    pointsRankEl.textContent = `Level ${levelInfo.level} · ${levelInfo.title}`;
  }

  if (!DOM.missionsGrid) return;
  const missions = state.missions || [];
  if (missions.length === 0) {
    DOM.missionsGrid.innerHTML = '<div class="empty-state-hint">Loading daily missions...</div>';
    return;
  }

  DOM.missionsGrid.innerHTML = missions.map(m => {
    const doneClass = m.completed ? 'completed' : '';
    const btnText = m.completed ? '✓ Completed' : `Complete · +${m.xp} XP`;
    return `
      <div class="mission-card ${doneClass}" data-mission-id="${escapeHtml(m.id)}">
        <div class="mission-card-top">
          <span class="mission-cat-pill">
            <span class="cat-dot ${escapeHtml(m.category)}"></span>
            <span>${escapeHtml(m.category)}</span>
          </span>
          <span class="mission-xp-pill tabular-num">+${Number(m.xp) || 0} XP</span>
        </div>
        <h4 class="mission-title">${escapeHtml(m.title)}</h4>
        <p class="mission-desc">${escapeHtml(m.description)}</p>
        <div class="mission-meta">
          <span class="mission-saving tabular-num">~${Number(m.estimatedCo2eSavedKg || 0).toFixed(2)} kg CO₂e saved</span>
        </div>
        <button
          type="button"
          class="${m.completed ? 'btn-secondary' : 'btn-primary'} mission-complete-btn"
          data-mission-id="${escapeHtml(m.id)}"
          ${m.completed ? 'disabled' : ''}
        >${btnText}</button>
      </div>
    `;
  }).join('');

  DOM.missionsGrid.querySelectorAll('.mission-complete-btn').forEach(btn => {
    btn.addEventListener('click', () => handleCompleteMission(btn.dataset.missionId));
  });
}

async function handleCompleteMission(missionId) {
  if (!missionId) return;
  const userId = AppState.userProfile.id || 1;
  const today = getTodayIsoDate();

  if (AppState.isOnline) {
    try {
      const res = await API.completeMission(missionId, userId, today);
      if (res) {
        AppState.missionsState = res;
        if (res.user) {
          AppState.userProfile = { ...AppState.userProfile, ...res.user };
          Storage.set('ecotrack_user_profile', AppState.userProfile);
        }
        renderMissionsAndGrove();
        renderUserProfile();
        await refreshLeaderboard();

        if (!res.alreadyCompleted) {
          showToast(`Mission completed! +${res.xpAwarded} XP saved to SQLite.`);
        }
        return;
      }
    } catch (err) {
      console.warn('Mission completion API failed, applying offline fallback:', err);
    }
  }

  // Offline fallback
  const storageKey = `ecotrack_missions_${userId}_${today}`;
  const doneIds = Storage.get(storageKey, []);
  if (!doneIds.includes(missionId)) {
    doneIds.push(missionId);
    Storage.set(storageKey, doneIds);
    const catalog = (AppState.toolsConfig && AppState.toolsConfig.dailyMissions) || [];
    const mDef = catalog.find(m => m.id === missionId);
    const xp = mDef ? Number(mDef.xp) || 0 : 20;
    AppState.userProfile.greenPoints = (Number(AppState.userProfile.greenPoints) || 0) + xp;
    Storage.set('ecotrack_user_profile', AppState.userProfile);
    showToast(`Mission completed (offline)! +${xp} XP added locally.`);
  }
  AppState.missionsState = getOfflineMissionsState();
  renderMissionsAndGrove();
  renderUserProfile();
}
