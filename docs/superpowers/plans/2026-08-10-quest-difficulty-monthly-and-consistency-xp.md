# Monthly Quest Difficulty Curve + Consistency XP Bonus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the percentage-based daily-quest difficulty curve with a flat, per-quest-type monthly step (Running: +1km/30-day streak, capped 10km; reps quests: +5 reps/30-day streak, capped 100), and add a new escalating XP bonus for maintaining the overall daily streak (+5%/week, capped at +20%, resets on a missed day).

**Architecture:** All scaling logic lives in `backend/services/difficultyService.js` (per-quest streak → whole-number target, no more multiplier/rounding concept). The new XP bonus is a pure function in `backend/services/streakService.js` (keyed off `user.streakCount`, the same field that file already owns), wired into the same 4 XP-awarding call sites that already apply the equipped-title XP bonus from prior work (`questService.js`, `challengeService.js`, `weekendBossService.js`, `ai.service.js`), stacking multiplicatively alongside it. Frontend swaps a percentage difficulty badge for an absolute-delta badge.

**Tech Stack:** Node.js/Express backend with Firestore transactions, Jest for backend tests; Next.js/TypeScript frontend with Vitest + Testing Library.

## Global Constraints

- Per-quest streak scaling (`calculatePerQuestStreaks` in `backend/services/difficultyService.js:29-62`) is unchanged — only what a streak value maps to changes.
- Running (`questId === 'default_running'`): `target = 5 + floor(streak / 30) * 1`, capped at **10**.
- Every other quest (reps-based): `target = 20 + floor(streak / 30) * 5`, capped at **100**.
- `STREAK_LOOKBACK_DAYS` must become **480** (was 60) — the reps cap needs a 480-day streak to observe (`(100-20)/5 = 16` steps × 30 days); Running only needs 150.
- All quest targets are whole numbers by construction — no decimal-place rounding logic anywhere in the new code.
- Consistency XP bonus: `bonus = min(0.20, floor(user.streakCount / 7) * 0.05)`, exposed as `getConsistencyXpMultiplier(user)` returning `1 + bonus`. Pure, synchronous, no I/O.
- The consistency multiplier stacks **multiplicatively** with the existing `isDoubleXpActive` roll and `getTitleXpMultiplier` at every call site — same pattern those two already use together.
- `penaltyService.js` is never touched — no XP bonus of any kind applies to streak-break penalty deductions.
- `xpService.js` (`computeXpGain`/`addXp`/`isDoubleXpActive`) stays pure and unaware of both titles and streak bonuses — every multiplier is folded in by the caller before the amount reaches it.
- Follow existing code style: the file's existing aligned-constant declarations, JSDoc comment style, and Jest test patterns (`createFakeDb`, pure-function-direct tests per `backend/__tests__/rankService.test.js`/`xpService.test.js`).

---

## File Structure

- **`backend/services/difficultyService.js`** — modify: replace `calculateDifficultyMultiplier`/`generateScaledTarget` with a single `computeScaledTarget(questId, baseTarget, streak)`; raise `STREAK_LOOKBACK_DAYS`; simplify `applyDifficultyScaling`'s returned shape (drop `difficultyMultiplier`).
- **`backend/__tests__/difficultyService.test.js`** — modify: replace the old percentage-formula tests with tests for the new additive/capped formula.
- **`backend/services/questService.js`** — modify: remove the now-dead `difficultyMultiplier` field from the persisted daily-quest doc (Task 1); later, fold `getConsistencyXpMultiplier` into the existing XP multiplier (Task 3).
- **`backend/__tests__/dailyQuestDifficulty.test.js`** — modify: update the streak-based assertion to the new 30-day cadence.
- **`backend/services/streakService.js`** — modify: add `getConsistencyXpMultiplier(user)`.
- **`backend/__tests__/streakService.test.js`** — modify: add tests for the new function.
- **`backend/services/challengeService.js`, `backend/services/weekendBossService.js`, `backend/services/ai.service.js`** — modify: fold `getConsistencyXpMultiplier` into their existing XP multiplier computation.
- **`backend/__tests__/challengeService.test.js`, `backend/__tests__/weekendBossService.test.js`, `backend/__tests__/aiChallengeActions.test.js`** — modify: add coverage for the new multiplier.
- **`frontend/lib/api.ts`** — modify: remove `difficultyMultiplier?: number` from `DailyQuest`.
- **`frontend/components/QuestCard.tsx`** — modify: replace the percentage `DifficultyBadge` with a delta-based one.
- **`frontend/components/__tests__/QuestCard.test.tsx`** — modify: add coverage for the new badge.

---

### Task 1: Rewrite the quest difficulty formula to a monthly, per-quest-type, whole-number step

**Files:**
- Modify: `backend/services/difficultyService.js` (entire file — constants, formula, `applyDifficultyScaling`, exports)
- Modify: `backend/__tests__/difficultyService.test.js` (entire file — replace all tests)
- Modify: `backend/services/questService.js:129-138` (remove the dead `difficultyMultiplier` field from the persisted doc)
- Modify: `backend/__tests__/dailyQuestDifficulty.test.js:35-50` (update the streak-based test to the new cadence)

**Interfaces:**
- Produces: `computeScaledTarget(questId, baseTarget, streak)` — pure function, returns a whole number. Replaces `calculateDifficultyMultiplier`/`generateScaledTarget` (both deleted, not deprecated — nothing outside this module and its own tests calls them).
- Produces: `applyDifficultyScaling(userId, questDocs)` — same signature as today, but each returned entry is now `{ questId, baseTarget, currentTarget }` (no `difficultyMultiplier` key).
- Consumed by: `questService.js:115-116` (unchanged call site — it just destructures whatever keys exist on each result).

- [ ] **Step 1: Write the failing tests for `computeScaledTarget`**

Replace the entire contents of `backend/__tests__/difficultyService.test.js` with:

```js
const { createFakeDb } = require('../test-helpers/fakeFirestore');

let mockFakeDb;
jest.mock('../config/firebase', () => ({
  get db() { return mockFakeDb; },
  auth: {},
}));

beforeEach(() => {
  mockFakeDb = createFakeDb();
  jest.resetModules();
});

function daysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
}

describe('computeScaledTarget', () => {
  test('running stays at base below a 30-day streak', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 0)).toBe(5);
    expect(computeScaledTarget('default_running', 5, 29)).toBe(5);
  });

  test('running gains 1km per 30-day streak step', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 30)).toBe(6);
    expect(computeScaledTarget('default_running', 5, 59)).toBe(6);
    expect(computeScaledTarget('default_running', 5, 60)).toBe(7);
    expect(computeScaledTarget('default_running', 5, 149)).toBe(9);
  });

  test('running caps at 10km regardless of how long the streak runs', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 150)).toBe(10);
    expect(computeScaledTarget('default_running', 5, 200)).toBe(10);
    expect(computeScaledTarget('default_running', 5, 1000)).toBe(10);
  });

  test('reps-based quests stay at base below a 30-day streak', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_push_ups', 20, 0)).toBe(20);
    expect(computeScaledTarget('default_push_ups', 20, 29)).toBe(20);
  });

  test('reps-based quests gain 5 reps per 30-day streak step', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_sit_ups', 20, 30)).toBe(25);
    expect(computeScaledTarget('default_squats', 20, 479)).toBe(95);
  });

  test('reps-based quests cap at 100 regardless of how long the streak runs', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_push_ups', 20, 480)).toBe(100);
    expect(computeScaledTarget('default_push_ups', 20, 500)).toBe(100);
    expect(computeScaledTarget('default_push_ups', 20, 5000)).toBe(100);
  });
});

describe('calculatePerQuestStreaks', () => {
  test('counts consecutive completed days ending yesterday', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 3; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_push_ups', date: daysAgoStr(n), completed: true,
      });
    }
    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(3);
  });

  test('stops counting at a gap day with no doc', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(1), completed: true,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(3), completed: true,
    });

    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(1);
  });

  test('stops counting at a day logged but not completed', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(1), completed: true,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(2), completed: false,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(3), completed: true,
    });

    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(1);
  });

  test('defaults to 0 for a quest with no history', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const streaks = await calculatePerQuestStreaks('user-1', ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(0);
  });
});

describe('applyDifficultyScaling', () => {
  test('never scales above base target when there is no qualifying streak', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const questDocs = [{ id: 'default_push_ups', data: () => ({ targetValue: 20 }) }];
    const result = await applyDifficultyScaling('user-1', questDocs);
    expect(result[0]).toEqual({ questId: 'default_push_ups', baseTarget: 20, currentTarget: 20 });
  });

  test('scales running up by 1km once a 30-day qualifying streak is reached', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 30; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_running', date: daysAgoStr(n), completed: true,
      });
    }
    const questDocs = [{ id: 'default_running', data: () => ({ targetValue: 5 }) }];
    const result = await applyDifficultyScaling(userId, questDocs);
    expect(result[0]).toEqual({ questId: 'default_running', baseTarget: 5, currentTarget: 6 });
  });

  test('scales reps-based quests up by 5 once a 30-day qualifying streak is reached', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 30; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_squats', date: daysAgoStr(n), completed: true,
      });
    }
    const questDocs = [{ id: 'default_squats', data: () => ({ targetValue: 20 }) }];
    const result = await applyDifficultyScaling(userId, questDocs);
    expect(result[0]).toEqual({ questId: 'default_squats', baseTarget: 20, currentTarget: 25 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest difficultyService.test.js`
Expected: FAIL — `computeScaledTarget` is not exported/defined yet (current module only exports `calculateDifficultyMultiplier`/`generateScaledTarget`), and `applyDifficultyScaling`'s current output still includes `difficultyMultiplier` and produces different values under the old formula.

- [ ] **Step 3: Rewrite `backend/services/difficultyService.js`**

Replace the entire file with:

```js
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
```

- [ ] **Step 4: Run the difficultyService tests to verify they pass**

Run: `cd backend && npx jest difficultyService.test.js`
Expected: PASS (all cases from Step 1)

- [ ] **Step 5: Remove the now-dead `difficultyMultiplier` field from `questService.js`'s persisted doc**

`applyDifficultyScaling`'s result no longer has a `difficultyMultiplier` key, so `scaling.difficultyMultiplier` at `questService.js:137` now evaluates to `undefined`. The real Firestore Admin SDK throws on an explicit `undefined` field value in `.set()` (this project does not call `settings({ ignoreUndefinedProperties: true })` — checked `backend/config/firebase.js`), so `generateDailyQuests` would crash in production the moment this ships, even though the in-memory test double (`test-helpers/fakeFirestore.js`) silently accepts `undefined` and would not catch it. This line must be removed as part of this task, not deferred.

In `backend/services/questService.js`, change:

```js
    batch.set(ref, {
      userId,
      questId: qDoc.id,
      date,
      currentValue: 0,
      completed: false,
      baseTarget: scaling.baseTarget,
      currentTarget: scaling.currentTarget,
      difficultyMultiplier: scaling.difficultyMultiplier,
    });
```

to:

```js
    batch.set(ref, {
      userId,
      questId: qDoc.id,
      date,
      currentValue: 0,
      completed: false,
      baseTarget: scaling.baseTarget,
      currentTarget: scaling.currentTarget,
    });
```

- [ ] **Step 6: Update the existing end-to-end streak test in `dailyQuestDifficulty.test.js`**

The second test in this file currently asserts the old 3-day/5% formula (`a 3-day completion streak raises tomorrow's target by 5%`), which is now wrong — a 3-day streak stays at base under the new 30-day-step formula. In `backend/__tests__/dailyQuestDifficulty.test.js`, replace:

```js
  test('a 3-day completion streak raises tomorrow\'s target by 5%', async () => {
    const { generateDailyQuests } = require('../services/questService');
    const userId = 'user-1';
    await mockFakeDb.collection('users').doc(userId).set({ level: 1, streakCount: 3 });
    for (let n = 1; n <= 3; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_push_ups', date: daysAgoStr(n), completed: true, targetValue: 20,
      });
    }

    await generateDailyQuests(userId);

    const snap = await mockFakeDb.collection('dailyQuests').where('userId', '==', userId).where('date', '==', daysAgoStr(0)).get();
    const pushUps = snap.docs.map((d) => d.data()).find((d) => d.questId === 'default_push_ups');
    expect(pushUps.currentTarget).toBe(21);
  });
```

with:

```js
  test('a 30-day completion streak raises tomorrow\'s push-up target by 5 reps', async () => {
    const { generateDailyQuests } = require('../services/questService');
    const userId = 'user-1';
    await mockFakeDb.collection('users').doc(userId).set({ level: 1, streakCount: 30 });
    for (let n = 1; n <= 30; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_push_ups', date: daysAgoStr(n), completed: true, targetValue: 20,
      });
    }

    await generateDailyQuests(userId);

    const snap = await mockFakeDb.collection('dailyQuests').where('userId', '==', userId).where('date', '==', daysAgoStr(0)).get();
    const pushUps = snap.docs.map((d) => d.data()).find((d) => d.questId === 'default_push_ups');
    expect(pushUps.currentTarget).toBe(25);
  });
```

The first test in this file (`a brand-new user gets base targets, not a spiked or shrunk value`) needs no change — its expectations (`pushUps.currentTarget` = 20, `running.currentTarget` = 5) already hold under the new formula at streak 0.

- [ ] **Step 7: Run the full backend test suite to check for regressions**

Run: `cd backend && npx jest`
Expected: PASS — grep the repo first (`grep -rn "difficultyMultiplier\|calculateDifficultyMultiplier\|generateScaledTarget" backend/`) to confirm no other file references the removed field/functions; this plan's own investigation found only the two files touched above.

- [ ] **Step 8: Commit**

```bash
git add backend/services/difficultyService.js backend/__tests__/difficultyService.test.js backend/services/questService.js backend/__tests__/dailyQuestDifficulty.test.js
git commit -m "feat: replace percentage quest difficulty curve with a monthly per-quest-type step"
```

---

### Task 2: Add the consistency XP bonus helper to `streakService.js`

**Files:**
- Modify: `backend/services/streakService.js`
- Modify: `backend/__tests__/streakService.test.js`

**Interfaces:**
- Produces: `getConsistencyXpMultiplier(user)` — pure, synchronous, exported alongside `updateStreak`/`computeStreakUpdate`. Takes a plain user object with a `streakCount` field, returns a `number` (`1` at streak 0-6, up to `1.20` at streak ≥28).
- Consumed by: Tasks 3-6 (the four XP-awarding call sites).

- [ ] **Step 1: Write the failing tests**

Append to `backend/__tests__/streakService.test.js`:

```js
const { getConsistencyXpMultiplier } = require('../services/streakService');

describe('getConsistencyXpMultiplier', () => {
  test('no bonus below a full 7-day streak', () => {
    expect(getConsistencyXpMultiplier({ streakCount: 0 })).toBe(1);
    expect(getConsistencyXpMultiplier({ streakCount: 6 })).toBe(1);
  });

  test('adds 5% per full week of streak', () => {
    expect(getConsistencyXpMultiplier({ streakCount: 7 })).toBeCloseTo(1.05);
    expect(getConsistencyXpMultiplier({ streakCount: 13 })).toBeCloseTo(1.05);
    expect(getConsistencyXpMultiplier({ streakCount: 14 })).toBeCloseTo(1.10);
    expect(getConsistencyXpMultiplier({ streakCount: 21 })).toBeCloseTo(1.15);
  });

  test('caps at 20% once a 28-day streak is reached', () => {
    expect(getConsistencyXpMultiplier({ streakCount: 28 })).toBeCloseTo(1.20);
    expect(getConsistencyXpMultiplier({ streakCount: 50 })).toBeCloseTo(1.20);
    expect(getConsistencyXpMultiplier({ streakCount: 365 })).toBeCloseTo(1.20);
  });

  test('defaults a missing streakCount to 0 (no bonus, no throw)', () => {
    expect(getConsistencyXpMultiplier({})).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest streakService.test.js`
Expected: FAIL — `getConsistencyXpMultiplier` is not exported/defined yet.

- [ ] **Step 3: Implement `getConsistencyXpMultiplier` in `backend/services/streakService.js`**

Add these constants near the top of the file (after the existing imports, before `today()`):

```js
const CONSISTENCY_XP_STEP_DAYS = 7;
const CONSISTENCY_XP_STEP_BONUS = 0.05;
const CONSISTENCY_XP_MAX_BONUS = 0.20;
```

Add the function after `computeStreakUpdate` (before `updateStreak`):

```js
/**
 * Passive XP multiplier from the user's current unbroken daily streak.
 * +5% per full 7-day week, capped at +20% (reached at a 28-day streak).
 * Stays at whatever level it reached for as long as streakCount keeps
 * climbing — it only drops because streakCount itself resets on a missed
 * day (computeStreakUpdate, above), not because of anything in this
 * function.
 */
function getConsistencyXpMultiplier(user) {
  const weeks = Math.floor((user.streakCount || 0) / CONSISTENCY_XP_STEP_DAYS);
  const bonus = Math.min(CONSISTENCY_XP_MAX_BONUS, weeks * CONSISTENCY_XP_STEP_BONUS);
  return 1 + bonus;
}
```

Update the export line:

```js
module.exports = { updateStreak, computeStreakUpdate, getConsistencyXpMultiplier };
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && npx jest streakService.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/streakService.js backend/__tests__/streakService.test.js
git commit -m "feat: add getConsistencyXpMultiplier for the weekly streak XP bonus"
```

---

### Task 3: Wire the consistency XP bonus into `questService.js`

**Files:**
- Modify: `backend/services/questService.js:4, 214`
- Test: `backend/__tests__/questService.test.js`

**Interfaces:**
- Consumes: `getConsistencyXpMultiplier(user)` from Task 2.

- [ ] **Step 1: Write a failing test**

`backend/__tests__/questService.test.js` already has a `describe('updateQuestProgress — title XP bonus', ...)` block (from prior work) seeding a `users` doc with `xp`/`level`/`activeTitle`/`titles`. Add a new test to that same file:

```js
describe('updateQuestProgress — consistency XP bonus', () => {
  test('folds the weekly streak XP bonus into awarded XP, stacking with the title bonus', async () => {
    const { updateQuestProgress } = require('../services/questService');
    const userId = 'user-4';
    const date = '2026-08-01';

    await mockFakeDb.collection('quests').doc('default_push_ups').set({
      title: 'Push-ups', type: 'fitness', targetValue: 20, xpReward: 30, isCustom: false,
    });
    const dqRef = await mockFakeDb.collection('dailyQuests').add({
      userId, date, questId: 'default_push_ups', currentValue: 0, currentTarget: 20, completed: false,
    });
    // streakCount: 14 -> +10% consistency bonus; no activeTitle -> title multiplier is 1
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, streakCount: 14,
    });

    const result = await updateQuestProgress(dqRef.id, userId, 20);

    expect(result.xp.xpGained).toBe(Math.floor(30 * 1.10));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && npx jest questService.test.js`
Expected: FAIL — `result.xp.xpGained` is `30` (no consistency bonus applied yet), not `33`.

- [ ] **Step 3: Wire the multiplier into `questService.js`**

Update the existing import at `questService.js:4`:

```js
const { computeStreakUpdate } = require('./streakService');
```

to:

```js
const { computeStreakUpdate, getConsistencyXpMultiplier } = require('./streakService');
```

Update `questService.js:214`:

```js
      const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
```

to:

```js
      const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1)
        * getTitleXpMultiplier(user, sourceCategory)
        * getConsistencyXpMultiplier(user);
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd backend && npx jest questService.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/questService.js backend/__tests__/questService.test.js
git commit -m "feat: apply the weekly consistency XP bonus to quest completions"
```

---

### Task 4: Wire the consistency XP bonus into `challengeService.js`

**Files:**
- Modify: `backend/services/challengeService.js:3, 111`
- Test: `backend/__tests__/challengeService.test.js`

**Interfaces:**
- Consumes: `getConsistencyXpMultiplier(user)` from Task 2.

- [ ] **Step 1: Write a failing test**

`challengeService.js` does not currently import from `streakService.js` at all, and `backend/__tests__/challengeService.test.js` does not mock `streakService` — so no mock setup is needed; the real, pure `getConsistencyXpMultiplier` runs against whatever `streakCount` is seeded on the user doc. Add to `backend/__tests__/challengeService.test.js`, in the existing `describe('completeChallenge — title XP bonus', ...)` block (or a new sibling block):

```js
describe('completeChallenge — consistency XP bonus', () => {
  test('folds the weekly streak XP bonus into awarded XP', async () => {
    const { completeChallenge } = require('../services/challengeService');
    const userId = 'user-3';
    const date = '2026-08-01';
    const docId = await seedChallenges(userId, date);
    // wake_up_6am has xpReward 20; streakCount 21 -> +15% consistency bonus
    await mockFakeDb.collection('users').doc(userId).set({ xp: 0, level: 1, streakCount: 21 });

    const result = await completeChallenge(docId, userId, 'wake_up_6am');

    expect(result.xp.xpGained).toBe(Math.floor(20 * 1.15));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && npx jest challengeService.test.js`
Expected: FAIL — `result.xp.xpGained` is `20` (no consistency bonus), not `23`.

- [ ] **Step 3: Wire the multiplier into `challengeService.js`**

Update the import at `challengeService.js:3`:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

to add a new import line immediately after it:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
const { getConsistencyXpMultiplier } = require('./streakService');
```

Update `challengeService.js:111`:

```js
    const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
```

to:

```js
    const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1)
      * getTitleXpMultiplier(user, sourceCategory)
      * getConsistencyXpMultiplier(user);
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd backend && npx jest challengeService.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/challengeService.js backend/__tests__/challengeService.test.js
git commit -m "feat: apply the weekly consistency XP bonus to challenge completions"
```

---

### Task 5: Wire the consistency XP bonus into `weekendBossService.js`

**Files:**
- Modify: `backend/services/weekendBossService.js:4, 409-410`
- Test: `backend/__tests__/weekendBossService.test.js`

**Interfaces:**
- Consumes: `getConsistencyXpMultiplier(user)` from Task 2.

- [ ] **Step 1: Write a failing test**

`weekendBossService.js` does not currently import from `streakService.js`, and its test file doesn't mock it. Add to `backend/__tests__/weekendBossService.test.js`, in the existing `describe('claimWeekendReward — title XP bonus', ...)` block (or a new sibling block):

```js
describe('claimWeekendReward — consistency XP bonus', () => {
  test('folds the weekly streak XP bonus into the claimed XP', async () => {
    const { claimWeekendReward } = require('../services/weekendBossService');
    const userId = 'user-2';
    const bossRef = await mockFakeDb.collection('weekendBossChallenges').add({
      userId, status: 'completed', xpReward: 400, requirements: { minValue: 6 },
    });
    // streakCount 7 -> +5% consistency bonus
    await mockFakeDb.collection('users').doc(userId).set({ xp: 0, level: 1, streakCount: 7 });

    const result = await claimWeekendReward(bossRef.id, userId);

    expect(result.xp.xpGained).toBe(Math.floor(400 * 1.05));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && npx jest weekendBossService.test.js`
Expected: FAIL — `result.xp.xpGained` is `400` (no consistency bonus), not `420`.

- [ ] **Step 3: Wire the multiplier into `weekendBossService.js`**

Update the import at `weekendBossService.js:4`:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

to add a new import line immediately after it:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
const { getConsistencyXpMultiplier } = require('./streakService');
```

Update `weekendBossService.js:409-410`:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'boss');
    const xpGain = computeXpGain(userSnap.data(), Math.floor((boss.xpReward + bonusXp) * multiplier));
```

to:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'boss')
      * getConsistencyXpMultiplier(userSnap.data());
    const xpGain = computeXpGain(userSnap.data(), Math.floor((boss.xpReward + bonusXp) * multiplier));
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd backend && npx jest weekendBossService.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/weekendBossService.js backend/__tests__/weekendBossService.test.js
git commit -m "feat: apply the weekly consistency XP bonus to weekend boss rewards"
```

---

### Task 6: Wire the consistency XP bonus into `ai.service.js`

**Files:**
- Modify: `backend/services/ai.service.js:5, 321, 425`
- Test: `backend/__tests__/aiChallengeActions.test.js`

**Interfaces:**
- Consumes: `getConsistencyXpMultiplier(user)` from Task 2.

- [ ] **Step 1: Write failing tests**

`ai.service.js` does not currently import from `streakService.js`, and its test file doesn't mock it. Add to `backend/__tests__/aiChallengeActions.test.js`, after the existing `describe('AI challenge completion — title XP bonus', ...)` block:

```js
describe('AI challenge completion — consistency XP bonus', () => {
  test('completeAISuggestion folds the weekly streak XP bonus into xpGained', async () => {
    const { completeAISuggestion } = require('../services/ai.service');
    const userId = 'user-25';

    // streakCount 14 -> +10% consistency bonus
    await mockFakeDb.collection('users').doc(userId).set({ level: 1, xp: 0, streakCount: 14 });
    await mockFakeDb.collection('aiCache').doc(userId).set({
      date: todayStr(),
      insight: null,
      challenges: [{ title: 'Test', description: 'Do it', xpReward: 20, status: 'accepted' }],
    });

    const result = await completeAISuggestion(userId, 0);
    expect(result.xp.xpGained).toBe(Math.floor(20 * 1.10));
  });

  test('toggleSubtask auto-complete folds the weekly streak XP bonus into xpGained', async () => {
    const { toggleSubtask } = require('../services/ai.service');
    const userId = 'user-26';

    // streakCount 21 -> +15% consistency bonus
    await mockFakeDb.collection('users').doc(userId).set({ level: 1, xp: 0, streakCount: 21 });
    await mockFakeDb.collection('aiCache').doc(userId).set({
      date: todayStr(),
      insight: null,
      challenges: [{
        title: 'Test', description: 'Do it', xpReward: 20, status: 'accepted',
        subtasks: [{ title: 'A', completed: true }, { title: 'B', completed: false }],
      }],
    });

    const result = await toggleSubtask(userId, 0, 1);
    expect(result.xp.xpGained).toBe(Math.floor(20 * 1.15));
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest aiChallengeActions.test.js`
Expected: FAIL — both results are unmultiplied (`20`), not `22`/`23`.

- [ ] **Step 3: Wire the multiplier into `ai.service.js`**

Update the import at `ai.service.js:5`:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

to add a new import line immediately after it:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
const { getConsistencyXpMultiplier } = require('./streakService');
```

Update both `computeXpGain` call sites (`ai.service.js:321` in `completeAISuggestion` and `ai.service.js:425` in `toggleSubtask`'s auto-complete branch) from:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'discipline');
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), Math.floor(challenge.xpReward * multiplier));
```

to:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'discipline')
      * getConsistencyXpMultiplier(userSnap.data());
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), Math.floor(challenge.xpReward * multiplier));
```

(This is the same two-line change applied at both of the two identical call sites.)

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && npx jest aiChallengeActions.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/ai.service.js backend/__tests__/aiChallengeActions.test.js
git commit -m "feat: apply the weekly consistency XP bonus to AI-suggested challenge completions"
```

---

### Task 7: Frontend — replace the percentage difficulty badge with an absolute-delta badge

**Files:**
- Modify: `frontend/lib/api.ts:258` (remove `difficultyMultiplier` field)
- Modify: `frontend/components/QuestCard.tsx:27-41, 112-113`
- Test: `frontend/components/__tests__/QuestCard.test.tsx`

**Interfaces:**
- `DifficultyBadge` changes its prop shape from `{ multiplier: number }` to `{ quest: DailyQuest }` — it now derives the delta from `quest.baseTarget`/`quest.currentTarget`/`quest.targetValue` internally instead of being handed a pre-computed multiplier.

- [ ] **Step 1: Write failing tests**

Add to `frontend/components/__tests__/QuestCard.test.tsx`, inside the existing `describe('QuestCard', ...)` block:

```tsx
  test('shows a +Nkm badge for a running quest scaled above base', () => {
    render(<QuestCard quest={makeQuest({ questId: 'default_running', targetValue: 5, baseTarget: 5, currentTarget: 7 })} />);
    expect(screen.getByText('↑ +2km')).toBeInTheDocument();
  });

  test('shows a +N reps badge for a reps quest scaled above base', () => {
    render(<QuestCard quest={makeQuest({ questId: 'default_push_ups', targetValue: 20, baseTarget: 20, currentTarget: 30, title: 'Push-ups' })} />);
    expect(screen.getByText('↑ +10 reps')).toBeInTheDocument();
  });

  test('shows no badge when the quest is still at base target', () => {
    render(<QuestCard quest={makeQuest({ baseTarget: 5, currentTarget: 5 })} />);
    expect(screen.queryByText(/↑/)).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run components/__tests__/QuestCard.test.tsx`
Expected: FAIL — the current `DifficultyBadge` reads `quest.difficultyMultiplier`, which these tests never set (they set `baseTarget`/`currentTarget` instead), so no badge renders and the `getByText` assertions fail.

- [ ] **Step 3: Remove the field from the `DailyQuest` interface**

In `frontend/lib/api.ts`, remove line 258:

```ts
  difficultyMultiplier?: number;
```

- [ ] **Step 4: Rewrite `DifficultyBadge` and its call site in `frontend/components/QuestCard.tsx`**

Replace lines 27-41:

```tsx
function DifficultyBadge({ multiplier }: { multiplier: number }) {
  const delta = multiplier - 1;
  if (Math.abs(delta) < 0.05) return null;
  const harder = delta > 0;
  const pct = Math.abs(Math.round(delta * 100));
  return (
    <span
      className={`text-xs font-medium px-1.5 py-0.5 rounded-full ${
        harder ? 'text-warning bg-warning/10' : 'text-info bg-info/10'
      }`}
    >
      {harder ? '↑' : '↓'} {pct}%
    </span>
  );
}
```

with:

```tsx
function DifficultyBadge({ quest }: { quest: DailyQuest }) {
  const base    = quest.baseTarget ?? quest.targetValue;
  const current = quest.currentTarget ?? quest.targetValue;
  const delta   = current - base;
  if (delta <= 0) return null;
  const unit = quest.questId === 'default_running' ? 'km' : ' reps';
  return (
    <span className="text-xs font-medium px-1.5 py-0.5 rounded-full text-warning bg-warning/10">
      ↑ +{delta}{unit}
    </span>
  );
}
```

Replace the call site at lines 112-113:

```tsx
              {quest.difficultyMultiplier !== undefined && (
                <DifficultyBadge multiplier={quest.difficultyMultiplier} />
              )}
```

with:

```tsx
              <DifficultyBadge quest={quest} />
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd frontend && npx vitest run components/__tests__/QuestCard.test.tsx`
Expected: PASS

- [ ] **Step 6: Run the full frontend suite**

Run: `cd frontend && npm test`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add frontend/lib/api.ts frontend/components/QuestCard.tsx frontend/components/__tests__/QuestCard.test.tsx
git commit -m "feat: show absolute quest-target growth instead of a difficulty percentage"
```

---

## Post-implementation manual check

After all tasks land, start both dev servers (`cd backend && npm run dev`, `cd frontend && npm run dev`) and, as a logged-in user:
- Confirm today's quest targets still generate correctly (base values at streak 0).
- Confirm the Running quest card shows no badge below a 30-day streak, and `↑ +1km` once one is simulated (e.g. via seeded test data or by adjusting `STREAK_STEP_DAYS` temporarily in a local sandbox — a real 30-day streak isn't practical to test by hand).
- Complete a quest/challenge/boss with a high `streakCount` seeded on your test user and confirm the awarded XP reflects the new consistency bonus stacking with any equipped title bonus.
