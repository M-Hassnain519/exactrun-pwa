export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-8 text-slate-900 dark:bg-[#0B111E] dark:text-slate-100 sm:py-12">
      <main className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs sm:p-8 dark:border-slate-800 dark:bg-[#11192B]">
        <a
          href="/"
          className="inline-flex items-center text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
        >
          &larr; Back to ExactRun
        </a>

        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Privacy Policy
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          ExactRun · Precision GPS Run Tracker · Updated December 2026
        </p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <section className="space-y-2 border-t border-slate-100 pt-5 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              1. Foreground GPS Location Usage
            </h2>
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

          <section className="space-y-2 border-t border-slate-100 pt-5 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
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

          <section className="space-y-2 border-t border-slate-100 pt-5 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              3. Offline Storage &amp; Data Persistence
            </h2>
            <p>
              Saved runs, active session recovery drafts, and app preferences are stored
              locally on your device (localStorage and IndexedDB) so tracking and history
              remain available offline and sync automatically when connectivity returns.
            </p>
          </section>

          <section className="space-y-2 border-t border-slate-100 pt-5 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              4. Advertising &amp; Data Controls
            </h2>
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
      </main>
    </div>
  );
}
