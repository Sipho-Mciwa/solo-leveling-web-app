import { auth } from './firebase';

const BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// Users
export function fetchUserProfile(email?: string) {
  const qs = email ? `?email=${encodeURIComponent(email)}` : '';
  return apiFetch<UserProfile>(`/api/users/me${qs}`);
}

// Quests
export function fetchTodayQuests() {
  return apiFetch<DailyQuest[]>('/api/quests/today');
}

export function generateDailyQuests() {
  return apiFetch<{ generated: boolean; message: string }>('/api/quests/generate', {
    method: 'POST',
  });
}

export function updateQuestProgress(questId: string, currentValue: number) {
  return apiFetch<QuestUpdateResult>(`/api/quests/${questId}`, {
    method: 'PATCH',
    body: JSON.stringify({ currentValue }),
  });
}

export function fetchQuestHistory(month: string) {
  return apiFetch<QuestHistoryResponse>(`/api/quests/history?month=${month}`);
}

// Rank
export function fetchRank() {
  return apiFetch<RankData>('/api/rank');
}
export function setActiveTitle(title: string) {
  return apiFetch<{ activeTitle: string }>('/api/rank/title', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
}
export function fetchRankProgress() {
  return apiFetch<RankProgress>('/api/rank/progress');
}
export function fetchTitleProgress() {
  return apiFetch<TitleProgressResponse>('/api/rank/titles/progress');
}

// Penalty
export function generatePenalty() {
  return apiFetch<{ generated: boolean; penalty?: PenaltyQuest }>('/api/penalty/generate', { method: 'POST' });
}
export function fetchActivePenalty() {
  return apiFetch<{ penalty: PenaltyQuest | null }>('/api/penalty/active');
}
export function updatePenaltyProgress(penaltyId: string, currentValue: number) {
  return apiFetch<{ completed: boolean; currentValue: number }>(
    `/api/penalty/${penaltyId}`,
    { method: 'PATCH', body: JSON.stringify({ currentValue }) }
  );
}

// Challenges
export function fetchTodayChallenges() {
  return apiFetch<DailyChallengesDoc | null>('/api/challenges/today');
}

export function generateDailyChallenges() {
  return apiFetch<{ generated: boolean; message: string }>('/api/challenges/generate', {
    method: 'POST',
  });
}

export function completeChallenge(docId: string, challengeKey: string) {
  return apiFetch<ChallengeCompleteResult>(`/api/challenges/${docId}/complete`, {
    method: 'PATCH',
    body: JSON.stringify({ challengeKey }),
  });
}

export function fetchChallengeHistory(month: string) {
  return apiFetch<ChallengeHistoryResponse>(`/api/challenges/history?month=${month}`);
}

// Stats
export function fetchStats() {
  return apiFetch<HunterStats>('/api/stats');
}

export function fetchHunterRecords() {
  return apiFetch<HunterRecords>('/api/stats/records');
}

// Hunter character-sheet fields — see lib/hunterDetails.ts for the
// placeholder fallback shown until these are set.
export function updateHunterDetails(details: Partial<UserProfile>) {
  return apiFetch<UserProfile>('/api/users/me/details', {
    method: 'PATCH',
    body: JSON.stringify(details),
  });
}

// Weekend Boss
export function generateWeekendBoss() {
  return apiFetch<{ generated: boolean; reason?: string; boss?: WeekendBoss }>(
    '/api/boss/weekend/generate',
    { method: 'POST' }
  );
}

export function fetchWeekendBoss() {
  return apiFetch<{ boss: WeekendBoss | null }>('/api/boss/weekend/current');
}

export function fetchWeekendBossHistory() {
  return apiFetch<WeekendBossHistoryResponse>('/api/boss/weekend/history');
}

export function completeWeekendBoss(bossId: string, value: number, notes: string) {
  return apiFetch<WeekendBossCompleteResult>(`/api/boss/weekend/${bossId}/complete`, {
    method: 'POST',
    body: JSON.stringify({ value, notes }),
  });
}

export function claimWeekendBossReward(bossId: string) {
  return apiFetch<WeekendBossClaimResult>(`/api/boss/weekend/${bossId}/claim`, {
    method: 'POST',
  });
}

// AI Coach
export function fetchAIInsight() {
  return apiFetch<{ insight: string }>('/api/ai/insight', { method: 'POST' });
}

export function fetchAIChallenges() {
  return apiFetch<{ challenges: AISuggestion[] }>('/api/ai/challenges', { method: 'POST' });
}

export function acceptAISuggestion(index: number) {
  return apiFetch<{ status: AISuggestion['status'] }>(`/api/ai/challenges/${index}/accept`, {
    method: 'PATCH',
  });
}

export function completeAISuggestion(index: number) {
  return apiFetch<{ completed?: boolean; alreadyCompleted?: boolean; xp?: XPResult }>(
    `/api/ai/challenges/${index}/complete`,
    { method: 'PATCH' }
  );
}

export function generateSubtasks(index: number) {
  return apiFetch<{ subtasks: NonNullable<AISuggestion['subtasks']> }>(`/api/ai/challenges/${index}/subtasks`, {
    method: 'POST',
  });
}

export function toggleSubtask(index: number, subIndex: number) {
  return apiFetch<{ subtasks: NonNullable<AISuggestion['subtasks']>; completed: boolean; xp?: XPResult }>(
    `/api/ai/challenges/${index}/subtasks/${subIndex}/toggle`,
    { method: 'PATCH' }
  );
}

// AI System Events
export function fetchSystemEvents() {
  return apiFetch<SystemEventsResponse>('/api/ai/events');
}

export function markSystemEventsSeen() {
  return apiFetch<{ ok: boolean }>('/api/ai/events/seen', { method: 'PATCH' });
}

export function triggerNarrativeEvent(eventType: string, payload?: Record<string, unknown>) {
  return apiFetch<{ event: SystemEvent }>('/api/ai/narrative', {
    method: 'POST',
    body: JSON.stringify({ eventType, payload }),
  });
}

// Analytics
export function fetchAnalyticsOverview() {
  return apiFetch<AnalyticsOverview>('/api/analytics/overview');
}

export function fetchAnalyticsQuests() {
  return apiFetch<{ quests: QuestStat[] }>('/api/analytics/quests');
}

export function fetchAnalyticsHeatmap() {
  return apiFetch<{ data: HeatmapEntry[] }>('/api/analytics/heatmap');
}

// Types
export type Rank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

export interface UserProfile {
  id: string;
  email: string;
  xp: number;
  level: number;
  streakCount: number;
  lastActiveDate: string | null;
  rank: Rank;
  titles: string[];
  activeTitle: string | null;
  // Hunter character-sheet fields — see lib/hunterDetails.ts for the
  // placeholder values shown for whichever of these aren't set yet.
  firstName?: string;
  lastName?: string;
  height?: string;
  /** YYYY-MM-DD — age is derived from this, not stored directly. */
  dateOfBirth?: string;
  weight?: string;
  sex?: string;
  jobClass?: string;
  hunterId?: string;
}

export interface DailyQuest {
  id: string;
  userId: string;
  questId: string;
  date: string;
  currentValue: number;
  completed: boolean;
  title: string;
  type: 'fitness' | 'habit';
  targetValue: number;   // base from quest template
  xpReward: number;
  isCustom: boolean;
  // Difficulty scaling (present on quests generated after the system was added)
  baseTarget?: number;
  currentTarget?: number;
  difficultyMultiplier?: number;
}

export interface QuestUpdateResult {
  completed: boolean;
  currentValue: number;
  alreadyCompleted?: boolean;
  xp?: { xp: number; level: number };
  streak?: { streakCount: number };
  bonusXp?: number;
}

export interface QuestDayEntry {
  completed: boolean;
  currentValue: number;
}

// Shared shape consumed by DashboardTable/HistoryChart — both quest rows
// (numeric progress) and challenge rows (boolean-only) render through this,
// so `currentValue` is optional rather than every challenge row faking a `0`.
export interface HistoryDayEntry {
  completed: boolean;
  currentValue?: number;
}

export interface HistoryRow {
  questId: string;
  title: string;
  history: Record<string, HistoryDayEntry>; // key = "YYYY-MM-DD"
}

export interface QuestHistoryRow {
  questId: string;
  title: string;
  history: Record<string, QuestDayEntry>; // key = "YYYY-MM-DD"
}

export interface QuestHistoryResponse {
  quests: QuestHistoryRow[];
}

export interface DailyRate {
  date: string;
  rate: number | null; // null = no quests generated that day
}

export interface WeeklyAverage {
  week: string;
  rate: number; // 0–100
}

export interface Insight {
  type: 'success' | 'warning' | 'info';
  title: string;
  text: string;
}

export interface AnalyticsOverview {
  activeDays: number;
  overallCompletionRate: number; // 0–100
  dailyRates: DailyRate[];
  weeklyAverages: WeeklyAverage[];
  insights: Insight[];
}

export interface QuestStat {
  questId: string;
  title: string;
  completionRate: number; // 0–100
  completedDays: number;
  totalDays: number;
}

export interface HeatmapEntry {
  date: string;
  total: number;
  completed: number;
}

// ─── Progression types ────────────────────────────────────────────────────────

export interface RankData {
  rank: Rank;
  titles: string[];
  activeTitle: string | null;
}

export interface RankCriterion {
  label: string;
  current: number;
  target: number;
  met: boolean;
  type: 'level' | 'streak' | 'stat';
}

export interface RankProgress {
  currentRank: Rank;
  nextRank: Rank | null;
  criteria: RankCriterion[];
  metCount: number;
  totalCount: number;
  canPromote: boolean;
}

export interface TitleDefinition {
  id: string;
  name: string;
  category: string;
  tier: number | 'rare';
  description: string;
  unlocked: boolean;
  active: boolean;
  progress: { current: number; target: number } | null;
}

export const TIER_XP_BONUS: Record<number | 'rare', number> = { 1: 0.02, 2: 0.04, 3: 0.06, 4: 0.08, 5: 0.10, rare: 0.12 };

export interface TitleProgressResponse {
  titles: TitleDefinition[];
  categories: string[];
}

export interface WeekendBossRequirement {
  type: 'run' | 'reps';
  label: string;
  minValue: number;
  unit: string;
}

export interface WeekendBossSubmission {
  value: number;
  notes: string;
  submittedAt: string;
}

export type WeekendBossStatus = 'active' | 'completed' | 'claimed' | 'expired';

export interface WeekendBoss {
  id: string;
  userId: string;
  weekendId: string;
  title: string;
  description: string;
  flavourText: string;
  requirements: WeekendBossRequirement;
  xpReward: number;
  startTime: string;
  endTime: string;
  status: WeekendBossStatus;
  submission: WeekendBossSubmission | null;
  claimedAt: string | null;
  bonusXp?: number;
}

export interface WeekendBossCompleteResult {
  success: boolean;
  message: string;
  xpReward?: number;
  bonusXp?: number;
}

export interface WeekendBossClaimResult {
  claimed: boolean;
  message?: string;
  xp?: XPResult;
  bonusXp?: number;
}

export interface WeekendBossStats {
  defeated: number;
  missed: number;
  currentStreak: number;
}

export interface WeekendBossHistoryResponse {
  history: WeekendBoss[];
  stats: WeekendBossStats;
}

export interface DailyChallenge {
  key: string;
  title: string;
  xpReward: number;
  completed: boolean;
}

export interface DailyChallengesDoc {
  id: string;
  userId: string;
  date: string;
  challenges: DailyChallenge[];
  bonusAwarded: boolean;
}

export interface ChallengeHistoryEntry {
  completed: boolean;
}

export interface ChallengeHistoryRow {
  key: string;
  title: string;
  history: Record<string, ChallengeHistoryEntry>; // key = "YYYY-MM-DD"
}

export interface ChallengeHistoryResponse {
  challenges: ChallengeHistoryRow[];
}

export interface ChallengeCompleteResult {
  completed?: boolean;
  alreadyCompleted?: boolean;
  xp?: { xp: number; level: number };
  bonusAwarded: boolean;
  bonusXp?: { xp: number; level: number };
  allComplete: boolean;
}

export interface StatDelta {
  PHY:        number; // last-7 minus prev-7 (positive = improving)
  SPD:        number;
  STAMINA:    number;
  DISCIPLINE: number;
  INTELLECT:  number;
}

export interface HunterStats {
  PHY:        number; // 0–100, full 14-day window
  SPD:        number;
  STAMINA:    number;
  DISCIPLINE: number;
  INTELLECT:  number;
  delta:      StatDelta;
}

export interface HunterRecord {
  value: number;
  date: string;
}

export interface HunterRecords {
  longestStreak: number | null;
  mostRepsInADay: HunterRecord | null;
  longestRun: HunterRecord | null;
}

export interface XPResult {
  xp: number;
  level: number;
  xpGained: number;
  leveledUp: boolean;
  previousLevel: number;
}

export interface AISuggestion {
  title: string;
  description: string;
  xpReward: number;
  status: 'suggested' | 'accepted' | 'completed';
  subtasks?: { title: string; completed: boolean }[];
}

export type SystemEventType = 'system' | 'warning' | 'alert' | 'narrative' | 'special';
export type SystemEventIcon = 'system' | 'warning' | 'trophy' | 'boss' | 'star' | 'xp';
export type SystemEventPriority = 'low' | 'medium' | 'high' | 'critical';

export interface SystemEvent {
  id: string;
  type: SystemEventType;
  icon: SystemEventIcon;
  title: string;
  message: string;
  priority: SystemEventPriority;
  seen: boolean;
  tag?: string;
  timestamp: string;
}

export interface SystemEventsResponse {
  events: SystemEvent[];
  unseenCount: number;
}

export interface PenaltyQuest {
  id: string;
  userId: string;
  date: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  xpPenalty: number;
  completed: boolean;
  expired: boolean;
}
