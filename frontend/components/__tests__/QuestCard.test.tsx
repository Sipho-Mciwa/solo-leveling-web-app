import { describe, test, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import QuestCard from '../QuestCard';
import type { DailyQuest } from '@/lib/api';

const updateProgress = vi.fn();
vi.mock('@/context/QuestContext', () => ({
  useQuests: () => ({ updateProgress }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ refreshProfile: vi.fn() }),
}));

function makeQuest(overrides: Partial<DailyQuest> = {}): DailyQuest {
  return {
    id: 'dq1',
    userId: 'u1',
    questId: 'default_running',
    date: '2026-01-01',
    currentValue: 0,
    completed: false,
    title: 'Running',
    type: 'fitness',
    targetValue: 5,
    xpReward: 50,
    isCustom: false,
    ...overrides,
  };
}

describe('QuestCard', () => {
  test('shows the running quest title and km unit keyed by questId, not title', () => {
    render(<QuestCard quest={makeQuest()} />);
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.getByText('0/5 km')).toBeInTheDocument();
  });

  test('falls back to the default icon for a custom quest with an unmapped questId', () => {
    const { container } = render(
      <QuestCard quest={makeQuest({ questId: 'custom_abc123', title: 'Meditate', isCustom: true })} />
    );
    expect(screen.getByText('Meditate')).toBeInTheDocument();
    expect(screen.getByText('0/5 reps')).toBeInTheDocument();
    // Falls back to the Zap icon (lucide-react renders it with this class).
    expect(container.querySelector('.lucide-zap')).toBeInTheDocument();
  });

  test('renders reps unit for a non-running default quest', () => {
    const { container } = render(
      <QuestCard quest={makeQuest({ questId: 'default_push_ups', title: 'Push-ups' })} />
    );
    expect(screen.getByText('Push-ups')).toBeInTheDocument();
    expect(screen.getByText('0/5 reps')).toBeInTheDocument();
    expect(container.querySelector('.lucide-dumbbell')).toBeInTheDocument();
  });

  test('custom quest has no numeric input — clicking Complete marks it done at its target value', () => {
    updateProgress.mockClear();
    render(<QuestCard quest={makeQuest({ questId: 'custom_abc', isCustom: true, currentTarget: 5 })} />);
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(updateProgress).toHaveBeenCalledWith('dq1', 5);
  });

  test('rep quests render four +25 reps buttons; only the next one is enabled', () => {
    render(<QuestCard quest={makeQuest({ questId: 'default_push_ups', title: 'Push-ups', targetValue: 100, currentTarget: 100, currentValue: 25 })} />);
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+25 reps logged' })).toBeDisabled();
    const next = screen.getAllByRole('button', { name: '+25 reps' });
    expect(next).toHaveLength(3);
    expect(next[0]).toBeEnabled();
    expect(next[1]).toBeDisabled();
  });

  test('tapping a rep chunk logs cumulative progress', () => {
    updateProgress.mockClear();
    render(<QuestCard quest={makeQuest({ questId: 'default_squats', title: 'Squats', targetValue: 100, currentTarget: 100, currentValue: 50 })} />);
    fireEvent.click(screen.getAllByRole('button', { name: '+25 reps' })[0]);
    expect(updateProgress).toHaveBeenCalledWith('dq1', 75);
  });

  test('running renders two +5 km buttons and the last one logs the full 10 km', () => {
    updateProgress.mockClear();
    render(<QuestCard quest={makeQuest({ targetValue: 10, currentTarget: 10, currentValue: 5 })} />);
    expect(screen.getAllByRole('button', { name: /^\+5 km/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '+5 km' }));
    expect(updateProgress).toHaveBeenCalledWith('dq1', 10);
  });

  test('hides the buttons once the quest is completed', () => {
    render(<QuestCard quest={makeQuest({ completed: true, currentValue: 5 })} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Done ✓')).toBeInTheDocument();
  });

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
});
