import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

function formatTime(secs) {
  if (!Number.isFinite(secs) || secs < 0) return '00:00';
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(Math.floor(secs % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

export default function AudioWaveformPlayer({ src, roomId, isHost = false }) {
  const audioRef = useRef(null);
  const canvasRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);
  const animRef = useRef(null);
  const channelRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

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

      const halfCount = 21;
      const totalBars = halfCount * 2;
      const gap = 4;
      const barWidth = (width - gap * (totalBars - 1)) / totalBars;
      const centerX = width / 2;
      const usableBins = Math.floor(bufferLength * 0.65);

      for (let i = 0; i < halfCount; i++) {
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
    if (!AudioCtx) return;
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

  function broadcastControl(action, time) {
    if (!isHost || !channelRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'audio_control',
      payload: { action, time },
    });
  }

  async function applyLocalPlay(atTime) {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      initAudioAnalyser();
      if (audioCtxRef.current?.state === 'suspended') {
        await audioCtxRef.current.resume();
      }
      if (typeof atTime === 'number' && Number.isFinite(atTime)) {
        audio.currentTime = atTime;
        setCurrentTime(atTime);
      }
      await audio.play();
      setAutoplayBlocked(false);
      setIsPlaying(true);
      if (animRef.current) cancelAnimationFrame(animRef.current);
      drawWaveform();
    } catch {
      // Mobile Browser (z. B. iOS Safari) blockieren Audio ohne vorherige User-Geste
      setAutoplayBlocked(true);
    }
  }

  function applyLocalPause(atTime) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    if (typeof atTime === 'number' && Number.isFinite(atTime)) {
      audio.currentTime = atTime;
      setCurrentTime(atTime);
    }
    setIsPlaying(false);
    if (animRef.current) cancelAnimationFrame(animRef.current);
  }

  // Host-Aktionen
  async function togglePlay() {
    if (!isHost || !audioRef.current) return;
    if (isPlaying) {
      const t = audioRef.current.currentTime || 0;
      applyLocalPause(t);
      broadcastControl('pause', t);
    } else {
      let t = audioRef.current.currentTime || 0;
      if (audioRef.current.duration && t >= audioRef.current.duration - 0.1) {
        t = 0;
      }
      await applyLocalPlay(t);
      broadcastControl('play', t);
    }
  }

  async function handleRestart() {
    if (!isHost || !audioRef.current) return;
    await applyLocalPlay(0);
    broadcastControl('restart', 0);
  }

  function handleSeek(e) {
    if (!isHost || !audioRef.current) return;
    const nextTime = Number(e.target.value);
    audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
    broadcastControl('seek', nextTime);
  }

  // Supabase Realtime Broadcast abonnieren
  useEffect(() => {
    if (!roomId) return;

    const channel = supabase
      .channel(`audio_sync_${roomId}`)
      .on('broadcast', { event: 'audio_control' }, ({ payload }) => {
        if (isHost) return; // Host steuert selbst
        const { action, time } = payload || {};
        if (action === 'play' || action === 'restart') {
          applyLocalPlay(time ?? 0);
        } else if (action === 'pause') {
          applyLocalPause(time);
        } else if (action === 'seek') {
          if (audioRef.current && typeof time === 'number') {
            audioRef.current.currentTime = time;
            setCurrentTime(time);
          }
        }
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomId, isHost]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAutoplayBlocked(false);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (audioRef.current) audioRef.current.pause();
    };
  }, [src]);

  // Ruhige, zentrierte Standard-Balken wenn pausiert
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

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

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
        preload="auto"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setIsPlaying(false);
          if (animRef.current) cancelAnimationFrame(animRef.current);
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
        {isHost && (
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
          style={{ width: '100%', height: '56px', display: 'block', margin: '0 auto' }}
        />
      </div>

      {/* Host: klickbarer Slider | Spieler: nur Anzeige */}
      {isHost ? (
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
            disabled={!duration}
            style={{ flex: 1, accentColor: '#38bdf8', cursor: 'pointer' }}
          />
          <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontVariantNumeric: 'tabular-nums', minWidth: '38px', textAlign: 'right' }}>
            {formatTime(duration)}
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ height: '4px', width: '100%', borderRadius: '4px', background: 'rgba(148, 163, 184, 0.25)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progressPct}%`, background: '#38bdf8', transition: 'width 0.1s linear' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#94a3b8' }}>
            <span>{isPlaying ? '🔊 Host spielt Audio ab...' : '⏸ Host steuert das Audio'}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
        </div>
      )}

      {/* Nur falls ein Handy-Browser Autoplay einmalig blockiert */}
      {!isHost && autoplayBlocked && (
        <button
          type="button"
          onClick={() => applyLocalPlay(currentTime)}
          style={{
            padding: '6px 12px',
            borderRadius: '8px',
            border: '1px solid #38bdf8',
            background: 'rgba(14, 165, 233, 0.2)',
            color: '#e0f2fe',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          🔊 Audio auf diesem Gerät freischalten
        </button>
      )}
    </div>
  );
}