'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import LoadingScreen from '@/components/LoadingScreen';
import {
  fetchTitleProgress,
  setActiveTitle,
  TitleDefinition,
} from '@/lib/api';
import Header from '@/components/Header';
import { TitleCard } from './TitleCard';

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

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TitlesPage() {
  const { refreshProfile } = useAuth();
  const { firebaseUser, loading } = useRequireAuth();

  const [titles,      setTitles]      = useState<TitleDefinition[]>([]);
  const [categories,  setCategories]  = useState<string[]>([]);
  const [activeTab,   setActiveTab]   = useState<string>('consistency');
  const [fetching,    setFetching]    = useState(true);
  const [pending,     setPending]     = useState<string | null>(null);
  const [error,       setError]       = useState<string | null>(null);
  const [equipError,  setEquipError]  = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    fetchTitleProgress()
      .then((data) => {
        setTitles(data.titles);
        setCategories(data.categories);
        if (data.categories.length) setActiveTab(data.categories[0]);
      })
      .catch(() => setError('Failed to load titles'))
      .finally(() => setFetching(false));
  }, [firebaseUser]);

  async function handleEquip(id: string) {
    if (pending) return;
    setPending(id);
    setEquipError(null);
    try {
      await setActiveTitle(id);
      await refreshProfile();
      setTitles((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
    } catch (err) {
      setEquipError(err instanceof Error ? err.message : 'Failed to equip title');
    } finally {
      setPending(null);
    }
  }

  if (loading || !firebaseUser) return <LoadingScreen />;

  const tabTitles = titles.filter((t) => t.category === activeTab);
  const unlockedCount = titles.filter((t) => t.unlocked).length;

  return (
    <div className="min-h-screen bg-bg">
      <Header />
      <main className="max-w-2xl mx-auto px-4 py-8">

        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6"
        >
          <h1 className="text-xl font-bold text-white">Titles</h1>
          <p className="text-sm text-muted mt-1">
            {fetching ? '…' : `${unlockedCount} / ${titles.length} unlocked`}
          </p>
        </motion.div>

        {error && (
          <p className="text-sm text-danger text-center py-8">{error}</p>
        )}

        {equipError && (
          <p className="text-xs text-danger bg-danger/10 border border-danger/20 rounded-xl p-3 mb-4">
            {equipError}
          </p>
        )}

        {/* Category tabs */}
        {!fetching && !error && (
          <>
            <div className="flex gap-1.5 flex-wrap mb-6">
              {categories.map((cat) => {
                const catTitles   = titles.filter((t) => t.category === cat);
                const catUnlocked = catTitles.filter((t) => t.unlocked).length;
                const isActive    = cat === activeTab;
                return (
                  <button
                    key={cat}
                    onClick={() => setActiveTab(cat)}
                    className={`text-[11px] font-medium rounded-full px-3 py-1.5 border transition-colors ${
                      isActive
                        ? 'bg-accent/20 border-accent/50 text-accent-light'
                        : 'bg-transparent border-border text-muted hover:border-subtle hover:text-white'
                    }`}
                  >
                    {CATEGORY_LABELS[cat] ?? cat}
                    <span className="ml-1.5 opacity-60">
                      {catUnlocked}/{catTitles.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Title cards */}
            <div className="space-y-3">
              {tabTitles.map((title) => (
                <TitleCard
                  key={title.id}
                  title={title}
                  onEquip={handleEquip}
                  pending={pending === title.id}
                />
              ))}
            </div>
          </>
        )}

        {fetching && !error && (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 rounded-xl bg-surface/40 border border-border/50 animate-pulse" />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
