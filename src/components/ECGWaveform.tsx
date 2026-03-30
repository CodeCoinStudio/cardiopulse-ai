import React, { useRef, useEffect } from 'react';

interface ECGWaveformProps {
  data: number[];
  samplingRate: number;
  peaks?: number[];
}

export const ECGWaveform: React.FC<ECGWaveformProps> = ({ data, samplingRate, peaks = [] }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;

    // Clear
    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Grid
    const gridSpacingX = W / 50; // minor grid
    const gridSpacingY = H / 10;
    ctx.strokeStyle = 'rgba(16,185,129,0.07)';
    ctx.lineWidth = 0.5;
    for (let x = 0; x < W; x += gridSpacingX) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += gridSpacingY) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // Major grid (5x)
    ctx.strokeStyle = 'rgba(16,185,129,0.12)';
    ctx.lineWidth = 0.8;
    for (let x = 0; x < W; x += gridSpacingX * 5) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += gridSpacingY * 2) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    if (data.length < 2) return;

    // Display last N samples that fit in canvas
    const displayCount = Math.min(data.length, 500);
    const displayData = data.slice(-displayCount);

    const minVal = Math.min(...displayData);
    const maxVal = Math.max(...displayData);
    const range = maxVal - minVal || 1;

    const toX = (i: number) => (i / (displayCount - 1)) * W;
    const toY = (v: number) => H - ((v - minVal) / range) * (H * 0.8) - H * 0.1;

    // Draw ECG trace with glow
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.beginPath();
    displayData.forEach((v, i) => {
      const x = toX(i);
      const y = toY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Draw peak markers
    if (peaks.length > 0) {
      const dataOffset = data.length - displayCount;
      peaks.forEach(peakIdx => {
        const relIdx = peakIdx - dataOffset;
        if (relIdx >= 0 && relIdx < displayCount) {
          const x = toX(relIdx);
          const y = toY(displayData[relIdx]);
          ctx.fillStyle = 'rgba(239,68,68,0.7)';
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // Scan line (rightmost point highlight)
    const lastX = toX(displayCount - 1);
    const lastY = toY(displayData[displayCount - 1]);
    ctx.strokeStyle = 'rgba(16,185,129,0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(lastX, 0); ctx.lineTo(lastX, H); ctx.stroke();
    ctx.setLineDash([]);

    // Current value label
    ctx.fillStyle = '#10b981';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`${Math.round(displayData[displayCount - 1])} ADC`, lastX - 50, lastY - 8);

  }, [data, peaks]);

  return (
    <div className="w-full bg-black rounded-lg border border-emerald-500/30 overflow-hidden">
      <div className="flex justify-between items-center px-3 py-2 border-b border-emerald-500/10">
        <span className="text-[10px] font-mono text-emerald-500 uppercase tracking-widest">Live Waveform — Lead I (AD8232)</span>
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono text-emerald-500/40">{samplingRate}Hz · 10s window</span>
          <span className="text-[10px] font-mono text-emerald-500/40">{data.length} samples</span>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={900}
        height={200}
        className="w-full h-52 block"
      />
      <div className="flex justify-between px-3 py-1 text-[9px] font-mono text-emerald-500/25">
        <span>0s</span><span>2s</span><span>4s</span><span>6s</span><span>8s</span><span>10s</span>
      </div>
    </div>
  );
};
