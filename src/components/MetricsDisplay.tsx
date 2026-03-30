import React from 'react';
import { Activity, Heart, Zap, AlertCircle, ShieldCheck, Clock, Radio, BarChart2 } from 'lucide-react';
import { ProcessedMetrics } from '../services/ecgProcessor';

interface MetricsDisplayProps {
  metrics: ProcessedMetrics;
}

const getRangeStatus = (value: number, low: number, high: number): 'normal' | 'warning' | 'critical' => {
  if (value === 0) return 'normal';
  if (value < low * 0.8 || value > high * 1.2) return 'critical';
  if (value < low || value > high) return 'warning';
  return 'normal';
};

const statusColors = {
  normal: { text: 'text-emerald-400', border: 'border-zinc-800', bg: 'bg-zinc-900' },
  warning: { text: 'text-yellow-400', border: 'border-yellow-500/30', bg: 'bg-yellow-500/5' },
  critical: { text: 'text-red-400', border: 'border-red-500/30', bg: 'bg-red-500/5' },
};

interface MetricCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  subValue: string;
  status?: 'normal' | 'warning' | 'critical';
  detail?: string;
  live?: boolean;
}

const MetricCard: React.FC<MetricCardProps> = ({ icon, label, value, subValue, status = 'normal', detail, live }) => {
  const colors = statusColors[status];
  return (
    <div className={`${colors.bg} border ${colors.border} p-4 rounded-xl relative overflow-hidden transition-colors duration-500`}>
      {live && (
        <span className="absolute top-2 right-2 flex items-center gap-1">
          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
          <span className="text-[9px] text-emerald-500 font-bold uppercase tracking-widest">Live</span>
        </span>
      )}
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">{label}</span>
      </div>
      <div className={`text-xl font-mono font-semibold ${colors.text}`}>{value}</div>
      <div className="text-[10px] text-zinc-500 mt-1">{subValue}</div>
      {detail && (
        <div className="text-[10px] text-zinc-600 mt-0.5 font-mono">{detail}</div>
      )}
    </div>
  );
};

const HRVSparkline: React.FC<{ intervals: number[] }> = ({ intervals }) => {
  if (intervals.length < 3) return null;
  const last12 = intervals.slice(-12);
  const min = Math.min(...last12);
  const max = Math.max(...last12);
  const range = max - min || 1;
  const w = 80;
  const h = 28;
  const pts = last12.map((v, i) => {
    const x = (i / (last12.length - 1)) * w;
    const y = h - ((v - min) / range) * h;
    return `${x},${y}`;
  });

  return (
    <svg width={w} height={h} className="overflow-visible">
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke="#10b981"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.7"
      />
      {pts.map((pt, i) => {
        const [x, y] = pt.split(',').map(Number);
        return <circle key={i} cx={x} cy={y} r="1.5" fill="#10b981" opacity="0.4" />;
      })}
    </svg>
  );
};

export const MetricsDisplay: React.FC<MetricsDisplayProps> = ({ metrics }) => {
  const bpmStatus = getRangeStatus(metrics.bpm, 60, 100);
  const hrvStatus = metrics.hrv > 0 ? (metrics.hrv < 20 ? 'warning' : 'normal') : 'normal';
  
  const qrsDurNum = parseInt(metrics.qrsDuration) || 0;
  const qrsStatus: 'normal' | 'warning' | 'critical' = qrsDurNum === 0 ? 'normal' : qrsDurNum > 120 ? 'critical' : qrsDurNum > 100 ? 'warning' : 'normal';

  const qtNum = parseInt(metrics.qtInterval) || 0;
  const qtStatus: 'normal' | 'warning' | 'critical' = qtNum === 0 ? 'normal' : qtNum > 500 ? 'critical' : qtNum > 440 ? 'warning' : 'normal';

  const prNum = parseInt(metrics.prInterval) || 0;
  const prStatus: 'normal' | 'warning' | 'critical' = prNum === 0 ? 'normal' : prNum > 200 ? 'warning' : prNum < 120 && prNum > 0 ? 'warning' : 'normal';

  const anomalyStatus: 'normal' | 'warning' | 'critical' = metrics.anomalyScore > 60 ? 'critical' : metrics.anomalyScore > 30 ? 'warning' : 'normal';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricCard
          icon={<Heart className="w-4 h-4 text-red-400" />}
          label="Heart Rate"
          value={metrics.bpm > 0 ? `${metrics.bpm}` : '--'}
          subValue="BPM  |  Norm: 60–100"
          status={bpmStatus}
          live={metrics.bpm > 0}
        />
        <MetricCard
          icon={<Activity className="w-4 h-4 text-blue-400" />}
          label="HRV (RMSSD)"
          value={metrics.hrv > 0 ? `${metrics.hrv}ms` : '--'}
          subValue="Autonomic tone"
          status={hrvStatus}
        />
        <MetricCard
          icon={<Zap className="w-4 h-4 text-yellow-400" />}
          label="QRS Duration"
          value={metrics.qrsDuration}
          subValue="Norm: 60–100ms"
          detail={qrsDurNum > 120 ? '⚠ Wide QRS' : qrsDurNum > 0 ? '✓ Normal' : ''}
          status={qrsStatus}
        />
        <MetricCard
          icon={<Clock className="w-4 h-4 text-purple-400" />}
          label="QT Interval"
          value={metrics.qtInterval}
          subValue="Norm: 350–440ms"
          detail={qtNum > 500 ? '⚠ Prolonged QTc' : qtNum > 0 ? '✓ Normal' : ''}
          status={qtStatus}
        />
        <MetricCard
          icon={<Radio className="w-4 h-4 text-cyan-400" />}
          label="PR Interval"
          value={metrics.prInterval}
          subValue="Norm: 120–200ms"
          detail={prNum > 200 ? '⚠ 1° AV Block?' : prNum > 0 ? '✓ Normal' : ''}
          status={prStatus}
        />
        <MetricCard
          icon={<AlertCircle className="w-4 h-4 text-orange-400" />}
          label="Anomaly Score"
          value={`${metrics.anomalyScore}/100`}
          subValue={metrics.resultLabel}
          status={anomalyStatus}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className={`w-4 h-4 ${metrics.signalQuality > 70 ? 'text-emerald-400' : metrics.signalQuality > 40 ? 'text-yellow-400' : 'text-red-400'}`} />
              <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">Signal Quality</span>
            </div>
            <span className={`text-sm font-mono font-bold ${metrics.signalQuality > 70 ? 'text-emerald-400' : metrics.signalQuality > 40 ? 'text-yellow-400' : 'text-red-400'}`}>
              {metrics.signalQuality}%
            </span>
          </div>
          <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${metrics.signalQuality > 70 ? 'bg-emerald-500' : metrics.signalQuality > 40 ? 'bg-yellow-500' : 'bg-red-500'}`}
              style={{ width: `${metrics.signalQuality}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-zinc-600 mt-2">
            <span>Lead: {metrics.leadOff ? <span className="text-red-400 font-bold">OFF</span> : <span className="text-emerald-400">ON</span>}</span>
            <span>Noise: ~{metrics.noiseLevel} ADC</span>
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-indigo-400" />
              <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">RR Intervals (Trend)</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-500">
              {metrics.rrIntervals.length > 0
                ? `avg ${Math.round(metrics.rrIntervals.reduce((a, b) => a + b, 0) / metrics.rrIntervals.length)}ms`
                : 'no data'}
            </span>
          </div>
          <div className="flex items-end gap-4">
            <HRVSparkline intervals={metrics.rrIntervals} />
            <div className="text-[10px] text-zinc-600 leading-relaxed">
              <div>{metrics.rrIntervals.length} beats detected</div>
              {metrics.rrIntervals.length > 1 && (
                <div>
                  Δ {Math.round(Math.max(...metrics.rrIntervals) - Math.min(...metrics.rrIntervals))}ms spread
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
