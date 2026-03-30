import * as tf from '@tensorflow/tfjs';

let model: tf.LayersModel | null = null;
let modelLoadAttempted = false;

const CLASSES = ['Normal', 'Arrhythmia', 'Bradycardia', 'Tachycardia'];

export async function loadModel() {
  if (model) return model;
  if (modelLoadAttempted) return null; // don't retry repeatedly
  modelLoadAttempted = true;
  try {
    model = await tf.loadLayersModel('/model/model.json');
    console.log('ML Model loaded successfully');
    return model;
  } catch (error) {
    console.warn('ML Model load failed — using heuristic engine instead:', (error as Error).message);
    return null;
  }
}

export async function predictRhythm(waveform: number[]): Promise<{ label: string; confidence: number } | null> {
  // Try TF.js model first
  if (!modelLoadAttempted) {
    await loadModel();
  }

  if (model) {
    try {
      let inputData = [...waveform];
      if (inputData.length < 360) {
        const lastVal = inputData[inputData.length - 1] || 512;
        while (inputData.length < 360) inputData.push(lastVal);
      } else if (inputData.length > 360) {
        inputData = inputData.slice(-360);
      }

      const normalizedData = inputData.map(v => v / 1023);
      const inputTensor = tf.tensor3d(normalizedData, [1, 360, 1]);
      const prediction = model.predict(inputTensor) as tf.Tensor;
      const scores = await prediction.data();

      inputTensor.dispose();
      prediction.dispose();

      let maxIdx = 0;
      let maxScore = 0;
      for (let i = 0; i < scores.length; i++) {
        if (scores[i] > maxScore) { maxScore = scores[i]; maxIdx = i; }
      }

      return { label: CLASSES[maxIdx] || 'Normal', confidence: Math.round(maxScore * 100) };
    } catch (err) {
      console.warn('TF.js prediction failed, falling back to heuristic:', err);
    }
  }

  // Heuristic fallback (runs always if model fails)
  return performHeuristicAnalysis(waveform);
}

function performHeuristicAnalysis(waveform: number[]): { label: string; confidence: number } {
  const samples = waveform.slice(-360);
  if (samples.length < 50) return { label: 'Normal', confidence: 50 };

  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const threshold = mean + (Math.max(...samples) - mean) * 0.5;

  // Detect peaks with refractory period
  const peaks: number[] = [];
  for (let i = 1; i < samples.length - 1; i++) {
    if (samples[i] > threshold && samples[i] > samples[i - 1] && samples[i] > samples[i + 1]) {
      if (peaks.length === 0 || i - peaks[peaks.length - 1] > 15) {
        peaks.push(i);
      }
    }
  }

  // 360 samples @ 50Hz = 7.2 seconds
  const windowBpm = peaks.length > 0 ? (peaks.length / 7.2) * 60 : 0;

  // Check RR regularity
  let rrIrregular = false;
  if (peaks.length >= 3) {
    const rrs = peaks.slice(1).map((p, i) => p - peaks[i]);
    const meanRR = rrs.reduce((a, b) => a + b, 0) / rrs.length;
    const variance = rrs.reduce((s, r) => s + (r - meanRR) ** 2, 0) / rrs.length;
    const cv = Math.sqrt(variance) / meanRR; // coefficient of variation
    rrIrregular = cv > 0.15; // >15% variation = irregular
  }

  if (windowBpm > 100) return { label: 'Tachycardia', confidence: 85 };
  if (windowBpm > 0 && windowBpm < 50) return { label: 'Bradycardia', confidence: 82 };
  if (rrIrregular) return { label: 'Arrhythmia', confidence: 72 };
  if (windowBpm >= 50 && windowBpm <= 100) return { label: 'Normal', confidence: 90 };

  return { label: 'Normal', confidence: 55 };
}
