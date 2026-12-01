import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import '../styles/HostPage.css';

export default function HostPage() {
  const { code } = useParams();
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [questions, setQuestions] = useState([]);

  // Tabs: 'game' | 'editor'
  const [activeTab, setActiveTab] = useState('game');

  // Spiel-States
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [stealSecondsLeft, setStealSecondsLeft] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  // Editor-States (direkt im Host integriert)
  const [editorBoard, setEditorBoard] = useState(1);
  const [catTitle, setCatTitle] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [points, setPoints] = useState(100);
  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');

  useEffect(() => {
    fetchAll();
  }, [code]);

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
        fetchQuestionsAndCategories();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id]);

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
    await fetchQuestionsAndCategories();
  }

  async function fetchPlayers(roomId) {
    const { data } = await supabase.from('players').select('*').eq('room_id', roomId).order('created_at', { ascending: true });
    setPlayers(data || []);
  }

  async function fetchQuestionsAndCategories() {
    const { data: cats } = await supabase.from('categories').select('*').order('sort_order', { ascending: true });
    const allCats = cats || [];
    setCategories(allCats);

    const { data: qs } = await supabase.from('questions').select('*').order('points', { ascending: true });
    setQuestions(qs || []);

    const boardCats = allCats.filter((c) => c.board_number === editorBoard);
    if (boardCats.length && !boardCats.some((c) => c.id === selectedCatId)) {
      setSelectedCatId(boardCats[0].id);
    }
  }

  // --- SPIEL-LOGIK ---
  async function startGame() {
    const firstPlayerId = players[0]?.id || null;
    await supabase.from('rooms').update({ status: 'board', active_player_id: firstPlayerId }).eq('id', room.id);
  }

  async function switchBoard(newBoard) {
    await supabase.from('rooms').update({ board_number: newBoard, status: 'board' }).eq('id', room.id);
  }

  async function selectActivePlayer(playerId) {
    await supabase.from('rooms').update({ active_player_id: playerId }).eq('id', room.id);
  }

  async function removePlayer(playerId) {
    await supabase.from('players').delete().eq('id', playerId);
  }

  async function updatePlayerScore(playerId, delta) {
    const target = players.find((p) => p.id === playerId);
    if (!target) return;
    await supabase.from('players').update({ score: target.score + delta }).eq('id', playerId);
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

  async function handlePrimaryCorrect() {
    await updatePlayerScore(room.active_player_id, activeQuestion.points);
    await finishQuestion(getNextPlayerId(room.active_player_id));
  }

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

  async function handleStealCorrect() {
    await updatePlayerScore(room.buzzed_player_id, activeQuestion.points);
    await finishQuestion(getNextPlayerId(room.active_player_id));
  }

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
    fetchQuestionsAndCategories();
  }

  // --- EDITOR-LOGIK (im Host integriert) ---
  async function handleAddCategory(e) {
    e.preventDefault();
    if (!catTitle.trim()) return;
    const count = categories.filter((c) => c.board_number === editorBoard).length;
    const { data } = await supabase
      .from('categories')
      .insert({ title: catTitle.trim(), board_number: editorBoard, sort_order: count })
      .select()
      .single();
    setCatTitle('');
    if (data) setSelectedCatId(data.id);
    fetchQuestionsAndCategories();
  }

  async function handleDeleteCategory(catId) {
    await supabase.from('categories').delete().eq('id', catId);
    fetchQuestionsAndCategories();
  }

  async function handleAddQuestion(e) {
    e.preventDefault();
    if (!selectedCatId || !questionText.trim() || !answerText.trim()) return;
    await supabase.from('questions').insert({
      category_id: selectedCatId,
      points: Number(points),
      question_text: questionText.trim(),
      answer_text: answerText.trim(),
    });
    setQuestionText('');
    setAnswerText('');
    fetchQuestionsAndCategories();
  }

  async function handleDeleteQuestion(id) {
    await supabase.from('questions').delete().eq('id', id);
    fetchQuestionsAndCategories();
  }

  async function handleResetPlayed() {
    await supabase.from('questions').update({ is_played: false }).neq('id', '00000000-0000-0000-0000-000000000000');
    fetchQuestionsAndCategories();
  }

  if (!room) return <div className="host-layout">Lade Raum {code}...</div>;

  const activePlayer = players.find((p) => p.id === room.active_player_id);
  const buzzedPlayer = players.find((p) => p.id === room.buzzed_player_id);
  const boardCategories = categories.filter((c) => c.board_number === room.board_number).slice(0, 6);
  const pointRows = room.board_number === 1 ? [100, 200, 300, 400, 500] : [200, 400, 600, 800, 1000];

  const editorCategories = categories.filter((c) => c.board_number === editorBoard);
  const editorPointOptions = editorBoard === 1 ? [100, 200, 300, 400, 500] : [200, 400, 600, 800, 1000];

  return (
    <div className="host-layout">
      <header className="host-topbar">
        <div>
          Raumcode: <span className="host-code-badge">{room.code}</span>
        </div>

        <div className="host-controls">
          <button
            className={activeTab === 'game' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('game')}
          >
            Spielfeld
          </button>
          <button
            className={activeTab === 'editor' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('editor')}
          >
            Fragen & Zitate ({categories.length} Kat.)
          </button>

          {activeTab === 'game' && (
            <>
              <button
                className={room.board_number === 1 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => switchBoard(1)}
              >
                Board 1
              </button>
              <button
                className={room.board_number === 2 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => switchBoard(2)}
              >
                Board 2
              </button>
            </>
          )}
        </div>
      </header>

      {activeTab === 'editor' ? (
        <div className="host-editor-container">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <div className="host-controls">
              <button
                className={editorBoard === 1 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => { setEditorBoard(1); setPoints(100); }}
              >
                Board 1 (100 – 500)
              </button>
              <button
                className={editorBoard === 2 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => { setEditorBoard(2); setPoints(200); }}
              >
                Board 2 (200 – 1000)
              </button>
            </div>
            <button onClick={handleResetPlayed} style={{ background: '#f59e0b', color: '#000', padding: '8px 14px' }}>
              Alle Fragen wieder freischalten
            </button>
          </div>

          <div className="editor-forms-grid">
            <form className="editor-card" onSubmit={handleAddCategory}>
              <h3>Neue Kategorie (Board {editorBoard})</h3>
              <input
                placeholder="z. B. Legendäre Zitate"
                value={catTitle}
                onChange={(e) => setCatTitle(e.target.value)}
              />
              <button type="submit" style={{ background: '#22c55e', color: '#052e16', padding: '12px' }}>
                Kategorie anlegen
              </button>
            </form>

            <form className="editor-card" onSubmit={handleAddQuestion}>
              <h3>Neue Frage / Zitat hinzufügen</h3>
              <div className="editor-select-row">
                <select value={selectedCatId} onChange={(e) => setSelectedCatId(e.target.value)}>
                  {editorCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <select value={points} onChange={(e) => setPoints(e.target.value)} style={{ maxWidth: '130px' }}>
                  {editorPointOptions.map((p) => (
                    <option key={p} value={p}>{p} Pkt.</option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                placeholder="Frage oder Zitat eingeben..."
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
              />
              <input
                placeholder="Richtige Antwort (nur für dich sichtbar)"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
              />
              <button type="submit" style={{ background: '#38bdf8', color: '#082f49', padding: '12px' }}>
                Frage speichern
              </button>
            </form>
          </div>

          <div className="editor-categories-grid">
            {editorCategories.map((cat) => (
              <div key={cat.id} className="editor-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ color: '#38bdf8' }}>{cat.title}</h3>
                  <button onClick={() => handleDeleteCategory(cat.id)} className="btn-delete-small">
                    Kat. löschen
                  </button>
                </div>
                {questions
                  .filter((q) => q.category_id === cat.id)
                  .map((q) => (
                    <div key={q.id} className="editor-question-item">
                      <div className="editor-question-top">
                        <span>{q.points} Punkte {q.is_played ? '(gespielt)' : ''}</span>
                        <button onClick={() => handleDeleteQuestion(q.id)} className="btn-delete-small">
                          Löschen
                        </button>
                      </div>
                      <p>{q.question_text}</p>
                      <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Antwort: {q.answer_text}</p>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </div>
      ) : room.status === 'lobby' ? (
        <div className="host-lobby-box">
          <h2>Warte auf Spieler...</h2>
          <p style={{ color: '#94a3b8' }}>
            Gebt auf dem Handy den Raumcode <strong>{room.code}</strong> ein.
          </p>
          <div className="host-lobby-players">
            {players.map((p) => (
              <div key={p.id} className="lobby-player-chip">
                <span>{p.name}</span>
                <button onClick={() => removePlayer(p.id)} className="btn-delete-small">✕</button>
              </div>
            ))}
          </div>
          <button className="btn-correct" onClick={startGame} disabled={players.length === 0}>
            Spiel starten ({players.length} Spieler)
          </button>
        </div>
      ) : (
        <div className="board-wrapper">
          {boardCategories.length === 0 ? (
            <div className="host-lobby-box">
              <p>Noch keine Kategorien für Board {room.board_number} angelegt.</p>
              <button className="btn-primary" onClick={() => setActiveTab('editor')}>
                Jetzt Kategorien & Zitate eintragen
              </button>
            </div>
          ) : (
            <div className="jeopardy-grid">
              {boardCategories.map((cat) => (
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
          )}
        </div>
      )}

      {/* Scoreboard unten */}
      <footer className="scoreboard-bar">
        {players.map((p) => (
          <div
            key={p.id}
            className={`player-score-card ${p.id === room.active_player_id ? 'active-turn' : ''}`}
            onClick={() => selectActivePlayer(p.id)}
          >
            <div className="player-score-name">
              {p.id === room.active_player_id ? '🎯 ' : ''}
              {p.name}
            </div>
            <div className={`player-score-value ${p.score < 0 ? 'negative' : ''}`}>
              {p.score}
            </div>
            <div className="score-mini-controls" onClick={(e) => e.stopPropagation()}>
              <button className="score-mini-btn" onClick={() => updatePlayerScore(p.id, -50)}>-50</button>
              <button className="score-mini-btn" onClick={() => updatePlayerScore(p.id, 50)}>+50</button>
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