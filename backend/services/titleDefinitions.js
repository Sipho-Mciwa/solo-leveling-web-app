// ─── Title Definitions ────────────────────────────────────────────────────────
// Central config for all titles. IDs are the persistent identifiers stored in
// Firestore. Legacy titles (old system) were stored as name strings; those remain
// as-is and the frontend falls back to displaying them verbatim.

const TITLE_DEFS = {
  // ── Consistency ───────────────────────────────────────────────────────────
  consistent_i:   { id: 'consistent_i',   name: 'Iron Starter',       category: 'consistency', tier: 1, description: 'Reach a 3-day active streak' },
  consistent_ii:  { id: 'consistent_ii',  name: 'Week Warrior',        category: 'consistency', tier: 2, description: 'Reach a 7-day active streak' },
  consistent_iii: { id: 'consistent_iii', name: 'Fortnight Grinder',   category: 'consistency', tier: 3, description: 'Reach a 14-day active streak' },
  consistent_iv:  { id: 'consistent_iv',  name: 'Monthly Legend',      category: 'consistency', tier: 4, description: 'Reach a 30-day active streak' },
  consistent_v:   { id: 'consistent_v',   name: 'Eternal Grinder',     category: 'consistency', tier: 5, description: 'Reach a 60-day active streak' },

  // ── Running ───────────────────────────────────────────────────────────────
  runner_i:   { id: 'runner_i',   name: 'First Strides',    category: 'running', tier: 1, description: 'Complete 3 tracked runs' },
  runner_ii:  { id: 'runner_ii',  name: 'Road Warrior',     category: 'running', tier: 2, description: 'Complete 15 tracked runs' },
  runner_iii: { id: 'runner_iii', name: 'Distance Hunter',  category: 'running', tier: 3, description: 'Run 75 km total (all-time)' },
  runner_iv:  { id: 'runner_iv',  name: 'Iron Legs',        category: 'running', tier: 4, description: 'Run 150 km total (all-time)' },
  runner_v:   { id: 'runner_v',   name: 'Ultra Hunter',     category: 'running', tier: 5, description: 'Run 300 km total (all-time)' },

  // ── Discipline ────────────────────────────────────────────────────────────
  discipline_i:   { id: 'discipline_i',   name: 'Daily Perfectionist', category: 'discipline', tier: 1, description: 'Complete all 6 challenges on 3 different days' },
  discipline_ii:  { id: 'discipline_ii',  name: 'Ironclad',            category: 'discipline', tier: 2, description: 'Complete all 6 challenges on 15 different days' },
  discipline_iii: { id: 'discipline_iii', name: 'Routine Master',      category: 'discipline', tier: 3, description: 'Complete all 6 challenges 3 days in a row' },
  discipline_iv:  { id: 'discipline_iv',  name: 'Shadow Disciple',     category: 'discipline', tier: 4, description: 'Complete all 6 challenges 7 days in a row' },
  discipline_v:   { id: 'discipline_v',   name: 'Iron Will',          category: 'discipline', tier: 5, description: 'Complete all 6 challenges 14 days in a row' },

  // ── Intellect ─────────────────────────────────────────────────────────────
  intellect_i:   { id: 'intellect_i',   name: 'Scholar',          category: 'intellect', tier: 1, description: 'Read 10 pages on 7 different days' },
  intellect_ii:  { id: 'intellect_ii',  name: 'Avid Reader',      category: 'intellect', tier: 2, description: 'Read 10 pages on 30 different days' },
  intellect_iii: { id: 'intellect_iii', name: 'Knowledge Hunter', category: 'intellect', tier: 3, description: 'Read 10 pages 5 consecutive days' },
  intellect_iv:  { id: 'intellect_iv',  name: 'Mind of Shadow',   category: 'intellect', tier: 4, description: 'Read 10 pages 10 consecutive days' },
  intellect_v:   { id: 'intellect_v',   name: 'Archmage',         category: 'intellect', tier: 5, description: 'Read 10 pages 21 consecutive days' },

  // ── Recovery ──────────────────────────────────────────────────────────────
  recovery_i:   { id: 'recovery_i',   name: "Shadow's Return",  category: 'recovery', tier: 1, description: 'Return after a broken streak' },
  recovery_ii:  { id: 'recovery_ii',  name: 'Unyielding',       category: 'recovery', tier: 2, description: 'Recover from a broken streak 3 times' },
  recovery_iii: { id: 'recovery_iii', name: 'Resilient Hunter', category: 'recovery', tier: 3, description: 'Recover from a broken streak 5 times' },
  recovery_iv:  { id: 'recovery_iv',  name: 'Phoenix',          category: 'recovery', tier: 4, description: 'Recover from a broken streak 10 times' },
  recovery_v:   { id: 'recovery_v',   name: 'Immortal',         category: 'recovery', tier: 5, description: 'Recover from a broken streak 20 times' },

  // ── Boss ──────────────────────────────────────────────────────────────────
  boss_i:   { id: 'boss_i',   name: 'Challenger',      category: 'boss', tier: 1, description: 'Complete your first weekend boss' },
  boss_ii:  { id: 'boss_ii',  name: 'Boss Slayer',     category: 'boss', tier: 2, description: 'Complete 3 weekend bosses' },
  boss_iii: { id: 'boss_iii', name: 'Raid Captain',    category: 'boss', tier: 3, description: 'Complete 7 weekend bosses' },
  boss_iv:  { id: 'boss_iv',  name: 'Dungeon Breaker', category: 'boss', tier: 4, description: 'Complete 15 weekend bosses' },
  boss_v:   { id: 'boss_v',   name: 'World Breaker',  category: 'boss', tier: 5, description: 'Complete 25 weekend bosses' },

  // ── Rare ──────────────────────────────────────────────────────────────────
  beast_mode:     { id: 'beast_mode',     name: 'Beast Mode',     category: 'rare', tier: 'rare', description: 'Complete all quests and all 6 challenges on the same day' },
  perfect_week:   { id: 'perfect_week',   name: 'Perfect Week',   category: 'rare', tier: 'rare', description: '100% quest completion for 7 consecutive days' },
  early_riser:    { id: 'early_riser',    name: 'Early Riser',    category: 'rare', tier: 'rare', description: 'Wake up at 5:00 AM on 14 different days' },
  shadow_monarch: { id: 'shadow_monarch', name: 'Shadow Monarch', category: 'rare', tier: 'rare', description: 'Reach S-Rank' },
  all_rounder:     { id: 'all_rounder',     name: 'All-Rounder',     category: 'rare', tier: 'rare', description: 'Unlock at least one title in every other category' },
  centurion:       { id: 'centurion',       name: 'Centurion',       category: 'rare', tier: 'rare', description: 'Reach level 50' },
  marathon_master: { id: 'marathon_master', name: 'Marathon Master', category: 'rare', tier: 'rare', description: 'Run 500 km total (all-time)' },
  untouchable:     { id: 'untouchable',     name: 'Untouchable',     category: 'rare', tier: 'rare', description: '100% quest completion for 30 consecutive days' },
};

// Passive XP% bonus while a title of this tier is equipped.
const TIER_XP_BONUS = { 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 };

const TITLE_CATEGORIES = ['consistency', 'running', 'discipline', 'intellect', 'recovery', 'boss', 'rare'];

// Ordered list of IDs per category (tier order, rare last)
const CATEGORY_ORDER = Object.fromEntries(
  TITLE_CATEGORIES.map((cat) => [
    cat,
    Object.values(TITLE_DEFS)
      .filter((t) => t.category === cat)
      .sort((a, b) => {
        if (a.tier === 'rare') return 1;
        if (b.tier === 'rare') return -1;
        return a.tier - b.tier;
      })
      .map((t) => t.id),
  ])
);

module.exports = { TITLE_DEFS, TITLE_CATEGORIES, CATEGORY_ORDER, TIER_XP_BONUS };
