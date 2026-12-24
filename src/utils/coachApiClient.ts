import type { User } from 'firebase/auth';
import type {
  CoachCheckInResponse,
  CoachIntakeInput,
  CoachMessage,
  CoachPlanSession,
  CoachProgressionSummary,
  CoachRunContextSummary,
  CoachServerStatus,
  CoachTrainingPlan,
} from '../types/coach';

export class CoachApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  retryAfterSec?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    retryAfterSec?: number
  ) {
    super(message);
    this.name = 'CoachApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfterSec = retryAfterSec;
  }
}

async function buildAuthHeaders(user: User | null): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without Authorization header if token refresh fails momentarily;
      // server will treat caller under guest rate limits or reject invalid headers.
    }
  }
  return headers;
}

async function coachFetch<T>(
  path: string,
  options: {
    method: 'GET' | 'POST';
    user?: User | null;
    body?: unknown;
    timeoutMs?: number;
  }
): Promise<T> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 45000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers =
      options.method === 'POST'
        ? await buildAuthHeaders(options.user ?? null)
        : { Accept: 'application/json' };

    const res = await fetch(`/api/coach${path}`, {
      method: options.method,
      headers,
      body: options.method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
      signal: controller.signal,
    });

    let payload: Record<string, unknown> | null = null;
    try {
      payload = (await res.json()) as Record<string, unknown>;
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const errorObj =
        payload?.error && typeof payload.error === 'object'
          ? (payload.error as Record<string, unknown>)
          : null;

      const rawCode =
        typeof errorObj?.code === 'string' && errorObj.code
          ? errorObj.code
          : typeof payload?.code === 'string' && payload.code
          ? payload.code
          : '';

      const code =
        rawCode ||
        (res.status === 503
          ? 'service_unavailable'
          : res.status === 429
          ? 'rate_limited'
          : res.status === 401
          ? 'unauthorized'
          : res.status === 400
          ? 'invalid_request'
          : 'coach_error');

      const fallbackMessage =
        res.status === 503
          ? 'ExactRun AI Coach is not configured yet on the server.'
          : res.status === 429
          ? 'Too many coach requests right now. Please wait a few minutes and try again.'
          : res.status === 401
          ? 'Your sign-in session could not be verified. Please sign in again.'
          : res.status >= 500
          ? 'The AI Coach service is temporarily unavailable. Please try again.'
          : 'Could not process your coach request. Please check your input.';

      const rawMessage =
        typeof errorObj?.message === 'string' && errorObj.message.trim()
          ? errorObj.message.trim()
          : typeof payload?.error === 'string' && payload.error.trim()
          ? payload.error.trim()
          : '';

      const message = rawMessage || fallbackMessage;

      const retryAfterHeader = res.headers.get('Retry-After');
      const bodyRetryAfter =
        typeof errorObj?.retryAfterSec === 'number' && Number.isFinite(errorObj.retryAfterSec)
          ? errorObj.retryAfterSec
          : undefined;
      const parsedHeaderRetry =
        retryAfterHeader && /^\d+$/.test(retryAfterHeader.trim())
          ? Number(retryAfterHeader.trim())
          : undefined;
      const retryAfterSec = bodyRetryAfter ?? parsedHeaderRetry;

      const isQuotaExhausted = code === 'QUOTA_EXHAUSTED';

      throw new CoachApiError(
        res.status,
        code,
        message,
        !isQuotaExhausted && (res.status === 429 || res.status >= 502),
        retryAfterSec
      );
    }

    return payload as T;
  } catch (err) {
    if (err instanceof CoachApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new CoachApiError(
        408,
        'timeout',
        'Coach request timed out. Please try again.',
        true
      );
    }
    throw new CoachApiError(
      0,
      'network_error',
      'Unable to reach the ExactRun AI Coach server. Check your connection and retry.',
      true
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchCoachStatus(): Promise<CoachServerStatus> {
  return coachFetch<CoachServerStatus>('/status', {
    method: 'GET',
    timeoutMs: 8000,
  });
}

export interface CoachChatApiResponse {
  reply: string;
  safetyFlag: boolean;
  offTopicRedirect: boolean;
  usedRecordedData: boolean;
  detectedLanguage?: string;
  assessmentReadyForPlan?: boolean;
  suggestedReplies?: string[];
  model?: string;
}

function buildCompactHistoryPayload(
  history: CoachMessage[],
  currentMessage: string
): Array<{ role: 'user' | 'assistant'; text: string; category?: string }> {
  const filtered = history
    .filter((m) => m.category !== 'error' && m.category !== 'intro' && m.deliveryStatus !== 'failed')
    .slice(-8);

  // Strip the current user message if the caller already appended it optimistically.
  const last = filtered[filtered.length - 1];
  const deduped =
    last && last.role === 'user' && last.text.trim() === currentMessage.trim()
      ? filtered.slice(0, -1)
      : filtered;

  return deduped.map((m) => ({
    role: m.role,
    text: m.text.slice(0, 1000),
    category: m.category,
  }));
}

export async function streamCoachChatMessage(params: {
  user: User | null;
  message: string;
  history: CoachMessage[];
  shareData: boolean;
  runContext: CoachRunContextSummary | null;
  progressionSummary?: CoachProgressionSummary | null;
  activePlanTitle?: string | null;
  activeScheduleSummary?: string | null;
  preferredLanguage?: string | null;
  signal?: AbortSignal;
  onMeta?: (meta: { detectedLanguage?: string; usedRecordedData?: boolean; model?: string }) => void;
  onDelta: (chunk: string) => void;
}): Promise<CoachChatApiResponse> {
  const controller = new AbortController();
  const timeoutMs = 45000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const headers = await buildAuthHeaders(params.user);
    const res = await fetch('/api/coach/chat/stream', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: params.message,
        history: buildCompactHistoryPayload(params.history, params.message),
        shareData: params.shareData,
        runContext: params.shareData ? params.runContext : null,
        progressionSummary: params.progressionSummary ?? null,
        activePlanTitle: params.activePlanTitle ?? null,
        activeScheduleSummary: params.activeScheduleSummary ?? null,
        preferredLanguage: params.preferredLanguage ?? null,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let payload: Record<string, unknown> | null = null;
      try {
        payload = (await res.json()) as Record<string, unknown>;
      } catch {
        payload = null;
      }
      const errorObj =
        payload?.error && typeof payload.error === 'object'
          ? (payload.error as Record<string, unknown>)
          : null;
      const code =
        typeof errorObj?.code === 'string' && errorObj.code
          ? errorObj.code
          : res.status === 429
            ? 'RATE_LIMITED'
            : 'coach_error';
      const message =
        typeof errorObj?.message === 'string' && errorObj.message.trim()
          ? errorObj.message.trim()
          : res.status === 429
            ? 'AI Coach rate limit reached. Please wait briefly and try again.'
            : 'Could not reach ExactRun AI Coach right now.';
      const headerRetry = res.headers.get('Retry-After');
      const retryAfterSec =
        typeof errorObj?.retryAfterSec === 'number'
          ? errorObj.retryAfterSec
          : headerRetry && /^\d+$/.test(headerRetry.trim())
            ? Number(headerRetry.trim())
            : undefined;
      throw new CoachApiError(
        res.status,
        code,
        message,
        code !== 'QUOTA_EXHAUSTED' && (res.status === 429 || res.status >= 502),
        retryAfterSec
      );
    }

    if (!res.body) {
      throw new CoachApiError(502, 'STREAM_UNSUPPORTED', 'Streaming response unavailable.', true);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let donePayload: CoachChatApiResponse | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx >= 0) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        sepIdx = buffer.indexOf('\n\n');

        let eventName = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
        }
        if (!dataStr) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (eventName === 'meta') {
          params.onMeta?.({
            detectedLanguage:
              typeof parsed.detectedLanguage === 'string' ? parsed.detectedLanguage : undefined,
            usedRecordedData: Boolean(parsed.usedRecordedData),
            model: typeof parsed.model === 'string' ? parsed.model : undefined,
          });
        } else if (eventName === 'delta') {
          if (typeof parsed.text === 'string' && parsed.text) {
            params.onDelta(parsed.text);
          }
        } else if (eventName === 'done') {
          donePayload = parsed as unknown as CoachChatApiResponse;
        } else if (eventName === 'error') {
          const code = typeof parsed.code === 'string' ? parsed.code : 'coach_error';
          const msg =
            typeof parsed.message === 'string'
              ? parsed.message
              : 'Coach response interrupted. Please retry.';
          const retryAfterSec =
            typeof parsed.retryAfterSec === 'number' ? parsed.retryAfterSec : undefined;
          throw new CoachApiError(
            code === 'QUOTA_EXHAUSTED' || code === 'RATE_LIMITED' ? 429 : 502,
            code,
            msg,
            code !== 'QUOTA_EXHAUSTED',
            retryAfterSec
          );
        }
      }
    }

    if (!donePayload) {
      throw new CoachApiError(
        502,
        'INCOMPLETE_STREAM',
        'Response stream ended before completing. Please retry.',
        true
      );
    }

    return donePayload;
  } catch (err) {
    if (err instanceof CoachApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new CoachApiError(
        408,
        params.signal?.aborted ? 'aborted' : 'timeout',
        params.signal?.aborted
          ? 'Response stopped.'
          : 'Coach request timed out. Please try again.',
        !params.signal?.aborted
      );
    }
    throw new CoachApiError(
      0,
      'network_error',
      'Unable to reach the ExactRun AI Coach server. Check your connection and retry.',
      true
    );
  } finally {
    window.clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function sendCoachChatMessage(params: {
  user: User | null;
  message: string;
  history: CoachMessage[];
  shareData: boolean;
  runContext: CoachRunContextSummary | null;
  progressionSummary?: CoachProgressionSummary | null;
  activePlanTitle?: string | null;
  activeScheduleSummary?: string | null;
  preferredLanguage?: string | null;
}): Promise<CoachChatApiResponse> {
  return coachFetch<CoachChatApiResponse>('/chat', {
    method: 'POST',
    user: params.user,
    body: {
      message: params.message,
      history: buildCompactHistoryPayload(params.history, params.message),
      shareData: params.shareData,
      runContext: params.shareData ? params.runContext : null,
      progressionSummary: params.progressionSummary ?? null,
      activePlanTitle: params.activePlanTitle ?? null,
      activeScheduleSummary: params.activeScheduleSummary ?? null,
      preferredLanguage: params.preferredLanguage ?? null,
    },
    timeoutMs: 45000,
  });
}

export interface CoachPlanApiResponse {
  plan: CoachTrainingPlan;
}

export async function generateCoachTrainingPlan(params: {
  user: User | null;
  intake: CoachIntakeInput;
  shareData: boolean;
  runContext: CoachRunContextSummary | null;
  progressionSummary?: CoachProgressionSummary | null;
}): Promise<CoachPlanApiResponse> {
  return coachFetch<CoachPlanApiResponse>('/plan', {
    method: 'POST',
    user: params.user,
    body: {
      intake: params.intake,
      shareData: params.shareData,
      runContext: params.shareData ? params.runContext : null,
      progressionSummary: params.progressionSummary ?? null,
    },
    timeoutMs: 70000,
  });
}

export interface CoachAnalyzeApiResponse {
  analysis: string;
  safetyFlag: boolean;
  usedRecordedData: boolean;
}

export async function requestCoachRunAnalysis(params: {
  user: User | null;
  focus?: string;
  preferredLanguage?: string | null;
  runContext: CoachRunContextSummary;
  progressionSummary?: CoachProgressionSummary | null;
}): Promise<CoachAnalyzeApiResponse> {
  return coachFetch<CoachAnalyzeApiResponse>('/analyze', {
    method: 'POST',
    user: params.user,
    body: {
      focus: params.focus ?? '',
      preferredLanguage: params.preferredLanguage ?? null,
      shareData: true,
      runContext: params.runContext,
      progressionSummary: params.progressionSummary ?? null,
    },
    timeoutMs: 50000,
  });
}

export async function submitCoachSessionCheckIn(params: {
  user: User | null;
  planTitle: string;
  session: CoachPlanSession;
  outcome: 'completed' | 'skipped';
  perceivedDifficulty: number;
  feedbackNote: string;
  preferredLanguage?: string | null;
  upcomingSessions: CoachPlanSession[];
  progressionSummary?: CoachProgressionSummary | null;
}): Promise<CoachCheckInResponse> {
  return coachFetch<CoachCheckInResponse>('/checkin', {
    method: 'POST',
    user: params.user,
    body: {
      planTitle: params.planTitle,
      session: {
        id: params.session.id,
        weekNumber: params.session.weekNumber,
        day: params.session.day,
        title: params.session.title,
        workoutType: params.session.workoutType,
        workoutFormat: params.session.workoutFormat,
        roundsSummary: params.session.roundsSummary,
        durationMin: params.session.durationMin,
        distanceKm: params.session.distanceKm,
        effortGuidance: params.session.effortGuidance,
      },
      outcome: params.outcome,
      sessionStatus: params.outcome,
      perceivedDifficulty: params.perceivedDifficulty,
      feedbackNote: params.feedbackNote,
      preferredLanguage: params.preferredLanguage ?? null,
      progressionSummary: params.progressionSummary ?? null,
      upcomingSessions: params.upcomingSessions.slice(0, 4).map((s) => ({
        id: s.id,
        weekNumber: s.weekNumber,
        day: s.day,
        title: s.title,
        workoutType: s.workoutType,
        durationMin: s.durationMin,
        distanceKm: s.distanceKm,
        effortGuidance: s.effortGuidance,
      })),
    },
    timeoutMs: 50000,
  });
}
