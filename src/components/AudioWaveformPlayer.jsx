import { useEffect, useRef, useState } from 'react';

export default function AudioWaveformPlayer({ src, canControl = true }) {
  const audioRef = useRef(null);
  const canvasRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);
  const animRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  // Zeichnet die animierten Waveform-Balken
  function drawWaveform() {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext('2d');
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      animRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);

      const barCount = 42;
      const step = Math.floor(bufferLength / barCount);
      const gap = 4;
      const barWidth = (width - gap * (barCount - 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i * step] || 0;
        const barHeight = Math.max(6, (val / 255) * (height - 8));
        const x = i * (barWidth + gap);
        const y = (height - barHeight) / 2;

        // Farbverlauf von Blau zu Cyan (passend zum Board-Design)
        const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
        grad.addColorStop(0, '#38bdf8');
        grad.addColorStop(1, '#2563eb');
        ctx.fillStyle = grad;

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 4);
        ctx.fill();
      }
    };

    render();
  }

  function initAudioAnalyser() {
    if (!audioRef.current || audioCtxRef.current) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;

    const source = ctx.createMediaElementSource(audioRef.current);
    source.connect(analyser);
    analyser.connect(ctx.destination);

    audioCtxRef.current = ctx;
    analyserRef.current = analyser;
    sourceRef.current = source;
  }

  async function togglePlay() {
    if (!audioRef.current) return;
    initAudioAnalyser();
    if (audioCtxRef.current?.state === 'suspended') {
      await audioCtxRef.current.resume();
    }

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      if (animRef.current) cancelAnimationFrame(animRef.current);
    } else {
      await audioRef.current.play();
      setIsPlaying(true);
      drawWaveform();
    }
  }

  useEffect(() => {
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (audioRef.current) audioRef.current.pause();
    };
  }, [src]);

  // Zeichnet ruhige Standard-Balken wenn pausiert
  useEffect(() => {
    if (isPlaying) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    const barCount = 42;
    const gap = 4;
    const barWidth = (width - gap * (barCount - 1)) / barCount;
    for (let i = 0; i < barCount; i++) {
      const h = 6 + Math.abs(Math.sin(i * 0.45)) * 18;
      const x = i * (barWidth + gap);
      const y = (height - h) / 2;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, h, 4);
      ctx.fill();
    }
  }, [isPlaying, src]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        width: '100%',
        maxWidth: '480px',
        margin: '12px auto',
        padding: '14px 18px',
        borderRadius: '16px',
        background: 'rgba(15, 23, 42, 0.85)',
        border: '1px solid rgba(56, 189, 248, 0.35)',
        boxShadow: isPlaying ? '0 0 24px rgba(56, 189, 248, 0.25)' : 'none',
      }}
    >
      <audio
        ref={audioRef}
        src={src}
        crossOrigin="anonymous"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration) setProgress((el.currentTime / el.duration) * 100);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setProgress(0);
          if (animRef.current) cancelAnimationFrame(animRef.current);
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        {canControl && (
          <button
            type="button"
            onClick={togglePlay}
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '50%',
              border: 'none',
              background: '#0ea5e9',
              color: '#fff',
              fontSize: '1.15rem',
              fontWeight: 900,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>
        )}

        <canvas
          ref={canvasRef}
          width={360}
          height={56}
          style={{ width: '100%', height: '56px', display: 'block' }}
        />
      </div>

      {/* Dezente Fortschrittsleiste unten */}
      <div style={{ height: '4px', width: '100%', borderRadius: '4px', background: 'rgba(148, 163, 184, 0.25)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${progress}%`, background: '#38bdf8', transition: 'width 0.1s linear' }} />
      </div>
    </div>
  );
}