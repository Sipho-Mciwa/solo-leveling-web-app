import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TitleCard } from '../TitleCard';
import type { TitleDefinition } from '@/lib/api';

// TitleCard imports TIER_XP_BONUS from '@/lib/api', which in turn imports
// '@/lib/firebase'. Stub it out so the module graph loads without real
// Firebase env config (unavailable under vitest).
vi.mock('@/lib/firebase', () => ({ auth: {} }));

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
