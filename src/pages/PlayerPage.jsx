import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { playSound } from '../utils/sound';
import '../styles/PlayerPage.css';

const PRIMARY_DURATION_MS = 30000;
const STEAL_DURATION_MS = 10000;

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

  const [timerProgress, setTimerProgress] = useState(100);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [buzzing, setBuzzing] = useState(false);

  const playerId = localStorage.getItem(`skiduell_player_${code}`);

  useEffect(() => {
    if (!playerId) {
      navigate('/');
      return;
    }
    loadInitialData();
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

  // Synchroner Timer-Balken für 30s Erstantwort & 10s Steal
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
    const { data } = await supabase.from('players').select('*').eq('room_id', roomId);
    const list = data || [];
    setAllPlayers(list);
    const currentMe = list.find((p) => p.id === playerId);
    if (currentMe) setMe(currentMe);
  }

  async function handleStealBuzz() {
    if (!room || room.status !== 'steal_open' || room.active_player_id === playerId || buzzing) return;
    setBuzzing(true);
    playSound('buzz', soundEnabled);

    if (navigator.vibrate) {
      navigator.vibrate([120, 50, 120]);
    }

    await supabase
      .from('rooms')
      .update({
        status: 'steal_buzzed',
        buzzed_player_id: playerId,
      })
      .eq('id', room.id)
      .eq('status', 'steal_open');

    setBuzzing(false);
  }

  if (!room || !me) return <div className="player-container">Verbinde mit Raum {code}...</div>;

  const isMyPrimaryTurn = room.active_player_id === playerId;
  const activeTurnPlayer = allPlayers.find((p) => p.id === room.active_player_id);
  const canSteal = room.status === 'steal_open' && !isMyPrimaryTurn;
  const iBuzzedFirst = room.status === 'steal_buzzed' && room.buzzed_player_id === playerId;

  const sortedRank = [...allPlayers].sort((a, b) => b.score - a.score).findIndex((p) => p.id === playerId) + 1;

  // Board-Daten für die schreibgeschützte Spieler-Ansicht
  const rawIds = room.board_number === 1 ? room.board1_category_ids : room.board2_category_ids;
  const boardCategories = rawIds && rawIds.length > 0
    ? rawIds.map((id) => categories.find((c) => c.id === id)).filter(Boolean)
    : categories.filter((c) => c.board_number === room.board_number).slice(0, 6);
  const pointRows = room.board_number === 1 ? [100, 200, 300, 400, 500] : [200, 400, 600, 800, 1000];
  const playedIds = room.played_question_ids || [];

  // Aktive Frage & Kategorie ermitteln
  const activeQuestion = room.active_question_id
    ? questions.find((q) => q.id === room.active_question_id)
    : null;
  const activeCategory = activeQuestion
    ? categories.find((c) => c.id === activeQuestion.category_id)
    : null;

  const isQuestionVisible = Boolean(
    activeQuestion && ['primary_answer', 'steal_open', 'steal_buzzed', 'reveal'].includes(room.status)
  );

  // Farbe der Timer-Leiste
  const barColor = timerProgress > 50 ? '#22c55e' : timerProgress > 25 ? '#f59e0b' : '#ef4444';

  let buttonClass = 'buzzer-button buzzer-locked';
  let mainLabel = 'Gesperrt';
  let subLabel = 'Warte auf Freigabe';

  if (room.status === 'primary_answer') {
    if (isMyPrimaryTurn) {
      buttonClass = 'buzzer-button buzzer-active-turn';
      mainLabel = 'Du bist dran!';
      subLabel = `Noch ${secondsLeft}s zum Antworten`;
    } else {
      mainLabel = 'Gesperrt';
      subLabel = `${activeTurnPlayer?.name || 'Spieler'} antwortet...`;
    }
  } else if (room.status === 'steal_open') {
    if (isMyPrimaryTurn) {
      mainLabel = 'Gesperrt';
      subLabel = 'Steal läuft für die anderen';
    } else {
      buttonClass = 'buzzer-button buzzer-steal-ready';
      mainLabel = 'STEAL!';
      subLabel = `Noch ${secondsLeft}s – Drücken!`;
    }
  } else if (room.status === 'steal_buzzed') {
    if (iBuzzedFirst) {
      buttonClass = 'buzzer-button buzzer-won';
      mainLabel = 'DU HAST STEAL!';
      subLabel = 'Sag jetzt deine Lösung!';
    } else {
      mainLabel = 'Zu langsam!';
      subLabel = 'Jemand anderes hat gebuzzert';
    }
  }

  return (
    <div className="player-container">
      <header className="player-header">
        <div className="player-identity">
          {me.avatar_url && <img src={me.avatar_url} alt="" className="player-avatar-img" />}
          <div>
            <div className="player-name">{me.name}</div>
            <div className="player-room-tag">Raum {room.code} · Platz #{sortedRank}</div>
          </div>
        </div>
        <div className={`player-score-badge ${me.score < 0 ? 'negative' : ''}`}>
          {me.score}
        </div>
      </header>

      {/* ANSICHT 1: FRAGE WIRD ANGEZEIGT -> BOARD VERSCHWINDET, FRAGE + TIMER-LEISTE + BUZZER ERSCHEINEN */}
      {isQuestionVisible ? (
        <main className="player-question-stage">
          <div className="player-question-card">
            <div className="player-q-meta">
              <span>{activeCategory?.title || 'Kategorie'} · {activeQuestion.points} Pkt.</span>
              {(room.status === 'primary_answer' || room.status === 'steal_open') && (
                <span style={{ color: barColor }}>⏱ {secondsLeft}s</span>
              )}
            </div>

            {/* Farbige Timer-Leiste */}
            {(room.status === 'primary_answer' || room.status === 'steal_open') && (
              <div className="timer-bar-track">
                <div
                  className="timer-bar-fill"
                  style={{ width: `${timerProgress}%`, backgroundColor: barColor }}
                />
              </div>
            )}

            <div className="player-q-text">{activeQuestion.question_text}</div>
          </div>

          <div className="buzzer-area">
            <button className={buttonClass} onClick={handleStealBuzz} disabled={!canSteal}>
              <span>{mainLabel}</span>
              <span className="buzzer-subtext">{subLabel}</span>
            </button>
          </div>
        </main>
      ) : room.status === 'finished' ? (
        /* ANSICHT 2: ENDE / SIEGEREHRUNG */
        <main className="buzzer-area" style={{ flex: 1 }}>
          <div className="buzzer-button buzzer-won">
            <span>Platz #{sortedRank}</span>
            <span className="buzzer-subtext">Endstand: {me.score} Punkte</span>
          </div>
        </main>
      ) : room.status === 'lobby' ? (
        /* ANSICHT 3: WARTE-LOBBY */
        <main className="buzzer-area" style={{ flex: 1 }}>
          <div className="buzzer-button buzzer-locked">
            <span>Bereit!</span>
            <span className="buzzer-subtext">Host startet gleich...</span>
          </div>
        </main>
      ) : (
        /* ANSICHT 4: BOARD IST AKTIV -> SPIELER SEHEN DAS BOARD (NICHT ANKLICKBAR) */
        <main className="player-board-section">
          <div className="player-turn-banner">
            {isMyPrimaryTurn
              ? '🎯 Du bist dran! Sag dem Host deine Kategorie & Punktzahl.'
              : `👀 Dran ist: ${activeTurnPlayer?.name || 'Spieler'} (Board ${room.board_number})`}
          </div>

          <div className="player-board-scroll">
            <div className="player-jeopardy-grid">
              {boardCategories.map((cat) => (
                <div key={cat.id} className="player-board-col">
                  <div className="player-cat-cell">{cat.title}</div>
                  {pointRows.map((pts) => {
                    const q = questions.find((item) => item.category_id === cat.id && item.points === pts);
                    const isPlayed = !q || playedIds.includes(q.id);
                    return (
                      <div key={pts} className={`player-point-cell ${isPlayed ? 'played' : ''}`}>
                        {!isPlayed ? pts : ''}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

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