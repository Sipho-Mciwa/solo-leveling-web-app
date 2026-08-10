const { createFakeDb } = require('../test-helpers/fakeFirestore');

let mockFakeDb;
jest.mock('../config/firebase', () => ({
  get db() { return mockFakeDb; },
  auth: {},
}));

beforeEach(() => {
  mockFakeDb = createFakeDb();
  jest.resetModules();
});

function daysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
}

describe('computeScaledTarget', () => {
  test('running stays at base below a 30-day streak', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 0)).toBe(5);
    expect(computeScaledTarget('default_running', 5, 29)).toBe(5);
  });

  test('running gains 1km per 30-day streak step', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 30)).toBe(6);
    expect(computeScaledTarget('default_running', 5, 59)).toBe(6);
    expect(computeScaledTarget('default_running', 5, 60)).toBe(7);
    expect(computeScaledTarget('default_running', 5, 149)).toBe(9);
  });

  test('running caps at 10km regardless of how long the streak runs', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_running', 5, 150)).toBe(10);
    expect(computeScaledTarget('default_running', 5, 200)).toBe(10);
    expect(computeScaledTarget('default_running', 5, 1000)).toBe(10);
  });

  test('reps-based quests stay at base below a 30-day streak', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_push_ups', 20, 0)).toBe(20);
    expect(computeScaledTarget('default_push_ups', 20, 29)).toBe(20);
  });

  test('reps-based quests gain 5 reps per 30-day streak step', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_sit_ups', 20, 30)).toBe(25);
    expect(computeScaledTarget('default_squats', 20, 479)).toBe(95);
  });

  test('reps-based quests cap at 100 regardless of how long the streak runs', () => {
    const { computeScaledTarget } = require('../services/difficultyService');
    expect(computeScaledTarget('default_push_ups', 20, 480)).toBe(100);
    expect(computeScaledTarget('default_push_ups', 20, 500)).toBe(100);
    expect(computeScaledTarget('default_push_ups', 20, 5000)).toBe(100);
  });
});

describe('calculatePerQuestStreaks', () => {
  test('counts consecutive completed days ending yesterday', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 3; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_push_ups', date: daysAgoStr(n), completed: true,
      });
    }
    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(3);
  });

  test('stops counting at a gap day with no doc', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(1), completed: true,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(3), completed: true,
    });

    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(1);
  });

  test('stops counting at a day logged but not completed', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const userId = 'user-1';
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(1), completed: true,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(2), completed: false,
    });
    await mockFakeDb.collection('dailyQuests').add({
      userId, questId: 'default_push_ups', date: daysAgoStr(3), completed: true,
    });

    const streaks = await calculatePerQuestStreaks(userId, ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(1);
  });

  test('defaults to 0 for a quest with no history', async () => {
    const { calculatePerQuestStreaks } = require('../services/difficultyService');
    const streaks = await calculatePerQuestStreaks('user-1', ['default_push_ups']);
    expect(streaks.default_push_ups).toBe(0);
  });
});

describe('applyDifficultyScaling', () => {
  test('never scales above base target when there is no qualifying streak', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const questDocs = [{ id: 'default_push_ups', data: () => ({ targetValue: 20 }) }];
    const result = await applyDifficultyScaling('user-1', questDocs);
    expect(result[0]).toEqual({ questId: 'default_push_ups', baseTarget: 20, currentTarget: 20 });
  });

  test('scales running up by 1km once a 30-day qualifying streak is reached', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 30; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_running', date: daysAgoStr(n), completed: true,
      });
    }
    const questDocs = [{ id: 'default_running', data: () => ({ targetValue: 5 }) }];
    const result = await applyDifficultyScaling(userId, questDocs);
    expect(result[0]).toEqual({ questId: 'default_running', baseTarget: 5, currentTarget: 6 });
  });

  test('scales reps-based quests up by 5 once a 30-day qualifying streak is reached', async () => {
    const { applyDifficultyScaling } = require('../services/difficultyService');
    const userId = 'user-1';
    for (let n = 1; n <= 30; n++) {
      await mockFakeDb.collection('dailyQuests').add({
        userId, questId: 'default_squats', date: daysAgoStr(n), completed: true,
      });
    }
    const questDocs = [{ id: 'default_squats', data: () => ({ targetValue: 20 }) }];
    const result = await applyDifficultyScaling(userId, questDocs);
    expect(result[0]).toEqual({ questId: 'default_squats', baseTarget: 20, currentTarget: 25 });
  });
});
