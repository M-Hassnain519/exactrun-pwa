import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FileText, ShieldCheck, X } from 'lucide-react';

interface PrivacyTermsModalProps {
  onClose: () => void;
}

export function PrivacyTermsModal({ onClose }: PrivacyTermsModalProps) {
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

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Privacy Policy and Terms of Service"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative z-[1] flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#FFFFFF] shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-[#FFFFFF] px-5 py-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="flex items-center gap-2.5">
            <FileText className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Privacy Policy &amp; Terms of Use
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ExactRun GPS Tracker · Last updated December 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close Privacy Policy and Terms"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Policy Body */}
        <div className="space-y-5 overflow-y-auto overscroll-contain bg-[#FFFFFF] px-5 py-5 text-sm leading-relaxed text-slate-600 sm:px-6 dark:bg-[#0F172A] dark:text-slate-300">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              1. GPS Location Data &amp; Activity Tracking
            </h3>
            <p className="text-xs leading-relaxed">
              ExactRun accesses your device&apos;s location services only while tracking or locking GPS before a run. Coordinates are processed locally on your device using Kalman filtering and anti-drift validation to calculate distance, pace, 500m/1 km splits, and route maps. Run history and active session recovery snapshots are stored locally in your browser.
            </p>
            <p className="text-xs leading-relaxed">
              If you choose to sign in with Google, your run history, profile metrics, and verified points are optionally backed up to your private cloud account in Firebase Firestore so you can restore them across devices. ExactRun never sells or shares your raw GPS route coordinates with third-party data brokers.
            </p>
          </section>

          <section className="space-y-1.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              2. Profile Metrics, Points &amp; Weekly Leaderboards
            </h3>
            <p className="text-xs leading-relaxed">
              Optional body metrics (weight, height, age, gender) entered in Profile are used exclusively to compute on-device BMI and calorie burn estimates. Verified GPS runs earn up to 50 running points/day (10 pts/km) plus a +5 daily 2.0 km+ streak bonus. Once you unlock weekly standings (3-day streak or 15 total points) and sign in, only non-personal standing fields (display name, weekly points, streak count, and Bronze 1–Platinum 3 rank tier) appear on the leaderboard—never your email address or GPS routes.
            </p>
          </section>

          <section className="space-y-1.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              3. Rewarded Advertising, Cookies &amp; Device Identifiers
            </h3>
            <p className="text-xs leading-relaxed">
              ExactRun offers strictly user-initiated Rewarded Ads inside Profile (maximum 3 completions per local calendar day, +3 points each). Rewarded ads never interrupt runs or trigger automatically. When live third-party advertising networks (such as Google AdSense, Google IMA, or Google AdMob for installed Android/PWA packages) are active, those ad partners may use cookies, local storage, or mobile advertising identifiers (AAID/IDFA) to deliver, frequency-cap, measure, and prevent fraud on ads, and to show personalized or non-personalized ads according to your consent and device settings.
            </p>
            <p className="text-xs leading-relaxed">
              You can manage cookie preferences in your browser settings or reset/limit ad personalization via your device&apos;s Google / Android Ads privacy settings. In Preview/Test mode, no external ad tracking cookies are loaded.
            </p>
          </section>

          <section className="space-y-1.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              4. Terms of Use, Fair Play &amp; Safety
            </h3>
            <p className="text-xs leading-relaxed">
              ExactRun is a personal fitness tracking tool and does not provide medical advice. Always remain alert to traffic, weather, and terrain while running outdoors. Points, streaks, and rewarded ad credits are subject to automated verification and daily caps; tampered payloads, unrealistic speeds, or incomplete ad views are rejected without points.
            </p>
          </section>

          <section className="space-y-1.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              5. Your Data Controls
            </h3>
            <p className="text-xs leading-relaxed">
              You may edit or delete individual runs in History, clear local browser storage at any time, or sign out from Google Sync in Profile.
            </p>
          </section>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-[#FFFFFF] px-5 py-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>GPS routes stay private to your account</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
