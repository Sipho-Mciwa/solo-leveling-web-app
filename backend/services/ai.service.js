const { db } = require('../config/firebase');
const { getMemory } = require('./aiMemory.service');
const { VOICE_INSTRUCTION, FALLBACKS, buildMemoryBlock } = require('./systemVoice');
const { logger } = require('../utils/logger');

// ─── Defaults ─────────────────────────────────────────────────────────────────

const DEFAULT_INSIGHT = FALLBACKS.insight;

// ─── Cache (one document per user, refreshed daily) ───────────────────────────

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

async function getCachedAI(userId) {
  try {
    const snap = await db.collection('aiCache').doc(userId).get();
    if (snap.exists) {
      const data = snap.data();
      if (data.date === todayStr()) return data;
    }
  } catch (e) {
    logger.error({ err: e }, '[AI] Cache read error');
  }
  return null;
}

async function setCachedAI(userId, insight) {
  try {
    await db.collection('aiCache').doc(userId).set({
      date: todayStr(),
      insight,
    });
  } catch (e) {
    logger.error({ err: e }, '[AI] Cache write error');
  }
}

// ─── User context ─────────────────────────────────────────────────────────────

async function getUserContext(userId) {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const startDate = sevenDaysAgo.toISOString().split('T')[0];

  const [userSnap, questSnap, memory] = await Promise.all([
    db.collection('users').doc(userId).get(),
    db.collection('dailyQuests')
      .where('userId', '==', userId)
      .where('date', '>=', startDate)
      .where('date', '<=', todayStr())
      .get(),
    getMemory(userId).catch(() => null),
  ]);

  const user = userSnap.exists ? userSnap.data() : {};
  const quests = questSnap.docs.map((d) => d.data());
  const completed = quests.filter((q) => q.completed).length;
  const completionRate = quests.length > 0 ? Math.round((completed / quests.length) * 100) : 0;

  return {
    rank: user.rank || 'E',
    level: user.level || 1,
    streak: user.streakCount || 0,
    completionRate,
    completedQuests: completed,
    totalQuests: quests.length,
    missedQuests: quests.length - completed,
    memory,
  };
}

// ─── Gemini ───────────────────────────────────────────────────────────────────

async function callGemini(prompt) {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

// ─── Groq ─────────────────────────────────────────────────────────────────────

async function callGroq(prompt) {
  const Groq = require('groq-sdk');
  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 200,
    temperature: 0.7,
  });
  return completion.choices[0].message.content.trim();
}

// ─── Fallback chain ───────────────────────────────────────────────────────────

async function callAI(prompt, fallback) {
  if (process.env.GEMINI_API_KEY) {
    try {
      return await callGemini(prompt);
    } catch (e) {
      logger.error({ err: e }, '[AI] Gemini failed');
    }
  }
  if (process.env.GROQ_API_KEY) {
    try {
      return await callGroq(prompt);
    } catch (e) {
      logger.error({ err: e }, '[AI] Groq failed');
    }
  }
  logger.warn('[AI] All providers failed — using default response');
  return fallback;
}

// ─── Prompts ──────────────────────────────────────────────────────────────────

function buildInsightPrompt(ctx) {
  return `${VOICE_INSTRUCTION}

Hunter data:
- Rank: ${ctx.rank}, Level: ${ctx.level}
- Active streak: ${ctx.streak} days
- 7-day completion: ${ctx.completionRate}% (${ctx.completedQuests}/${ctx.totalQuests} quests)
- Missed this week: ${ctx.missedQuests} quests${buildMemoryBlock(ctx.memory)}

Generate one performance assessment. Maximum 2 sentences. Reference specific numbers. Identify the primary deviation from required output, or confirm acceptable status if output is sufficient.`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

async function generateInsight(userId) {
  const cached = await getCachedAI(userId);
  if (cached?.insight) return cached.insight;

  const ctx = await getUserContext(userId);
  const prompt = buildInsightPrompt(ctx);
  const insight = await callAI(prompt, DEFAULT_INSIGHT);

  await setCachedAI(userId, insight);

  return insight;
}

module.exports = { generateInsight };
