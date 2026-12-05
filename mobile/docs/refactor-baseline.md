# Refactor baseline

The state of the app before the restructure into `core/` and `features/` began. Every later phase
must still pass these checks.

- Branch: `refactor/mobile-standalone`, created from `feat/vibora-analysis` at `be57220` on 5 Dec 2026.
- Device: the app at `be57220` ran correctly on a phone in Expo Go (SDK 58), checked by Itamar.

## Checks

Run from `mobile/`.

| Check | Command | Baseline |
|---|---|---|
| Type check | `npm run typecheck` (app, then the 360° viewer) | passes |
| Tests | `npm test` | 60 pass, 0 fail (19 at phase 0; 13 viewer tests moved in phase 1; 23 core tests in phase 2; 5 in phase 3, including the 117-call server contract) |
| Lint | `npm run lint` | 0 errors, 42 warnings (listed below) |
| Self-contained | nothing in `mobile/` imports from outside it; CI installs and builds `mobile/` alone | passes (since phase 1) |
| iOS bundle | `npx expo export -p ios --output-dir <folder outside the repo>` | builds |
| Android bundle | `npx expo export -p android --output-dir <folder outside the repo>` | builds |
| Web bundle | `npx expo export -p web --output-dir <folder outside the repo>` | builds |
| Phone | `docs/smoke-test.md` | passes |

## Known lint debt

Lint was introduced in phase 0 with Expo's standard rules. Existing code breaks five React rules.
Fixing them changes behaviour, so they are warnings for now (see `eslint.config.js`). A rule goes
back to `error` once its count reaches zero. Do not add new cases.

| Rule | Count | What it means | Where |
|---|---|---|---|
| `react-hooks/refs` | 17 | A ref is read or written while rendering | `coach/[id]`, `coach/index`, `feed/post/[id]`, `me/reel`, `upload` (6), `ui/coachReport`, `ui/reel` (4), `viewer/Viewer` (2) |
| `react-hooks/set-state-in-effect` | 12 | State is set directly at the start of an effect, causing an extra render | `chat/[id]`, `coach/join`, `feed/compose`, `feed/index`, `feed/post/[id]`, `me/reel`, `sign-in`, `lib/app`, `ui/Gallery`, `ui/feedPost`, `ui/viewerInit`, `viewer/Viewer` |
| `react-hooks/exhaustive-deps` | 7 | An effect does not list everything it uses, so it can run with stale values | `coach/join`, `market/edit/[id]`, `market/index`, `sign-in`, `ui/Gallery`, `ui/viewerInit`, `viewer/Viewer` |
| `react-hooks/immutability` | 4 | A value is changed after React received it | `feed/compose` (2), `ui/coachReport` (2) |
| `react-hooks/purity` | 2 | Rendering calls something impure, such as the current time | `chat/[id]`, `chat/game` |

Paths are under `src/app/(tabs)/` unless they start with `ui/` or `lib/` (under `src/`) or `viewer/`.
The four `viewer/Viewer` cases arrived with the viewer source in phase 1; they were already in it. Several of these are the
same bugs found in the code review (stale polling in the coach report, the market search effect),
so they will be fixed where the restructure rewrites those screens, not in phase 0.

Fixed in phase 0, with no change in behaviour: an unused import in `chat/game.tsx`, and an explicit
`Buffer` import in `brand/generate.mjs`.
