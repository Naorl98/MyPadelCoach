# legacy: temporary

Copied from `web/src` on 5 Dec 2026 (commit `be57220`) so that the app no longer imports from the
website. The layout mirrors the original (`client/`, `shared/`) so the files work unchanged.

The files are identical to their originals, except:

- `shared/court.ts` keeps only the two types the analysis feature uses.
- `client/api.ts` is gone (phase 3): its calls and types now live in `src/features/<name>/`, one API class
  per feature. `client/slots.ts` takes its types from `features/coach`.

This folder is emptied during the restructure: its contents move into `core/` and `features/`
(phases 3 to 5). Do not add new code here, and do not import new things from it.

From now on the website's copies and these copies are separate. A change in `web/src` does not reach
the app.
