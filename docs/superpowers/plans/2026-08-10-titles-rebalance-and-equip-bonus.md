# Titles Rebalance, Expansion, and Equip Bonus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix broken tier-difficulty ordering in the Titles system, add a 5th tier to every tiered category plus 4 new Rare titles, and make equipping a title grant a real passive XP% bonus instead of being purely cosmetic.

**Architecture:** All title data lives in `backend/services/titleDefinitions.js` (definitions + new `TIER_XP_BONUS` table) and `backend/services/titleService.js` (`checkCondition`/`getProgress` per-title logic + new `getTitleXpMultiplier` pure helper). XP-awarding call sites in `questService.js`, `challengeService.js`, `weekendBossService.js`, and `ai.service.js` each resolve a `sourceCategory` string and fold `getTitleXpMultiplier(user, sourceCategory)` into the multiplier they already apply for double-XP days. The frontend (`frontend/app/titles/page.tsx`, `frontend/lib/api.ts`) gets a Tier V color/label and a bonus-percentage line on unlocked title cards.

**Tech Stack:** Node.js/Express backend with Firestore transactions, Jest for backend tests; Next.js/TypeScript frontend with Vitest + Testing Library.

## Global Constraints

- No new Firestore fields or queries — every rebalanced/new title condition reads fields `gatherData` (`backend/services/titleService.js:16-102`) already computes: `streakCount`, `totalRunCount`, `totalDistanceKm`, `perfectDaysCount`, `longestPerfectStreak`, `readingDaysCount`, `longestReadingStreak`, `recoverCount`, `completedBosses`, `longestQuestStreak`, `user.level`, `user.titles`.
- `TIER_XP_BONUS` values are fixed: `{ 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 }`.
- Universal-bonus categories (apply to all XP): `consistency`, `recovery`, `rare`. Source-locked categories (apply only to matching XP): `running`, `discipline`, `intellect`, `boss`.
- Penalty XP deductions (`backend/services/penaltyService.js`) never receive a title bonus — do not touch that file.
- `xpService.js` (`computeXpGain`/`addXp`/`isDoubleXpActive`) stays pure and title-unaware — the multiplier is always resolved by the caller before the amount reaches `computeXpGain`, exactly like `isDoubleXpActive` is handled today.
- Follow existing code style: aligned object-literal columns in `titleDefinitions.js`, `switch` statements in `checkCondition`/`getProgress`, Jest tests using `createFakeDb`/pure-function-direct patterns per `backend/__tests__/rankService.test.js` and `backend/__tests__/xpService.test.js`.

---

## File Structure

- **`backend/services/titleDefinitions.js`** — modify: rewritten descriptions for reordered Discipline/Intellect tiers, new `runner_i`/`runner_ii` descriptions, 6 new Tier V entries, 4 new Rare entries, new exported `TIER_XP_BONUS` map.
- **`backend/services/titleService.js`** — modify: `checkCondition`/`getProgress` cases updated for rebalanced tiers, new cases for Tier V + new Rares, new exported `getTitleXpMultiplier(user, sourceCategory)` pure function, `checkCondition`/`getProgress` added to `module.exports` for direct testing.
- **`backend/__tests__/titleService.test.js`** — create: unit tests for `checkCondition`, `getProgress`, and `getTitleXpMultiplier`.
- **`backend/services/questService.js`** — modify: tag running-quest XP with `sourceCategory: 'running'` and fold in `getTitleXpMultiplier`.
- **`backend/services/challengeService.js`** — modify: tag challenge XP with `'intellect'` (reading keys) or `'discipline'` (everything else) and fold in the multiplier.
- **`backend/services/weekendBossService.js`** — modify: tag boss XP with `'boss'` and fold in the multiplier.
- **`backend/services/ai.service.js`** — modify: tag AI-suggestion XP with `'discipline'` (no key field to distinguish reading) at both completion call sites and fold in the multiplier.
- **`backend/__tests__/questService.test.js`, `challengeService.test.js`, `weekendBossService.test.js`, `aiChallengeActions.test.js`** — modify: add coverage for the title-bonus multiplier; update the two existing `titleService` mocks that only stub `evaluateTitles`.
- **`frontend/lib/api.ts`** — modify: export `TIER_XP_BONUS` constant next to `TitleDefinition`.
- **`frontend/app/titles/page.tsx`** — modify: Tier V entries in `TIER_COLORS`/`TIER_LABELS`, new `titleBonusText()` helper, bonus line rendered in `TitleCard`, exported `TitleCard` for testing.
- **`frontend/app/titles/__tests__/TitleCard.test.tsx`** — create: tests for the new bonus line.

---

### Task 1: Rebalance Running/Discipline/Intellect tier thresholds and fix ordering

**Files:**
- Modify: `backend/services/titleDefinitions.js:14-29` (Running, Discipline, Intellect blocks)
- Modify: `backend/services/titleService.js:126-202` (`checkCondition`, `getProgress`)
- Modify: `backend/services/titleService.js:260` (`module.exports`)
- Test: `backend/__tests__/titleService.test.js` (new file)

**Interfaces:**
- Produces: `checkCondition(id, d)` and `getProgress(id, d)` now exported from `titleService.js` (both already existed as module-private functions; only the export list changes). Signature unchanged: `d` is the object shape returned by `gatherData` (`{ user, totalRunCount, totalDistanceKm, completedBosses, perfectDaysCount, longestPerfectStreak, readingDaysCount, longestReadingStreak, wakeUpDaysCount, longestQuestStreak, beastDaysCount }`).

- [ ] **Step 1: Write failing tests for the rebalanced thresholds**

Create `backend/__tests__/titleService.test.js`:

```js
jest.mock('../config/firebase', () => ({ db: {}, auth: {} }));

const { checkCondition, getProgress } = require('../services/titleService');

function fakeData(overrides = {}) {
  return {
    user: { streakCount: 0, recoverCount: 0, level: 1, rank: 'E', titles: [], ...overrides.user },
    totalRunCount: 0,
    totalDistanceKm: 0,
    completedBosses: 0,
    perfectDaysCount: 0,
    longestPerfectStreak: 0,
    readingDaysCount: 0,
    longestReadingStreak: 0,
    wakeUpDaysCount: 0,
    longestQuestStreak: 0,
    beastDaysCount: 0,
    ...overrides,
  };
}

describe('checkCondition — Running (rebalanced)', () => {
  test('runner_i requires 3 runs, not 1', () => {
    expect(checkCondition('runner_i', fakeData({ totalRunCount: 1 }))).toBe(false);
    expect(checkCondition('runner_i', fakeData({ totalRunCount: 3 }))).toBe(true);
  });

  test('runner_ii requires 15 runs', () => {
    expect(checkCondition('runner_ii', fakeData({ totalRunCount: 14 }))).toBe(false);
    expect(checkCondition('runner_ii', fakeData({ totalRunCount: 15 }))).toBe(true);
  });
});

describe('checkCondition — Discipline (reordered)', () => {
  test('discipline_i/ii use cumulative perfectDaysCount', () => {
    expect(checkCondition('discipline_i', fakeData({ perfectDaysCount: 2 }))).toBe(false);
    expect(checkCondition('discipline_i', fakeData({ perfectDaysCount: 3 }))).toBe(true);
    expect(checkCondition('discipline_ii', fakeData({ perfectDaysCount: 14 }))).toBe(false);
    expect(checkCondition('discipline_ii', fakeData({ perfectDaysCount: 15 }))).toBe(true);
  });

  test('discipline_iii/iv use longestPerfectStreak, strictly harder than ii', () => {
    expect(checkCondition('discipline_iii', fakeData({ longestPerfectStreak: 2 }))).toBe(false);
    expect(checkCondition('discipline_iii', fakeData({ longestPerfectStreak: 3 }))).toBe(true);
    expect(checkCondition('discipline_iv', fakeData({ longestPerfectStreak: 6 }))).toBe(false);
    expect(checkCondition('discipline_iv', fakeData({ longestPerfectStreak: 7 }))).toBe(true);
  });

  test('a user with 15 perfect days but no streak has not earned discipline_iii', () => {
    expect(checkCondition('discipline_iii', fakeData({ perfectDaysCount: 15, longestPerfectStreak: 2 }))).toBe(false);
  });
});

describe('checkCondition — Intellect (reordered)', () => {
  test('intellect_i/ii use cumulative readingDaysCount', () => {
    expect(checkCondition('intellect_i', fakeData({ readingDaysCount: 6 }))).toBe(false);
    expect(checkCondition('intellect_i', fakeData({ readingDaysCount: 7 }))).toBe(true);
    expect(checkCondition('intellect_ii', fakeData({ readingDaysCount: 29 }))).toBe(false);
    expect(checkCondition('intellect_ii', fakeData({ readingDaysCount: 30 }))).toBe(true);
  });

  test('intellect_iii/iv use longestReadingStreak', () => {
    expect(checkCondition('intellect_iii', fakeData({ longestReadingStreak: 4 }))).toBe(false);
    expect(checkCondition('intellect_iii', fakeData({ longestReadingStreak: 5 }))).toBe(true);
    expect(checkCondition('intellect_iv', fakeData({ longestReadingStreak: 9 }))).toBe(false);
    expect(checkCondition('intellect_iv', fakeData({ longestReadingStreak: 10 }))).toBe(true);
  });

  test('a user with 30 reading days but no streak has not earned intellect_iii', () => {
    expect(checkCondition('intellect_iii', fakeData({ readingDaysCount: 30, longestReadingStreak: 4 }))).toBe(false);
  });
});

describe('getProgress — rebalanced targets', () => {
  test('runner_i progress caps at the new target of 3', () => {
    expect(getProgress('runner_i', fakeData({ totalRunCount: 5 }))).toEqual({ current: 3, target: 3 });
  });

  test('discipline_iii progress reads longestPerfectStreak against target 3', () => {
    expect(getProgress('discipline_iii', fakeData({ longestPerfectStreak: 1 }))).toEqual({ current: 1, target: 3 });
  });

  test('intellect_iv progress reads longestReadingStreak against target 10', () => {
    expect(getProgress('intellect_iv', fakeData({ longestReadingStreak: 12 }))).toEqual({ current: 10, target: 10 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest titleService.test.js`
Expected: FAIL — `checkCondition`/`getProgress` are not exported yet (`TypeError: checkCondition is not a function`), and even once exported the old thresholds (1 run, `perfectDaysCount >= 30` at `discipline_iv`, `longestReadingStreak >= 7` at `intellect_iv`) won't match the new assertions.

- [ ] **Step 3: Export `checkCondition`/`getProgress`**

In `backend/services/titleService.js:260`, change:

```js
module.exports = { evaluateTitles, getTitleProgress, gatherData };
```

to:

```js
module.exports = { evaluateTitles, getTitleProgress, gatherData, checkCondition, getProgress };
```

- [ ] **Step 4: Update `checkCondition` for Running/Discipline/Intellect**

In `backend/services/titleService.js:134-148`, replace:

```js
    // Running
    case 'runner_i':   return d.totalRunCount >= 1;
    case 'runner_ii':  return d.totalRunCount >= 10;
    case 'runner_iii': return d.totalDistanceKm >= 100;
    case 'runner_iv':  return d.totalDistanceKm >= 200;
    // Discipline
    case 'discipline_i':   return d.perfectDaysCount >= 1;
    case 'discipline_ii':  return d.longestPerfectStreak >= 3;
    case 'discipline_iii': return d.longestPerfectStreak >= 7;
    case 'discipline_iv':  return d.perfectDaysCount >= 30;
    // Intellect
    case 'intellect_i':   return d.readingDaysCount >= 7;
    case 'intellect_ii':  return d.readingDaysCount >= 20;
    case 'intellect_iii': return d.readingDaysCount >= 50;
    case 'intellect_iv':  return d.longestReadingStreak >= 7;
```

with:

```js
    // Running
    case 'runner_i':   return d.totalRunCount >= 3;
    case 'runner_ii':  return d.totalRunCount >= 15;
    case 'runner_iii': return d.totalDistanceKm >= 75;
    case 'runner_iv':  return d.totalDistanceKm >= 150;
    // Discipline
    case 'discipline_i':   return d.perfectDaysCount >= 3;
    case 'discipline_ii':  return d.perfectDaysCount >= 15;
    case 'discipline_iii': return d.longestPerfectStreak >= 3;
    case 'discipline_iv':  return d.longestPerfectStreak >= 7;
    // Intellect
    case 'intellect_i':   return d.readingDaysCount >= 7;
    case 'intellect_ii':  return d.readingDaysCount >= 30;
    case 'intellect_iii': return d.longestReadingStreak >= 5;
    case 'intellect_iv':  return d.longestReadingStreak >= 10;
```

- [ ] **Step 5: Update `getProgress` for the same set**

In `backend/services/titleService.js:176-187`, replace:

```js
    case 'runner_i':   return { current: Math.min(d.totalRunCount, 1),   target: 1   };
    case 'runner_ii':  return { current: Math.min(d.totalRunCount, 10),  target: 10  };
    case 'runner_iii': return { current: Math.min(Math.round(d.totalDistanceKm), 100), target: 100 };
    case 'runner_iv':  return { current: Math.min(Math.round(d.totalDistanceKm), 200), target: 200 };
    case 'discipline_i':   return { current: Math.min(d.perfectDaysCount, 1),   target: 1  };
    case 'discipline_ii':  return { current: Math.min(d.longestPerfectStreak, 3),  target: 3  };
    case 'discipline_iii': return { current: Math.min(d.longestPerfectStreak, 7),  target: 7  };
    case 'discipline_iv':  return { current: Math.min(d.perfectDaysCount, 30),  target: 30 };
    case 'intellect_i':   return { current: Math.min(d.readingDaysCount, 7),   target: 7  };
    case 'intellect_ii':  return { current: Math.min(d.readingDaysCount, 20),  target: 20 };
    case 'intellect_iii': return { current: Math.min(d.readingDaysCount, 50),  target: 50 };
    case 'intellect_iv':  return { current: Math.min(d.longestReadingStreak, 7), target: 7 };
```

with:

```js
    case 'runner_i':   return { current: Math.min(d.totalRunCount, 3),   target: 3   };
    case 'runner_ii':  return { current: Math.min(d.totalRunCount, 15),  target: 15  };
    case 'runner_iii': return { current: Math.min(Math.round(d.totalDistanceKm), 75),  target: 75  };
    case 'runner_iv':  return { current: Math.min(Math.round(d.totalDistanceKm), 150), target: 150 };
    case 'discipline_i':   return { current: Math.min(d.perfectDaysCount, 3),   target: 3  };
    case 'discipline_ii':  return { current: Math.min(d.perfectDaysCount, 15),  target: 15 };
    case 'discipline_iii': return { current: Math.min(d.longestPerfectStreak, 3), target: 3 };
    case 'discipline_iv':  return { current: Math.min(d.longestPerfectStreak, 7), target: 7 };
    case 'intellect_i':   return { current: Math.min(d.readingDaysCount, 7),    target: 7  };
    case 'intellect_ii':  return { current: Math.min(d.readingDaysCount, 30),   target: 30 };
    case 'intellect_iii': return { current: Math.min(d.longestReadingStreak, 5), target: 5 };
    case 'intellect_iv':  return { current: Math.min(d.longestReadingStreak, 10), target: 10 };
```

- [ ] **Step 6: Update the description strings in `titleDefinitions.js`**

In `backend/services/titleDefinitions.js:14-29`, replace the Running/Discipline/Intellect blocks:

```js
  // ── Running ───────────────────────────────────────────────────────────────
  runner_i:   { id: 'runner_i',   name: 'First Strides',    category: 'running', tier: 1, description: 'Complete your first tracked run' },
  runner_ii:  { id: 'runner_ii',  name: 'Road Warrior',     category: 'running', tier: 2, description: 'Complete 10 tracked runs' },
  runner_iii: { id: 'runner_iii', name: 'Distance Hunter',  category: 'running', tier: 3, description: 'Run 100 km total (all-time)' },
  runner_iv:  { id: 'runner_iv',  name: 'Iron Legs',        category: 'running', tier: 4, description: 'Run 200 km total (all-time)' },

  // ── Discipline ────────────────────────────────────────────────────────────
  discipline_i:   { id: 'discipline_i',   name: 'Daily Perfectionist', category: 'discipline', tier: 1, description: 'Complete all 6 challenges in one day' },
  discipline_ii:  { id: 'discipline_ii',  name: 'Ironclad',            category: 'discipline', tier: 2, description: 'Complete all 6 challenges 3 days in a row' },
  discipline_iii: { id: 'discipline_iii', name: 'Routine Master',      category: 'discipline', tier: 3, description: 'Complete all 6 challenges 7 days in a row' },
  discipline_iv:  { id: 'discipline_iv',  name: 'Shadow Disciple',     category: 'discipline', tier: 4, description: 'Complete all 6 challenges on 30 different days' },

  // ── Intellect ─────────────────────────────────────────────────────────────
  intellect_i:   { id: 'intellect_i',   name: 'Scholar',          category: 'intellect', tier: 1, description: 'Read 10 pages on 7 different days' },
  intellect_ii:  { id: 'intellect_ii',  name: 'Avid Reader',      category: 'intellect', tier: 2, description: 'Read 10 pages on 20 different days' },
  intellect_iii: { id: 'intellect_iii', name: 'Knowledge Hunter', category: 'intellect', tier: 3, description: 'Read 10 pages on 50 different days' },
  intellect_iv:  { id: 'intellect_iv',  name: 'Mind of Shadow',   category: 'intellect', tier: 4, description: 'Read 10 pages 7 consecutive days' },
```

with:

```js
  // ── Running ───────────────────────────────────────────────────────────────
  runner_i:   { id: 'runner_i',   name: 'First Strides',    category: 'running', tier: 1, description: 'Complete 3 tracked runs' },
  runner_ii:  { id: 'runner_ii',  name: 'Road Warrior',     category: 'running', tier: 2, description: 'Complete 15 tracked runs' },
  runner_iii: { id: 'runner_iii', name: 'Distance Hunter',  category: 'running', tier: 3, description: 'Run 75 km total (all-time)' },
  runner_iv:  { id: 'runner_iv',  name: 'Iron Legs',        category: 'running', tier: 4, description: 'Run 150 km total (all-time)' },

  // ── Discipline ────────────────────────────────────────────────────────────
  discipline_i:   { id: 'discipline_i',   name: 'Daily Perfectionist', category: 'discipline', tier: 1, description: 'Complete all 6 challenges on 3 different days' },
  discipline_ii:  { id: 'discipline_ii',  name: 'Ironclad',            category: 'discipline', tier: 2, description: 'Complete all 6 challenges on 15 different days' },
  discipline_iii: { id: 'discipline_iii', name: 'Routine Master',      category: 'discipline', tier: 3, description: 'Complete all 6 challenges 3 days in a row' },
  discipline_iv:  { id: 'discipline_iv',  name: 'Shadow Disciple',     category: 'discipline', tier: 4, description: 'Complete all 6 challenges 7 days in a row' },

  // ── Intellect ─────────────────────────────────────────────────────────────
  intellect_i:   { id: 'intellect_i',   name: 'Scholar',          category: 'intellect', tier: 1, description: 'Read 10 pages on 7 different days' },
  intellect_ii:  { id: 'intellect_ii',  name: 'Avid Reader',      category: 'intellect', tier: 2, description: 'Read 10 pages on 30 different days' },
  intellect_iii: { id: 'intellect_iii', name: 'Knowledge Hunter', category: 'intellect', tier: 3, description: 'Read 10 pages 5 consecutive days' },
  intellect_iv:  { id: 'intellect_iv',  name: 'Mind of Shadow',   category: 'intellect', tier: 4, description: 'Read 10 pages 10 consecutive days' },
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `cd backend && npx jest titleService.test.js`
Expected: PASS (all cases in Step 1)

- [ ] **Step 8: Run the full backend suite to check for regressions**

Run: `cd backend && npx jest`
Expected: PASS — no other test asserts on the old Running/Discipline/Intellect thresholds (confirmed via `grep -rn "runner_\|discipline_\|intellect_" backend/__tests__/` before this task; only the new file references them).

- [ ] **Step 9: Commit**

```bash
git add backend/services/titleDefinitions.js backend/services/titleService.js backend/__tests__/titleService.test.js
git commit -m "fix: rebalance Running/Discipline/Intellect title tiers to fix difficulty ordering"
```

---

### Task 2: Add Tier V to every tiered category

**Files:**
- Modify: `backend/services/titleDefinitions.js:6-41` (append Tier V entries after each category's Tier IV)
- Modify: `backend/services/titleService.js` (`checkCondition`, `getProgress`)
- Test: `backend/__tests__/titleService.test.js`

**Interfaces:**
- Consumes: `checkCondition`/`getProgress` exports from Task 1.
- Produces: 6 new title IDs — `consistent_v`, `runner_v`, `discipline_v`, `intellect_v`, `recovery_v`, `boss_v` — each with `tier: 5`, usable by `CATEGORY_ORDER`'s existing sort (`titleDefinitions.js:58-62`, sorts by `a.tier - b.tier`, so no sort logic changes needed).

- [ ] **Step 1: Write failing tests for the six Tier V conditions**

Append to `backend/__tests__/titleService.test.js`:

```js
describe('checkCondition — Tier V', () => {
  test('consistent_v requires a 60-day streak', () => {
    expect(checkCondition('consistent_v', fakeData({ user: { streakCount: 59 } }))).toBe(false);
    expect(checkCondition('consistent_v', fakeData({ user: { streakCount: 60 } }))).toBe(true);
  });

  test('runner_v requires 300km total distance', () => {
    expect(checkCondition('runner_v', fakeData({ totalDistanceKm: 299 }))).toBe(false);
    expect(checkCondition('runner_v', fakeData({ totalDistanceKm: 300 }))).toBe(true);
  });

  test('discipline_v requires a 14-day perfect-challenge streak', () => {
    expect(checkCondition('discipline_v', fakeData({ longestPerfectStreak: 13 }))).toBe(false);
    expect(checkCondition('discipline_v', fakeData({ longestPerfectStreak: 14 }))).toBe(true);
  });

  test('intellect_v requires a 21-day reading streak', () => {
    expect(checkCondition('intellect_v', fakeData({ longestReadingStreak: 20 }))).toBe(false);
    expect(checkCondition('intellect_v', fakeData({ longestReadingStreak: 21 }))).toBe(true);
  });

  test('recovery_v requires 20 recoveries', () => {
    expect(checkCondition('recovery_v', fakeData({ user: { recoverCount: 19 } }))).toBe(false);
    expect(checkCondition('recovery_v', fakeData({ user: { recoverCount: 20 } }))).toBe(true);
  });

  test('boss_v requires 25 completed bosses', () => {
    expect(checkCondition('boss_v', fakeData({ completedBosses: 24 }))).toBe(false);
    expect(checkCondition('boss_v', fakeData({ completedBosses: 25 }))).toBe(true);
  });
});

describe('getProgress — Tier V', () => {
  test('boss_v progress caps at target 25', () => {
    expect(getProgress('boss_v', fakeData({ completedBosses: 30 }))).toEqual({ current: 25, target: 25 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest titleService.test.js`
Expected: FAIL — `checkCondition`/`getProgress` fall through to their `default` case (`false`/`null`) for all unrecognized `_v` IDs.

- [ ] **Step 3: Add the six Tier V definitions**

In `backend/services/titleDefinitions.js`, insert one line after each category's Tier IV entry (lines given are pre-Task-1 numbering; insert immediately after the corresponding IV line regardless of exact line drift from Task 1's edits):

```js
  consistent_v:  { id: 'consistent_v',  name: 'Eternal Grinder',  category: 'consistency', tier: 5, description: 'Reach a 60-day active streak' },
```
(after `consistent_iv`)

```js
  runner_v:      { id: 'runner_v',      name: 'Ultra Hunter',     category: 'running',     tier: 5, description: 'Run 300 km total (all-time)' },
```
(after `runner_iv`)

```js
  discipline_v:  { id: 'discipline_v',  name: 'Iron Will',        category: 'discipline',  tier: 5, description: 'Complete all 6 challenges 14 days in a row' },
```
(after `discipline_iv`)

```js
  intellect_v:   { id: 'intellect_v',   name: 'Archmage',         category: 'intellect',   tier: 5, description: 'Read 10 pages 21 consecutive days' },
```
(after `intellect_iv`)

```js
  recovery_v:    { id: 'recovery_v',    name: 'Immortal',         category: 'recovery',    tier: 5, description: 'Recover from a broken streak 20 times' },
```
(after `recovery_iv`)

```js
  boss_v:        { id: 'boss_v',        name: 'World Breaker',    category: 'boss',        tier: 5, description: 'Complete 25 weekend bosses' },
```
(after `boss_iv`)

- [ ] **Step 4: Add the six `checkCondition` cases**

In `backend/services/titleService.js`, add one `case` immediately after each category's `_iv` case:

```js
    case 'consistent_v':  return (u.streakCount || 0) >= 60;
```
```js
    case 'runner_v':   return d.totalDistanceKm >= 300;
```
```js
    case 'discipline_v':   return d.longestPerfectStreak >= 14;
```
```js
    case 'intellect_v':   return d.longestReadingStreak >= 21;
```
```js
    case 'recovery_v':  return (u.recoverCount || 0) >= 20;
```
```js
    case 'boss_v':  return d.completedBosses >= 25;
```

- [ ] **Step 5: Add the six `getProgress` cases**

```js
    case 'consistent_v':  return { current: Math.min(u.streakCount || 0, 60),  target: 60  };
```
```js
    case 'runner_v':   return { current: Math.min(Math.round(d.totalDistanceKm), 300), target: 300 };
```
```js
    case 'discipline_v':   return { current: Math.min(d.longestPerfectStreak, 14), target: 14 };
```
```js
    case 'intellect_v':   return { current: Math.min(d.longestReadingStreak, 21), target: 21 };
```
```js
    case 'recovery_v':  return { current: Math.min(u.recoverCount || 0, 20),  target: 20 };
```
```js
    case 'boss_v':  return { current: Math.min(d.completedBosses, 25),  target: 25 };
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd backend && npx jest titleService.test.js`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add backend/services/titleDefinitions.js backend/services/titleService.js backend/__tests__/titleService.test.js
git commit -m "feat: add Tier V titles to every tiered category"
```

---

### Task 3: Add 4 new Rare titles

**Files:**
- Modify: `backend/services/titleDefinitions.js:44-48` (Rare block)
- Modify: `backend/services/titleService.js` (`checkCondition`, `getProgress`)
- Test: `backend/__tests__/titleService.test.js`

**Interfaces:**
- Consumes: `TITLE_CATEGORIES`, `CATEGORY_ORDER` from `titleDefinitions.js` (already imported at `titleService.js:2`).
- Produces: 4 new Rare IDs — `all_rounder`, `centurion`, `marathon_master`, `untouchable` — each `category: 'rare', tier: 'rare'`.

- [ ] **Step 1: Write failing tests**

Append to `backend/__tests__/titleService.test.js`:

```js
describe('checkCondition — new Rare titles', () => {
  test('all_rounder requires a title from every category except rare', () => {
    const oneEach = ['consistent_i', 'runner_i', 'discipline_i', 'intellect_i', 'recovery_i', 'boss_i'];
    expect(checkCondition('all_rounder', fakeData({ user: { titles: oneEach.slice(0, 5) } }))).toBe(false);
    expect(checkCondition('all_rounder', fakeData({ user: { titles: oneEach } }))).toBe(true);
  });

  test('centurion requires level 50', () => {
    expect(checkCondition('centurion', fakeData({ user: { level: 49 } }))).toBe(false);
    expect(checkCondition('centurion', fakeData({ user: { level: 50 } }))).toBe(true);
  });

  test('marathon_master requires 500km total distance', () => {
    expect(checkCondition('marathon_master', fakeData({ totalDistanceKm: 499 }))).toBe(false);
    expect(checkCondition('marathon_master', fakeData({ totalDistanceKm: 500 }))).toBe(true);
  });

  test('untouchable requires a 30-day perfect quest streak', () => {
    expect(checkCondition('untouchable', fakeData({ longestQuestStreak: 29 }))).toBe(false);
    expect(checkCondition('untouchable', fakeData({ longestQuestStreak: 30 }))).toBe(true);
  });
});

describe('getProgress — new Rare titles', () => {
  test('all_rounder has no progress bar', () => {
    expect(getProgress('all_rounder', fakeData())).toBeNull();
  });

  test('centurion progress reads level against target 50', () => {
    expect(getProgress('centurion', fakeData({ user: { level: 30 } }))).toEqual({ current: 30, target: 50 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest titleService.test.js`
Expected: FAIL — unrecognized IDs hit the `default` case.

- [ ] **Step 3: Add the four Rare definitions**

In `backend/services/titleDefinitions.js:44-47`, after the existing `shadow_monarch` line, add:

```js
  all_rounder:     { id: 'all_rounder',     name: 'All-Rounder',     category: 'rare', tier: 'rare', description: 'Unlock at least one title in every other category' },
  centurion:       { id: 'centurion',       name: 'Centurion',       category: 'rare', tier: 'rare', description: 'Reach level 50' },
  marathon_master: { id: 'marathon_master', name: 'Marathon Master', category: 'rare', tier: 'rare', description: 'Run 500 km total (all-time)' },
  untouchable:     { id: 'untouchable',     name: 'Untouchable',     category: 'rare', tier: 'rare', description: '100% quest completion for 30 consecutive days' },
```

- [ ] **Step 4: Add the four `checkCondition` cases**

In `backend/services/titleService.js:160-163`, after the `shadow_monarch` case, add:

```js
    case 'all_rounder': {
      const otherCats = TITLE_CATEGORIES.filter((c) => c !== 'rare');
      return otherCats.every((cat) =>
        CATEGORY_ORDER[cat].some((tid) => (u.titles || []).includes(tid))
      );
    }
    case 'centurion':       return (u.level || 1) >= 50;
    case 'marathon_master': return d.totalDistanceKm >= 500;
    case 'untouchable':     return d.longestQuestStreak >= 30;
```

- [ ] **Step 5: Add the four `getProgress` cases**

In `backend/services/titleService.js:196-199`, after the `shadow_monarch` case, add:

```js
    case 'all_rounder':     return null;
    case 'centurion':       return { current: Math.min(u.level || 1, 50), target: 50 };
    case 'marathon_master': return { current: Math.min(Math.round(d.totalDistanceKm), 500), target: 500 };
    case 'untouchable':     return { current: Math.min(d.longestQuestStreak, 30), target: 30 };
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd backend && npx jest titleService.test.js`
Expected: PASS

- [ ] **Step 7: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add backend/services/titleDefinitions.js backend/services/titleService.js backend/__tests__/titleService.test.js
git commit -m "feat: add 4 new Rare titles (All-Rounder, Centurion, Marathon Master, Untouchable)"
```

---

### Task 4: Add `TIER_XP_BONUS` table and `getTitleXpMultiplier` helper

**Files:**
- Modify: `backend/services/titleDefinitions.js:67` (exports)
- Modify: `backend/services/titleService.js` (new function + exports)
- Test: `backend/__tests__/titleService.test.js`

**Interfaces:**
- Produces: `TIER_XP_BONUS` (exported from `titleDefinitions.js`) — `{ 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 }`.
- Produces: `getTitleXpMultiplier(user, sourceCategory)` (exported from `titleService.js`) — pure, synchronous, returns a `number` (`1` when no bonus applies, `1 + bonus` when it does). `user` is a plain object with an `activeTitle` field (a title ID string or `null`/`undefined`); `sourceCategory` is one of `'running' | 'discipline' | 'intellect' | 'boss' | null`.
- This is the function Tasks 5–8 will call.

- [ ] **Step 1: Write failing tests**

Append to `backend/__tests__/titleService.test.js`:

```js
const { getTitleXpMultiplier } = require('../services/titleService');

describe('getTitleXpMultiplier', () => {
  test('returns 1 when no title is equipped', () => {
    expect(getTitleXpMultiplier({ activeTitle: null }, 'running')).toBe(1);
    expect(getTitleXpMultiplier({}, 'running')).toBe(1);
  });

  test('returns 1 for an activeTitle not present in TITLE_DEFS (legacy name string)', () => {
    expect(getTitleXpMultiplier({ activeTitle: 'E Rank Hunter' }, 'running')).toBe(1);
  });

  test('a universal-category title (recovery) applies regardless of sourceCategory', () => {
    expect(getTitleXpMultiplier({ activeTitle: 'recovery_ii' }, 'running')).toBeCloseTo(1.04);
    expect(getTitleXpMultiplier({ activeTitle: 'recovery_ii' }, null)).toBeCloseTo(1.04);
  });

  test('a source-locked title (running) only applies to matching XP', () => {
    expect(getTitleXpMultiplier({ activeTitle: 'runner_iii' }, 'running')).toBeCloseTo(1.06);
    expect(getTitleXpMultiplier({ activeTitle: 'runner_iii' }, 'discipline')).toBe(1);
    expect(getTitleXpMultiplier({ activeTitle: 'runner_iii' }, null)).toBe(1);
  });

  test('a rare title applies the flat 12% bonus universally', () => {
    expect(getTitleXpMultiplier({ activeTitle: 'centurion' }, 'boss')).toBeCloseTo(1.12);
  });

  test('a Tier V title applies the 10% bonus', () => {
    expect(getTitleXpMultiplier({ activeTitle: 'boss_v' }, 'boss')).toBeCloseTo(1.10);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest titleService.test.js`
Expected: FAIL — `getTitleXpMultiplier` is not exported/defined yet.

- [ ] **Step 3: Export `TIER_XP_BONUS` from `titleDefinitions.js`**

In `backend/services/titleDefinitions.js`, add after the `TITLE_DEFS` closing `};` (line 48) and before `TITLE_CATEGORIES`:

```js
// Passive XP% bonus while a title of this tier is equipped.
const TIER_XP_BONUS = { 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 };
```

Update the final export line (`titleDefinitions.js:67`):

```js
module.exports = { TITLE_DEFS, TITLE_CATEGORIES, CATEGORY_ORDER, TIER_XP_BONUS };
```

- [ ] **Step 4: Implement `getTitleXpMultiplier` in `titleService.js`**

Update the import line at `titleService.js:2`:

```js
const { TITLE_DEFS, TITLE_CATEGORIES, CATEGORY_ORDER, TIER_XP_BONUS } = require('./titleDefinitions');
```

Add the function in the "Public API" section (before `module.exports`, after `getTitleProgress`):

```js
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
```

- [ ] **Step 5: Export it**

Update `titleService.js`'s export line:

```js
module.exports = { evaluateTitles, getTitleProgress, gatherData, checkCondition, getProgress, getTitleXpMultiplier };
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd backend && npx jest titleService.test.js`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add backend/services/titleDefinitions.js backend/services/titleService.js backend/__tests__/titleService.test.js
git commit -m "feat: add getTitleXpMultiplier helper for equipped-title XP bonuses"
```

---

### Task 5: Wire the Running XP bonus into `questService.js`

**Files:**
- Modify: `backend/services/questService.js:1-2, 209-215`
- Test: `backend/__tests__/questService.test.js`

**Interfaces:**
- Consumes: `getTitleXpMultiplier(user, sourceCategory)` from Task 4.

- [ ] **Step 1: Write failing tests**

`backend/services/questService.js` exports `updateQuestProgress(dailyQuestId, userId, newValue)` (signature at `questService.js:178`), which reads `dailyQuests/{dailyQuestId}`, then `quests/{dq.questId}` and `users/{userId}` inside its transaction, and calls `getUserStats(userId)` (real `statsService.js`, safe against an empty fake DB — it defaults to a floor score when no history exists) before starting the transaction. `backend/__tests__/questService.test.js` doesn't yet test this function (only `wereAllQuestsCompleted`); add a new `describe` block after the existing one:

```js
describe('updateQuestProgress — title XP bonus', () => {
  test('applies the running title bonus when a running title is equipped and the quest is the running quest', async () => {
    const { updateQuestProgress } = require('../services/questService');
    const userId = 'user-2';
    const date = '2026-08-01';

    await mockFakeDb.collection('quests').doc('default_running').set({
      title: 'Running', type: 'fitness', targetValue: 5, xpReward: 50, isCustom: false,
    });
    const dqRef = await mockFakeDb.collection('dailyQuests').add({
      userId, date, questId: 'default_running', currentValue: 0, currentTarget: 5, completed: false,
    });
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, activeTitle: 'runner_iii', titles: ['runner_i', 'runner_ii', 'runner_iii'],
    });

    const result = await updateQuestProgress(dqRef.id, userId, 5);

    expect(result.xp.xpGained).toBe(53); // Math.floor(50 * 1.06)
  });

  test('does not apply the running title bonus to a non-running fitness quest', async () => {
    const { updateQuestProgress } = require('../services/questService');
    const userId = 'user-3';
    const date = '2026-08-01';

    await mockFakeDb.collection('quests').doc('default_push_ups').set({
      title: 'Push-ups', type: 'fitness', targetValue: 20, xpReward: 30, isCustom: false,
    });
    const dqRef = await mockFakeDb.collection('dailyQuests').add({
      userId, date, questId: 'default_push_ups', currentValue: 0, currentTarget: 20, completed: false,
    });
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, activeTitle: 'runner_iii', titles: ['runner_i', 'runner_ii', 'runner_iii'],
    });

    const result = await updateQuestProgress(dqRef.id, userId, 20);

    expect(result.xp.xpGained).toBe(30);
  });
});
```

Note: `quest.xpReward * xpMultiplier` is not itself floored before `computeXpGain` receives it (`50 * 1.06 = 53`, already an integer in this example); `computeXpGain` stores whatever numeric amount it's given. Since floating-point multiplication can produce non-integer XP for other reward/bonus combinations, this is pre-existing behavior (`isDoubleXpActive`'s `2x` multiplier has the same property) and out of scope to change here.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && npx jest questService.test.js`
Expected: FAIL — `xpGained` is `50`/`30` (no bonus applied yet) instead of `53`/`30`.

- [ ] **Step 3: Wire the multiplier into `questService.js`**

Update the import at `questService.js:2`:

```js
const { computeXpGain, isDoubleXpActive } = require('./xpService');
```

to:

```js
const { computeXpGain, isDoubleXpActive } = require('./xpService');
const { getTitleXpMultiplier } = require('./titleService');
```

Update `questService.js:212` (inside the `isComplete` block, right before the base-XP computation):

```js
      const xpMultiplier = isDoubleXpActive(userId) ? 2 : 1;
```

to:

```js
      const sourceCategory = dq.questId === 'default_running' ? 'running' : null;
      const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
```

(This single `xpMultiplier` is reused unchanged at the overperformance-bonus computation on line 226, so that bonus XP also receives the multiplier — no separate edit needed there.)

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && npx jest questService.test.js`
Expected: PASS

- [ ] **Step 5: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/services/questService.js backend/__tests__/questService.test.js
git commit -m "feat: apply equipped Running title's XP bonus to running quest completions"
```

---

### Task 6: Wire the Discipline/Intellect XP bonus into `challengeService.js`

**Files:**
- Modify: `backend/services/challengeService.js:1-17, 106-120`
- Modify: `backend/__tests__/challengeService.test.js:16` (titleService mock)
- Test: `backend/__tests__/challengeService.test.js`

**Interfaces:**
- Consumes: `getTitleXpMultiplier(user, sourceCategory)` from Task 4.

- [ ] **Step 1: Update the existing `titleService` mock**

In `backend/__tests__/challengeService.test.js:16`, change:

```js
jest.mock('../services/titleService', () => ({ evaluateTitles: jest.fn().mockResolvedValue() }));
```

to:

```js
jest.mock('../services/titleService', () => ({
  evaluateTitles: jest.fn().mockResolvedValue(),
  getTitleXpMultiplier: jest.fn().mockReturnValue(1),
}));
```

This is required before any new test in this task runs, since `completeChallenge` will otherwise call `undefined()` once Step 4 lands.

- [ ] **Step 2: Write failing tests for the bonus behavior**

Add a new `require` for the mocked `getTitleXpMultiplier` near the top of the test file (after the existing `jest.mock('../services/titleService', ...)` call):

```js
const { getTitleXpMultiplier } = require('../services/titleService');
```

Append:

```js
describe('completeChallenge — title XP bonus', () => {
  beforeEach(() => {
    getTitleXpMultiplier.mockReturnValue(1);
  });

  test('folds the multiplier returned by getTitleXpMultiplier into the awarded XP', async () => {
    getTitleXpMultiplier.mockReturnValue(1.06);
    const { completeChallenge } = require('../services/challengeService');
    const userId = 'user-1';
    const date = '2026-08-01';
    const docId = await seedChallenges(userId, date);
    await mockFakeDb.collection('users').doc(userId).set({ xp: 0, level: 1 });

    const result = await completeChallenge(docId, userId, 'make_bed');

    expect(result.xp.xpGained).toBe(Math.floor(10 * 1.06));
  });

  test('resolves sourceCategory as intellect for read_book, discipline otherwise', async () => {
    const { completeChallenge } = require('../services/challengeService');
    const userId = 'user-2';
    const date = '2026-08-01';
    const docId = await seedChallenges(userId, date);
    await mockFakeDb.collection('users').doc(userId).set({ xp: 0, level: 1 });

    await completeChallenge(docId, userId, 'read_book');
    expect(getTitleXpMultiplier).toHaveBeenCalledWith(expect.objectContaining({ xp: 0, level: 1 }), 'intellect');

    await completeChallenge(docId, userId, 'make_bed');
    expect(getTitleXpMultiplier).toHaveBeenCalledWith(expect.objectContaining({ xp: expect.any(Number) }), 'discipline');
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `cd backend && npx jest challengeService.test.js`
Expected: FAIL — `getTitleXpMultiplier` is never called yet, and `xpGained` is `10` (unmultiplied).

- [ ] **Step 4: Wire the multiplier into `challengeService.js`**

Update the import at `challengeService.js:3`:

```js
const { evaluateTitles } = require('./titleService');
```

to:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

Add a reading-key set near the top of the file, after the `CHALLENGES` array (`challengeService.js:15`):

```js
const READING_KEYS = new Set(['read_10_pages', 'read_book']);
```

Update `challengeService.js:108`:

```js
    const xpMultiplier = isDoubleXpActive(userId) ? 2 : 1;
```

to:

```js
    const sourceCategory = READING_KEYS.has(challenge.key) ? 'intellect' : 'discipline';
    const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
```

(Both the base-XP call at line 110 and the all-complete-bonus call at line 117 already share this single `xpMultiplier` variable, so no further edits are needed for the bonus XP.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd backend && npx jest challengeService.test.js`
Expected: PASS

- [ ] **Step 6: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add backend/services/challengeService.js backend/__tests__/challengeService.test.js
git commit -m "feat: apply equipped Discipline/Intellect title XP bonus to challenge completions"
```

---

### Task 7: Wire the Boss Quests XP bonus into `weekendBossService.js`

**Files:**
- Modify: `backend/services/weekendBossService.js:1-4, 405-410`
- Test: `backend/__tests__/weekendBossService.test.js`

**Interfaces:**
- Consumes: `getTitleXpMultiplier(user, sourceCategory)` from Task 4.

- [ ] **Step 1: Write a failing test**

`backend/__tests__/weekendBossService.test.js` does not currently mock `../config/firebase`'s `titleService` import at all (it uses the real `titleService.js` against the fake DB) and doesn't yet have transaction-level tests for `claimWeekendReward` beyond what's already there — check the file for an existing `describe('claimWeekendReward', ...)` block and add to it (create one if none exists) following the same `mockFakeDb`-seeding style as `computeOverperformanceBonus`'s tests in the same file:

```js
describe('claimWeekendReward — title XP bonus', () => {
  test('applies the equipped Boss Quests title bonus to the claimed XP', async () => {
    const { claimWeekendReward } = require('../services/weekendBossService');
    const userId = 'user-1';
    const bossRef = await mockFakeDb.collection('weekendBossChallenges').add({
      userId, status: 'completed', xpReward: 400, requirements: { minValue: 6 },
    });
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, activeTitle: 'boss_ii', titles: ['boss_i', 'boss_ii'],
    });

    const result = await claimWeekendReward(bossRef.id, userId);

    expect(result.xp.xpGained).toBe(Math.floor(400 * 1.04));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && npx jest weekendBossService.test.js`
Expected: FAIL — `xpGained` is `400` (unmultiplied).

- [ ] **Step 3: Wire the multiplier into `weekendBossService.js`**

Update the import at `weekendBossService.js:4`:

```js
const { evaluateTitles } = require('./titleService');
```

to:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

Update `weekendBossService.js:409`:

```js
    const xpGain = computeXpGain(userSnap.data(), boss.xpReward + bonusXp);
```

to:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'boss');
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
git commit -m "feat: apply equipped Boss Quests title XP bonus to weekend boss rewards"
```

---

### Task 8: Wire the Discipline XP bonus into `ai.service.js`

**Files:**
- Modify: `backend/services/ai.service.js:1-8, 315-325, 415-430`
- Modify: `backend/__tests__/aiChallengeActions.test.js:12` (titleService mock)
- Test: `backend/__tests__/aiChallengeActions.test.js`

**Interfaces:**
- Consumes: `getTitleXpMultiplier(user, sourceCategory)` from Task 4.

- [ ] **Step 1: Update the existing `titleService` mock**

In `backend/__tests__/aiChallengeActions.test.js:12`, change:

```js
jest.mock('../services/titleService', () => ({ evaluateTitles: jest.fn().mockResolvedValue() }));
```

to:

```js
jest.mock('../services/titleService', () => ({
  evaluateTitles: jest.fn().mockResolvedValue(),
  getTitleXpMultiplier: jest.fn().mockReturnValue(1),
}));
```

- [ ] **Step 2: Write failing tests**

Add near the top of the test file (after the mock):

```js
const { getTitleXpMultiplier } = require('../services/titleService');
```

Add this `describe` block after the existing `describe('completeAISuggestion', ...)` block (around line 209), matching that block's exact seeding style (`aiCache` doc with one `accepted` challenge, `users` doc with `level`/`xp`):

```js
describe('AI challenge completion — title XP bonus', () => {
  beforeEach(() => {
    getTitleXpMultiplier.mockReturnValue(1);
  });

  test('completeAISuggestion folds the discipline title multiplier into xpGained', async () => {
    getTitleXpMultiplier.mockReturnValue(1.08);
    const { completeAISuggestion } = require('../services/ai.service');
    const userId = 'user-23';

    await mockFakeDb.collection('users').doc(userId).set({ level: 1, xp: 0 });
    await mockFakeDb.collection('aiCache').doc(userId).set({
      date: todayStr(),
      insight: null,
      challenges: [{ title: 'Test', description: 'Do it', xpReward: 20, status: 'accepted' }],
    });

    const result = await completeAISuggestion(userId, 0);
    expect(getTitleXpMultiplier).toHaveBeenCalledWith(expect.any(Object), 'discipline');
    expect(result.xp.xpGained).toBe(Math.floor(20 * 1.08));
  });

  test('toggleSubtask auto-complete folds the discipline title multiplier into xpGained', async () => {
    getTitleXpMultiplier.mockReturnValue(1.08);
    const { toggleSubtask } = require('../services/ai.service');
    const userId = 'user-24';

    await mockFakeDb.collection('users').doc(userId).set({ level: 1, xp: 0 });
    await mockFakeDb.collection('aiCache').doc(userId).set({
      date: todayStr(),
      insight: null,
      challenges: [{
        title: 'Test', description: 'Do it', xpReward: 20, status: 'accepted',
        subtasks: [{ title: 'A', completed: true }, { title: 'B', completed: false }],
      }],
    });

    const result = await toggleSubtask(userId, 0, 1);
    expect(getTitleXpMultiplier).toHaveBeenCalledWith(expect.any(Object), 'discipline');
    expect(result.xp.xpGained).toBe(Math.floor(20 * 1.08));
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `cd backend && npx jest aiChallengeActions.test.js`
Expected: FAIL — `getTitleXpMultiplier` not called, `xpGained` unmultiplied.

- [ ] **Step 4: Wire the multiplier into `ai.service.js`**

Update the import at `ai.service.js:5`:

```js
const { evaluateTitles } = require('./titleService');
```

to:

```js
const { evaluateTitles, getTitleXpMultiplier } = require('./titleService');
```

Update the `computeXpGain` call in `completeAISuggestion` (around line 321):

```js
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), challenge.xpReward);
```

to:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'discipline');
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), Math.floor(challenge.xpReward * multiplier));
```

Update the `computeXpGain` call in `toggleSubtask`'s auto-complete branch (around line 424):

```js
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), challenge.xpReward);
```

to:

```js
    const multiplier = getTitleXpMultiplier(userSnap.data(), 'discipline');
    const { updates, result: xpResult } = computeXpGain(userSnap.data(), Math.floor(challenge.xpReward * multiplier));
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd backend && npx jest aiChallengeActions.test.js`
Expected: PASS

- [ ] **Step 6: Run the full backend suite**

Run: `cd backend && npx jest`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add backend/services/ai.service.js backend/__tests__/aiChallengeActions.test.js
git commit -m "feat: apply equipped Discipline title XP bonus to AI-suggested challenge completions"
```

---

### Task 9: Frontend — Tier V styling and equip-bonus display

**Files:**
- Modify: `frontend/lib/api.ts:371` (near `TitleDefinition`)
- Modify: `frontend/app/titles/page.tsx:28-38, 42-118`
- Test: `frontend/app/titles/__tests__/TitleCard.test.tsx` (new file)

**Interfaces:**
- Produces: `TIER_XP_BONUS` exported from `frontend/lib/api.ts` — `Record<number | 'rare', number>`, same values as the backend table.
- Produces: `TitleCard` becomes a named export from `frontend/app/titles/page.tsx` (in addition to the page's existing default export) so it can be unit-tested directly.

- [ ] **Step 1: Write failing tests**

Create `frontend/app/titles/__tests__/TitleCard.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TitleCard } from '../page';
import type { TitleDefinition } from '@/lib/api';

function makeTitle(overrides: Partial<TitleDefinition>): TitleDefinition {
  return {
    id: 't1', name: 'Test Title', category: 'running', tier: 3,
    description: 'Do the thing', unlocked: true, active: false, progress: null,
    ...overrides,
  };
}

describe('TitleCard', () => {
  it('shows the source-locked bonus text for an unlocked non-universal title', () => {
    render(<TitleCard title={makeTitle({ category: 'running', tier: 3 })} onEquip={vi.fn()} pending={false} />);
    expect(screen.getByText('+6% XP (running quests)')).toBeInTheDocument();
  });

  it('shows the universal bonus text for an unlocked consistency title', () => {
    render(<TitleCard title={makeTitle({ category: 'consistency', tier: 2 })} onEquip={vi.fn()} pending={false} />);
    expect(screen.getByText('+4% XP (all activities)')).toBeInTheDocument();
  });

  it('shows the flat 12% bonus for a rare title', () => {
    render(<TitleCard title={makeTitle({ category: 'rare', tier: 'rare' })} onEquip={vi.fn()} pending={false} />);
    expect(screen.getByText('+12% XP (all activities)')).toBeInTheDocument();
  });

  it('does not show bonus text for a locked title', () => {
    render(<TitleCard title={makeTitle({ unlocked: false, progress: { current: 1, target: 3 } })} onEquip={vi.fn()} pending={false} />);
    expect(screen.queryByText(/XP \(/)).not.toBeInTheDocument();
  });

  it('renders the V tier label', () => {
    render(<TitleCard title={makeTitle({ tier: 5 })} onEquip={vi.fn()} pending={false} />);
    expect(screen.getByText('V')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run app/titles/__tests__/TitleCard.test.tsx`
Expected: FAIL — `TitleCard` is not exported from `page.tsx` yet (`SyntaxError`/`undefined` import), and the bonus text doesn't exist yet.

- [ ] **Step 3: Export `TIER_XP_BONUS` from `frontend/lib/api.ts`**

In `frontend/lib/api.ts`, immediately after the `TitleDefinition` interface (line 371, before `TitleProgressResponse`):

```ts
export const TIER_XP_BONUS: Record<number | 'rare', number> = { 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 };
```

- [ ] **Step 4: Update `TIER_COLORS`/`TIER_LABELS` and add the bonus-text helper in `page.tsx`**

Replace `frontend/app/titles/page.tsx:9-38`:

```ts
import {
  fetchTitleProgress,
  setActiveTitle,
  TitleDefinition,
} from '@/lib/api';
import Header from '@/components/Header';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<string, string> = {
  consistency: 'Consistency',
  running:     'Running',
  discipline:  'Discipline',
  intellect:   'Intellect',
  recovery:    'Recovery',
  boss:        'Boss Quests',
  rare:        'Rare',
};

const TIER_COLORS: Record<string | number, string> = {
  1:    'text-gray-400 border-gray-600',
  2:    'text-info border-info/40',
  3:    'text-purple-400 border-purple-500/40',
  4:    'text-warning border-warning/40',
  rare: 'text-danger border-danger/40',
};

const TIER_LABELS: Record<string | number, string> = {
  1: 'I', 2: 'II', 3: 'III', 4: 'IV',
};
```

with:

```ts
import {
  fetchTitleProgress,
  setActiveTitle,
  TitleDefinition,
  TIER_XP_BONUS,
} from '@/lib/api';
import Header from '@/components/Header';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<string, string> = {
  consistency: 'Consistency',
  running:     'Running',
  discipline:  'Discipline',
  intellect:   'Intellect',
  recovery:    'Recovery',
  boss:        'Boss Quests',
  rare:        'Rare',
};

const TIER_COLORS: Record<string | number, string> = {
  1:    'text-gray-400 border-gray-600',
  2:    'text-info border-info/40',
  3:    'text-purple-400 border-purple-500/40',
  4:    'text-warning border-warning/40',
  5:    'text-emerald-400 border-emerald-500/40',
  rare: 'text-danger border-danger/40',
};

const TIER_LABELS: Record<string | number, string> = {
  1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V',
};

const UNIVERSAL_BONUS_CATEGORIES = new Set(['consistency', 'recovery', 'rare']);

const CATEGORY_BONUS_SCOPE: Record<string, string> = {
  running:    'running quests',
  discipline: 'daily challenges',
  intellect:  'reading challenges',
  boss:       'boss quests',
};

function titleBonusText(title: TitleDefinition): string {
  const bonus = TIER_XP_BONUS[title.tier] ?? 0;
  const pct   = Math.round(bonus * 100);
  const scope = UNIVERSAL_BONUS_CATEGORIES.has(title.category)
    ? 'all activities'
    : CATEGORY_BONUS_SCOPE[title.category] ?? 'matching activities';
  return `+${pct}% XP (${scope})`;
}
```

- [ ] **Step 5: Export `TitleCard` and render the bonus line**

Change `frontend/app/titles/page.tsx:42`:

```ts
function TitleCard({
```

to:

```ts
export function TitleCard({
```

Replace `frontend/app/titles/page.tsx:85`:

```tsx
          <p className="text-[11px] text-muted leading-snug">{title.description}</p>
```

with:

```tsx
          <p className="text-[11px] text-muted leading-snug">{title.description}</p>
          {title.unlocked && (
            <p className="text-[11px] text-accent-light/80 mt-0.5">{titleBonusText(title)}</p>
          )}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd frontend && npx vitest run app/titles/__tests__/TitleCard.test.tsx`
Expected: PASS

- [ ] **Step 7: Run the full frontend suite**

Run: `cd frontend && npm test`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add frontend/lib/api.ts frontend/app/titles/page.tsx frontend/app/titles/__tests__/TitleCard.test.tsx
git commit -m "feat: show Tier V styling and equipped-title XP bonus on the Titles page"
```

---

## Post-implementation manual check

After all tasks land, start both dev servers (`cd backend && npm run dev`, `cd frontend && npm run dev`) and visit `/titles` as a logged-in user:
- Confirm every category shows 5 tiers plus Rare, and the unlocked-count header reflects the new total (28 → 38 titles).
- Equip a title and confirm the bonus line matches `TIER_XP_BONUS`/category rules from this plan.
- Complete a running quest, a daily challenge, and (if a weekend boss is active) claim a boss reward while a matching title is equipped, and confirm the awarded XP reflects the bonus (compare against the quest/challenge/boss's base `xpReward` × the expected multiplier).
