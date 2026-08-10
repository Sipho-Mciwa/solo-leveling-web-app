const { db } = require('../config/firebase');
const { computeXpGain, isDoubleXpActive } = require('./xpService');
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
const { getConsistencyXpMultiplier } = require('./streakService');
const { updateUserRank } = require('./rankService');
const { logger } = require('../utils/logger');
const { AppError } = require('../utils/AppError');

const CHALLENGES = [
  { key: 'wake_up_6am',    title: 'Wake up at 6:00 AM', xpReward: 20 },
  { key: 'drink_2l_water', title: 'Drink some water',    xpReward: 15 },
  { key: 'make_bed',       title: 'Make the Bed',        xpReward: 10 },
  { key: 'bath',           title: 'Take a Bath',         xpReward: 10 },
  { key: 'read_book',      title: 'Read a Book',         xpReward: 20 },
  { key: 'sleep_2200',     title: 'Be in Bed by 22:00',  xpReward: 25 },
];

const ALL_COMPLETE_BONUS = 100;

const READING_KEYS = new Set(['read_10_pages', 'read_book']);

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

/**
 * Generates today's daily challenges for a user if they don't exist yet.
 * Called on login.
 */
async function generateDailyChallenges(userId) {
  const date = todayStr();

  const existing = await db
    .collection('dailyChallenges')
    .where('userId', '==', userId)
    .where('date', '==', date)
    .limit(1)
    .get();

  if (!existing.empty) {
    return { generated: false, message: 'Already generated for today' };
  }

  // Deterministic ID so a concurrent duplicate call (see generateDailyQuests
  // for the full race explanation) overwrites instead of creating a second
  // doc for the same user/day.
  await db.collection('dailyChallenges').doc(`${userId}_${date}`).set({
    userId,
    date,
    challenges: CHALLENGES.map((c) => ({ ...c, completed: false })),
    bonusAwarded: false,
  });

  return { generated: true, message: 'Daily challenges created' };
}

/**
 * Returns today's challenge document for a user.
 */
async function getTodayChallenges(userId) {
  const date = todayStr();

  const snapshot = await db
    .collection('dailyChallenges')
    .where('userId', '==', userId)
    .where('date', '==', date)
    .limit(1)
    .get();

  if (snapshot.empty) return null;

  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

/**
 * Marks a single challenge as complete and awards XP.
 * Awards +100 XP bonus if all challenges are now complete.
 */
async function completeChallenge(docId, userId, challengeKey) {
  const ref = db.collection('dailyChallenges').doc(docId);
  const userRef = db.collection('users').doc(userId);

  const result = await db.runTransaction(async (tx) => {
    const [snap, userSnap] = await Promise.all([tx.get(ref), tx.get(userRef)]);

    if (!snap.exists) throw new AppError('Daily challenges not found', 404);
    if (!userSnap.exists) throw new AppError('User not found', 404);

    const data = snap.data();
    if (data.userId !== userId) throw new AppError('Unauthorized', 403);

    const challenge = data.challenges.find((c) => c.key === challengeKey);
    if (!challenge) throw new AppError('Challenge not found', 404);
    if (challenge.completed) return { alreadyCompleted: true };

    const updatedChallenges = data.challenges.map((c) =>
      c.key === challengeKey ? { ...c, completed: true } : c
    );

    const allComplete = updatedChallenges.every((c) => c.completed);
    const shouldAwardBonus = allComplete && !data.bonusAwarded;

    tx.update(ref, {
      challenges: updatedChallenges,
      ...(shouldAwardBonus ? { bonusAwarded: true } : {}),
    });

    let user = userSnap.data();
    const userUpdates = {};
    const sourceCategory = READING_KEYS.has(challenge.key) ? 'intellect' : 'discipline';
    const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1)
      * getTitleXpMultiplier(user, sourceCategory)
      * getConsistencyXpMultiplier(user);

    const xpGain = computeXpGain(user, Math.floor(challenge.xpReward * xpMultiplier));
    Object.assign(userUpdates, xpGain.updates);
    let xpResult = xpGain.result;
    user = { ...user, ...xpGain.updates };

    let bonusXpResult = null;
    if (shouldAwardBonus) {
      const bonusGain = computeXpGain(user, Math.floor(ALL_COMPLETE_BONUS * xpMultiplier));
      Object.assign(userUpdates, bonusGain.updates);
      bonusXpResult = bonusGain.result;
    }

    tx.update(userRef, userUpdates);

    return {
      completed: true,
      xp: xpResult,
      bonusAwarded: shouldAwardBonus,
      bonusXp: bonusXpResult,
      allComplete,
    };
  });

  if (result.allComplete) {
    evaluateTitles(userId).catch((e) => logger.error({ err: e, userId }, 'Title evaluation failed'));
    updateUserRank(userId).catch((e) => logger.error({ err: e, userId }, 'Rank update failed'));
  }

  return result;
}

/**
 * Returns monthly challenge history grouped by challenge key, with per-day completion data.
 * Requires a Firestore composite index on: dailyChallenges (userId ASC, date ASC).
 * If the query fails with "index required", use the URL in the error to create it.
 */
async function getChallengeHistory(userId, month) {
  const [year, monthNum] = month.split('-').map(Number);
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const startDate = `${month}-01`;
  const endDate = `${month}-${String(daysInMonth).padStart(2, '0')}`;

  const snapshot = await db
    .collection('dailyChallenges')
    .where('userId', '==', userId)
    .where('date', '>=', startDate)
    .where('date', '<=', endDate)
    .get();

  if (snapshot.empty) return { challenges: [] };

  // Build: { [key]: { key, title, history: { [date]: { completed } } } }
  const byKey = {};
  for (const doc of snapshot.docs) {
    const data = doc.data();
    for (const c of data.challenges) {
      if (!byKey[c.key]) {
        byKey[c.key] = { key: c.key, title: c.title, history: {} };
      }
      byKey[c.key].history[data.date] = { completed: c.completed };
    }
  }

  // Preserve canonical CHALLENGES order
  const challenges = CHALLENGES.filter((c) => byKey[c.key]).map((c) => byKey[c.key]);

  return { challenges };
}

module.exports = {
  generateDailyChallenges,
  getTodayChallenges,
  completeChallenge,
  getChallengeHistory,
  CHALLENGES,
  ALL_COMPLETE_BONUS,
};
