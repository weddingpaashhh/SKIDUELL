import { useState, useEffect, useRef, useCallback } from 'react';
import '../styles/LobbyWaitingRoom.css';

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

function isTypingInField() {
  const tag = document.activeElement?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

// ==========================================
// GEMEINSAMER MUSIK-HOOK (läuft nahtlos weiter)
// ==========================================
export function useLobbyMusic() {
  const [trackIndex, setTrackIndex] = useState(() => Math.floor(Math.random() * LOBBY_TRACKS.length));
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [audioError, setAudioError] = useState(false);

  const audioRef = useRef(null);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const togglePlay = useCallback(async () => {
    if (!audioRef.current) return;
    if (isPlayingRef.current) {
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
  }, []);

  const switchTrack = useCallback((dir) => {
    setAudioError(false);
    setTrackIndex((prev) => (prev + dir + LOBBY_TRACKS.length) % LOBBY_TRACKS.length);
    setTimeout(async () => {
      if (audioRef.current && isPlayingRef.current) {
        try {
          await audioRef.current.play();
        } catch {
          setAudioError(true);
        }
      }
    }, 60);
  }, []);

  return {
    trackIndex,
    currentTrack: LOBBY_TRACKS[trackIndex],
    isPlaying,
    setIsPlaying,
    volume,
    setVolume,
    audioError,
    setAudioError,
    audioRef,
    togglePlay,
    switchTrack,
  };
}

// ==========================================
// 1. MINI-GAME: SNAKE
// ==========================================
const SNAKE_GRID = 15;
const INITIAL_SNAKE = [
  { x: 7, y: 7 },
  { x: 6, y: 7 },
  { x: 5, y: 7 },
];

function getRandomFood(snake) {
  let pos;
  do {
    pos = {
      x: Math.floor(Math.random() * SNAKE_GRID),
      y: Math.floor(Math.random() * SNAKE_GRID),
    };
  } while (snake.some((s) => s.x === pos.x && s.y === pos.y));
  return pos;
}

function SnakeGame() {
  const [snake, setSnake] = useState(INITIAL_SNAKE);
  const [food, setFood] = useState({ x: 11, y: 7 });
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('skiduell_snake_hs') || 0));
  const [gameOver, setGameOver] = useState(false);

  const dirRef = useRef({ x: 1, y: 0 });
  const nextDirRef = useRef({ x: 1, y: 0 });
  const touchStartRef = useRef(null);

  const resetSnake = useCallback(() => {
    setSnake(INITIAL_SNAKE);
    setFood({ x: 11, y: 7 });
    dirRef.current = { x: 1, y: 0 };
    nextDirRef.current = { x: 1, y: 0 };
    setScore(0);
    setGameOver(false);
  }, []);

  const changeDirection = useCallback((nx, ny) => {
    const cur = dirRef.current;
    if (cur.x + nx === 0 && cur.y + ny === 0) return;
    nextDirRef.current = { x: nx, y: ny };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isTypingInField()) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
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
    if (gameOver) return;
    const tick = setInterval(() => {
      setSnake((prevSnake) => {
        dirRef.current = nextDirRef.current;
        const head = prevSnake[0];
        const newHead = {
          x: (head.x + dirRef.current.x + SNAKE_GRID) % SNAKE_GRID,
          y: (head.y + dirRef.current.y + SNAKE_GRID) % SNAKE_GRID,
        };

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
  }, [food, gameOver, highScore]);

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

  return (
    <div className="lobby-snake-card">
      <div className="lobby-snake-header">
        <span>🐍 Snake</span>
        <div style={{ display: 'flex', gap: '12px', fontSize: '0.82rem' }}>
          <span>Punkte: <strong>{score}</strong></span>
          <span style={{ color: '#facc15' }}>Best: <strong>{highScore}</strong></span>
        </div>
      </div>

      <div className="lobby-snake-board" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
        {Array.from({ length: SNAKE_GRID * SNAKE_GRID }).map((_, idx) => {
          const x = idx % SNAKE_GRID;
          const y = Math.floor(idx / SNAKE_GRID);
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
              Nochmal
            </button>
          </div>
        )}
      </div>

      <div className="snake-dpad">
        <button type="button" className="dpad-btn" onClick={() => changeDirection(0, -1)}>▲</button>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="dpad-btn" onClick={() => changeDirection(-1, 0)}>◀</button>
          <button type="button" className="dpad-btn" onClick={() => changeDirection(0, 1)}>▼</button>
          <button type="button" className="dpad-btn" onClick={() => changeDirection(1, 0)}>▶</button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 2. MINI-GAME: FLAPPY BIRD (Delta-Time Physik)
// ==========================================
function FlappyBirdGame() {
  const canvasRef = useRef(null);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('skiduell_flappy_hs') || 0));
  const [gameState, setGameState] = useState('idle');

  const stateRef = useRef({
    birdY: 140,
    velocity: 0,
    pipes: [],
    spawnTimer: 0,
    score: 0,
    status: 'idle',
    deadAt: 0,
  });

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (s.status === 'gameover' && Date.now() - s.deadAt < 350) return;

    if (s.status === 'idle' || s.status === 'gameover') {
      s.status = 'playing';
      s.birdY = 140;
      s.velocity = -275;
      s.pipes = [];
      s.spawnTimer = 0.6;
      s.score = 0;
      setScore(0);
      setGameState('playing');
    } else if (s.status === 'playing') {
      s.velocity = -275;
    }
  }, []);

  useEffect(() => {
    const handleKey = (e) => {
      if (isTypingInField()) return;
      if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        flap();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [flap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = 280;
    const H = 280;
    const BIRD_X = 68;
    const BIRD_R = 11;
    const PIPE_W = 40;
    const GAP = 104;
    const GRAVITY = 760;
    const PIPE_SPEED = 118;

    let animId;
    let lastTime = performance.now();

    const loop = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const s = stateRef.current;

      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < W; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }

      if (s.status === 'playing') {
        s.velocity += GRAVITY * dt;
        s.birdY += s.velocity * dt;

        if (s.birdY - BIRD_R < 0) {
          s.birdY = BIRD_R;
          s.velocity = 0;
        }

        s.spawnTimer += dt;
        if (s.spawnTimer >= 1.65) {
          s.spawnTimer = 0;
          const topH = 34 + Math.random() * (H - GAP - 76);
          s.pipes.push({ x: W, topH, passed: false });
        }

        for (let i = s.pipes.length - 1; i >= 0; i--) {
          const p = s.pipes[i];
          p.x -= PIPE_SPEED * dt;

          if (!p.passed && p.x + PIPE_W < BIRD_X) {
            p.passed = true;
            s.score += 1;
            setScore(s.score);
            const curBest = Number(localStorage.getItem('skiduell_flappy_hs') || 0);
            if (s.score > curBest) {
              localStorage.setItem('skiduell_flappy_hs', String(s.score));
              setHighScore(s.score);
            }
          }

          const inX = BIRD_X + BIRD_R - 3 > p.x && BIRD_X - BIRD_R + 3 < p.x + PIPE_W;
          const hitTop = s.birdY - BIRD_R + 3 < p.topH;
          const hitBot = s.birdY + BIRD_R - 3 > p.topH + GAP;
          if (inX && (hitTop || hitBot)) {
            s.status = 'gameover';
            s.deadAt = Date.now();
            setGameState('gameover');
          }

          if (p.x + PIPE_W < 0) {
            s.pipes.splice(i, 1);
          }
        }

        if (s.birdY + BIRD_R > H) {
          s.status = 'gameover';
          s.deadAt = Date.now();
          setGameState('gameover');
        }
      } else if (s.status === 'idle') {
        s.birdY = 140 + Math.sin(now / 220) * 6;
      }

      s.pipes.forEach((p) => {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(p.x, 0, PIPE_W, p.topH);
        ctx.fillRect(p.x, p.topH + GAP, PIPE_W, H - (p.topH + GAP));

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x, 0, PIPE_W, p.topH);
        ctx.strokeRect(p.x, p.topH + GAP, PIPE_W, H - (p.topH + GAP));
      });

      ctx.save();
      ctx.translate(BIRD_X, s.birdY);
      const angle = s.status === 'playing' ? Math.max(-0.45, Math.min(0.65, s.velocity / 450)) : 0;
      ctx.rotate(angle);

      ctx.beginPath();
      ctx.arc(0, 0, BIRD_R, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fef08a';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(4, -3, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#090d16';
      ctx.fill();
      ctx.restore();

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, []);

  return (
    <div className="lobby-snake-card">
      <div className="lobby-snake-header">
        <span>🐦 Flappy Bird</span>
        <div style={{ display: 'flex', gap: '12px', fontSize: '0.82rem' }}>
          <span>Punkte: <strong>{score}</strong></span>
          <span style={{ color: '#facc15' }}>Best: <strong>{highScore}</strong></span>
        </div>
      </div>

      <div
        style={{
          position: 'relative',
          width: '280px',
          height: '280px',
          borderRadius: '10px',
          overflow: 'hidden',
          border: '1px solid rgba(56, 189, 248, 0.28)',
          cursor: 'pointer',
          touchAction: 'manipulation',
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          flap();
        }}
      >
        <canvas ref={canvasRef} width={280} height={280} style={{ display: 'block' }} />

        {gameState === 'idle' && (
          <div className="snake-overlay" style={{ background: 'rgba(2, 6, 23, 0.55)' }}>
            <div style={{ fontWeight: 800, color: '#f8fafc', fontSize: '0.95rem' }}>Klicken / Leertaste</div>
            <div style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>zum Abheben</div>
          </div>
        )}

        {gameState === 'gameover' && (
          <div className="snake-overlay">
            <div style={{ fontWeight: 900, fontSize: '1.1rem', color: '#f8fafc' }}>Abgestürzt!</div>
            <div style={{ fontSize: '0.85rem', color: '#94a3b8' }}>Score: {score}</div>
            <button type="button" className="btn-primary" style={{ padding: '7px 16px', fontSize: '0.85rem' }}>
              Nochmal
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ==========================================
// 3. MINI-GAME: MINESWEEPER (8x8, 10 Minen)
// ==========================================
const MS_SIZE = 8;
const MS_MINES = 10;

function createMinesweeperBoard() {
  const total = MS_SIZE * MS_SIZE;
  const board = Array.from({ length: total }, () => ({
    isMine: false,
    revealed: false,
    flagged: false,
    count: 0,
  }));

  let placed = 0;
  while (placed < MS_MINES) {
    const idx = Math.floor(Math.random() * total);
    if (!board[idx].isMine) {
      board[idx].isMine = true;
      placed++;
    }
  }

  for (let i = 0; i < total; i++) {
    if (board[i].isMine) continue;
    const r = Math.floor(i / MS_SIZE);
    const c = i % MS_SIZE;
    let count = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < MS_SIZE && nc >= 0 && nc < MS_SIZE) {
          if (board[nr * MS_SIZE + nc].isMine) count++;
        }
      }
    }
    board[i].count = count;
  }
  return board;
}

function MinesweeperGame() {
  const [board, setBoard] = useState(createMinesweeperBoard);
  const [flagMode, setFlagMode] = useState(false);
  const [status, setStatus] = useState('playing');

  const reset = () => {
    setBoard(createMinesweeperBoard());
    setStatus('playing');
  };

  const toggleFlag = (idx) => {
    if (status !== 'playing') return;
    setBoard((prev) => {
      const next = prev.map((cell) => ({ ...cell }));
      if (!next[idx].revealed) {
        next[idx].flagged = !next[idx].flagged;
      }
      return next;
    });
  };

  const revealCell = (idx) => {
    if (status !== 'playing') return;
    if (flagMode) {
      toggleFlag(idx);
      return;
    }

    setBoard((prev) => {
      const next = prev.map((cell) => ({ ...cell }));
      const cell = next[idx];
      if (cell.revealed || cell.flagged) return prev;

      if (cell.isMine) {
        next.forEach((c) => {
          if (c.isMine) c.revealed = true;
        });
        setStatus('lost');
        return next;
      }

      const stack = [idx];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (next[cur].revealed || next[cur].flagged) continue;
        next[cur].revealed = true;
        if (next[cur].count === 0) {
          const r = Math.floor(cur / MS_SIZE);
          const c = cur % MS_SIZE;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < MS_SIZE && nc >= 0 && nc < MS_SIZE) {
                const nIdx = nr * MS_SIZE + nc;
                if (!next[nIdx].revealed && !next[nIdx].isMine) {
                  stack.push(nIdx);
                }
              }
            }
          }
        }
      }

      const unrevealedSafe = next.filter((c) => !c.isMine && !c.revealed).length;
      if (unrevealedSafe === 0) {
        setStatus('won');
      }
      return next;
    });
  };

  const flagsLeft = MS_MINES - board.filter((c) => c.flagged).length;

  return (
    <div className="lobby-snake-card">
      <div className="lobby-snake-header">
        <span>💣 Minesweeper</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.8rem' }}>🚩 {flagsLeft}</span>
          <button
            type="button"
            className={flagMode ? 'lobby-play-btn' : 'lobby-mini-btn'}
            onClick={() => setFlagMode((f) => !f)}
          >
            {flagMode ? '🚩 Flagge AN' : '⛏️ Aufdecken'}
          </button>
        </div>
      </div>

      <div style={{ position: 'relative' }}>
        <div className="ms-grid">
          {board.map((cell, idx) => (
            <button
              key={idx}
              type="button"
              className={`ms-cell ${cell.revealed ? 'revealed' : ''} ${cell.revealed && cell.isMine ? 'mine' : ''}`}
              onClick={() => revealCell(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                toggleFlag(idx);
              }}
            >
              {cell.revealed
                ? cell.isMine
                  ? '💣'
                  : cell.count > 0
                  ? cell.count
                  : ''
                : cell.flagged
                ? '🚩'
                : ''}
            </button>
          ))}
        </div>

        {status !== 'playing' && (
          <div className="snake-overlay">
            <div style={{ fontWeight: 900, fontSize: '1.1rem', color: status === 'won' ? '#22c55e' : '#ef4444' }}>
              {status === 'won' ? '🎉 Gewonnen!' : '💥 Bumm!'}
            </div>
            <button type="button" className="btn-primary" style={{ padding: '7px 16px', fontSize: '0.85rem' }} onClick={reset}>
              Neues Feld
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ==========================================
// 4. GROSSES 9x9 SUDOKU MIT ZUFALLS-GENERATOR
// ==========================================
const BASE_9X9_SOLUTION = [
  [5, 3, 4, 6, 7, 8, 9, 1, 2],
  [6, 7, 2, 1, 9, 5, 3, 4, 8],
  [1, 9, 8, 3, 4, 2, 5, 6, 7],
  [8, 5, 9, 7, 6, 1, 4, 2, 3],
  [4, 2, 6, 8, 5, 3, 7, 9, 1],
  [7, 1, 3, 9, 2, 4, 8, 5, 6],
  [9, 6, 1, 5, 3, 7, 2, 8, 4],
  [2, 8, 7, 4, 1, 9, 6, 3, 5],
  [3, 4, 5, 2, 8, 6, 1, 7, 9],
];

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateSudoku9x9(emptyCount = 46) {
  const digits = shuffleArray([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  let grid = BASE_9X9_SOLUTION.map((row) => row.map((val) => digits[val - 1]));

  const rowOrder = [
    ...shuffleArray([0, 1, 2]),
    ...shuffleArray([3, 4, 5]),
    ...shuffleArray([6, 7, 8]),
  ];
  grid = rowOrder.map((r) => grid[r]);

  const colOrder = [
    ...shuffleArray([0, 1, 2]),
    ...shuffleArray([3, 4, 5]),
    ...shuffleArray([6, 7, 8]),
  ];
  grid = grid.map((row) => colOrder.map((c) => row[c]));

  const solution = grid.flat();
  const puzzle = [...solution];

  const indicesToClear = shuffleArray(Array.from({ length: 81 }, (_, i) => i)).slice(0, emptyCount);
  indicesToClear.forEach((idx) => {
    puzzle[idx] = 0;
  });

  return { puzzle, solution };
}

function Sudoku9x9Game() {
  const [difficulty, setDifficulty] = useState(46);
  const [boardData, setBoardData] = useState(() => generateSudoku9x9(46));
  const [values, setValues] = useState(() => [...boardData.puzzle]);
  const [selectedIdx, setSelectedIdx] = useState(null);

  const startNewGame = useCallback((diff = difficulty) => {
    const fresh = generateSudoku9x9(diff);
    setBoardData(fresh);
    setValues([...fresh.puzzle]);
    setSelectedIdx(null);
  }, [difficulty]);

  const handleInputNumber = useCallback((num) => {
    if (selectedIdx === null) return;
    if (boardData.puzzle[selectedIdx] !== 0) return;
    setValues((prev) => {
      const copy = [...prev];
      copy[selectedIdx] = num;
      return copy;
    });
  }, [selectedIdx, boardData.puzzle]);

  useEffect(() => {
    const onKey = (e) => {
      if (isTypingInField()) return;
      if (e.key >= '1' && e.key <= '9') {
        handleInputNumber(Number(e.key));
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        handleInputNumber(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleInputNumber]);

  const isSolved = values.every((v, i) => v === boardData.solution[i]);
  const selectedVal = selectedIdx !== null ? values[selectedIdx] : 0;

  return (
    <div className="lobby-snake-card sudoku-wide-card">
      <div className="lobby-snake-header">
        <span>🔢 9×9 Sudoku</span>
        <div style={{ display: 'flex', gap: '4px' }}>
          {[
            { label: 'Leicht', empty: 40 },
            { label: 'Mittel', empty: 46 },
            { label: 'Schwer', empty: 53 },
          ].map((lvl) => (
            <button
              key={lvl.label}
              type="button"
              className={difficulty === lvl.empty ? 'lobby-play-btn' : 'lobby-mini-btn'}
              style={{ fontSize: '0.72rem', padding: '3px 7px' }}
              onClick={() => {
                setDifficulty(lvl.empty);
                startNewGame(lvl.empty);
              }}
            >
              {lvl.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ position: 'relative' }}>
        <div className="sudoku9-grid">
          {values.map((val, idx) => {
            const isFixed = boardData.puzzle[idx] !== 0;
            const isWrong = !isFixed && val !== 0 && val !== boardData.solution[idx];
            const isSameNumber = selectedVal !== 0 && val === selectedVal;
            const row = Math.floor(idx / 9);
            const col = idx % 9;
            const blockRight = col === 2 || col === 5;
            const blockBottom = row === 2 || row === 5;

            return (
              <button
                key={idx}
                type="button"
                className={`sudoku9-cell ${isFixed ? 'fixed' : ''} ${selectedIdx === idx ? 'selected' : ''} ${isSameNumber && selectedIdx !== idx ? 'same-num' : ''} ${isWrong ? 'wrong' : ''} ${blockRight ? 'b-right' : ''} ${blockBottom ? 'b-bottom' : ''}`}
                onClick={() => setSelectedIdx(idx)}
              >
                {val !== 0 ? val : ''}
              </button>
            );
          })}
        </div>

        {isSolved && (
          <div className="snake-overlay">
            <div style={{ fontWeight: 900, fontSize: '1.15rem', color: '#22c55e' }}>🎉 Sudoku gelöst!</div>
            <button type="button" className="btn-primary" style={{ padding: '7px 16px', fontSize: '0.85rem' }} onClick={() => startNewGame(difficulty)}>
              Neues Sudoku
            </button>
          </div>
        )}
      </div>

      <div className="sudoku9-numpad">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <button key={n} type="button" className="sudoku9-num-btn" onClick={() => handleInputNumber(n)}>
            {n}
          </button>
        ))}
        <button type="button" className="sudoku9-num-btn" onClick={() => handleInputNumber(0)} title="Feld leeren">
          ⌫
        </button>
      </div>
    </div>
  );
}

// ==========================================
// WIEDERVERWENDBARE MUSIK-LEISTE & GAMES-PANEL
// ==========================================
function MusicPlayerBar({ music }) {
  return (
    <div className="lobby-music-bar">
      <div className="lobby-music-info">
        <span style={{ fontSize: '1rem' }}>🎵</span>
        <div style={{ overflow: 'hidden' }}>
          <div className="lobby-track-title">{music.currentTrack.title}</div>
          <div className="lobby-track-sub">
            {music.audioError
              ? 'MP3 in public/music/ prüfen'
              : music.isPlaying
              ? 'Läuft im Hintergrund...'
              : 'Soundtrack pausiert'}
          </div>
        </div>
      </div>

      <div className="lobby-music-controls">
        <button type="button" className="lobby-mini-btn" onClick={() => music.switchTrack(-1)} title="Vorheriger Song">
          ⏮
        </button>
        <button type="button" className="lobby-play-btn" onClick={music.togglePlay}>
          {music.isPlaying ? '⏸' : '▶'}
        </button>
        <button type="button" className="lobby-mini-btn" onClick={() => music.switchTrack(1)} title="Nächster Song">
          ⏭
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={music.volume}
          onChange={(e) => music.setVolume(Number(e.target.value))}
          className="lobby-volume-slider"
          title="Lautstärke"
        />
      </div>
    </div>
  );
}

function MiniGamesPanel() {
  const [selectedGame, setSelectedGame] = useState('snake');

  return (
    <>
      <div className="lobby-game-tabs">
        <button
          type="button"
          className={`lobby-tab-btn ${selectedGame === 'snake' ? 'active' : ''}`}
          onClick={() => setSelectedGame('snake')}
        >
          🐍 Snake
        </button>
        <button
          type="button"
          className={`lobby-tab-btn ${selectedGame === 'flappy' ? 'active' : ''}`}
          onClick={() => setSelectedGame('flappy')}
        >
          🐦 Flappy
        </button>
        <button
          type="button"
          className={`lobby-tab-btn ${selectedGame === 'minesweeper' ? 'active' : ''}`}
          onClick={() => setSelectedGame('minesweeper')}
        >
          💣 Mines
        </button>
        <button
          type="button"
          className={`lobby-tab-btn ${selectedGame === 'sudoku' ? 'active' : ''}`}
          onClick={() => setSelectedGame('sudoku')}
        >
          🔢 Sudoku
        </button>
      </div>

      {selectedGame === 'snake' && <SnakeGame />}
      {selectedGame === 'flappy' && <FlappyBirdGame />}
      {selectedGame === 'minesweeper' && <MinesweeperGame />}
      {selectedGame === 'sudoku' && <Sudoku9x9Game />}
    </>
  );
}

// ==========================================
// SCHWEBENDER PUNKT + POP-UP (FÜR HOST & PLAYER INGAME)
// ==========================================
export function ArcadeMusicDock({ music: externalMusic, hideTrigger = false }) {
  const internalMusic = useLobbyMusic();
  const music = externalMusic || internalMusic;
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  return (
    <>
      {/* Einziges <audio>-Element: bleibt dauerhaft gemountet, damit Musik beim Schließen & Spielstart weiterläuft */}
      <audio
        ref={music.audioRef}
        src={music.currentTrack.src}
        onEnded={() => music.switchTrack(1)}
        onError={() => {
          music.setAudioError(true);
          music.setIsPlaying(false);
        }}
      />

      {/* Schwebender Punkt unten rechts */}
      {!hideTrigger && (
        <div className="arcade-fab-group">
          {music.isPlaying && !isOpen && (
            <button
              type="button"
              className="arcade-fab-quick-pause"
              onClick={music.togglePlay}
              title={`Pausieren: ${music.currentTrack.title}`}
            >
              ⏸
            </button>
          )}
          <button
            type="button"
            className={`arcade-fab-dot ${music.isPlaying ? 'playing' : ''} ${isOpen ? 'open' : ''}`}
            onClick={() => setIsOpen((prev) => !prev)}
            title="Mini-Games & Musik öffnen"
          >
            {isOpen ? '✕' : music.isPlaying ? '🎵' : '🎮'}
          </button>
        </div>
      )}

      {/* Pop-up Overlay mit Musik & Games */}
      {isOpen && (
        <div className="arcade-modal-overlay" onClick={() => setIsOpen(false)}>
          <div className="arcade-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="arcade-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '1.15rem' }}>🎮</span>
                <strong>Arcade & Musik</strong>
              </div>
              <button
                type="button"
                className="arcade-modal-close"
                onClick={() => setIsOpen(false)}
                title="Schließen (Musik läuft weiter)"
              >
                ✕
              </button>
            </div>

            <MusicPlayerBar music={music} />
            <MiniGamesPanel />
          </div>
        </div>
      )}
    </>
  );
}

// ==========================================
// LOBBY WAITING ROOM (INLINE FÜR SPIELER IN DER LOBBY)
// ==========================================
export default function LobbyWaitingRoom({ isTeamMode, myTeam, playerCount, music: externalMusic }) {
  const internalMusic = useLobbyMusic();
  const music = externalMusic || internalMusic;

  return (
    <div className="lobby-waiting-wrapper">
      {!externalMusic && (
        <audio
          ref={music.audioRef}
          src={music.currentTrack.src}
          onEnded={() => music.switchTrack(1)}
          onError={() => {
            music.setAudioError(true);
            music.setIsPlaying(false);
          }}
        />
      )}

      <div className="lobby-status-pill">
        <span className="lobby-pulse-dot" />
        <span>
          {isTeamMode
            ? `Lobby bereit (Team ${myTeam}) · Warte auf Host-Start (${playerCount} Spieler)`
            : `Lobby bereit · Host bereitet das Board vor (${playerCount} Spieler)`}
        </span>
      </div>

      <MusicPlayerBar music={music} />
      <MiniGamesPanel />
    </div>
  );
}