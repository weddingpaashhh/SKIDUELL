import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import '../styles/LieGame.css';

const WRITING_DURATION_MS = 180000; // 3 Minuten (02:59)
const USED_QUESTIONS_STORAGE_KEY = 'skiduell_lie_used_questions';
const MAX_ROUND_QUESTIONS = 12;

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

export default function LieGameHost({
  room,
  setRoom,
  players,
  setPlayers,
  profile,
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

  // Vom Host vorbereitete 12er-Playlist (Array von Question-IDs)
  const [selectedQueueIds, setSelectedQueueIds] = useState([]);

  // Host-Bearbeitung eingereichter Spieler-Antworten (Rechtschreibfehler korrigieren etc.)
  const [editingPlayerId, setEditingPlayerId] = useState(null);
  const [editingText, setEditingText] = useState('');

  const lieState = room?.lie_state || {};
  const phase = lieState.phase || 'lobby'; // 'writing' | 'curating' | 'voting' | 'reveal_votes' | 'reveal_authors'
  const submissions = lieState.submissions || {}; // { [playerId]: "LÜGE" }
  const options = lieState.options || []; // [{ id, text, authorId, isTruth }]
  const votes = lieState.votes || {}; // { [voterId]: optionId }
  const revealedIds = lieState.revealedIds || [];
  const pointsAwarded = Boolean(lieState.pointsAwarded);

  const activeQueueIds = Array.isArray(lieState.plannedQuestionIds) && lieState.plannedQuestionIds.length > 0
    ? lieState.plannedQuestionIds
    : selectedQueueIds;
  const totalRounds = activeQueueIds.length || MAX_ROUND_QUESTIONS;
  const currentRound = lieState.round || 1;

  useEffect(() => {
    fetchLieQuestions();
  }, []);

  useEffect(() => {
    if (Array.isArray(lieState.plannedQuestionIds) && lieState.plannedQuestionIds.length > 0 && selectedQueueIds.length === 0) {
      setSelectedQueueIds(lieState.plannedQuestionIds);
    }
  }, [lieState.plannedQuestionIds]);

  useEffect(() => {
    setEditingPlayerId(null);
    setEditingText('');
  }, [lieState.round, phase]);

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

  function getStoredUsedIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(USED_QUESTIONS_STORAGE_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  function saveStoredUsedIds(ids) {
    try {
      localStorage.setItem(USED_QUESTIONS_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // Ignorieren falls Storage voll
    }
  }

  async function fetchLieQuestions() {
    const { data, error } = await supabase
      .from('lie_questions')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      alert('DB-Fehler beim Laden der Fragen: ' + error.message);
      return;
    }
    const list = data || [];
    setLieQuestions(list);
    setSelectedQueueIds((prev) => prev.filter((id) => list.some((q) => q.id === id)));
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

  // --- HOST-BEARBEITUNG VON EINGEREICHTEN ANTWORTEN ---
  function startEditingSubmission(pId, currentText) {
    setEditingPlayerId(pId);
    setEditingText(currentText || '');
  }

  async function saveEditedSubmission(pId) {
    const cleaned = editingText.trim().toUpperCase();
    if (!cleaned) return;

    // Frischen State aus DB holen, damit keine zeitgleich eingereichte Antwort überschrieben wird
    const { data: freshRoom } = await supabase
      .from('rooms')
      .select('lie_state')
      .eq('id', room.id)
      .single();

    const latestState = freshRoom?.lie_state || lieState;
    const nextSubmissions = {
      ...(latestState.submissions || {}),
      [pId]: cleaned,
    };

    // Falls die Option bereits auf dem Board eingeblendet wurde, dort ebenfalls direkt aktualisieren
    const nextOptions = (latestState.options || []).map((opt) =>
      opt.authorId === pId ? { ...opt, text: cleaned } : opt
    );

    await updateLieState(
      {
        ...latestState,
        submissions: nextSubmissions,
        options: nextOptions,
      },
      room.status
    );

    setEditingPlayerId(null);
    setEditingText('');
  }

  // --- 12ER-PLAYLIST HELPER ---
  function toggleQuestionInQueue(questionId) {
    setSelectedQueueIds((prev) => {
      if (prev.includes(questionId)) {
        return prev.filter((id) => id !== questionId);
      }
      if (prev.length >= MAX_ROUND_QUESTIONS) {
        alert(`Du hast bereits ${MAX_ROUND_QUESTIONS} Fragen ausgewählt! Entferne erst eine, um eine andere zu wählen.`);
        return prev;
      }
      return [...prev, questionId];
    });
  }

  function moveQuestionInQueue(index, direction) {
    setSelectedQueueIds((prev) => {
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[targetIdx]] = [copy[targetIdx], copy[index]];
      return copy;
    });
  }

  function fillRandom12Queue() {
    const allUsedIds = new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds()]);
    const unused = lieQuestions.filter((q) => !allUsedIds.has(q.id));
    const pool = unused.length >= MAX_ROUND_QUESTIONS ? [...unused] : [...lieQuestions];

    if (pool.length === 0) {
      alert('Keine Fragen in der Datenbank vorhanden!');
      return;
    }

    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const pickedIds = pool.slice(0, MAX_ROUND_QUESTIONS).map((q) => q.id);
    setSelectedQueueIds(pickedIds);
  }

  async function startPlannedMatch() {
    let queueIds = [...selectedQueueIds];

    if (queueIds.length === 0) {
      const allUsedIds = new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds()]);
      const unused = lieQuestions.filter((q) => !allUsedIds.has(q.id));
      const pool = unused.length > 0 ? [...unused] : [...lieQuestions];
      if (pool.length === 0) {
        alert('Bitte lege erst Fragen im Fragen-Pool an!');
        setActiveTab('editor');
        return;
      }
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      queueIds = pool.slice(0, MAX_ROUND_QUESTIONS).map((q) => q.id);
      setSelectedQueueIds(queueIds);
    }

    const firstQuestion = lieQuestions.find((q) => q.id === queueIds[0]);
    if (!firstQuestion) {
      alert('Die erste ausgewählte Frage konnte nicht geladen werden.');
      return;
    }

    const allUsedIds = [...new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds(), firstQuestion.id])];
    saveStoredUsedIds(allUsedIds);
    setActiveTab('game');

    await updateLieState(
      {
        round: 1,
        totalRounds: queueIds.length,
        plannedQuestionIds: queueIds,
        phase: 'writing',
        questionId: firstQuestion.id,
        promptText: firstQuestion.prompt_text.toUpperCase(),
        truthText: firstQuestion.truth_text.toUpperCase(),
        endsAt: new Date(Date.now() + WRITING_DURATION_MS).toISOString(),
        submissions: {},
        options: [],
        votes: {},
        revealedIds: [],
        pointsAwarded: false,
        usedQuestionIds: allUsedIds,
      },
      'board'
    );
  }

  async function startNextPlannedRound(manualSingleQ = null) {
    if (manualSingleQ) {
      const allUsedIds = [...new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds(), manualSingleQ.id])];
      saveStoredUsedIds(allUsedIds);
      setActiveTab('game');

      await updateLieState(
        {
          round: 1,
          totalRounds: 1,
          plannedQuestionIds: [manualSingleQ.id],
          phase: 'writing',
          questionId: manualSingleQ.id,
          promptText: manualSingleQ.prompt_text.toUpperCase(),
          truthText: manualSingleQ.truth_text.toUpperCase(),
          endsAt: new Date(Date.now() + WRITING_DURATION_MS).toISOString(),
          submissions: {},
          options: [],
          votes: {},
          revealedIds: [],
          pointsAwarded: false,
          usedQuestionIds: allUsedIds,
        },
        'board'
      );
      return;
    }

    const nextRoundNum = currentRound + 1;
    if (nextRoundNum > activeQueueIds.length) {
      await endGameAndSaveStats();
      return;
    }

    const nextQuestionId = activeQueueIds[nextRoundNum - 1];
    const nextQ = lieQuestions.find((q) => q.id === nextQuestionId);
    if (!nextQ) {
      alert(`Frage #${nextRoundNum} wurde nicht gefunden.`);
      return;
    }

    const allUsedIds = [...new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds(), nextQ.id])];
    saveStoredUsedIds(allUsedIds);
    setActiveTab('game');

    await updateLieState(
      {
        ...lieState,
        round: nextRoundNum,
        totalRounds: activeQueueIds.length,
        plannedQuestionIds: activeQueueIds,
        phase: 'writing',
        questionId: nextQ.id,
        promptText: nextQ.prompt_text.toUpperCase(),
        truthText: nextQ.truth_text.toUpperCase(),
        endsAt: new Date(Date.now() + WRITING_DURATION_MS).toISOString(),
        submissions: {},
        options: [],
        votes: {},
        revealedIds: [],
        pointsAwarded: false,
        usedQuestionIds: allUsedIds,
      },
      'board'
    );
  }

  async function startCuratingPhase() {
    await updateLieState({
      ...lieState,
      phase: 'curating',
      options: [],
      votes: {},
      revealedIds: [],
      pointsAwarded: false,
    });
  }

  async function addSingleOptionToBoard(candidate) {
    if (options.some((o) => o.id === candidate.id)) return;
    const nextOptions = [...options, candidate];
    await updateLieState({
      ...lieState,
      phase: 'curating',
      options: nextOptions,
    });
  }

  async function addAllRemainingOptions(candidates) {
    const missing = candidates.filter((c) => !options.some((o) => o.id === c.id));
    if (missing.length === 0) return;
    await updateLieState({
      ...lieState,
      phase: 'curating',
      options: [...options, ...missing],
    });
  }

  async function openVotingForPlayers() {
    if (options.length < 2) {
      alert('Bitte blende erst mindestens 2 Antwortmöglichkeiten auf dem Board ein!');
      return;
    }
    await updateLieState({
      ...lieState,
      phase: 'voting',
      votes: {},
      revealedIds: [],
      pointsAwarded: false,
    });
  }

  async function showVotesStep() {
    await updateLieState({
      ...lieState,
      phase: 'reveal_votes',
    });
  }

  async function revealSingleOption(optId) {
    if (phase !== 'reveal_votes' && phase !== 'reveal_authors') return;
    if (revealedIds.includes(optId)) return;

    const targetOpt = options.find((o) => o.id === optId);
    const nextRevealed = [...revealedIds, optId];
    const allRevealed = nextRevealed.length >= options.length;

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
    const unrevealedLies = options.filter((o) => !o.isTruth && !revealedIds.includes(o.id));
    const truthOpt = options.find((o) => o.isTruth && !revealedIds.includes(o.id));
    const nextTarget = unrevealedLies[0] || truthOpt;
    if (nextTarget) {
      await revealSingleOption(nextTarget.id);
    }
  }

  async function calculateAndAwardRoundPoints() {
    const deltaMap = {};
    players.forEach((p) => {
      deltaMap[p.id] = 0;
    });

    Object.entries(votes).forEach(([voterId, chosenOptId]) => {
      const chosenOpt = options.find((o) => o.id === chosenOptId);
      if (!chosenOpt) return;

      if (chosenOpt.isTruth) {
        deltaMap[voterId] = (deltaMap[voterId] || 0) + 1;
      } else if (chosenOpt.authorId && chosenOpt.authorId !== voterId) {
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
    const { data, error } = await supabase
      .from('lie_questions')
      .insert({
        prompt_text: newPrompt.trim().toUpperCase(),
        truth_text: newTruth.trim().toUpperCase(),
      })
      .select()
      .single();
    if (error) {
      alert('Fehler beim Speichern: ' + error.message);
      return;
    }
    setNewPrompt('');
    setNewTruth('');
    await fetchLieQuestions();
    if (data && selectedQueueIds.length < MAX_ROUND_QUESTIONS) {
      setSelectedQueueIds((prev) => [...prev, data.id]);
    }
  }

  async function handleDeleteLieQuestion(id) {
    await supabase.from('lie_questions').delete().eq('id', id);
    setSelectedQueueIds((prev) => prev.filter((qId) => qId !== id));
    await fetchLieQuestions();
  }

  function resetPlayedQuestionsHistory() {
    saveStoredUsedIds([]);
    if (room?.id) {
      updateLieState({ ...lieState, usedQuestionIds: [] }, room.status);
    }
    alert('Gespielte Fragen wurden zurückgesetzt – alle Fragen sind wieder verfügbar.');
  }

  const allCandidates = [
    {
      id: 'truth',
      text: lieState.truthText || '',
      authorId: 'truth',
      authorName: 'WAHRHEIT',
      isTruth: true,
    },
    ...players
      .filter((p) => Boolean(submissions[p.id]?.trim()))
      .map((p) => ({
        id: `lie_${p.id}`,
        text: submissions[p.id].trim().toUpperCase(),
        authorId: p.id,
        authorName: p.name,
        isTruth: false,
      })),
  ];

  const allUsedIdsSet = new Set([...(lieState.usedQuestionIds || []), ...getStoredUsedIds()]);
  const unplayedCount = lieQuestions.filter((q) => !allUsedIdsSet.has(q.id)).length;
  const submittedCount = players.filter((p) => Boolean(submissions[p.id])).length;
  const votedCount = players.filter((p) => Boolean(votes[p.id])).length;
  const sortedLeaderboard = [...players].sort((a, b) => b.score - a.score);
  const isFinalRound = currentRound >= totalRounds;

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
            Show-Stage {room.status === 'board' ? `(${currentRound}/${totalRounds})` : ''}
          </button>
          <button
            className={activeTab === 'editor' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('editor')}
          >
            Runden-Auswahl ({selectedQueueIds.length}/{MAX_ROUND_QUESTIONS})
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

      {/* FRAGEN-EDITOR & 12ER-PLAYLIST TAB */}
      {activeTab === 'editor' ? (
        <div className="host-editor-container">
          <div className="editor-card" style={{ maxWidth: '960px', margin: '0 auto 20px', borderColor: '#38bdf8' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ color: '#38bdf8', margin: 0 }}>
                  🎯 Vorbereitete Runde: {selectedQueueIds.length} / {MAX_ROUND_QUESTIONS} Fragen ausgewählt
                </h3>
                <p style={{ color: '#94a3b8', fontSize: '0.82rem', margin: '4px 0 0' }}>
                  Klicke unten im Pool bis zu {MAX_ROUND_QUESTIONS} Fragen an. Diese werden auf der Show-Stage exakt in dieser Reihenfolge gespielt.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '7px 12px' }} onClick={fillRandom12Queue}>
                  🎲 12 zufällige wählen
                </button>
                <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '7px 12px' }} onClick={() => setSelectedQueueIds([])}>
                  Auswahl leeren
                </button>
                <button
                  type="button"
                  className="btn-correct"
                  style={{ fontSize: '0.85rem', padding: '8px 14px' }}
                  onClick={startPlannedMatch}
                  disabled={selectedQueueIds.length === 0}
                >
                  ▶ Diese {selectedQueueIds.length} Fragen starten
                </button>
              </div>
            </div>

            {selectedQueueIds.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '12px' }}>
                {selectedQueueIds.map((qId, idx) => {
                  const q = lieQuestions.find((item) => item.id === qId);
                  if (!q) return null;
                  return (
                    <div
                      key={qId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        background: 'rgba(15, 23, 42, 0.85)',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
                        <span style={{ background: '#0284c7', color: '#fff', fontWeight: 900, borderRadius: '6px', padding: '2px 8px', fontSize: '0.8rem' }}>
                          #{idx + 1}
                        </span>
                        <strong style={{ color: '#f8fafc', fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {q.prompt_text}
                        </strong>
                        <span style={{ color: '#22c55e', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          ({q.truth_text})
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                        <button type="button" className="score-mini-btn" onClick={() => moveQuestionInQueue(idx, -1)} disabled={idx === 0}>
                          ↑
                        </button>
                        <button type="button" className="score-mini-btn" onClick={() => moveQuestionInQueue(idx, 1)} disabled={idx === selectedQueueIds.length - 1}>
                          ↓
                        </button>
                        <button type="button" className="btn-delete-small" onClick={() => toggleQuestionInQueue(qId)}>
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form className="editor-card" onSubmit={handleAddLieQuestion} style={{ maxWidth: '960px', margin: '0 auto 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Neue „Wer lügt am besten?“-Frage anlegen</h3>
              <button type="button" className="btn-secondary" style={{ fontSize: '0.78rem', padding: '6px 10px' }} onClick={resetPlayedQuestionsHistory}>
                🔄 Gespielte zurücksetzen ({unplayedCount}/{lieQuestions.length} neu)
              </button>
            </div>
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
            {lieQuestions.map((q) => {
              const alreadyPlayed = allUsedIdsSet.has(q.id);
              const queueIndex = selectedQueueIds.indexOf(q.id);
              const isSelected = queueIndex !== -1;

              return (
                <div
                  key={q.id}
                  className="editor-card"
                  onClick={() => toggleQuestionInQueue(q.id)}
                  style={{
                    cursor: 'pointer',
                    opacity: alreadyPlayed && !isSelected ? 0.6 : 1,
                    borderColor: isSelected ? '#22c55e' : undefined,
                    background: isSelected ? 'rgba(22, 163, 74, 0.14)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ color: isSelected ? '#4ade80' : alreadyPlayed ? '#94a3b8' : '#38bdf8' }}>
                      {isSelected ? `✓ #${queueIndex + 1} · ` : alreadyPlayed ? '✓ ' : ''}
                      {q.prompt_text}
                    </strong>
                    <div style={{ display: 'flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={isSelected ? 'btn-correct' : 'score-mini-btn'}
                        style={{ padding: '4px 9px', fontSize: '0.78rem' }}
                        onClick={() => toggleQuestionInQueue(q.id)}
                      >
                        {isSelected ? `Platz #${queueIndex + 1}` : '+ Wählen'}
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
              );
            })}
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
            <button className="btn-secondary" onClick={() => setActiveTab('editor')}>
              Neue 12 Fragen auswählen
            </button>
            <button className="btn-primary" onClick={() => navigate('/')}>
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
              12 Fragen auswählen ({selectedQueueIds.length}/{MAX_ROUND_QUESTIONS})
            </button>
            <button className="btn-correct" onClick={startPlannedMatch} disabled={players.length === 0}>
              {selectedQueueIds.length > 0
                ? `${selectedQueueIds.length}er-Runde starten (${players.length} Spieler)`
                : `12er-Runde zufällig starten (${players.length} Spieler)`}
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
              <div className="lie-round-tag">RUNDE {currentRound} / {totalRounds}</div>
              <div className="lie-prompt-heading">{lieState.promptText}</div>
            </div>

            <div className="lie-logo-box">
              <div className="lie-logo-badge">
                <span>🤥 WER LÜGT</span>
                <span>AM BESTEN? 🧐</span>
              </div>
            </div>
          </div>

          {/* MITTELTEIL */}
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

              {/* HOST-ONLY LIVE-EINSICHT & RECHTSCHREIBKORREKTUR */}
              <div
                style={{
                  width: '100%',
                  maxWidth: '680px',
                  background: 'rgba(15, 23, 42, 0.78)',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#93c5fd', fontWeight: 800 }}>
                  <span>🔒 HOST-ANSICHT (LIVE-EINGÄNGE & KORREKTUR)</span>
                  <span style={{ color: '#4ade80' }}>WAHRHEIT: {lieState.truthText}</span>
                </div>

                {players.map((p) => {
                  const subText = submissions[p.id] || '';
                  const isEditing = editingPlayerId === p.id;

                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        background: 'rgba(30, 41, 59, 0.7)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <strong style={{ color: '#38bdf8', minWidth: '95px' }}>{p.name}:</strong>

                      {isEditing ? (
                        <div style={{ display: 'flex', flex: 1, gap: '6px' }}>
                          <input
                            className="lie-text-input"
                            style={{ padding: '5px 9px', fontSize: '0.84rem', flex: 1 }}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveEditedSubmission(p.id);
                              } else if (e.key === 'Escape') {
                                setEditingPlayerId(null);
                              }
                            }}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="btn-correct"
                            style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                            onClick={() => saveEditedSubmission(p.id)}
                          >
                            ✔
                          </button>
                          <button
                            type="button"
                            className="btn-delete-small"
                            onClick={() => setEditingPlayerId(null)}
                          >
                            ✕
                          </button>
                        </div>
                      ) : subText ? (
                        <div style={{ display: 'flex', flex: 1, justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: '#f8fafc', fontWeight: 700 }}>{subText}</span>
                          <button
                            type="button"
                            className="score-mini-btn"
                            style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                            onClick={() => startEditingSubmission(p.id, subText)}
                            title="Rechtschreibfehler korrigieren"
                          >
                            ✏️ Bearbeiten
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: '#64748b', fontStyle: 'italic', flex: 1 }}>schreibt noch...</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="lie-host-action-bar">
                <span style={{ color: '#94a3b8', fontSize: '0.88rem' }}>
                  Eingereicht: {submittedCount} / {players.length}
                </span>
                <button className="btn-primary" onClick={startCuratingPhase}>
                  Antworten einzeln einblenden →
                </button>
              </div>
            </div>
          ) : (
            <div className="lie-options-area">
              {/* BEREITS AUF DEM BOARD EINGEBLENDETE ANTWORTEN */}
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
                    </div>
                  );
                })}
              </div>

              {/* HOST-AUSWAHLBOX ZUM EINZELNEN EINBLENDEN & BEARBEITEN (nur während phase === 'curating') */}
              {phase === 'curating' && (
                <div style={{
                  background: 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  borderRadius: '14px',
                  padding: '12px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '0.84rem', color: '#93c5fd', fontWeight: 700 }}>
                      Klicke eine Antwort an, um sie in deiner Wunsch-Reihenfolge einzublenden ({options.length}/{allCandidates.length}):
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                      onClick={() => addAllRemainingOptions(allCandidates)}
                    >
                      Alle restlichen einblenden
                    </button>
                  </div>

                  {/* Inline-Editor falls der Host in der Curating-Phase noch etwas korrigiert */}
                  {editingPlayerId && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#1e293b', padding: '8px 10px', borderRadius: '10px' }}>
                      <span style={{ fontSize: '0.8rem', color: '#38bdf8', fontWeight: 800 }}>
                        Korrektur ({players.find((p) => p.id === editingPlayerId)?.name}):
                      </span>
                      <input
                        className="lie-text-input"
                        style={{ padding: '6px 10px', fontSize: '0.85rem', flex: 1 }}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveEditedSubmission(editingPlayerId);
                          } else if (e.key === 'Escape') {
                            setEditingPlayerId(null);
                          }
                        }}
                        autoFocus
                      />
                      <button type="button" className="btn-correct" style={{ padding: '6px 12px', fontSize: '0.8rem' }} onClick={() => saveEditedSubmission(editingPlayerId)}>
                        Speichern
                      </button>
                      <button type="button" className="btn-delete-small" onClick={() => setEditingPlayerId(null)}>
                        ✕
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {allCandidates.map((cand) => {
                      const alreadyShown = options.some((o) => o.id === cand.id);
                      return (
                        <div key={cand.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            disabled={alreadyShown}
                            onClick={() => addSingleOptionToBoard(cand)}
                            style={{
                              padding: '8px 12px',
                              borderRadius: '10px',
                              border: cand.isTruth ? '1px solid #22c55e' : '1px solid #475569',
                              background: alreadyShown ? 'rgba(30, 41, 59, 0.4)' : cand.isTruth ? 'rgba(22, 163, 74, 0.22)' : '#1e293b',
                              color: alreadyShown ? '#64748b' : '#f8fafc',
                              fontSize: '0.82rem',
                              fontWeight: 800,
                              cursor: alreadyShown ? 'default' : 'pointer',
                            }}
                          >
                            {alreadyShown ? '✓ ' : '+ '}
                            [{cand.authorName}] {cand.text}
                          </button>

                          {!cand.isTruth && (
                            <button
                              type="button"
                              className="score-mini-btn"
                              style={{ padding: '7px 8px', fontSize: '0.78rem' }}
                              onClick={() => startEditingSubmission(cand.authorId, cand.text)}
                              title="Antwort bearbeiten"
                            >
                              ✏️
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* HOST STEUERUNG UNTER DEN ANTWORTEN */}
              <div className="lie-host-action-bar">
                {phase === 'curating' && (
                  <button className="btn-correct" onClick={openVotingForPlayers} disabled={options.length < 2}>
                    Voting für Spieler freigeben →
                  </button>
                )}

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
                    ) : isFinalRound ? (
                      <button
                        style={{ background: '#f59e0b', color: '#000', padding: '10px 16px', fontWeight: 900 }}
                        onClick={endGameAndSaveStats}
                      >
                        🏆 Zur Siegerehrung ({currentRound}/{totalRounds} fertig)
                      </button>
                    ) : (
                      <button className="btn-primary" onClick={() => startNextPlannedRound(null)}>
                        Nächste Runde ({currentRound + 1}/{totalRounds}) →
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