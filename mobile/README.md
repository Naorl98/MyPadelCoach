# VolleyAlley (native app)

Expo SDK 58 / React Native app for iPhone first, Android compatible. It talks to the existing Cloudflare Worker
(`my-padel-coach`); nothing in the Worker or the website changes for it.

## Layout

- `src/app` – screens (Expo Router). `(tabs)` holds the five tabs: feed, coach, upload (+), market, chat. `me` is the profile, opened from the avatar at the top right.
- `src/lib/client.ts` – session handling. The Worker sets an HttpOnly `mpc_session` cookie; the app reads it from the sign-in response, keeps the value in the device keychain (expo-secure-store) and sends it in a `Cookie` header.
- `src/lib/app.tsx` – server address, language (Hebrew by default, English switch), shared strings, the signed-in member.
- `src/ui` – components. `Viewer360` shows the website's 360° racket view inside a web view; the photos are downloaded with the session and handed to the page, so the page never needs a session of its own.
- `brand/` – the icon drawn as code. `npm run build:icons` rewrites the SVGs and the PNGs in `assets/`.
- The app is self-contained: nothing in `mobile/` imports from outside it. Types, strings and the API definition that used to come from `../web/src` are copies in `src/legacy/` (temporary, see its README). Import app code through the `@/` alias, which means `src/`.
- `viewer/` – the 360° racket page. `npm run build:viewer` rebuilds `src/generated/viewerHtml.ts` after a change there.

## Commands

    npm install
    npm run typecheck
    npm test                      # session client tests (Node)
    npx expo start                # needs a development build or Expo Go on a phone
    npx expo export -p web && node scripts/preview.mjs   # browser preview on http://127.0.0.1:5210, proxied to production

The browser preview is a functional check only. It is not an iPhone test.

## iOS build

`eas.json` has `simulator`, `preview` (internal distribution) and `production` (TestFlight) profiles.
Before the first build somebody with the accounts has to:

1. `npx eas-cli login`, then `npx eas-cli init` in this folder (creates the Expo project and writes its id into `app.json`).
2. Confirm the bundle identifier. `app.json` proposes `com.naorl98.vibora`; check App Store Connect for an existing identifier or app record first.
3. `npx eas-cli build -p ios --profile production` (asks for the Apple Developer sign-in), then `npx eas-cli submit -p ios` for TestFlight internal testing. Do not release to the App Store.
