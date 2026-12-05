// Copied from web/src/shared/court.ts on 5 Dec 2026: only the types the API definition needs.
// The court-calibration solver itself runs on the server and the website, never in the app.

export interface MarkedPoint { id: string; x: number; y: number } // image pixels of the playback frame

export interface HoldOut { id: string; errPx: number; errM: number; ok: boolean }
export interface CalibrationCheck {
  n: number;
  fitPx: number; // mean residual on the fitted points (not evidence of accuracy on its own)
  holdOut: HoldOut[]; // each landmark predicted from a fit that did not use it
  maxHoldOutM: number;
  maxHoldOutPx: number;
}
