import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { playSound } from '../utils/sound';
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
  soundEnabled,
  myCamStream,
  remoteStreams,
  isCamOn,
  toggleCamera,
}) {
  const navigate = useNavigate();
  const [lieInput, setLieInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const lieState = room?.lie_state || {};
  const phase = lieState.phase || 'lobby';
  const submissions = lieState.submissions || {};
  const options = lieState.options || [];
  const votes = lieState.votes || {};
  const revealedIds = lieState.revealedIds || [];

  const mySubmission = submissions[playerId] || '';
  const myVote = votes[playerId] || '';

  // Eingabefeld bei neuer Runde leeren
  useEffect(() => {
    setLieInput('');
  }, [lieState.round]);

  async function handleSubmitLie(e) {
    e.preventDefault();
    const cleaned = lieInput.trim().toUpperCase();
    if (!cleaned || submitting) return;

    // Schutz: Wenn jemand zufällig exakt die echte Lösung eintippt!
    if (cleaned === (lieState.truthText || '').trim().toUpperCase()) {
      alert('Das ist tatsächlich die ECHTE Antwort! Denk dir bitte eine eigene Lüge aus 😉');
      return;
    }

    setSubmitting(true);
    playSound('tick', soundEnabled);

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
    if (!targetOpt || targetOpt.authorId === playerId) return; // Eigene Lüge nicht wählbar

    setSubmitting(true);
    playSound('buzz', soundEnabled);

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
        /* Warte-Lobby mit Musikplayer & Arcade-Games */
        <main className="player-lobby-stage">
          <LobbyWaitingRoom
            isTeamMode={false}
            myTeam={1}
            playerCount={allPlayers.length}
          />
        </main>
      ) : (
        /* AKTIVE RUNDE */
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
              <div className="lie-round-tag">RUNDE {lieState.round || 1}</div>
              <div className="lie-prompt-heading">{lieState.promptText}</div>
            </div>

            <div className="lie-logo-box desktop-only-cam">
              <div className="lie-logo-badge">
                <span>🤥 WER LÜGT</span>
                <span>AM BESTEN? 🧐</span>
              </div>
            </div>
          </div>

          {/* PHASE 1: LÜGE EINGEBEN */}
          {phase === 'writing' ? (
            <div className="lie-player-input-card">
              {mySubmission ? (
                <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '2rem' }}>✉️✅</div>
                  <strong style={{ color: '#22c55e', fontSize: '1.1rem' }}>Deine Lüge ist abgeschickt!</strong>
                  <div className="lie-submitted-preview">„{mySubmission}“</div>
                  <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
                    Warte, bis alle anderen fertig sind...
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmitLie} style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
                  <label style={{ fontWeight: 800, color: '#f8fafc', fontSize: '1rem' }}>
                    Schreibe eine glaubwürdige Lüge:
                  </label>
                  <input
                    className="lie-text-input"
                    placeholder="Deine Antwort eingeben..."
                    value={lieInput}
                    onChange={(e) => setLieInput(e.target.value)}
                    maxLength={90}
                    required
                  />
                  <button type="submit" className="btn-correct" style={{ padding: '14px', fontSize: '1rem' }} disabled={submitting}>
                    Lüge abschicken ✉️
                  </button>
                </form>
              )}
            </div>
          ) : (
            /* PHASE 2 & 3: ANONYMES VOTING & SCHRITTWEISES AUFDECKEN */
            <div className="lie-options-area">
              {phase === 'voting' && (
                <div style={{ textAlign: 'center', color: '#93c5fd', fontSize: '0.88rem', fontWeight: 700, marginBottom: '6px' }}>
                  {myVote ? '✔ Stimme abgegeben! Warte auf Auflösung...' : 'Tippe auf die Antwort, die du für DIE WAHRHEIT hältst:'}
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

                      <div className="lie-option-text-wrap">
                        <div className="lie-option-text">{opt.text}</div>
                        {isOwnLie && phase === 'voting' && (
                          <div className="lie-option-subauthor">Deine eigene Lüge</div>
                        )}
                        {isRevealed && (
                          <div className="lie-option-subauthor">
                            {opt.isTruth ? '✔ DIE WAHRHEIT' : `Lüge von ${author?.name || 'Spieler'}`}
                          </div>
                        )}
                      </div>

                      {showVoters && voters.length > 0 && (
                        <div className="lie-voters-cluster">
                          {voters.map((v) =>
                            v.avatar_url ? (
                              <img key={v.id} src={v.avatar_url} alt={v.name} className="lie-voter-mini-avatar" />
                            ) : (
                              <div key={v.id} className="lie-voter-mini-avatar fallback">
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