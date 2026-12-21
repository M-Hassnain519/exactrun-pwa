import { useEffect, useState } from 'react';
import { ArrowRight, MapPin, Share2, Timer, Volume2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import { Button, Card } from './ui';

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
      className="fixed inset-0 z-[9999] flex flex-col justify-between bg-er-bg/98 px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:px-10 sm:py-8"
      role="dialog"
      aria-modal="true"
      aria-label="ExactRun quick guide"
    >
      {/* Top brand bar */}
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2">
        <BrandLogo theme={theme} size="lg" />
        <span className="text-xs font-medium text-er-muted tabular-nums whitespace-nowrap">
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
                <div className="text-xs font-bold text-er-brand-soft-fg">
                  {activeStep.indexLabel}
                </div>
                <h2 className="er-screen-title sm:text-4xl">
                  {activeStep.title}
                </h2>
                <p className="er-body sm:text-base">
                  {activeStep.description}
                </p>
              </motion.div>
            </AnimatePresence>

            {stepIndex === STEPS.length - 1 && (
              <div className="pt-2">
                <Button variant="primary" size="md" onClick={onDismiss}>
                  <span>Go to Track</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <Card padding="lg" className="overflow-hidden">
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
                    <div className="flex items-center justify-between border-b border-er-divider pb-4">
                      <div className="flex items-center gap-3">
                        <MapPin
                          className="h-5 w-5 text-er-brand-soft-fg"
                          aria-hidden="true"
                        />
                        <div>
                          <div className="text-sm font-semibold text-er-brand-soft-fg">
                            Strong GPS
                          </div>
                          <div className="er-caption">Sub-8m precision lock</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="er-metric text-lg">±4.8 m</div>
                        <div className="er-caption">Accuracy</div>
                      </div>
                    </div>

                    <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-er-md border border-er-border bg-er-surface-alt">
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
                    <div className="flex items-end justify-between border-b border-er-divider pb-4">
                      <div>
                        <div className="er-caption">Distance</div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="font-display text-5xl font-bold tracking-tight tabular-nums text-er-primary sm:text-6xl">
                            {livePreviewDistance.toFixed(3)}
                          </span>
                          <span className="text-base font-semibold text-er-brand-soft-fg">
                            km
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="er-caption">Avg Pace</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-er-brand-soft-fg">
                          4:46
                        </div>
                        <div className="er-caption">min / km</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-border bg-er-surface-alt px-4 py-3">
                      <div className="flex items-center gap-2.5 text-xs font-semibold text-er-primary">
                        <Timer
                          className="h-4 w-4 text-er-brand-soft-fg"
                          aria-hidden="true"
                        />
                        <span>500m Splits</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-er-brand-soft-fg">
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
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
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-er-md border border-er-border bg-er-surface-alt px-4 py-4">
                      <div>
                        <div className="er-caption">Morning 5 km Run</div>
                        <div className="mt-1 font-display text-4xl font-bold tabular-nums text-er-primary">
                          5.000{' '}
                          <span className="text-lg text-er-brand-soft-fg">km</span>
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-2 rounded-er-md bg-er-brand px-3.5 py-2 text-xs font-semibold text-er-brand-fg">
                        <Share2 className="h-4 w-4" aria-hidden="true" />
                        <span>Share</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                        <div className="er-caption">Duration</div>
                        <div className="er-metric mt-1 text-sm">23:48</div>
                      </div>
                      <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                        <div className="er-caption">Avg Pace</div>
                        <div className="er-metric mt-1 text-sm">4:46 /km</div>
                      </div>
                      <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                        <div className="er-caption">Calories</div>
                        <div className="er-metric mt-1 text-sm">358 kcal</div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </Card>
          </div>
        </div>
      </div>

      {/* Bottom progress tabs & Skip button */}
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 border-t border-er-border pt-5">
        <div className="flex items-center gap-4 sm:gap-6">
          {STEPS.map((step, idx) => {
            const isActive = idx === stepIndex;
            return (
              <button
                key={step.indexLabel}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`group flex min-h-[44px] flex-col justify-center rounded-er-sm text-left transition-colors ${
                  isActive
                    ? 'text-er-brand-soft-fg'
                    : 'text-er-muted hover:text-er-primary'
                }`}
              >
                <span className="text-xs font-semibold whitespace-nowrap">
                  {step.indexLabel}
                </span>
                <span className="mt-1.5 block h-0.5 w-full overflow-hidden rounded-full bg-er-border">
                  {isActive && (
                    <motion.span
                      key={`bar-${stepIndex}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: STEP_DURATION_MS / 1000,
                        ease: 'linear',
                      }}
                      className="block h-full w-full origin-left bg-er-brand"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <Button variant="outline" size="md" onClick={onDismiss}>
          Skip
        </Button>
      </div>
    </div>
  );
}
