import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import LobbyWaitingRoom from './LobbyWaitingRoom';
import '../styles/LieGame.css';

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

export default function LieGamePlayer({
  room,
  setRoom,
  me,
  allPlayers,
  playerId,
  myCamStream,
  remoteStreams,
  isCamOn,
  toggleCamera,
}) {
  const navigate = useNavigate();
  const [lieInput, setLieInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [timeLeftStr, setTimeLeftStr] = useState('03:00');

  const lieState = room?.lie_state || {};
  const phase = lieState.phase || 'lobby';
  const submissions = lieState.submissions || {};
  const options = lieState.options || [];
  const votes = lieState.votes || {};
  const revealedIds = lieState.revealedIds || [];

  const currentRound = lieState.round || 1;
  const totalRounds = lieState.totalRounds || (Array.isArray(lieState.plannedQuestionIds) ? lieState.plannedQuestionIds.length : null);

  const mySubmission = submissions[playerId] || '';
  const myVote = votes[playerId] || '';

  useEffect(() => {
    setLieInput('');
  }, [lieState.round]);

  // Synchroner 3-Minuten-Countdown für die Spieler (exakt wie beim Host)
  useEffect(() => {
    if (phase !== 'writing' || !lieState.endsAt) {
      setTimeLeftStr('03:00');
      return;
    }
    const updateTimer = () => {
      const rem = Math.max(0, new Date(lieState.endsAt).getTime() - Date.now());
      const totalSecs = Math.ceil(rem / 1000);
      const mins = String(Math.floor(totalSecs / 60)).padStart(2, '0');
      const secs = String(totalSecs % 60).padStart(2, '0');
      setTimeLeftStr(`${mins}:${secs}`);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 250);
    return () => clearInterval(interval);
  }, [phase, lieState.endsAt]);

  async function handleSubmitLie(e) {
    e.preventDefault();
    const cleaned = lieInput.trim().toUpperCase();
    if (!cleaned || submitting) return;

    if (cleaned === (lieState.truthText || '').trim().toUpperCase()) {
      alert('Das ist tatsächlich die ECHTE Antwort! Denk dir bitte eine eigene Lüge aus 😉');
      return;
    }

    setSubmitting(true);

    const { data: freshRoom } = await supabase.from('rooms').select('lie_state').eq('id', room.id).single();
    const latestState = freshRoom?.lie_state || lieState;
    const updatedSubmissions = {
      ...(latestState.submissions || {}),
      [playerId]: cleaned,
    };

    const { data } = await supabase
      .from('rooms')
      .update({
        lie_state: {
          ...latestState,
          submissions: updatedSubmissions,
        },
      })
      .eq('id', room.id)
      .select()
      .single();

    if (data) setRoom(data);
    setSubmitting(false);
  }

  async function handleCastVote(optionId) {
    if (phase !== 'voting' || submitting) return;
    const targetOpt = options.find((o) => o.id === optionId);
    if (!targetOpt || targetOpt.authorId === playerId) return;

    setSubmitting(true);

    const { data: freshRoom } = await supabase.from('rooms').select('lie_state').eq('id', room.id).single();
    const latestState = freshRoom?.lie_state || lieState;
    const updatedVotes = {
      ...(latestState.votes || {}),
      [playerId]: optionId,
    };

    const { data } = await supabase
      .from('rooms')
      .update({
        lie_state: {
          ...latestState,
          votes: updatedVotes,
        },
      })
      .eq('id', room.id)
      .select()
      .single();

    if (data) setRoom(data);
    setSubmitting(false);
  }

  const submittedCount = allPlayers.filter((p) => Boolean(submissions[p.id])).length;
  const sortedRank = [...allPlayers].sort((a, b) => b.score - a.score).findIndex((p) => p.id === playerId) + 1;
  const hostCamStream = remoteStreams['host'];

  return (
    <div className="player-container">
      {/* Header */}
      <header className="player-header">
        <div className="player-identity">
          {me.avatar_url ? (
            <img src={me.avatar_url} alt="" className="player-avatar-img" />
          ) : (
            <div className="player-avatar-img" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#38bdf8' }}>
              {me.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div className="player-name">{me.name}</div>
            <div className="player-room-tag">Raum {room.code} · Platz #{sortedRank}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className={isCamOn ? 'btn-correct' : 'btn-secondary'}
            style={{ padding: '7px 11px', fontSize: '0.8rem' }}
            onClick={toggleCamera}
          >
            {isCamOn ? '📹 Cam AN' : '📷 Cam'}
          </button>
          <div className="player-score-badge">{me.score}</div>
        </div>
      </header>

      {room.status === 'finished' ? (
        <main className="buzzer-area" style={{ flex: 1 }}>
          <div className="buzzer-button buzzer-won">
            <span>Platz #{sortedRank}</span>
            <span className="buzzer-subtext">Endstand: {me.score} Punkte</span>
          </div>
        </main>
      ) : room.status === 'lobby' ? (
        <main className="player-lobby-stage">
          <LobbyWaitingRoom
            isTeamMode={false}
            myTeam={1}
            playerCount={allPlayers.length}
          />
        </main>
      ) : (
        <main className="lie-player-stage">
          {/* Top-Bereich mit Host-Cam (PC) & Frage */}
          <div className="lie-top-header player-view">
            <div className="lie-host-cam-box desktop-only-cam">
              {hostCamStream ? (
                <LiveCamVideo stream={hostCamStream} className="cam-bg-video mirrored" />
              ) : (
                <div className="cam-bg-fallback">HOST</div>
              )}
              <div className="cam-gradient-overlay" />
              <div className="lie-host-pill">HOST</div>
            </div>

            <div className="lie-question-banner">
              <div className="lie-round-tag">
                RUNDE {currentRound}{totalRounds ? ` / ${totalRounds}` : ''}
              </div>
              <div className="lie-prompt-heading">{lieState.promptText}</div>
            </div>

            <div className="lie-logo-box desktop-only-cam">
              <div className="lie-logo-badge">
                <span>🤥 WER LÜGT</span>
                <span>AM BESTEN? 🧐</span>
              </div>
            </div>
          </div>

          {/* PHASE 1: LÜGE EINGEBEN + TIMER & SPIELER-AVATARE */}
          {phase === 'writing' ? (
            <div className="lie-writing-card" style={{ width: '100%' }}>
              {/* Großer Timer wie auf der Host-Stage */}
              <div className="lie-big-timer">{timeLeftStr}</div>

              {/* Spieler-Avatare mit Status (farbig = eingereicht, grau = schreibt noch) */}
              <div className="lie-avatar-status-row">
                {allPlayers.map((p) => {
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

              <div style={{ color: '#94a3b8', fontSize: '0.84rem', fontWeight: 700 }}>
                Eingereicht: {submittedCount} / {allPlayers.length}
              </div>

              {/* Eingabefeld oder Bestätigung darunter */}
              {mySubmission ? (
                <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                  <strong style={{ color: '#22c55e', fontSize: '1rem' }}>✉️✅ Deine Lüge ist abgeschickt!</strong>
                  <div className="lie-submitted-preview">„{mySubmission}“</div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmitLie}
                  style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', maxWidth: '520px', marginTop: '6px' }}
                >
                  <input
                    className="lie-text-input"
                    placeholder="Schreibe eine glaubwürdige Lüge..."
                    value={lieInput}
                    onChange={(e) => setLieInput(e.target.value)}
                    maxLength={90}
                    required
                  />
                  <button type="submit" className="btn-correct" style={{ padding: '13px', fontSize: '0.98rem' }} disabled={submitting}>
                    Lüge abschicken ✉️
                  </button>
                </form>
              )}
            </div>
          ) : (
            /* PHASE 2 & 3: EINBLENDEN, ANONYMES VOTING & SCHRITTWEISES AUFDECKEN */
            <div className="lie-options-area">
              {phase === 'curating' && (
                <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem', fontWeight: 700, marginBottom: '8px' }}>
                  Host blendet die Antworten ein...
                </div>
              )}

              {phase === 'voting' && (
                <div style={{ textAlign: 'center', color: '#93c5fd', fontSize: '0.9rem', fontWeight: 700, marginBottom: '8px' }}>
                  {myVote ? '✔ Stimme abgegeben! Warte auf Auflösung...' : 'Tippe auf die Antwort, die du für DIE WAHRHEIT hältst:'}
                </div>
              )}

              {phase === 'reveal_votes' && (
                <div style={{ textAlign: 'center', color: '#facc15', fontSize: '0.92rem', fontWeight: 800, marginBottom: '8px' }}>
                  📊 Votes aufgedeckt! Host deckt gleich die Antworten auf...
                </div>
              )}

              {phase === 'reveal_authors' && (
                <div style={{ textAlign: 'center', color: '#4ade80', fontSize: '0.92rem', fontWeight: 800, marginBottom: '8px' }}>
                  👁️ Auflösung ({revealedIds.length} / {options.length} aufgedeckt)
                </div>
              )}

              <div className="lie-options-grid">
                {options.map((opt) => {
                  const isOwnLie = opt.authorId === playerId;
                  const isMyChoice = myVote === opt.id;
                  const isRevealed = revealedIds.includes(opt.id);
                  const author = allPlayers.find((p) => p.id === opt.authorId);
                  const voters = allPlayers.filter((p) => votes[p.id] === opt.id);
                  const showVoters = phase === 'reveal_votes' || phase === 'reveal_authors';

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={phase !== 'voting' || isOwnLie}
                      onClick={() => handleCastVote(opt.id)}
                      className={`lie-option-card player-btn ${isMyChoice ? 'my-vote' : ''} ${isOwnLie ? 'own-lie' : ''} ${isRevealed && opt.isTruth ? 'truth-revealed' : ''}`}
                      style={
                        isRevealed && !opt.isTruth
                          ? { borderColor: 'rgba(239, 68, 68, 0.7)', background: 'rgba(127, 29, 29, 0.28)' }
                          : undefined
                      }
                    >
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

                      <div className="lie-option-text-wrap" style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div className="lie-option-text">{opt.text}</div>
                        {isRevealed && (
                          <div
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 900,
                              letterSpacing: '0.04em',
                              color: opt.isTruth ? '#4ade80' : '#fca5a5',
                            }}
                          >
                            {opt.isTruth ? '✅ DIE WAHRHEIT' : `🤥 LÜGE VON ${(author?.name || 'UNBEKANNT').toUpperCase()}`}
                          </div>
                        )}
                      </div>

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
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </main>
      )}

      {/* Spieler-Cams unten */}
      <section className="player-scoreboard-strip">
        {allPlayers.map((p, idx) => {
          const colorSlot = (idx % 8) + 1;
          const camStream = p.id === playerId ? myCamStream : remoteStreams[p.id];
          const hasSubmitted = Boolean(submissions[p.id]);
          const hasVoted = Boolean(votes[p.id]);

          return (
            <div key={p.id} className={`player-mini-card cam-style team-border-${colorSlot}`}>
              {hasSubmitted && <div className="lie-cam-status-icon left">✉️</div>}
              {hasVoted && <div className="lie-cam-status-icon right">✔</div>}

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
              <div className={`player-mini-pill team-bg-${colorSlot}`}>
                {p.name}: {p.score}
              </div>
            </div>
          );
        })}
      </section>

      <footer className="player-footer-hint">
        {room.status === 'finished' ? (
          <button className="btn-secondary" onClick={() => navigate('/')}>Zurück zur Startseite</button>
        ) : (
          'Bildschirm während der Runde aktiv lassen'
        )}
      </footer>
    </div>
  );
}