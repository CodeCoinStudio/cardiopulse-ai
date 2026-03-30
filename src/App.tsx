import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, Link } from 'react-router-dom';
import { ECGWaveform } from './components/ECGWaveform';
import { MetricsDisplay } from './components/MetricsDisplay';
import { AnalysisPanel } from './components/AnalysisPanel';
import { Login } from './components/Login';
import { AdminDashboard } from './components/AdminDashboard';
import { PatientManagement } from './components/PatientManagement';
import { analyzeECG, PatientInfo, ECGAnalysisResponse, getEngineStatus } from './services/ollamaService';
import { predictRhythm, loadModel } from './services/mlService';
import { processECG, ProcessedMetrics } from './services/ecgProcessor';
import { Heart, User, Settings, RefreshCw, Play, Pause, AlertCircle, Activity, LogOut, FileText, LayoutDashboard, Users, ShieldCheck, BrainCircuit, Info } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const SAMPLING_RATE = 50; // 50Hz
const WINDOW_SECONDS = 10;
const MAX_SAMPLES = SAMPLING_RATE * WINDOW_SECONDS;

const defaultMetrics: ProcessedMetrics = {
  bpm: 0, hrv: 0, qrsDuration: '--', qtInterval: '--', prInterval: '--',
  signalQuality: 0, leadOff: false, resultLabel: 'Waiting for data...',
  anomalyScore: 0, rrIntervals: [], lastPeakAmplitude: 0, noiseLevel: 0,
};

const Dashboard = () => {
  const [waveform, setWaveform] = useState<number[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [espIp, setEspIp] = useState('192.168.1.100');
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [metrics, setMetrics] = useState<ProcessedMetrics>(defaultMetrics);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [analysis, setAnalysis] = useState<ECGAnalysisResponse | null>(null);
  const [mlPrediction, setMlPrediction] = useState<{ label: string; confidence: number } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [detectedPeaks, setDetectedPeaks] = useState<number[]>([]);
  const navigate = useNavigate();

  const socketRef = useRef<WebSocket | null>(null);
  // Process metrics every 500ms from accumulated waveform
  const processingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waveformRef = useRef<number[]>([]);
  const leadOffRef = useRef(false);

  useEffect(() => { loadModel(); }, []);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) throw new Error('Not authenticated');
        const data = await res.json();
        setUser(data);
        localStorage.setItem('user', JSON.stringify(data));
      } catch (err) {
        localStorage.removeItem('user');
        navigate('/login');
      }
    };
    checkAuth();
  }, [navigate]);

  // Process ECG metrics every 500ms using the full signal processor
  useEffect(() => {
    if (!isCapturing) {
      if (processingTimerRef.current) clearInterval(processingTimerRef.current);
      return;
    }
    processingTimerRef.current = setInterval(() => {
      const wave = waveformRef.current;
      if (wave.length < 50) return;
      const processed = processECG(wave, leadOffRef.current);
      setMetrics(processed);
    }, 500);

    return () => {
      if (processingTimerRef.current) clearInterval(processingTimerRef.current);
    };
  }, [isCapturing]);

  // WebSocket connection to ESP8266
  useEffect(() => {
    if (!isCapturing) {
      if (socketRef.current) { socketRef.current.close(); socketRef.current = null; }
      setConnectionStatus('disconnected');
      return;
    }

    setConnectionStatus('connecting');
    setError(null);

    if (window.location.protocol === 'https:' && !espIp.includes('localhost')) {
      setError('Mixed Content: Browsers block ws:// from https://. Run the app locally or use a browser allowing mixed content.');
      setIsCapturing(false);
      setConnectionStatus('disconnected');
      return;
    }

    try {
      const socket = new WebSocket(`ws://${espIp}:81`);
      socketRef.current = socket;

      socket.onopen = () => setConnectionStatus('connected');

      socket.onmessage = (event) => {
        const rawData = event.data as string;
        const parts = rawData.split(',');
        if (parts.length >= 1) {
          const val = parseFloat(parts[0]);
          const leadsOff = parts[1] === '1';
          leadOffRef.current = leadsOff;

          if (!isNaN(val)) {
            setWaveform(prev => {
              const updated = [...prev, val];
              const sliced = updated.length > MAX_SAMPLES ? updated.slice(-MAX_SAMPLES) : updated;
              waveformRef.current = sliced;
              return sliced;
            });
          }
        }
      };

      socket.onerror = () => {
        setError(`Failed to connect to ESP8266 at ws://${espIp}:81. Check IP and firmware.`);
        setIsCapturing(false);
        setConnectionStatus('disconnected');
      };

      socket.onclose = () => {
        setConnectionStatus('disconnected');
        if (isCapturing) {
          setError('Connection to ESP8266 lost. Reconnect.');
          setIsCapturing(false);
        }
      };
    } catch (err) {
      setError(`Connection error: ${err}`);
      setIsCapturing(false);
    }

    return () => { if (socketRef.current) socketRef.current.close(); };
  }, [isCapturing, espIp]);

  const [engineStatus, setEngineStatus] = React.useState<{engine: string; ollamaAvailable: boolean}>({ engine: 'ml-heuristic', ollamaAvailable: false });

  // Poll engine status every 5s to update UI
  React.useEffect(() => {
    const t = setInterval(() => setEngineStatus(getEngineStatus()), 5000);
    return () => clearInterval(t);
  }, []);

  const handleAnalyze = async () => {
    if (!selectedPatient) { setError('Please select a patient before analyzing.'); return; }
    setIsAnalyzing(true);
    setError(null);
    try {
      // Always run ML model first (offline, fast)
      const mlResult = await predictRhythm(waveform);
      setMlPrediction(mlResult);

      const ecgMetricsForAI = {
        bpm: metrics.bpm,
        hrv: metrics.hrv,
        qrsDuration: metrics.qrsDuration,
        qtInterval: metrics.qtInterval,
        signalQuality: metrics.signalQuality,
        leadOff: metrics.leadOff,
        resultLabel: mlResult?.label || metrics.resultLabel,
        anomalyScore: metrics.anomalyScore,
      };

      // analyzeECG tries Gemini first, auto-falls-back to local engine if quota hit
      const result = await analyzeECG(
        ecgMetricsForAI,
        selectedPatient,
        waveform,
        SAMPLING_RATE,
        MAX_SAMPLES,
        mlResult?.label || 'Normal',
        mlResult?.confidence || 0
      );
      setAnalysis(result);
      setEngineStatus(getEngineStatus());

      await fetch('/api/ecg-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: selectedPatient.id,
          bpm: metrics.bpm,
          hrv: metrics.hrv,
          diagnosis: result.diagnosis,
          waveformData: waveform,
          ml_classification: mlResult?.label,
          analysis_source: result.source,
        }),
      });
    } catch (err) {
      setError(`Analysis failed: ${(err as Error).message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const downloadReport = () => {
    if (!analysis || !selectedPatient) return;
    const doc = new jsPDF();
    doc.setFontSize(22);
    doc.setTextColor(16, 185, 129);
    doc.text('CardioPulse AI — ECG Report', 20, 20);
    doc.setFontSize(10); doc.setTextColor(100);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 20, 30);
    doc.text(`Doctor: ${user?.username}`, 20, 35);
    doc.setFontSize(14); doc.setTextColor(0);
    doc.text('Patient Information', 20, 50);
    autoTable(doc, {
      startY: 55,
      head: [['Field', 'Value']],
      body: [['Name', selectedPatient.name], ['Age', `${selectedPatient.age}y`], ['Gender', selectedPatient.gender]],
      theme: 'grid', headStyles: { fillColor: [16, 185, 129] }
    });
    doc.text('Clinical Metrics', 20, (doc as any).lastAutoTable.finalY + 15);
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 20,
      head: [['Metric', 'Value', 'Normal Range']],
      body: [
        ['Heart Rate', `${metrics.bpm} BPM`, '60–100 BPM'],
        ['HRV (RMSSD)', `${metrics.hrv} ms`, '>20ms healthy'],
        ['QRS Duration', metrics.qrsDuration, '60–100ms'],
        ['QT Interval', metrics.qtInterval, '350–440ms'],
        ['PR Interval', metrics.prInterval, '120–200ms'],
        ['Signal Quality', `${metrics.signalQuality}%`, '>70% good'],
        ['Anomaly Score', `${metrics.anomalyScore}/100`, '<30 normal'],
      ],
      theme: 'grid', headStyles: { fillColor: [16, 185, 129] }
    });
    doc.text('AI Interpretation', 20, (doc as any).lastAutoTable.finalY + 15);
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 20,
      head: [['Category', 'Finding']],
      body: [
        ['Neural Model', mlPrediction ? `${mlPrediction.label} (${mlPrediction.confidence}%)` : 'N/A'],
        ['Rhythm', analysis.rhythm],
        ['Diagnosis', analysis.diagnosis],
        ['Waveform Findings', analysis.waveformFindings],
        ['Severity', analysis.severity],
        ['Urgency', analysis.urgency],
        ['Recommendations', analysis.recommendations],
      ],
      theme: 'grid', headStyles: { fillColor: [16, 185, 129] }
    });
    const finalY = (doc as any).lastAutoTable.finalY;
    doc.setFontSize(8); doc.setTextColor(150);
    doc.text('DISCLAIMER: AI-generated report for informational purposes only. Not a substitute for professional medical advice.', 20, finalY + 20, { maxWidth: 170 });
    doc.save(`ECG_${selectedPatient.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  const toggleCapture = () => {
    if (!selectedPatient) { setError('Please select a patient before capturing.'); return; }
    setIsCapturing(!isCapturing);
    if (!isCapturing) {
      setWaveform([]);
      waveformRef.current = [];
      setAnalysis(null);
      setMetrics(defaultMetrics);
      setMlPrediction(null);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans selection:bg-emerald-500/30">
      <header className="border-b border-zinc-900 bg-zinc-950/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <Heart className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">CardioPulse <span className="text-emerald-500">AI</span></h1>
              <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">Clinical Monitoring System</p>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <nav className="hidden md:flex items-center gap-4">
              <Link to="/" className="text-xs font-bold uppercase tracking-widest text-emerald-500 flex items-center gap-2">
                <LayoutDashboard className="w-3 h-3" /> Monitor
              </Link>
              <Link to="/patients" className="text-xs font-bold uppercase tracking-widest text-zinc-500 hover:text-zinc-300 flex items-center gap-2 transition-colors">
                <Users className="w-3 h-3" /> Patients
              </Link>
              {user?.role === 'admin' && (
                <Link to="/admin" className="text-xs font-bold uppercase tracking-widest text-zinc-500 hover:text-zinc-300 flex items-center gap-2 transition-colors">
                  <ShieldCheck className="w-3 h-3" /> Admin
                </Link>
              )}
            </nav>
            <div className="flex items-center gap-4 border-l border-zinc-800 pl-6">
              <div className="flex flex-col items-end">
                <span className="text-xs font-bold text-zinc-100">{user?.username}</span>
                <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">{user?.role}</span>
              </div>
              <button onClick={handleLogout} className="p-2 hover:bg-zinc-900 rounded-lg transition-colors text-zinc-500 hover:text-red-400">
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8 space-y-8">
        <Routes>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/patients" element={<PatientManagement onSelectPatient={setSelectedPatient} selectedPatient={selectedPatient} />} />
          <Route path="/" element={
            <div className="space-y-8">
              {/* Patient Banner */}
              {!selectedPatient ? (
                <div className="bg-indigo-500/10 border border-indigo-500/20 p-6 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-indigo-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
                      <Users className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-white">No Patient Selected</h3>
                      <p className="text-sm text-zinc-400">Select a registered patient before monitoring.</p>
                    </div>
                  </div>
                  <Link to="/patients" className="px-6 py-2.5 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-500/20">
                    Go to Patient Registry
                  </Link>
                </div>
              ) : (
                <div className="bg-emerald-500/10 border border-emerald-500/20 p-4 rounded-2xl flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center text-white font-bold">
                      {selectedPatient.name[0]}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Monitoring: {selectedPatient.name}</h3>
                      <p className="text-[10px] text-zinc-400 uppercase font-bold tracking-widest">{selectedPatient.age}y • {selectedPatient.gender}</p>
                    </div>
                  </div>
                  <button onClick={() => setSelectedPatient(null)} className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest hover:text-zinc-300">Change Patient</button>
                </div>
              )}

              {/* Control Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 bg-zinc-900/50 p-4 rounded-2xl border border-zinc-800">
                <div className="flex items-center gap-4 flex-1 min-w-[300px]">
                  <div className="flex-1 max-w-xs">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest block">ESP8266 IP Address</label>
                      <button onClick={() => setShowHelp(!showHelp)} className="text-zinc-500 hover:text-emerald-500 transition-colors">
                        <Info className="w-3 h-3" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={espIp}
                      onChange={(e) => setEspIp(e.target.value)}
                      disabled={isCapturing}
                      placeholder="e.g. 192.168.1.100"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-emerald-500 transition-colors disabled:opacity-50"
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-5">
                    <button
                      onClick={toggleCapture}
                      disabled={!selectedPatient}
                      className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold text-sm transition-all ${
                        isCapturing
                          ? 'bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/20'
                          : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-500/20'
                      } disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                      {isCapturing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      {isCapturing ? 'STOP CAPTURE' : 'START CAPTURE'}
                    </button>
                    <button
                      onClick={handleAnalyze}
                      disabled={isAnalyzing || waveform.length < 100 || !selectedPatient}
                      className="flex items-center gap-2 px-6 py-2.5 bg-zinc-100 hover:bg-white text-zinc-950 rounded-xl font-bold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isAnalyzing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
                      ANALYZE
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  {/* Engine status badge */}
                  <div className={`flex items-center gap-2 px-3 py-1.5 border rounded-lg ${
                    engineStatus.engine === 'llama3'
                      ? 'bg-purple-500/10 border-purple-500/20'
                      : 'bg-orange-500/10 border-orange-500/20'
                  }`}>
                    <BrainCircuit className={`w-3 h-3 ${engineStatus.engine === 'llama3' ? 'text-purple-400' : 'text-orange-400'}`} />
                    <span className={`text-[10px] font-bold uppercase tracking-widest ${engineStatus.engine === 'llama3' ? 'text-purple-400' : 'text-orange-400'}`}>
                      {engineStatus.engine === 'llama3' ? '🦙 Engine: Llama3 (Ollama)' : '⚙ Engine: TF.js ML + Heuristic'}
                    </span>
                  </div>
                  {mlPrediction && (
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-indigo-500/10 border border-indigo-500/20 rounded-lg">
                      <Activity className="w-3 h-3 text-indigo-400" />
                      <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest">Neural: {mlPrediction.label} ({mlPrediction.confidence}%)</span>
                    </div>
                  )}
                  {analysis && (
                    <button
                      onClick={downloadReport}
                      className="flex items-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-bold transition-all border border-zinc-700"
                    >
                      <FileText className="w-3 h-3" /> Download PDF Report
                    </button>
                  )}
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${
                      connectionStatus === 'connected' ? 'bg-emerald-500 animate-pulse' :
                      connectionStatus === 'connecting' ? 'bg-yellow-500 animate-pulse' : 'bg-zinc-700'
                    }`} />
                    <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                      {connectionStatus === 'connected' ? 'Connected' :
                       connectionStatus === 'connecting' ? 'Connecting...' : 'Disconnected'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Help & Error */}
              <AnimatePresence>
                {showHelp && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                    <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-4 text-xs space-y-2">
                      <h4 className="font-bold text-blue-400 uppercase tracking-widest flex items-center gap-2">
                        <Info className="w-3 h-3" /> Connection Guide
                      </h4>
                      <ul className="list-disc list-inside text-zinc-400 space-y-1">
                        <li><strong className="text-zinc-300">Mixed Content:</strong> HTTPS blocks ws:// — run the app locally.</li>
                        <li><strong className="text-zinc-300">Same Network:</strong> PC and ESP8266 must be on the same Wi-Fi.</li>
                        <li><strong className="text-zinc-300">Port:</strong> App connects to port 81. Firmware must call <code className="bg-black/30 px-1 rounded">webSocket.begin()</code> on port 81.</li>
                        <li><strong className="text-zinc-300">Data Format:</strong> ESP should send <code className="bg-black/30 px-1 rounded">ADC_value,lead_off_bit</code> e.g. <code className="bg-black/30 px-1 rounded">512,0</code></li>
                        <li><strong className="text-zinc-300">Sampling Rate:</strong> Firmware should send at 50Hz (every 20ms).</li>
                      </ul>
                    </div>
                  </motion.div>
                )}
                {error && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                    className="bg-red-500/10 border border-red-500/20 p-4 rounded-xl flex items-center gap-3 text-red-400 text-sm">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <p>{error}</p>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Main Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-8">
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500">Live Waveform</h2>
                      <div className="text-[10px] font-mono text-zinc-600">WINDOW: {WINDOW_SECONDS}s · PAN-TOMPKINS R-PEAK DETECTION</div>
                    </div>
                    <ECGWaveform data={waveform} samplingRate={SAMPLING_RATE} />
                  </section>

                  <section className="space-y-4">
                    <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500">Signal Metrics — Real-Time Processing</h2>
                    <MetricsDisplay metrics={metrics} />
                  </section>
                </div>

                <div className="space-y-8">
                  <section className="space-y-4 sticky top-24">
                    <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500">AI Interpretation</h2>
                    <AnalysisPanel analysis={analysis} isLoading={isAnalyzing} onDownload={downloadReport} />

                    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-4">Hardware Status</h3>
                      <div className="space-y-3">
                        <StatusRow label="ESP8266 Link" status={connectionStatus === 'connected' ? 'Connected' : connectionStatus === 'connecting' ? 'Connecting' : 'Disconnected'} active={connectionStatus === 'connected'} warning={connectionStatus === 'disconnected' && isCapturing} />
                        <StatusRow label="AD8232 Sensor" status={connectionStatus === 'connected' ? 'Operational' : 'Offline'} active={connectionStatus === 'connected'} />
                        <StatusRow label="Lead-Off Detect" status={metrics.leadOff ? 'Triggered' : 'Normal'} active={connectionStatus === 'connected' && !metrics.leadOff} warning={metrics.leadOff} />
                        <StatusRow label="Signal Quality" status={`${metrics.signalQuality}%`} active={metrics.signalQuality > 70} warning={metrics.signalQuality > 0 && metrics.signalQuality < 40} />
                        <StatusRow label="Samples Buffered" status={`${waveform.length} / ${MAX_SAMPLES}`} active={waveform.length > 100} />
                        <StatusRow label="ECG Processor" status="Pan-Tompkins + RMSSD" active={true} />
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          } />
        </Routes>
      </main>
    </div>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/*" element={<Dashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

const StatusRow = ({ label, status, active, warning }: { label: string; status: string; active?: boolean; warning?: boolean }) => (
  <div className="flex justify-between items-center">
    <span className="text-xs text-zinc-400">{label}</span>
    <div className="flex items-center gap-2">
      <span className={`text-[10px] font-bold uppercase ${warning ? 'text-red-500' : active ? 'text-emerald-500' : 'text-zinc-600'}`}>{status}</span>
      <div className={`w-1.5 h-1.5 rounded-full ${warning ? 'bg-red-500' : active ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
    </div>
  </div>
);
