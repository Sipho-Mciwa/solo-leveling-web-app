'use client';

import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { TitleDefinition, TIER_XP_BONUS } from '@/lib/api';

// ─── Helpers ──────────────────────────────────────────────────────────────────
//
// Split out of page.tsx: Next.js's App Router requires page.tsx files to only
// export a small whitelist of well-known names (default, metadata, etc.) —
// any other named export (like TitleCard, needed here for direct unit
// testing) fails `next build`'s page type-check. Living in its own file lets
// TitleCard be imported by both the page and its tests.

export const TIER_COLORS: Record<string | number, string> = {
  1:    'text-gray-400 border-gray-600',
  2:    'text-info border-info/40',
  3:    'text-purple-400 border-purple-500/40',
  4:    'text-warning border-warning/40',
  5:    'text-emerald-400 border-emerald-500/40',
  rare: 'text-danger border-danger/40',
};

export const TIER_LABELS: Record<string | number, string> = {
  1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V',
};

const UNIVERSAL_BONUS_CATEGORIES = new Set(['consistency', 'recovery', 'rare']);

const CATEGORY_BONUS_SCOPE: Record<string, string> = {
  running:    'running quests',
  discipline: 'daily challenges',
  intellect:  'reading challenges',
  boss:       'boss quests',
};

export function titleBonusText(title: TitleDefinition): string {
  const bonus = TIER_XP_BONUS[title.tier] ?? 0;
  const pct   = Math.round(bonus * 100);
  const scope = UNIVERSAL_BONUS_CATEGORIES.has(title.category)
    ? 'all activities'
    : CATEGORY_BONUS_SCOPE[title.category] ?? 'matching activities';
  return `+${pct}% XP (${scope})`;
}

// ─── TitleCard ────────────────────────────────────────────────────────────────

export function TitleCard({
  title,
  onEquip,
  pending,
}: {
  title: TitleDefinition;
  onEquip: (id: string) => void;
  pending: boolean;
}) {
  const tierClass  = TIER_COLORS[title.tier] ?? TIER_COLORS[1];
  const tierLabel  = TIER_LABELS[title.tier] ?? '';
  const pct        = title.progress
    ? Math.round((title.progress.current / title.progress.target) * 100)
    : 0;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-xl border p-4 transition-colors ${
        title.active
          ? 'bg-accent/10 border-accent/40'
          : title.unlocked
          ? 'bg-surface border-border hover:border-subtle'
          : 'bg-surface/40 border-border/50 opacity-60'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className={`text-xs font-bold border rounded px-1 py-0.5 flex items-center ${tierClass}`}>
              {title.tier === 'rare' ? <Star size={12} className="fill-current" /> : tierLabel}
            </span>
            <p className={`text-sm font-semibold truncate ${title.unlocked ? 'text-white' : 'text-muted'}`}>
              {title.name}
            </p>
            {title.active && (
              <span className="text-xs font-semibold text-accent-light bg-accent/15 rounded-full px-2 py-0.5 shrink-0">
                Equipped
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted leading-snug">{title.description}</p>
          {title.unlocked && (
            <p className="text-[11px] text-accent-light/80 mt-0.5">{titleBonusText(title)}</p>
          )}
        </div>

        {title.unlocked && !title.active && (
          <button
            onClick={() => onEquip(title.id)}
            disabled={pending}
            className="shrink-0 text-[11px] font-medium text-accent-light border border-accent/30 rounded-full px-3 py-1.5 hover:bg-accent/10 transition-colors disabled:opacity-50"
          >
            Equip
          </button>
        )}
      </div>

      {/* Progress bar for locked titles */}
      {!title.unlocked && title.progress && (
        <div className="mt-3">
          <div className="flex justify-between text-xs text-muted mb-1">
            <span>Progress</span>
            <span className="tabular-nums">{title.progress.current} / {title.progress.target}</span>
          </div>
          <div className="h-1 rounded-full bg-subtle overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-accent/50"
              initial={{ width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}
