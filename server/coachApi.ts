import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import express, { type Request, type Response } from 'express';

const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_PLAN_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
]);

const MAX_MESSAGE_LEN = 1200;
const MAX_HISTORY_MESSAGES = 8; // 4 user/assistant pairs — prevents token bloat & repeated quota burn
const MAX_ABILITY_LEN = 400;
const MAX_GOAL_NOTE_LEN = 300;
const MAX_INJURY_LEN = 400;
const MAX_FEEDBACK_NOTE_LEN = 400;

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const AUTH_WINDOW_LIMIT = 30;
const GUEST_WINDOW_LIMIT = 12;
const AUTH_DAILY_LIMIT = 120;
const GUEST_DAILY_LIMIT = 30;

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const RUNTIME_IP_SALT = crypto.randomBytes(16).toString('hex');

const VALID_DAYS = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const VALID_PERIODS = new Set(['daily', 'weekly', 'monthly']);
const VALID_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const VALID_GOALS = new Set(['1km', '2km', '5km', '10km', 'general']);
const VALID_WORKOUT_KINDS = new Set([
  'easy',
  'intervals',
  'tempo',
  'speed',
  'long',
  'recovery',
  'assessment',
  'rest',
]);

const VALID_WORKOUT_FORMATS = new Set([
  'continuous',
  'run_walk',
  'distance_intervals',
  'time_rounds',
  'tempo',
  'speed',
  'easy_aerobic',
  'recovery',
  'assessment',
  'rest',
]);

const VALID_PROGRESSION_DECISIONS = new Set([
  'establish_baseline',
  'progress',
  'maintain',
  'reduce',
]);

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  ur: 'Urdu (اردو script)',
  'ur-Latn': 'Roman Urdu (natural Pakistani/Indian Urdu written in Latin script)',
  hi: 'Hindi (हिन्दी script)',
  ar: 'Arabic (العربية script)',
};

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function getCoachModel(purpose: 'chat' | 'plan' = 'chat'): string {
  const envKey =
    purpose === 'plan'
      ? (process.env.GEMINI_COACH_PLAN_MODEL || process.env.GEMINI_COACH_MODEL || '').trim()
      : (process.env.GEMINI_COACH_MODEL || '').trim();
  if (envKey && ALLOWED_MODELS.has(envKey)) {
    return envKey;
  }
  return purpose === 'plan' ? DEFAULT_PLAN_MODEL : DEFAULT_CHAT_MODEL;
}

function getThinkingLevelForModel(
  model: string,
  desired: 'minimal' | 'low' | 'medium'
): 'minimal' | 'low' | 'medium' {
  // gemini-4-hydrogen rejects 'minimal' with HTTP 400
  if (model === 'gemini-4-hydrogen' && desired === 'minimal') return 'low';
  return desired;
}

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

// Reuse one GoogleGenAI client per API key instead of constructing on every request.
let cachedClientKey = '';
let cachedClientInstance: GoogleGenAI | null = null;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedClientInstance && cachedClientKey === apiKey) {
    return cachedClientInstance;
  }
  cachedClientKey = apiKey;
  cachedClientInstance = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedClientInstance;
}

// Per-model quota/rate-limit cooldown tracker (avoids burning failed calls against an exhausted model).
const modelCooldownUntilMs = new Map<string, number>();
// Per-caller in-flight guard (prevents duplicate simultaneous AI requests from the same user/tab).
const activeCallers = new Set<string>();

function parseRetryAfterSec(rawMsg: string): number | null {
  // Matches e.g. "Please retry in 22h14s", "Please retry in 1h2m3s", "Please retry in 18.4s"
  const complexMatch = rawMsg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (complexMatch && (complexMatch[1] || complexMatch[2] || complexMatch[3])) {
    const h = Number(complexMatch[1] || 0);
    const m = Number(complexMatch[2] || 0);
    const s = Number(complexMatch[3] || 0);
    const total = Math.ceil(h * 3600 + m * 60 + s);
    if (total > 0) return Math.min(86400, total);
  }
  const simpleMatch = rawMsg.match(/retry[- ]after[:\s]+(\d+)/i);
  if (simpleMatch) {
    const val = Number(simpleMatch[1]);
    if (Number.isFinite(val) && val > 0) return Math.min(86400, Math.ceil(val));
  }
  return null;
}

function isQuotaOrRateLimitError(err: unknown): {
  is429: boolean;
  isDailyQuota: boolean;
  retryAfterSec: number | null;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const is429 =
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit exceeded') ||
    lower.includes('quota');
  if (!is429) {
    return { is429: false, isDailyQuota: false, retryAfterSec: null };
  }
  const isDailyQuota =
    lower.includes('per day') ||
    lower.includes('daily') ||
    lower.includes('free tier') ||
    lower.includes('billing') ||
    (parseRetryAfterSec(raw) ?? 0) >= 600;
  return {
    is429: true,
    isDailyQuota,
    retryAfterSec: parseRetryAfterSec(raw),
  };
}

function getCandidateModels(purpose: 'chat' | 'plan'): string[] {
  const primary = getCoachModel(purpose);
  const ordered = [primary, 'gemini-3.5-flash-lite', 'gemini-helium'];
  const unique = Array.from(new Set(ordered.filter((m) => ALLOWED_MODELS.has(m))));
  const now = Date.now();
  const available = unique.filter((m) => (modelCooldownUntilMs.get(m) ?? 0) <= now);
  return available.length > 0 ? available : [unique[0]];
}

function markModelCooldown(model: string, err: unknown): void {
  const info = isQuotaOrRateLimitError(err);
  if (!info.is429) return;
  const fallbackSec = info.isDailyQuota ? 30 * 60 : 60;
  const coolSec = Math.min(2 * 3600, Math.max(15, info.retryAfterSec ?? fallbackSec));
  modelCooldownUntilMs.set(model, Date.now() + coolSec * 1000);
}

function formatRetryWait(sec: number | null): string {
  if (!sec || sec <= 0) return 'shortly';
  if (sec >= 3600) return `in about ${Math.ceil(sec / 3600)}h`;
  if (sec >= 60) return `in about ${Math.ceil(sec / 60)} min`;
  return `in ${sec}s`;
}

function stripControlChars(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

// =============================================================================
// Firebase Auth ID Token Verification (RS256 via Google's public X.509 certs)
// =============================================================================

let cachedCerts: Record<string, string> = {};
let certsExpiresAtMs = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAtMs && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Unable to fetch authentication certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 300;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAtMs = now + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64Url(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

interface VerifiedCaller {
  authenticated: boolean;
  uid: string | null;
  rateKey: string;
}

async function resolveCaller(req: Request): Promise<VerifiedCaller> {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token || !FIREBASE_PROJECT_ID) {
      throw Object.assign(new Error('Invalid authentication token.'), { status: 401 });
    }
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw Object.assign(new Error('Malformed authentication token.'), { status: 401 });
    }
    const [headerB64, payloadB64, sigB64] = parts;
    let header: { alg?: string; kid?: string };
    let payload: {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
    };
    try {
      header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
      payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));
    } catch {
      throw Object.assign(new Error('Invalid authentication token format.'), { status: 401 });
    }

    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      throw Object.assign(new Error('Unsupported authentication token.'), { status: 401 });
    }

    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) {
      throw Object.assign(new Error('Unknown token signing key.'), { status: 401 });
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigValid = verifier.verify(cert, decodeBase64Url(sigB64));
    if (!sigValid) {
      throw Object.assign(new Error('Token signature verification failed.'), { status: 401 });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== expectedIss ||
      typeof payload.sub !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub) ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 120
    ) {
      throw Object.assign(new Error('Authentication token expired or invalid.'), { status: 401 });
    }

    return {
      authenticated: true,
      uid: payload.sub,
      rateKey: `u:${payload.sub}`,
    };
  }

  const ipRaw = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
  const ipHash = crypto
    .createHash('sha256')
    .update(`${RUNTIME_IP_SALT}:${ipRaw}`)
    .digest('hex')
    .slice(0, 24);
  return {
    authenticated: false,
    uid: null,
    rateKey: `g:${ipHash}`,
  };
}

// =============================================================================
// Sliding-window + Daily Rate Limiter
// =============================================================================

interface RateBucket {
  timestamps: number[];
  dayKey: string;
  dayCount: number;
}

const rateBuckets = new Map<string, RateBucket>();

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkRateLimit(caller: VerifiedCaller): {
  allowed: boolean;
  retryAfterSec?: number;
  reason?: string;
} {
  const now = Date.now();
  const dayKey = getUtcDayKey();
  const windowLimit = caller.authenticated ? AUTH_WINDOW_LIMIT : GUEST_WINDOW_LIMIT;
  const dailyLimit = caller.authenticated ? AUTH_DAILY_LIMIT : GUEST_DAILY_LIMIT;

  let bucket = rateBuckets.get(caller.rateKey);
  if (!bucket || bucket.dayKey !== dayKey) {
    bucket = { timestamps: [], dayKey, dayCount: 0 };
  }

  const cutoff = now - RATE_WINDOW_MS;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.dayCount >= dailyLimit) {
    rateBuckets.set(caller.rateKey, bucket);
    return {
      allowed: false,
      retryAfterSec: 3600,
      reason: caller.authenticated
        ? 'Daily AI Coach limit reached. Please try again tomorrow.'
        : 'Daily guest AI Coach limit reached. Sign in on Profile for higher limits or try again tomorrow.',
    };
  }

  if (bucket.timestamps.length >= windowLimit) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(5, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    rateBuckets.set(caller.rateKey, bucket);
    return {
      allowed: false,
      retryAfterSec,
      reason: `Too many requests. Please wait ${retryAfterSec}s before sending another message.`,
    };
  }

  bucket.timestamps.push(now);
  bucket.dayCount += 1;
  rateBuckets.set(caller.rateKey, bucket);

  // Prevent unbounded memory growth
  if (rateBuckets.size > 2000) {
    for (const [key, val] of rateBuckets) {
      if (val.dayKey !== dayKey) rateBuckets.delete(key);
    }
  }
  return { allowed: true };
}

// =============================================================================
// Privacy-Safe Context Sanitizer
// =============================================================================

interface SanitizedRunContext {
  totalRuns: number;
  totalDistanceKm: number;
  totalDurationSec: number;
  avgPaceSecPerKm: number | null;
  longestRunKm: number | null;
  currentStreakDays: number;
  maxStreakDays: number;
  rankTier: string;
  runsLast7Days: number;
  distanceLast7DaysKm: number;
  runsLast30Days: number;
  distanceLast30DaysKm: number;
  personalBests: {
    best1kmSec: number | null;
    best2kmSec: number | null;
    best5kmSec: number | null;
    longestRunKm: number | null;
  };
  profileMetrics: {
    age: number | null;
    weightKg: number | null;
    heightCm: number | null;
    gender: string;
  };
  recentRuns: Array<{
    dateIso: string;
    title: string;
    distanceKm: number;
    durationSec: number;
    avgPaceSecPerKm: number | null;
    mode: string;
    goalCompleted: boolean;
  }>;
  trends?: {
    currentWeekDistanceKm: number;
    previousWeekDistanceKm: number;
    weekDeltaKm: number;
    paceTrendDirection: string;
    paceTrendDeltaSecPerKm: number | null;
    activeDaysLast30: number;
    fastestKmSplitSec: number | null;
  } | null;
}

function finiteOrNull(val: unknown, min: number, max: number): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

function sanitizeRunContext(raw: unknown): SanitizedRunContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.dataSource !== 'recorded_exactrun') return null;

  const pbs =
    obj.personalBests && typeof obj.personalBests === 'object'
      ? (obj.personalBests as Record<string, unknown>)
      : {};
  const pm =
    obj.profileMetrics && typeof obj.profileMetrics === 'object'
      ? (obj.profileMetrics as Record<string, unknown>)
      : {};
  const rawRecent = Array.isArray(obj.recentRuns) ? obj.recentRuns.slice(0, 10) : [];

  return {
    totalRuns: finiteOrNull(obj.totalRuns, 0, 100000) ?? 0,
    totalDistanceKm: Number((finiteOrNull(obj.totalDistanceKm, 0, 500000) ?? 0).toFixed(2)),
    totalDurationSec: Math.round(finiteOrNull(obj.totalDurationSec, 0, 100000000) ?? 0),
    avgPaceSecPerKm: finiteOrNull(obj.avgPaceSecPerKm, 90, 3600),
    longestRunKm: finiteOrNull(obj.longestRunKm, 0, 500),
    currentStreakDays: Math.round(finiteOrNull(obj.currentStreakDays, 0, 3650) ?? 0),
    maxStreakDays: Math.round(finiteOrNull(obj.maxStreakDays, 0, 3650) ?? 0),
    rankTier: typeof obj.rankTier === 'string' ? stripControlChars(obj.rankTier, 24) : 'Bronze 1',
    runsLast7Days: Math.round(finiteOrNull(obj.runsLast7Days, 0, 100) ?? 0),
    distanceLast7DaysKm: Number((finiteOrNull(obj.distanceLast7DaysKm, 0, 1000) ?? 0).toFixed(2)),
    runsLast30Days: Math.round(finiteOrNull(obj.runsLast30Days, 0, 500) ?? 0),
    distanceLast30DaysKm: Number((finiteOrNull(obj.distanceLast30DaysKm, 0, 3000) ?? 0).toFixed(2)),
    personalBests: {
      best1kmSec: finiteOrNull(pbs.best1kmSec, 90, 3600),
      best2kmSec: finiteOrNull(pbs.best2kmSec, 180, 7200),
      best5kmSec: finiteOrNull(pbs.best5kmSec, 450, 18000),
      longestRunKm: finiteOrNull(pbs.longestRunKm, 0, 500),
    },
    profileMetrics: {
      age: finiteOrNull(pm.age, 10, 120),
      weightKg: finiteOrNull(pm.weightKg, 20, 350),
      heightCm: finiteOrNull(pm.heightCm, 80, 260),
      gender:
        pm.gender === 'female' || pm.gender === 'male' || pm.gender === 'other'
          ? pm.gender
          : 'unspecified',
    },
    recentRuns: rawRecent
      .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
      .map((r) => ({
        dateIso: typeof r.dateIso === 'string' ? stripControlChars(r.dateIso, 40) : '',
        title: typeof r.title === 'string' ? stripControlChars(r.title, 60) : 'Run',
        distanceKm: Number((finiteOrNull(r.distanceKm, 0, 500) ?? 0).toFixed(2)),
        durationSec: Math.round(finiteOrNull(r.durationSec, 0, 86400) ?? 0),
        avgPaceSecPerKm: finiteOrNull(r.avgPaceSecPerKm, 90, 3600),
        mode: typeof r.mode === 'string' ? stripControlChars(r.mode, 24) : 'free',
        goalCompleted: Boolean(r.goalCompleted),
      })),
    trends:
      obj.trends && typeof obj.trends === 'object'
        ? (() => {
            const tr = obj.trends as Record<string, unknown>;
            const allowedDir =
              tr.paceTrendDirection === 'improving' ||
              tr.paceTrendDirection === 'steady' ||
              tr.paceTrendDirection === 'slower'
                ? tr.paceTrendDirection
                : 'insufficient_data';
            return {
              currentWeekDistanceKm: Number((finiteOrNull(tr.currentWeekDistanceKm, 0, 1000) ?? 0).toFixed(2)),
              previousWeekDistanceKm: Number((finiteOrNull(tr.previousWeekDistanceKm, 0, 1000) ?? 0).toFixed(2)),
              weekDeltaKm: Number((finiteOrNull(tr.weekDeltaKm, -1000, 1000) ?? 0).toFixed(2)),
              paceTrendDirection: allowedDir,
              paceTrendDeltaSecPerKm: finiteOrNull(tr.paceTrendDeltaSecPerKm, -1200, 1200),
              activeDaysLast30: Math.round(finiteOrNull(tr.activeDaysLast30, 0, 31) ?? 0),
              fastestKmSplitSec: finiteOrNull(tr.fastestKmSplitSec, 90, 2400),
            };
          })()
        : null,
  };
}

function formatPaceCompact(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return 'N/A';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}/km`;
}

function formatContextForPrompt(ctx: SanitizedRunContext | null, maxRecent = 5): string {
  if (!ctx) {
    return 'EXACTRUN DATA: Not shared. Do NOT invent run stats.';
  }
  const pbLines = [
    `1km:${formatPaceCompact(ctx.personalBests.best1kmSec)}`,
    `2km:${ctx.personalBests.best2kmSec ? `${Math.floor(ctx.personalBests.best2kmSec / 60)}:${String(Math.round(ctx.personalBests.best2kmSec % 60)).padStart(2, '0')}` : 'N/A'}`,
    `5km:${ctx.personalBests.best5kmSec ? `${Math.floor(ctx.personalBests.best5kmSec / 60)}:${String(Math.round(ctx.personalBests.best5kmSec % 60)).padStart(2, '0')}` : 'N/A'}`,
    `Longest:${ctx.personalBests.longestRunKm !== null ? `${ctx.personalBests.longestRunKm.toFixed(2)}km` : 'N/A'}`,
  ].join(', ');

  const recentSummary =
    ctx.recentRuns.length > 0
      ? ctx.recentRuns
          .slice(0, maxRecent)
          .map(
            (r) =>
              `- ${r.dateIso.slice(0, 10)}: ${r.title} (${r.mode}) ${r.distanceKm.toFixed(2)}km ${Math.round(r.durationSec / 60)}m ${formatPaceCompact(r.avgPaceSecPerKm)}${r.goalCompleted ? ' ✓' : ''}`
          )
          .join('\n')
      : 'None yet.';

  const trendLine = ctx.trends
    ? `Trends: This wk ${ctx.trends.currentWeekDistanceKm.toFixed(1)}km vs prev ${ctx.trends.previousWeekDistanceKm.toFixed(1)}km (${ctx.trends.weekDeltaKm >= 0 ? '+' : ''}${ctx.trends.weekDeltaKm.toFixed(1)}km) | Pace: ${ctx.trends.paceTrendDirection}${ctx.trends.paceTrendDeltaSecPerKm !== null ? ` (${ctx.trends.paceTrendDeltaSecPerKm > 0 ? '+' : ''}${Math.round(ctx.trends.paceTrendDeltaSecPerKm)}s/km)` : ''} | Active ${ctx.trends.activeDaysLast30}d/30d${ctx.trends.fastestKmSplitSec !== null ? ` | Fastest 1km split: ${formatPaceCompact(ctx.trends.fastestKmSplitSec)}` : ''}`
    : '';

  return [
    'EXACTRUN DATA (actual records — cite as "From your ExactRun history"):',
    `Totals: ${ctx.totalRuns} runs, ${ctx.totalDistanceKm.toFixed(2)}km, ${Math.round(ctx.totalDurationSec / 60)}m, avg ${formatPaceCompact(ctx.avgPaceSecPerKm)}`,
    `7d: ${ctx.runsLast7Days} runs (${ctx.distanceLast7DaysKm.toFixed(2)}km) | 30d: ${ctx.runsLast30Days} runs (${ctx.distanceLast30DaysKm.toFixed(2)}km) | Streak: ${ctx.currentStreakDays}d (max ${ctx.maxStreakDays}d) | Rank: ${ctx.rankTier}`,
    trendLine,
    `PBs: ${pbLines}`,
    `Profile: age=${ctx.profileMetrics.age ?? 'n/a'}, wt=${ctx.profileMetrics.weightKg ?? 'n/a'}kg, ht=${ctx.profileMetrics.heightCm ?? 'n/a'}cm, gender=${ctx.profileMetrics.gender}`,
    `Recent:\n${recentSummary}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// =============================================================================
// System Instructions & Safety Guardrails
// =============================================================================

interface SanitizedProgressionSummary {
  totalPlannedSessions: number;
  completedSessions: number;
  skippedSessions: number;
  averageRpe: number | null;
  latestFeedbackNote: string | null;
  latestOutcome: string | null;
}

function sanitizeProgressionSummary(raw: unknown): SanitizedProgressionSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const totalPlannedSessions = Math.round(finiteOrNull(obj.totalPlannedSessions, 0, 500) ?? 0);
  const completedSessions = Math.round(finiteOrNull(obj.completedSessions, 0, 500) ?? 0);
  const skippedSessions = Math.round(finiteOrNull(obj.skippedSessions, 0, 500) ?? 0);
  const averageRpe = finiteOrNull(obj.averageRpe, 1, 10);
  const latestFeedbackNote =
    typeof obj.latestFeedbackNote === 'string' && obj.latestFeedbackNote.trim()
      ? stripControlChars(obj.latestFeedbackNote, 200)
      : null;
  const latestOutcome =
    obj.latestOutcome === 'completed' || obj.latestOutcome === 'skipped' || obj.latestOutcome === 'upcoming'
      ? obj.latestOutcome
      : null;

  if (totalPlannedSessions === 0 && completedSessions === 0 && skippedSessions === 0) {
    return null;
  }
  return {
    totalPlannedSessions,
    completedSessions,
    skippedSessions,
    averageRpe: averageRpe !== null ? Number(averageRpe.toFixed(1)) : null,
    latestFeedbackNote,
    latestOutcome,
  };
}

function formatProgressionForPrompt(prog: SanitizedProgressionSummary | null): string {
  if (!prog) {
    return 'PREVIOUS COACH PLAN HISTORY: None recorded yet. Treat load progression conservatively as a baseline.';
  }
  return [
    'PREVIOUS COACH PLAN HISTORY (use for smart progression: progress / maintain / reduce):',
    `- Planned sessions: ${prog.totalPlannedSessions} | Completed: ${prog.completedSessions} | Skipped: ${prog.skippedSessions}`,
    `- Average reported difficulty (RPE 1–10): ${prog.averageRpe !== null ? prog.averageRpe : 'not reported'}`,
    `- Latest check-in: ${prog.latestOutcome ?? 'none'}${prog.latestFeedbackNote ? ` ("${prog.latestFeedbackNote}")` : ''}`,
    '- Decision guidance: If completed consistently with RPE <= 6 and no pain, consider small gradual progression (<=10%). If RPE 7–8 or mixed consistency, maintain load. If skipped due to fatigue/pain or RPE >= 9, reduce load conservatively.',
  ].join('\n');
}

function detectRequestLanguage(text: string, hint?: unknown): string {
  const sample = (text || '').trim();
  if (/[\u0900-\u097F]/.test(sample)) return 'hi';
  if (/[\u0600-\u06FF]/.test(sample)) {
    return /[ٹڈڑںےگپچژ]/.test(sample) ? 'ur' : 'ar';
  }
  const lower = sample.toLowerCase();
  const romanUrduHits = (
    lower.match(
      /\b(mera|meri|mere|mujhe|muje|main|mein|hai|hain|hun|hoon|nahi|nhi|karna|karni|karo|karen|kaise|kese|kitna|kitni|roz|rozana|hafta|hafte|bhaagna|bhagna|daurna|daur|chalna|aaram|aram|dard|saans|sans|phool|tang|tangon|ghutna|ghutne|shuru|thoda|zyada|ziada|behtar|acha|accha|theek|thik|chahiye|chahye|batao|banao|bana|do|kya|aur|ya|phir|subah|shaam|paani|pani|bahut|bohat|bht|abhi|kal|aaj|sirf)\b/g
    ) || []
  ).length;
  const strongRomanUrdu =
    /\b(mera|meri|mujhe|muje|nahi|nhi|karna|kaise|kese|hafta|bhaagna|bhagna|daurna|aaram|saans|tangon|ghutne|chahiye|chahye|batao|banao|theek|accha|bohat|zyada|ziada|rozana|phool)\b/.test(
      lower
    );
  if (romanUrduHits >= 2 || strongRomanUrdu) return 'ur-Latn';
  if (typeof hint === 'string' && hint.trim()) {
    const cleanHint = stripControlChars(hint, 24);
    if (cleanHint) return cleanHint;
  }
  return 'en';
}

function buildLanguageInstruction(langCode: string): string {
  const label = LANGUAGE_LABELS[langCode];
  if (label && langCode !== 'en') {
    return `RESPONSE LANGUAGE: Respond naturally in ${label}. Keep numbers, units (km, m, min, s, /km), and standard exercise terms clear and accurate.`;
  }
  return 'RESPONSE LANGUAGE: Match the user\'s exact language and script from their latest message (English, Urdu, Roman Urdu, Hindi, Arabic, or any other language). If mixed-language, mirror that natural blend. Do NOT switch to English when the user writes Urdu or Roman Urdu.';
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = (raw || '').trim();
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(withoutFences) as Record<string, unknown>;
  } catch {
    const firstBrace = withoutFences.indexOf('{');
    const lastBrace = withoutFences.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(withoutFences.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    }
    throw new Error('Malformed JSON returned from model.');
  }
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      // NEVER retry 429 / quota / auth / bad input errors
      if (isQuotaOrRateLimitError(err).is429) {
        throw err;
      }
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isRetryable =
        msg.includes('502') ||
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('deadline') ||
        msg.includes('fetch failed') ||
        msg.includes('econnreset') ||
        msg.includes('malformed json');
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      const baseMs = 550 * Math.pow(2, attempt - 1);
      const jitterMs = Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, baseMs + jitterMs));
    }
  }
}

async function runWithModelFallback<T>(
  purpose: 'chat' | 'plan',
  fn: (model: string) => Promise<T>
): Promise<{ result: T; model: string }> {
  const candidates = getCandidateModels(purpose);
  let lastErr: unknown = null;

  for (const model of candidates) {
    try {
      const result = await withTransientRetry(() => fn(model), 1);
      return { result, model };
    } catch (err) {
      lastErr = err;
      const q = isQuotaOrRateLimitError(err);
      if (q.is429) {
        markModelCooldown(model, err);
        console.warn(`[CoachAPI] Model ${model} hit 429 (${q.isDailyQuota ? 'daily quota' : 'rate limit'}); cooldown active.`);
        continue;
      }
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (msg.includes('not found') || msg.includes('404')) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr ?? new Error('No AI Coach models are currently available.');
}

const CORE_SYSTEM_INSTRUCTION = `You are ExactRun AI Coach, a specialist running coach inside the ExactRun GPS running app.
RULES:
- ROLE SEPARATION: AI Coach Chat handles running questions and personalised guidance (pacing, running technique, intervals, recovery, race preparation, and insights from recorded runs). When the user wants a full structured multi-day training schedule, briefly guide them to the Plan Builder tab. NEVER claim you modified or replaced their active schedule — schedule changes require explicit user approval in Plan Builder / My Plans.
- RUNNING ONLY: Answer only running topics (form, cadence, breathing, stamina, pacing, 1k/2k/5k/10k, continuous, run-walk, time/distance intervals, tempo, speed, recovery, injury prevention, race prep, running fueling, performance analysis). Politely redirect off-topic queries to running in 1-2 sentences.
- MULTILINGUAL: Always match the user's exact language and script (English, Urdu اردو, Roman Urdu, Hindi हिन्दी, Arabic العربية, or mixed-language). Never force English when the user writes Urdu/Roman Urdu. Preserve numbers, units (km, m, min, s, /km), and rounds accurately.
- ASSESSMENT: When info is missing for a plan, ask 1-2 short natural questions (goal, current ability, longest continuous run, available days/time, style, experience, pain/injury). Never re-ask data already present in ExactRun records or chat history.
- FORMATS & PROGRESSION: Support flexible formats (run-walk, continuous, time rounds, distance intervals, tempo, speed, easy aerobic, recovery, rest). Adjust load conservatively from history/RPE/recovery (progress, maintain, or reduce). Never promise fixed timelines.
- ACCURACY: Never fabricate run history, paces, trends, or PBs. Label estimates vs recorded ExactRun data clearly.
- SAFETY: Never diagnose. On sharp/worsening pain, chest pain, dizziness, fainting, or illness, advise stopping hard running and consulting a healthcare professional.
- STYLE: Concise, warm, practical plain text with short paragraphs or "-" bullets. No HTML, tables, or code blocks.`;

function buildSuggestedReplies(langCode: string, userMsg: string): string[] {
  const lower = userMsg.toLowerCase();
  if (langCode === 'ur') {
    return ['3 دن فی ہفتہ، 30 منٹ', 'رن واک پلان بہتر رہے گا', 'کوئی درد یا چوٹ نہیں'];
  }
  if (langCode === 'ur-Latn') {
    return ['Hafte mein 3 din, 30 min', 'Run-walk intervals pasand hain', 'Koi dard ya injury nahi'];
  }
  if (lower.includes('pain') || lower.includes('hurt') || lower.includes('injury') || lower.includes('dard')) {
    return ['Mild soreness only', 'How long should I rest?', 'Easy walking alternatives'];
  }
  return ['3 days/week, 30 min', 'Prefer run-walk rounds', 'No pain or injuries'];
}

function detectAssessmentReady(historyTexts: string[], reply: string): boolean {
  const combined = [...historyTexts, reply].join(' ').toLowerCase();
  const hasGoal = /\b(5\s*k|10\s*k|2\s*k|1\s*k|stamina|fitness|goal|weight|pace|speed)\b/.test(combined);
  const hasDaysOrTime = /\b(\d\s*(?:days?|din)|mon|tue|wed|thu|fri|sat|sun|\d+\s*min)\b/.test(combined);
  const hasAbility = /\b(continuous|nonstop|jog|walk|beginner|intermediate|advanced|\d+\s*km|\d+\s*min)\b/.test(combined);
  return historyTexts.length >= 2 && hasGoal && hasDaysOrTime && hasAbility;
}

function mapUpstreamError(err: unknown): {
  status: number;
  code: string;
  message: string;
  retryAfterSec?: number;
} {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const lower = rawMsg.toLowerCase();
  const q = isQuotaOrRateLimitError(err);

  if (q.is429) {
    const waitText = formatRetryWait(q.retryAfterSec);
    if (q.isDailyQuota) {
      return {
        status: 429,
        code: 'QUOTA_EXHAUSTED',
        retryAfterSec: q.retryAfterSec ?? 3600,
        message: `Daily AI API quota has been reached for this project (${waitText}). Existing saved plans and Add to My Schedule still work offline; upgrade API billing in Google AI Studio for higher daily quota.`,
      };
    }
    return {
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSec: q.retryAfterSec ?? 30,
      message: `AI provider rate limit reached. Please retry ${waitText}.`,
    };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 503,
      code: 'AI_CONFIG_ERROR',
      message: 'Gemini API access is unavailable or needs configuration in server Secrets.',
    };
  }
  if (lower.includes('timeout') || lower.includes('deadline')) {
    return {
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      message: 'The AI Coach took too long to respond. Please retry.',
    };
  }
  if (lower.includes('malformed json')) {
    return {
      status: 502,
      code: 'INVALID_AI_OUTPUT',
      message: 'The AI response format was incomplete. Please try again.',
    };
  }
  return {
    status: 502,
    code: 'AI_UPSTREAM_ERROR',
    message: 'Could not reach ExactRun AI Coach right now. Please try again in a moment.',
  };
}

function handleRouteError(res: Response, err: unknown, routeTag: string): void {
  const anyErr = err as { status?: number; message?: string };
  if (anyErr?.status === 401) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: anyErr.message || 'Authentication failed.' },
    });
    return;
  }
  const mapped = mapUpstreamError(err);
  if (mapped.retryAfterSec) {
    res.setHeader('Retry-After', String(mapped.retryAfterSec));
  }
  // Log only sanitized status/code without user prompts, emails, or GPS coordinates
  console.warn(`[CoachAPI] ${routeTag} failed (${mapped.status} ${mapped.code})`);
  res.status(mapped.status).json({
    error: {
      code: mapped.code,
      message: mapped.message,
      retryAfterSec: mapped.retryAfterSec,
    },
  });
}

function sanitizeHistoryTurns(
  rawHistory: unknown,
  currentMessage: string
): Array<{
  type: 'user_input' | 'model_output';
  content: Array<{ type: 'text'; text: string }>;
  rawText: string;
}> {
  const list = Array.isArray(rawHistory) ? rawHistory.slice(-MAX_HISTORY_MESSAGES) : [];
  const turns: Array<{
    type: 'user_input' | 'model_output';
    content: Array<{ type: 'text'; text: string }>;
    rawText: string;
  }> = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    if (m.category === 'intro' || m.category === 'error') continue;
    const text = typeof m.text === 'string' ? stripControlChars(m.text, MAX_MESSAGE_LEN) : '';
    if (!text) continue;
    if (m.role === 'user') {
      turns.push({ type: 'user_input', content: [{ type: 'text', text }], rawText: text });
    } else if (m.role === 'assistant') {
      turns.push({ type: 'model_output', content: [{ type: 'text', text }], rawText: text });
    }
  }

  // Prevent sending the current user prompt TWICE when client includes it in history
  const last = turns[turns.length - 1];
  if (last && last.type === 'user_input' && last.rawText.trim() === currentMessage.trim()) {
    turns.pop();
  }
  return turns;
}

// =============================================================================
// Express Router
// =============================================================================

export function createCoachRouter() {
  const router = express.Router();

  router.get('/status', (_req: Request, res: Response) => {
    const now = Date.now();
    const primary = getCoachModel('chat');
    const available = getCandidateModels('chat').filter(
      (m) => (modelCooldownUntilMs.get(m) ?? 0) <= now
    );
    res.json({
      configured: Boolean(getGeminiApiKey()),
      model: available[0] ?? primary,
      maxRequestsPerWindow: AUTH_WINDOW_LIMIT,
      quotaAvailable: available.length > 0,
    });
  });

  // 1A. Fast streaming SSE chat endpoint (shows partial replies immediately)
  router.post('/chat/stream', async (req: Request, res: Response) => {
    let callerKey: string | null = null;
    try {
      const caller = await resolveCaller(req);
      if (activeCallers.has(caller.rateKey)) {
        res.setHeader('Retry-After', '3');
        res.status(429).json({
          error: {
            code: 'CONCURRENT_REQUEST',
            message: 'A previous message is still being answered. Please wait a moment.',
            retryAfterSec: 3,
          },
        });
        return;
      }
      const rate = checkRateLimit(caller);
      if (!rate.allowed) {
        if (rate.retryAfterSec) res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: {
            code: 'LOCAL_RATE_LIMITED',
            message: rate.reason || 'Too many requests.',
            retryAfterSec: rate.retryAfterSec,
          },
        });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable ExactRun AI Coach.',
          },
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawMessage = typeof body.message === 'string' ? stripControlChars(body.message, MAX_MESSAGE_LEN) : '';
      if (!rawMessage) {
        res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Please enter a running question or goal.' },
        });
        return;
      }

      callerKey = caller.rateKey;
      activeCallers.add(callerKey);

      let clientDisconnected = false;
      res.on('close', () => {
        if (!res.writableEnded) clientDisconnected = true;
      });

      const shareData = Boolean(body.shareData);
      const runContext = shareData ? sanitizeRunContext(body.runContext) : null;
      const progressionSummary = sanitizeProgressionSummary(body.progressionSummary);
      const detectedLang = detectRequestLanguage(rawMessage, body.preferredLanguage);
      const activePlanTitle =
        typeof body.activePlanTitle === 'string' && body.activePlanTitle.trim()
          ? stripControlChars(body.activePlanTitle, 80)
          : null;
      const activeScheduleSummary =
        typeof body.activeScheduleSummary === 'string' && body.activeScheduleSummary.trim()
          ? stripControlChars(body.activeScheduleSummary, 240)
          : null;

      const historyTurns = sanitizeHistoryTurns(body.history, rawMessage);
      const historyInputs = historyTurns.map(({ type, content }) => ({ type, content }));
      const userHistoryTexts = historyTurns.filter((t) => t.type === 'user_input').map((t) => t.rawText);

      const systemText = [
        CORE_SYSTEM_INSTRUCTION,
        buildLanguageInstruction(detectedLang),
        formatContextForPrompt(runContext, 5),
        progressionSummary ? formatProgressionForPrompt(progressionSummary) : '',
        activeScheduleSummary
          ? `ACTIVE UNIFIED SCHEDULE: ${activeScheduleSummary}`
          : activePlanTitle
          ? `ACTIVE PLAN: "${activePlanTitle}"`
          : '',
        'Respond naturally in plain coaching text (no JSON wrapper). Keep replies crisp and practical.',
      ]
        .filter(Boolean)
        .join('\n\n');

      // Try candidate models before emitting any stream bytes so 429 fallback is seamless.
      const candidates = getCandidateModels('chat');
      let streamStarted = false;
      let fullReply = '';
      let usedModel = candidates[0];
      let lastErr: unknown = null;

      for (const model of candidates) {
        usedModel = model;
        try {
          const stream = await ai.interactions.create({
            model,
            system_instruction: systemText,
            input: [
              ...historyInputs,
              { type: 'user_input', content: [{ type: 'text', text: rawMessage }] },
            ],
            generation_config: {
              thinking_level: getThinkingLevelForModel(model, 'minimal'),
            },
            stream: true,
            store: false,
          });

          // Flush SSE headers right before sending first chunk
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.flushHeaders?.();
          streamStarted = true;

          res.write(
            `event: meta\ndata: ${JSON.stringify({
              detectedLanguage: detectedLang,
              usedRecordedData: Boolean(runContext),
              model,
            })}\n\n`
          );

          for await (const event of stream) {
            if (clientDisconnected || res.writableEnded) break;
            if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
              fullReply += event.delta.text;
              res.write(`event: delta\ndata: ${JSON.stringify({ text: event.delta.text })}\n\n`);
            }
          }
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!streamStarted) {
            const q = isQuotaOrRateLimitError(err);
            if (q.is429) {
              markModelCooldown(model, err);
              console.warn(`[CoachAPI] Stream model ${model} hit 429 (${q.isDailyQuota ? 'daily' : 'rpm'}); trying fallback.`);
              continue;
            }
            const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
            if (msg.includes('not found') || msg.includes('404')) continue;
          }
          break;
        }
      }

      if (lastErr && !streamStarted) {
        handleRouteError(res, lastErr, 'POST /chat/stream');
        return;
      }

      if (lastErr && streamStarted) {
        const mapped = mapUpstreamError(lastErr);
        res.write(`event: error\ndata: ${JSON.stringify(mapped)}\n\n`);
        res.end();
        return;
      }

      const trimmed = fullReply.trim().slice(0, 4000);
      if (!trimmed) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            code: 'EMPTY_RESPONSE',
            message: 'No coaching response was returned. Please try again.',
          })}\n\n`
        );
        res.end();
        return;
      }

      const safetyFlag =
        /\b(chest pain|faint|dizzy|doctor|healthcare professional|medical professional|stop running immediately|sharp pain|suspected injury|درد|ڈاکٹر|doctor se mil|ruk jao)\b/i.test(
          trimmed
        );
      const offTopicRedirect =
        /\b(only help with running|focus(?:ed)? on running|outside running|stick to running|running-related)\b/i.test(
          trimmed
        );
      const assessmentReadyForPlan = detectAssessmentReady(
        [...userHistoryTexts, rawMessage],
        trimmed
      );
      const suggestedReplies = offTopicRedirect ? [] : buildSuggestedReplies(detectedLang, rawMessage);

      res.write(
        `event: done\ndata: ${JSON.stringify({
          reply: trimmed,
          safetyFlag,
          offTopicRedirect,
          usedRecordedData: Boolean(runContext),
          detectedLanguage: detectedLang,
          assessmentReadyForPlan,
          suggestedReplies,
          model: usedModel,
        })}\n\n`
      );
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        handleRouteError(res, err, 'POST /chat/stream');
      } else {
        const mapped = mapUpstreamError(err);
        res.write(`event: error\ndata: ${JSON.stringify(mapped)}\n\n`);
        res.end();
      }
    } finally {
      if (callerKey) activeCallers.delete(callerKey);
    }
  });

  // 1. Running-specialized multi-turn chat with progressive assessment & multilingual support
  router.post('/chat', async (req: Request, res: Response) => {
    try {
      const caller = await resolveCaller(req);
      const rate = checkRateLimit(caller);
      if (!rate.allowed) {
        if (rate.retryAfterSec) res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: { code: 'RATE_LIMITED', message: rate.reason || 'Too many requests.' },
        });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable ExactRun AI Coach.',
          },
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawMessage = typeof body.message === 'string' ? stripControlChars(body.message, MAX_MESSAGE_LEN) : '';
      if (!rawMessage) {
        res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Please enter a running question or goal.' },
        });
        return;
      }

      const shareData = Boolean(body.shareData);
      const runContext = shareData ? sanitizeRunContext(body.runContext) : null;
      const progressionSummary = sanitizeProgressionSummary(body.progressionSummary);
      const detectedLang = detectRequestLanguage(rawMessage, body.preferredLanguage);
      const activePlanTitle =
        typeof body.activePlanTitle === 'string' && body.activePlanTitle.trim()
          ? stripControlChars(body.activePlanTitle, 80)
          : null;
      const activeScheduleSummary =
        typeof body.activeScheduleSummary === 'string' && body.activeScheduleSummary.trim()
          ? stripControlChars(body.activeScheduleSummary, 240)
          : null;

      const historyTurns = sanitizeHistoryTurns(body.history, rawMessage).map(({ type, content }) => ({
        type,
        content,
      }));

      const systemText = [
        CORE_SYSTEM_INSTRUCTION,
        buildLanguageInstruction(detectedLang),
        formatContextForPrompt(runContext, 5),
        progressionSummary ? formatProgressionForPrompt(progressionSummary) : '',
        activeScheduleSummary
          ? `ACTIVE UNIFIED SCHEDULE: ${activeScheduleSummary}`
          : activePlanTitle
          ? `ACTIVE PLAN: "${activePlanTitle}"`
          : '',
        'Return JSON: { reply, detectedLanguage, offTopicRedirect, safetyFlag, assessmentReadyForPlan, suggestedReplies }.',
        '- Put natural coaching text in "reply" matching user language.',
        '- "assessmentReadyForPlan": true ONLY when goal, ability (or run data), days/time, and injury status are known.',
        '- 0-3 short quick replies in "suggestedReplies" (max 50 chars each).',
      ]
        .filter(Boolean)
        .join('\n\n');

      const { result: parsed } = await runWithModelFallback('chat', async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: systemText,
          input: [
            ...historyTurns,
            { type: 'user_input', content: [{ type: 'text', text: rawMessage }] },
          ],
          generation_config: { thinking_level: getThinkingLevelForModel(model, 'minimal') },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                reply: { type: 'string' },
                detectedLanguage: { type: 'string' },
                offTopicRedirect: { type: 'boolean' },
                safetyFlag: { type: 'boolean' },
                assessmentReadyForPlan: { type: 'boolean' },
                suggestedReplies: {
                  type: 'array',
                  items: { type: 'string' },
                },
              },
              required: ['reply', 'detectedLanguage', 'offTopicRedirect', 'safetyFlag', 'assessmentReadyForPlan'],
            },
          },
        });
        return extractJsonObject(interaction.output_text || '');
      });

      const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
      if (!reply) {
        res.status(502).json({
          error: { code: 'EMPTY_RESPONSE', message: 'No coaching response was returned. Please try again.' },
        });
        return;
      }

      const safetyFlag =
        Boolean(parsed.safetyFlag) ||
        /\b(chest pain|faint|dizzy|doctor|healthcare professional|medical professional|stop running immediately|sharp pain|suspected injury|درد|ڈاکٹر|doctor se mil|ruk jao)\b/i.test(
          reply
        );
      const offTopicRedirect =
        Boolean(parsed.offTopicRedirect) ||
        /\b(only help with running|focus(?:ed)? on running|outside running|stick to running|running-related)\b/i.test(
          reply
        );
      const suggestedReplies = Array.isArray(parsed.suggestedReplies)
        ? parsed.suggestedReplies
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => stripControlChars(s, 56))
            .slice(0, 3)
        : [];

      const modelLang =
        typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
          ? stripControlChars(parsed.detectedLanguage, 20)
          : detectedLang;

      res.json({
        reply: reply.slice(0, 4000),
        safetyFlag,
        offTopicRedirect,
        usedRecordedData: Boolean(runContext),
        detectedLanguage: modelLang,
        assessmentReadyForPlan: Boolean(parsed.assessmentReadyForPlan),
        suggestedReplies,
      });
    } catch (err) {
      handleRouteError(res, err, 'POST /chat');
    }
  });

  // 2. Structured personal training plan generator with flexible formats & smart progression
  router.post('/plan', async (req: Request, res: Response) => {
    try {
      const caller = await resolveCaller(req);
      const rate = checkRateLimit(caller);
      if (!rate.allowed) {
        if (rate.retryAfterSec) res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: { code: 'RATE_LIMITED', message: rate.reason || 'Too many requests.' },
        });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to generate plans.',
          },
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const intake = (body.intake ?? {}) as Record<string, unknown>;

      const period = typeof intake.period === 'string' && VALID_PERIODS.has(intake.period) ? intake.period : '';
      const experience =
        typeof intake.experience === 'string' && VALID_LEVELS.has(intake.experience)
          ? intake.experience
          : '';
      const goalDistance =
        typeof intake.goalDistance === 'string' && VALID_GOALS.has(intake.goalDistance)
          ? intake.goalDistance
          : '';
      const rawAbility =
        typeof intake.comfortableAbility === 'string'
          ? stripControlChars(intake.comfortableAbility, MAX_ABILITY_LEN)
          : '';
      const longestComfortableRun =
        typeof intake.longestComfortableRun === 'string'
          ? stripControlChars(intake.longestComfortableRun, 140)
          : '';
      const preferredStyle =
        typeof intake.preferredStyle === 'string'
          ? stripControlChars(intake.preferredStyle, 140)
          : '';
      const goalNote =
        typeof intake.goalNote === 'string'
          ? stripControlChars(intake.goalNote, MAX_GOAL_NOTE_LEN)
          : '';
      const injuriesOrLimitations =
        typeof intake.injuriesOrLimitations === 'string'
          ? stripControlChars(intake.injuriesOrLimitations, MAX_INJURY_LEN)
          : '';
      const rawDays = Array.isArray(intake.availableDays) ? intake.availableDays : [];
      const availableDays = Array.from(
        new Set(rawDays.filter((d): d is string => typeof d === 'string' && VALID_DAYS.has(d)))
      );
      const availableMinutesPerSession = finiteOrNull(intake.availableMinutesPerSession, 15, 120);

      if (!period || !experience || !goalDistance) {
        res.status(400).json({
          error: {
            code: 'INVALID_INPUT',
            message: 'Select a valid plan duration, experience level, and goal distance.',
          },
        });
        return;
      }
      if (availableDays.length === 0) {
        res.status(400).json({
          error: {
            code: 'INVALID_INPUT',
            message: 'Select at least 1 available training day.',
          },
        });
        return;
      }
      if (availableMinutesPerSession === null) {
        res.status(400).json({
          error: {
            code: 'INVALID_INPUT',
            message: 'Available time per session must be between 15 and 120 minutes.',
          },
        });
        return;
      }

      const shareData = Boolean(body.shareData);
      const runContext = shareData ? sanitizeRunContext(body.runContext) : null;
      const progressionSummary = sanitizeProgressionSummary(body.progressionSummary);
      const comfortableAbility =
        rawAbility ||
        longestComfortableRun ||
        (runContext && runContext.longestRunKm !== null
          ? `Longest recorded ExactRun run: ${runContext.longestRunKm.toFixed(2)} km (no separate self-report provided)`
          : `${experience} runner (conservative baseline)`);

      const langProbeText = `${goalNote} ${comfortableAbility} ${preferredStyle} ${injuriesOrLimitations}`;
      const planLanguage = detectRequestLanguage(langProbeText, intake.preferredLanguage);
      const expectedWeeks = period === 'monthly' ? 4 : 1;
      const expectedSessionHint =
        period === 'daily'
          ? '1 focused session for today (or recovery/rest if injured or fatigued).'
          : period === 'weekly'
            ? `Exactly 7 days (weekNumber: 1, one entry each for mon, tue, wed, thu, fri, sat, sun) — schedule active runs ONLY on available days [${availableDays.join(', ')}] and recovery/rest days on remaining days.`
            : `4 progressive weeks (weekNumber 1 to 4, total 12 to 28 sessions) — schedule active runs on available days [${availableDays.join(', ')}] with Week 4 slightly lighter or assessment-focused for recovery. Keep volume progression conservative (<=10%/week).`;

      const planPrompt = [
        'Generate a personalized, safe, progressive running training plan JSON object.',
        `Plan period: ${period} (${expectedWeeks} week(s))`,
        `Experience level: ${experience}`,
        `Goal distance: ${goalDistance}${goalNote ? ` (${goalNote})` : ''}`,
        `Current comfortable ability: ${comfortableAbility}`,
        longestComfortableRun ? `Longest comfortable continuous run: ${longestComfortableRun}` : '',
        preferredStyle ? `Preferred training style: ${preferredStyle}` : '',
        `Available training days: ${availableDays.join(', ')}`,
        `Max time per session: ${Math.round(availableMinutesPerSession)} minutes`,
        `Injuries, pain, or limitations: ${injuriesOrLimitations || 'None reported'}`,
        `Session requirements: ${expectedSessionHint}`,
        'IMPORTANT WORKOUT FORMAT & PROGRESSION RULES:',
        '- Choose the MOST appropriate workoutFormat for EACH session instead of forcing one template:',
        '  * run_walk (e.g., "4 min run + 1 min walk × 3 rounds" or "10 min continuous run + 1 min walk + 3 min run")',
        '  * continuous (steady time-based continuous running)',
        '  * time_rounds (structured time-based intervals or mixed blocks)',
        '  * distance_intervals (e.g., "5 × 400m brisk · 90s walk rest")',
        '  * tempo (controlled sustained threshold/tempo block)',
        '  * speed (short controlled pickups/strides or faster efforts)',
        '  * easy_aerobic (relaxed conversational aerobic run)',
        '  * recovery (very light shakeout / active recovery)',
        '  * assessment (safe benchmark time check)',
        '  * rest (full rest day, durationMin: 0)',
        '- Populate "roundsSummary" clearly for every non-rest workout (e.g. "4 min run + 1 min walk × 3 rounds", "20 min continuous easy jog", or "4 × 400m steady · 90s walk").',
        '- Set "progressionDecision" to one of: establish_baseline, progress, maintain, reduce — and explain concisely in "progressionReason". Never increase load aggressively and never promise guaranteed timelines.',
        '- Respect max time per session for every active session. Include explicit warm-up, mainSet, and cool-down.',
        '- Never stack two hard sessions (intervals/tempo/speed/assessment) back-to-back.',
        '- If injuries or pain are reported, make the plan extra conservative and advise medical review in safetyNote without diagnosing.',
        '- Never fabricate recorded run stats; cite ExactRun records only if provided in system context.',
      ]
        .filter(Boolean)
        .join('\n');

      const { result: parsed } = await runWithModelFallback('plan', async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: [
            CORE_SYSTEM_INSTRUCTION,
            buildLanguageInstruction(planLanguage),
            formatContextForPrompt(runContext, 8),
            formatProgressionForPrompt(progressionSummary),
          ].join('\n\n'),
          input: planPrompt,
          generation_config: { thinking_level: getThinkingLevelForModel(model, 'low') },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                progressionDecision: {
                  type: 'string',
                  enum: ['establish_baseline', 'progress', 'maintain', 'reduce'],
                },
                progressionReason: { type: 'string' },
                progressionNote: { type: 'string' },
                safetyNote: { type: 'string' },
                sessions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      weekNumber: { type: 'integer' },
                      day: {
                        type: 'string',
                        enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
                      },
                      title: { type: 'string' },
                      workoutType: {
                        type: 'string',
                        enum: ['easy', 'intervals', 'tempo', 'speed', 'long', 'recovery', 'assessment', 'rest'],
                      },
                      workoutFormat: {
                        type: 'string',
                        enum: [
                          'continuous',
                          'run_walk',
                          'distance_intervals',
                          'time_rounds',
                          'tempo',
                          'speed',
                          'easy_aerobic',
                          'recovery',
                          'assessment',
                          'rest',
                        ],
                      },
                      roundsSummary: { type: 'string' },
                      durationMin: { type: 'integer' },
                      distanceKm: { type: 'number' },
                      effortGuidance: { type: 'string' },
                      warmup: { type: 'string' },
                      mainSet: { type: 'string' },
                      cooldown: { type: 'string' },
                    },
                    required: [
                      'weekNumber',
                      'day',
                      'title',
                      'workoutType',
                      'workoutFormat',
                      'roundsSummary',
                      'durationMin',
                      'effortGuidance',
                      'warmup',
                      'mainSet',
                      'cooldown',
                    ],
                  },
                },
              },
              required: [
                'title',
                'summary',
                'progressionDecision',
                'progressionReason',
                'progressionNote',
                'safetyNote',
                'sessions',
              ],
            },
          },
        });
        return extractJsonObject(interaction.output_text || '');
      });

      const rawSessions = Array.isArray(parsed.sessions) ? parsed.sessions.slice(0, 28) : [];
      if (rawSessions.length === 0) {
        res.status(502).json({
          error: {
            code: 'EMPTY_PLAN',
            message: 'No training sessions were generated. Please retry.',
          },
        });
        return;
      }

      const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
      const normalizeDayKey = (raw: unknown, idx: number): string => {
        if (typeof raw === 'string') {
          const lower = raw.trim().toLowerCase().slice(0, 3);
          if (VALID_DAYS.has(lower)) return lower;
        }
        return period === 'weekly'
          ? WEEK_ORDER[idx % WEEK_ORDER.length]
          : availableDays[idx % availableDays.length];
      };
      const normalizeWorkoutKind = (raw: unknown, title: string): string => {
        if (typeof raw === 'string') {
          const lower = raw.trim().toLowerCase();
          if (VALID_WORKOUT_KINDS.has(lower)) return lower;
          if (lower.includes('rest')) return 'rest';
          if (lower.includes('recover')) return 'recovery';
          if (lower.includes('speed') || lower.includes('stride') || lower.includes('sprint')) return 'speed';
          if (lower.includes('interval') || lower.includes('round')) return 'intervals';
          if (lower.includes('tempo') || lower.includes('threshold')) return 'tempo';
          if (lower.includes('long')) return 'long';
          if (lower.includes('assess') || lower.includes('benchmark') || lower.includes('time trial')) {
            return 'assessment';
          }
        }
        const t = title.toLowerCase();
        if (t.includes('rest day')) return 'rest';
        if (t.includes('active recovery')) return 'recovery';
        return 'easy';
      };
      const normalizeWorkoutFormat = (raw: unknown, fallbackType: string): string => {
        if (typeof raw === 'string') {
          const lower = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
          if (VALID_WORKOUT_FORMATS.has(lower)) return lower;
          if (lower.includes('walk')) return 'run_walk';
          if (lower.includes('distance')) return 'distance_intervals';
          if (lower.includes('round')) return 'time_rounds';
          if (lower.includes('continuous')) return 'continuous';
        }
        if (fallbackType === 'easy') return 'easy_aerobic';
        if (fallbackType === 'intervals') return 'time_rounds';
        if (fallbackType === 'long') return 'continuous';
        return VALID_WORKOUT_FORMATS.has(fallbackType) ? fallbackType : 'easy_aerobic';
      };
      const cleanNote = (raw: string, maxLen: number): string => {
        const cleaned = stripControlChars(raw, maxLen + 80);
        if (cleaned.length <= maxLen) return cleaned;
        const cut = cleaned.slice(0, maxLen - 1);
        const lastSpace = cut.lastIndexOf(' ');
        return (lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
      };

      const nowIso = new Date().toISOString();
      const planId = `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const sessions = rawSessions
        .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
        .map((s, idx) => {
          const wkRaw = typeof s.weekNumber === 'number' && Number.isFinite(s.weekNumber) ? Math.round(s.weekNumber) : 1;
          const weekNumber = Math.max(1, Math.min(expectedWeeks, wkRaw));
          const safeTitle = stripControlChars(String(s.title || 'Running Session'), 64) || 'Running Session';
          const day = normalizeDayKey(s.day, idx);
          const workoutType = normalizeWorkoutKind(s.workoutType, safeTitle);
          const workoutFormat = normalizeWorkoutFormat(s.workoutFormat, workoutType);
          const durRaw =
            typeof s.durationMin === 'number' && Number.isFinite(s.durationMin)
              ? Math.round(s.durationMin)
              : Math.min(35, Math.round(availableMinutesPerSession));
          const durationMin =
            workoutType === 'rest'
              ? 0
              : Math.max(10, Math.min(Math.round(availableMinutesPerSession), durRaw));
          const distRaw =
            typeof s.distanceKm === 'number' && Number.isFinite(s.distanceKm) && s.distanceKm > 0
              ? Number(Math.min(42.2, s.distanceKm).toFixed(2))
              : null;
          const roundsSummary =
            workoutType === 'rest'
              ? null
              : typeof s.roundsSummary === 'string' && s.roundsSummary.trim()
                ? cleanNote(s.roundsSummary, 160)
                : null;

          return {
            id: `${planId}_s${idx + 1}`,
            weekNumber,
            day,
            title: safeTitle,
            workoutType,
            workoutFormat,
            roundsSummary,
            durationMin,
            distanceKm: workoutType === 'rest' ? null : distRaw,
            effortGuidance: cleanNote(String(s.effortGuidance || 'Easy conversational effort'), 140),
            warmup: cleanNote(String(s.warmup || (workoutType === 'rest' ? 'Not required' : '5 min brisk walk & dynamic mobility')), 200),
            mainSet: cleanNote(String(s.mainSet || (workoutType === 'rest' ? 'Full rest & hydration' : 'Steady aerobic running')), 320),
            cooldown: cleanNote(String(s.cooldown || (workoutType === 'rest' ? 'Optional gentle mobility' : '5 min easy walk & gentle stretching')), 200),
            status: 'upcoming' as const,
            completedAtIso: null,
            perceivedDifficulty: null,
            feedbackNote: null,
          };
        });

      const rawDecision =
        typeof parsed.progressionDecision === 'string' ? parsed.progressionDecision.trim().toLowerCase() : '';
      const progressionDecision = VALID_PROGRESSION_DECISIONS.has(rawDecision)
        ? rawDecision
        : progressionSummary && progressionSummary.completedSessions > 0
          ? 'maintain'
          : 'establish_baseline';

      res.json({
        plan: {
          id: planId,
          title: cleanNote(String(parsed.title || `${goalDistance.toUpperCase()} ${period} plan`), 96),
          summary: cleanNote(String(parsed.summary || 'Progressive running schedule tailored to your inputs.'), 390),
          period,
          experience,
          goalDistance,
          progressionDecision,
          progressionReason: cleanNote(
            String(
              parsed.progressionReason ||
                'Conservative load aligned to your current running ability and recovery signals.'
            ),
            220
          ),
          progressionNote: cleanNote(
            String(parsed.progressionNote || 'Build gradually with recovery days between harder efforts.'),
            360
          ),
          safetyNote: cleanNote(
            String(
              parsed.safetyNote ||
                'Listen to your body. Stop and consult a healthcare professional if you feel unusual pain, dizziness, or illness.'
            ),
            360
          ),
          language: planLanguage,
          basedOnRecordedData: Boolean(runContext && runContext.totalRuns > 0),
          availableDays,
          availableMinutesPerSession: Math.round(availableMinutesPerSession),
          status: 'draft' as const,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
          sessions,
        },
      });
    } catch (err) {
      handleRouteError(res, err, 'POST /plan');
    }
  });

  // 3. Recorded performance analysis
  router.post('/analyze', async (req: Request, res: Response) => {
    try {
      const caller = await resolveCaller(req);
      const rate = checkRateLimit(caller);
      if (!rate.allowed) {
        if (rate.retryAfterSec) res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: { code: 'RATE_LIMITED', message: rate.reason || 'Too many requests.' },
        });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run performance analysis.',
          },
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!body.shareData) {
        res.status(400).json({
          error: {
            code: 'CONSENT_REQUIRED',
            message: 'Enable ExactRun data sharing to analyze your recorded runs.',
          },
        });
        return;
      }

      const runContext = sanitizeRunContext(body.runContext);
      if (!runContext) {
        res.status(400).json({
          error: { code: 'INVALID_CONTEXT', message: 'Valid recorded run summary is required.' },
        });
        return;
      }

      const focus = typeof body.focus === 'string' ? stripControlChars(body.focus, 260) : '';
      const progressionSummary = sanitizeProgressionSummary(body.progressionSummary);
      const langCode = detectRequestLanguage(focus, body.preferredLanguage);

      const analysisPrompt =
        runContext.totalRuns === 0
          ? [
              'The user has 0 recorded runs in ExactRun so far. Give a brief, encouraging starter coaching plan outlining how to log their first 2–3 baseline runs safely without inventing any statistics.',
              focus ? `User focus question: "${focus}"` : '',
            ]
              .filter(Boolean)
              .join('\n')
          : [
              'Analyze this runner\'s recorded ExactRun data objectively.',
              focus ? `Prioritize answering the user's focus question: "${focus}"` : '',
              'Cover:',
              '1. Summary of recorded consistency, volume, and pacing trends (cite exact recorded numbers).',
              '2. Key strengths seen in the records.',
              '3. Smart progression verdict (progress / maintain / reduce) and 2–3 conservative focus areas for the next 1–2 weeks (clearly labeling estimates vs recorded data).',
              '4. One recommended next session (choose the best workout format, e.g., continuous, run-walk, intervals, easy aerobic).',
              'Do NOT invent any splits, heart rate, or VO2 max values that are not in the data.',
            ]
              .filter(Boolean)
              .join('\n');

      const { result: interaction } = await runWithModelFallback('chat', (model) =>
        ai.interactions.create({
          model,
          system_instruction: [
            CORE_SYSTEM_INSTRUCTION,
            buildLanguageInstruction(langCode),
            formatContextForPrompt(runContext, 8),
            formatProgressionForPrompt(progressionSummary),
          ].join('\n\n'),
          input: analysisPrompt,
          generation_config: { thinking_level: getThinkingLevelForModel(model, 'low') },
          store: false,
        })
      );

      const analysis = (interaction.output_text || '').trim();
      if (!analysis) {
        res.status(502).json({
          error: { code: 'EMPTY_RESPONSE', message: 'No analysis returned. Please try again.' },
        });
        return;
      }

      const safetyFlag =
        /\b(chest pain|faint|dizzy|doctor|healthcare professional|medical professional|stop running immediately|sharp pain|suspected injury|overtraining|dard|doctor se)\b/i.test(
          analysis
        );

      res.json({
        analysis: analysis.slice(0, 4000),
        safetyFlag,
        usedRecordedData: runContext.totalRuns > 0,
      });
    } catch (err) {
      handleRouteError(res, err, 'POST /analyze');
    }
  });

  // 4. Adaptive coaching session check-in (never auto-mutates saved plan)
  router.post('/checkin', async (req: Request, res: Response) => {
    try {
      const caller = await resolveCaller(req);
      const rate = checkRateLimit(caller);
      if (!rate.allowed) {
        if (rate.retryAfterSec) res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: { code: 'RATE_LIMITED', message: rate.reason || 'Too many requests.' },
        });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: {
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'GEMINI_API_KEY is not configured on the server.',
          },
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      // Support both `outcome` (current client) and `sessionStatus` (legacy callers)
      const rawStatus =
        typeof body.outcome === 'string'
          ? body.outcome
          : typeof body.sessionStatus === 'string'
            ? body.sessionStatus
            : '';
      const sessionStatus = rawStatus === 'completed' || rawStatus === 'skipped' ? rawStatus : '';
      const rpe = finiteOrNull(body.perceivedDifficulty, 1, 10);
      const feedbackNote =
        typeof body.feedbackNote === 'string'
          ? stripControlChars(body.feedbackNote, MAX_FEEDBACK_NOTE_LEN)
          : '';
      const sessionObj = (body.session ?? {}) as Record<string, unknown>;
      const progressionSummary = sanitizeProgressionSummary(body.progressionSummary);
      const langCode = detectRequestLanguage(feedbackNote, body.preferredLanguage);

      // Support both `upcomingSessions` array (current client) and single `nextSession` object
      const upcomingList = Array.isArray(body.upcomingSessions)
        ? body.upcomingSessions.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        : [];
      const nextObj =
        upcomingList.length > 0
          ? upcomingList[0]
          : body.nextSession && typeof body.nextSession === 'object'
            ? (body.nextSession as Record<string, unknown>)
            : null;

      if (!sessionStatus) {
        res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Specify whether the session was completed or skipped.' },
        });
        return;
      }

      const sessionTitle = stripControlChars(String(sessionObj.title || 'Session'), 64);
      const sessionType = stripControlChars(String(sessionObj.workoutType || 'easy'), 24);
      const sessionDur = finiteOrNull(sessionObj.durationMin, 0, 180) ?? 30;
      const nextId = nextObj && typeof nextObj.id === 'string' ? stripControlChars(nextObj.id, 80) : null;
      const nextTitle = nextObj && typeof nextObj.title === 'string' ? stripControlChars(nextObj.title, 64) : null;
      const nextType = nextObj && typeof nextObj.workoutType === 'string' ? stripControlChars(nextObj.workoutType, 24) : null;
      const nextDur = nextObj ? finiteOrNull(nextObj.durationMin, 0, 180) : null;

      const checkinPrompt = [
        'A runner just checked in after a planned session. Return JSON matching the schema.',
        `Completed session: "${sessionTitle}" (${sessionType}, ${sessionDur} min)`,
        `Status: ${sessionStatus}`,
        `Perceived difficulty (RPE 1–10): ${rpe !== null ? rpe : 'not reported'}`,
        `Runner note (pain/fatigue/feel): ${feedbackNote || 'None'}`,
        nextId && nextTitle
          ? `Next upcoming session: id="${nextId}", title="${nextTitle}", type="${nextType}", durationMin=${nextDur ?? 30}`
          : 'No upcoming session remaining in this plan.',
        'RULES:',
        '- Set safetyAlert=true if the note mentions pain, injury, dizziness, chest pain, illness, or extreme exhaustion.',
        '- Set progressionDecision to progress, maintain, or reduce based on this session + prior history.',
        '- Ask 1 brief, relevant follow-up question in followUpQuestion.',
        '- Only include "hasProposal: true" with a conservative adjustment if the session felt very hard (RPE >= 8), was skipped due to fatigue/pain, or recovery is clearly warranted AND there is an upcoming session.',
        '- Never diagnose medical conditions. Never propose increasing load aggressively.',
      ].join('\n');

      const { result: parsed } = await runWithModelFallback('chat', async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: [
            CORE_SYSTEM_INSTRUCTION,
            buildLanguageInstruction(langCode),
            formatProgressionForPrompt(progressionSummary),
          ].join('\n\n'),
          input: checkinPrompt,
          generation_config: { thinking_level: getThinkingLevelForModel(model, 'minimal') },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                feedback: { type: 'string' },
                safetyAlert: { type: 'boolean' },
                progressionDecision: {
                  type: 'string',
                  enum: ['progress', 'maintain', 'reduce'],
                },
                followUpQuestion: { type: 'string' },
                hasProposal: { type: 'boolean' },
                proposalSummary: { type: 'string' },
                proposalRationale: { type: 'string' },
                suggestedDurationMin: { type: 'integer' },
                suggestedDistanceKm: { type: 'number' },
                suggestedEffortGuidance: { type: 'string' },
                suggestedWorkoutType: {
                  type: 'string',
                  enum: ['easy', 'intervals', 'tempo', 'speed', 'long', 'recovery', 'assessment', 'rest'],
                },
              },
              required: ['feedback', 'safetyAlert', 'progressionDecision', 'followUpQuestion', 'hasProposal'],
            },
          },
        });
        return extractJsonObject(interaction.output_text || '');
      });

      const hasProposal = Boolean(parsed.hasProposal && nextId && nextTitle);
      const propDur = finiteOrNull(parsed.suggestedDurationMin, 0, 120);
      const propDist = finiteOrNull(parsed.suggestedDistanceKm, 0, 42.2);
      const propType =
        typeof parsed.suggestedWorkoutType === 'string' && VALID_WORKOUT_KINDS.has(parsed.suggestedWorkoutType)
          ? parsed.suggestedWorkoutType
          : null;
      const rawDecision =
        typeof parsed.progressionDecision === 'string' ? parsed.progressionDecision.trim().toLowerCase() : '';
      const progressionDecision =
        rawDecision === 'progress' || rawDecision === 'maintain' || rawDecision === 'reduce'
          ? rawDecision
          : 'maintain';

      res.json({
        feedback: stripControlChars(String(parsed.feedback || 'Great job checking in. Keep listening to your body.'), 600),
        safetyAlert: Boolean(parsed.safetyAlert),
        progressionDecision,
        followUpQuestion:
          typeof parsed.followUpQuestion === 'string' && parsed.followUpQuestion.trim()
            ? stripControlChars(parsed.followUpQuestion, 240)
            : null,
        proposal: hasProposal
          ? {
              summary: stripControlChars(String(parsed.proposalSummary || `Adjust "${nextTitle}" to a lighter effort`), 160),
              sessionId: nextId as string,
              sessionTitle: nextTitle as string,
              suggestedDurationMin: propDur !== null ? Math.round(propDur) : null,
              suggestedDistanceKm: propDist !== null ? Number(propDist.toFixed(2)) : null,
              suggestedEffortGuidance:
                typeof parsed.suggestedEffortGuidance === 'string'
                  ? stripControlChars(parsed.suggestedEffortGuidance, 120)
                  : null,
              suggestedWorkoutType: propType,
              rationale: stripControlChars(
                String(parsed.proposalRationale || 'Conservative adjustment to protect recovery.'),
                240
              ),
            }
          : null,
      });
    } catch (err) {
      handleRouteError(res, err, 'POST /checkin');
    }
  });

  return router;
}
