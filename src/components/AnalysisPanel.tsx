import React from 'react';
import { ECGAnalysisResponse } from '../services/ollamaService';
import { AlertTriangle, CheckCircle2, Info, Stethoscope, Download } from 'lucide-react';
import { motion } from 'motion/react';

interface AnalysisPanelProps {
  analysis: ECGAnalysisResponse | null;
  isLoading: boolean;
  onDownload?: () => void;
}

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({ analysis, isLoading, onDownload }) => {
  if (isLoading) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-8 flex flex-col items-center justify-center space-y-4">
        <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-zinc-400 font-mono text-sm">Analyzing ECG Waveform...</p>
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-8 flex flex-col items-center justify-center text-center">
        <Stethoscope className="w-12 h-12 text-zinc-700 mb-4" />
        <p className="text-zinc-500 font-mono text-sm italic">Capture data to begin clinical interpretation</p>
      </div>
    );
  }

  const getSeverityColor = (severity: string) => {
    switch (severity.toLowerCase()) {
      case 'critical': return 'bg-red-500/10 text-red-400 border-red-500/20';
      case 'moderate': return 'bg-orange-500/10 text-orange-400 border-orange-500/20';
      case 'mild': return 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20';
      default: return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden"
    >
      <div className="p-4 border-b border-zinc-800 flex justify-between items-center bg-zinc-900/50">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-300">Clinical Interpretation</h3>
        </div>
        <div className="flex items-center gap-3">
          {onDownload && (
            <button 
              onClick={onDownload}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-[10px] font-bold transition-all border border-zinc-700"
            >
              <Download className="w-3 h-3" />
              PDF
            </button>
          )}
          <div className="flex items-center gap-2">
            {analysis.source && (
              <div className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                analysis.source === 'llama3'
                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                  : 'bg-orange-500/10 text-orange-400 border-orange-500/20'
              }`}>
                {analysis.source === 'llama3' ? '🦙 Llama3 AI' : '⚙ ML Engine'}
              </div>
            )}
            <div className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${getSeverityColor(analysis.severity)}`}>
              {analysis.severity}
            </div>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div>
              <label className="text-[10px] uppercase font-bold text-zinc-500 block mb-1">Rhythm Type</label>
              <p className="text-zinc-100 font-medium">{analysis.rhythm}</p>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-zinc-500 block mb-1">Diagnosis Summary</label>
              <p className="text-zinc-100 font-medium">{analysis.diagnosis}</p>
            </div>
          </div>
          <div className="space-y-4">
            <div>
              <label className="text-[10px] uppercase font-bold text-zinc-500 block mb-1">Waveform Findings</label>
              <p className="text-zinc-300 text-sm leading-relaxed">{analysis.waveformFindings}</p>
            </div>
          </div>
        </div>

        <div className="bg-zinc-950 rounded-lg p-4 border border-zinc-800">
          <div className="flex items-start gap-3">
            <Info className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
            <div>
              <label className="text-[10px] uppercase font-bold text-zinc-500 block mb-1">Recommendations</label>
              <p className="text-zinc-300 text-sm">{analysis.recommendations}</p>
            </div>
          </div>
        </div>

        {analysis.sensorNote && (
          <div className="flex items-center gap-2 text-[10px] text-orange-400/80 italic">
            <AlertTriangle className="w-3 h-3" />
            <span>{analysis.sensorNote}</span>
          </div>
        )}

        <div className="pt-4 border-t border-zinc-800 flex justify-between items-center text-[10px] text-zinc-500 uppercase tracking-widest font-bold">
          <span>Confidence: {analysis.confidence}</span>
          <span>Urgency: {analysis.urgency}</span>
        </div>
      </div>
    </motion.div>
  );
};
