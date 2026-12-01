import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import '../styles/HostPage.css';

export default function HostPage() {
  const { code } = useParams();
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [stealSecondsLeft, setStealSecondsLeft] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  useEffect(() => {
    fetchAll();
  }, [code]);

  // Realtime Abo auf Room, Players und Questions
  useEffect(() => {
    if (!room?.id) return;

    const channel = supabase
      .channel(`host_room_${room.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, (payload) => {
        setRoom(payload.new);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${room.id}` }, () => {
        fetchPlayers(room.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'questions' }, () => {
        fetchBoard(room.board_number);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id, room?.board_number]);

  // 10-Sekunden Steal Countdown
  useEffect(() => {
    if (room?.status !== 'steal_open' || !room?.steal_ends_at) {
      setStealSecondsLeft(0);
      return;
    }

    const interval = setInterval(() => {
      const diff = Math.ceil((new Date(room.steal_ends_at).getTime() - Date.now()) / 1000);
      if (diff <= 0) {
        setStealSecondsLeft(0);
        clearInterval(interval);
        handleStealTimeout();
      } else {
        setStealSecondsLeft(diff);
      }
    }, 200);

    return () => clearInterval(interval);
  }, [room?.status, room?.steal_ends_at]);

  async function fetchAll() {
    const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
    if (!roomData) return;
    setRoom(roomData);
    await fetchPlayers(roomData.id);
    await fetchBoard(roomData.board_number);
  }

  async function fetchPlayers(roomId) {
    const { data } = await supabase.from('players').select('*').eq('room_id', roomId).order('created_at', { ascending: true });
    setPlayers(data || []);
  }

  async function fetchBoard(boardNum) {
    const { data: cats } = await supabase
      .from('categories')
      .select('*')
      .eq('board_number', boardNum)
      .order('sort_order', { ascending: true })
      .limit(6);
    setCategories(cats || []);

    const { data: qs } = await supabase.from('questions').select('*').order('points', { ascending: true });
    setQuestions(qs || []);
  }

  async function startGame() {
    const firstPlayerId = players[0]?.id || null;
    await supabase
      .from('rooms')
      .update({ status: 'board', active_player_id: firstPlayerId })
      .eq('id', room.id);
  }

  async function switchBoard(newBoard) {
    await supabase.from('rooms').update({ board_number: newBoard, status: 'board' }).eq('id', room.id);
    fetchBoard(newBoard);
  }

  async function selectActivePlayer(playerId) {
    await supabase.from('rooms').update({ active_player_id: playerId }).eq('id', room.id);
  }

  async function openQuestion(question) {
    setActiveQuestion(question);
    setShowAnswer(false);
    await supabase
      .from('rooms')
      .update({
        status: 'primary_answer',
        active_question_id: question.id,
        buzzed_player_id: null,
        steal_ends_at: null,
      })
      .eq('id', room.id);
  }

  function getNextPlayerId(currentId) {
    if (!players.length) return null;
    const idx = players.findIndex((p) => p.id === currentId);
    return players[(idx + 1) % players.length].id;
  }

  async function updatePlayerScore(playerId, delta) {
    const target = players.find((p) => p.id === playerId);
    if (!target) return;
    await supabase.from('players').update({ score: target.score + delta }).eq('id', playerId);
  }

  // Erstantwort richtig -> Volle Punkte
  async function handlePrimaryCorrect() {
    await updatePlayerScore(room.active_player_id, activeQuestion.points);
    await finishQuestion(getNextPlayerId(room.active_player_id));
  }

  // Erstantwort falsch -> Halbe Punkte Abzug + 10s Steal öffnen
  async function handlePrimaryWrong() {
    const penalty = Math.floor(activeQuestion.points / 2);
    await updatePlayerScore(room.active_player_id, -penalty);

    const endsAt = new Date(Date.now() + 10000).toISOString();
    await supabase
      .from('rooms')
      .update({
        status: 'steal_open',
        steal_ends_at: endsAt,
        buzzed_player_id: null,
      })
      .eq('id', room.id);
  }

  async function handleStealTimeout() {
    if (room?.status !== 'steal_open') return;
    await supabase.from('rooms').update({ status: 'reveal', steal_ends_at: null }).eq('id', room.id);
    setShowAnswer(true);
  }

  // Steal-Spieler richtig -> Volle Punkte
  async function handleStealCorrect() {
    await updatePlayerScore(room.buzzed_player_id, activeQuestion.points);
    await finishQuestion(getNextPlayerId(room.active_player_id));
  }

  // Steal-Spieler falsch -> Halbe Punkte Abzug
  async function handleStealWrong() {
    const penalty = Math.floor(activeQuestion.points / 2);
    await updatePlayerScore(room.buzzed_player_id, -penalty);
    await finishQuestion(getNextPlayerId(room.active_player_id));
  }

  async function finishQuestion(nextPlayerId) {
    if (activeQuestion) {
      await supabase.from('questions').update({ is_played: true }).eq('id', activeQuestion.id);
    }
    setActiveQuestion(null);
    setShowAnswer(false);
    await supabase
      .from('rooms')
      .update({
        status: 'board',
        active_question_id: null,
        buzzed_player_id: null,
        steal_ends_at: null,
        active_player_id: nextPlayerId || room.active_player_id,
      })
      .eq('id', room.id);
  }

  if (!room) return <div className="host-layout">Lade Raum {code}...</div>;

  const activePlayer = players.find((p) => p.id === room.active_player_id);
  const buzzedPlayer = players.find((p) => p.id === room.buzzed_player_id);
  const pointRows = room.board_number === 1 ? [100, 200, 300, 400, 500] : [200, 400, 600, 800, 1000];

  return (
    <div className="host-layout">
      <header className="host-topbar">
        <div>
          Raumcode: <span className="host-code-badge">{room.code}</span>
        </div>
        <div className="host-controls">
          <button
            className={room.board_number === 1 ? 'btn-primary' : 'btn-secondary'}
            onClick={() => switchBoard(1)}
          >
            Board 1 (100-500)
          </button>
          <button
            className={room.board_number === 2 ? 'btn-primary' : 'btn-secondary'}
            onClick={() => switchBoard(2)}
          >
            Board 2 (200-1000)
          </button>
          <Link to="/admin" className="btn-secondary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
            Editor
          </Link>
        </div>
      </header>

      {room.status === 'lobby' ? (
        <div className="host-lobby-box">
          <h2>Warte auf Spieler...</h2>
          <p style={{ color: '#94a3b8' }}>
            Gebt auf dem Handy den Code <strong>{room.code}</strong> ein.
          </p>
          <div className="host-lobby-players">
            {players.map((p) => (
              <div key={p.id} className="lobby-player-chip">
                {p.name}
              </div>
            ))}
          </div>
          <button className="btn-correct" onClick={startGame} disabled={players.length === 0}>
            Spiel starten ({players.length} Spieler)
          </button>
        </div>
      ) : (
        <div className="board-wrapper">
          <div className="jeopardy-grid">
            {categories.map((cat) => (
              <div key={cat.id} className="board-column">
                <div className="category-header">{cat.title}</div>
                {pointRows.map((pts) => {
                  const q = questions.find((item) => item.category_id === cat.id && item.points === pts);
                  const isDisabled = !q || q.is_played;
                  return (
                    <button
                      key={pts}
                      className={`point-tile ${q?.is_played ? 'played' : ''}`}
                      disabled={isDisabled}
                      onClick={() => openQuestion(q)}
                    >
                      {q && !q.is_played ? pts : ''}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scoreboard (Klick auf Spieler setzt ihn als aktiven Spieler) */}
      <footer className="scoreboard-bar">
        {players.map((p) => (
          <div
            key={p.id}
            className={`player-score-card ${p.id === room.active_player_id ? 'active-turn' : ''}`}
            onClick={() => selectActivePlayer(p.id)}
            title="Klicken, um diesen Spieler dranzunehmen"
          >
            <div className="player-score-name">
              {p.id === room.active_player_id ? '🎯 ' : ''}
              {p.name}
            </div>
            <div className={`player-score-value ${p.score < 0 ? 'negative' : ''}`}>
              {p.score}
            </div>
          </div>
        ))}
      </footer>

      {/* Fragen-Modal */}
      {activeQuestion && (
        <div className="question-overlay">
          <div className="question-modal">
            <div className="modal-meta">
              <span>{activeQuestion.points} PUNKTE</span>
              <button className="btn-secondary" onClick={() => setShowAnswer(!showAnswer)}>
                {showAnswer ? 'Lösung verbergen' : 'Lösung anzeigen'}
              </button>
            </div>

            <div className="modal-question-text">{activeQuestion.question_text}</div>

            {showAnswer && (
              <div className="modal-answer-box">Lösung: {activeQuestion.answer_text}</div>
            )}

            {room.status === 'primary_answer' && (
              <>
                <div className="modal-status-banner status-primary">
                  Dran ist: {activePlayer?.name || 'Spieler'}
                </div>
                <div className="modal-actions">
                  <button className="btn-correct" onClick={handlePrimaryCorrect}>
                    Richtig (+{activeQuestion.points})
                  </button>
                  <button className="btn-wrong" onClick={handlePrimaryWrong}>
                    Falsch (-{Math.floor(activeQuestion.points / 2)} & Steal öffnen)
                  </button>
                </div>
              </>
            )}

            {room.status === 'steal_open' && (
              <>
                <div className="modal-status-banner status-steal">
                  STEAL OFFEN! Alle außer {activePlayer?.name} dürfen buzzern! ({stealSecondsLeft}s)
                </div>
                <div className="modal-actions">
                  <button className="btn-secondary" onClick={() => finishQuestion(getNextPlayerId(room.active_player_id))}>
                    Abbrechen / Niemand weiß es
                  </button>
                </div>
              </>
            )}

            {room.status === 'steal_buzzed' && (
              <>
                <div className="modal-status-banner status-buzzed">
                  🚨 {buzzedPlayer?.name} hat gestealt!
                </div>
                <div className="modal-actions">
                  <button className="btn-correct" onClick={handleStealCorrect}>
                    Steal Richtig (+{activeQuestion.points})
                  </button>
                  <button className="btn-wrong" onClick={handleStealWrong}>
                    Steal Falsch (-{Math.floor(activeQuestion.points / 2)})
                  </button>
                </div>
              </>
            )}

            {room.status === 'reveal' && (
              <>
                <div className="modal-status-banner status-steal">
                  Zeit abgelaufen! Niemand hat gebuzzert.
                </div>
                <div className="modal-actions">
                  <button className="btn-primary" onClick={() => finishQuestion(getNextPlayerId(room.active_player_id))}>
                    Zurück zum Board
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}