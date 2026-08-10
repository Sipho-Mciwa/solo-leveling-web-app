const { db } = require('../config/firebase');

// ─── Constants ────────────────────────────────────────────────────────────────

const STREAK_STEP_DAYS = 30; // one "step" of growth per 30-day per-quest streak
const STREAK_LOOKBACK_DAYS = 480; // bounds the Firestore query in calculatePerQuestStreaks — must cover the longest streak needed to reach either cap below (reps: 480 days)

const RUNNING_QUEST_ID = 'default_running';
const RUNNING_INCREMENT_KM = 1;
const RUNNING_MAX_KM = 10;

const REPS_INCREMENT = 5;
const REPS_MAX = 100;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function nDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
}

// ─── Core functions ───────────────────────────────────────────────────────────

/**
 * Count each quest's consecutive completed-day streak, walking backward
 * from yesterday and stopping at the first day with no doc or
 * `completed !== true`. Bounded to STREAK_LOOKBACK_DAYS to keep the
 * Firestore query finite.
 *
 * Returns a map of { questId → streak (0 if no qualifying history) }.
 */
async function calculatePerQuestStreaks(userId, questIds) {
  const startDate = nDaysAgo(STREAK_LOOKBACK_DAYS);
  const endDate = nDaysAgo(1); // exclude today (not yet completed)

  const snapshot = await db
    .collection('dailyQuests')
    .where('userId', '==', userId)
    .where('date', '>=', startDate)
    .where('date', '<=', endDate)
    .get();

  const completedByDateByQuest = {};
  for (const doc of snapshot.docs) {
    const dq = doc.data();
    if (!questIds.includes(dq.questId)) continue;
    if (!completedByDateByQuest[dq.questId]) completedByDateByQuest[dq.questId] = new Map();
    completedByDateByQuest[dq.questId].set(dq.date, dq.completed === true);
  }

  const result = {};
  for (const id of questIds) {
    const completedByDate = completedByDateByQuest[id] || new Map();
    let streak = 0;
    for (let n = 1; n <= STREAK_LOOKBACK_DAYS; n++) {
      if (completedByDate.get(nDaysAgo(n)) === true) {
        streak++;
      } else {
        break;
      }
    }
    result[id] = streak;
  }
  return result;
}

/**
 * Compute this quest's scaled target from its own base value and per-quest
 * streak. Running grows by whole kilometers; every other quest grows by
 * whole reps. Both are flat additive steps every 30 days of streak, capped
 * per type — no percentage multiplier, no rounding needed.
 */
function computeScaledTarget(questId, baseTarget, streak) {
  const steps = Math.floor(streak / STREAK_STEP_DAYS);

  if (questId === RUNNING_QUEST_ID) {
    return Math.min(RUNNING_MAX_KM, baseTarget + steps * RUNNING_INCREMENT_KM);
  }
  return Math.min(REPS_MAX, baseTarget + steps * REPS_INCREMENT);
}

/**
 * Main entry point: compute scaled targets for all quests in one call.
 *
 * questDocs — Firestore doc references (real or mock), each with .id and .data()
 * Returns array of { questId, baseTarget, currentTarget }
 */
async function applyDifficultyScaling(userId, questDocs) {
  const questIds = questDocs.map((d) => d.id);
  const streaks = await calculatePerQuestStreaks(userId, questIds);

  return questDocs.map((qDoc) => {
    const data = qDoc.data();
    const baseTarget = data.targetValue;
    const streak = streaks[qDoc.id] ?? 0;
    const currentTarget = computeScaledTarget(qDoc.id, baseTarget, streak);

    return { questId: qDoc.id, baseTarget, currentTarget };
  });
}

module.exports = {
  calculatePerQuestStreaks,
  computeScaledTarget,
  applyDifficultyScaling,
};
