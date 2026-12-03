"""MyPadelCoach video-processing pipeline (FFmpeg + computer vision).

All times produced by this package are seconds on the *normalized playback timeline*
(see padelcv.media.normalize): t = source_pts - source_start_time. The browser player plays the
normalized file, so a finding at t seeks to exactly that moment.
"""

SCHEMA_VERSION = 2
