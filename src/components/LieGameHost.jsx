import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { playSound } from '../utils/sound';
import '../styles/LieGame.css';

const WRITING_DURATION_MS = 180000; // 3 Minuten (02:59)

function LiveCamVideo({ stream, className = 'cam-bg-video' }) {
  const videoRef = useRef(null);
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);
  if (!stream) return null;
  return <video ref={videoRef} autoPlay playsInline muted className={className} />;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export default function LieGameHost({
  room,
  setRoom,
  players,
  setPlayers,
  profile,
  soundEnabled,
  hostStream,
  remoteStreams,
  isHostCamOn,
  toggleHostCam,
  kickPlayer,
  endGameAndSaveStats,
}) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('game'); // 'game' | 'editor'
  const [lieQuestions, setLieQuestions] = useState([]);
  const [newPrompt, setNewPrompt] = useState('');
  const [newTruth, setNewTruth] = useState('');
  const [timeLeftStr, setTimeLeftStr] = useState('03:00');

  const lieState = room?.lie_state || {};
  const phase = lieState.phase || 'lobby'; // 'writing' | 'voting' | 'reveal_votes' | 'reveal_authors'
  const submissions = lieState.submissions || {}; // { [playerId]: "LÜGE" }
  const options = lieState.options || []; // [{ id, text, authorId, isTruth }]
  const votes = lieState.votes || {}; // { [voterId]: optionId }
  const revealedIds = lieState.revealedIds || [];
  const pointsAwarded = Boolean(lieState.pointsAwarded);

  useEffect(() => {
    fetchLieQuestions();
  }, []);

  // 3-Minuten Countdown während der Schreibphase
  useEffect(() => {
    if (phase !== 'writing' || !lieState.endsAt) {
      setTimeLeftStr('03:00');
      return;
    }
    const interval = setInterval(() => {
      const rem = Math.max(0, new Date(lieState.endsAt).getTime() - Date.now());
      const totalSecs = Math.ceil(rem / 1000);
      const mins = String(Math.floor(totalSecs / 60)).padStart(2, '0');
      const secs = String(totalSecs % 60).padStart(2, '0');
      setTimeLeftStr(`${mins}:${secs}`);
    }, 250);
    return () => clearInterval(interval);
  }, [phase, lieState.endsAt]);

  async function fetchLieQuestions() {
    const { data } = await supabase.from('lie_questions').select('*').order('created_at', { ascending: false });
    setLieQuestions(data || []);
  }

  async function updateLieState(nextState, nextStatus = 'board') {
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: nextStatus,
        lie_state: nextState,
      })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler: ' + error.message);
      return;
    }
    if (data) setRoom(data);
  }

  // Neue Runde mit gewählter oder zufälliger Frage starten
  async function startRoundWithQuestion(qObj) {
    let targetQ = qObj;
    if (!targetQ) {
      const usedIds = lieState.usedQuestionIds || [];
      const unused = lieQuestions.filter((q) => !usedIds.includes(q.id));
      const pool = unused.length > 0 ? unused : lieQuestions;
      if (pool.length === 0) {
        alert('Bitte lege erst mindestens eine Frage im Fragen-Editor an!');
        setActiveTab('editor');
        return;
      }
      targetQ = pool[Math.floor(Math.random() * pool.length)];
    }

    const usedIds = [...new Set([...(lieState.usedQuestionIds || []), targetQ.id])];
    setActiveTab('game');

    await updateLieState(
      {
        round: (lieState.round || 0) + 1,
        phase: 'writing',
        questionId: targetQ.id,
        promptText: targetQ.prompt_text.toUpperCase(),
        truthText: targetQ.truth_text.toUpperCase(),
        endsAt: new Date(Date.now() + WRITING_DURATION_MS).toISOString(),
        submissions: {},
        options: [],
        votes: {},
        revealedIds: [],
        pointsAwarded: false,
        usedQuestionIds: usedIds,
      },
      'board'
    );
  }

  // Alle Lügen + Wahrheit mischen und Voting starten
  async function moveToVoting() {
    const rawOptions = [
      {
        id: 'truth',
        text: lieState.truthText,
        authorId: 'truth',
        isTruth: true,
      },
    ];

    Object.entries(submissions).forEach(([pId, text]) => {
      if (text && text.trim()) {
        rawOptions.push({
          id: `lie_${pId}`,
          text: text.trim().toUpperCase(),
          authorId: pId,
          isTruth: false,
        });
      }
    });

    const shuffled = shuffleArray(rawOptions);
    playSound('buzz', soundEnabled);

    await updateLieState({
      ...lieState,
      phase: 'voting',
      options: shuffled,
      votes: {},
      revealedIds: [],
      pointsAwarded: false,
    });
  }

  // Schritt 1 beim Auflösen: Zeigen, wer für welche Antwort gevotet hat
  async function showVotesStep() {
    playSound('tick', soundEnabled);
    await updateLieState({
      ...lieState,
      phase: 'reveal_votes',
    });
  }

  // Schritt 2 beim Auflösen: Einzelne Antwort anklicken -> Autor oder Wahrheit aufdecken
  async function revealSingleOption(optId) {
    if (phase !== 'reveal_votes' && phase !== 'reveal_authors') return;
    if (revealedIds.includes(optId)) return;

    const targetOpt = options.find((o) => o.id === optId);
    if (targetOpt?.isTruth) {
      playSound('correct', soundEnabled);
    } else {
      playSound('wrong', soundEnabled);
    }

    const nextRevealed = [...revealedIds, optId];
    const allRevealed = nextRevealed.length >= options.length;

    // Punkte berechnen, sobald die Wahrheit (oder alle Karten) aufgedeckt wurde
    let updatedPointsAwarded = pointsAwarded;
    if (!pointsAwarded && (targetOpt?.isTruth || allRevealed)) {
      updatedPointsAwarded = true;
      await calculateAndAwardRoundPoints();
    }

    await updateLieState({
      ...lieState,
      phase: 'reveal_authors',
      revealedIds: nextRevealed,
      pointsAwarded: updatedPointsAwarded,
    });
  }

  async function revealNextUnrevealed() {
    // Deckt erst die Lügen auf, auf die jemand reingefallen ist, und ganz zum Schluss die Wahrheit
    const unrevealedLies = options.filter((o) => !o.isTruth && !revealedIds.includes(o.id));
    const truthOpt = options.find((o) => o.isTruth && !revealedIds.includes(o.id));
    const nextTarget = unrevealedLies[0] || truthOpt;
    if (nextTarget) {
      await revealSingleOption(nextTarget.id);
    }
  }

  // Punktevergabe: +1 für Wahrheit erraten, +2 pro Spieler der eigene Lüge wählt
  async function calculateAndAwardRoundPoints() {
    const deltaMap = {};
    players.forEach((p) => {
      deltaMap[p.id] = 0;
    });

    Object.entries(votes).forEach(([voterId, chosenOptId]) => {
      const chosenOpt = options.find((o) => o.id === chosenOptId);
      if (!chosenOpt) return;

      if (chosenOpt.isTruth) {
        // +1 Punkt für richtige Antwort gewählt
        deltaMap[voterId] = (deltaMap[voterId] || 0) + 1;
      } else if (chosenOpt.authorId && chosenOpt.authorId !== voterId) {
        // +2 Punkte für den Erfinder der falschen Antwort
        deltaMap[chosenOpt.authorId] = (deltaMap[chosenOpt.authorId] || 0) + 2;
      }
    });

    setPlayers((prev) =>
      prev.map((p) => ({
        ...p,
        score: (p.score ?? 0) + (deltaMap[p.id] || 0),
      }))
    );

    for (const p of players) {
      const add = deltaMap[p.id] || 0;
      if (add !== 0) {
        await supabase
          .from('players')
          .update({ score: (p.score ?? 0) + add })
          .eq('id', p.id);
      }
    }
  }

  async function adjustPlayerScore(playerId, delta) {
    const target = players.find((p) => p.id === playerId);
    if (!target) return;
    const nextScore = (target.score ?? 0) + delta;
    setPlayers((prev) => prev.map((p) => (p.id === playerId ? { ...p, score: nextScore } : p)));
    await supabase.from('players').update({ score: nextScore }).eq('id', playerId);
  }

  async function handleAddLieQuestion(e) {
    e.preventDefault();
    if (!newPrompt.trim() || !newTruth.trim()) return;
    const { error } = await supabase.from('lie_questions').insert({
      prompt_text: newPrompt.trim().toUpperCase(),
      truth_text: newTruth.trim().toUpperCase(),
    });
    if (error) {
      alert('Fehler beim Speichern: ' + error.message);
      return;
    }
    setNewPrompt('');
    setNewTruth('');
    await fetchLieQuestions();
  }

  async function handleDeleteLieQuestion(id) {
    await supabase.from('lie_questions').delete().eq('id', id);
    await fetchLieQuestions();
  }

  const submittedCount = players.filter((p) => Boolean(submissions[p.id])).length;
  const votedCount = players.filter((p) => Boolean(votes[p.id])).length;
  const sortedLeaderboard = [...players].sort((a, b) => b.score - a.score);

  return (
    <div className="host-layout lie-host-layout">
      {/* Kompakte Steuerleiste für den Host */}
      <header className="host-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="btn-secondary" onClick={() => navigate('/')}>←</button>
          <div>
            Raumcode: <span className="host-code-badge">{room.code}</span>
          </div>
          <button
            className={isHostCamOn ? 'btn-correct' : 'btn-secondary'}
            style={{ padding: '7px 12px', fontSize: '0.85rem' }}
            onClick={toggleHostCam}
          >
            {isHostCamOn ? '📹 Host-Cam AN' : '📷 Host-Cam AUS'}
          </button>
        </div>

        <div className="host-controls">
          <button
            className={activeTab === 'game' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('game')}
          >
            Show-Stage
          </button>
          <button
            className={activeTab === 'editor' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('editor')}
          >
            Fragen-Pool ({lieQuestions.length})
          </button>
          {room.status !== 'lobby' && room.status !== 'finished' && (
            <button
              style={{ background: '#f59e0b', color: '#000', padding: '8px 14px' }}
              onClick={endGameAndSaveStats}
            >
              Siegerehrung
            </button>
          )}
        </div>
      </header>

      {/* FRAGEN-EDITOR TAB */}
      {activeTab === 'editor' ? (
        <div className="host-editor-container">
          <form className="editor-card" onSubmit={handleAddLieQuestion} style={{ maxWidth: '640px', margin: '0 auto 20px' }}>
            <h3>Neue „Wer lügt am besten?“-Frage anlegen</h3>
            <input
              placeholder="Begriff oder Frage (z. B. WAS IST FISSILITÄT?)"
              value={newPrompt}
              onChange={(e) => setNewPrompt(e.target.value)}
            />
            <input
              placeholder="Die echte Antwort (z. B. SPALTBARKEIT)"
              value={newTruth}
              onChange={(e) => setNewTruth(e.target.value)}
            />
            <button type="submit" style={{ background: '#22c55e', color: '#052e16', padding: '12px' }}>
              Frage speichern
            </button>
          </form>

          <div className="editor-categories-grid">
            {lieQuestions.map((q) => (
              <div key={q.id} className="editor-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ color: '#38bdf8' }}>{q.prompt_text}</strong>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="score-mini-btn"
                      onClick={() => startRoundWithQuestion(q)}
                    >
                      ▶ Spielen
                    </button>
                    <button
                      type="button"
                      className="btn-delete-small"
                      onClick={() => handleDeleteLieQuestion(q.id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div style={{ color: '#22c55e', fontSize: '0.85rem', marginTop: '6px' }}>
                  Wahrheit: {q.truth_text}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : room.status === 'finished' ? (
        /* SIEGEREHRUNG */
        <div className="host-lobby-box">
          <h1 style={{ color: '#facc15', fontSize: '2.4rem' }}>🏆 Siegerehrung – Wer lügt am besten?</h1>
          <div className="host-lobby-players" style={{ flexDirection: 'column', width: '100%', maxWidth: '460px' }}>
            {sortedLeaderboard.map((p, idx) => (
              <div
                key={p.id}
                className="lobby-player-chip"
                style={{
                  justifyContent: 'space-between',
                  borderColor: idx === 0 ? '#facc15' : '#334155',
                  padding: '14px 20px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span>{idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
                  {p.avatar_url && <img src={p.avatar_url} alt="" className="chip-avatar" />}
                  <span>{p.name}</span>
                </div>
                <strong style={{ color: '#22c55e' }}>{p.score} Pkt.</strong>
              </div>
            ))}
          </div>
          <div className="host-controls">
            <button className="btn-primary" onClick={() => startRoundWithQuestion(null)}>
              Neue Runde starten
            </button>
            <button className="btn-secondary" onClick={() => navigate('/')}>
              Zur Startseite
            </button>
          </div>
        </div>
      ) : room.status === 'lobby' ? (
        /* LOBBY VOR DEM START */
        <div className="host-lobby-box">
          <h2>🤥 Wer lügt am besten? – Code: <span style={{ color: '#38bdf8' }}>{room.code}</span></h2>
          <p style={{ color: '#94a3b8', fontSize: '0.92rem' }}>
            +1 Punkt für die richtige Antwort · +2 Punkte pro Mitspieler, der auf deine Lüge reinfällt!
          </p>

          <div className="host-lobby-players">
            {players.map((p, idx) => {
              const colorSlot = (idx % 8) + 1;
              return (
                <div key={p.id} className="lobby-player-card">
                  <div className="lobby-player-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {p.avatar_url ? (
                        <img src={p.avatar_url} alt="" className="chip-avatar" />
                      ) : (
                        <div className="chip-avatar" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#38bdf8' }}>
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span>{p.name}</span>
                      <span className={`cam-team-badge team-bg-${colorSlot}`} style={{ position: 'static' }}>
                        #{idx + 1}
                      </span>
                    </div>
                    <button onClick={() => kickPlayer(p.id)} className="btn-delete-small">✕</button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="host-controls">
            <button className="btn-secondary" onClick={() => setActiveTab('editor')}>
              Fragen bearbeiten ({lieQuestions.length})
            </button>
            <button className="btn-correct" onClick={() => startRoundWithQuestion(null)} disabled={players.length === 0}>
              Runde 1 starten ({players.length} Spieler)
            </button>
          </div>
        </div>
      ) : (
        /* AKTIVE SHOW-STAGE IM SCHMOBBIN-DESIGN */
        <div className="lie-stage-wrapper">
          {/* TOP-ROW: Host-Cam links | Frage in Blau-Rot-Karte Mitte | Logo rechts */}
          <div className="lie-top-header">
            <div className="lie-host-cam-box" onClick={toggleHostCam}>
              {hostStream ? (
                <LiveCamVideo stream={hostStream} className="cam-bg-video mirrored" />
              ) : profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="Host" className="cam-bg-avatar" />
              ) : (
                <div className="cam-bg-fallback">HOST</div>
              )}
              <div className="cam-gradient-overlay" />
              <div className="lie-host-pill">
                {profile?.username?.toUpperCase() || 'HOST'}
              </div>
            </div>

            <div className="lie-question-banner">
              <div className="lie-round-tag">RUNDE {lieState.round || 1}</div>
              <div className="lie-prompt-heading">{lieState.promptText}</div>
            </div>

            <div className="lie-logo-box">
              <div className="lie-logo-badge">
                <span>🤥 WER LÜGT</span>
                <span>AM BESTEN? 🧐</span>
              </div>
            </div>
          </div>

          {/* MITTELTEIL: ENTWEDER TIMER + AVATARE (WRITING) ODER 2-SPALTEN-ANTWORTEN (VOTING / REVEAL) */}
          {phase === 'writing' ? (
            <div className="lie-writing-card">
              <div className="lie-big-timer">{timeLeftStr}</div>

              <div className="lie-avatar-status-row">
                {players.map((p) => {
                  const hasSubmitted = Boolean(submissions[p.id]);
                  return (
                    <div key={p.id} className={`lie-status-avatar-item ${hasSubmitted ? 'ready' : 'waiting'}`}>
                      {p.avatar_url ? (
                        <img src={p.avatar_url} alt={p.name} className="lie-circle-avatar" />
                      ) : (
                        <div className="lie-circle-avatar fallback">
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span>{p.name.toUpperCase()}</span>
                    </div>
                  );
                })}
              </div>

              <div className="lie-host-action-bar">
                <span style={{ color: '#94a3b8', fontSize: '0.88rem' }}>
                  Eingereicht: {submittedCount} / {players.length}
                </span>
                <button className="btn-primary" onClick={moveToVoting}>
                  Antworten anzeigen & Voting starten →
                </button>
              </div>
            </div>
          ) : (
            <div className="lie-options-area">
              <div className="lie-options-grid">
                {options.map((opt) => {
                  const isRevealed = revealedIds.includes(opt.id);
                  const author = players.find((p) => p.id === opt.authorId);
                  const voters = players.filter((p) => votes[p.id] === opt.id);
                  const showVoters = phase === 'reveal_votes' || phase === 'reveal_authors';
                  const isClickable = phase === 'reveal_votes' || phase === 'reveal_authors';

                  return (
                    <div
                      key={opt.id}
                      className={`lie-option-card ${isRevealed && opt.isTruth ? 'truth-revealed' : ''} ${isClickable && !isRevealed ? 'clickable' : ''}`}
                      onClick={() => isClickable && revealSingleOption(opt.id)}
                      title={isClickable && !isRevealed ? 'Klicken zum Aufdecken' : ''}
                    >
                      {/* LINKS: Fragezeichen oder aufgedecktes Profilbild / Grüner Haken */}
                      <div className={`lie-left-slot ${isRevealed ? (opt.isTruth ? 'truth-slot' : 'author-slot') : ''}`}>
                        {!isRevealed ? (
                          <span>?</span>
                        ) : opt.isTruth ? (
                          <span>✔</span>
                        ) : author?.avatar_url ? (
                          <img src={author.avatar_url} alt={author.name} className="lie-slot-avatar" />
                        ) : (
                          <span>{(author?.name || '?').charAt(0).toUpperCase()}</span>
                        )}
                      </div>

                      {/* MITTE: Antworttext (+ kleiner Autorenname nach dem Aufdecken) */}
                      <div className="lie-option-text-wrap">
                        <div className="lie-option-text">{opt.text}</div>
                        {isRevealed && (
                          <div className="lie-option-subauthor">
                            {opt.isTruth ? '✔ DIE WAHRHEIT (+1 Pkt. für Rater)' : `Lüge von ${author?.name || 'Spieler'} (+2 Pkt. pro Vote)`}
                          </div>
                        )}
                      </div>

                      {/* RECHTS: Runde Profilbilder der Voter (erscheinen beim Reveal-Schritt) */}
                      {showVoters && voters.length > 0 && (
                        <div className="lie-voters-cluster">
                          {voters.map((v) =>
                            v.avatar_url ? (
                              <img key={v.id} src={v.avatar_url} alt={v.name} title={v.name} className="lie-voter-mini-avatar" />
                            ) : (
                              <div key={v.id} title={v.name} className="lie-voter-mini-avatar fallback">
                                {v.name.charAt(0).toUpperCase()}
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* HOST STEUERUNG UNTER DEN ANTWORTEN */}
              <div className="lie-host-action-bar">
                {phase === 'voting' && (
                  <>
                    <span style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
                      Abgestimmt: {votedCount} / {players.length} (anonym)
                    </span>
                    <button className="btn-primary" onClick={showVotesStep}>
                      Voting beenden & Votes zeigen →
                    </button>
                  </>
                )}

                {(phase === 'reveal_votes' || phase === 'reveal_authors') && (
                  <>
                    <span style={{ color: '#93c5fd', fontSize: '0.88rem' }}>
                      Klicke eine Antwort an oder drücke „Nächste aufdecken“ ({revealedIds.length}/{options.length})
                    </span>
                    {revealedIds.length < options.length ? (
                      <button className="btn-correct" onClick={revealNextUnrevealed}>
                        👁️ Nächste aufdecken
                      </button>
                    ) : (
                      <button className="btn-primary" onClick={() => startRoundWithQuestion(null)}>
                        Nächste Runde starten →
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* UNTEN: SPIELER-CAMS MIT BRIEF-ICON & BLAUEM VOTE-HAKEN */}
      <footer className="scoreboard-bar">
        {players.map((p, idx) => {
          const colorSlot = (idx % 8) + 1;
          const camStream = remoteStreams[p.id];
          const hasSubmitted = Boolean(submissions[p.id]);
          const hasVoted = Boolean(votes[p.id]);

          return (
            <div
              key={p.id}
              className={`player-score-card cam-style team-border-${colorSlot}`}
            >
              {/* Status-Icons oben links (Brief = Lüge geschrieben) & oben rechts (Haken = gevotet) */}
              {hasSubmitted && (
                <div className="lie-cam-status-icon left" title="Lüge eingereicht">
                  ✉️
                </div>
              )}
              {hasVoted && (
                <div className="lie-cam-status-icon right" title="Stimme abgegeben">
                  ✔
                </div>
              )}

              {camStream && (
                <LiveCamVideo stream={camStream} className="cam-bg-video mirrored desktop-only-cam" />
              )}

              {p.avatar_url ? (
                <img
                  src={p.avatar_url}
                  alt={p.name}
                  className={`cam-bg-avatar ${camStream ? 'hide-on-desktop-cam' : ''}`}
                />
              ) : (
                <div className={`cam-bg-fallback ${camStream ? 'hide-on-desktop-cam' : ''}`}>
                  {p.name.charAt(0).toUpperCase()}
                </div>
              )}

              <div className="cam-gradient-overlay" />

              <div className="cam-mini-controls" onClick={(e) => e.stopPropagation()}>
                <button className="score-mini-btn" onClick={() => adjustPlayerScore(p.id, -1)}>-1</button>
                <button className="score-mini-btn" onClick={() => adjustPlayerScore(p.id, 1)}>+1</button>
              </div>

              <div className={`cam-name-pill team-bg-${colorSlot}`}>
                {p.name}: {p.score}
              </div>
            </div>
          );
        })}
      </footer>
    </div>
  );
}