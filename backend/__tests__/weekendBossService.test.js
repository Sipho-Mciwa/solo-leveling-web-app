const { createFakeDb } = require('../test-helpers/fakeFirestore');

let mockFakeDb;
jest.mock('../config/firebase', () => ({
  get db() { return mockFakeDb; },
  auth: {},
}));

const { computeOverperformanceBonus, computeBossHistory } = require('../services/weekendBossService');

function boss(xpReward, minValue) {
  return { xpReward, requirements: { minValue } };
}

describe('computeOverperformanceBonus', () => {
  test('returns 0 when the submission exactly meets the minimum', () => {
    expect(computeOverperformanceBonus(boss(400, 6), 6)).toBe(0);
  });

  test('returns 0 when the submission is below the minimum', () => {
    expect(computeOverperformanceBonus(boss(400, 6), 4)).toBe(0);
  });

  test('scales linearly with how far the submission exceeds the minimum', () => {
    // 9 / 6 = 50% over minValue -> 50% of xpReward
    expect(computeOverperformanceBonus(boss(400, 6), 9)).toBe(200);
  });

  test('caps the bonus at 75% of the base reward', () => {
    // 200% over minValue would be a 200% bonus uncapped -> capped at 75%
    expect(computeOverperformanceBonus(boss(400, 6), 18)).toBe(300);
  });

  test('floors fractional XP amounts', () => {
    // 10% over minValue on a 350 reward -> 35 XP exactly, still an integer
    // use a case that doesn't divide evenly to exercise the floor
    expect(computeOverperformanceBonus(boss(350, 7), 7.5)).toBe(Math.floor(350 * (0.5 / 7)));
  });
});

function entry(weekendId, status) {
  return { weekendId, status };
}

describe('computeBossHistory', () => {
  test('excludes the current in-progress weekend', () => {
    const docs = [entry('2026-07-25', 'active'), entry('2026-07-18', 'claimed')];
    const { history } = computeBossHistory(docs, '2026-07-25', 20);
    expect(history).toEqual([entry('2026-07-18', 'claimed')]);
  });

  test('counts defeated (claimed) and missed (expired) separately', () => {
    const docs = [
      entry('2026-07-18', 'claimed'),
      entry('2026-07-11', 'expired'),
      entry('2026-07-04', 'claimed'),
    ];
    const { stats } = computeBossHistory(docs, null, 20);
    expect(stats.defeated).toBe(2);
    expect(stats.missed).toBe(1);
  });

  test('current streak counts consecutive claimed entries from the most recent', () => {
    const docs = [
      entry('2026-07-18', 'claimed'),
      entry('2026-07-11', 'claimed'),
      entry('2026-07-04', 'expired'),
      entry('2026-06-27', 'claimed'),
    ];
    const { stats } = computeBossHistory(docs, null, 20);
    expect(stats.currentStreak).toBe(2);
  });

  test('current streak is 0 when the most recent weekend was missed', () => {
    const docs = [entry('2026-07-18', 'expired'), entry('2026-07-11', 'claimed')];
    const { stats } = computeBossHistory(docs, null, 20);
    expect(stats.currentStreak).toBe(0);
  });

  test('respects the limit after excluding the current weekend', () => {
    const docs = [
      entry('2026-07-25', 'active'),
      entry('2026-07-18', 'claimed'),
      entry('2026-07-11', 'claimed'),
      entry('2026-07-04', 'claimed'),
    ];
    const { history } = computeBossHistory(docs, '2026-07-25', 2);
    expect(history).toHaveLength(2);
  });
});

describe('getWeekendBossHistory', () => {
  beforeEach(() => {
    mockFakeDb = createFakeDb();
    jest.resetModules();
  });

  test('lazily expires a past weekend boss stuck on "active" and counts it as missed', async () => {
    const { getWeekendBossHistory } = require('../services/weekendBossService');
    const userId = 'user-1';
    await mockFakeDb.collection('weekendBossChallenges').add({
      userId,
      weekendId: '2000-01-01',
      status: 'active',
      endTime: '2000-01-02T23:59:59.999Z', // long past, never submitted
      submission: null,
    });

    const { stats } = await getWeekendBossHistory(userId, 20);

    expect(stats.missed).toBe(1);
    expect(stats.defeated).toBe(0);

    const docs = (await mockFakeDb.collection('weekendBossChallenges').where('userId', '==', userId).get()).docs;
    expect(docs[0].data().status).toBe('expired');
  });

  test('leaves a claimed past weekend boss untouched', async () => {
    const { getWeekendBossHistory } = require('../services/weekendBossService');
    const userId = 'user-1';
    await mockFakeDb.collection('weekendBossChallenges').add({
      userId,
      weekendId: '2000-01-01',
      status: 'claimed',
      endTime: '2000-01-02T23:59:59.999Z',
    });

    const { stats } = await getWeekendBossHistory(userId, 20);

    expect(stats.defeated).toBe(1);
    expect(stats.missed).toBe(0);
  });
});

describe('claimWeekendReward — title XP bonus', () => {
  beforeEach(() => {
    mockFakeDb = createFakeDb();
    jest.resetModules();
  });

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
