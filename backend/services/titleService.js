const { db } = require('../config/firebase');
const { TITLE_DEFS, TITLE_CATEGORIES, CATEGORY_ORDER, TIER_XP_BONUS } = require('./titleDefinitions');
const { AppError } = require('../utils/AppError');

// ─── Data gathering ────────────────────────────────────────────────────────────

function nDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
}

/**
 * Batch-fetch all data needed for title evaluation in 5 parallel reads.
 */
async function gatherData(userId) {
  const windowStart = nDaysAgo(179); // 180-day window for history checks

  const [userSnap, challengesSnap, questsSnap, bossSnap, weekendBossSnap] = await Promise.all([
    db.collection('users').doc(userId).get(),
    db.collection('dailyChallenges').where('userId', '==', userId).where('date', '>=', windowStart).get(),
    db.collection('dailyQuests').where('userId', '==', userId).where('date', '>=', windowStart).get(),
    db.collection('bossQuests').where('userId', '==', userId).where('completed', '==', true).get(),
    db.collection('weekendBossChallenges').where('userId', '==', userId).where('status', '==', 'claimed').get(),
  ]);

  if (!userSnap.exists) throw new AppError('User not found', 404);

  const user            = userSnap.data();
  const challengeDocs   = challengesSnap.docs.map((d) => d.data()).sort((a, b) => a.date.localeCompare(b.date));
  const questDocs       = questsSnap.docs.map((d) => d.data());

  const legacyBosses    = bossSnap.docs.length;
  const weekendBosses   = weekendBossSnap.docs.length;
  const completedBosses = legacyBosses + weekendBosses;

  // ── Derived: running totals (from completed Running quest logs) ───────────
  const completedRuns   = questDocs.filter((dq) => dq.questId === 'default_running' && dq.completed);
  const totalRunCount   = completedRuns.length;
  const totalDistanceKm = completedRuns.reduce((s, dq) => s + (dq.currentValue || 0), 0);

  // ── Derived: challenge maps ────────────────────────────────────────────────
  // perfectDates: sorted array of dates where bonusAwarded = true (all 6 complete)
  const perfectDates = challengeDocs
    .filter((d) => d.bonusAwarded === true || (d.challenges || []).every((c) => c.completed))
    .map((d) => d.date)
    .sort();

  // perfectDaysCount: total number of days with all challenges complete
  const perfectDaysCount = perfectDates.length;

  // longestPerfectStreak: longest consecutive run of perfect-challenge days
  const longestPerfectStreak = longestConsecutiveRun(perfectDates);

  // readingDates: sorted array of dates where read_10_pages or read_book was completed
  const readingDates = challengeDocs
    .filter((d) => (d.challenges || []).some((c) => (c.key === 'read_10_pages' || c.key === 'read_book') && c.completed))
    .map((d) => d.date)
    .sort();
  const readingDaysCount    = readingDates.length;
  const longestReadingStreak = longestConsecutiveRun(readingDates);

  // wakeUpDaysCount: total days with wake_up_5am or wake_up_6am completed
  const wakeUpDaysCount = challengeDocs.filter(
    (d) => (d.challenges || []).some((c) => (c.key === 'wake_up_5am' || c.key === 'wake_up_6am') && c.completed)
  ).length;

  // ── Derived: quest maps ────────────────────────────────────────────────────
  // Per-date quest summary: { total, completed }
  const questByDate = {};
  for (const dq of questDocs) {
    if (!questByDate[dq.date]) questByDate[dq.date] = { total: 0, completed: 0 };
    questByDate[dq.date].total++;
    if (dq.completed) questByDate[dq.date].completed++;
  }

  // perfectQuestDates: dates where all quests were completed (at least 1 quest)
  const perfectQuestDates = Object.entries(questByDate)
    .filter(([, v]) => v.total > 0 && v.completed === v.total)
    .map(([date]) => date)
    .sort();
  const longestQuestStreak = longestConsecutiveRun(perfectQuestDates);

  // beast_mode: dates where ALL quests AND all challenges were perfect
  const perfectChallengeDateSet = new Set(perfectDates);
  const perfectQuestDateSet     = new Set(perfectQuestDates);
  const beastDaysCount = [...perfectChallengeDateSet].filter((d) => perfectQuestDateSet.has(d)).length;

  return {
    user,
    totalRunCount,
    totalDistanceKm,
    completedBosses,
    perfectDaysCount,
    longestPerfectStreak,
    readingDaysCount,
    longestReadingStreak,
    wakeUpDaysCount,
    longestQuestStreak,
    beastDaysCount,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Find the longest run of consecutive calendar days in a sorted date array.
 */
function longestConsecutiveRun(sortedDates) {
  if (!sortedDates.length) return 0;
  let best    = 1;
  let current = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = new Date(sortedDates[i - 1] + 'T00:00:00');
    const cur  = new Date(sortedDates[i]     + 'T00:00:00');
    const diff = Math.round((cur - prev) / 86_400_000);
    current    = diff === 1 ? current + 1 : 1;
    if (current > best) best = current;
  }
  return best;
}

// ─── Condition & progress checks ──────────────────────────────────────────────

/** Returns true if the title condition is met by the gathered data. */
function checkCondition(id, d) {
  const u = d.user;
  switch (id) {
    // Consistency
    case 'consistent_i':   return (u.streakCount || 0) >= 3;
    case 'consistent_ii':  return (u.streakCount || 0) >= 7;
    case 'consistent_iii': return (u.streakCount || 0) >= 14;
    case 'consistent_iv':  return (u.streakCount || 0) >= 30;
    case 'consistent_v':   return (u.streakCount || 0) >= 60;
    // Running
    case 'runner_i':   return d.totalRunCount >= 3;
    case 'runner_ii':  return d.totalRunCount >= 15;
    case 'runner_iii': return d.totalDistanceKm >= 75;
    case 'runner_iv':  return d.totalDistanceKm >= 150;
    case 'runner_v':   return d.totalDistanceKm >= 300;
    // Discipline
    case 'discipline_i':   return d.perfectDaysCount >= 3;
    case 'discipline_ii':  return d.perfectDaysCount >= 15;
    case 'discipline_iii': return d.longestPerfectStreak >= 3;
    case 'discipline_iv':  return d.longestPerfectStreak >= 7;
    case 'discipline_v':   return d.longestPerfectStreak >= 14;
    // Intellect
    case 'intellect_i':   return d.readingDaysCount >= 7;
    case 'intellect_ii':  return d.readingDaysCount >= 30;
    case 'intellect_iii': return d.longestReadingStreak >= 5;
    case 'intellect_iv':  return d.longestReadingStreak >= 10;
    case 'intellect_v':   return d.longestReadingStreak >= 21;
    // Recovery
    case 'recovery_i':   return (u.recoverCount || 0) >= 1;
    case 'recovery_ii':  return (u.recoverCount || 0) >= 3;
    case 'recovery_iii': return (u.recoverCount || 0) >= 5;
    case 'recovery_iv':  return (u.recoverCount || 0) >= 10;
    case 'recovery_v':   return (u.recoverCount || 0) >= 20;
    // Boss
    case 'boss_i':   return d.completedBosses >= 1;
    case 'boss_ii':  return d.completedBosses >= 3;
    case 'boss_iii': return d.completedBosses >= 7;
    case 'boss_iv':  return d.completedBosses >= 15;
    case 'boss_v':   return d.completedBosses >= 25;
    // Rare
    case 'beast_mode':     return d.beastDaysCount >= 1;
    case 'perfect_week':   return d.longestQuestStreak >= 7;
    case 'early_riser':    return d.wakeUpDaysCount >= 14;
    case 'shadow_monarch': return (u.rank || 'E') === 'S';
    case 'all_rounder': {
      const otherCats = TITLE_CATEGORIES.filter((c) => c !== 'rare');
      return otherCats.every((cat) =>
        CATEGORY_ORDER[cat].some((tid) => (u.titles || []).includes(tid))
      );
    }
    case 'centurion':       return (u.level || 1) >= 50;
    case 'marathon_master': return d.totalDistanceKm >= 500;
    case 'untouchable':     return d.longestQuestStreak >= 30;
    default: return false;
  }
}

/** Returns { current, target } for progress bar display. Null = no sub-progress. */
function getProgress(id, d) {
  const u = d.user;
  switch (id) {
    case 'consistent_i':   return { current: Math.min(u.streakCount || 0, 3),   target: 3   };
    case 'consistent_ii':  return { current: Math.min(u.streakCount || 0, 7),   target: 7   };
    case 'consistent_iii': return { current: Math.min(u.streakCount || 0, 14),  target: 14  };
    case 'consistent_iv':  return { current: Math.min(u.streakCount || 0, 30),  target: 30  };
    case 'consistent_v':   return { current: Math.min(u.streakCount || 0, 60),  target: 60  };
    case 'runner_i':   return { current: Math.min(d.totalRunCount, 3),   target: 3   };
    case 'runner_ii':  return { current: Math.min(d.totalRunCount, 15),  target: 15  };
    case 'runner_iii': return { current: Math.min(Math.round(d.totalDistanceKm), 75),  target: 75  };
    case 'runner_iv':  return { current: Math.min(Math.round(d.totalDistanceKm), 150), target: 150 };
    case 'runner_v':   return { current: Math.min(Math.round(d.totalDistanceKm), 300), target: 300 };
    case 'discipline_i':   return { current: Math.min(d.perfectDaysCount, 3),   target: 3  };
    case 'discipline_ii':  return { current: Math.min(d.perfectDaysCount, 15),  target: 15 };
    case 'discipline_iii': return { current: Math.min(d.longestPerfectStreak, 3), target: 3 };
    case 'discipline_iv':  return { current: Math.min(d.longestPerfectStreak, 7), target: 7 };
    case 'discipline_v':   return { current: Math.min(d.longestPerfectStreak, 14), target: 14 };
    case 'intellect_i':   return { current: Math.min(d.readingDaysCount, 7),    target: 7  };
    case 'intellect_ii':  return { current: Math.min(d.readingDaysCount, 30),   target: 30 };
    case 'intellect_iii': return { current: Math.min(d.longestReadingStreak, 5), target: 5 };
    case 'intellect_iv':  return { current: Math.min(d.longestReadingStreak, 10), target: 10 };
    case 'intellect_v':   return { current: Math.min(d.longestReadingStreak, 21), target: 21 };
    case 'recovery_i':   return { current: Math.min(u.recoverCount || 0, 1),   target: 1  };
    case 'recovery_ii':  return { current: Math.min(u.recoverCount || 0, 3),   target: 3  };
    case 'recovery_iii': return { current: Math.min(u.recoverCount || 0, 5),   target: 5  };
    case 'recovery_iv':  return { current: Math.min(u.recoverCount || 0, 10),  target: 10 };
    case 'recovery_v':   return { current: Math.min(u.recoverCount || 0, 20),  target: 20 };
    case 'boss_i':   return { current: Math.min(d.completedBosses, 1),   target: 1  };
    case 'boss_ii':  return { current: Math.min(d.completedBosses, 3),   target: 3  };
    case 'boss_iii': return { current: Math.min(d.completedBosses, 7),   target: 7  };
    case 'boss_iv':  return { current: Math.min(d.completedBosses, 15),  target: 15 };
    case 'boss_v':   return { current: Math.min(d.completedBosses, 25),  target: 25 };
    case 'beast_mode':     return { current: Math.min(d.beastDaysCount, 1), target: 1  };
    case 'perfect_week':   return { current: Math.min(d.longestQuestStreak, 7), target: 7 };
    case 'early_riser':    return { current: Math.min(d.wakeUpDaysCount, 14), target: 14 };
    case 'shadow_monarch': return null;
    case 'all_rounder':     return null;
    case 'centurion':       return { current: Math.min(u.level || 1, 50), target: 50 };
    case 'marathon_master': return { current: Math.min(Math.round(d.totalDistanceKm), 500), target: 500 };
    case 'untouchable':     return { current: Math.min(d.longestQuestStreak, 30), target: 30 };
    default: return null;
  }
}

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Evaluate all title conditions and persist newly earned titles.
 * Safe to call fire-and-forget.
 */
async function evaluateTitles(userId) {
  const data    = await gatherData(userId);
  const user    = data.user;
  const current = new Set(user.titles || []);

  const newlyEarned = [];
  for (const id of Object.keys(TITLE_DEFS)) {
    if (!current.has(id) && checkCondition(id, data)) {
      current.add(id);
      newlyEarned.push(id);
    }
  }

  if (!newlyEarned.length) return { newlyEarned: [] };

  const updatedTitles = [...(user.titles || []), ...newlyEarned];
  const updates = { titles: updatedTitles };
  if (!user.activeTitle) updates.activeTitle = updatedTitles[0];

  await db.collection('users').doc(userId).update(updates);
  return { newlyEarned };
}

/**
 * Return full title progress for the titles page.
 * Each entry includes definition data + unlock state + progress bar values.
 */
async function getTitleProgress(userId) {
  const data    = await gatherData(userId);
  const earned  = new Set(data.user.titles || []);
  const active  = data.user.activeTitle;

  const titles = [];
  for (const cat of TITLE_CATEGORIES) {
    for (const id of CATEGORY_ORDER[cat]) {
      const def      = TITLE_DEFS[id];
      const unlocked = earned.has(id);
      const progress = unlocked ? null : getProgress(id, data);
      titles.push({
        ...def,
        unlocked,
        active:   active === id,
        progress, // null when unlocked (no need to show bar)
      });
    }
  }

  return { titles, categories: TITLE_CATEGORIES };
}

const UNIVERSAL_BONUS_CATEGORIES = new Set(['consistency', 'recovery', 'rare']);

/**
 * Passive XP multiplier from the user's currently equipped title.
 * Returns 1 (no-op) if no title is equipped, the title isn't a known ID
 * (e.g. a legacy name string), or its category doesn't match sourceCategory
 * and isn't universal.
 */
function getTitleXpMultiplier(user, sourceCategory) {
  const def = user.activeTitle && TITLE_DEFS[user.activeTitle];
  if (!def) return 1;

  const bonus = TIER_XP_BONUS[def.tier];
  if (bonus === undefined) return 1;

  const universal = UNIVERSAL_BONUS_CATEGORIES.has(def.category);
  if (universal || def.category === sourceCategory) return 1 + bonus;
  return 1;
}

module.exports = { evaluateTitles, getTitleProgress, gatherData, checkCondition, getProgress, getTitleXpMultiplier };
