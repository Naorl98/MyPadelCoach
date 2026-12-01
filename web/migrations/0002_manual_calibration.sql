-- Manual court calibration (fallback when automatic calibration fails).
-- JSON array of calibrations, one per static camera segment: the landmarks the user marked, the fitted
-- transform and its hold-out check. Additive: existing rows keep NULL (no manual calibration).
ALTER TABLE videos ADD COLUMN calibration_json TEXT;
