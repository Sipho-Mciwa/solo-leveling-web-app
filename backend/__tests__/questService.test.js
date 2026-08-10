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

describe('wereAllQuestsCompleted', () => {
  test('returns true when every quest for that day is completed', async () => {
    const { wereAllQuestsCompleted } = require('../services/questService');
    const userId = 'user-1';
    const date = '2026-08-01';
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'default_push_ups', date, completed: true });
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'default_running', date, completed: true });

    await expect(wereAllQuestsCompleted(userId, date)).resolves.toBe(true);
  });

  test('returns false when at least one quest for that day is incomplete', async () => {
    const { wereAllQuestsCompleted } = require('../services/questService');
    const userId = 'user-1';
    const date = '2026-08-01';
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'default_push_ups', date, completed: true });
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'default_running', date, completed: false });

    await expect(wereAllQuestsCompleted(userId, date)).resolves.toBe(false);
  });

  test('returns true when a custom quest is included and all (default + custom) are completed', async () => {
    const { wereAllQuestsCompleted } = require('../services/questService');
    const userId = 'user-1';
    const date = '2026-08-01';
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'default_push_ups', date, completed: true });
    await mockFakeDb.collection('dailyQuests').add({ userId, questId: 'custom-abc', date, completed: true });

    await expect(wereAllQuestsCompleted(userId, date)).resolves.toBe(true);
  });

  test('returns false when there are no dailyQuests docs at all for that date', async () => {
    const { wereAllQuestsCompleted } = require('../services/questService');
    await expect(wereAllQuestsCompleted('user-1', '2026-08-01')).resolves.toBe(false);
  });
});

describe('updateQuestProgress — title XP bonus', () => {
  test('applies the running title bonus when a running title is equipped and the quest is the running quest', async () => {
    const { updateQuestProgress } = require('../services/questService');
    const userId = 'user-2';
    const date = '2026-08-01';

    await mockFakeDb.collection('quests').doc('default_running').set({
      title: 'Running', type: 'fitness', targetValue: 5, xpReward: 50, isCustom: false,
    });
    const dqRef = await mockFakeDb.collection('dailyQuests').add({
      userId, date, questId: 'default_running', currentValue: 0, currentTarget: 5, completed: false,
    });
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, activeTitle: 'runner_iii', titles: ['runner_i', 'runner_ii', 'runner_iii'],
    });

    const result = await updateQuestProgress(dqRef.id, userId, 5);

    expect(result.xp.xpGained).toBe(53); // Math.floor(50 * 1.06)
  });

  test('does not apply the running title bonus to a non-running fitness quest', async () => {
    const { updateQuestProgress } = require('../services/questService');
    const userId = 'user-3';
    const date = '2026-08-01';

    await mockFakeDb.collection('quests').doc('default_push_ups').set({
      title: 'Push-ups', type: 'fitness', targetValue: 20, xpReward: 30, isCustom: false,
    });
    const dqRef = await mockFakeDb.collection('dailyQuests').add({
      userId, date, questId: 'default_push_ups', currentValue: 0, currentTarget: 20, completed: false,
    });
    await mockFakeDb.collection('users').doc(userId).set({
      xp: 0, level: 1, activeTitle: 'runner_iii', titles: ['runner_i', 'runner_ii', 'runner_iii'],
    });

    const result = await updateQuestProgress(dqRef.id, userId, 20);

    expect(result.xp.xpGained).toBe(30);
  });
});
