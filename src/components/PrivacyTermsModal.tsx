import { FileText, ShieldCheck } from 'lucide-react';
import { Button, Dialog, Divider } from './ui';

interface PrivacyTermsModalProps {
  onClose: () => void;
}

export function PrivacyTermsModal({ onClose }: PrivacyTermsModalProps) {
  return (
    <Dialog
      title="Privacy Policy & Terms of Use"
      subtitle="ExactRun GPS Tracker · Last updated December 2026"
      ariaLabel="Privacy Policy and Terms of Service"
      closeLabel="Close Privacy Policy and Terms"
      icon={<FileText className="h-5 w-5" />}
      maxWidth="2xl"
      onClose={onClose}
      bodyClassName="space-y-5 px-5 py-5 text-sm leading-relaxed text-er-secondary sm:px-6"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-er-muted">
            <ShieldCheck className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
            <span>GPS routes stay private to your account</span>
          </span>
          <Button variant="primary" size="md" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-er-primary">
          1. GPS Location Data &amp; Activity Tracking
        </h3>
        <p className="text-xs leading-relaxed">
          ExactRun accesses your device&apos;s location services only while tracking or locking GPS before a run. Coordinates are processed locally on your device using Kalman filtering and anti-drift validation to calculate distance, pace, 500m/1 km splits, and route maps. Run history and active session recovery snapshots are stored locally in your browser.
        </p>
        <p className="text-xs leading-relaxed">
          If you choose to sign in with Google, your run history, profile metrics, and verified points are optionally backed up to your private cloud account in Firebase Firestore so you can restore them across devices. ExactRun never sells or shares your raw GPS route coordinates with third-party data brokers.
        </p>
      </section>

      <Divider />

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-er-primary">
          2. Profile Metrics, Points &amp; Weekly Leaderboards
        </h3>
        <p className="text-xs leading-relaxed">
          Optional body metrics (weight, height, age, gender) entered in Profile are used exclusively to compute on-device BMI and calorie burn estimates. Verified GPS runs earn up to 50 running points/day (10 pts/km) plus a +5 daily 2.0 km+ streak bonus. Once you unlock weekly standings (3-day streak or 15 total points) and sign in, only non-personal standing fields (display name, weekly points, streak count, and Bronze 1–Platinum 3 rank tier) appear on the leaderboard—never your email address or GPS routes.
        </p>
      </section>

      <Divider />

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-er-primary">
          3. Rewarded Advertising, Cookies &amp; Device Identifiers
        </h3>
        <p className="text-xs leading-relaxed">
          ExactRun offers strictly user-initiated Rewarded Ads inside Profile (maximum 3 completions per local calendar day, +3 points each). Rewarded ads never interrupt runs or trigger automatically. When live third-party advertising networks (such as Google AdSense, Google IMA, or Google AdMob for installed Android/PWA packages) are active, those ad partners may use cookies, local storage, or mobile advertising identifiers (AAID/IDFA) to deliver, frequency-cap, measure, and prevent fraud on ads, and to show personalized or non-personalized ads according to your consent and device settings.
        </p>
        <p className="text-xs leading-relaxed">
          You can manage cookie preferences in your browser settings or reset/limit ad personalization via your device&apos;s Google / Android Ads privacy settings. In Preview/Test mode, no external ad tracking cookies are loaded.
        </p>
      </section>

      <Divider />

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-er-primary">
          4. Terms of Use, Fair Play &amp; Safety
        </h3>
        <p className="text-xs leading-relaxed">
          ExactRun is a personal fitness tracking tool and does not provide medical advice. Always remain alert to traffic, weather, and terrain while running outdoors. Points, streaks, and rewarded ad credits are subject to automated verification and daily caps; tampered payloads, unrealistic speeds, or incomplete ad views are rejected without points.
        </p>
      </section>

      <Divider />

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-er-primary">
          5. Your Data Controls
        </h3>
        <p className="text-xs leading-relaxed">
          You may edit or delete individual runs in History, clear local browser storage at any time, or sign out from Google Sync in Profile.
        </p>
      </section>
    </Dialog>
  );
}
