import { useState } from 'react';
import {
  Check,
  Gauge,
  Hash,
  SlidersHorizontal,
  Timer,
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
import { Button, Dialog, Input, SegmentedControl } from './ui';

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

const TEMPO_CUSTOM_OPTIONS = [
  { value: 'pace' as const, label: 'Target Pace' },
  { value: 'time' as const, label: 'Target Time' },
];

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

  return (
    <Dialog
      title={headerMeta.title}
      subtitle={headerMeta.subtitle}
      ariaLabel={`${headerMeta.title} options`}
      closeLabel={`Close ${headerMeta.title} options`}
      icon={<HeaderIcon className="h-5 w-5" strokeWidth={2.2} />}
      maxWidth="md"
      onClose={onClose}
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
      }
    >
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
                aria-pressed={active}
                onClick={() => onApply(buildDistanceGoal(km))}
                className={`flex min-h-[54px] items-center justify-between rounded-er-md border px-4 font-mono text-base font-bold tabular-nums transition-all active:scale-[0.98] ${
                  active
                    ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                    : 'border-er-border bg-er-surface-alt text-er-primary hover:border-er-brand-border'
                }`}
              >
                <span>{km.toFixed(1)} km</span>
                {active && (
                  <Check
                    className="h-4 w-4 text-er-brand-soft-fg"
                    strokeWidth={3}
                    aria-hidden="true"
                  />
                )}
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
                aria-pressed={active}
                onClick={() =>
                  onApply(
                    buildIntervalsGoal({
                      rounds: preset.rounds,
                      workDistanceMeters: preset.workDistanceMeters,
                      restDurationSec: preset.restDurationSec,
                    })
                  )
                }
                className={`flex min-h-[62px] flex-col items-start justify-center rounded-er-md border px-3.5 py-2.5 text-left transition-all active:scale-[0.98] ${
                  active
                    ? 'border-er-brand bg-er-brand-soft text-er-primary'
                    : 'border-er-border bg-er-surface-alt text-er-primary hover:border-er-brand-border'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {preset.label}
                  </span>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg"
                      strokeWidth={3}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <span className="er-caption mt-0.5">{preset.sublabel}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* TEMPO / RACE PRESETS */}
      {mode === 'tempo_race' && (
        <div className="space-y-4">
          <div>
            <div className="er-label mb-2 flex items-center gap-1.5">
              <Gauge
                className="h-3.5 w-3.5 text-er-brand-soft-fg"
                aria-hidden="true"
              />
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
                    aria-pressed={active}
                    onClick={() =>
                      onApply(
                        buildTargetPaceGoal({
                          targetDistanceKm: null,
                          targetDurationSec: null,
                          targetPaceSecPerKm: paceSec,
                        })
                      )
                    }
                    className={`flex min-h-[48px] items-center justify-center rounded-er-md border px-2 font-mono text-xs font-bold tabular-nums transition-all active:scale-[0.98] whitespace-nowrap sm:text-sm ${
                      active
                        ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                        : 'border-er-border bg-er-surface-alt text-er-primary hover:border-er-brand-border'
                    }`}
                  >
                    <span>{formatPace(paceSec)}/km</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="er-label mb-2 flex items-center gap-1.5">
              <Timer
                className="h-3.5 w-3.5 text-er-brand-soft-fg"
                aria-hidden="true"
              />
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
                    aria-pressed={active}
                    onClick={() => onApply(buildTimeGoal(mins))}
                    className={`flex min-h-[48px] items-center justify-center rounded-er-md border px-2 font-mono text-xs font-bold tabular-nums transition-all active:scale-[0.98] whitespace-nowrap sm:text-sm ${
                      active
                        ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                        : 'border-er-border bg-er-surface-alt text-er-primary hover:border-er-brand-border'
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
        className={`flex min-h-[48px] w-full items-center justify-between rounded-er-md border px-4 text-sm font-semibold transition-colors ${
          showCustom
            ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
            : 'border-dashed border-er-border-strong bg-transparent text-er-secondary hover:border-er-brand hover:text-er-primary'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal
            className="h-4 w-4 text-er-brand-soft-fg"
            aria-hidden="true"
          />
          <span>Custom</span>
        </span>
        <span className="text-xs font-semibold text-er-brand-soft-fg">
          {showCustom ? 'Editing' : 'Configure'}
        </span>
      </button>

      {/* Custom Form Panel */}
      {showCustom && (
        <form
          className="space-y-3 rounded-er-md border border-er-border bg-er-surface-alt p-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleApplyCustom();
          }}
        >
          {mode === 'benchmark_2k' && (
            <Input
              id="custom-benchmark-km"
              label="Target Distance (km)"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="0.2"
              max="200"
              suffix="km"
              tabular
              value={customDistanceInput}
              onChange={(e) => {
                setErrorMsg(null);
                setCustomDistanceInput(e.target.value);
              }}
              placeholder="e.g. 3.5"
            />
          )}

          {mode === 'intervals' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Input
                  id="custom-interval-rounds"
                  label="Rounds"
                  labelIcon={<Hash className="h-3 w-3" />}
                  compactLabel
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="20"
                  tabular
                  value={customRoundsInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setCustomRoundsInput(e.target.value);
                  }}
                />
                <Input
                  id="custom-interval-work"
                  label="Work (m)"
                  labelIcon={<Zap className="h-3 w-3" />}
                  compactLabel
                  type="number"
                  inputMode="numeric"
                  min="100"
                  max="5000"
                  step="50"
                  tabular
                  value={customWorkMetersInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setCustomWorkMetersInput(e.target.value);
                  }}
                />
                <Input
                  id="custom-interval-rest"
                  label="Rest (s)"
                  labelIcon={<Timer className="h-3 w-3" />}
                  compactLabel
                  type="number"
                  inputMode="numeric"
                  min="10"
                  max="600"
                  step="5"
                  tabular
                  value={customRestSecInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setCustomRestSecInput(e.target.value);
                  }}
                />
              </div>

              {previewIntervalsValid && (
                <div className="font-mono text-xs font-semibold tabular-nums text-er-brand-soft-fg">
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
              <SegmentedControl
                ariaLabel="Custom tempo target type"
                options={TEMPO_CUSTOM_OPTIONS}
                value={tempoCustomType}
                onChange={(val) => {
                  setErrorMsg(null);
                  setTempoCustomType(val);
                }}
                fullWidth
              />

              {tempoCustomType === 'pace' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Input
                      id="custom-pace-min"
                      label="Pace Min"
                      compactLabel
                      type="number"
                      inputMode="numeric"
                      min="2"
                      max="30"
                      tabular
                      value={customPaceMinInput}
                      onChange={(e) => {
                        setErrorMsg(null);
                        setCustomPaceMinInput(e.target.value);
                      }}
                    />
                    <Input
                      id="custom-pace-sec"
                      label="Pace Sec"
                      compactLabel
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="59"
                      tabular
                      value={customPaceSecInput}
                      onChange={(e) => {
                        setErrorMsg(null);
                        setCustomPaceSecInput(e.target.value);
                      }}
                    />
                  </div>

                  <Input
                    id="custom-tempo-dist"
                    label="Distance (km, optional)"
                    compactLabel
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0.2"
                    max="200"
                    tabular
                    value={customTempoDistInput}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setCustomTempoDistInput(e.target.value);
                    }}
                    placeholder="Leave blank for open pace"
                  />

                  {previewPaceSec >= 120 && previewPaceSec <= 1800 && (
                    <div className="font-mono text-xs font-semibold tabular-nums text-er-brand-soft-fg">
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
                <Input
                  id="custom-tempo-time"
                  label="Target Duration (minutes)"
                  compactLabel
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="360"
                  suffix="min"
                  tabular
                  value={customTimeMinInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setCustomTimeMinInput(e.target.value);
                  }}
                />
              )}
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-semibold text-er-error-fg" role="alert">
              {errorMsg}
            </p>
          )}

          <Button type="submit" variant="primary" size="lg" fullWidth>
            Apply Custom Target
          </Button>
        </form>
      )}
    </Dialog>
  );
}
