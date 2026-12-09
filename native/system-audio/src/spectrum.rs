use rustfft::{Fft, FftPlanner, num_complex::Complex32};
use serde::Serialize;
use std::sync::Arc;

const SIZE: usize = 2048;
const BINS: usize = 48;
pub const QUIET_RMS: f32 = 0.001;
// Hann window coherent power gain is 0.375; compensating restores true RMS spectrum power.
const HANN_POWER_COMP: f32 = 1.0 / 0.375;

#[derive(Clone, Copy)]
pub enum SampleEncoding {
    Float32,
    Pcm16,
    Pcm24,
    Pcm32,
}

impl SampleEncoding {
    fn byte_count(self) -> usize {
        match self {
            Self::Pcm16 => 2,
            Self::Pcm24 => 3,
            _ => 4,
        }
    }

    fn decode(self, bytes: &[u8]) -> f32 {
        let sample = match self {
            Self::Float32 => f32::from_le_bytes(bytes.try_into().unwrap()),
            Self::Pcm16 => i16::from_le_bytes(bytes.try_into().unwrap()) as f32 / 32768.0,
            Self::Pcm24 => {
                (i32::from_le_bytes([0, bytes[0], bytes[1], bytes[2]]) >> 8) as f32 / 8388608.0
            }
            Self::Pcm32 => i32::from_le_bytes(bytes.try_into().unwrap()) as f32 / 2147483648.0,
        };
        if sample.is_finite() {
            sample.clamp(-1.0, 1.0)
        } else {
            0.0
        }
    }
}

#[derive(Serialize)]
pub struct Spectrum {
    pub bass: f32,
    pub mid: f32,
    pub high: f32,
    pub rms: f32,
    pub bins: Vec<f32>,
    pub ts_ms: u64,
}

#[derive(Clone, Copy)]
struct LogBinSpec {
    lo_idx: usize,
    hi_idx: usize,
    center_f: f32,
}

pub struct Analyzer {
    samples: [Complex32; SIZE],
    cursor: usize,
    window: [f32; SIZE],
    spectrum: [Complex32; SIZE],
    fft: Arc<dyn Fft<f32>>,
    scratch: Vec<Complex32>,
    band_ranges: [(usize, usize); 3],
    log_bins: Vec<LogBinSpec>,
    power_buf: [f32; SIZE / 2],
}

fn db_normalize(power: f32, floor_db: f32, ceil_db: f32) -> f32 {
    if power <= 1e-10 {
        return 0.0;
    }
    let db = 10.0 * power.log10();
    ((db - floor_db) / (ceil_db - floor_db)).clamp(0.0, 1.0)
}

impl Analyzer {
    pub fn new(sample_rate: u32) -> Self {
        let safe_rate = sample_rate.clamp(8_000, 384_000) as f32;
        let fft = FftPlanner::new().plan_fft_forward(SIZE);
        let scratch = vec![Complex32::default(); fft.get_inplace_scratch_len()];
        let nyquist = safe_rate / 2.0;
        let bin_hz = safe_rate / SIZE as f32;
        let max_idx = (SIZE / 2 - 1).min((16_000.0_f32.min(nyquist) / bin_hz).floor() as usize);

        let hz_to_idx = |hz: f32| -> usize {
            ((hz / bin_hz).round() as usize).clamp(1, max_idx.max(1))
        };
        let bass_end = hz_to_idx(220.0);
        let mid_end = hz_to_idx(2400.0).max(bass_end + 1).min(max_idx.max(2));
        let band_ranges = [
            (1, bass_end),
            (bass_end + 1, mid_end),
            ((mid_end + 1).min(max_idx.max(1)), max_idx.max(1)),
        ];

        let top = 16_000.0_f32.min(nyquist).max(60.0);
        let low = 30.0_f32;
        let ratio = top / low;
        let mut log_bins = Vec::with_capacity(BINS);
        for b in 0..BINS {
            let f0 = low * ratio.powf(b as f32 / BINS as f32);
            let f1 = low * ratio.powf((b + 1) as f32 / BINS as f32);
            let center_f = ((f0 * f1).sqrt() / bin_hz).clamp(1.0, (max_idx.max(1)) as f32);
            let lo_idx = ((f0 / bin_hz).floor() as usize).clamp(1, max_idx.max(1));
            let hi_idx = ((f1 / bin_hz).ceil() as usize).clamp(lo_idx, max_idx.max(1));
            log_bins.push(LogBinSpec {
                lo_idx,
                hi_idx,
                center_f,
            });
        }

        Self {
            samples: [Complex32::default(); SIZE],
            cursor: 0,
            window: std::array::from_fn(|i| {
                0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / SIZE as f32).cos()
            }),
            spectrum: [Complex32::default(); SIZE],
            fft,
            scratch,
            band_ranges,
            log_bins,
            power_buf: [0.0; SIZE / 2],
        }
    }

    pub fn clear(&mut self) {
        self.samples.fill(Complex32::default());
    }

    pub fn push(&mut self, bytes: &[u8], block: usize, encoding: SampleEncoding, silent: bool) {
        let width = encoding.byte_count();
        if block < width {
            return;
        }
        let channels_count = block / width;
        for frame in bytes.chunks_exact(block) {
            self.samples[self.cursor] = if silent {
                Complex32::default()
            } else {
                let mut channels = frame.chunks_exact(width);
                let mut left = channels
                    .next()
                    .map(|sample| encoding.decode(sample))
                    .unwrap_or(0.0);
                let mut right = channels
                    .next()
                    .map(|sample| encoding.decode(sample))
                    .unwrap_or(left);
                // Fold surround channels (Center, LFE, Surround L/R) into stereo pair when present
                if channels_count > 2 {
                    let center = channels.next().map(|s| encoding.decode(s)).unwrap_or(0.0);
                    let lfe = channels.next().map(|s| encoding.decode(s)).unwrap_or(0.0);
                    let sl = channels.next().map(|s| encoding.decode(s)).unwrap_or(0.0);
                    let sr = channels.next().map(|s| encoding.decode(s)).unwrap_or(0.0);
                    let mono = (center + lfe) * 0.5;
                    left = (left + mono + sl * 0.5).clamp(-1.0, 1.0);
                    right = (right + mono + sr * 0.5).clamp(-1.0, 1.0);
                }
                Complex32::new(left, right)
            };
            self.cursor = (self.cursor + 1) % SIZE;
        }
    }

    pub fn analyze(&mut self) -> Spectrum {
        self.analyze_at(0)
    }

    pub fn analyze_at(&mut self, ts_ms: u64) -> Spectrum {
        let rms = (self
            .samples
            .iter()
            .map(|sample| sample.norm_sqr())
            .sum::<f32>()
            / (2 * SIZE) as f32)
            .sqrt();
        if rms <= QUIET_RMS {
            return Spectrum {
                bass: 0.0,
                mid: 0.0,
                high: 0.0,
                rms,
                bins: vec![0.0; BINS],
                ts_ms,
            };
        }
        for (index, val) in self.spectrum.iter_mut().enumerate() {
            *val = self.samples[(self.cursor + index) % SIZE] * self.window[index];
        }
        self.fft
            .process_with_scratch(&mut self.spectrum, &mut self.scratch);

        // Positive/negative complex FFT pair gives mean stereo power without phase cancellation
        let scale = (2.0 * HANN_POWER_COMP) / (SIZE * SIZE) as f32;
        for index in 1..(SIZE / 2) {
            self.power_buf[index] =
                (self.spectrum[index].norm_sqr() + self.spectrum[SIZE - index].norm_sqr()) * scale;
        }

        let mut band_power = [0.0_f32; 3];
        for (b, &(start, end)) in self.band_ranges.iter().enumerate() {
            let mut sum = 0.0_f32;
            for idx in start..=end {
                sum += self.power_buf[idx];
            }
            band_power[b] = sum;
        }

        // Interpolated 48-bin log spectrum: eliminates permanently-zero low-frequency bins
        let mut bins = vec![0.0_f32; BINS];
        for (i, spec) in self.log_bins.iter().enumerate() {
            let value = if spec.hi_idx - spec.lo_idx <= 1 {
                let f = spec.center_f;
                let idx0 = (f.floor() as usize).clamp(1, SIZE / 2 - 2);
                let frac = (f - idx0 as f32).clamp(0.0, 1.0);
                self.power_buf[idx0] * (1.0 - frac) + self.power_buf[idx0 + 1] * frac
            } else {
                let mut peak = 0.0_f32;
                let mut sum = 0.0_f32;
                let count = (spec.hi_idx - spec.lo_idx + 1) as f32;
                for idx in spec.lo_idx..=spec.hi_idx {
                    let p = self.power_buf[idx];
                    if p > peak {
                        peak = p;
                    }
                    sum += p;
                }
                peak * 0.65 + (sum / count) * 0.35
            };
            bins[i] = db_normalize(value, -58.0, -8.0);
        }

        // Calibrated perceptual dB mapping: preserves dynamics on mastered music (-14..-6 dBFS)
        // while keeping quiet tones responsive without premature saturation.
        Spectrum {
            bass: db_normalize(band_power[0], -52.0, -6.0),
            mid: db_normalize(band_power[1], -54.0, -8.0),
            high: db_normalize(band_power[2], -58.0, -10.0),
            rms,
            bins,
            ts_ms,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separates_low_mid_high_and_clears_silence() {
        let mut analyzer = Analyzer::new(48000);
        for (hz, band) in [(90.0, 0), (680.0, 1), (4500.0, 2)] {
            let bytes: Vec<_> = (0..SIZE)
                .flat_map(|i| {
                    (0.08 * (std::f32::consts::TAU * hz * i as f32 / 48000.0).sin()).to_le_bytes()
                })
                .collect();
            analyzer.push(&bytes, 4, SampleEncoding::Float32, false);
            let frame = analyzer.analyze();
            let spectrum = [frame.bass, frame.mid, frame.high];
            assert!(spectrum[band] > 0.55, "band {band} got {}", spectrum[band]);
            assert!(
                spectrum
                    .iter()
                    .enumerate()
                    .all(|(i, val)| i == band || *val < 0.2),
                "unexpected bleed: {:?}",
                spectrum
            );
            assert!((0.05..0.06).contains(&frame.rms));
            assert_eq!(frame.bins.len(), BINS);
        }
        analyzer.clear();
        assert_eq!(analyzer.analyze().rms, 0.0);
    }

    #[test]
    fn opposite_phase_stereo_still_drives_the_visualizer() {
        let mut analyzer = Analyzer::new(48000);
        let bytes: Vec<_> = (0..SIZE)
            .flat_map(|i| {
                let left = 0.08 * (std::f32::consts::TAU * 90.0 * i as f32 / 48000.0).sin();
                [left.to_le_bytes(), (-left).to_le_bytes()].concat()
            })
            .collect();
        analyzer.push(&bytes, 8, SampleEncoding::Float32, false);
        let frame = analyzer.analyze();
        assert!(frame.bass > 0.55);
        assert!((0.05..0.06).contains(&frame.rms));
    }

    #[test]
    fn low_frequency_bins_are_interpolated_with_no_dead_slots_and_preserves_loud_headroom() {
        let mut analyzer = Analyzer::new(48000);
        // Broadband pink-ish signal across bass + mid to verify every low visualizer bin responds
        let bytes: Vec<_> = (0..SIZE)
            .flat_map(|i| {
                let t = i as f32 / 48000.0;
                let mut s = 0.0_f32;
                for hz in [40.0, 60.0, 90.0, 130.0, 190.0, 300.0] {
                    s += 0.04 * (std::f32::consts::TAU * hz * t).sin();
                }
                s.to_le_bytes()
            })
            .collect();
        analyzer.push(&bytes, 4, SampleEncoding::Float32, false);
        let quiet_frame = analyzer.analyze();
        for b in 0..16 {
            assert!(
                quiet_frame.bins[b] > 0.0,
                "bin {b} should not be permanently zero"
            );
        }
        // Loud mastered kick must not saturate at 1.0 before peak
        let loud_bytes: Vec<_> = (0..SIZE)
            .flat_map(|i| {
                let t = i as f32 / 48000.0;
                (0.28 * (std::f32::consts::TAU * 80.0 * t).sin()).to_le_bytes()
            })
            .collect();
        analyzer.push(&loud_bytes, 4, SampleEncoding::Float32, false);
        let loud_frame = analyzer.analyze();
        assert!(
            loud_frame.bass > quiet_frame.bass && loud_frame.bass < 0.98,
            "loud bass should preserve headroom: quiet={} loud={}",
            quiet_frame.bass,
            loud_frame.bass
        );
    }
}
