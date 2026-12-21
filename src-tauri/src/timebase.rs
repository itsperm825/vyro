use serde::{Deserialize, Serialize};

/// Canonical timeline tick rate: 35,280,000 ticks per second.
///
/// Exact integer divisor (zero remainder) for:
/// - Integer video FPS: 24 (1,470,000), 25 (1,411,200), 30 (1,176,000), 48 (735,000), 50 (705,600), 60 (588,000)
/// - NTSC fractional FPS: 24000/1001 (1,471,470), 30000/1001 (1,177,176), 60000/1001 (588,588)
/// - Audio sample rates: 44.1 kHz (800), 48 kHz (735)
/// - Container clocks: 90 kHz MPEG-TS PTS (392), 1 kHz Matroska (35,280)
///
/// ## Rounding Policy
/// 1. **Closed-form rational conversion (`convert_rational_to_ticks`)**:
///    Converts any source timestamp `pts` in source `time_base = src_num / src_den` seconds
///    via `i128` intermediate math using **round-half-away-from-zero**:
///    `round((pts * src_num * TICKS_PER_SECOND) / src_den)`.
///    Because each timestamp is converted directly from its integer `pts` rather than
///    accumulating rounded frame deltas, maximum quantization error is strictly `<= 0.5` tick
///    (~14.17 nanoseconds) with **zero cumulative drift** over arbitrary duration.
/// 2. **Project frame-grid alignment (`snap_ticks_to_frame`)**:
///    Timeline edit boundaries align to exact integer multiples of `ticks_per_frame`
///    using nearest-frame rounding (ties away from zero).
pub const TICKS_PER_SECOND: i64 = 35_280_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RationalTimebase {
    pub num: i64,
    pub den: i64,
}

impl RationalTimebase {
    pub const fn new(num: i64, den: i64) -> Self {
        Self { num, den }
    }

    pub const fn from_fps(fps: i64) -> Self {
        Self { num: 1, den: fps }
    }

    pub const fn ntsc_23_976() -> Self {
        Self { num: 1001, den: 24_000 }
    }

    pub const fn ntsc_29_97() -> Self {
        Self { num: 1001, den: 30_000 }
    }

    pub const fn ntsc_59_94() -> Self {
        Self { num: 1001, den: 60_000 }
    }

    pub fn ticks_per_frame(self) -> Option<i64> {
        if self.den <= 0 || self.num <= 0 {
            return None;
        }
        let numerator = (TICKS_PER_SECOND as i128).checked_mul(self.num as i128)?;
        let den = self.den as i128;
        if numerator % den == 0 {
            i64::try_from(numerator / den).ok()
        } else {
            None
        }
    }
}

/// Safe i128 rational conversion from any source timestamp (`pts * src_num / src_den` seconds)
/// into canonical timeline ticks using round-half-away-from-zero without float drift.
pub fn convert_rational_to_ticks(pts: i64, src_num: i64, src_den: i64) -> Option<i64> {
    if src_num <= 0 || src_den <= 0 {
        return None;
    }
    let num = (pts as i128)
        .checked_mul(src_num as i128)?
        .checked_mul(TICKS_PER_SECOND as i128)?;
    let den = src_den as i128;
    let rounded = if num >= 0 {
        (num + den / 2) / den
    } else {
        (num - den / 2) / den
    };
    i64::try_from(rounded).ok()
}

/// Converts source timestamp from `src_tb` directly to project frame index in `dst_tb`
/// via exact `i128` cross-multiplication (`pts * src_num * dst_den / (src_den * dst_num)`),
/// using round-half-away-from-zero.
pub fn convert_pts_to_project_frame(
    pts: i64,
    src_tb: RationalTimebase,
    dst_tb: RationalTimebase,
) -> Option<i64> {
    if src_tb.num <= 0 || src_tb.den <= 0 || dst_tb.num <= 0 || dst_tb.den <= 0 {
        return None;
    }
    let num = (pts as i128)
        .checked_mul(src_tb.num as i128)?
        .checked_mul(dst_tb.den as i128)?;
    let den = (src_tb.den as i128).checked_mul(dst_tb.num as i128)?;
    let rounded = if num >= 0 {
        (num + den / 2) / den
    } else {
        (num - den / 2) / den
    };
    i64::try_from(rounded).ok()
}

pub fn snap_ticks_to_frame(ticks: i64, timebase: RationalTimebase) -> Option<i64> {
    let step = timebase.ticks_per_frame()?;
    let half = step / 2;
    let snapped_frames = if ticks >= 0 {
        (ticks + half) / step
    } else {
        (ticks - half) / step
    };
    snapped_frames.checked_mul(step)
}

pub fn frames_to_ticks(frames: i64, timebase: RationalTimebase) -> Option<i64> {
    let tpf = timebase.ticks_per_frame()?;
    frames.checked_mul(tpf)
}

pub fn seconds_to_ticks(seconds: f64) -> i64 {
    if !seconds.is_finite() || seconds <= 0.0 {
        return 0;
    }
    (seconds * (TICKS_PER_SECOND as f64)).round() as i64
}

pub fn ticks_to_micros(ticks: i64) -> i64 {
    ((ticks as i128 * 1_000_000) / (TICKS_PER_SECOND as i128)) as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_ticks_per_frame_for_integer_and_ntsc_rates() {
        assert_eq!(RationalTimebase::from_fps(24).ticks_per_frame(), Some(1_470_000));
        assert_eq!(RationalTimebase::from_fps(30).ticks_per_frame(), Some(1_176_000));
        assert_eq!(RationalTimebase::from_fps(60).ticks_per_frame(), Some(588_000));
        assert_eq!(RationalTimebase::ntsc_23_976().ticks_per_frame(), Some(1_471_470));
        assert_eq!(RationalTimebase::ntsc_29_97().ticks_per_frame(), Some(1_177_176));
        assert_eq!(RationalTimebase::ntsc_59_94().ticks_per_frame(), Some(588_588));
    }

    #[test]
    fn zero_drift_for_integer_and_ntsc_after_1000_seconds() {
        for fps in [24_i64, 30, 60] {
            let step = RationalTimebase::from_fps(fps).ticks_per_frame().unwrap();
            let mut pos = 0_i64;
            for _ in 0..(fps * 1000) {
                pos += step;
            }
            assert_eq!(pos, 1000 * TICKS_PER_SECOND);
        }

        // NTSC 24000/1001, 30000/1001, 60000/1001 exact 1001-second verification
        for (tb, frames_in_1001s) in [
            (RationalTimebase::ntsc_23_976(), 24_000_i64),
            (RationalTimebase::ntsc_29_97(), 30_000_i64),
            (RationalTimebase::ntsc_59_94(), 60_000_i64),
        ] {
            let step = tb.ticks_per_frame().unwrap();
            let mut pos = 0_i64;
            for _ in 0..frames_in_1001s {
                pos += step;
            }
            assert_eq!(pos, 1001 * TICKS_PER_SECOND);
        }
    }

    #[test]
    fn safe_rational_conversion_handles_arbitrary_prime_timebases_without_drift() {
        // Standard clocks
        assert_eq!(convert_rational_to_ticks(90_000, 1, 90_000), Some(TICKS_PER_SECOND));
        assert_eq!(convert_rational_to_ticks(12_800, 1, 12_800), Some(TICKS_PER_SECOND));
        assert_eq!(convert_rational_to_ticks(15_360, 1, 15_360), Some(TICKS_PER_SECOND));
        assert_eq!(convert_rational_to_ticks(1001, 1, 24_000), Some(1_471_470));
        assert_eq!(convert_rational_to_ticks(1001, 1, 30_000), Some(1_177_176));
        assert_eq!(convert_rational_to_ticks(1001, 1, 60_000), Some(588_588));

        // Non-dividing prime timebase 1/7777 over 3 hours: error bounded <= 0.5 tick, zero drift
        let prime_den = 7_777_i64;
        for seconds in [1_i64, 60, 3_600, 10_800] {
            let pts = seconds * prime_den;
            assert_eq!(
                convert_rational_to_ticks(pts, 1, prime_den),
                Some(seconds * TICKS_PER_SECOND)
            );
        }

        // Halfway rounding policy check: 1 / (2 * TICKS_PER_SECOND) = 0.5 tick -> rounds to 1
        assert_eq!(
            convert_rational_to_ticks(1, 1, 2 * TICKS_PER_SECOND),
            Some(1)
        );
        assert_eq!(
            convert_rational_to_ticks(-1, 1, 2 * TICKS_PER_SECOND),
            Some(-1)
        );

        // Cross-timebase source (24,000 NTSC frames = 24,024,000 ticks in 1/24000 tb = 1001s) -> 30fps project frame index
        let src_tb = RationalTimebase::new(1, 24_000);
        let dst_tb = RationalTimebase::from_fps(30);
        assert_eq!(
            convert_pts_to_project_frame(24_024_000, src_tb, dst_tb),
            Some(30_030)
        );
    }
}
