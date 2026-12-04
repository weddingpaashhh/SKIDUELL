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
// 2. MINI-GAME: FLAPPY BIRD
// ==========================================
function FlappyBirdGame() {
  const canvasRef = useRef(null);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('skiduell_flappy_hs') || 0));
  const [gameState, setGameState] = useState('idle'); // 'idle' | 'playing' | 'gameover'

  const stateRef = useRef({
    birdY: 130,
    velocity: 0,
    pipes: [],
    frame: 0,
    score: 0,
    status: 'idle',
  });

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (s.status === 'idle') {
      s.status = 'playing';
      s.birdY = 130;
      s.velocity = -5.6;
      s.pipes = [];
      s.frame = 0;
      s.score = 0;
      setScore(0);
      setGameState('playing');
    } else if (s.status === 'playing') {
      s.velocity = -5.6;
    } else if (s.status === 'gameover') {
      s.status = 'playing';
      s.birdY = 130;
      s.velocity = -5.6;
      s.pipes = [];
      s.frame = 0;
      s.score = 0;
      setScore(0);
      setGameState('playing');
    }
  }, []);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w') {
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
    const W = 260;
    const H = 260;
    const BIRD_X = 60;
    const BIRD_R = 11;
    const PIPE_W = 38;
    const GAP = 88;

    let animId;
    const loop = () => {
      const s = stateRef.current;

      // Hintergrund
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, W, H);

      // Dezentes Raster
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
      for (let gx = 0; gx < W; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }

      if (s.status === 'playing') {
        s.frame += 1;
        s.velocity += 0.32;
        s.birdY += s.velocity;

        if (s.frame % 95 === 0) {
          const topH = 34 + Math.random() * (H - GAP - 78);
          s.pipes.push({ x: W, topH, passed: false });
        }

        for (let i = s.pipes.length - 1; i >= 0; i--) {
          const p = s.pipes[i];
          p.x -= 2.2;

          // Punkt zählen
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

          // Kollision prüfen
          const inX = BIRD_X + BIRD_R - 2 > p.x && BIRD_X - BIRD_R + 2 < p.x + PIPE_W;
          const hitTop = s.birdY - BIRD_R + 2 < p.topH;
          const hitBot = s.birdY + BIRD_R - 2 > p.topH + GAP;
          if (inX && (hitTop || hitBot)) {
            s.status = 'gameover';
            setGameState('gameover');
          }

          if (p.x + PIPE_W < 0) {
            s.pipes.splice(i, 1);
          }
        }

        if (s.birdY + BIRD_R > H || s.birdY - BIRD_R < 0) {
          s.status = 'gameover';
          setGameState('gameover');
        }
      } else if (s.status === 'idle') {
        s.birdY = 130 + Math.sin(Date.now() / 220) * 6;
      }

      // Röhren zeichnen
      s.pipes.forEach((p) => {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(p.x, 0, PIPE_W, p.topH);
        ctx.fillRect(p.x, p.topH + GAP, PIPE_W, H - (p.topH + GAP));

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x, 0, PIPE_W, p.topH);
        ctx.strokeRect(p.x, p.topH + GAP, PIPE_W, H - (p.topH + GAP));
      });

      // Vogel zeichnen
      ctx.beginPath();
      ctx.arc(BIRD_X, s.birdY, BIRD_R, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fef08a';
      ctx.stroke();

      // Auge
      ctx.beginPath();
      ctx.arc(BIRD_X + 4, s.birdY - 3, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#090d16';
      ctx.fill();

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
        style={{ position: 'relative', width: '260px', height: '260px', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(56, 189, 248, 0.28)', cursor: 'pointer' }}
        onPointerDown={(e) => {
          e.preventDefault();
          flap();
        }}
      >
        <canvas ref={canvasRef} width={260} height={260} style={{ display: 'block' }} />

        {gameState === 'idle' && (
          <div className="snake-overlay" style={{ background: 'rgba(2, 6, 23, 0.55)' }}>
            <div style={{ fontWeight: 800, color: '#f8fafc', fontSize: '0.95rem' }}>Tippen / Leertaste</div>
            <div style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>zum Starten</div>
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
  const [status, setStatus] = useState('playing'); // 'playing' | 'won' | 'lost'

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

      // Flood-Fill für 0er-Felder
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
            title="Flaggen-Modus für Touch"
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
// 4. MINI-GAME: MINI-SUDOKU (6x6 Schnellrunde)
// ==========================================
const SUDOKU_PUZZLES = [
  {
    puzzle: [
      0, 2, 0, 4, 0, 6,
      4, 0, 6, 0, 2, 0,
      0, 3, 0, 5, 0, 1,
      5, 0, 1, 0, 3, 0,
      0, 4, 0, 6, 0, 2,
      6, 0, 2, 0, 4, 0,
    ],
    solution: [
      1, 2, 3, 4, 5, 6,
      4, 5, 6, 1, 2, 3,
      2, 3, 4, 5, 6, 1,
      5, 6, 1, 2, 3, 4,
      3, 4, 5, 6, 1, 2,
      6, 1, 2, 3, 4, 5,
    ],
  },
  {
    puzzle: [
      2, 0, 4, 0, 6, 0,
      0, 6, 0, 2, 0, 4,
      3, 0, 5, 0, 1, 0,
      0, 1, 0, 3, 0, 5,
      4, 0, 6, 0, 2, 0,
      0, 2, 0, 4, 0, 6,
    ],
    solution: [
      2, 3, 4, 5, 6, 1,
      5, 6, 1, 2, 3, 4,
      3, 4, 5, 6, 1, 2,
      6, 1, 2, 3, 4, 5,
      4, 5, 6, 1, 2, 3,
      1, 2, 3, 4, 5, 6,
    ],
  },
];

function MiniSudokuGame() {
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const current = SUDOKU_PUZZLES[puzzleIdx];
  const [values, setValues] = useState(() => [...current.puzzle]);
  const [selectedIdx, setSelectedIdx] = useState(null);

  const nextPuzzle = () => {
    const next = (puzzleIdx + 1) % SUDOKU_PUZZLES.length;
    setPuzzleIdx(next);
    setValues([...SUDOKU_PUZZLES[next].puzzle]);
    setSelectedIdx(null);
  };

  const handleInputNumber = (num) => {
    if (selectedIdx === null) return;
    if (current.puzzle[selectedIdx] !== 0) return; // Vorgegebene Zahl nicht überschreiben
    setValues((prev) => {
      const copy = [...prev];
      copy[selectedIdx] = num;
      return copy;
    });
  };

  const isSolved = values.every((v, i) => v === current.solution[i]);

  return (
    <div className="lobby-snake-card">
      <div className="lobby-snake-header">
        <span>🔢 6×6 Mini-Sudoku</span>
        <button type="button" className="lobby-mini-btn" onClick={nextPuzzle}>
          🔄 Neu
        </button>
      </div>

      <div style={{ position: 'relative' }}>
        <div className="sudoku-grid">
          {values.map((val, idx) => {
            const isFixed = current.puzzle[idx] !== 0;
            const isWrong = !isFixed && val !== 0 && val !== current.solution[idx];
            const row = Math.floor(idx / 6);
            const col = idx % 6;
            const blockBorderRight = col === 2;
            const blockBorderBottom = row === 1 || row === 3;

            return (
              <button
                key={idx}
                type="button"
                className={`sudoku-cell ${isFixed ? 'fixed' : ''} ${selectedIdx === idx ? 'selected' : ''} ${isWrong ? 'wrong' : ''} ${blockBorderRight ? 'b-right' : ''} ${blockBorderBottom ? 'b-bottom' : ''}`}
                onClick={() => setSelectedIdx(idx)}
              >
                {val !== 0 ? val : ''}
              </button>
            );
          })}
        </div>

        {isSolved && (
          <div className="snake-overlay">
            <div style={{ fontWeight: 900, fontSize: '1.1rem', color: '#22c55e' }}>🎉 Gelöst!</div>
            <button type="button" className="btn-primary" style={{ padding: '7px 16px', fontSize: '0.85rem' }} onClick={nextPuzzle}>
              Nächstes Rätsel
            </button>
          </div>
        )}
      </div>

      <div className="sudoku-numpad">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <button key={n} type="button" className="sudoku-num-btn" onClick={() => handleInputNumber(n)}>
            {n}
          </button>
        ))}
        <button type="button" className="sudoku-num-btn" onClick={() => handleInputNumber(0)} title="Löschen">
          ⌫
        </button>
      </div>
    </div>
  );
}

// ==========================================
// HAUPTKOMPONENTE: LOBBY WAITING ROOM
// ==========================================
export default function LobbyWaitingRoom({ isTeamMode, myTeam, playerCount }) {
  const [selectedGame, setSelectedGame] = useState('snake'); // 'snake' | 'flappy' | 'minesweeper' | 'sudoku'

  const [trackIndex, setTrackIndex] = useState(() => Math.floor(Math.random() * LOBBY_TRACKS.length));
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [audioError, setAudioError] = useState(false);
  const audioRef = useRef(null);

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

  const currentTrack = LOBBY_TRACKS[trackIndex];

  return (
    <div className="lobby-waiting-wrapper">
      {/* Status-Banner */}
      <div className="lobby-status-pill">
        <span className="lobby-pulse-dot" />
        <span>
          {isTeamMode
            ? `Lobby bereit (Team ${myTeam}) · Warte auf Host-Start (${playerCount} Spieler)`
            : `Lobby bereit · Host bereitet das Board vor (${playerCount} Spieler)`}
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
                ? 'MP3 in public/music/ prüfen'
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

      {/* Spiele-Auswahl Tabs */}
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

      {/* Aktives Minigame */}
      {selectedGame === 'snake' && <SnakeGame />}
      {selectedGame === 'flappy' && <FlappyBirdGame />}
      {selectedGame === 'minesweeper' && <MinesweeperGame />}
      {selectedGame === 'sudoku' && <MiniSudokuGame />}
    </div>
  );
}