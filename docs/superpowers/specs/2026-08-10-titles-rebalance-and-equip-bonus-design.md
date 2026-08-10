# Titles Rebalance, Expansion, and Equip Bonus — Design

## Problem

The Titles page (`frontend/app/titles/page.tsx`) has three issues:

1. **Broken difficulty ordering.** Several categories reassign which metric a
   tier checks in a way that lets a nominally-higher tier unlock *before* the
   one below it. E.g. Discipline (`backend/services/titleService.js:139-143`):
   Tier III needs a 7-day *consecutive* perfect-challenge streak
   (`longestPerfectStreak >= 7`), but Tier IV only needs 30 *non-consecutive*
   perfect days (`perfectDaysCount >= 30`) — for a typical user this is
   reachable well before the 7-day streak, since streaks compound in rarity
   much faster than cumulative counts. The same pattern exists in Intellect
   (Tier IV's 7-day reading streak vs. Tier III's 50 cumulative reading days).
   Some Tier I thresholds are also trivially easy (`runner_i`: 1 run;
   `discipline_i`: 1 perfect day; `recovery_i`: 1 recovered streak).
2. **Shallow ceiling.** Every tiered category caps at Tier IV with no
   longer-term goal, and Rare has had the same 4 entries since launch.
3. **Equipping is purely cosmetic.** `activeTitle` (`backend/services/rankService.js:181-193`)
   only affects the italic nickname in `frontend/components/Header.tsx:35-39`.
   No XP, stat, or mechanical effect.

## Decision

1. **Retune thresholds, don't redesign metrics.** Every tier keeps using the
   metrics already tracked in `gatherData` (`titleService.js:16-102`) — no new
   Firestore fields, no new aggregation queries. Ordering is fixed by
   reassigning *which* existing metric maps to which tier, so that
   cumulative-count metrics (cheaper, time-driven) occupy the low tiers and
   streak/distance metrics (require sustained or large effort) occupy the
   high tiers, strictly increasing within each metric type.
2. **Add a 5th tier to all 6 tiered categories** (Consistency, Running,
   Discipline, Intellect, Recovery, Boss Quests) — one new long-term goal
   each, 6 new titles total.
3. **Add 4 new Rare titles**, all computable from data already gathered or
   trivially derivable from `user.titles`/`user.level` — no new tracking.
4. **Equipping a title grants a passive XP% bonus**, scaled by tier, applied
   either to all XP (Consistency/Recovery/Rare categories) or only to XP from
   matching activity (Running/Discipline/Intellect/Boss categories). This
   requires threading a `sourceCategory` tag through the handful of
   `computeXpGain` call sites that don't already have one, and a new lookup
   helper in `titleService.js`.

## Rebalanced thresholds (`backend/services/titleDefinitions.js` + `titleService.js`)

Reassigned metric-per-tier (bold = new tier). All existing IDs (`consistent_i`
… `boss_iv`) keep their current metric *type* where it was already correctly
ordered (Consistency, Recovery, Boss Quests — untouched below except adding
Tier V); Discipline and Intellect get their metric-to-tier mapping reordered.

| Category | I | II | III | IV | **V (new)** |
|---|---|---|---|---|---|
| Consistency — `streakCount` | 3 | 7 | 14 | 30 | **60** |
| Running — count / `totalDistanceKm` | 3 runs | 15 runs | 75 km | 150 km | **300 km** |
| Discipline — `perfectDaysCount` / `longestPerfectStreak` | 3 days | 15 days | 3-day streak | 7-day streak | **14-day streak** |
| Intellect — `readingDaysCount` / `longestReadingStreak` | 7 days | 30 days | 5-day streak | 10-day streak | **21-day streak** |
| Recovery — `recoverCount` | 1 | 3 | 6 | 12 | **20** |
| Boss Quests — `completedBosses` | 1 | 3 | 7 | 15 | **25** |

Running's Tier I/II switch from raw `totalRunCount` targets of 1/10 to 3/15
(the same metric, higher bar) since 1 run unlocking a title on the very first
log felt trivial per the reported complaint. Discipline and Intellect swap
which tier uses the streak metric vs. the cumulative-count metric — no new
metric introduced, just reordered, which fixes the inversion without touching
`gatherData`.

### `checkCondition` / `getProgress` changes (`titleService.js:126-202`)

Each `case` for `discipline_i`..`iv`, `intellect_i`..`iv`, `runner_i`..`ii`,
and all `_v` cases gets its threshold/metric updated per the table above.
Example for Discipline:

```js
case 'discipline_i':   return d.perfectDaysCount >= 3;
case 'discipline_ii':  return d.perfectDaysCount >= 15;
case 'discipline_iii': return d.longestPerfectStreak >= 3;
case 'discipline_iv':  return d.longestPerfectStreak >= 7;
case 'discipline_v':   return d.longestPerfectStreak >= 14;
```

Mirrored in `getProgress` with matching `target` values. `gatherData` itself
is unchanged — every field these new cases read (`perfectDaysCount`,
`longestPerfectStreak`, `readingDaysCount`, `longestReadingStreak`,
`totalDistanceKm`, `totalRunCount`, `completedBosses`, `recoverCount`,
`streakCount`) already exists.

## New titles (`titleDefinitions.js`)

### Tier V additions (one per tiered category)

```js
consistent_v:  { id: 'consistent_v',  name: 'Eternal Grinder',  category: 'consistency', tier: 5, description: 'Reach a 60-day active streak' },
runner_v:      { id: 'runner_v',      name: 'Ultra Hunter',     category: 'running',     tier: 5, description: 'Run 300 km total (all-time)' },
discipline_v:  { id: 'discipline_v',  name: 'Iron Will',        category: 'discipline',  tier: 5, description: 'Complete all 6 challenges 14 days in a row' },
intellect_v:   { id: 'intellect_v',   name: 'Archmage',         category: 'intellect',   tier: 5, description: 'Read 10 pages 21 consecutive days' },
recovery_v:    { id: 'recovery_v',    name: 'Immortal',         category: 'recovery',    tier: 5, description: 'Recover from a broken streak 20 times' },
boss_v:        { id: 'boss_v',        name: 'World Breaker',    category: 'boss',        tier: 5, description: 'Complete 25 weekend bosses' },
```

`CATEGORY_ORDER`'s existing sort (`titleDefinitions.js:58-62`, `a.tier - b.tier`)
places these last automatically — no sort logic change needed.

### New Rare titles

```js
all_rounder:     { id: 'all_rounder',     name: 'All-Rounder',     category: 'rare', tier: 'rare', description: 'Unlock at least one title in every other category' },
centurion:       { id: 'centurion',       name: 'Centurion',       category: 'rare', tier: 'rare', description: 'Reach level 50' },
marathon_master: { id: 'marathon_master', name: 'Marathon Master', category: 'rare', tier: 'rare', description: 'Run 500 km total (all-time)' },
untouchable:     { id: 'untouchable',     name: 'Untouchable',     category: 'rare', tier: 'rare', description: '100% quest completion for 30 consecutive days' },
```

`checkCondition`/`getProgress` new cases:

```js
case 'all_rounder': {
  const otherCats = TITLE_CATEGORIES.filter((c) => c !== 'rare');
  return otherCats.every((cat) =>
    CATEGORY_ORDER[cat].some((id) => (u.titles || []).includes(id))
  );
}
case 'centurion':       return (u.level || 1) >= 50;
case 'marathon_master': return d.totalDistanceKm >= 500;
case 'untouchable':     return d.longestQuestStreak >= 30;
```

`all_rounder` reads `u.titles` directly rather than `earned` (which is scoped
to `getTitleProgress`) so it also works correctly inside `evaluateTitles`,
where only `data.user.titles` is in scope. No progress bar for `all_rounder`
(returns `null`, same treatment as `shadow_monarch`) since "6 categories" as
a single number isn't a meaningful bar; the other three get standard
`{current, target}` progress.

## Equip bonus: category-flavored XP%

### Bonus table (`titleDefinitions.js`)

```js
const TIER_XP_BONUS = { 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 };
```

Exported alongside `TITLE_DEFS`.

### Universal vs. source-locked categories

- **Universal** (bonus applies to all XP regardless of source): `consistency`,
  `recovery`, `rare` — these represent overall engagement, not one activity.
- **Source-locked** (bonus applies only when the XP's source category
  matches): `running`, `discipline`, `intellect`, `boss`.

### New helper — `titleService.js`

```js
function getTitleXpMultiplier(user, sourceCategory) {
  const activeId = user.activeTitle;
  const def = activeId && TITLE_DEFS[activeId];
  if (!def) return 1;

  const bonus = TIER_XP_BONUS[def.tier];
  if (bonus === undefined) return 1;

  const universal = def.category === 'consistency' || def.category === 'recovery' || def.category === 'rare';
  if (universal || def.category === sourceCategory) return 1 + bonus;
  return 1;
}
```

Exported from `titleService.js` alongside `evaluateTitles`/`getTitleProgress`.
Pure and synchronous — takes the already-loaded `user` doc, no extra reads.

### Call site changes

Each site already computes an `xpMultiplier` local from `isDoubleXpActive`
before calling `computeXpGain`; the title bonus folds into that same
variable, so the change is one line per site plus a `sourceCategory` tag:

1. **`questService.js:212`** (fitness quest completion, used by both the base
   XP at line 215 and the overperformance bonus at line 226):
   ```js
   const sourceCategory = dq.questId === 'default_running' ? 'running' : null;
   const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
   ```
2. **`challengeService.js:108`** (challenge completion, base at 110 + all-complete
   bonus at 117): category resolved from the challenge key —
   ```js
   const READING_KEYS = new Set(['read_10_pages', 'read_book']);
   const sourceCategory = READING_KEYS.has(challenge.key) ? 'intellect' : 'discipline';
   const xpMultiplier = (isDoubleXpActive(userId) ? 2 : 1) * getTitleXpMultiplier(user, sourceCategory);
   ```
   Every non-reading challenge falls back to `'discipline'` — challenges are
   the Discipline category's core mechanic, so this is a reasonable default,
   not a special case.
3. **`weekendBossService.js:409`** (boss reward claim): `sourceCategory = 'boss'`, unconditional.
4. **`ai.service.js:321` and `:424`** (AI-suggested challenge / subtask
   completion): same `READING_KEYS`-or-`'discipline'` resolution as
   `challengeService.js`, keyed off the AI challenge's `title`/`description`
   not being reliable — default to `'discipline'` unless the suggestion's
   `key` (if present) matches a reading key.
5. **`penaltyService.js:124`** (streak-break XP deduction): **not changed** —
   title bonuses never apply to penalties.

No change to `xpService.js` itself — `computeXpGain`/`addXp` stay pure and
unaware of titles; the multiplier is fully resolved by the caller before the
amount reaches them, consistent with how `isDoubleXpActive` is handled today.

### Frontend

`frontend/app/titles/page.tsx`'s `TitleCard` gets a small bonus line under
the description when a title is unlocked, e.g. "+6% XP (Discipline
activities)" or "+10% XP (all activities)" for universal categories — derived
from the same `TIER_XP_BONUS` table, duplicated as a small frontend constant
in `frontend/lib/api.ts` next to the `TitleDefinition` interface (no backend
round-trip needed since it's a pure function of `tier`+`category`, both
already present on each `TitleDefinition`).

## Testing

Backend (`backend/__tests__/`, extending existing title/XP test files):
- `titleService`: each rebalanced `checkCondition` case at its new threshold
  boundary (just below / at target); `all_rounder` true only once one title
  from every other category is present; `centurion`/`marathon_master`/`untouchable`
  boundary cases.
- `getTitleXpMultiplier`: no active title → 1; universal category (Recovery)
  active → bonus applies regardless of `sourceCategory` argument;
  source-locked category (Running) active → bonus only when
  `sourceCategory === 'running'`, else 1; unknown/legacy `activeTitle` string
  not in `TITLE_DEFS` → 1 (no throw).
- `questService`/`challengeService`: XP awarded reflects the multiplier when
  a matching title is equipped, stacking correctly with an active double-XP
  day (multiplicative, not additive).

Frontend: extend the Titles page test (or add one) confirming the bonus line
renders with the correct percentage/text for a universal vs. source-locked
category.

## Out of scope

- No changes to `gatherData`'s 180-day lookback window or its Firestore query
  shape.
- No stat (PHY/SPD/STAMINA/DISCIPLINE/INTELLECT) boosts — those are
  recomputed live from recent activity (`statsService.js`) and can't be
  permanently modified by an equipped title without faking activity data.
- No UI for browsing/previewing the bonus of a *locked* title beyond what
  the existing progress card already shows.
- No retroactive re-evaluation trigger beyond the existing fire-and-forget
  `evaluateTitles` calls already wired into quest/challenge/boss completion.
