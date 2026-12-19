import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Gauge,
  Hash,
  SlidersHorizontal,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import { RunGoalConfig } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import {
  buildDistanceGoal,
  buildIntervalsGoal,
  buildTargetPaceGoal,
  buildTimeGoal,
} from '../utils/goalMode';

export type ConfigurableRunMode = 'benchmark_2k' | 'intervals' | 'tempo_race';

interface RunModeConfigModalProps {
  mode: ConfigurableRunMode;
  currentGoal: RunGoalConfig;
  onApply: (goal: RunGoalConfig) => void;
  onClose: () => void;
}

const BENCHMARK_PRESETS_KM = [1, 2, 3, 5];

const MODAL_INTERVAL_PRESETS = [
  { id: '5x500_60', label: '5×500m', sublabel: '60s rest', rounds: 5, workDistanceMeters: 500, restDurationSec: 60 },
  { id: '4x400_60', label: '4×400m', sublabel: '60s rest', rounds: 4, workDistanceMeters: 400, restDurationSec: 60 },
  { id: '6x200_60', label: '6×200m', sublabel: '60s rest', rounds: 6, workDistanceMeters: 200, restDurationSec: 60 },
  { id: '4x1k_90', label: '4×1 km', sublabel: '90s rest', rounds: 4, workDistanceMeters: 1000, restDurationSec: 90 },
];

const TEMPO_PACE_PRESETS_SEC = [330, 360, 390]; // 5:30/km, 6:00/km, 6:30/km
const TEMPO_TIME_PRESETS_MIN = [15, 20, 30];

export function RunModeConfigModal({
  mode,
  currentGoal,
  onApply,
  onClose,
}: RunModeConfigModalProps) {
  const isCustomBenchmark =
    mode === 'benchmark_2k' &&
    currentGoal.mode === 'distance' &&
    typeof currentGoal.targetDistanceKm === 'number' &&
    !BENCHMARK_PRESETS_KM.includes(currentGoal.targetDistanceKm);

  const isCustomIntervals =
    mode === 'intervals' &&
    currentGoal.mode === 'intervals' &&
    !MODAL_INTERVAL_PRESETS.some(
      (p) =>
        p.rounds === currentGoal.intervalRounds &&
        p.workDistanceMeters === currentGoal.workDistanceMeters &&
        p.restDurationSec === currentGoal.restDurationSec
    );

  const isCustomTempo =
    mode === 'tempo_race' &&
    ((currentGoal.mode === 'target_pace' &&
      (Boolean(currentGoal.targetDistanceKm) ||
        !TEMPO_PACE_PRESETS_SEC.includes(currentGoal.targetPaceSecPerKm ?? -1))) ||
      (currentGoal.mode === 'time' &&
        !TEMPO_TIME_PRESETS_MIN.includes(
          Math.round((currentGoal.targetDurationSec ?? -1) / 60)
        )));

  const [showCustom, setShowCustom] = useState<boolean>(
    isCustomBenchmark || isCustomIntervals || isCustomTempo
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Benchmark custom state
  const [customDistanceInput, setCustomDistanceInput] = useState<string>(() => {
    if (currentGoal.mode === 'distance' && currentGoal.targetDistanceKm) {
      return String(currentGoal.targetDistanceKm);
    }
    return '4';
  });

  // Intervals custom state
  const [customRoundsInput, setCustomRoundsInput] = useState<string>(() =>
    String(currentGoal.mode === 'intervals' ? currentGoal.intervalRounds ?? 5 : 5)
  );
  const [customWorkMetersInput, setCustomWorkMetersInput] = useState<string>(() =>
    String(
      currentGoal.mode === 'intervals' ? currentGoal.workDistanceMeters ?? 500 : 500
    )
  );
  const [customRestSecInput, setCustomRestSecInput] = useState<string>(() =>
    String(currentGoal.mode === 'intervals' ? currentGoal.restDurationSec ?? 60 : 60)
  );

  // Tempo / Race custom state
  const [tempoCustomType, setTempoCustomType] = useState<'pace' | 'time'>(() =>
    currentGoal.mode === 'time' ? 'time' : 'pace'
  );
  const [customPaceMinInput, setCustomPaceMinInput] = useState<string>(() => {
    const pace =
      currentGoal.mode === 'target_pace' && currentGoal.targetPaceSecPerKm
        ? currentGoal.targetPaceSecPerKm
        : 360;
    return String(Math.floor(pace / 60));
  });
  const [customPaceSecInput, setCustomPaceSecInput] = useState<string>(() => {
    const pace =
      currentGoal.mode === 'target_pace' && currentGoal.targetPaceSecPerKm
        ? currentGoal.targetPaceSecPerKm
        : 360;
    return String(pace % 60).padStart(2, '0');
  });
  const [customTempoDistInput, setCustomTempoDistInput] = useState<string>(() => {
    if (currentGoal.mode === 'target_pace' && currentGoal.targetDistanceKm) {
      return String(currentGoal.targetDistanceKm);
    }
    return '';
  });
  const [customTimeMinInput, setCustomTimeMinInput] = useState<string>(() => {
    if (currentGoal.mode === 'time' && currentGoal.targetDurationSec) {
      return String(Math.round(currentGoal.targetDurationSec / 60));
    }
    return '25';
  });

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleApplyBenchmarkCustom = () => {
    const km = Number(customDistanceInput.replace(',', '.'));
    if (!Number.isFinite(km) || km < 0.2 || km > 200) {
      setErrorMsg('Enter a distance between 0.2 and 200 km.');
      return;
    }
    onApply(buildDistanceGoal(km));
  };

  const handleApplyIntervalsCustom = () => {
    const rounds = Math.round(Number(customRoundsInput));
    const workM = Math.round(Number(customWorkMetersInput));
    const restSec = Math.round(Number(customRestSecInput));

    if (!Number.isFinite(rounds) || rounds < 1 || rounds > 20) {
      setErrorMsg('Rounds must be between 1 and 20.');
      return;
    }
    if (!Number.isFinite(workM) || workM < 100 || workM > 5000) {
      setErrorMsg('Work distance must be between 100 and 5000 m.');
      return;
    }
    if (!Number.isFinite(restSec) || restSec < 10 || restSec > 600) {
      setErrorMsg('Rest time must be between 10 and 600 seconds.');
      return;
    }

    onApply(
      buildIntervalsGoal({
        rounds,
        workDistanceMeters: workM,
        restDurationSec: restSec,
      })
    );
  };

  const handleApplyTempoCustom = () => {
    if (tempoCustomType === 'time') {
      const mins = Number(customTimeMinInput);
      if (!Number.isFinite(mins) || mins < 1 || mins > 360) {
        setErrorMsg('Enter a time between 1 and 360 minutes.');
        return;
      }
      onApply(buildTimeGoal(mins));
      return;
    }

    const paceMin = Number(customPaceMinInput);
    const paceSec = Number(customPaceSecInput || '0');
    if (
      !Number.isFinite(paceMin) ||
      !Number.isFinite(paceSec) ||
      paceMin < 2 ||
      paceMin > 30 ||
      paceSec < 0 ||
      paceSec > 59
    ) {
      setErrorMsg('Enter a valid pace (e.g. 5 min 45 sec /km).');
      return;
    }
    const totalPaceSec = Math.round(paceMin * 60 + paceSec);
    if (totalPaceSec < 120 || totalPaceSec > 1800) {
      setErrorMsg('Pace must be between 2:00 and 30:00 /km.');
      return;
    }

    const trimmedDist = customTempoDistInput.trim();
    let targetDistKm: number | null = null;
    if (trimmedDist.length > 0) {
      const parsed = Number(trimmedDist.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0.2 || parsed > 200) {
        setErrorMsg('Optional distance must be between 0.2 and 200 km.');
        return;
      }
      targetDistKm = parsed;
    }

    onApply(
      buildTargetPaceGoal({
        targetDistanceKm: targetDistKm,
        targetDurationSec: targetDistKm ? Math.round(targetDistKm * totalPaceSec) : null,
        targetPaceSecPerKm: totalPaceSec,
      })
    );
  };

  const handleApplyCustom = () => {
    setErrorMsg(null);
    if (mode === 'benchmark_2k') {
      handleApplyBenchmarkCustom();
    } else if (mode === 'intervals') {
      handleApplyIntervalsCustom();
    } else {
      handleApplyTempoCustom();
    }
  };

  const headerMeta =
    mode === 'benchmark_2k'
      ? {
          title: '2 km Benchmark',
          subtitle: 'Pick a distance preset or enter your own.',
          icon: Timer,
        }
      : mode === 'intervals'
      ? {
          title: 'Intervals',
          subtitle: 'Pick a preset or customize rounds, distance, and rest.',
          icon: Zap,
        }
      : {
          title: 'Tempo / Race',
          subtitle: 'Pick a target pace or time, or enter your own.',
          icon: Gauge,
        };

  const HeaderIcon = headerMeta.icon;

  // Live preview for intervals custom
  const previewRounds = Math.round(Number(customRoundsInput) || 0);
  const previewWorkM = Math.round(Number(customWorkMetersInput) || 0);
  const previewRestSec = Math.round(Number(customRestSecInput) || 0);
  const previewIntervalsValid =
    previewRounds >= 1 &&
    previewRounds <= 20 &&
    previewWorkM >= 100 &&
    previewWorkM <= 5000 &&
    previewRestSec >= 10 &&
    previewRestSec <= 600;

  // Live preview for tempo pace custom
  const previewPaceSec =
    Math.round(Number(customPaceMinInput) || 0) * 60 +
    Math.round(Number(customPaceSecInput) || 0);
  const previewTempoDist = Number(customTempoDistInput.replace(',', '.'));
  const hasPreviewTempoDist =
    customTempoDistInput.trim().length > 0 &&
    Number.isFinite(previewTempoDist) &&
    previewTempoDist >= 0.2 &&
    previewTempoDist <= 200;

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${headerMeta.title} options`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative z-[1] flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#DCE7E2] bg-white shadow-2xl dark:border-[#1A352C] dark:bg-[#0D1E19]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#DCE7E2] bg-white px-5 py-4 dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
              <HeaderIcon className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold leading-tight text-slate-900 dark:text-white">
                {headerMeta.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA89F]">
                {headerMeta.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${headerMeta.title} options`}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-[#8FA89F] dark:hover:bg-[#10261F] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {/* BENCHMARK PRESETS */}
          {mode === 'benchmark_2k' && (
            <div className="grid grid-cols-2 gap-2.5">
              {BENCHMARK_PRESETS_KM.map((km) => {
                const active =
                  !showCustom &&
                  currentGoal.mode === 'distance' &&
                  currentGoal.targetDistanceKm === km;
                return (
                  <button
                    key={km}
                    type="button"
                    onClick={() => onApply(buildDistanceGoal(km))}
                    className={`flex min-h-[54px] items-center justify-between rounded-2xl border px-4 font-mono text-base font-bold tabular-nums transition-all active:scale-[0.98] ${
                      active
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-[#0F2A21] dark:text-emerald-300'
                        : 'border-[#DCE7E2] bg-[#F4F8F6] text-slate-900 hover:border-emerald-400 dark:border-[#1A352C] dark:bg-[#091612] dark:text-[#F4FAF7] dark:hover:border-emerald-500/50'
                    }`}
                  >
                    <span>{km.toFixed(1)} km</span>
                    {active && <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          )}

          {/* INTERVALS PRESETS */}
          {mode === 'intervals' && (
            <div className="grid grid-cols-2 gap-2.5">
              {MODAL_INTERVAL_PRESETS.map((preset) => {
                const active =
                  !showCustom &&
                  currentGoal.mode === 'intervals' &&
                  currentGoal.intervalRounds === preset.rounds &&
                  currentGoal.workDistanceMeters === preset.workDistanceMeters &&
                  currentGoal.restDurationSec === preset.restDurationSec;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onApply(
                        buildIntervalsGoal({
                          rounds: preset.rounds,
                          workDistanceMeters: preset.workDistanceMeters,
                          restDurationSec: preset.restDurationSec,
                        })
                      )
                    }
                    className={`flex min-h-[62px] flex-col items-start justify-center rounded-2xl border px-3.5 py-2.5 text-left transition-all active:scale-[0.98] ${
                      active
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-[#0F2A21] dark:text-white'
                        : 'border-[#DCE7E2] bg-[#F4F8F6] text-slate-900 hover:border-emerald-400 dark:border-[#1A352C] dark:bg-[#091612] dark:text-[#F4FAF7] dark:hover:border-emerald-500/50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-mono text-sm font-bold tabular-nums">
                        {preset.label}
                      </span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                      )}
                    </div>
                    <span className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-[#8FA89F]">
                      {preset.sublabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* TEMPO / RACE PRESETS */}
          {mode === 'tempo_race' && (
            <div className="space-y-3.5">
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] text-slate-500 uppercase dark:text-[#8FA89F]">
                  <Gauge className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Target Pace</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {TEMPO_PACE_PRESETS_SEC.map((paceSec) => {
                    const active =
                      !showCustom &&
                      currentGoal.mode === 'target_pace' &&
                      !currentGoal.targetDistanceKm &&
                      currentGoal.targetPaceSecPerKm === paceSec;
                    return (
                      <button
                        key={paceSec}
                        type="button"
                        onClick={() =>
                          onApply(
                            buildTargetPaceGoal({
                              targetDistanceKm: null,
                              targetDurationSec: null,
                              targetPaceSecPerKm: paceSec,
                            })
                          )
                        }
                        className={`flex min-h-[48px] items-center justify-center gap-1 rounded-2xl border px-2 font-mono text-xs font-bold tabular-nums transition-all active:scale-[0.98] whitespace-nowrap sm:text-sm ${
                          active
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-[#0F2A21] dark:text-emerald-300'
                            : 'border-[#DCE7E2] bg-[#F4F8F6] text-slate-900 hover:border-emerald-400 dark:border-[#1A352C] dark:bg-[#091612] dark:text-[#F4FAF7] dark:hover:border-emerald-500/50'
                        }`}
                      >
                        <span>{formatPace(paceSec)}/km</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] text-slate-500 uppercase dark:text-[#8FA89F]">
                  <Timer className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Target Time</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {TEMPO_TIME_PRESETS_MIN.map((mins) => {
                    const active =
                      !showCustom &&
                      currentGoal.mode === 'time' &&
                      currentGoal.targetDurationSec === mins * 60;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => onApply(buildTimeGoal(mins))}
                        className={`flex min-h-[48px] items-center justify-center rounded-2xl border px-2 font-mono text-xs font-bold tabular-nums transition-all active:scale-[0.98] whitespace-nowrap sm:text-sm ${
                          active
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-[#0F2A21] dark:text-emerald-300'
                            : 'border-[#DCE7E2] bg-[#F4F8F6] text-slate-900 hover:border-emerald-400 dark:border-[#1A352C] dark:bg-[#091612] dark:text-[#F4FAF7] dark:hover:border-emerald-500/50'
                        }`}
                      >
                        <span>{mins} min</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Custom Toggle Button */}
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setShowCustom((prev) => !prev);
            }}
            aria-expanded={showCustom}
            className={`flex min-h-[48px] w-full items-center justify-between rounded-2xl border px-4 text-sm font-bold transition-colors ${
              showCustom
                ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500 dark:bg-[#0F2A21] dark:text-emerald-300'
                : 'border-dashed border-[#C2D6CD] bg-transparent text-slate-700 hover:border-emerald-500 hover:text-emerald-800 dark:border-[#244A3D] dark:text-[#CBE0D8] dark:hover:border-emerald-500/70 dark:hover:text-emerald-300'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Custom</span>
            </span>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {showCustom ? 'Editing' : 'Configure'}
            </span>
          </button>

          {/* Custom Form Panel */}
          {showCustom && (
            <form
              className="space-y-3 rounded-2xl border border-[#DCE7E2] bg-[#F4F8F6] p-4 dark:border-[#1A352C] dark:bg-[#091612]"
              onSubmit={(e) => {
                e.preventDefault();
                handleApplyCustom();
              }}
            >
              {mode === 'benchmark_2k' && (
                <div>
                  <label
                    htmlFor="custom-benchmark-km"
                    className="mb-1.5 block text-[11px] font-bold tracking-[0.1em] text-slate-500 uppercase dark:text-[#8FA89F]"
                  >
                    Target Distance (km)
                  </label>
                  <div className="relative">
                    <input
                      id="custom-benchmark-km"
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0.2"
                      max="200"
                      value={customDistanceInput}
                      onChange={(e) => {
                        setErrorMsg(null);
                        setCustomDistanceInput(e.target.value);
                      }}
                      placeholder="e.g. 3.5"
                      className="min-h-[46px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3.5 pr-12 font-mono text-base font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-xs font-bold text-slate-400 dark:text-[#6E8A80]">
                      km
                    </span>
                  </div>
                </div>
              )}

              {mode === 'intervals' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="custom-interval-rounds"
                        className="mb-1.5 flex items-center gap-1 text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                      >
                        <Hash className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        Rounds
                      </label>
                      <input
                        id="custom-interval-rounds"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="20"
                        value={customRoundsInput}
                        onChange={(e) => {
                          setErrorMsg(null);
                          setCustomRoundsInput(e.target.value);
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="custom-interval-work"
                        className="mb-1.5 flex items-center gap-1 text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                      >
                        <Zap className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        Work (m)
                      </label>
                      <input
                        id="custom-interval-work"
                        type="number"
                        inputMode="numeric"
                        min="100"
                        max="5000"
                        step="50"
                        value={customWorkMetersInput}
                        onChange={(e) => {
                          setErrorMsg(null);
                          setCustomWorkMetersInput(e.target.value);
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="custom-interval-rest"
                        className="mb-1.5 flex items-center gap-1 text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                      >
                        <Timer className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        Rest (s)
                      </label>
                      <input
                        id="custom-interval-rest"
                        type="number"
                        inputMode="numeric"
                        min="10"
                        max="600"
                        step="5"
                        value={customRestSecInput}
                        onChange={(e) => {
                          setErrorMsg(null);
                          setCustomRestSecInput(e.target.value);
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {previewIntervalsValid && (
                    <div className="font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {previewRounds}×
                      {previewWorkM >= 1000 && previewWorkM % 1000 === 0
                        ? `${previewWorkM / 1000} km`
                        : `${previewWorkM}m`}{' '}
                      · {previewRestSec}s rest (
                      {((previewRounds * previewWorkM) / 1000).toFixed(2)} km work)
                    </div>
                  )}
                </div>
              )}

              {mode === 'tempo_race' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 rounded-xl border border-[#DCE7E2] bg-white p-1 dark:border-[#1A352C] dark:bg-[#0D1E19]">
                    {(['pace', 'time'] as const).map((type) => {
                      const active = tempoCustomType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            setTempoCustomType(type);
                          }}
                          className={`min-h-[36px] rounded-lg text-xs font-bold transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#04140F]'
                              : 'text-slate-600 hover:text-slate-900 dark:text-[#8FA89F] dark:hover:text-white'
                          }`}
                        >
                          {type === 'pace' ? 'Target Pace' : 'Target Time'}
                        </button>
                      );
                    })}
                  </div>

                  {tempoCustomType === 'pace' ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="custom-pace-min"
                            className="mb-1 block text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                          >
                            Pace Min
                          </label>
                          <input
                            id="custom-pace-min"
                            type="number"
                            inputMode="numeric"
                            min="2"
                            max="30"
                            value={customPaceMinInput}
                            onChange={(e) => {
                              setErrorMsg(null);
                              setCustomPaceMinInput(e.target.value);
                            }}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="custom-pace-sec"
                            className="mb-1 block text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                          >
                            Pace Sec
                          </label>
                          <input
                            id="custom-pace-sec"
                            type="number"
                            inputMode="numeric"
                            min="0"
                            max="59"
                            value={customPaceSecInput}
                            onChange={(e) => {
                              setErrorMsg(null);
                              setCustomPaceSecInput(e.target.value);
                            }}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="custom-tempo-dist"
                          className="mb-1 block text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                        >
                          Distance (km, optional)
                        </label>
                        <input
                          id="custom-tempo-dist"
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          min="0.2"
                          max="200"
                          value={customTempoDistInput}
                          onChange={(e) => {
                            setErrorMsg(null);
                            setCustomTempoDistInput(e.target.value);
                          }}
                          placeholder="Leave blank for open pace"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums outline-none placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:placeholder:text-[#5F7A70] dark:focus:border-emerald-500"
                        />
                      </div>

                      {previewPaceSec >= 120 && previewPaceSec <= 1800 && (
                        <div className="font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                          {formatPace(previewPaceSec)}/km
                          {hasPreviewTempoDist
                            ? ` · ${previewTempoDist.toFixed(1)} km in ${formatDuration(
                                Math.round(previewTempoDist * previewPaceSec)
                              )}`
                            : ' · Open distance'}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="custom-tempo-time"
                        className="mb-1.5 block text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase dark:text-[#8FA89F]"
                      >
                        Target Duration (minutes)
                      </label>
                      <div className="relative">
                        <input
                          id="custom-tempo-time"
                          type="number"
                          inputMode="numeric"
                          min="1"
                          max="360"
                          value={customTimeMinInput}
                          onChange={(e) => {
                            setErrorMsg(null);
                            setCustomTimeMinInput(e.target.value);
                          }}
                          className="min-h-[46px] w-full rounded-xl border border-[#DCE7E2] bg-white px-3.5 pr-12 font-mono text-base font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-white dark:focus:border-emerald-500"
                        />
                        <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-xs font-bold text-slate-400 dark:text-[#6E8A80]">
                          min
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {errorMsg && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-[#04140F] dark:hover:bg-emerald-400"
              >
                Apply Custom Target
              </button>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-end border-t border-[#DCE7E2] bg-[#F4F8F6] px-5 py-3 dark:border-[#1A352C] dark:bg-[#091612]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-[#DCE7E2] bg-white px-5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-[#CBE0D8] dark:hover:bg-[#10261F]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
