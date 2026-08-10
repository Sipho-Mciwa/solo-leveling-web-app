# Monthly Quest Difficulty Curve + Consistency XP Bonus — Design

## Problem

The current daily-quest difficulty scaling (`backend/services/difficultyService.js`,
implemented per `docs/superpowers/specs/2026-08-02-daily-quest-difficulty-rework-design.md`)
ramps every quest — Push-ups, Sit-ups, Squats, Running — by the same
`+5% per 3-day per-quest streak, capped at 1.5x` formula
(`calculateDifficultyMultiplier`, `difficultyService.js:74-77`). Two problems
with this for the user:

1. **Running should ramp much faster than reps, on its own terms.** The user
   is strongest at running and wants a full extra kilometer roughly every
   month of consistency, not a slow percentage creep tied to the same 3-day
   cadence as reps.
2. **The percentage model produces ugly fractional targets** — e.g. a
   streak of 4 on the 5km base yields `5 * 1.05 = 5.25`, rounded to `5.3km`
   (`generateScaledTarget`, `difficultyService.js:83-86`, 1 decimal place for
   `default_running`). The user wants whole-kilometer jumps only.

Separately, the user wants a new incentive layered on top: an **escalating
XP bonus for maintaining the overall daily streak**, so the payoff for
long-term consistency isn't only "quests get slightly harder" but also
"you earn measurably more XP the longer you keep your streak alive."

## Decision

1. **Replace the multiplier formula with a flat additive step, customized
   per quest type**, still driven by the existing **per-quest streak**
   (`calculatePerQuestStreaks`, `difficultyService.js:29-62` — unchanged):
   - Running (`default_running`): `target = 5 + floor(streak / 30) * 1`,
     capped at **10km**.
   - Push-ups / Sit-ups / Squats (every other quest ID): `target = 20 +
     floor(streak / 30) * 5`, capped at **100 reps**.
   - Every target is a whole number by construction — `generateScaledTarget`'s
     decimal-place rounding is no longer needed anywhere and is removed.
2. **Add a new escalating consistency XP bonus**, driven by the **global
   daily streak** (`user.streakCount`, already used for rank/titles —
   distinct from the per-quest streak above): `bonus = min(0.20,
   floor(streakCount / 7) * 0.05)`. Stays at whatever level it reached for
   as long as the streak survives; only resets to 0% the day `streakCount`
   itself resets (mirrors `computeStreakUpdate`, `streakService.js:18-40`).
   Applied as a multiplier that stacks with the existing double-XP-day roll
   and the equipped-title XP bonus, at the same 4 call sites those already
   share.

## Quest difficulty scaling (`backend/services/difficultyService.js`)

### Constants

Replace the single-formula constants (`MULTIPLIER_MIN`, `MULTIPLIER_MAX`,
`STEP_PER_QUALIFYING_INTERVAL`, `QUALIFYING_INTERVAL_DAYS`) with per-type
config:

```js
const STREAK_STEP_DAYS = 30; // one "step" of growth per 30-day per-quest streak

const RUNNING_QUEST_ID = 'default_running';
const RUNNING_INCREMENT_KM = 1;
const RUNNING_MAX_KM = 10;

const REPS_INCREMENT = 5;
const REPS_MAX = 100;
```

`STREAK_LOOKBACK_DAYS = 60` (`difficultyService.js:9`) must be raised — the
old value only needed to observe up to a 30-day streak (cap at
`QUALIFYING_INTERVAL_DAYS * 10 = 30`); the new caps require observing up to
a 150-day streak (Running: `RUNNING_MAX_KM - 5 = 5` steps *
`STREAK_STEP_DAYS = 30` → 150 days) and a 480-day streak (reps: `(REPS_MAX -
20) / REPS_INCREMENT = 16` steps * 30 → 480 days). Raise
`STREAK_LOOKBACK_DAYS` to **480** so both quest types can reach their actual
cap; `calculatePerQuestStreaks`'s query/loop bound already parameterizes off
this single constant, so no other change is needed there. (This makes the
Firestore query in `calculatePerQuestStreaks` scan a wider `date` range per
call — acceptable since it's still one indexed range query per
`generateDailyQuests` call, not a hot path.)

### New scaling function

Replace `calculateDifficultyMultiplier` (`difficultyService.js:74-77`) and
`generateScaledTarget` (`difficultyService.js:83-86`) with a single function
that goes straight from `(questId, baseTarget, streak)` to the final
integer target — there's no longer an intermediate "multiplier" concept
worth exposing, since the two quest types no longer share a formula:

```js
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
```

### `applyDifficultyScaling` (`difficultyService.js:94-113`)

```js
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
```

The `difficultyMultiplier` field is dropped from the returned shape — it no
longer has a meaningful single value shared across quest types. Its only
consumer is checked in the plan's implementation task (frontend quest-card
display, if any) and updated or removed there.

### Exports (`difficultyService.js:115-120`)

```js
module.exports = {
  calculatePerQuestStreaks,
  computeScaledTarget,
  applyDifficultyScaling,
};
```

`calculateDifficultyMultiplier` and `generateScaledTarget` are removed
entirely — not deprecated, not kept as unused exports, since nothing outside
this module's own tests calls them today (verified: `questService.js` only
calls `applyDifficultyScaling`).

## Consistency XP bonus

### New function — `backend/services/streakService.js`

Placed here rather than `titleService.js` or `xpService.js` because it's a
pure function of the same `streakCount` field this file already owns and
updates:

```js
const CONSISTENCY_XP_STEP_DAYS = 7;
const CONSISTENCY_XP_STEP_BONUS = 0.05;
const CONSISTENCY_XP_MAX_BONUS = 0.20;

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

Exported alongside `updateStreak`/`computeStreakUpdate`:

```js
module.exports = { updateStreak, computeStreakUpdate, getConsistencyXpMultiplier };
```

### Wiring into the 4 existing XP call sites

Each site already combines `isDoubleXpActive` and `getTitleXpMultiplier`
into one `xpMultiplier`/`multiplier` local before flooring. Fold in
`getConsistencyXpMultiplier(user)` the same way, multiplicatively:

1. **`questService.js:214`**
   ```js
   const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1)
     * getTitleXpMultiplier(user, sourceCategory)
     * getConsistencyXpMultiplier(user);
   ```
   No new import line needed — `questService.js:4` already imports
   `computeStreakUpdate` from `./streakService`; just add
   `getConsistencyXpMultiplier` to that existing destructured require.

2. **`challengeService.js:111`**
   ```js
   const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1)
     * getTitleXpMultiplier(user, sourceCategory)
     * getConsistencyXpMultiplier(user);
   ```
   New import: `const { getConsistencyXpMultiplier } = require('./streakService');`
   (this file does not currently import from `streakService.js`).

3. **`weekendBossService.js:409-410`**
   ```js
   const multiplier = getTitleXpMultiplier(userSnap.data(), 'boss')
     * getConsistencyXpMultiplier(userSnap.data());
   const xpGain = computeXpGain(userSnap.data(), Math.floor((boss.xpReward + bonusXp) * multiplier));
   ```
   New import added to this file's existing requires.

4. **`ai.service.js:321` and `:425`** (both call sites, same pattern)
   ```js
   const multiplier = getTitleXpMultiplier(userSnap.data(), 'discipline')
     * getConsistencyXpMultiplier(userSnap.data());
   ```
   New import added to this file's existing requires.

`penaltyService.js` is untouched, same as it was for the title bonus — this
multiplier never applies to streak-break XP deductions.

## Frontend

`frontend/components/QuestCard.tsx:27-41` renders a `DifficultyBadge` from
`quest.difficultyMultiplier` (e.g. `↑ 20%`), fed by
`quest.difficultyMultiplier` (`frontend/lib/api.ts:258`) — this field is
removed from the backend response by this design, so the badge must change.

Replace the percentage badge with a delta badge showing the actual
increase over base, using the `baseTarget`/`currentTarget` fields the
response already includes (`frontend/lib/api.ts:256-257`, both already
optional on `DailyQuest` and already populated by `applyDifficultyScaling`):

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

Call site (`QuestCard.tsx:112-113`) changes from `quest.difficultyMultiplier
!== undefined && <DifficultyBadge multiplier={quest.difficultyMultiplier}
/>` to `<DifficultyBadge quest={quest} />` (the component itself now handles
the "nothing to show" case by returning `null`, matching its current
early-return-on-negligible-delta behavior). `frontend/lib/api.ts:258`'s
`difficultyMultiplier?: number` field is deleted from the `DailyQuest`
interface.

No other frontend change is required: there's no existing UI element for
an "XP bonus breakdown" that would need to learn about the new consistency
multiplier (the equipped-title XP bonus display added in the Titles work
shows the title's own bonus only, not a combined total, and is out of scope
here).

## Testing

Backend (`backend/__tests__/difficultyService.test.js`, extending or
replacing tests for the removed functions):
- `computeScaledTarget`: Running at streak 0/29/30/59/60/149/150/200 →
  5/5/6/6/7/9/10/10 (capped). Reps at streak 0/29/30/479/480/500 →
  20/20/25/95/100/100 (capped).
- `applyDifficultyScaling`: integration test with a fake per-quest streak
  map confirming the right function branch fires per `questId`.
- Remove/replace any existing test asserting on the deleted
  `calculateDifficultyMultiplier`/`generateScaledTarget` functions or the
  `difficultyMultiplier` field.

Backend (`backend/__tests__/streakService.test.js`, extending):
- `getConsistencyXpMultiplier`: streakCount 0/6/7/13/14/27/28/50 →
  1.0/1.0/1.05/1.05/1.10/1.15/1.20/1.20 (capped).

Backend (extending `questService.test.js`, `challengeService.test.js`,
`weekendBossService.test.js`, `aiChallengeActions.test.js`, following this
plan's XP-bonus precedent from the Titles work): one test per call site
confirming the consistency multiplier folds into awarded XP, using a
streakCount/reward combination where `floor(base * multiplier) != base`
(the exact lesson learned and enforced during the Titles XP-bonus rollout —
do not reuse a reward/multiplier pair where flooring coincidentally erases
the bonus's effect).

## Out of scope

- No change to how `streakCount`/`recoverCount` themselves are computed
  (`streakService.js`'s `computeStreakUpdate` logic is unchanged).
- No change to the Titles system's own per-category XP bonuses — they stack
  with this new bonus exactly as they already stack with the double-XP-day
  roll.
- No UI showing a combined "your total XP multiplier is currently X%"
  breakdown — each bonus source remains independently invisible/visible per
  its own existing UI (or lack thereof).
- No change to base quest targets (`DEFAULT_QUESTS`, `questService.js`) —
  Running's 5km and reps' 20-rep bases are unchanged, only how they scale.
