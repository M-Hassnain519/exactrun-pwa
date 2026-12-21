import { Card, Divider } from './ui';

export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-er-bg px-4 py-8 text-er-primary sm:py-12">
      <Card as="main" padding="lg" className="mx-auto max-w-2xl sm:p-8">
        <a
          href="/"
          className="inline-flex min-h-[36px] items-center text-sm font-semibold text-er-brand-soft-fg hover:underline"
        >
          &larr; Back to ExactRun
        </a>

        <h1 className="er-screen-title mt-3">Privacy Policy</h1>
        <p className="er-caption mt-1">
          ExactRun · Precision GPS Run Tracker · Updated December 2026
        </p>

        <div className="er-body mt-6 space-y-5">
          <Divider />
          <section className="space-y-2">
            <h2 className="er-section-title">1. Foreground GPS Location Usage</h2>
            <p>
              ExactRun accesses your device&apos;s GPS location strictly in the foreground
              while locking signal or actively tracking a run. ExactRun does not track your
              location in the background when the app is closed.
            </p>
            <p>
              GPS coordinates are processed locally on your device to calculate distance,
              pace, 500m/1 km splits, and route maps. ExactRun never sells or shares your
              raw GPS route coordinates with third-party data brokers.
            </p>
          </section>

          <Divider />
          <section className="space-y-2">
            <h2 className="er-section-title">
              2. Optional Account Sign-In &amp; Cloud Sync
            </h2>
            <p>
              Signing in with Google is optional. When enabled, ExactRun uses Firebase
              Authentication and Cloud Firestore to store and sync your run history, profile
              metrics, and verified points to your private account across devices.
            </p>
            <p>
              If you unlock weekly standings while signed in, only non-personal standing
              fields (display name, weekly points, streak count, and rank tier) appear on
              the leaderboard—never your email address or GPS route coordinates.
            </p>
          </section>

          <Divider />
          <section className="space-y-2">
            <h2 className="er-section-title">
              3. Offline Storage &amp; Data Persistence
            </h2>
            <p>
              Saved runs, active session recovery drafts, and app preferences are stored
              locally on your device (localStorage and IndexedDB) so tracking and history
              remain available offline and sync automatically when connectivity returns.
            </p>
          </section>

          <Divider />
          <section className="space-y-2">
            <h2 className="er-section-title">4. Advertising &amp; Data Controls</h2>
            <p>
              ExactRun displays banner ads outside active runs and optional, user-initiated
              rewarded ads in Profile. Third-party ad partners may use standard cookies or
              device identifiers according to your browser or device privacy settings.
            </p>
            <p>
              You can delete saved runs in History, clear local browser storage at any time,
              or sign out from Google Sync inside Profile.
            </p>
          </section>
        </div>
      </Card>
    </div>
  );
}
