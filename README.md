# ExactRun

**Precision GPS Running & Pace Tracker PWA**

Track every exact run with multi-layer anti-drift GPS filtering, Kalman coordinate smoothing, live OpenStreetMap routing, 500m and 1 km split alerts, and shareable run cards—installable directly as a Progressive Web App.

**Live App:** [https://exactrun-pwa.vercel.app/](https://exactrun-pwa.vercel.app/)

---

## Features

- **Anti-Drift GPS Accuracy Engine**: Multi-layer accuracy gating, velocity bounds, Kalman coordinate smoothing, and pause/resume anchor recovery to prevent GPS jump artifacts.
- **Pre-Run Calibration & Countdown**: Live signal quality indicator (`Strong`, `Good`, `Weak`, `Acquiring`), target distance presets (`1 km`, `2 km`, `3 km`, `5 km`, `10 km`, `Open Run`), and configurable countdown (`Off`, `3s`, `5s`) with `+10s` and `Skip`.
- **Live Run Tracking**: Distraction-free metrics (distance, active timer, average pace), interactive OpenStreetMap route trace via Leaflet, Screen Wake Lock support, active session recovery, and 500m / 1 km split tracking with optional spoken 1 km voice alerts.
- **Post-Run Summary & Share Cards**: Full route preview, split breakdowns, distance fine-tuning with automatic pace and calorie recalculation, and 3 shareable Run Card variants.
- **Ranks, Streaks & Leaderboard**: Weekly Monday–Sunday progression across 9 tiers (`Bronze 1–3`, `Gold 1–3`, `Platinum 1–3`), verified running points (`10 pts/km`, capped at `50 pts/day`), consecutive `2.0+ km` daily streaks (`+5 pts/day`), user-initiated rewarded ads (`+3 pts/ad`, max `3/day`), and leaderboard unlock at `15 total points` or a `3-day` streak.
- **Optional Cloud Sync & Themes**: Guest-first local persistence with optional Google Sign-In and Firebase Firestore backup, plus Light (default) and Dark theme toggle in Profile.
- **Installable Auto-Updating PWA**: Web App Manifest, offline caching via service worker, install prompt, and automatic in-app version update banner.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Mapping & UI:** Leaflet (OpenStreetMap), Lucide React, Motion
- **Backend & Sync:** Firebase Authentication (Google Sign-In) & Cloud Firestore
- **PWA:** Service Worker (`public/sw.js`), Web App Manifest (`public/manifest.json`), version checker (`public/version.json`)

---

## Getting Started

```bash
# Install dependencies
npm install

# Start local development server (http://localhost:3000)
npm run dev

# Type-check
npm run lint

# Build for production
npm run build
```
