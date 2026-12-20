let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlock Web Audio on explicit user gesture (START button) so 1 km split chimes
 * play reliably even when triggered asynchronously from GPS events.
 */
export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio initialization failures on restricted environments
  }
}

/**
 * Subtle dual-tone athletic chime for 1 km split completion.
 */
export function playSplitBeep(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(880, 0, 0.12);
    playTone(1318.51, 0.14, 0.22);
  } catch {
    // Ignore if browser blocks audio
  }
}

/**
 * Trigger tactile vibration pattern on supported mobile devices.
 */
export function triggerSplitVibration(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([180, 90, 220]);
    }
  } catch {
    // Ignore unsupported vibration API
  }
}

const VOICE_ALERTS_STORAGE_KEY = 'exactrun_voice_alerts_v1';
const SPLIT_ALERT_ENABLED_KEY = 'exactrun_split_alert_enabled_v1';
const SPLIT_ALERT_INTERVAL_KEY = 'exactrun_split_alert_interval_v1';
const SPLIT_ALERT_CUE_MODE_KEY = 'exactrun_split_alert_cue_mode_v1';
const AUTO_PAUSE_STORAGE_KEY = 'exactrun_auto_pause_v1';
const COUNTDOWN_STORAGE_KEY = 'exactrun_countdown_sec_v1';

export type CountdownDuration = 0 | 3 | 5;
export type SplitAlertInterval = '500m' | '1km';
export type SplitAlertCueMode = 'beep_vibrate' | 'voice' | 'vibrate';

export function loadCountdownSec(): CountdownDuration {
  try {
    const raw = localStorage.getItem(COUNTDOWN_STORAGE_KEY);
    if (raw === '0') return 0;
    if (raw === '5') return 5;
    return 3;
  } catch {
    return 3;
  }
}

export function saveCountdownSec(sec: CountdownDuration): void {
  try {
    localStorage.setItem(COUNTDOWN_STORAGE_KEY, String(sec));
  } catch {
    // Ignore storage errors
  }
}

export function loadAutoPauseEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_PAUSE_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function saveAutoPauseEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_PAUSE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function loadSplitAlertInterval(): SplitAlertInterval {
  try {
    const raw = localStorage.getItem(SPLIT_ALERT_INTERVAL_KEY);
    return raw === '500m' ? '500m' : '1km';
  } catch {
    return '1km';
  }
}

export function saveSplitAlertInterval(interval: SplitAlertInterval): void {
  try {
    localStorage.setItem(SPLIT_ALERT_INTERVAL_KEY, interval);
  } catch {
    // Ignore storage errors
  }
}

export function loadSplitAlertCueMode(): SplitAlertCueMode {
  try {
    const raw = localStorage.getItem(SPLIT_ALERT_CUE_MODE_KEY);
    if (raw === 'beep_vibrate' || raw === 'voice' || raw === 'vibrate') {
      return raw;
    }
    return 'voice';
  } catch {
    return 'voice';
  }
}

export function saveSplitAlertCueMode(mode: SplitAlertCueMode): void {
  try {
    localStorage.setItem(SPLIT_ALERT_CUE_MODE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

export function playCountdownTick(finalGo = false): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(finalGo ? 1046.5 : 659.25, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(finalGo ? 0.16 : 0.08, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (finalGo ? 0.22 : 0.09));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (finalGo ? 0.24 : 0.11));
  } catch {
    // Ignore audio errors
  }
}

export function loadVoiceAlertsEnabled(): boolean {
  try {
    const nextRaw = localStorage.getItem(SPLIT_ALERT_ENABLED_KEY);
    if (nextRaw !== null) {
      return nextRaw !== '0' && nextRaw !== 'false';
    }
    const raw = localStorage.getItem(VOICE_ALERTS_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function saveVoiceAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SPLIT_ALERT_ENABLED_KEY, enabled ? '1' : '0');
    localStorage.setItem(VOICE_ALERTS_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Silently preload available speech synthesis voices on launch without intrusive prompts.
 */
export function primeSpeechVoices(): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
  } catch {
    // Ignore restricted environments
  }
}

/**
 * Prime speech synthesis on user tap so iOS/Android browsers permit
 * asynchronous spoken split announcements during GPS watch callbacks.
 */
export function unlockSpeech(): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const utterance = new SpeechSynthesisUtterance('');
    utterance.volume = 0;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis failures
  }
}

export function cancelSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore speech synthesis errors
  }
}

function pluralUnit(value: number, singular: string): string {
  return `${value} ${value === 1 ? singular : `${singular}s`}`;
}

export function formatDurationForSpeech(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  const parts: string[] = [];
  if (hrs > 0) parts.push(pluralUnit(hrs, 'hour'));
  if (mins > 0) parts.push(pluralUnit(mins, 'minute'));
  if (secs > 0 || parts.length === 0) parts.push(pluralUnit(secs, 'second'));
  return parts.join(' ');
}

export function formatPaceForSpeech(paceSecPerKm: number | null): string | null {
  if (
    paceSecPerKm === null ||
    !Number.isFinite(paceSecPerKm) ||
    paceSecPerKm <= 0
  ) {
    return null;
  }
  const safe = Math.round(paceSecPerKm);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (secs === 0) {
    return `${pluralUnit(mins, 'minute')} per kilometer`;
  }
  return `${pluralUnit(mins, 'minute')} ${pluralUnit(secs, 'second')} per kilometer`;
}

export function announceKmSplit(params: {
  kmIndex: number;
  cumulativeDurationSec: number;
  splitPaceSecPerKm: number;
  avgPaceSecPerKm: number | null;
  interval?: SplitAlertInterval;
  cumulativeDistanceKm?: number;
}): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();

    const elapsedSpeech = formatDurationForSpeech(params.cumulativeDurationSec);
    const splitPaceSpeech = formatPaceForSpeech(params.splitPaceSecPerKm);
    const avgPaceSpeech = formatPaceForSpeech(params.avgPaceSecPerKm);
    const distKm =
      typeof params.cumulativeDistanceKm === 'number'
        ? params.cumulativeDistanceKm
        : params.interval === '500m'
        ? params.kmIndex * 0.5
        : params.kmIndex;

    const headline =
      params.interval === '500m'
        ? `Split ${params.kmIndex}, ${distKm.toFixed(1)} kilometers complete.`
        : `Kilometer ${params.kmIndex} complete.`;

    const segments = [headline, `Elapsed time ${elapsedSpeech}.`];

    if (splitPaceSpeech) {
      segments.push(`Split pace ${splitPaceSpeech}.`);
    }
    if (avgPaceSpeech) {
      segments.push(`Average pace ${avgPaceSpeech}.`);
    }

    const utterance = new SpeechSynthesisUtterance(segments.join(' '));
    utterance.lang = 'en-US';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    synth.speak(utterance);
  } catch {
    // Ignore speech synthesis errors on restricted environments
  }
}

export function triggerSplitCue(params: {
  enabled: boolean;
  interval: SplitAlertInterval;
  cueMode: SplitAlertCueMode;
  splitIndex: number;
  cumulativeDurationSec: number;
  splitPaceSecPerKm: number;
  avgPaceSecPerKm: number | null;
  cumulativeDistanceKm: number;
}): void {
  if (!params.enabled) return;

  if (params.cueMode === 'vibrate') {
    triggerSplitVibration();
    return;
  }

  if (params.cueMode === 'beep_vibrate') {
    playSplitBeep();
    triggerSplitVibration();
    return;
  }

  // 'voice': play subtle chime + tactile vibration + guarded speech announcement
  playSplitBeep();
  triggerSplitVibration();
  announceKmSplit({
    kmIndex: params.splitIndex,
    cumulativeDurationSec: params.cumulativeDurationSec,
    splitPaceSecPerKm: params.splitPaceSecPerKm,
    avgPaceSecPerKm: params.avgPaceSecPerKm,
    interval: params.interval,
    cumulativeDistanceKm: params.cumulativeDistanceKm,
  });
}

export function playGoalCompletionChime(
  kind: 'goal' | 'work_done' | 'rest_done'
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'goal') {
      playTone(783.99, 0, 0.11);
      playTone(1046.5, 0.12, 0.12);
      playTone(1318.51, 0.25, 0.24);
    } else if (kind === 'work_done') {
      playTone(987.77, 0, 0.12);
      playTone(783.99, 0.13, 0.18);
    } else {
      playTone(659.25, 0, 0.1);
      playTone(987.77, 0.11, 0.18);
    }
  } catch {
    // Ignore audio errors
  }
}

export function triggerGoalOrPhaseCue(params: {
  enabled: boolean;
  cueMode: SplitAlertCueMode;
  kind: 'goal' | 'work_done' | 'rest_done';
  spokenText: string;
}): void {
  if (!params.enabled) return;

  if (params.cueMode === 'vibrate') {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(params.kind === 'goal' ? [220, 90, 220, 90, 280] : [180, 80, 180]);
      }
    } catch {
      // Ignore unsupported vibration
    }
    return;
  }

  playGoalCompletionChime(params.kind);
  triggerSplitVibration();

  if (params.cueMode === 'voice') {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const synth = window.speechSynthesis;
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(params.spokenText);
        utterance.lang = 'en-US';
        utterance.rate = 1.02;
        utterance.volume = 1.0;
        synth.speak(utterance);
      }
    } catch {
      // Ignore speech synthesis errors
    }
  }
}

export function isSpeechActive(): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    return Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
  } catch {
    return false;
  }
}

/**
 * Speak a Tempo / Race pace coaching cue WITHOUT cancelling active speech.
 * Returns true if the utterance was queued, false if disabled, unsupported, or speech is busy.
 */
export function announcePaceCoaching(params: {
  enabled: boolean;
  cueMode: SplitAlertCueMode;
  message: string;
}): boolean {
  if (!params.enabled || params.cueMode !== 'voice' || !params.message.trim()) {
    return false;
  }
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      return false;
    }
    const utterance = new SpeechSynthesisUtterance(params.message);
    utterance.lang = 'en-US';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export interface WakeLockController {
  acquire: () => Promise<boolean>;
  release: () => Promise<void>;
  isActive: () => boolean;
}

export function createWakeLockController(): WakeLockController {
  let sentinel: WakeLockSentinel | null = null;

  const acquire = async (): Promise<boolean> => {
    try {
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
        return false;
      }
      if (sentinel && !sentinel.released) {
        return true;
      }
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
      return true;
    } catch {
      sentinel = null;
      return false;
    }
  };

  const release = async (): Promise<void> => {
    try {
      if (sentinel && !sentinel.released) {
        await sentinel.release();
      }
    } catch {
      // Ignore release errors
    } finally {
      sentinel = null;
    }
  };

  const isActive = (): boolean => Boolean(sentinel && !sentinel.released);

  return { acquire, release, isActive };
}
