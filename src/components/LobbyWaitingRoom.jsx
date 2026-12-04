import { useState, useEffect, useRef, useCallback } from 'react';

const LOBBY_TRACKS = [
  { title: 'Dionysos-Schloss Floss (1)', src: '/music/Dionysos-Schloss Floss (1).mp3' },
  { title: 'Dionysos-Schloss Floss', src: '/music/Dionysos-Schloss Floss.mp3' },
  { title: 'Eichel schmettert', src: '/music/Eichel schmettert.mp3' },
  { title: 'Kabellos Lotus', src: '/music/Kabellos Lotus.mp3' },
  { title: 'Kombüse Blutrausch', src: '/music/Kombüse Blutrausch (1).mp3' },
  { title: 'Mager Fresco vol.1', src: '/music/Mager Fresco vol.1 (1).mp3' },
  { title: 'Met Piraten', src: '/music/Met Piraten (1).mp3' },
  { title: 'Penisgelüst Plan', src: '/music/Penisgelüst Plan (1).mp3' },
  { title: 'Sahara Sharastand', src: '/music/Sahara Sharastand (2).mp3' },
  { title: 'Schamlippen Covidtest', src: '/music/Schamlippen Covidtest.mp3' },
  { title: 'Stalingrad-Fahrrad', src: '/music/Stalingrad-Fahrrad (1).mp3' },
  { title: 'Straßenrand Zelt', src: '/music/Straßenrand Zelt.mp3' },
  { title: 'Zwerg-Ritz Studie', src: '/music/Zwerg-Ritz Studie.mp3' },
];

const GRID_SIZE = 15;
const INITIAL_SNAKE = [
  { x: 7, y: 7 },
  { x: 6, y: 7 },
  { x: 5, y: 7 },
];

function getRandomFood(snake) {
  let pos;
  do {
    pos = {
      x: Math.floor(Math.random() * GRID_SIZE),
      y: Math.floor(Math.random() * GRID_SIZE),
    };
  } while (snake.some((s) => s.x === pos.x && s.y === pos.y));
  return pos;
}

export default function LobbyWaitingRoom({ isTeamMode, myTeam, playerCount }) {
  // --- MUSIK-PLAYER STATE ---
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [audioError, setAudioError] = useState(false);
  const audioRef = useRef(null);

  // --- MINI-SNAKE STATE ---
  const [snake, setSnake] = useState(INITIAL_SNAKE);
  const [food, setFood] = useState({ x: 11, y: 7 });
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('skiduell_snake_hs') || 0));
  const [gameOver, setGameOver] = useState(false);
  const [isPaused, setIsPaused] = useState(false);

  const dirRef = useRef({ x: 1, y: 0 });
  const nextDirRef = useRef({ x: 1, y: 0 });
  const touchStartRef = useRef(null);

  // Musik-Lautstärke synchronisieren
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  // Aufräumen, wenn Spiel startet (Komponente wird unmounted -> Musik stoppt automatisch)
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const togglePlay = async () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      try {
        setAudioError(false);
        await audioRef.current.play();
        setIsPlaying(true);
      } catch {
        setAudioError(true);
        setIsPlaying(false);
      }
    }
  };

  const switchTrack = (dir) => {
    setAudioError(false);
    const nextIdx = (trackIndex + dir + LOBBY_TRACKS.length) % LOBBY_TRACKS.length;
    setTrackIndex(nextIdx);
    setTimeout(async () => {
      if (audioRef.current && isPlaying) {
        try {
          await audioRef.current.play();
        } catch {
          setAudioError(true);
        }
      }
    }, 50);
  };

  // --- SNAKE LOGIK ---
  const resetSnake = useCallback(() => {
    setSnake(INITIAL_SNAKE);
    setFood({ x: 11, y: 7 });
    dirRef.current = { x: 1, y: 0 };
    nextDirRef.current = { x: 1, y: 0 };
    setScore(0);
    setGameOver(false);
    setIsPaused(false);
  }, []);

  const changeDirection = useCallback((nx, ny) => {
    const cur = dirRef.current;
    if (cur.x + nx === 0 && cur.y + ny === 0) return; // Keine 180°-Drehung in sich selbst
    nextDirRef.current = { x: nx, y: ny };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') changeDirection(0, -1);
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') changeDirection(0, 1);
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') changeDirection(-1, 0);
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') changeDirection(1, 0);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [changeDirection]);

  useEffect(() => {
    if (gameOver || isPaused) return;

    const tick = setInterval(() => {
      setSnake((prevSnake) => {
        dirRef.current = nextDirRef.current;
        const head = prevSnake[0];
        const newHead = {
          x: (head.x + dirRef.current.x + GRID_SIZE) % GRID_SIZE,
          y: (head.y + dirRef.current.y + GRID_SIZE) % GRID_SIZE,
        };

        // Selbst-Kollision prüfen
        if (prevSnake.some((seg) => seg.x === newHead.x && seg.y === newHead.y)) {
          setGameOver(true);
          return prevSnake;
        }

        const nextSnake = [newHead, ...prevSnake];
        if (newHead.x === food.x && newHead.y === food.y) {
          setScore((s) => {
            const updated = s + 10;
            if (updated > highScore) {
              setHighScore(updated);
              localStorage.setItem('skiduell_snake_hs', String(updated));
            }
            return updated;
          });
          setFood(getRandomFood(nextSnake));
        } else {
          nextSnake.pop();
        }
        return nextSnake;
      });
    }, 145);

    return () => clearInterval(tick);
  }, [food, gameOver, isPaused, highScore]);

  const handleTouchStart = (e) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e) => {
    if (!touchStartRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      changeDirection(dx > 0 ? 1 : -1, 0);
    } else {
      changeDirection(0, dy > 0 ? 1 : -1);
    }
    touchStartRef.current = null;
  };

  const currentTrack = LOBBY_TRACKS[trackIndex];

  return (
    <div className="lobby-waiting-wrapper">
      {/* Status-Banner */}
      <div className="lobby-status-pill">
        <span className="lobby-pulse-dot" />
        <span>
          {isTeamMode
            ? `Lobby bereit (Team ${myTeam}) · Warte auf Host-Start (${playerCount} Spieler)`
            : `Lobby bereit · Host stellt das Board zusammen (${playerCount} Spieler)`}
        </span>
      </div>

      {/* Dezenter KI-Song Music-Player */}
      <div className="lobby-music-bar">
        <audio
          ref={audioRef}
          src={currentTrack.src}
          onEnded={() => switchTrack(1)}
          onError={() => {
            setAudioError(true);
            setIsPlaying(false);
          }}
        />
        <div className="lobby-music-info">
          <span style={{ fontSize: '1rem' }}>🎵</span>
          <div style={{ overflow: 'hidden' }}>
            <div className="lobby-track-title">{currentTrack.title}</div>
            <div className="lobby-track-sub">
              {audioError
                ? 'MP3 in public/music/ hinterlegen'
                : isPlaying
                ? 'Läuft im Hintergrund...'
                : 'Lobby-Soundtrack pausiert'}
            </div>
          </div>
        </div>

        <div className="lobby-music-controls">
          <button type="button" className="lobby-mini-btn" onClick={() => switchTrack(-1)} title="Vorheriger Song">
            ⏮
          </button>
          <button type="button" className="lobby-play-btn" onClick={togglePlay}>
            {isPlaying ? '⏸' : '▶'}
          </button>
          <button type="button" className="lobby-mini-btn" onClick={() => switchTrack(1)} title="Nächster Song">
            ⏭
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="lobby-volume-slider"
            title="Lautstärke"
          />
        </div>
      </div>

      {/* Kompaktes, elegantes Snake-Minigame */}
      <div className="lobby-snake-card">
        <div className="lobby-snake-header">
          <span>🐍 Wartezeit-Snake</span>
          <div style={{ display: 'flex', gap: '12px', fontSize: '0.82rem' }}>
            <span>Punkte: <strong>{score}</strong></span>
            <span style={{ color: '#facc15' }}>Best: <strong>{highScore}</strong></span>
          </div>
        </div>

        <div
          className="lobby-snake-board"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, idx) => {
            const x = idx % GRID_SIZE;
            const y = Math.floor(idx / GRID_SIZE);
            const isHead = snake[0]?.x === x && snake[0]?.y === y;
            const isBody = !isHead && snake.some((s) => s.x === x && s.y === y);
            const isFood = food.x === x && food.y === y;

            return (
              <div
                key={idx}
                className={`snake-cell ${isHead ? 'snake-head' : isBody ? 'snake-body' : isFood ? 'snake-food' : ''}`}
              />
            );
          })}

          {gameOver && (
            <div className="snake-overlay">
              <div style={{ fontWeight: 900, fontSize: '1.1rem', color: '#f8fafc' }}>Game Over!</div>
              <div style={{ fontSize: '0.85rem', color: '#94a3b8' }}>Score: {score}</div>
              <button type="button" className="btn-primary" style={{ padding: '7px 16px', fontSize: '0.85rem' }} onClick={resetSnake}>
                Nochmal spielen
              </button>
            </div>
          )}
        </div>

        {/* Touch-Steuerkreuz für Smartphones */}
        <div className="snake-dpad">
          <button type="button" className="dpad-btn" onClick={() => changeDirection(0, -1)}>▲</button>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="dpad-btn" onClick={() => changeDirection(-1, 0)}>◀</button>
            <button type="button" className="dpad-btn" onClick={() => changeDirection(0, 1)}>▼</button>
            <button type="button" className="dpad-btn" onClick={() => changeDirection(1, 0)}>▶</button>
          </div>
        </div>
      </div>
    </div>
  );
}