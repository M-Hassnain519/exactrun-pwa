import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CoachAdaptiveProposal,
  CoachCheckInResponse,
  CoachExperienceLevel,
  CoachGoalDistance,
  CoachIntakeInput,
  CoachMessage,
  CoachPlanPeriod,
  CoachPlanSession,
  CoachProgressionDecision,
  CoachServerStatus,
  CoachTab,
  CoachTrainingPlan,
  CoachWorkoutFormat,
} from '../types/coach';
import type {
  GamificationState,
  RunnerProfile,
  RunRecord,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';
import type { PersonalBestSummary } from '../utils/personalBests';
import {
  buildActiveScheduleCoachSummary,
  buildCoachProgressionSummary,
  buildCoachRunContext,
  clearCoachChatHistory,
  coachPlanToWeeklySchedule,
  computeCoachPlanProgress,
  detectLikelyLanguage,
  getUpcomingCoachSessions,
  loadCoachChatHistory,
  loadCoachDataConsent,
  saveCoachChatHistory,
  saveCoachDataConsent,
  validateCoachPlanForSchedule,
} from '../utils/coachStorage';
import { buildCoachTrendSummary, computePerformanceAnalytics } from '../utils/analytics';
import { getLocalDateKey } from '../utils/gamification';
import {
  CoachApiError,
  fetchCoachStatus,
  generateCoachTrainingPlan,
  streamCoachChatMessage,
  submitCoachSessionCheckIn,
} from '../utils/coachApiClient';
import { formatPace } from '../utils/gpsAccuracyEngine';
import { isPlanWeekAlreadyScheduled, WEEK_DAYS } from '../utils/weeklySchedule';
import { getPlanOriginLabel } from '../utils/unifiedSchedule';

interface CoachScreenProps {
  user: User | null;
  runs: RunRecord[];
  profile: RunnerProfile;
  personalBests: PersonalBestSummary;
  gamification: GamificationState;
  plans: CoachTrainingPlan[];
  weeklySchedule: WeeklySchedule | null;
  activePlanId?: string | null;
  activeWeekNumber?: number;
  todayDateKey?: string;
  onSavePlan: (plan: CoachTrainingPlan, options?: { activate?: boolean }) => void;
  onUpdatePlan: (plan: CoachTrainingPlan) => void;
  onDeletePlan: (planId: string) => void;
  onActivatePlanWeek?: (planId: string, weekNumber: number) => void;
  onApplyWeeklySchedule: (schedule: WeeklySchedule) => void;
  onOpenSchedule: () => void;
  onBack: () => void;
}

const SUGGESTED_STARTERS = [
  'Analyze my recent recorded runs',
  'How should I pace my next 2 km benchmark?',
  'Explain run-walk vs continuous running for beginners',
  'Mera running stamina kaise barhaon?',
];

const STYLE_PRESETS = [
  'Run-walk intervals',
  'Continuous easy running',
  'Time-based rounds',
  'Distance intervals',
  'Tempo & steady pace',
  'Mixed sessions',
];

const WORKOUT_BADGE_LABELS: Record<CoachPlanSession['workoutType'], string> = {
  easy: 'Easy',
  intervals: 'Intervals',
  tempo: 'Tempo',
  speed: 'Speed',
  long: 'Long',
  recovery: 'Recovery',
  assessment: 'Check-In',
  rest: 'Rest',
};

const WORKOUT_FORMAT_LABELS: Record<CoachWorkoutFormat, string> = {
  continuous: 'Continuous',
  run_walk: 'Run-Walk',
  distance_intervals: 'Distance Intervals',
  time_rounds: 'Time Rounds',
  tempo: 'Tempo',
  speed: 'Speed',
  easy_aerobic: 'Easy Aerobic',
  recovery: 'Recovery',
  assessment: 'Assessment',
  rest: 'Rest',
};

const PROGRESSION_DECISION_META: Record<
  CoachProgressionDecision,
  { label: string; cls: string }
> = {
  establish_baseline: {
    label: 'Baseline',
    cls: 'border-er-border bg-er-surface-muted text-er-secondary',
  },
  progress: {
    label: 'Progress',
    cls: 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg',
  },
  maintain: {
    label: 'Maintain',
    cls: 'border-er-border bg-er-surface-alt text-er-primary',
  },
  reduce: {
    label: 'Reduce Load',
    cls: 'border-er-warning-border bg-er-warning-bg text-er-warning-fg',
  },
};

function renderFormattedText(text: string, isUser = false) {
  const lines = text.split('\n');
  const blocks: Array<{ kind: 'paragraph' | 'bullets'; items: string[] }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const bulletMatch = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bulletMatch) {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === 'bullets') {
        last.items.push(bulletMatch[1]);
      } else {
        blocks.push({ kind: 'bullets', items: [bulletMatch[1]] });
      }
    } else {
      blocks.push({ kind: 'paragraph', items: [line] });
    }
  }

  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed sm:text-sm">
      {blocks.map((block, idx) =>
        block.kind === 'bullets' ? (
          <ul
            key={idx}
            className={`space-y-1.5 pl-4 ${isUser ? 'text-er-brand-fg' : 'text-er-secondary'}`}
          >
            {block.items.map((item, i) => (
              <li
                key={i}
                className={`list-disc ${isUser ? 'marker:text-er-brand-fg' : 'marker:text-er-brand'}`}
              >
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <p key={idx}>{block.items[0]}</p>
        )
      )}
    </div>
  );
}

function getDayShortLabel(day: WeekDayKey): string {
  return WEEK_DAYS.find((d) => d.key === day)?.shortLabel ?? day.toUpperCase();
}

export function CoachScreen({
  user,
  runs,
  profile,
  personalBests,
  gamification,
  plans,
  weeklySchedule,
  activePlanId = null,
  activeWeekNumber = 1,
  todayDateKey,
  onSavePlan,
  onUpdatePlan,
  onDeletePlan,
  onActivatePlanWeek,
  onApplyWeeklySchedule,
  onOpenSchedule,
  onBack,
}: CoachScreenProps) {
  const uid = user?.uid ?? null;

  const [activeTab, setActiveTab] = useState<CoachTab>('chat');
  const [serverStatus, setServerStatus] = useState<CoachServerStatus | null>(null);
  const [dataConsent, setDataConsent] = useState<boolean>(() => loadCoachDataConsent(uid));
  const [messages, setMessages] = useState<CoachMessage[]>(() => loadCoachChatHistory(uid));
  const [chatInput, setChatInput] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<string | null>(null);
  const [chatError, setChatError] = useState<{
    message: string;
    code?: string;
    retryMsgId?: string;
    retryText?: string;
    retryAfterSec?: number;
  } | null>(null);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  // Synchronous locks to prevent duplicate simultaneous API submissions
  const sendingRef = useRef(false);
  const generatingRef = useRef(false);
  const streamAbortRef = useRef<AbortController | null>(null);

  // Plan Builder 3-step progressive assessment state
  const [builderStep, setBuilderStep] = useState<1 | 2 | 3>(1);
  const [period, setPeriod] = useState<CoachPlanPeriod>('weekly');
  const [experience, setExperience] = useState<CoachExperienceLevel>('beginner');
  const [goalDistance, setGoalDistance] = useState<CoachGoalDistance>('5km');
  const [goalNote, setGoalNote] = useState('');
  const [comfortableAbility, setComfortableAbility] = useState('');
  const [longestComfortableRun, setLongestComfortableRun] = useState('');
  const [preferredStyle, setPreferredStyle] = useState('');
  const [availableDays, setAvailableDays] = useState<WeekDayKey[]>([
    'tue',
    'thu',
    'sat',
  ]);
  const [availableMinutes, setAvailableMinutes] = useState(35);
  const [injuriesNote, setInjuriesNote] = useState('');
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [draftPlan, setDraftPlan] = useState<CoachTrainingPlan | null>(null);
  const [planError, setPlanError] = useState<{ message: string; isQuota?: boolean } | null>(null);

  // Saved plans & adaptive check-in state
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    plans[0]?.id ?? null
  );
  const [checkInTarget, setCheckInTarget] = useState<{
    planId: string;
    session: CoachPlanSession;
    outcome: 'completed' | 'skipped';
  } | null>(null);
  const [checkInRpe, setCheckInRpe] = useState(5);
  const [checkInNote, setCheckInNote] = useState('');
  const [isSubmittingCheckIn, setIsSubmittingCheckIn] = useState(false);
  const [checkInResult, setCheckInResult] = useState<{
    planId: string;
    sessionId: string;
    response: CoachCheckInResponse;
  } | null>(null);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);
  const [confirmApplyWeek, setConfirmApplyWeek] = useState<{
    planId: string;
    weekNumber: number;
    isDuplicate: boolean;
  } | null>(null);
  const [scheduleAppliedBanner, setScheduleAppliedBanner] = useState<string | null>(null);
  const [scheduleApplyError, setScheduleApplyError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const [viewportStyle, setViewportStyle] = useState<{
    height: string;
    top: string;
  } | null>(null);

  // Abort active stream on unmount
  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  // Lock outer document scroll while CoachScreen is mounted so the header & tabs
  // never scroll off-screen on Android Chrome / mobile WebView.
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  // Sync shell height & top offset to visualViewport so Android software keyboard
  // keeps the composer visible above the keyboard and restores cleanly on close.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const updateViewport = () => {
      const keyboardOrZoomActive =
        Math.abs(vv.height - window.innerHeight) > 4 || vv.offsetTop > 0;
      if (keyboardOrZoomActive) {
        setViewportStyle({
          height: `${Math.round(vv.height)}px`,
          top: `${Math.round(vv.offsetTop)}px`,
        });
      } else {
        setViewportStyle(null);
      }

      if (activeTab === 'chat' && shouldAutoScrollRef.current && chatScrollRef.current) {
        const el = chatScrollRef.current;
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    };

    updateViewport();
    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [activeTab]);

  // Auto-grow the message composer up to max height without vertical clipping.
  useEffect(() => {
    if (activeTab !== 'chat') return;
    const el = composerRef.current;
    if (!el) return;
    const minPx = 44;
    const maxPx = 132;
    el.style.height = 'auto';
    const borderY = Math.max(0, el.offsetHeight - el.clientHeight);
    const contentHeight = el.scrollHeight + borderY;
    const nextHeight = Math.min(contentHeight, maxPx);
    el.style.height = `${Math.max(minPx, nextHeight)}px`;
    el.style.overflowY = contentHeight > maxPx ? 'auto' : 'hidden';
  }, [chatInput, activeTab]);

  // Reset account-scoped chat & consent whenever signed-in UID changes
  useEffect(() => {
    streamAbortRef.current?.abort();
    sendingRef.current = false;
    setIsSendingChat(false);
    setStreamingText('');
    setMessages(loadCoachChatHistory(uid));
    setDataConsent(loadCoachDataConsent(uid));
    setDraftPlan(null);
    setChatError(null);
    setCheckInResult(null);
  }, [uid]);

  useEffect(() => {
    if (!selectedPlanId && plans.length > 0) {
      setSelectedPlanId(plans[0].id);
    } else if (selectedPlanId && !plans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(plans[0]?.id ?? null);
    }
  }, [plans, selectedPlanId]);

  useEffect(() => {
    let active = true;
    fetchCoachStatus()
      .then((status) => {
        if (active) setServerStatus(status);
      })
      .catch(() => {
        if (active) {
          setServerStatus({
            configured: false,
            model: 'gemini-3.5-flash-lite',
            maxRequestsPerWindow: 0,
            quotaAvailable: false,
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 96;
  };

  useEffect(() => {
    if (activeTab !== 'chat') return;
    const el = chatScrollRef.current;
    if (!el) return;
    // Scroll only the inner chat container (never outer document scrollIntoView)
    // and avoid yanking the user down when they manually scrolled up to read history.
    if (shouldAutoScrollRef.current) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: streamingText ? 'auto' : 'smooth',
      });
    }
  }, [messages, streamingText, isSendingChat, activeTab]);

  const resolvedTodayDateKey = todayDateKey || getLocalDateKey();

  const coachTrendSummary = useMemo(() => {
    const analytics = computePerformanceAnalytics(runs, personalBests, {
      referenceDateKey: resolvedTodayDateKey,
      currentStreak: gamification.currentStreak,
      longestStreak: gamification.maxStreak,
    });
    return buildCoachTrendSummary(analytics);
  }, [runs, personalBests, resolvedTodayDateKey, gamification.currentStreak, gamification.maxStreak]);

  const runContext = useMemo(
    () => buildCoachRunContext(runs, profile, personalBests, gamification, coachTrendSummary),
    [runs, profile, personalBests, gamification, coachTrendSummary]
  );

  const progressionSummary = useMemo(
    () => buildCoachProgressionSummary(plans),
    [plans]
  );

  const activeUnifiedPlan = useMemo(
    () => (activePlanId ? plans.find((p) => p.id === activePlanId) ?? null : null),
    [plans, activePlanId]
  );

  const activeScheduleSummary = useMemo(
    () => buildActiveScheduleCoachSummary(weeklySchedule, activeUnifiedPlan, resolvedTodayDateKey),
    [weeklySchedule, activeUnifiedPlan, resolvedTodayDateKey]
  );

  const activePlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId]
  );

  const handleToggleConsent = () => {
    const next = !dataConsent;
    setDataConsent(next);
    saveCoachDataConsent(uid, next);
  };

  const handleStopStream = () => {
    streamAbortRef.current?.abort();
  };

  const handleSendMessage = async (overrideText?: string, retryMsgId?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || sendingRef.current) return;

    sendingRef.current = true;
    shouldAutoScrollRef.current = true;
    setChatError(null);
    setConfirmClearChat(false);
    if (!overrideText) setChatInput('');

    const detectedLang = detectLikelyLanguage(text);
    const activeLang = detectedLang !== 'en' ? detectedLang : preferredLanguage;
    if (detectedLang !== 'en') {
      setPreferredLanguage(detectedLang);
    }

    const userMsgId = retryMsgId ?? `user_${Date.now()}`;
    const userMsg: CoachMessage = {
      id: userMsgId,
      role: 'user',
      text,
      createdAtIso: new Date().toISOString(),
      category: 'chat',
      detectedLanguage: detectedLang,
      deliveryStatus: 'sent',
    };

    const priorHistory = retryMsgId
      ? messages.filter((m) => m.id !== retryMsgId)
      : messages;
    const nextHistory = retryMsgId
      ? messages.map((m) => (m.id === retryMsgId ? userMsg : m))
      : [...messages, userMsg];

    setMessages(saveCoachChatHistory(uid, nextHistory));
    setIsSendingChat(true);
    setStreamingText('');

    const abortController = new AbortController();
    streamAbortRef.current = abortController;

    let accumulated = '';
    try {
      const response = await streamCoachChatMessage({
        user,
        message: text,
        // Send ONLY prior turns — backend appends `message` once (no duplicate tokens!).
        history: priorHistory,
        shareData: dataConsent,
        runContext: dataConsent ? runContext : null,
        progressionSummary,
        activePlanTitle: activeUnifiedPlan?.title ?? null,
        activeScheduleSummary,
        preferredLanguage: activeLang,
        signal: abortController.signal,
        onMeta: (meta) => {
          if (meta.detectedLanguage) {
            setPreferredLanguage(meta.detectedLanguage);
          }
        },
        onDelta: (chunk) => {
          accumulated += chunk;
          setStreamingText(accumulated);
        },
      });

      if (response.detectedLanguage) {
        setPreferredLanguage(response.detectedLanguage);
      }

      const assistantMsg: CoachMessage = {
        id: `coach_${Date.now()}`,
        role: 'assistant',
        text: response.reply,
        createdAtIso: new Date().toISOString(),
        category: 'chat',
        safetyFlag: response.safetyFlag,
        offTopicRedirect: response.offTopicRedirect,
        usedRecordedData: response.usedRecordedData,
        detectedLanguage: response.detectedLanguage,
        assessmentReadyForPlan: response.assessmentReadyForPlan,
        suggestedReplies: response.suggestedReplies,
      };
      setMessages(saveCoachChatHistory(uid, [...nextHistory, assistantMsg]));
    } catch (err) {
      const apiErr =
        err instanceof CoachApiError
          ? err
          : new CoachApiError(0, 'network_error', 'Unable to contact AI Coach right now.', true);

      // If user manually stopped mid-stream and partial text exists, keep the partial reply gracefully.
      if (apiErr.code === 'aborted' && accumulated.trim().length > 0) {
        const partialMsg: CoachMessage = {
          id: `coach_${Date.now()}`,
          role: 'assistant',
          text: `${accumulated.trim()} [stopped]`,
          createdAtIso: new Date().toISOString(),
          category: 'chat',
          usedRecordedData: dataConsent,
        };
        setMessages(saveCoachChatHistory(uid, [...nextHistory, partialMsg]));
      } else {
        // Keep the user's message visible with failed status so nothing is lost.
        const failedHistory = nextHistory.map((m) =>
          m.id === userMsgId ? { ...m, deliveryStatus: 'failed' as const } : m
        );
        setMessages(saveCoachChatHistory(uid, failedHistory));
        if (apiErr.code !== 'aborted') {
          setChatError({
            message: apiErr.message,
            code: apiErr.code,
            retryMsgId: userMsgId,
            retryText: apiErr.code === 'QUOTA_EXHAUSTED' ? undefined : text,
            retryAfterSec: apiErr.retryAfterSec,
          });
        }
      }
    } finally {
      sendingRef.current = false;
      streamAbortRef.current = null;
      setStreamingText('');
      setIsSendingChat(false);
    }
  };

  const handleClearChat = () => {
    streamAbortRef.current?.abort();
    const fresh = clearCoachChatHistory(uid);
    setMessages(fresh);
    setChatError(null);
    setStreamingText('');
    setConfirmClearChat(false);
  };

  const handleToggleDay = (day: WeekDayKey) => {
    setAvailableDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleNextBuilderStep = () => {
    setIntakeError(null);
    if (builderStep === 2 && availableDays.length === 0) {
      setIntakeError('Select at least one training day per week before continuing.');
      return;
    }
    setBuilderStep((prev) => (prev < 3 ? ((prev + 1) as 1 | 2 | 3) : prev));
  };

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generatingRef.current) return;

    setIntakeError(null);
    setPlanError(null);
    setScheduleApplyError(null);

    if (availableDays.length === 0) {
      setBuilderStep(2);
      setIntakeError('Select at least one training day per week.');
      return;
    }
    if (!Number.isFinite(availableMinutes) || availableMinutes < 15 || availableMinutes > 120) {
      setBuilderStep(2);
      setIntakeError('Available time per session must be between 15 and 120 minutes.');
      return;
    }

    const langProbe = `${goalNote} ${comfortableAbility} ${preferredStyle} ${injuriesNote}`;
    const detectedIntakeLang = detectLikelyLanguage(langProbe);
    const intakeLang =
      detectedIntakeLang !== 'en' ? detectedIntakeLang : preferredLanguage ?? undefined;

    const intake: CoachIntakeInput = {
      period,
      experience,
      goalDistance,
      goalNote: goalNote.trim().slice(0, 260),
      comfortableAbility: comfortableAbility.trim().slice(0, 200),
      longestComfortableRun: longestComfortableRun.trim().slice(0, 120) || undefined,
      preferredStyle: preferredStyle.trim().slice(0, 160) || undefined,
      preferredLanguage: intakeLang,
      availableDays,
      availableMinutesPerSession: Math.round(availableMinutes),
      injuriesOrLimitations: injuriesNote.trim().slice(0, 260),
    };

    generatingRef.current = true;
    setIsGeneratingPlan(true);
    try {
      const { plan } = await generateCoachTrainingPlan({
        user,
        intake,
        shareData: dataConsent,
        runContext: dataConsent ? runContext : null,
        progressionSummary,
      });
      setDraftPlan({ ...plan, status: 'draft' });
    } catch (err) {
      const apiErr = err instanceof CoachApiError ? err : null;
      setPlanError({
        message: apiErr
          ? apiErr.message
          : 'Could not generate a training plan right now. Please try again.',
        isQuota: apiErr?.code === 'QUOTA_EXHAUSTED',
      });
    } finally {
      generatingRef.current = false;
      setIsGeneratingPlan(false);
    }
  };

  // Direct local + cloud save — ZERO additional Gemini API calls.
  const handleApplyWeekToSchedule = (plan: CoachTrainingPlan, weekNumber: number) => {
    setScheduleApplyError(null);
    const validation = validateCoachPlanForSchedule(plan, weekNumber);
    if (!validation.valid) {
      setScheduleApplyError(validation.error);
      setScheduleAppliedBanner(null);
      setConfirmApplyWeek(null);
      return;
    }

    if (onActivatePlanWeek) {
      onActivatePlanWeek(plan.id, weekNumber);
    } else {
      const nextSchedule = coachPlanToWeeklySchedule(plan, weekNumber);
      onApplyWeeklySchedule(nextSchedule);
    }
    setConfirmApplyWeek(null);
    setScheduleAppliedBanner(
      `Week ${weekNumber} of "${plan.title}" is now active on Home & Profile${
        user ? ' and synced to your account' : ' on this device'
      }.`
    );
  };

  const handleApproveDraftPlan = (activateImmediately = false) => {
    if (!draftPlan) return;
    const nowIso = new Date().toISOString();
    const approved: CoachTrainingPlan = {
      ...draftPlan,
      status: 'approved',
      updatedAtIso: nowIso,
    };
    const hasDifferentActivePlan = Boolean(activePlanId && activePlanId !== approved.id);
    const shouldActivate = activateImmediately || !hasDifferentActivePlan;
    onSavePlan(approved, { activate: shouldActivate });
    setSelectedPlanId(approved.id);
    setDraftPlan(null);
    setActiveTab('plans');
    setScheduleAppliedBanner(
      shouldActivate
        ? `"${approved.title}" approved and synced directly to Home & Profile.`
        : `"${approved.title}" saved in My Plans. Your current active schedule was kept unchanged.`
    );
  };

  const handleUndoSessionStatus = (plan: CoachTrainingPlan, sessionId: string) => {
    const nowIso = new Date().toISOString();
    const updatedSessions = plan.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            status: 'upcoming' as const,
            completedAtIso: null,
            completedDateKey: null,
            perceivedDifficulty: null,
            feedbackNote: null,
          }
        : s
    );
    onUpdatePlan({
      ...plan,
      sessions: updatedSessions,
      updatedAtIso: nowIso,
    });
  };

  const handleSubmitCheckIn = async () => {
    if (!checkInTarget || isSubmittingCheckIn) return;
    const targetPlan = plans.find((p) => p.id === checkInTarget.planId);
    if (!targetPlan) return;

    const now = new Date();
    const nowIso = now.toISOString();
    const localDateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const trimmedNote = checkInNote.trim().slice(0, 300);

    const updatedSessions = targetPlan.sessions.map((s) =>
      s.id === checkInTarget.session.id
        ? {
            ...s,
            status: checkInTarget.outcome,
            completedAtIso: checkInTarget.outcome === 'completed' ? nowIso : null,
            completedDateKey: localDateKey,
            perceivedDifficulty: checkInRpe,
            feedbackNote: trimmedNote || null,
          }
        : s
    );

    const updatedPlan: CoachTrainingPlan = {
      ...targetPlan,
      sessions: updatedSessions,
      updatedAtIso: nowIso,
    };

    onUpdatePlan(updatedPlan);
    setCheckInError(null);
    setIsSubmittingCheckIn(true);

    try {
      const upcoming = getUpcomingCoachSessions(updatedPlan, 4);
      const response = await submitCoachSessionCheckIn({
        user,
        planTitle: updatedPlan.title,
        session: {
          ...checkInTarget.session,
          status: checkInTarget.outcome,
        },
        outcome: checkInTarget.outcome,
        perceivedDifficulty: checkInRpe,
        feedbackNote: trimmedNote,
        preferredLanguage: preferredLanguage ?? updatedPlan.language ?? null,
        upcomingSessions: upcoming,
        progressionSummary: buildCoachProgressionSummary(
          plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p))
        ),
      });

      setCheckInResult({
        planId: updatedPlan.id,
        sessionId: checkInTarget.session.id,
        response,
      });
      setCheckInTarget(null);
      setCheckInNote('');
    } catch (err) {
      setCheckInError(
        err instanceof CoachApiError
          ? `Session saved. Coach feedback could not be loaded: ${err.message}`
          : 'Session saved. Coach feedback is temporarily unavailable.'
      );
      setCheckInTarget(null);
    } finally {
      setIsSubmittingCheckIn(false);
    }
  };

  const handleApplyProposal = (planId: string, proposal: CoachAdaptiveProposal) => {
    const targetPlan = plans.find((p) => p.id === planId);
    if (!targetPlan) return;

    const updatedSessions = targetPlan.sessions.map((s) => {
      if (s.id !== proposal.sessionId) return s;
      return {
        ...s,
        durationMin:
          typeof proposal.suggestedDurationMin === 'number' && proposal.suggestedDurationMin >= 10
            ? Math.min(180, Math.round(proposal.suggestedDurationMin))
            : s.durationMin,
        distanceKm:
          proposal.suggestedDistanceKm !== undefined
            ? proposal.suggestedDistanceKm
            : s.distanceKm,
        effortGuidance: proposal.suggestedEffortGuidance
          ? proposal.suggestedEffortGuidance.slice(0, 140)
          : s.effortGuidance,
        workoutType: proposal.suggestedWorkoutType ?? s.workoutType,
      };
    });

    onUpdatePlan({
      ...targetPlan,
      sessions: updatedSessions,
      updatedAtIso: new Date().toISOString(),
    });
    setCheckInResult(null);
  };

  const tabs: Array<{ id: CoachTab; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'planner', label: 'Plan Builder', icon: Compass },
    { id: 'plans', label: `My Plans${plans.length > 0 ? ` (${plans.length})` : ''}`, icon: ClipboardList },
  ];

  const isServerUnconfigured = serverStatus !== null && !serverStatus.configured;
  const isQuotaNotice = serverStatus?.configured && serverStatus.quotaAvailable === false;

  const statusBanners = (
    <>
      {isServerUnconfigured && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2.5 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-3 text-xs text-er-warning-fg"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">AI Coach backend is not configured yet</p>
            <p className="leading-relaxed opacity-90">
              Set the server-side <code className="font-mono">GEMINI_API_KEY</code> environment
              variable and restart the server to enable live coaching. Existing saved plans and
              schedule saving still work locally.
            </p>
          </div>
        </div>
      )}

      {isQuotaNotice && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2.5 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-3 text-xs text-er-warning-fg"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            The configured Gemini API quota is temporarily exhausted. Saved plans and{' '}
            <span className="font-semibold">Add to My Schedule</span> continue to work without AI
            requests.
          </p>
        </div>
      )}
    </>
  );

  return (
    <div
      style={viewportStyle ?? undefined}
      className="fixed inset-x-0 top-0 z-20 flex h-[100dvh] flex-col overflow-hidden bg-er-bg text-er-primary"
    >
      {/* Fixed Top Header & Navigation Tabs */}
      <header className="z-30 shrink-0 border-b border-er-border bg-er-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Run Home"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md border border-er-border bg-er-surface-muted text-er-primary transition-colors hover:border-er-brand-border hover:text-er-brand-soft-fg"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
                <h1 className="truncate font-display text-base font-bold tracking-tight text-er-primary sm:text-lg">
                  ExactRun AI Coach
                </h1>
              </div>
              <p className="truncate text-[11px] text-er-muted">
                Running-only guidance · {user ? 'Account synced' : 'Device-local mode'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleConsent}
            aria-pressed={dataConsent}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-er-md border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              dataConsent
                ? 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg'
                : 'border-er-border bg-er-surface-muted text-er-muted'
            }`}
          >
            {dataConsent ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {dataConsent ? 'Run Data On' : 'Run Data Off'}
            </span>
            <span className="sm:hidden">{dataConsent ? 'Data On' : 'Data Off'}</span>
          </button>
        </div>

        {/* 3 Clearly Separated Main Experiences: Chat | Plan Builder | My Plans */}
        <nav
          aria-label="AI Coach sections"
          className="mx-auto grid w-full max-w-4xl grid-cols-3 gap-1.5 px-4 pb-2.5 sm:px-6"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={selected ? 'page' : undefined}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-er-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg'
                    : 'border-transparent bg-transparent text-er-muted hover:bg-er-surface-muted hover:text-er-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content (locked viewport; only inner pane scrolls) */}
      <main className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden">
        {/* A. CHAT TAB (Conversational AI Coach with Streaming) */}
        {activeTab === 'chat' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-2.5 pb-1.5 text-xs text-er-muted sm:px-6">
              <span className="truncate">
                {dataConsent
                  ? `Sharing summary (${runContext.totalRuns} runs${runContext.avgPaceSecPerKm ? `, avg ${formatPace(runContext.avgPaceSecPerKm)}/km` : ''})`
                  : 'Run data sharing is off · Uses only what you type'}
              </span>
              {confirmClearChat ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="rounded-sm bg-er-error-solid px-2 py-1 text-[11px] font-semibold text-white hover:bg-er-error-solid-hover"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="rounded-sm border border-er-border bg-er-surface px-2 py-1 text-[11px] text-er-secondary"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(true)}
                  className="shrink-0 text-[11px] font-semibold text-er-muted hover:text-er-primary"
                >
                  Clear chat
                </button>
              )}
            </div>

            {/* Messages Stream (sole vertical scroll region in Chat) */}
            <div
              ref={chatScrollRef}
              onScroll={handleChatScroll}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pt-1 pb-3 sm:px-6"
            >
              {statusBanners}
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isFailed = isUser && msg.deliveryStatus === 'failed';
                const isLatestAssistant =
                  !isUser && idx === messages.length - 1 && !isSendingChat;

                return (
                  <div key={msg.id} className="space-y-2">
                    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div
                        dir="auto"
                        className={`max-w-[90%] rounded-er-lg px-4 py-3 sm:max-w-[82%] ${
                          isUser
                            ? isFailed
                              ? 'border border-er-error-border bg-er-brand/80 text-er-brand-fg shadow-er-card'
                              : 'bg-er-brand text-er-brand-fg shadow-er-card'
                            : 'border border-er-border bg-er-surface text-er-primary shadow-er-card'
                        }`}
                      >
                        {!isUser && (
                          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-er-brand-soft-fg">
                            <span>ExactRun AI Coach</span>
                            {msg.usedRecordedData && (
                              <span className="rounded-sm border border-er-brand-border bg-er-brand-soft px-1.5 py-0.5 text-[9px] text-er-brand-soft-fg">
                                Used Recorded Runs
                              </span>
                            )}
                            {msg.offTopicRedirect && (
                              <span className="rounded-sm border border-er-border bg-er-surface-muted px-1.5 py-0.5 text-[9px] text-er-secondary">
                                Running Focus
                              </span>
                            )}
                            {msg.safetyFlag && (
                              <span className="rounded-sm border border-er-warning-border bg-er-warning-bg px-1.5 py-0.5 text-[9px] text-er-warning-fg">
                                Safety Guidance
                              </span>
                            )}
                          </div>
                        )}
                        {renderFormattedText(msg.text, isUser)}
                        {isFailed && (
                          <div className="mt-2 flex items-center justify-end gap-2 border-t border-er-brand-fg/25 pt-1.5 text-[11px]">
                            <span className="opacity-90">Not delivered</span>
                            <button
                              type="button"
                              onClick={() => void handleSendMessage(msg.text, msg.id)}
                              disabled={isSendingChat}
                              className="rounded-er-sm bg-er-surface px-2 py-0.5 font-semibold text-er-error-fg hover:opacity-90 disabled:opacity-50"
                            >
                              Retry
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {isLatestAssistant &&
                      msg.suggestedReplies &&
                      msg.suggestedReplies.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pl-1">
                          {msg.suggestedReplies.slice(0, 3).map((reply) => (
                            <button
                              key={reply}
                              type="button"
                              dir="auto"
                              disabled={isSendingChat}
                              onClick={() => void handleSendMessage(reply)}
                              className="rounded-er-md border border-er-brand-border bg-er-brand-soft/60 px-3 py-1.5 text-left text-xs font-medium text-er-brand-soft-fg transition-colors hover:bg-er-brand-soft disabled:opacity-50"
                            >
                              {reply}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })}

              {/* Live Streaming Assistant Bubble */}
              {isSendingChat && (
                <div className="flex justify-start">
                  <div
                    dir="auto"
                    className="max-w-[90%] rounded-er-lg border border-er-brand-border bg-er-surface px-4 py-3 text-er-primary shadow-er-card sm:max-w-[82%]"
                  >
                    <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-er-brand-soft-fg">
                      <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span>{streamingText ? 'Coach is replying…' : 'Coach is thinking…'}</span>
                    </div>
                    {streamingText ? (
                      renderFormattedText(streamingText, false)
                    ) : (
                      <div className="space-y-1.5 py-1">
                        <div className="h-2.5 w-44 animate-pulse rounded-sm bg-er-surface-muted" />
                        <div className="h-2.5 w-32 animate-pulse rounded-sm bg-er-surface-muted" />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-error-border bg-er-error-bg px-3.5 py-2.5 text-xs text-er-error-fg"
                >
                  <span className="flex-1 leading-relaxed">{chatError.message}</span>
                  {chatError.retryText && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleSendMessage(chatError.retryText, chatError.retryMsgId)
                      }
                      className="shrink-0 rounded-er-sm border border-er-error-border bg-er-surface px-2.5 py-1 text-[11px] font-semibold text-er-error-fg hover:opacity-90"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
              {/* Suggested Starters inside scroll pane so keyboard doesn't squeeze composer */}
              {messages.length <= 2 && !isSendingChat && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {SUGGESTED_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void handleSendMessage(starter)}
                      disabled={isSendingChat}
                      className="rounded-er-md border border-er-border bg-er-surface px-3 py-2 text-left text-xs text-er-secondary shadow-er-card transition-colors hover:border-er-brand-border hover:bg-er-brand-soft hover:text-er-brand-soft-fg disabled:opacity-50"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              )}

              <div ref={chatEndRef} className="h-1 shrink-0" />
            </div>

            {/* Fixed Bottom Composer (stays above Android keyboard & system nav bar) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="shrink-0 border-t border-er-border bg-er-surface/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:px-6"
            >
              <div className="flex items-end gap-2">
                <label htmlFor="coach-chat-input" className="sr-only">
                  Message ExactRun AI Coach
                </label>
                <textarea
                  ref={composerRef}
                  id="coach-chat-input"
                  rows={1}
                  maxLength={1200}
                  dir="auto"
                  enterKeyHint="send"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onFocus={() => {
                    if (shouldAutoScrollRef.current && chatScrollRef.current) {
                      window.setTimeout(() => {
                        const el = chatScrollRef.current;
                        if (el && shouldAutoScrollRef.current) {
                          el.scrollTop = el.scrollHeight;
                        }
                      }, 150);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  placeholder="Ask your running coach…"
                  className="m-0 box-border block min-h-[44px] max-h-[132px] w-full min-w-0 flex-1 resize-none appearance-none rounded-er-md border border-er-border bg-er-surface-alt px-3.5 py-[10px] text-[15px] leading-[22px] text-er-primary placeholder:leading-[22px] placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                />
                {isSendingChat ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    aria-label="Stop response"
                    className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-er-md border border-er-border bg-er-surface-muted text-er-primary transition-colors hover:border-er-error-border hover:text-er-error-fg"
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || isSendingChat}
                    aria-label="Send message"
                    className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-er-md bg-er-brand text-er-brand-fg transition-colors hover:bg-er-brand-hover disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {/* B. PLAN BUILDER TAB (Dedicated 3-Step Progressive Assessment — Not Chat) */}
        {activeTab === 'planner' && (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
            {statusBanners}
            <form
              onSubmit={handleGeneratePlan}
              className="space-y-5 rounded-er-lg border border-er-border bg-er-surface p-4 shadow-er-card sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-er-primary">
                    Personal Training Plan Builder
                  </h2>
                  <p className="mt-1 text-xs text-er-muted">
                    Complete this quick 3-step assessment so your plan matches your actual ability,
                    preferred format, and available schedule.
                  </p>
                </div>
                <span className="rounded-sm border border-er-brand-border bg-er-brand-soft px-2.5 py-1 font-mono text-[11px] font-semibold text-er-brand-soft-fg">
                  Step {builderStep} of 3
                </span>
              </div>

              {/* Step Progress Bar */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { num: 1 as const, title: 'Goal & Ability' },
                  { num: 2 as const, title: 'Days & Style' },
                  { num: 3 as const, title: 'Review & Build' },
                ].map((s) => (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => {
                      setIntakeError(null);
                      setBuilderStep(s.num);
                    }}
                    className={`rounded-er-sm border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                      builderStep === s.num
                        ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                        : builderStep > s.num
                          ? 'border-er-brand-border/60 bg-er-surface-alt text-er-primary'
                          : 'border-er-border bg-er-surface-alt text-er-muted'
                    }`}
                  >
                    <span className="mr-1 font-mono">{s.num}.</span>
                    {s.title}
                  </button>
                ))}
              </div>

              {/* Step 1: Goal & Ability */}
              {builderStep === 1 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label htmlFor="pb-period" className="text-xs font-semibold text-er-secondary">
                        Plan Horizon
                      </label>
                      <select
                        id="pb-period"
                        value={period}
                        onChange={(e) => setPeriod(e.target.value as CoachPlanPeriod)}
                        className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary focus:border-er-brand focus:outline-none"
                      >
                        <option value="daily">Daily Session</option>
                        <option value="weekly">Weekly Plan (1 wk)</option>
                        <option value="monthly">Monthly Plan (4 wks)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pb-goal" className="text-xs font-semibold text-er-secondary">
                        Main Goal
                      </label>
                      <select
                        id="pb-goal"
                        value={goalDistance}
                        onChange={(e) => setGoalDistance(e.target.value as CoachGoalDistance)}
                        className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary focus:border-er-brand focus:outline-none"
                      >
                        <option value="1km">1 km</option>
                        <option value="2km">2 km Benchmark</option>
                        <option value="5km">5 km</option>
                        <option value="10km">10 km</option>
                        <option value="general">General Fitness / Stamina</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="pb-exp" className="text-xs font-semibold text-er-secondary">
                        Experience Level
                      </label>
                      <select
                        id="pb-exp"
                        value={experience}
                        onChange={(e) => setExperience(e.target.value as CoachExperienceLevel)}
                        className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary focus:border-er-brand focus:outline-none"
                      >
                        <option value="beginner">Beginner</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="advanced">Advanced</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="coach-longest-run" className="text-xs font-semibold text-er-secondary">
                        Longest Comfortable Continuous Run
                      </label>
                      <input
                        id="coach-longest-run"
                        type="text"
                        maxLength={120}
                        dir="auto"
                        value={longestComfortableRun}
                        onChange={(e) => setLongestComfortableRun(e.target.value)}
                        placeholder="e.g. 10 min nonstop or 1.5 km easy"
                        className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="coach-ability" className="text-xs font-semibold text-er-secondary">
                        Current Comfortable Pace / Ability (optional)
                      </label>
                      <input
                        id="coach-ability"
                        type="text"
                        maxLength={200}
                        dir="auto"
                        value={comfortableAbility}
                        onChange={(e) => setComfortableAbility(e.target.value)}
                        placeholder="e.g. Easy jog at ~7:00/km, breathing gets heavy fast"
                        className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="coach-goal-note" className="text-xs font-semibold text-er-secondary">
                      Specific Goal or Context (optional)
                    </label>
                    <input
                      id="coach-goal-note"
                      type="text"
                      maxLength={260}
                      dir="auto"
                      value={goalNote}
                      onChange={(e) => setGoalNote(e.target.value)}
                      placeholder="e.g. Build steady stamina without burning out"
                      className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Step 2: Available Days, Time & Training Style */}
              {builderStep === 2 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-er-secondary">
                      Available Training Days ({availableDays.length} selected)
                    </span>
                    <div className="grid grid-cols-7 gap-1.5">
                      {WEEK_DAYS.map((day) => {
                        const selected = availableDays.includes(day.key);
                        return (
                          <button
                            key={day.key}
                            type="button"
                            onClick={() => handleToggleDay(day.key)}
                            aria-pressed={selected}
                            className={`min-h-[44px] rounded-er-md border text-[11px] font-semibold transition-colors ${
                              selected
                                ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                                : 'border-er-border bg-er-surface-alt text-er-muted hover:text-er-primary'
                            }`}
                          >
                            {day.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="coach-minutes" className="text-xs font-semibold text-er-secondary">
                      Max Minutes per Session ({availableMinutes} min)
                    </label>
                    <input
                      id="coach-minutes"
                      type="range"
                      min={15}
                      max={120}
                      step={5}
                      value={availableMinutes}
                      onChange={(e) => setAvailableMinutes(Number(e.target.value))}
                      className="w-full accent-er-brand"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-er-secondary">
                      Preferred Workout Style (tap to select or type your own)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {STYLE_PRESETS.map((preset) => {
                        const active = preferredStyle.toLowerCase() === preset.toLowerCase();
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setPreferredStyle(active ? '' : preset)}
                            className={`rounded-er-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                              active
                                ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                                : 'border-er-border bg-er-surface-alt text-er-secondary hover:border-er-brand-border'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      id="coach-style"
                      type="text"
                      maxLength={160}
                      dir="auto"
                      value={preferredStyle}
                      onChange={(e) => setPreferredStyle(e.target.value)}
                      placeholder="e.g. 4 min run + 1 min walk × 3 rounds"
                      className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Step 3: Health Limits, Review & Generate */}
              {builderStep === 3 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="coach-injury-note" className="text-xs font-semibold text-er-secondary">
                      Pain, Injuries or Physical Limitations (optional)
                    </label>
                    <input
                      id="coach-injury-note"
                      type="text"
                      maxLength={260}
                      dir="auto"
                      value={injuriesNote}
                      onChange={(e) => setInjuriesNote(e.target.value)}
                      placeholder="e.g. Mild right knee soreness on steep hills, or None"
                      className="min-h-[44px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-sm text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                    />
                  </div>

                  <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3.5 text-xs text-er-secondary space-y-1.5">
                    <p className="font-semibold text-er-primary">Plan Assessment Summary</p>
                    <p>
                      <span className="text-er-muted">Goal:</span>{' '}
                      <span className="font-medium text-er-primary uppercase">{goalDistance}</span> ·{' '}
                      <span className="capitalize">{period}</span> ·{' '}
                      <span className="capitalize">{experience}</span>
                    </p>
                    <p>
                      <span className="text-er-muted">Schedule:</span>{' '}
                      <span className="font-medium text-er-primary">
                        {availableDays.map(getDayShortLabel).join(', ')}
                      </span>{' '}
                      · up to {availableMinutes} min/session
                    </p>
                    {longestComfortableRun && (
                      <p>
                        <span className="text-er-muted">Continuous base:</span>{' '}
                        {longestComfortableRun}
                      </p>
                    )}
                    {preferredStyle && (
                      <p>
                        <span className="text-er-muted">Style:</span> {preferredStyle}
                      </p>
                    )}
                    <p>
                      <span className="text-er-muted">ExactRun history:</span>{' '}
                      {dataConsent
                        ? `Included (${runContext.totalRuns} recorded runs, ${progressionSummary.completedSessions} completed coach sessions)`
                        : 'Not shared (using your answers only)'}
                    </p>
                  </div>
                </div>
              )}

              {intakeError && (
                <p role="alert" className="text-xs font-medium text-er-warning-fg">
                  {intakeError}
                </p>
              )}

              {planError && (
                <div
                  role="alert"
                  className="rounded-er-md border border-er-error-border bg-er-error-bg px-3.5 py-2.5 text-xs text-er-error-fg"
                >
                  {planError.message}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                {builderStep > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIntakeError(null);
                      setBuilderStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : prev));
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-er-md border border-er-border bg-er-surface-alt px-3.5 text-xs font-semibold text-er-secondary hover:text-er-primary"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                ) : (
                  <span />
                )}

                {builderStep < 3 ? (
                  <button
                    type="button"
                    onClick={handleNextBuilderStep}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-er-md bg-er-brand px-5 text-xs font-bold text-er-brand-fg hover:bg-er-brand-hover"
                  >
                    <span>Continue</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isGeneratingPlan}
                    className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-er-md bg-er-brand px-4 text-sm font-bold text-er-brand-fg transition-colors hover:bg-er-brand-hover disabled:opacity-50 sm:flex-none sm:px-6"
                  >
                    {isGeneratingPlan ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Building Draft Plan…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        <span>Generate Draft Training Plan</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>

            {/* Draft Plan Review */}
            {draftPlan && (
              <section
                aria-label="Draft training plan review"
                dir="auto"
                className="space-y-4 rounded-er-lg border border-er-brand bg-er-surface p-4 shadow-er-card sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-sm border border-er-brand-border bg-er-brand-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-er-brand-soft-fg">
                        Draft · Review Before Saving
                      </span>
                      {draftPlan.progressionDecision && (
                        <span
                          className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                            PROGRESSION_DECISION_META[draftPlan.progressionDecision].cls
                          }`}
                        >
                          {PROGRESSION_DECISION_META[draftPlan.progressionDecision].label}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 font-display text-lg font-bold text-er-primary">
                      {draftPlan.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-er-secondary">
                      {draftPlan.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraftPlan(null)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-er-md border border-er-border bg-er-surface-muted px-3 text-xs font-semibold text-er-secondary hover:text-er-primary"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveDraftPlan(false)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-er-md border border-er-brand-border bg-er-brand-soft px-3 text-xs font-bold text-er-brand-soft-fg hover:bg-er-brand-soft-hover"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Approve &amp; Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveDraftPlan(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-er-md bg-er-brand px-3.5 text-xs font-bold text-er-brand-fg hover:bg-er-brand-hover"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {activePlanId && activePlanId !== draftPlan.id
                          ? 'Replace Active Schedule'
                          : 'Add to My Schedule'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3 text-xs text-er-secondary">
                    <span className="block font-semibold text-er-brand-soft-fg">Progression</span>
                    {draftPlan.progressionReason && (
                      <p className="mt-1 font-medium text-er-primary">
                        {draftPlan.progressionReason}
                      </p>
                    )}
                    <p className="mt-1 leading-relaxed">{draftPlan.progressionNote}</p>
                  </div>
                  <div className="rounded-er-md border border-er-warning-border bg-er-warning-bg p-3 text-xs text-er-warning-fg">
                    <span className="block font-semibold">Safety Note</span>
                    <p className="mt-1 leading-relaxed">{draftPlan.safetyNote}</p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {draftPlan.sessions.map((session) => {
                    const isRest = session.workoutType === 'rest';
                    const formatLabel = session.workoutFormat
                      ? WORKOUT_FORMAT_LABELS[session.workoutFormat]
                      : null;
                    return (
                      <div
                        key={session.id}
                        className={`rounded-er-md border p-3.5 ${
                          isRest
                            ? 'border-er-border bg-er-surface-muted/60'
                            : 'border-er-border bg-er-surface-alt'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-sm bg-er-brand-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-er-brand-soft-fg">
                              W{session.weekNumber} · {getDayShortLabel(session.day)}
                            </span>
                            <span className="text-sm font-bold text-er-primary">
                              {session.title}
                            </span>
                            {isRest && (
                              <span className="rounded-sm border border-er-border bg-er-surface px-1.5 py-0.5 text-[10px] font-semibold text-er-muted">
                                Rest Day
                              </span>
                            )}
                            {!isRest && formatLabel && (
                              <span className="rounded-sm border border-er-border bg-er-surface px-1.5 py-0.5 text-[10px] font-semibold text-er-secondary">
                                {formatLabel}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-er-muted">
                            {WORKOUT_BADGE_LABELS[session.workoutType]}
                            {!isRest ? ` · ${session.durationMin} min` : ''}
                            {!isRest && session.distanceKm !== null
                              ? ` · ${session.distanceKm.toFixed(1)} km`
                              : ''}
                          </span>
                        </div>

                        {session.roundsSummary && (
                          <p className="mt-2 rounded-er-sm border border-er-brand-border bg-er-brand-soft/45 px-2.5 py-1.5 text-xs font-semibold text-er-brand-soft-fg">
                            {session.roundsSummary}
                          </p>
                        )}

                        <p className="mt-1.5 text-xs text-er-secondary">
                          {session.effortGuidance}
                        </p>

                        {!isRest && (
                          <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11px] text-er-secondary sm:grid-cols-3">
                            <div>
                              <span className="font-semibold text-er-brand-soft-fg">Warm-up: </span>
                              {session.warmup}
                            </div>
                            <div>
                              <span className="font-semibold text-er-brand-soft-fg">Main: </span>
                              {session.mainSet}
                            </div>
                            <div>
                              <span className="font-semibold text-er-brand-soft-fg">Cool-down: </span>
                              {session.cooldown}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* C. MY PLANS TAB (Saved Plans, Workout Details, Tracking & Direct Schedule Save) */}
        {activeTab === 'plans' && (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
            {statusBanners}
            {scheduleAppliedBanner && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-success-border bg-er-success-bg px-3.5 py-2.5 text-xs text-er-success-fg"
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{scheduleAppliedBanner}</span>
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenSchedule}
                    className="rounded-er-sm border border-er-success-border bg-er-surface px-2.5 py-1 text-[11px] font-bold text-er-success-fg hover:opacity-90"
                  >
                    View Schedule
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleAppliedBanner(null)}
                    className="hover:opacity-80"
                    aria-label="Dismiss notice"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {scheduleApplyError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-er-md border border-er-error-border bg-er-error-bg px-3.5 py-2.5 text-xs text-er-error-fg"
              >
                <span>{scheduleApplyError}</span>
                <button
                  type="button"
                  onClick={() => setScheduleApplyError(null)}
                  aria-label="Dismiss error"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {plans.length === 0 ? (
              <div className="rounded-er-lg border border-er-border bg-er-surface p-6 text-center shadow-er-card">
                <ClipboardList
                  className="mx-auto h-8 w-8 text-er-brand-soft-fg opacity-80"
                  aria-hidden="true"
                />
                <h2 className="mt-3 font-display text-base font-bold text-er-primary">
                  No saved training plans yet
                </h2>
                <p className="mt-1 text-xs text-er-muted">
                  Use the <span className="font-semibold text-er-primary">Plan Builder</span> tab
                  above to generate and approve your personalized plan.
                </p>
              </div>
            ) : (
              <>
                {plans.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {plans.map((p) => {
                      const prog = computeCoachPlanProgress(p);
                      const isSelected = activePlan?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPlanId(p.id)}
                          className={`shrink-0 rounded-er-md border px-3 py-2 text-left text-xs transition-colors ${
                            isSelected
                              ? 'border-er-brand bg-er-brand-soft text-er-primary'
                              : 'border-er-border bg-er-surface text-er-muted hover:text-er-primary'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span>{p.title}</span>
                            {p.id === activePlanId && (
                              <span className="rounded-sm bg-er-brand px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-er-brand-fg">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-er-brand-soft-fg">
                            {getPlanOriginLabel(p)} · {prog.completedCount}/{prog.activeSessions} done
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activePlan && (() => {
                  const progress = computeCoachPlanProgress(activePlan);
                  const weeks = Array.from(
                    new Set(activePlan.sessions.map((s) => s.weekNumber))
                  ).sort((a, b) => a - b);

                  return (
                    <div className="space-y-4">
                      <section
                        dir="auto"
                        className="rounded-er-lg border border-er-border bg-er-surface p-4 shadow-er-card sm:p-5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-display text-lg font-bold text-er-primary">
                                {activePlan.title}
                              </h2>
                              <span className="rounded-sm border border-er-border bg-er-surface-alt px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-er-secondary">
                                {getPlanOriginLabel(activePlan)}
                              </span>
                              {activePlan.id === activePlanId && (
                                <span className="rounded-sm border border-er-success-border bg-er-success-bg px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-er-success-fg">
                                  Active on Home · W{activeWeekNumber}
                                </span>
                              )}
                              {activePlan.progressionDecision && (
                                <span
                                  className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                                    PROGRESSION_DECISION_META[activePlan.progressionDecision].cls
                                  }`}
                                >
                                  {PROGRESSION_DECISION_META[activePlan.progressionDecision].label}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-er-secondary">
                              {activePlan.summary}
                            </p>
                            {activePlan.progressionReason && (
                              <p className="mt-1.5 text-[11px] font-medium text-er-muted">
                                {activePlan.progressionReason}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {confirmDeletePlanId === activePlan.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeletePlan(activePlan.id);
                                    setConfirmDeletePlanId(null);
                                  }}
                                  className="rounded-er-sm bg-er-error-solid px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-er-error-solid-hover"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePlanId(null)}
                                  className="rounded-er-sm border border-er-border bg-er-surface-muted px-2.5 py-1.5 text-[11px] text-er-secondary"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePlanId(activePlan.id)}
                                aria-label="Delete training plan"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-er-md border border-er-border text-er-muted hover:border-er-error-border hover:text-er-error-fg"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 space-y-2">
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="font-mono font-semibold text-er-brand-soft-fg">
                              {progress.completedCount} / {progress.activeSessions} sessions completed
                            </span>
                            <span className="font-mono text-er-muted">
                              {progress.progressPct}%
                              {progress.skippedCount > 0 ? ` · ${progress.skippedCount} skipped` : ''}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-er-surface-muted">
                            <div
                              className="h-full rounded-full bg-er-brand transition-all duration-200"
                              style={{ width: `${progress.progressPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Direct local + cloud Add to My Schedule (no Gemini API call!) */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-er-divider pt-3">
                          {weeks.map((weekNum) => {
                            const alreadyAdded = Boolean(
                              weeklySchedule &&
                                isPlanWeekAlreadyScheduled(
                                  weeklySchedule,
                                  activePlan.id,
                                  weekNum
                                )
                            );
                            const isConfirming =
                              confirmApplyWeek?.planId === activePlan.id &&
                              confirmApplyWeek?.weekNumber === weekNum;

                            if (isConfirming) {
                              return (
                                <div
                                  key={weekNum}
                                  className="flex flex-wrap items-center gap-2 rounded-er-md border border-er-brand-border bg-er-brand-soft/45 px-3 py-2"
                                >
                                  <span className="text-[11px] font-medium text-er-primary">
                                    {alreadyAdded
                                      ? `Week ${weekNum} is already in your schedule. Replace it?`
                                      : `Replace your Weekly Schedule with Week ${weekNum}?`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleApplyWeekToSchedule(activePlan, weekNum)}
                                    className="rounded-er-sm bg-er-brand px-2.5 py-1 text-[11px] font-bold text-er-brand-fg hover:bg-er-brand-hover"
                                  >
                                    {alreadyAdded ? 'Replace Schedule' : 'Confirm Add'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmApplyWeek(null)}
                                    className="rounded-er-sm border border-er-border bg-er-surface px-2 py-1 text-[11px] text-er-secondary"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              );
                            }

                            return alreadyAdded ? (
                              <div key={weekNum} className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-er-md border border-er-success-border bg-er-success-bg px-3 text-xs font-semibold text-er-success-fg">
                                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>
                                    {weeks.length > 1 ? `Week ${weekNum} ` : ''}Already in My Schedule
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmApplyWeek({
                                      planId: activePlan.id,
                                      weekNumber: weekNum,
                                      isDuplicate: true,
                                    })
                                  }
                                  className="inline-flex min-h-[38px] items-center rounded-er-md border border-er-border bg-er-surface-alt px-2.5 text-[11px] font-semibold text-er-secondary hover:border-er-brand-border hover:text-er-primary"
                                >
                                  Replace
                                </button>
                              </div>
                            ) : (
                              <button
                                key={weekNum}
                                type="button"
                                onClick={() =>
                                  setConfirmApplyWeek({
                                    planId: activePlan.id,
                                    weekNumber: weekNum,
                                    isDuplicate: false,
                                  })
                                }
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-er-md bg-er-brand px-3.5 text-xs font-bold text-er-brand-fg transition-colors hover:bg-er-brand-hover"
                              >
                                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {weeks.length > 1
                                    ? `Add Week ${weekNum} to My Schedule`
                                    : 'Add to My Schedule'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      {isSubmittingCheckIn && (
                        <div className="flex items-center gap-2 rounded-er-md border border-er-border bg-er-surface px-4 py-3 text-xs text-er-secondary shadow-er-card">
                          <RefreshCw className="h-4 w-4 animate-spin text-er-brand-soft-fg" aria-hidden="true" />
                          <span>Generating conservative follow-up guidance…</span>
                        </div>
                      )}

                      {checkInError && (
                        <div
                          role="alert"
                          className="rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-2.5 text-xs text-er-warning-fg"
                        >
                          {checkInError}
                        </div>
                      )}

                      {checkInResult && checkInResult.planId === activePlan.id && (
                        <section
                          aria-label="Adaptive coaching feedback"
                          dir="auto"
                          className={`space-y-3 rounded-er-lg border p-4 shadow-er-card ${
                            checkInResult.response.safetyAlert
                              ? 'border-er-warning-border bg-er-warning-bg'
                              : 'border-er-brand-border bg-er-surface'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-bold">
                              {checkInResult.response.safetyAlert ? (
                                <>
                                  <ShieldAlert className="h-4 w-4 text-er-warning-fg" aria-hidden="true" />
                                  <span className="text-er-warning-fg">Safety Check &amp; Recovery Note</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
                                  <span className="text-er-brand-soft-fg">Coach Check-In Feedback</span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setCheckInResult(null)}
                              aria-label="Dismiss feedback"
                              className="text-er-muted hover:text-er-primary"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          <p className="text-xs leading-relaxed text-er-primary">
                            {checkInResult.response.feedback}
                          </p>

                          {checkInResult.response.followUpQuestion && (
                            <p className="rounded-er-sm bg-er-surface-alt px-3 py-2 text-xs italic text-er-secondary">
                              Follow-up: {checkInResult.response.followUpQuestion}
                            </p>
                          )}

                          {checkInResult.response.proposal && (
                            <div className="space-y-2.5 rounded-er-md border border-er-brand-border bg-er-surface-alt p-3">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-er-brand-soft-fg">
                                Proposed Adjustment · Requires Your Approval
                              </div>
                              <p className="text-xs font-semibold text-er-primary">
                                {checkInResult.response.proposal.sessionTitle}:{' '}
                                {checkInResult.response.proposal.summary}
                              </p>
                              <p className="text-[11px] text-er-secondary">
                                {checkInResult.response.proposal.rationale}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleApplyProposal(
                                      activePlan.id,
                                      checkInResult.response.proposal!
                                    )
                                  }
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-er-md bg-er-brand px-3 text-xs font-bold text-er-brand-fg hover:bg-er-brand-hover"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Apply Proposed Adjustment</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCheckInResult(null)}
                                  className="inline-flex min-h-[36px] items-center rounded-er-md border border-er-border bg-er-surface px-3 text-xs text-er-secondary hover:text-er-primary"
                                >
                                  Keep Current Plan
                                </button>
                              </div>
                            </div>
                          )}
                        </section>
                      )}

                      {/* Session List */}
                      <div className="space-y-2.5">
                        {activePlan.sessions.map((session) => {
                          const isCheckingIn =
                            checkInTarget?.planId === activePlan.id &&
                            checkInTarget?.session.id === session.id;
                          const isRest = session.workoutType === 'rest';
                          const formatLabel = session.workoutFormat
                            ? WORKOUT_FORMAT_LABELS[session.workoutFormat]
                            : null;

                          return (
                            <div
                              key={session.id}
                              dir="auto"
                              className={`rounded-er-md border p-3.5 shadow-er-card ${
                                isRest
                                  ? 'border-er-border bg-er-surface-muted/60'
                                  : 'border-er-border bg-er-surface'
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded-sm bg-er-brand-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-er-brand-soft-fg">
                                      W{session.weekNumber} · {getDayShortLabel(session.day)}
                                    </span>
                                    <span className="text-sm font-bold text-er-primary">
                                      {session.title}
                                    </span>
                                    {isRest && (
                                      <span className="rounded-sm border border-er-border bg-er-surface px-1.5 py-0.5 text-[10px] font-semibold text-er-muted">
                                        Rest Day
                                      </span>
                                    )}
                                    {!isRest && formatLabel && (
                                      <span className="rounded-sm border border-er-border bg-er-surface-alt px-1.5 py-0.5 text-[10px] font-semibold text-er-secondary">
                                        {formatLabel}
                                      </span>
                                    )}
                                    {session.status === 'completed' && (
                                      <span className="inline-flex items-center gap-1 rounded-sm bg-er-success-bg px-1.5 py-0.5 text-[10px] font-semibold text-er-success-fg">
                                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                        Done{session.perceivedDifficulty ? ` · RPE ${session.perceivedDifficulty}` : ''}
                                      </span>
                                    )}
                                    {session.status === 'skipped' && (
                                      <span className="rounded-sm bg-er-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-er-muted">
                                        Skipped
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 font-mono text-[11px] text-er-muted">
                                    {WORKOUT_BADGE_LABELS[session.workoutType]}
                                    {!isRest ? ` · ${session.durationMin} min` : ''}
                                    {!isRest && session.distanceKm !== null
                                      ? ` · ${session.distanceKm.toFixed(1)} km`
                                      : ''}{' '}
                                    · {session.effortGuidance}
                                  </p>
                                  {session.roundsSummary && (
                                    <p className="mt-2 rounded-er-sm border border-er-brand-border bg-er-brand-soft/45 px-2.5 py-1.5 text-xs font-semibold text-er-brand-soft-fg">
                                      {session.roundsSummary}
                                    </p>
                                  )}
                                </div>

                                {!isRest &&
                                  session.status === 'upcoming' &&
                                  !isCheckingIn && (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCheckInTarget({
                                            planId: activePlan.id,
                                            session,
                                            outcome: 'completed',
                                          });
                                          setCheckInRpe(5);
                                          setCheckInNote('');
                                        }}
                                        className="inline-flex min-h-[36px] items-center gap-1 rounded-er-md border border-er-brand-border bg-er-brand-soft px-2.5 text-[11px] font-semibold text-er-brand-soft-fg hover:bg-er-brand-soft-hover"
                                      >
                                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Complete</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCheckInTarget({
                                            planId: activePlan.id,
                                            session,
                                            outcome: 'skipped',
                                          });
                                          setCheckInRpe(4);
                                          setCheckInNote('');
                                        }}
                                        className="inline-flex min-h-[36px] items-center gap-1 rounded-er-md border border-er-border bg-er-surface-muted px-2.5 text-[11px] font-semibold text-er-secondary hover:text-er-primary"
                                      >
                                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Skip</span>
                                      </button>
                                    </div>
                                  )}

                                {!isRest &&
                                  (session.status === 'completed' || session.status === 'skipped') &&
                                  !isCheckingIn && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUndoSessionStatus(activePlan, session.id)
                                      }
                                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-er-md border border-er-border bg-er-surface-muted px-2.5 text-[11px] font-semibold text-er-secondary hover:border-er-brand-border hover:text-er-primary"
                                    >
                                      <span>Undo</span>
                                    </button>
                                  )}
                              </div>

                              {!isRest && (
                                <div className="mt-2.5 grid grid-cols-1 gap-1.5 text-[11px] text-er-secondary sm:grid-cols-3">
                                  <div>
                                    <span className="font-semibold text-er-brand-soft-fg">Warm-up: </span>
                                    {session.warmup}
                                  </div>
                                  <div>
                                    <span className="font-semibold text-er-brand-soft-fg">Main: </span>
                                    {session.mainSet}
                                  </div>
                                  <div>
                                    <span className="font-semibold text-er-brand-soft-fg">Cool-down: </span>
                                    {session.cooldown}
                                  </div>
                                </div>
                              )}

                              {isCheckingIn && (
                                <div className="mt-3 space-y-2.5 border-t border-er-divider pt-3">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-er-primary">
                                      Log as {checkInTarget.outcome === 'completed' ? 'Completed' : 'Skipped'} · Effort (RPE {checkInRpe}/10)
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setCheckInTarget(null)}
                                      className="text-er-muted hover:text-er-primary"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                  <input
                                    type="range"
                                    min={1}
                                    max={10}
                                    value={checkInRpe}
                                    onChange={(e) => setCheckInRpe(Number(e.target.value))}
                                    className="w-full accent-er-brand"
                                  />
                                  <input
                                    type="text"
                                    maxLength={280}
                                    dir="auto"
                                    value={checkInNote}
                                    onChange={(e) => setCheckInNote(e.target.value)}
                                    placeholder="Optional note (e.g. felt easy, mild soreness, busy schedule)…"
                                    className="min-h-[40px] w-full rounded-er-md border border-er-border bg-er-surface-alt px-3 text-xs text-er-primary placeholder:text-er-muted focus:border-er-brand focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSubmitCheckIn()}
                                    disabled={isSubmittingCheckIn}
                                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-er-md bg-er-brand text-xs font-bold text-er-brand-fg hover:bg-er-brand-hover disabled:opacity-50"
                                  >
                                    <span>Save &amp; Get Coach Feedback</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
