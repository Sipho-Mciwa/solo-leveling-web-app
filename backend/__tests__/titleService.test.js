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
