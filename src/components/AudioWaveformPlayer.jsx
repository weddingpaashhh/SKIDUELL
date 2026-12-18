import { useEffect, useRef, useState } from 'react';

function formatTime(secs) {
  if (!Number.isFinite(secs) || secs < 0) return '00:00';
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(Math.floor(secs % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

export default function AudioWaveformPlayer({ src, canControl = true }) {
  const audioRef = useRef(null);
  const canvasRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);
  const animRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Zeichnet die Waveform symmetrisch von der MITTE aus nach links und rechts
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

      // Gerade Anzahl für saubere Symmetrie (21 links, 21 rechts)
      const halfCount = 21;
      const totalBars = halfCount * 2;
      const gap = 4;
      const barWidth = (width - gap * (totalBars - 1)) / totalBars;
      const centerX = width / 2;

      // Nutze nur die energiereichen unteren ~65% des Spektrums (da sitzen Stimme & Beat)
      const usableBins = Math.floor(bufferLength * 0.65);

      for (let i = 0; i < halfCount; i++) {
        // i=0 ist in der Mitte (kräftigster Bereich), nach außen hin feinere Höhen
        const binIndex = Math.min(usableBins - 1, Math.floor((i / halfCount) * usableBins));
        const val = dataArray[binIndex] || 0;
        const barHeight = Math.max(6, (val / 255) * (height - 8));
        const y = (height - barHeight) / 2;

        const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
        grad.addColorStop(0, '#38bdf8');
        grad.addColorStop(1, '#2563eb');
        ctx.fillStyle = grad;

        // Rechter Balken (von der Mitte nach rechts)
        const rightX = centerX + i * (barWidth + gap) + gap / 2;
        ctx.beginPath();
        ctx.roundRect(rightX, y, barWidth, barHeight, 4);
        ctx.fill();

        // Linker Balken (gespiegelt von der Mitte nach links)
        const leftX = centerX - (i + 1) * (barWidth + gap) + gap / 2;
        ctx.beginPath();
        ctx.roundRect(leftX, y, barWidth, barHeight, 4);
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
      // Falls Audio am Ende steht, automatisch von vorne starten
      if (audioRef.current.duration && audioRef.current.currentTime >= audioRef.current.duration - 0.1) {
        audioRef.current.currentTime = 0;
      }
      await audioRef.current.play();
      setIsPlaying(true);
      drawWaveform();
    }
  }

  async function handleRestart() {
    if (!audioRef.current) return;
    initAudioAnalyser();
    if (audioCtxRef.current?.state === 'suspended') {
      await audioCtxRef.current.resume();
    }
    audioRef.current.currentTime = 0;
    setCurrentTime(0);
    await audioRef.current.play();
    setIsPlaying(true);
    if (animRef.current) cancelAnimationFrame(animRef.current);
    drawWaveform();
  }

  function handleSeek(e) {
    if (!audioRef.current) return;
    const nextTime = Number(e.target.value);
    audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
  }

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (audioRef.current) audioRef.current.pause();
    };
  }, [src]);

  // Ruhige, symmetrische Standard-Balken wenn pausiert
  useEffect(() => {
    if (isPlaying) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    const halfCount = 21;
    const totalBars = halfCount * 2;
    const gap = 4;
    const barWidth = (width - gap * (totalBars - 1)) / totalBars;
    const centerX = width / 2;

    for (let i = 0; i < halfCount; i++) {
      // In der Mitte etwas höher, nach außen flacher
      const falloff = 1 - i / halfCount;
      const h = 6 + falloff * 22;
      const y = (height - h) / 2;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';

      ctx.beginPath();
      ctx.roundRect(centerX + i * (barWidth + gap) + gap / 2, y, barWidth, h, 4);
      ctx.fill();

      ctx.beginPath();
      ctx.roundRect(centerX - (i + 1) * (barWidth + gap) + gap / 2, y, barWidth, h, 4);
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
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setIsPlaying(false);
          if (animRef.current) cancelAnimationFrame(animRef.current);
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {canControl && (
          <>
            <button
              type="button"
              onClick={handleRestart}
              title="Von vorne abspielen"
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                background: 'rgba(30, 41, 59, 0.9)',
                color: '#e2e8f0',
                fontSize: '0.95rem',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              ⏮
            </button>
            <button
              type="button"
              onClick={togglePlay}
              title={isPlaying ? 'Pause' : 'Abspielen'}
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
          </>
        )}

        <canvas
          ref={canvasRef}
          width={360}
          height={56}
          style={{ width: '100%', height: '56px', display: 'block' }}
        />
      </div>

      {/* Klickbarer Slider zum Zurückspulen + Zeitanzeige */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontVariantNumeric: 'tabular-nums', minWidth: '38px' }}>
          {formatTime(currentTime)}
        </span>
        <input
          type="range"
          min="0"
          max={duration || 0}
          step="0.05"
          value={currentTime}
          onChange={handleSeek}
          disabled={!canControl || !duration}
          style={{ flex: 1, accentColor: '#38bdf8', cursor: 'pointer' }}
        />
        <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontVariantNumeric: 'tabular-nums', minWidth: '38px', textAlign: 'right' }}>
          {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}