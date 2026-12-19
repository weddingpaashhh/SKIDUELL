import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { playSound } from '../utils/sound';
import { useRoomWebRTC } from '../hooks/useRoomWebRTC';
import LieGamePlayer from '../components/LieGamePlayer';
import AudioWaveformPlayer from '../components/AudioWaveformPlayer';
import LobbyWaitingRoom, { ArcadeMusicDock, useLobbyMusic } from '../components/LobbyWaitingRoom';
import '../styles/PlayerPage.css';

const PRIMARY_DURATION_MS = 30000;
const STEAL_DURATION_MS = 10000;
const BASE_TIERS = [100, 200, 300, 500];
const lobbyMusic = useLobbyMusic();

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

export default function PlayerPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const soundEnabled = profile?.sound_enabled ?? true;

  const [room, setRoom] = useState(null);
  const [me, setMe] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [questions, setQuestions] = useState([]);

  const [zoomedImageUrl, setZoomedImageUrl] = useState(null);
  const [timerProgress, setTimerProgress] = useState(100);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [buzzing, setBuzzing] = useState(false);

  const playerId = localStorage.getItem(`skiduell_player_${code}`);

  // WebRTC Kameras (eigene playerId)
  const { localStream: myCamStream, remoteStreams, isCamOn, toggleCamera } = useRoomWebRTC(
    room?.id,
    playerId,
    Boolean(room?.id && playerId)
  );

  useEffect(() => {
    if (!playerId) {
      navigate('/');
      return;
    }
    loadInitialData();

    const syncInterval = setInterval(async () => {
      const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
      if (roomData) {
        setRoom(roomData);
        refreshPlayers(roomData.id);
      }
    }, 1000);

    return () => clearInterval(syncInterval);
  }, [code, playerId]);

  useEffect(() => {
    if (!room?.id) return;

    const channel = supabase
      .channel(`player_room_${room.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, (payload) => {
        setRoom(payload.new);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${room.id}` }, () => {
        refreshPlayers(room.id);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id]);

  useEffect(() => {
    if (!room?.active_question_id) {
      setZoomedImageUrl(null);
    }
  }, [room?.active_question_id]);

  useEffect(() => {
    if (room?.status === 'primary_answer' && room?.answer_ends_at) {
      const interval = setInterval(() => {
        const remaining = new Date(room.answer_ends_at).getTime() - Date.now();
        const pct = Math.max(0, Math.min(100, (remaining / PRIMARY_DURATION_MS) * 100));
        setTimerProgress(pct);
        setSecondsLeft(Math.max(0, Math.ceil(remaining / 1000)));
      }, 100);
      return () => clearInterval(interval);
    }

    if (room?.status === 'steal_open' && room?.steal_ends_at) {
      const interval = setInterval(() => {
        const remaining = new Date(room.steal_ends_at).getTime() - Date.now();
        const pct = Math.max(0, Math.min(100, (remaining / STEAL_DURATION_MS) * 100));
        setTimerProgress(pct);
        setSecondsLeft(Math.max(0, Math.ceil(remaining / 1000)));
      }, 100);
      return () => clearInterval(interval);
    }

    setTimerProgress(100);
    setSecondsLeft(0);
  }, [room?.status, room?.answer_ends_at, room?.steal_ends_at]);

  async function loadInitialData() {
    const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
    if (!roomData) {
      navigate('/');
      return;
    }
    setRoom(roomData);
    await refreshPlayers(roomData.id);

    const { data: cats } = await supabase.from('categories').select('*').order('sort_order', { ascending: true });
    setCategories(cats || []);

    const { data: qs } = await supabase.from('questions').select('*').order('points', { ascending: true });
    setQuestions(qs || []);
  }

  async function refreshPlayers(roomId) {
    const { data } = await supabase
      .from('players')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });
    const list = data || [];
    setAllPlayers(list);

    if (list.length > 0 && !list.some((p) => p.id === playerId)) {
      localStorage.removeItem(`skiduell_player_${code}`);
      alert('Du wurdest vom Host aus der Lobby entfernt.');
      navigate('/');
      return;
    }

    const currentMe = list.find((p) => p.id === playerId);
    if (currentMe) setMe(currentMe);
  }

  async function handleStealBuzz() {
    if (!room || !me || buzzing) return;
    const myTeam = me.team_number || 1;
    const isMyTurn = room.is_team_mode
      ? room.active_team === myTeam
      : room.active_player_id === playerId;
    const alreadyTried = (room.steal_attempted_ids || []).includes(playerId);

    if (room.status !== 'steal_open' || isMyTurn || alreadyTried) return;

    setBuzzing(true);
    playSound('buzz', soundEnabled);

    if (navigator.vibrate) {
      navigator.vibrate([120, 50, 120]);
    }

    const { data } = await supabase
      .from('rooms')
      .update({
        status: 'steal_buzzed',
        buzzed_player_id: playerId,
        buzzed_team: myTeam,
      })
      .eq('id', room.id)
      .eq('status', 'steal_open')
      .select()
      .single();

    if (data) setRoom(data);
    setBuzzing(false);
  }

  if (!room || !me) return <div className="player-container">Verbinde mit Raum {code}...</div>;

 if (room.game_mode === 'lie_game') {
    return (
      <>
        <LieGamePlayer
          room={room}
          setRoom={setRoom}
          me={me}
          allPlayers={allPlayers}
          playerId={playerId}
          soundEnabled={soundEnabled}
          myCamStream={myCamStream}
          remoteStreams={remoteStreams}
          isCamOn={isCamOn}
          toggleCamera={toggleCamera}
        />
        <ArcadeMusicDock music={lobbyMusic} />
      </>
    );
  }

  const myTeam = me.team_number || 1;
  const isMyPrimaryTurn = room.is_team_mode
    ? room.active_team === myTeam
    : room.active_player_id === playerId;

  const activeTurnPlayer = allPlayers.find((p) => p.id === room.active_player_id);
  const alreadyTriedSteal = (room.steal_attempted_ids || []).includes(playerId);
  const canSteal = room.status === 'steal_open' && !isMyPrimaryTurn && !alreadyTriedSteal;
  const iBuzzedFirst = room.status === 'steal_buzzed' && (
    room.is_team_mode ? room.buzzed_team === myTeam : room.buzzed_player_id === playerId
  );
  const buzzedPlayerObj = allPlayers.find((p) => p.id === room.buzzed_player_id);

  // Team-Gruppierung für Turn-Label
  const teamNums = [...new Set(allPlayers.map((p) => p.team_number || 1))].sort((a, b) => a - b);
  const activeTeams = teamNums.map((num) => {
    const members = allPlayers.filter((p) => (p.team_number || 1) === num);
    return { teamNumber: num, members, score: members[0]?.score ?? 0 };
  });

  const activeTeamObj = activeTeams.find((t) => t.teamNumber === room.active_team);
  const currentTurnLabel = room.is_team_mode
    ? `Team ${room.active_team} (${activeTeamObj?.members.map((m) => m.name).join(' & ') || ''})`
    : activeTurnPlayer?.name || 'Spieler';

  const buzzedLabel = room.is_team_mode && buzzedPlayerObj
    ? `${buzzedPlayerObj.name} (Team ${buzzedPlayerObj.team_number || 1})`
    : buzzedPlayerObj?.name || 'SPIELER';

  const sortedRank = [...allPlayers].sort((a, b) => b.score - a.score).findIndex((p) => p.id === playerId) + 1;

  // Gemeinsamer Kategorien-Pool & Punkte-Multiplikator für Board 2
  const boardMultiplier = room.board_number === 2 ? 2 : 1;
  const rawIds = room.board_number === 1 ? room.board1_category_ids : room.board2_category_ids;
  const boardCategories = rawIds && rawIds.length > 0
    ? rawIds.map((id) => categories.find((c) => c.id === id)).filter(Boolean)
    : (room.board_number === 1 ? categories.slice(0, 6) : categories.slice(6, 12));
  const playedIds = room.played_question_ids || [];

  const activeQuestion = room.active_question_id
    ? questions.find((q) => q.id === room.active_question_id)
    : null;
  const activeCategory = activeQuestion
    ? categories.find((c) => c.id === activeQuestion.category_id)
    : null;

  const isQuestionVisible = Boolean(
    activeQuestion && ['primary_answer', 'steal_open', 'steal_buzzed', 'reveal'].includes(room.status)
  );

  const barColor = timerProgress > 50 ? '#22c55e' : timerProgress > 25 ? '#f59e0b' : '#ef4444';

  let buttonClass = 'buzzer-button buzzer-locked';
  let mainLabel = 'Gesperrt';
  let subLabel = 'Warte auf Freigabe';

  if (room.status === 'primary_answer') {
    if (isMyPrimaryTurn) {
      buttonClass = 'buzzer-button buzzer-active-turn';
      mainLabel = room.is_team_mode ? 'Euer Team!' : 'Du bist dran!';
      subLabel = room.answer_ends_at
        ? `Noch ${secondsLeft}s zum Antworten`
        : 'Lies in Ruhe – kein Timer aktiv';
    } else {
      mainLabel = 'Gesperrt';
      subLabel = `${currentTurnLabel} antwortet...`;
    }
  } else if (room.status === 'steal_open') {
    if (isMyPrimaryTurn) {
      mainLabel = 'Gesperrt';
      subLabel = 'Steal läuft für die anderen';
    } else if (alreadyTriedSteal) {
      mainLabel = 'Gesperrt';
      subLabel = room.is_team_mode ? 'Euer Team hat schon versucht' : 'Du hast es schon versucht';
    } else {
      buttonClass = 'buzzer-button buzzer-steal-ready';
      mainLabel = 'STEAL!';
      subLabel = `Noch ${secondsLeft}s – Drücken!`;
    }
  } else if (room.status === 'steal_buzzed') {
    if (iBuzzedFirst) {
      buttonClass = 'buzzer-button buzzer-won';
      mainLabel = room.is_team_mode ? 'EUER TEAM HAT STEAL!' : 'DU HAST STEAL!';
      subLabel = 'Sagt jetzt eure Lösung!';
    } else {
      mainLabel = 'Gesperrt';
      subLabel = `${buzzedLabel} hat gebuzzert`;
    }
  }

  const displayPlayers = room.is_team_mode
    ? [...allPlayers].sort((a, b) => (a.team_number || 1) - (b.team_number || 1))
    : allPlayers;

  const hostCamStream = remoteStreams['host'];

  return (
    <div className="player-container">
      <header className="player-header">
        <div className="player-identity">
          {me.avatar_url ? (
            <img src={me.avatar_url} alt="" className="player-avatar-img" />
          ) : (
            <div
              className="player-avatar-img"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#38bdf8' }}
            >
              {me.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div className="player-name">
              {me.name} {room.is_team_mode ? `· Team ${myTeam}` : ''}
            </div>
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
          <div className={`player-score-badge ${me.score < 0 ? 'negative' : ''}`}>
            {me.score}
          </div>
        </div>
      </header>

      {/* ANSICHT 1: SCHMOBBIN FRAGEN-KARTE + GRÜNE LÖSUNGS-PILLE + BUZZER */}
      {isQuestionVisible ? (
        <main className="player-question-stage">
          <div className="schmobbin-question-card">
            <div className="schmobbin-q-topbar">
              <span className="schmobbin-cat-tag">
                # {activeCategory?.title || 'KATEGORIE'}
              </span>
              {((room.status === 'primary_answer' && room.answer_ends_at) ||
                (room.status === 'steal_open' && room.steal_ends_at)) && (
                <span style={{ color: barColor, fontWeight: 900 }}>⏱ {secondsLeft}s</span>
              )}
              <span className="schmobbin-pts-tag">{activeQuestion.points * boardMultiplier} PTS ⚡</span>
            </div>

            {((room.status === 'primary_answer' && room.answer_ends_at) ||
              (room.status === 'steal_open' && room.steal_ends_at)) && (
              <div className="timer-bar-track">
                <div
                  className="timer-bar-fill"
                  style={{ width: `${timerProgress}%`, backgroundColor: barColor }}
                />
              </div>
            )}

            {activeQuestion.image_url && (
              <img
                src={activeQuestion.image_url}
                alt="Fragenbild (Antippen zum Vergrößern)"
                title="Antippen zum Vergrößern"
                className="player-q-image"
                onClick={() => setZoomedImageUrl(activeQuestion.image_url)}
              />
            )}

     {activeQuestion.audio_url && (
  <AudioWaveformPlayer
    src={activeQuestion.audio_url}
    roomId={room.id}
    isHost={false}
  />
)}

            <div className="schmobbin-q-body">{activeQuestion.question_text}</div>

            {room.status === 'reveal' ? (
              <div className="schmobbin-reveal-pill">{activeQuestion.answer_text}</div>
            ) : (
              <div className="schmobbin-answering-pill">
                {(room.status === 'steal_buzzed' ? buzzedPlayerObj?.avatar_url : activeTurnPlayer?.avatar_url) && (
                  <img
                    src={room.status === 'steal_buzzed' ? buzzedPlayerObj.avatar_url : activeTurnPlayer.avatar_url}
                    alt=""
                    className="schmobbin-turn-avatar"
                  />
                )}
                <span>
                  {room.status === 'steal_buzzed'
                    ? `${buzzedLabel} IS STEALING`
                    : `${currentTurnLabel} IS ANSWERING`}
                </span>
              </div>
            )}
          </div>

          {room.status !== 'reveal' && (
            <div className="buzzer-area">
              <button className={buttonClass} onClick={handleStealBuzz} disabled={!canSteal}>
                <span>{mainLabel}</span>
                <span className="buzzer-subtext">{subLabel}</span>
              </button>
            </div>
          )}
        </main>
      ) : room.status === 'finished' ? (
        <main className="buzzer-area" style={{ flex: 1 }}>
          <div className="buzzer-button buzzer-won">
            <span>Platz #{sortedRank}</span>
            <span className="buzzer-subtext">Endstand: {me.score} Punkte</span>
          </div>
        </main>
      ) : room.status === 'lobby' ? (
        /* LOBBY-WARTEZIMMER MIT KI-MUSIKPLAYER & MINI-GAMES */
        <main className="player-lobby-stage">
         <LobbyWaitingRoom
        isTeamMode={room.is_team_mode}
        myTeam={myTeam}
        playerCount={allPlayers.length}
        music={lobbyMusic}
      />
        </main>
      ) : (
        /* ANSICHT 4: SCHMOBBIN BOARD MIT HOST-CAM OBEN LINKS (PC) & TURN-PILLE OBEN RECHTS */
        <main className="player-board-section">
          <div className="board-top-bar-cams">
            {/* Host-Cam Kästchen oben links (nur im großen Browser-Tab sichtbar) */}
            <div className="host-cam-corner-card desktop-only-cam">
              {hostCamStream ? (
                <LiveCamVideo stream={hostCamStream} className="cam-bg-video mirrored" />
              ) : (
                <div className="cam-bg-fallback">HOST</div>
              )}
              <div className="cam-gradient-overlay" />
              <div className="host-cam-badge">
                👑 HOST {hostCamStream ? '● LIVE' : ''}
              </div>
            </div>

            <div className="schmobbin-turn-pill">
              <span className="schmobbin-turn-star">★</span>
              {activeTurnPlayer?.avatar_url ? (
                <img src={activeTurnPlayer.avatar_url} alt="" className="schmobbin-turn-avatar" />
              ) : (
                <span className="schmobbin-turn-avatar">
                  {(activeTurnPlayer?.name || 'S').charAt(0).toUpperCase()}
                </span>
              )}
              <span>{currentTurnLabel}'S TURN</span>
              <span className="schmobbin-turn-star">★</span>
            </div>
          </div>

          <div className="player-board-scroll">
            <div className="player-jeopardy-grid">
              {boardCategories.map((cat) => (
                <div key={cat.id} className="player-board-col">
                  <div className="player-cat-cell">{cat.title}</div>
                  {BASE_TIERS.map((basePts) => {
                    const q = questions.find((item) => item.category_id === cat.id && item.points === basePts);
                    const isPlayed = !q || playedIds.includes(q.id);
                    return (
                      <div key={basePts} className={`player-point-cell ${isPlayed ? 'played' : ''}`}>
                        {q ? basePts * boardMultiplier : ''}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

      {/* Spieler-Kästen unten: Jeder Spieler hat eigene Farbe (8 Farben im Solo-Modus, Teamfarbe im Team-Modus) */}
      <section className="player-scoreboard-strip">
        {displayPlayers.map((p, idx) => {
          const teamNum = p.team_number || 1;
          const colorSlot = room.is_team_mode ? teamNum : (idx % 8) + 1;
          const isTurn = room.is_team_mode
            ? teamNum === room.active_team
            : p.id === room.active_player_id;
          const camStream = p.id === playerId ? myCamStream : remoteStreams[p.id];

          return (
            <div
              key={p.id}
              className={`player-mini-card cam-style team-border-${colorSlot} ${isTurn ? 'active-turn' : ''}`}
            >
              {isTurn && <div className="cam-turn-indicator">🎯 DRAN</div>}

              <div className={`cam-team-badge team-bg-${colorSlot}`}>
                {room.is_team_mode ? `T${teamNum}` : `#${idx + 1}`}
              </div>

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

      {/* Vollbild-Lightbox für Bilder (z. B. GeoGuessr) */}
      {zoomedImageUrl && (
        <div className="image-lightbox-overlay" onClick={() => setZoomedImageUrl(null)}>
          <button
            type="button"
            className="image-lightbox-close"
            onClick={() => setZoomedImageUrl(null)}
          >
            ✕ Schließen
          </button>
          <img
            src={zoomedImageUrl}
            alt="Vergrößerte Ansicht"
            className="image-lightbox-img"
          />
        </div>
      )}
      <ArcadeMusicDock music={lobbyMusic} hideTrigger={room.status === 'lobby'} />
    </div>
  );
}