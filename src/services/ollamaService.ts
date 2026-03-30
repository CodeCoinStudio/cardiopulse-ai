// ollamaService.ts — Llama3 (Ollama) + Local ML engine for ECG analysis
// Replaces geminiService.ts; no cloud API keys required.

export interface ECGMetrics {
  bpm: number;
  hrv: number;
  qrsDuration: string;
  qtInterval: string;
  signalQuality: number;
  leadOff: boolean;
  resultLabel: string;
  anomalyScore: number;
}

export interface PatientInfo {
  name: string;
  age: number;
  gender: string;
}

export interface ECGAnalysisResponse {
  rhythm: string;
  heartRate: string;
  diagnosis: string;
  waveformFindings: string;
  confidence: string;
  severity: string;
  anomalyScore: number;
  urgency: string;
  sensorNote: string;
  recommendations: string;
  source?: 'llama3' | 'ml-heuristic';
}

// ─────────────────────────────────────────────
// Ollama / Llama3 engine
// ─────────────────────────────────────────────

const OLLAMA_BASE_URL = (typeof process !== 'undefined' && process.env?.OLLAMA_BASE_URL)
  ? process.env.OLLAMA_BASE_URL
  : 'http://localhost:11434';

const OLLAMA_MODEL = (typeof process !== 'undefined' && process.env?.OLLAMA_MODEL)
  ? process.env.OLLAMA_MODEL
  : 'llama3';

let ollamaAvailable: boolean | null = null; // null = not yet checked

/** Probe Ollama once per session */
async function checkOllamaAvailable(): Promise<boolean> {
  if (ollamaAvailable !== null) return ollamaAvailable;
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    ollamaAvailable = res.ok;
  } catch {
    ollamaAvailable = false;
  }
  return ollamaAvailable;
}

/** Call Llama3 through Ollama's /api/generate endpoint. Returns null on failure. */
async function tryLlama3(
  metrics: ECGMetrics,
  patient: PatientInfo,
  waveform: number[],
  samplingRate: number
): Promise<ECGAnalysisResponse | null> {
  if (!(await checkOllamaAvailable())) return null;

  // Downsample to 100 points to keep the prompt compact
  const step = Math.max(1, Math.floor(waveform.length / 100));
  const downsampled = waveform.filter((_, i) => i % step === 0).slice(-100);

  const prompt = `You are a clinical ECG interpreter. Single-lead AD8232 sensor at ${samplingRate}Hz. Always recommend 12-lead confirmation for abnormal findings.

Patient: ${patient.name}, ${patient.age}y, ${patient.gender}

ECG Metrics (Pan-Tompkins + RMSSD):
HR: ${metrics.bpm} BPM | HRV: ${metrics.hrv} ms | QRS: ${metrics.qrsDuration} | QT: ${metrics.qtInterval} | Quality: ${metrics.signalQuality}% | LeadOff: ${metrics.leadOff} | Anomaly: ${metrics.anomalyScore}/100

Waveform sample (${downsampled.length} pts, normalised): [${downsampled.join(',')}]

Respond ONLY with a single JSON object — no markdown, no explanation:
{"rhythm":"","heartRate":"","diagnosis":"","waveformFindings":"","confidence":"","severity":"Normal|Mild|Moderate|Critical","anomalyScore":0,"urgency":"Routine|Soon|Urgent|Emergency","sensorNote":"","recommendations":""}`;

  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      console.warn(`Ollama returned ${res.status}, falling back to ML engine`);
      return null;
    }

    const data = await res.json();
    const raw = (data.response || '{}').replace(/```json|```/g, '').trim();

    // Extract the first JSON object in the response (Llama3 sometimes prefixes text)
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    return { ...parsed, source: 'llama3' as const };
  } catch (err) {
    console.warn('Llama3/Ollama call failed, using ML engine:', err);
    ollamaAvailable = false; // skip for this session if it errors
    return null;
  }
}

// ─────────────────────────────────────────────
// Local ML / heuristic engine (always offline)
// ─────────────────────────────────────────────

/** Fully local analysis — runs offline, zero latency */
export function localAnalysis(
  metrics: ECGMetrics,
  mlLabel: string,
  mlConfidence: number
): ECGAnalysisResponse {
  const { bpm, hrv, qrsDuration, qtInterval, signalQuality, leadOff, anomalyScore } = metrics;

  if (leadOff) {
    return {
      rhythm: 'Unknown', heartRate: '--', diagnosis: 'Lead-Off Detected',
      waveformFindings: 'Electrodes are not properly attached. Please reapply leads.',
      confidence: 'N/A', severity: 'Mild', anomalyScore: 0,
      urgency: 'Routine', sensorNote: 'Check electrode placement and skin contact.',
      recommendations: 'Reattach electrodes and ensure good skin contact before retrying.',
      source: 'ml-heuristic',
    };
  }

  if (signalQuality < 30) {
    return {
      rhythm: 'Unknown', heartRate: `${bpm} BPM`, diagnosis: 'Poor Signal Quality',
      waveformFindings: 'High noise level prevents reliable waveform interpretation.',
      confidence: 'Low (<40%)', severity: 'Mild', anomalyScore,
      urgency: 'Routine', sensorNote: 'Signal quality too low for analysis.',
      recommendations: 'Clean skin, reapply electrodes, minimise movement and interference.',
      source: 'ml-heuristic',
    };
  }

  let rhythm = 'Normal Sinus Rhythm';
  let severity: ECGAnalysisResponse['severity'] = 'Normal';
  let urgency: ECGAnalysisResponse['urgency'] = 'Routine';
  const findings: string[] = [];
  const recommendations: string[] = ['Continue monitoring.', 'Correlate with clinical presentation.'];

  if (bpm > 150)           { rhythm = 'Tachycardia (Severe)'; severity = 'Critical'; urgency = 'Emergency'; }
  else if (bpm > 100)      { rhythm = 'Tachycardia';           severity = 'Moderate'; urgency = 'Soon'; }
  else if (bpm < 40 && bpm > 0) { rhythm = 'Severe Bradycardia'; severity = 'Critical'; urgency = 'Emergency'; }
  else if (bpm < 60 && bpm > 0) { rhythm = 'Bradycardia';       severity = 'Mild';     urgency = 'Soon'; }
  else if (mlLabel === 'Arrhythmia') { rhythm = 'Irregular Rhythm (Possible AF/Ectopic)'; severity = 'Moderate'; urgency = 'Soon'; }

  if (mlConfidence > 80 && mlLabel !== 'Normal') {
    if (mlLabel === 'Tachycardia' && bpm <= 100) rhythm = 'Tachycardia Pattern (Low HR — verify)';
    if (mlLabel === 'Bradycardia' && bpm >= 60)  rhythm = 'Bradycardia Pattern (Normal HR — verify)';
    if (mlLabel === 'Arrhythmia')                { rhythm = 'Possible Arrhythmia'; severity = 'Moderate'; urgency = 'Soon'; }
  }

  const qrsMs = parseInt(qrsDuration) || 0;
  if (qrsMs > 120) {
    findings.push(`Wide QRS (${qrsDuration}) — possible bundle branch block or ventricular origin.`);
    severity = severity === 'Normal' ? 'Mild' : severity;
    recommendations.push('Wide QRS requires 12-lead ECG to rule out bundle branch block.');
  } else if (qrsMs > 0) {
    findings.push(`QRS duration ${qrsDuration} — within normal limits.`);
  }

  const qtMs = parseInt(qtInterval) || 0;
  if (qtMs > 500) {
    findings.push(`Prolonged QT interval (${qtInterval}) — risk of Torsades de Pointes.`);
    severity = 'Critical'; urgency = 'Urgent';
    recommendations.push('Prolonged QT: check medications, electrolytes, cardiology review.');
  } else if (qtMs > 440) {
    findings.push(`Borderline QT (${qtInterval}) — monitor closely.`);
  } else if (qtMs > 0) {
    findings.push(`QT interval ${qtInterval} — normal.`);
  }

  if (hrv > 0) {
    if (hrv < 20)    findings.push(`Low HRV (${hrv}ms) — reduced autonomic tone, possible stress or autonomic neuropathy.`);
    else if (hrv > 100) findings.push(`High HRV variability (${hrv}ms) — possible irregular rhythm.`);
    else             findings.push(`HRV ${hrv}ms — normal autonomic balance.`);
  }

  const confidence = mlConfidence > 80
    ? `TF.js ML: ${mlConfidence}% (${mlLabel}) — Heuristic engine`
    : `Heuristic engine — confidence moderate (~70%)`;

  return {
    rhythm,
    heartRate: bpm > 0 ? `${bpm} BPM` : 'Not detected',
    diagnosis: rhythm + (anomalyScore > 60 ? ' — elevated anomaly score, clinical review needed' : ''),
    waveformFindings: findings.length > 0
      ? findings.join(' ')
      : 'No significant waveform abnormalities detected by local engine.',
    confidence,
    severity,
    anomalyScore,
    urgency,
    sensorNote: 'Analysis performed by on-device TF.js ML + heuristic engine (Llama3/Ollama unavailable).',
    recommendations: recommendations.join(' '),
    source: 'ml-heuristic',
  };
}

// ─────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────

/**
 * analyzeECG — tries Llama3 (Ollama) first, seamlessly falls back to
 * local TF.js ML + heuristic engine when Ollama is unreachable or slow.
 */
export async function analyzeECG(
  metrics: ECGMetrics,
  patient: PatientInfo,
  waveform: number[],
  samplingRate: number = 50,
  _sampleCount: number = 500,
  mlLabel: string = 'Normal',
  mlConfidence: number = 0
): Promise<ECGAnalysisResponse> {
  const llama3Result = await tryLlama3(metrics, patient, waveform, samplingRate);
  if (llama3Result) return llama3Result;
  return localAnalysis(metrics, mlLabel, mlConfidence);
}

/** Engine status for the UI badge */
export function getEngineStatus(): { engine: 'llama3' | 'ml-heuristic'; ollamaAvailable: boolean } {
  return {
    engine: ollamaAvailable === true ? 'llama3' : 'ml-heuristic',
    ollamaAvailable: ollamaAvailable === true,
  };
}
