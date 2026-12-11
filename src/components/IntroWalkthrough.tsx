import { useEffect, useState } from 'react';
import { ArrowRight, MapPin, Share2, Timer, Volume2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';

interface IntroWalkthroughProps {
  theme: AppTheme;
  onDismiss: () => void;
}

const STEP_DURATION_MS = 3800;

const STEPS = [
  {
    indexLabel: '1. Lock GPS',
    title: 'Get a clean satellite lock',
    description: 'Wait for a Strong or Good GPS lock before pressing Start Run.',
  },
  {
    indexLabel: '2. Run',
    title: 'Track pace & 500m splits',
    description: 'Follow your route with voice alerts every kilometer and a distraction-free view.',
  },
  {
    indexLabel: '3. Track & Share',
    title: 'Save runs & share cards',
    description: 'Fine-tune distance if needed and export clean route cards.',
  },
] as const;

export function IntroWalkthrough({ theme, onDismiss }: IntroWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [livePreviewDistance, setLivePreviewDistance] = useState(1.424);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (stepIndex < STEPS.length - 1) {
        setStepIndex((prev) => prev + 1);
      } else {
        onDismiss();
      }
    }, STEP_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [stepIndex, onDismiss]);

  useEffect(() => {
    if (stepIndex !== 1) return;
    setLivePreviewDistance(1.424);
    const interval = window.setInterval(() => {
      setLivePreviewDistance((prev) => Number((prev + 0.004).toFixed(3)));
    }, 240);
    return () => window.clearInterval(interval);
  }, [stepIndex]);

  const activeStep = STEPS[stepIndex];

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col justify-between bg-[#F8FAFC]/98 px-5 py-6 backdrop-blur-md sm:px-10 sm:py-8 dark:bg-[#0B111E]/98"
      role="dialog"
      aria-modal="true"
      aria-label="ExactRun quick guide"
    >
      {/* Top brand bar */}
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between">
        <BrandLogo theme={theme} size="lg" />
        <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
          Step {stepIndex + 1} of {STEPS.length}
        </span>
      </div>

      {/* Center showcase */}
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center py-6">
        <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={stepIndex}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-3"
              >
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {activeStep.indexLabel}
                </div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance] dark:text-white">
                  {activeStep.title}
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  {activeStep.description}
                </p>
              </motion.div>
            </AnimatePresence>

            {stepIndex === STEPS.length - 1 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onDismiss}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <span>Go to Track</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
              <AnimatePresence mode="wait">
                {stepIndex === 0 && (
                  <motion.div
                    key="step-0"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-5"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <MapPin className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        <div>
                          <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                            Strong GPS
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Sub-8m precision lock
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          ±4.8 m
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Accuracy</div>
                      </div>
                    </div>

                    <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                      <svg viewBox="0 0 320 150" className="h-full w-full" aria-hidden="true">
                        <motion.circle
                          cx="160"
                          cy="75"
                          r="44"
                          fill="rgba(5, 150, 105, 0.1)"
                          stroke="rgba(5, 150, 105, 0.45)"
                          strokeWidth="1.5"
                          initial={{ scale: 1.35, opacity: 0.25 }}
                          animate={{ scale: 0.75, opacity: 0.9 }}
                          transition={{
                            duration: 2.2,
                            repeat: Infinity,
                            repeatType: 'reverse',
                            ease: 'easeInOut',
                          }}
                          style={{ transformOrigin: '160px 75px' }}
                        />
                        <motion.path
                          d="M 40 94 Q 100 80 160 75 T 284 56"
                          fill="none"
                          stroke="#059669"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          initial={{ pathLength: 0.2 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 2.2, ease: 'easeOut' }}
                        />
                        <circle
                          cx="160"
                          cy="75"
                          r="6"
                          fill="#059669"
                          stroke="#ffffff"
                          strokeWidth="2.5"
                        />
                      </svg>
                    </div>
                  </motion.div>
                )}

                {stepIndex === 1 && (
                  <motion.div
                    key="step-1"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-5"
                  >
                    <div className="flex items-end justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Distance</div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="font-display text-5xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-6xl dark:text-white">
                            {livePreviewDistance.toFixed(3)}
                          </span>
                          <span className="text-base font-semibold text-emerald-600 dark:text-emerald-400">
                            km
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Avg Pace</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          4:46
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">min / km</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
                      <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <Timer className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span>500m Splits</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <Volume2 className="h-4 w-4" />
                        <span>1 km Voice Alert</span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {stepIndex === 2 && (
                  <motion.div
                    key="step-2"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 dark:border-slate-800 dark:bg-slate-950">
                      <div>
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Morning 5 km Run
                        </div>
                        <div className="mt-1 font-display text-4xl font-bold tabular-nums text-slate-900 dark:text-white">
                          5.000 <span className="text-lg text-emerald-600 dark:text-emerald-400">km</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white">
                        <Share2 className="h-4 w-4" />
                        <span>Share</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Duration</div>
                        <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          23:48
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Pace</div>
                        <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          4:46 /km
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Calories</div>
                        <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          358 kcal
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom progress tabs & Skip button */}
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5 dark:border-slate-800">
        <div className="flex items-center gap-4 sm:gap-6">
          {STEPS.map((step, idx) => {
            const isActive = idx === stepIndex;
            return (
              <button
                key={step.indexLabel}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`group flex min-h-[44px] flex-col justify-center text-left transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                  isActive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300'
                }`}
              >
                <span className="text-xs font-semibold whitespace-nowrap">
                  {step.indexLabel}
                </span>
                <span className="mt-1.5 block h-0.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  {isActive && (
                    <motion.span
                      key={`bar-${stepIndex}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: STEP_DURATION_MS / 1000,
                        ease: 'linear',
                      }}
                      className="block h-full w-full origin-left bg-emerald-600 dark:bg-emerald-400"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[44px] shrink-0 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-600 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          Skip
        </button>
      </div>
    </div>
  );
}
