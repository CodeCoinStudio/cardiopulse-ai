/**
 * Real-time ECG Signal Processor
 * Computes: BPM, HRV (RMSSD), QRS Duration, QT Interval, PR Interval,
 * Signal Quality (SNR), Anomaly Score, Baseline correction
 */

export interface ProcessedMetrics {
  bpm: number;
  hrv: number;           // RMSSD in ms
  qrsDuration: string;   // ms string
  qtInterval: string;    // ms string
  prInterval: string;    // ms string
  signalQuality: number; // 0-100
  leadOff: boolean;
  resultLabel: string;
  anomalyScore: number;  // 0-100
  rrIntervals: number[]; // raw RR intervals ms
  lastPeakAmplitude: number;
  noiseLevel: number;    // estimated baseline noise
}

const SAMPLING_RATE = 50; // Hz
const MS_PER_SAMPLE = 1000 / SAMPLING_RATE; // 20ms per sample

/** Simple moving average */
function movingAverage(arr: number[], window: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < arr.length; i++) {
    const start = Math.max(0, i - Math.floor(window / 2));
    const end = Math.min(arr.length, i + Math.ceil(window / 2));
    const slice = arr.slice(start, end);
    result.push(slice.reduce((a, b) => a + b, 0) / slice.length);
  }
  return result;
}

/** Bandpass-like filter: subtract baseline wandering (low-pass) then clip high-freq */
function filterSignal(data: number[]): number[] {
  if (data.length < 10) return data;
  // Estimate baseline using long moving average (1 second = 50 samples)
  const baseline = movingAverage(data, 50);
  // Subtract baseline
  return data.map((v, i) => v - baseline[i]);
}

/** Detect R-peaks using Pan-Tompkins inspired algorithm */
function detectRPeaks(signal: number[], samplingRate: number): number[] {
  if (signal.length < samplingRate) return [];

  // Step 1: Derivative
  const deriv: number[] = [0];
  for (let i = 1; i < signal.length; i++) {
    deriv.push(signal[i] - signal[i - 1]);
  }

  // Step 2: Square
  const squared = deriv.map(v => v * v);

  // Step 3: Moving window integration (0.15s)
  const windowSize = Math.round(0.15 * samplingRate);
  const integrated = movingAverage(squared, windowSize);

  // Step 4: Adaptive threshold
  const maxVal = Math.max(...integrated);
  let threshold = maxVal * 0.4;

  const peaks: number[] = [];
  const minDistance = Math.round(0.3 * samplingRate); // 300ms refractory period

  let lastPeak = -minDistance;
  for (let i = 2; i < integrated.length - 2; i++) {
    if (
      integrated[i] > threshold &&
      integrated[i] >= integrated[i - 1] &&
      integrated[i] >= integrated[i + 1] &&
      i - lastPeak >= minDistance
    ) {
      // Refine peak: find max in ±5 samples of original signal
      let maxIdx = i;
      let maxAmp = signal[i];
      for (let j = Math.max(0, i - 5); j < Math.min(signal.length, i + 5); j++) {
        if (signal[j] > maxAmp) {
          maxAmp = signal[j];
          maxIdx = j;
        }
      }
      peaks.push(maxIdx);
      lastPeak = maxIdx;

      // Update threshold adaptively
      threshold = 0.7 * threshold + 0.3 * integrated[i] * 0.4;
    }
  }

  return peaks;
}

/** Calculate RMSSD from RR intervals (in ms) */
function calculateRMSSD(rrIntervals: number[]): number {
  if (rrIntervals.length < 2) return 0;
  const diffs = [];
  for (let i = 1; i < rrIntervals.length; i++) {
    diffs.push((rrIntervals[i] - rrIntervals[i - 1]) ** 2);
  }
  return Math.round(Math.sqrt(diffs.reduce((a, b) => a + b, 0) / diffs.length));
}

/** Estimate QRS duration by finding onset/offset around peak */
function estimateQRSDuration(signal: number[], peakIdx: number, samplingRate: number): number {
  // Look for QRS onset (signal rises steeply ~50-80ms before peak)
  const searchWindowSamples = Math.round(0.1 * samplingRate); // 100ms
  
  // Find onset: backward from peak until slope flattens
  let onsetIdx = peakIdx;
  const peakVal = signal[peakIdx];
  const threshold = peakVal * 0.1; // 10% of peak amplitude
  
  for (let i = peakIdx; i > Math.max(0, peakIdx - searchWindowSamples); i--) {
    if (signal[i] < threshold) {
      onsetIdx = i;
      break;
    }
  }

  // Find offset: forward from peak until signal returns to baseline
  let offsetIdx = peakIdx;
  for (let i = peakIdx; i < Math.min(signal.length, peakIdx + searchWindowSamples); i++) {
    if (signal[i] < threshold) {
      offsetIdx = i;
      break;
    }
  }

  const durationSamples = offsetIdx - onsetIdx;
  return Math.round(durationSamples * MS_PER_SAMPLE);
}

/** Estimate QT interval: from QRS onset to T-wave offset */
function estimateQTInterval(signal: number[], peakIdx: number, rrMs: number, samplingRate: number): number {
  // QT is typically 0.35-0.45 of RR interval
  // T-wave usually appears 200-400ms after QRS
  const minQT = Math.round(0.2 * samplingRate); // 200ms in samples
  const maxQT = Math.min(Math.round(0.5 * samplingRate), Math.round((rrMs / 1000) * 0.5 * samplingRate));

  // Search for T-wave peak in the window after QRS
  const searchStart = peakIdx + minQT;
  const searchEnd = Math.min(signal.length - 1, peakIdx + maxQT);

  if (searchStart >= signal.length) return 0;

  let tPeakIdx = searchStart;
  let tPeakVal = signal[searchStart];
  for (let i = searchStart; i <= searchEnd; i++) {
    if (signal[i] > tPeakVal) {
      tPeakVal = signal[i];
      tPeakIdx = i;
    }
  }

  // T-wave offset: where signal returns to baseline after T peak
  let tOffsetIdx = tPeakIdx;
  const tBaseline = signal[peakIdx - Math.round(0.05 * samplingRate)] || 0;
  for (let i = tPeakIdx; i < Math.min(signal.length, tPeakIdx + Math.round(0.2 * samplingRate)); i++) {
    if (signal[i] <= tBaseline + 10) {
      tOffsetIdx = i;
      break;
    }
  }

  // QT = QRS onset to T offset
  const onsetIdx = Math.max(0, peakIdx - Math.round(0.05 * samplingRate));
  const qtSamples = tOffsetIdx - onsetIdx;
  return Math.round(qtSamples * MS_PER_SAMPLE);
}

/** Estimate PR interval: from P-wave onset to QRS onset */
function estimatePRInterval(signal: number[], peakIdx: number, samplingRate: number): number {
  // P-wave typically 120-200ms before QRS
  const pSearchStart = Math.max(0, peakIdx - Math.round(0.25 * samplingRate));
  const pSearchEnd = Math.max(0, peakIdx - Math.round(0.08 * samplingRate));

  if (pSearchEnd <= pSearchStart) return 0;

  let pPeakIdx = pSearchStart;
  let pPeakVal = signal[pSearchStart];
  for (let i = pSearchStart; i <= pSearchEnd; i++) {
    if (signal[i] > pPeakVal) {
      pPeakVal = signal[i];
      pPeakIdx = i;
    }
  }

  // Only if P-wave amplitude is significant (>10% of R-peak)
  const rPeakVal = signal[peakIdx];
  if (pPeakVal < rPeakVal * 0.05) return 0;

  const prSamples = peakIdx - pPeakIdx;
  return Math.round(prSamples * MS_PER_SAMPLE);
}

/** Signal quality estimation via SNR */
function estimateSignalQuality(rawSignal: number[], filteredSignal: number[]): number {
  if (rawSignal.length < 10) return 0;
  const signalPower = filteredSignal.reduce((s, v) => s + v * v, 0) / filteredSignal.length;
  const noise = rawSignal.map((v, i) => v - filteredSignal[i]);
  const noisePower = noise.reduce((s, v) => s + v * v, 0) / noise.length;
  if (noisePower === 0) return 100;
  const snr = signalPower / noisePower;
  return Math.min(100, Math.round(Math.log10(snr + 1) * 40));
}

/** Main processing function - takes raw waveform array, returns all metrics */
export function processECG(rawWaveform: number[], leadOff: boolean): ProcessedMetrics {
  const defaultMetrics: ProcessedMetrics = {
    bpm: 0, hrv: 0, qrsDuration: '--', qtInterval: '--', prInterval: '--',
    signalQuality: 0, leadOff, resultLabel: 'Waiting for data...',
    anomalyScore: 0, rrIntervals: [], lastPeakAmplitude: 0, noiseLevel: 0,
  };

  if (leadOff) {
    return { ...defaultMetrics, resultLabel: 'Lead Off — Check Electrodes', signalQuality: 0 };
  }

  if (rawWaveform.length < SAMPLING_RATE * 3) {
    return { ...defaultMetrics, resultLabel: 'Acquiring signal...' };
  }

  // Use last 10 seconds of data
  const window = rawWaveform.slice(-SAMPLING_RATE * 10);

  // Filter signal
  const filtered = filterSignal(window);

  // Detect peaks
  const peaks = detectRPeaks(filtered, SAMPLING_RATE);

  // Signal quality
  const signalQuality = estimateSignalQuality(window, filtered);
  const noiseLevel = window.length > 0
    ? Math.round(window.reduce((sum, v, i) => sum + Math.abs(v - (filtered[i] || v)), 0) / window.length)
    : 0;

  if (peaks.length < 2) {
    return {
      ...defaultMetrics,
      signalQuality,
      noiseLevel,
      resultLabel: signalQuality < 30 ? 'Noisy Signal' : 'Detecting peaks...',
    };
  }

  // RR intervals (ms)
  const rrIntervals: number[] = [];
  for (let i = 1; i < peaks.length; i++) {
    rrIntervals.push((peaks[i] - peaks[i - 1]) * MS_PER_SAMPLE);
  }

  // Filter physiologically valid RR intervals (300ms–1800ms → 33–200 BPM)
  const validRR = rrIntervals.filter(rr => rr >= 300 && rr <= 1800);

  if (validRR.length === 0) {
    return { ...defaultMetrics, signalQuality, noiseLevel, resultLabel: 'Invalid rhythm detected' };
  }

  const avgRR = validRR.reduce((a, b) => a + b, 0) / validRR.length;
  const bpm = Math.round(60000 / avgRR);
  const hrv = calculateRMSSD(validRR);

  // Use last detected peak for waveform measurements
  const lastPeakIdx = peaks[peaks.length - 1];
  const lastPeakAmplitude = filtered[lastPeakIdx] || 0;

  const qrsDurationMs = estimateQRSDuration(filtered, lastPeakIdx, SAMPLING_RATE);
  const qtIntervalMs = estimateQTInterval(filtered, lastPeakIdx, avgRR, SAMPLING_RATE);
  const prIntervalMs = estimatePRInterval(filtered, lastPeakIdx, SAMPLING_RATE);

  // Anomaly score
  let anomalyScore = 0;
  if (bpm < 50 || bpm > 120) anomalyScore += 30;
  if (hrv > 100) anomalyScore += 15;
  if (qrsDurationMs > 120) anomalyScore += 25;
  if (qtIntervalMs > 450 || qtIntervalMs > avgRR * 0.45) anomalyScore += 20;
  if (signalQuality < 50) anomalyScore += 10;
  anomalyScore = Math.min(100, anomalyScore);

  // Result label
  let resultLabel = 'Normal Sinus Rhythm';
  if (bpm > 100) resultLabel = 'Tachycardia Suspected';
  else if (bpm < 60) resultLabel = 'Bradycardia Suspected';
  if (qrsDurationMs > 120) resultLabel = 'Wide QRS — Check BBB';
  if (qtIntervalMs > 500) resultLabel = 'Prolonged QT — Critical';
  if (signalQuality < 30) resultLabel = 'Poor Signal Quality';

  return {
    bpm,
    hrv,
    qrsDuration: qrsDurationMs > 0 ? `${qrsDurationMs}ms` : '--',
    qtInterval: qtIntervalMs > 0 ? `${qtIntervalMs}ms` : '--',
    prInterval: prIntervalMs > 0 ? `${prIntervalMs}ms` : '--',
    signalQuality,
    leadOff,
    resultLabel,
    anomalyScore,
    rrIntervals: validRR,
    lastPeakAmplitude,
    noiseLevel,
  };
}
