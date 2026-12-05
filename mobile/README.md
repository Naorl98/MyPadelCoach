# VolleyAlley (native app)

Expo SDK 58 / React Native app for iPhone first, Android compatible. It talks to the existing Cloudflare Worker
(`my-padel-coach`); nothing in the Worker or the website changes for it.

## Layout

- `src/app` – screens (Expo Router). `(tabs)` holds the five tabs: feed, coach, upload (+), market, chat. `me` is the profile, opened from the avatar at the top right.
- `src/core` – the plumbing every feature uses, created once in `src/core/services.ts`:
  - `config` – server and website address and environment, from `EXPO_PUBLIC_*` build settings (`.env.example`, `eas.json`). Default: the beta server.
  - `http` – `HttpClient` and `ApiError`. The Worker sets an HttpOnly `mpc_session` cookie; on the phone the app reads it from the sign-in response, keeps it in the keychain and sends it in a `Cookie` header; in the browser the browser keeps it.
  - `session`, `storage` – where the session token and small values are kept (keychain on the phone, localStorage in the browser).
  - `upload` – `UploadService`, the one uploader for videos, clips and photos (parts, resuming, retries, cancelling).
  - `media` – protected image and video sources, protected downloads.
  - `i18n` – language (Hebrew by default, English switch), dictionaries, `fill`, `errorText`.
  - Phone and browser differ only inside `core`, by file name: `x.ts` for the phone, `x.web.ts` for the browser.
- `src/features` – one folder per part of the app: `auth`, `profile`, `feed`, `chat`, `market`, `venues`, `safety` (reports and blocks), and the switched-off `coach` (video analysis) and `reels`. Each has `<Name>Api.ts` (its server calls), `types.ts` and `index.ts` (what other code may import, and the one API instance). Screens import from `@/features/<name>`. `test/api-contract.json` records every server call; `npm test` checks the APIs still send exactly that.
- Switched-off parts: `config.features.coach` and `config.features.reels` (off by default; `EXPO_PUBLIC_FEATURE_COACH=on` or `EXPO_PUBLIC_FEATURE_REELS=on` switches one on). Their code stays; a link into one shows `ui/Unavailable`.
- `src/lib/app.tsx` – the signed-in member, and the core services under the names screens use today (moves into features in phase 4).
- `src/ui` – components. `Viewer360` shows the website's 360° racket view inside a web view; the photos are downloaded with the session and handed to the page, so the page never needs a session of its own.
- `brand/` – the icon drawn as code. `npm run build:icons` rewrites the SVGs and the PNGs in `assets/`.
- The app is self-contained: nothing in `mobile/` imports from outside it. Types, strings and the API definition that used to come from `../web/src` are copies in `src/legacy/` (temporary, see its README). Import app code through the `@/` alias, which means `src/`.
- `viewer/` – the 360° racket page. `npm run build:viewer` rebuilds `src/generated/viewerHtml.ts` after a change there.

## Commands

    npm install
    npm run typecheck
    npm test                      # core, viewer and rules tests (Node)
    npx expo start                # needs a development build or Expo Go on a phone
    npx expo export -p web && node scripts/preview.mjs   # browser preview on http://127.0.0.1:5210, proxied to production

The browser preview is a functional check only. It is not an iPhone test.

## iOS build

`eas.json` has `simulator`, `preview` (internal distribution) and `production` (TestFlight) profiles.
Before the first build somebody with the accounts has to:

1. `npx eas-cli login`, then `npx eas-cli init` in this folder (creates the Expo project and writes its id into `app.json`).
2. Confirm the bundle identifier. `app.json` proposes `com.naorl98.vibora`; check App Store Connect for an existing identifier or app record first.
3. `npx eas-cli build -p ios --profile production` (asks for the Apple Developer sign-in), then `npx eas-cli submit -p ios` for TestFlight internal testing. Do not release to the App Store.
