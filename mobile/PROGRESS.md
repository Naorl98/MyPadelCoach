# Víbora native app: progress log

Branch `feat/vibora-mobile`, started from `feat/rallyalley-market` at 35c7f34. Newest entry last.

- Brand: icon mark drawn as code (`mobile/brand/generate.mjs`), SVG sources in `mobile/brand`, PNGs in `mobile/assets`.
- Expo SDK 58 app in `mobile/` (Expo Router). Shares types, strings and the API definition with `web/src`.
- Session: the app reads the `mpc_session` cookie from the sign-in response, keeps it in secure storage and sends it in a Cookie header. No Worker change. Tests: `npm test` in `mobile/`.
- Shell: fixed bottom bar (פיד, המאמן שלי, העלאה, יד שנייה, צ׳אט from the right), avatar top right, Hebrew by default, English switch.
- Sign-in, registration and e-mail code checked in the browser preview against the production Worker.
- Marketplace browse works in the preview.
