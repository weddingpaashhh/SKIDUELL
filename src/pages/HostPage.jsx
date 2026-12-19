import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { playSound } from '../utils/sound';
import { useRoomWebRTC } from '../hooks/useRoomWebRTC';
import LieGameHost from '../components/LieGameHost';
import AudioWaveformPlayer from '../components/AudioWaveformPlayer';
import { ArcadeMusicDock } from '../components/LobbyWaitingRoom';
import '../styles/HostPage.css';

const PRIMARY_DURATION_MS = 30000;
const STEAL_DURATION_MS = 10000;
const BASE_TIERS = [100, 200, 300, 500];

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

export default function HostPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const soundEnabled = profile?.sound_enabled ?? true;

  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [questions, setQuestions] = useState([]);

  // Tabs: 'game' | 'builder' | 'editor'
  const [activeTab, setActiveTab] = useState('game');

  // Spiel-States
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [zoomedImageUrl, setZoomedImageUrl] = useState(null);
  const [timerProgress, setTimerProgress] = useState(100);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [statsSaved, setStatsSaved] = useState(false);
  const timeoutTriggeredRef = useRef(false);
  const lastStatusRef = useRef(null);

  // Builder & Editor States (gemeinsamer Pool für beide Boards!)
  const [builderBoard, setBuilderBoard] = useState(1);
  const [catTitle, setCatTitle] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [points, setPoints] = useState(100);
  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');
  const [uploadingAudio, setUploadingAudio] = useState(false);

  // Edit-Modal States (Kategorie & Frage bearbeiten)
  const [editingCategory, setEditingCategory] = useState(null);
  const [savingCategory, setSavingCategory] = useState(false);

  const [editingQuestion, setEditingQuestion] = useState(null);
  const [uploadingEditImage, setUploadingEditImage] = useState(false);
  const [uploadingEditAudio, setUploadingEditAudio] = useState(false);
  const [savingQuestion, setSavingQuestion] = useState(false);

  // WebRTC Kameras (Host-ID: 'host')
  const { localStream: hostStream, remoteStreams, isCamOn: isHostCamOn, toggleCamera: toggleHostCam } = useRoomWebRTC(
    room?.id,
    'host',
    true
  );

  useEffect(() => {
    fetchAll();

    const syncInterval = setInterval(async () => {
      const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
      if (roomData) {
        if (roomData.status === 'steal_buzzed' && lastStatusRef.current !== 'steal_buzzed') {
          playSound('buzz', soundEnabled);
        }
        lastStatusRef.current = roomData.status;
        setRoom(roomData);
        fetchPlayers(roomData.id);
      }
    }, 1000);

    return () => clearInterval(syncInterval);
  }, [code, soundEnabled, profile?.id]);

  useEffect(() => {
    if (room?.active_question_id && questions.length > 0) {
      const found = questions.find((q) => q.id === room.active_question_id);
      if (found) setActiveQuestion(found);
    } else if (!room?.active_question_id) {
      setActiveQuestion(null);
      setZoomedImageUrl(null);
    }
  }, [room?.active_question_id, questions]);

  useEffect(() => {
    if (!room?.id) return;

    const channel = supabase
      .channel(`host_room_${room.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, (payload) => {
        if (payload.new.status === 'steal_buzzed' && lastStatusRef.current !== 'steal_buzzed') {
          playSound('buzz', soundEnabled);
        }
        lastStatusRef.current = payload.new.status;
        setRoom(payload.new);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${room.id}` }, () => {
        fetchPlayers(room.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => {
        fetchQuestionsAndCategories();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'questions' }, () => {
        fetchQuestionsAndCategories();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id, soundEnabled]);

  // Timer für 30s Erstantwort & 10s Steal
  useEffect(() => {
    timeoutTriggeredRef.current = false;

    if (room?.status === 'primary_answer' && room?.answer_ends_at) {
      const interval = setInterval(() => {
        const remaining = new Date(room.answer_ends_at).getTime() - Date.now();
        const pct = Math.max(0, Math.min(100, (remaining / PRIMARY_DURATION_MS) * 100));
        const secs = Math.max(0, Math.ceil(remaining / 1000));
        setTimerProgress(pct);
        setSecondsLeft(secs);

        if (remaining <= 0 && !timeoutTriggeredRef.current) {
          timeoutTriggeredRef.current = true;
          clearInterval(interval);
          handlePrimaryWrong();
        }
      }, 100);
      return () => clearInterval(interval);
    }

    if (room?.status === 'steal_open' && room?.steal_ends_at) {
      const interval = setInterval(() => {
        const remaining = new Date(room.steal_ends_at).getTime() - Date.now();
        const pct = Math.max(0, Math.min(100, (remaining / STEAL_DURATION_MS) * 100));
        const secs = Math.max(0, Math.ceil(remaining / 1000));
        setTimerProgress(pct);
        setSecondsLeft(secs);

        if (secs <= 3 && secs > 0) {
          playSound('tick', soundEnabled);
        }

        if (remaining <= 0 && !timeoutTriggeredRef.current) {
          timeoutTriggeredRef.current = true;
          clearInterval(interval);
          handleStealTimeout();
        }
      }, 200);
      return () => clearInterval(interval);
    }

    setTimerProgress(100);
    setSecondsLeft(0);
  }, [room?.status, room?.answer_ends_at, room?.steal_ends_at]);

  async function fetchAll() {
    const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
    if (!roomData) {
      alert('Raum nicht gefunden.');
      navigate('/');
      return;
    }

    // Host-Check: Nur der Ersteller (host_id) darf die Host-Seite öffnen
    if (roomData.host_id && roomData.host_id !== profile?.id) {
      alert('Nur der Host darf diesen Raum steuern!');
      navigate('/');
      return;
    }

    lastStatusRef.current = roomData.status;
    setRoom(roomData);
    await fetchPlayers(roomData.id);
    await fetchQuestionsAndCategories();
  }

  async function fetchPlayers(roomId) {
    const { data } = await supabase
      .from('players')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });
    if (data) setPlayers(data);
    return data || [];
  }

  async function fetchQuestionsAndCategories() {
    const { data: cats } = await supabase.from('categories').select('*').order('sort_order', { ascending: true });
    const allCats = cats || [];
    setCategories(allCats);

    const { data: qs } = await supabase.from('questions').select('*').order('points', { ascending: true });
    setQuestions(qs || []);

    if (allCats.length && !allCats.some((c) => c.id === selectedCatId)) {
      setSelectedCatId(allCats[0].id);
    }
  }

  // --- TEAM & LOBBY HELPER ---
  async function toggleTeamMode(enabled) {
    const { data } = await supabase
      .from('rooms')
      .update({ is_team_mode: enabled })
      .eq('id', room.id)
      .select()
      .single();
    if (data) setRoom(data);
  }

  async function assignPlayerTeam(playerId, teamNum) {
    setPlayers((prev) => prev.map((p) => (p.id === playerId ? { ...p, team_number: teamNum } : p)));
    await supabase.from('players').update({ team_number: teamNum }).eq('id', playerId);
  }

  async function kickPlayer(playerId) {
    setPlayers((prev) => prev.filter((p) => p.id !== playerId));
    await supabase.from('players').delete().eq('id', playerId);
  }

  function getActiveTeamsList(playerList) {
    const teamNums = [...new Set(playerList.map((p) => p.team_number || 1))].sort((a, b) => a - b);
    return teamNums.map((num) => {
      const members = playerList.filter((p) => (p.team_number || 1) === num);
      const score = members[0]?.score ?? 0;
      return { teamNumber: num, members, score };
    });
  }

  // --- ÜBERGREIFENDER BOARD-BUILDER & MIXER ---
  function getSelectedIdsForBoard(bNum) {
    const raw = bNum === 1 ? room?.board1_category_ids : room?.board2_category_ids;
    if (raw && raw.length > 0) {
      return raw.filter((id) => categories.some((c) => c.id === id));
    }
    if (bNum === 1) {
      return categories.slice(0, 6).map((c) => c.id);
    }
    return categories.slice(6, 12).length > 0
      ? categories.slice(6, 12).map((c) => c.id)
      : categories.slice(0, 6).map((c) => c.id);
  }

  async function updateSelectedBoardCategories(bNum, newIds) {
    const field = bNum === 1 ? 'board1_category_ids' : 'board2_category_ids';
    const { data } = await supabase
      .from('rooms')
      .update({ [field]: newIds })
      .eq('id', room.id)
      .select()
      .single();
    if (data) setRoom(data);
  }

  async function toggleCategoryInBoard(bNum, catId) {
    const current = getSelectedIdsForBoard(bNum);
    if (current.includes(catId)) {
      await updateSelectedBoardCategories(bNum, current.filter((id) => id !== catId));
    } else if (current.length < 6) {
      await updateSelectedBoardCategories(bNum, [...current, catId]);
    } else {
      alert('Es sind bereits 6 Kategorien ausgewählt! Entferne oder tausche erst eine aus.');
    }
  }

  async function swapSingleCategory(bNum, oldCatId) {
    const current = getSelectedIdsForBoard(bNum);
    const pool = categories.filter((c) => !current.includes(c.id));
    if (pool.length === 0) {
      alert('Keine weiteren Kategorien im Pool vorhanden!');
      return;
    }
    const randomReplacement = pool[Math.floor(Math.random() * pool.length)];
    const updated = current.map((id) => (id === oldCatId ? randomReplacement.id : id));
    await updateSelectedBoardCategories(bNum, updated);
  }

  async function shuffleEntireBoard(bNum) {
    const pool = [...categories];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picked = pool.slice(0, 6).map((c) => c.id);
    await updateSelectedBoardCategories(bNum, picked);
  }

  // --- SPIEL-LOGIK ---
  const boardMultiplier = room?.board_number === 2 ? 2 : 1;

  async function startGame() {
    const currentPlayers = await fetchPlayers(room.id);
    if (!currentPlayers.length) {
      alert('Es muss mindestens 1 Spieler in der Lobby sein!');
      return;
    }

    if (room.is_team_mode) {
      await supabase.from('players').update({ score: 0 }).eq('room_id', room.id);
    }

    const firstPlayerId = currentPlayers[0].id;
    const teams = getActiveTeamsList(currentPlayers);
    const firstTeamNum = teams[0]?.teamNumber || 1;

    setActiveTab('game');
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: 'board',
        active_player_id: firstPlayerId,
        active_team: firstTeamNum,
        buzzed_player_id: null,
        buzzed_team: null,
        steal_attempted_ids: [],
      })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Spielstart: ' + error.message);
      return;
    }
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function switchBoard(newBoard) {
    const { data, error } = await supabase
      .from('rooms')
      .update({ board_number: newBoard, status: 'board' })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Board-Wechsel: ' + error.message);
      return;
    }
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function selectActiveTurn(playerId, teamNum) {
    const { data } = await supabase
      .from('rooms')
      .update({
        active_player_id: playerId || room.active_player_id,
        active_team: teamNum || room.active_team,
      })
      .eq('id', room.id)
      .select()
      .single();
    if (data) setRoom(data);
  }

  async function updateTurnPoints(playerId, teamNum, delta) {
    if (room.is_team_mode) {
      const teamMembers = players.filter((p) => (p.team_number || 1) === teamNum);
      if (!teamMembers.length) return;
      const newScore = (teamMembers[0].score ?? 0) + delta;

      setPlayers((prev) =>
        prev.map((p) => ((p.team_number || 1) === teamNum ? { ...p, score: newScore } : p))
      );

      await supabase
        .from('players')
        .update({ score: newScore })
        .eq('room_id', room.id)
        .eq('team_number', teamNum);
    } else {
      if (!playerId) return;
      const { data: freshPlayer } = await supabase
        .from('players')
        .select('score')
        .eq('id', playerId)
        .single();
      const baseScore = freshPlayer ? freshPlayer.score : (players.find((p) => p.id === playerId)?.score ?? 0);
      const newScore = baseScore + delta;

      setPlayers((prev) =>
        prev.map((p) => (p.id === playerId ? { ...p, score: newScore } : p))
      );

      await supabase.from('players').update({ score: newScore }).eq('id', playerId);
    }
  }

  async function openQuestion(question) {
    setActiveQuestion(question);
    setZoomedImageUrl(null);
    const currentTurnPlayerId = room.active_player_id || players[0]?.id || null;
    const currentTurnTeam = room.active_team || 1;

    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: 'primary_answer',
        active_player_id: currentTurnPlayerId,
        active_team: currentTurnTeam,
        active_question_id: question.id,
        buzzed_player_id: null,
        buzzed_team: null,
        answer_ends_at: null, // startet OHNE Timer!
        steal_ends_at: null,
        steal_attempted_ids: [],
      })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Öffnen der Frage: ' + error.message);
      return;
    }
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function startPrimaryTimer() {
    if (!room || room.status !== 'primary_answer') return;
    timeoutTriggeredRef.current = false;
    const answerEndsAt = new Date(Date.now() + PRIMARY_DURATION_MS).toISOString();

    const { data, error } = await supabase
      .from('rooms')
      .update({ answer_ends_at: answerEndsAt })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Starten des Timers: ' + error.message);
      return;
    }
    if (data) setRoom(data);
  }

  async function stopPrimaryTimer() {
    if (!room || room.status !== 'primary_answer') return;
    timeoutTriggeredRef.current = false;

    const { data, error } = await supabase
      .from('rooms')
      .update({ answer_ends_at: null })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Stoppen des Timers: ' + error.message);
      return;
    }
    if (data) setRoom(data);
  }

  async function getNextTurnFromDb() {
    const freshPlayers = await fetchPlayers(room.id);
    if (!freshPlayers.length) return { nextPlayerId: null, nextTeam: 1 };

    if (room.is_team_mode) {
      const teams = getActiveTeamsList(freshPlayers);
      const idx = teams.findIndex((t) => t.teamNumber === room.active_team);
      const nextTeamObj = idx === -1 ? teams[0] : teams[(idx + 1) % teams.length];
      return {
        nextPlayerId: nextTeamObj.members[0]?.id || freshPlayers[0].id,
        nextTeam: nextTeamObj.teamNumber,
      };
    } else {
      const idx = freshPlayers.findIndex((p) => p.id === room.active_player_id);
      const nextP = idx === -1 ? freshPlayers[0] : freshPlayers[(idx + 1) % freshPlayers.length];
      return {
        nextPlayerId: nextP.id,
        nextTeam: nextP.team_number || 1,
      };
    }
  }

  async function handlePrimaryCorrect() {
    if (!activeQuestion) return;
    playSound('correct', soundEnabled);
    const effectivePoints = activeQuestion.points * boardMultiplier;
    await updateTurnPoints(room.active_player_id, room.active_team, effectivePoints);

    const { data } = await supabase
      .from('rooms')
      .update({
        status: 'reveal',
        answer_ends_at: null,
        steal_ends_at: null,
      })
      .eq('id', room.id)
      .select()
      .single();

    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function handlePrimaryWrong() {
    if (!activeQuestion) return;
    playSound('wrong', soundEnabled);
    const effectivePoints = activeQuestion.points * boardMultiplier;
    const penalty = Math.floor(effectivePoints / 2);
    await updateTurnPoints(room.active_player_id, room.active_team, -penalty);

    const freshPlayers = await fetchPlayers(room.id);
    const eligibleStealers = room.is_team_mode
      ? freshPlayers.filter((p) => (p.team_number || 1) !== room.active_team)
      : freshPlayers.filter((p) => p.id !== room.active_player_id);

    if (eligibleStealers.length === 0) {
      const { data } = await supabase
        .from('rooms')
        .update({ status: 'reveal', answer_ends_at: null, steal_ends_at: null })
        .eq('id', room.id)
        .select()
        .single();
      if (data) {
        lastStatusRef.current = data.status;
        setRoom(data);
      }
      return;
    }

    const stealEndsAt = new Date(Date.now() + STEAL_DURATION_MS).toISOString();
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: 'steal_open',
        answer_ends_at: null,
        steal_ends_at: stealEndsAt,
        buzzed_player_id: null,
        buzzed_team: null,
        steal_attempted_ids: [],
      })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Öffnen des Steals: ' + error.message);
      return;
    }
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function handleStealTimeout() {
    if (room?.status !== 'steal_open') return;
    playSound('wrong', soundEnabled);
    const { data } = await supabase
      .from('rooms')
      .update({ status: 'reveal', steal_ends_at: null })
      .eq('id', room.id)
      .select()
      .single();
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function handleStealCorrect() {
    if (!activeQuestion || !room.buzzed_player_id) return;
    playSound('correct', soundEnabled);
    const stealer = players.find((p) => p.id === room.buzzed_player_id);
    const stealerTeam = stealer?.team_number || 1;
    const effectivePoints = activeQuestion.points * boardMultiplier;
    const stealReward = Math.floor(effectivePoints / 2);

    await updateTurnPoints(room.buzzed_player_id, stealerTeam, stealReward);

    if (stealer?.profile_id) {
      const { data: prof } = await supabase.from('profiles').select('steals_won').eq('id', stealer.profile_id).single();
      if (prof) {
        await supabase.from('profiles').update({ steals_won: (prof.steals_won || 0) + 1 }).eq('id', stealer.profile_id);
      }
    }

    const { data } = await supabase
      .from('rooms')
      .update({
        status: 'reveal',
        answer_ends_at: null,
        steal_ends_at: null,
      })
      .eq('id', room.id)
      .select()
      .single();

    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function handleStealWrong() {
    if (!activeQuestion || !room.buzzed_player_id) return;
    playSound('wrong', soundEnabled);
    const failedStealer = players.find((p) => p.id === room.buzzed_player_id);
    const failedTeam = failedStealer?.team_number || 1;
    const effectivePoints = activeQuestion.points * boardMultiplier;
    const penalty = Math.floor(effectivePoints / 2);

    await updateTurnPoints(room.buzzed_player_id, failedTeam, -penalty);

    const freshPlayers = await fetchPlayers(room.id);
    const newlyBlockedIds = room.is_team_mode
      ? freshPlayers.filter((p) => (p.team_number || 1) === failedTeam).map((p) => p.id)
      : [room.buzzed_player_id];

    const updatedAttempts = [...new Set([...(room.steal_attempted_ids || []), ...newlyBlockedIds])];

    const remainingStealers = room.is_team_mode
      ? freshPlayers.filter((p) => (p.team_number || 1) !== room.active_team && !updatedAttempts.includes(p.id))
      : freshPlayers.filter((p) => p.id !== room.active_player_id && !updatedAttempts.includes(p.id));

    if (remainingStealers.length > 0) {
      const stealEndsAt = new Date(Date.now() + STEAL_DURATION_MS).toISOString();
      const { data } = await supabase
        .from('rooms')
        .update({
          status: 'steal_open',
          buzzed_player_id: null,
          buzzed_team: null,
          steal_ends_at: stealEndsAt,
          steal_attempted_ids: updatedAttempts,
        })
        .eq('id', room.id)
        .select()
        .single();

      if (data) {
        lastStatusRef.current = data.status;
        setRoom(data);
      }
    } else {
      const { data } = await supabase
        .from('rooms')
        .update({
          status: 'reveal',
          buzzed_player_id: null,
          buzzed_team: null,
          steal_ends_at: null,
          steal_attempted_ids: updatedAttempts,
        })
        .eq('id', room.id)
        .select()
        .single();
      if (data) {
        lastStatusRef.current = data.status;
        setRoom(data);
      }
    }
  }

  async function finishQuestion(nextPlayerId, nextTeam) {
    const currentPlayed = room.played_question_ids || [];
    const updatedPlayed =
      activeQuestion && !currentPlayed.includes(activeQuestion.id)
        ? [...currentPlayed, activeQuestion.id]
        : currentPlayed;

    setActiveQuestion(null);
    setZoomedImageUrl(null);
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: 'board',
        active_question_id: null,
        buzzed_player_id: null,
        buzzed_team: null,
        answer_ends_at: null,
        steal_ends_at: null,
        steal_attempted_ids: [],
        active_player_id: nextPlayerId || room.active_player_id,
        active_team: nextTeam || room.active_team,
        played_question_ids: updatedPlayed,
      })
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      alert('Fehler beim Abschließen der Frage: ' + error.message);
      return;
    }
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }
  }

  async function endGameAndSaveStats() {
    playSound('win', soundEnabled);
    setZoomedImageUrl(null);
    const { data } = await supabase
      .from('rooms')
      .update({ status: 'finished' })
      .eq('id', room.id)
      .select()
      .single();
    if (data) {
      lastStatusRef.current = data.status;
      setRoom(data);
    }

    if (statsSaved || players.length === 0) return;
    setStatsSaved(true);

    const maxScore = Math.max(...players.map((p) => p.score));
    for (const p of players) {
      if (!p.profile_id) continue;
      const { data: prof } = await supabase.from('profiles').select('*').eq('id', p.profile_id).single();
      if (!prof) continue;

      const isWinner = p.score === maxScore && maxScore > 0;
      await supabase
        .from('profiles')
        .update({
          games_played: (prof.games_played || 0) + 1,
          wins: (prof.wins || 0) + (isWinner ? 1 : 0),
          total_points: (prof.total_points || 0) + Math.max(0, p.score),
        })
        .eq('id', p.profile_id);
    }
  }

  // --- EDITOR-LOGIK ---
  async function handleAddCategory(e) {
    e.preventDefault();
    if (!catTitle.trim()) return;
    const { data, error } = await supabase
      .from('categories')
      .insert({ title: catTitle.trim(), board_number: 1, sort_order: categories.length })
      .select()
      .single();

    if (error) {
      alert('Fehler beim Anlegen der Kategorie: ' + error.message);
      return;
    }

    setCatTitle('');
    if (data) {
      setCategories((prev) => [...prev, data]);
      setSelectedCatId(data.id);
    }
    await fetchQuestionsAndCategories();
  }

  function openEditCategoryModal(cat) {
    setEditingCategory({
      id: cat.id,
      title: cat.title || '',
    });
  }

  async function handleUpdateCategory(e) {
    e.preventDefault();
    if (!editingCategory || !editingCategory.title.trim()) {
      alert('Bitte gib einen Kategorienamen ein!');
      return;
    }

    setSavingCategory(true);
    const { data, error } = await supabase
      .from('categories')
      .update({ title: editingCategory.title.trim() })
      .eq('id', editingCategory.id)
      .select()
      .single();

    setSavingCategory(false);

    if (error) {
      alert('Fehler beim Aktualisieren der Kategorie: ' + error.message);
      return;
    }

    if (data) {
      setCategories((prev) => prev.map((c) => (c.id === data.id ? data : c)));
    }
    setEditingCategory(null);
    await fetchQuestionsAndCategories();
  }

  async function handleDeleteCategory(catId) {
    const { error } = await supabase.from('categories').delete().eq('id', catId);
    if (error) {
      alert('Fehler beim Löschen der Kategorie: ' + error.message);
      return;
    }
    await fetchQuestionsAndCategories();
  }

  async function handleQuestionImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('question-images')
      .upload(filePath, file, { upsert: true });

    if (uploadError) {
      setUploadingImage(false);
      alert('Fehler beim Bild-Upload: ' + uploadError.message);
      return;
    }

    const { data } = supabase.storage.from('question-images').getPublicUrl(filePath);
    setImageUrl(data.publicUrl);
    setUploadingImage(false);
    e.target.value = '';
  }

  async function handleQuestionAudioUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingAudio(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('question-images')
      .upload(filePath, file, { upsert: true });

    if (uploadError) {
      setUploadingAudio(false);
      alert('Fehler beim Audio-Upload: ' + uploadError.message);
      return;
    }

    const { data } = supabase.storage.from('question-images').getPublicUrl(filePath);
    setAudioUrl(data.publicUrl);
    setUploadingAudio(false);
    e.target.value = '';
  }

  async function handleAddQuestion(e) {
    e.preventDefault();
    const targetCategoryId = selectedCatId || categories[0]?.id;
    if (!targetCategoryId) {
      alert('Bitte lege zuerst eine Kategorie an!');
      return;
    }
    if (!questionText.trim() || !answerText.trim()) {
      alert('Bitte Frage und richtige Antwort ausfüllen!');
      return;
    }

    const { data, error } = await supabase
      .from('questions')
      .insert({
        category_id: targetCategoryId,
        points: Number(points),
        question_text: questionText.trim(),
        answer_text: answerText.trim(),
        image_url: imageUrl.trim() || null,
        audio_url: audioUrl.trim() || null,
      })
      .select()
      .single();

    if (error) {
      alert('Fehler beim Speichern der Frage: ' + error.message);
      return;
    }

    if (data) {
      setQuestions((prev) => [...prev, data]);
    }
    setQuestionText('');
    setAnswerText('');
    setImageUrl('');
    setAudioUrl('');
    await fetchQuestionsAndCategories();
  }

  function openEditQuestionModal(q) {
    setEditingQuestion({
      id: q.id,
      category_id: q.category_id,
      points: q.points,
      question_text: q.question_text || '',
      answer_text: q.answer_text || '',
      image_url: q.image_url || '',
      audio_url: q.audio_url || '',
    });
  }

  async function handleEditQuestionImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingEditImage(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('question-images')
      .upload(filePath, file, { upsert: true });

    if (uploadError) {
      setUploadingEditImage(false);
      alert('Fehler beim Bild-Upload: ' + uploadError.message);
      return;
    }

    const { data } = supabase.storage.from('question-images').getPublicUrl(filePath);
    setEditingQuestion((prev) => (prev ? { ...prev, image_url: data.publicUrl } : prev));
    setUploadingEditImage(false);
    e.target.value = '';
  }

  async function handleEditQuestionAudioUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingEditAudio(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('question-images')
      .upload(filePath, file, { upsert: true });

    if (uploadError) {
      setUploadingEditAudio(false);
      alert('Fehler beim Audio-Upload: ' + uploadError.message);
      return;
    }

    const { data } = supabase.storage.from('question-images').getPublicUrl(filePath);
    setEditingQuestion((prev) => (prev ? { ...prev, audio_url: data.publicUrl } : prev));
    setUploadingEditAudio(false);
    e.target.value = '';
  }

  async function handleUpdateQuestion(e) {
    e.preventDefault();
    if (!editingQuestion) return;
    if (!editingQuestion.question_text.trim() || !editingQuestion.answer_text.trim()) {
      alert('Bitte Frage und richtige Antwort ausfüllen!');
      return;
    }

    setSavingQuestion(true);
    const { data, error } = await supabase
      .from('questions')
      .update({
        category_id: editingQuestion.category_id,
        points: Number(editingQuestion.points),
        question_text: editingQuestion.question_text.trim(),
        answer_text: editingQuestion.answer_text.trim(),
        image_url: editingQuestion.image_url.trim() || null,
        audio_url: editingQuestion.audio_url.trim() || null,
      })
      .eq('id', editingQuestion.id)
      .select()
      .single();

    setSavingQuestion(false);

    if (error) {
      alert('Fehler beim Aktualisieren der Frage: ' + error.message);
      return;
    }

    if (data) {
      setQuestions((prev) => prev.map((q) => (q.id === data.id ? data : q)));
    }
    setEditingQuestion(null);
    await fetchQuestionsAndCategories();
  }

  async function handleDeleteQuestion(id) {
    const { error } = await supabase.from('questions').delete().eq('id', id);
    if (error) {
      alert('Fehler beim Löschen der Frage: ' + error.message);
      return;
    }
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    await fetchQuestionsAndCategories();
  }

  if (!room) return <div className="host-layout">Lade Raum {code}...</div>;

 if (room.game_mode === 'lie_game') {
    return (
      <>
        <LieGameHost
          room={room}
          setRoom={setRoom}
          players={players}
          setPlayers={setPlayers}
          profile={profile}
          soundEnabled={soundEnabled}
          hostStream={hostStream}
          remoteStreams={remoteStreams}
          isHostCamOn={isHostCamOn}
          toggleHostCam={toggleHostCam}
          kickPlayer={kickPlayer}
          endGameAndSaveStats={endGameAndSaveStats}
        />
        <ArcadeMusicDock />
      </>
    );
  }

  const activePlayer = players.find((p) => p.id === room.active_player_id);
  const buzzedPlayer = players.find((p) => p.id === room.buzzed_player_id);
  const activeTeams = getActiveTeamsList(players);
  const activeTeamObj = activeTeams.find((t) => t.teamNumber === room.active_team);

  const currentTurnLabel = room.is_team_mode
    ? `Team ${room.active_team} (${activeTeamObj?.members.map((m) => m.name).join(' & ') || ''})`
    : activePlayer?.name || 'Spieler';

  const buzzedLabel = room.is_team_mode && buzzedPlayer
    ? `${buzzedPlayer.name} (Team ${buzzedPlayer.team_number || 1})`
    : buzzedPlayer?.name || 'Ein Spieler';

  const playedIds = room.played_question_ids || [];
  const activeBoardIds = getSelectedIdsForBoard(room.board_number);
  const boardCategories = activeBoardIds
    .map((id) => categories.find((c) => c.id === id))
    .filter(Boolean);

  const builderSelectedIds = getSelectedIdsForBoard(builderBoard);
  const otherBoardSelectedIds = getSelectedIdsForBoard(builderBoard === 1 ? 2 : 1);

  const sortedLeaderboard = [...players].sort((a, b) => b.score - a.score);
  const barColor = timerProgress > 50 ? '#22c55e' : timerProgress > 25 ? '#f59e0b' : '#ef4444';
  const modalEffectivePoints = activeQuestion ? activeQuestion.points * boardMultiplier : 0;
  const halfEffectivePoints = Math.floor(modalEffectivePoints / 2);

  // Im Team-Modus nach Team sortieren, im Solo-Modus Reihenfolge beibehalten
  const displayPlayers = room.is_team_mode
    ? [...players].sort((a, b) => (a.team_number || 1) - (b.team_number || 1))
    : players;

  return (
    <div className="host-layout">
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
            Spielfeld
          </button>
          <button
            className={activeTab === 'builder' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('builder')}
          >
            Board-Builder ({builderSelectedIds.length}/6)
          </button>
          <button
            className={activeTab === 'editor' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setActiveTab('editor')}
          >
            Fragen & Zitate ({categories.length})
          </button>

          {activeTab === 'game' && room.status !== 'lobby' && room.status !== 'finished' && (
            <>
              <button
                className={room.board_number === 1 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => switchBoard(1)}
              >
                Board 1 (1x)
              </button>
              <button
                className={room.board_number === 2 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => switchBoard(2)}
              >
                Board 2 (2x)
              </button>
              <button
                style={{ background: '#f59e0b', color: '#000', padding: '8px 14px' }}
                onClick={endGameAndSaveStats}
              >
                Siegerehrung
              </button>
            </>
          )}
        </div>
      </header>

      {/* TAB 2: ÜBERGREIFENDER BOARD-BUILDER FÜR BOARD 1 & BOARD 2 */}
      {activeTab === 'builder' ? (
        <div className="builder-container">
          <div className="builder-header-bar">
            <div className="host-controls">
              <button
                className={builderBoard === 1 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setBuilderBoard(1)}
              >
                Board 1 konfigurieren (100–500 Pkt.)
              </button>
              <button
                className={builderBoard === 2 ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setBuilderBoard(2)}
              >
                Board 2 konfigurieren (200–1000 Pkt.)
              </button>
            </div>
            <button
              style={{ background: '#8b5cf6', color: '#fff', padding: '10px 16px' }}
              onClick={() => shuffleEntireBoard(builderBoard)}
            >
              🎲 Board {builderBoard} neu mischen
            </button>
          </div>

          <h3>Aktive 6 Spalten auf Board {builderBoard}:</h3>
          <div className="builder-selected-slots">
            {builderSelectedIds.map((id, index) => {
              const cat = categories.find((c) => c.id === id);
              if (!cat) return null;
              return (
                <div key={id} className="slot-card">
                  <div style={{ fontSize: '0.75rem', color: '#93c5fd' }}>Spalte {index + 1}</div>
                  <strong>{cat.title}</strong>
                  <div className="slot-actions">
                    <button className="score-mini-btn" onClick={() => swapSingleCategory(builderBoard, id)}>
                      🔄 Tauschen
                    </button>
                    <button
                      className="score-mini-btn"
                      style={{ color: '#fca5a5' }}
                      onClick={() => toggleCategoryInBoard(builderBoard, id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <h3>Alle Kategorien (frei für Board 1 & Board 2 verwendbar):</h3>
          <div className="pool-grid">
            {categories.map((cat) => {
              const isSelected = builderSelectedIds.includes(cat.id);
              const isOnOtherBoard = otherBoardSelectedIds.includes(cat.id);
              const qCount = questions.filter(
                (q) => q.category_id === cat.id && BASE_TIERS.includes(q.points)
              ).length;
              return (
                <div
                  key={cat.id}
                  className={`pool-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => toggleCategoryInBoard(builderBoard, cat.id)}
                >
                  <div>
                    <strong>{cat.title}</strong>
                    <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
                      {qCount} Fragen {isOnOtherBoard ? `· auch auf Board ${builderBoard === 1 ? 2 : 1}` : ''}
                    </div>
                  </div>
                  <span>{isSelected ? '✅ Aktiv' : '+ Wählen'}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : activeTab === 'editor' ? (
        /* TAB 3: GEMEINSAMER FRAGEN & ZITATE EDITOR */
        <div className="host-editor-container">
          <div className="editor-forms-grid">
            <form className="editor-card" onSubmit={handleAddCategory}>
              <h3>Neue Kategorie anlegen (für alle Boards)</h3>
              <input
                placeholder="z. B. Legendäre Hüttenzitate"
                value={catTitle}
                onChange={(e) => setCatTitle(e.target.value)}
              />
              <button type="submit" style={{ background: '#22c55e', color: '#052e16', padding: '12px' }}>
                Kategorie speichern
              </button>
            </form>

            <form className="editor-card" onSubmit={handleAddQuestion}>
              <h3>Neue Frage / Zitat hinzufügen</h3>
              <div className="editor-select-row">
                <select value={selectedCatId} onChange={(e) => setSelectedCatId(e.target.value)}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <select value={points} onChange={(e) => setPoints(e.target.value)} style={{ maxWidth: '175px' }}>
                  {BASE_TIERS.map((p) => (
                    <option key={p} value={p}>
                      Stufe {p / 100} ({p} / {p * 2} Pkt.)
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                placeholder="Frage oder Zitat eingeben..."
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
              />

              <div className="editor-image-upload-row">
                <label className="editor-upload-label">
                  {uploadingImage ? 'Lädt hoch...' : '🖼️ Bild hochladen'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleQuestionImageUpload}
                    disabled={uploadingImage}
                    style={{ display: 'none' }}
                  />
                </label>
                <input
                  placeholder="...oder Bild-URL einfügen (optional)"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  style={{ flex: 1, minWidth: '180px' }}
                />
                {imageUrl && (
                  <>
                    <img src={imageUrl} alt="Vorschau" className="editor-thumb-preview" />
                    <button
                      type="button"
                      className="btn-delete-small"
                      onClick={() => setImageUrl('')}
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>

              <div className="editor-image-upload-row">
                <label className="editor-upload-label">
                  {uploadingAudio ? 'Lädt Audio...' : '🎵 Audio (MP3/WAV) hochladen'}
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleQuestionAudioUpload}
                    disabled={uploadingAudio}
                    style={{ display: 'none' }}
                  />
                </label>
                <input
                  placeholder="...oder Audio-URL einfügen (optional)"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  style={{ flex: 1, minWidth: '180px' }}
                />
                {audioUrl && (
                  <button
                    type="button"
                    className="btn-delete-small"
                    onClick={() => setAudioUrl('')}
                  >
                    ✕
                  </button>
                )}
              </div>

              <input
                placeholder="Richtige Antwort (nur für dich als Host sichtbar)"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
              />
              <button type="submit" style={{ background: '#38bdf8', color: '#082f49', padding: '12px' }}>
                Frage speichern
              </button>
            </form>
          </div>

          <div className="editor-categories-grid">
            {categories.map((cat) => (
              <div key={cat.id} className="editor-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <h3 style={{ color: '#38bdf8' }}>{cat.title}</h3>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => openEditCategoryModal(cat)}
                      className="btn-edit-small"
                    >
                      ✏️ Bearbeiten
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat.id)}
                      className="btn-delete-small"
                    >
                      Kat. löschen
                    </button>
                  </div>
                </div>
                {questions
                  .filter((q) => q.category_id === cat.id && BASE_TIERS.includes(q.points))
                  .map((q) => (
                    <div key={q.id} className="editor-question-item">
                      <div className="editor-question-top">
                        <span>{q.points} / {q.points * 2} Pkt.</span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => openEditQuestionModal(q)}
                            className="btn-edit-small"
                          >
                            ✏️ Bearbeiten
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="btn-delete-small"
                          >
                            Löschen
                          </button>
                        </div>
                      </div>
                      <p>{q.question_text}</p>
                      {q.image_url && (
                        <img
                          src={q.image_url}
                          alt=""
                          className="editor-thumb-preview"
                          style={{ marginTop: '4px' }}
                        />
                      )}
                      {q.audio_url && (
                        <div style={{ fontSize: '0.8rem', color: '#38bdf8', marginTop: '4px' }}>
                          🎵 Audio angehängt
                        </div>
                      )}
                      <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Antwort: {q.answer_text}</p>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </div>
      ) : room.status === 'finished' ? (
        /* SIEGEREHRUNG */
        <div className="host-lobby-box">
          <h1 style={{ color: '#facc15', fontSize: '2.4rem' }}>🏆 Siegerehrung!</h1>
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
                  <span>
                    {p.name} {room.is_team_mode ? `(Team ${p.team_number || 1})` : ''}
                  </span>
                </div>
                <strong style={{ color: p.score >= 0 ? '#22c55e' : '#ef4444' }}>{p.score} Pkt.</strong>
              </div>
            ))}
          </div>
          <div className="host-controls">
            <button className="btn-secondary" onClick={() => switchBoard(room.board_number)}>
              Zurück zum Board
            </button>
            <button className="btn-primary" onClick={() => navigate('/')}>
              Zur Startseite
            </button>
          </div>
        </div>
      ) : room.status === 'lobby' ? (
        /* WARTE-LOBBY MIT TEAM-ZUWEISUNG & KICK */
        <div className="host-lobby-box">
          <h2>Lobby bereit – Code: <span style={{ color: '#38bdf8' }}>{room.code}</span></h2>

          <div className="host-controls">
            <button
              className={!room.is_team_mode ? 'btn-primary' : 'btn-secondary'}
              onClick={() => toggleTeamMode(false)}
            >
              👤 Jeder gegen Jeden (Solo)
            </button>
            <button
              className={room.is_team_mode ? 'btn-primary' : 'btn-secondary'}
              onClick={() => toggleTeamMode(true)}
            >
              👥 Team-Modus (2v2 / 2v3 / 2v2v2)
            </button>
          </div>

          <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
            {room.is_team_mode
              ? 'Weise jedem Spieler unten ein Team (T1–T4) zu. Jeder Spieler bekommt sein eigenes Cam-Kästchen mit Team-Farbrahmen!'
              : 'Im Solo-Modus bekommt jeder Spieler automatisch seine eigene Farbe (bis zu 8 Farben).'}
          </p>

          <div className="host-lobby-players">
            {players.map((p, idx) => {
              const soloColorNum = (idx % 8) + 1;
              return (
                <div key={p.id} className="lobby-player-card">
                  <div className="lobby-player-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {p.avatar_url ? (
                        <img src={p.avatar_url} alt="" className="chip-avatar" />
                      ) : (
                        <div
                          className="chip-avatar"
                          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#38bdf8' }}
                        >
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span>{p.name}</span>
                      {!room.is_team_mode && (
                        <span className={`cam-team-badge team-bg-${soloColorNum}`} style={{ position: 'static' }}>
                          #{soloColorNum}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => kickPlayer(p.id)}
                      className="btn-delete-small"
                      title="Spieler kicken"
                    >
                      ✕
                    </button>
                  </div>

                  {room.is_team_mode && (
                    <div className="team-selector-pills">
                      {[1, 2, 3, 4].map((tNum) => (
                        <button
                          key={tNum}
                          type="button"
                          className={`team-pill-btn ${(p.team_number || 1) === tNum ? 'active' : ''}`}
                          onClick={() => assignPlayerTeam(p.id, tNum)}
                        >
                          T{tNum}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="host-controls">
            <button className="btn-secondary" onClick={() => setActiveTab('builder')}>
              Kategorien & Board anpassen
            </button>
            <button className="btn-correct" onClick={startGame} disabled={players.length === 0}>
              Spiel starten ({players.length} Spieler)
            </button>
          </div>
        </div>
      ) : (
        /* AKTIVES 6x4 JEOPARDY BOARD MIT HOST-CAM OBEN LINKS & TURN-PILLE OBEN RECHTS */
        <div className="board-wrapper">
          <div className="board-top-bar-cams">
            <div className="host-cam-corner-card desktop-only-cam" onClick={toggleHostCam} title="Klicken um Host-Cam umzuschalten">
              {hostStream ? (
                <LiveCamVideo stream={hostStream} className="cam-bg-video mirrored" />
              ) : profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="Host" className="cam-bg-avatar" />
              ) : (
                <div className="cam-bg-fallback">HOST</div>
              )}
              <div className="cam-gradient-overlay" />
              <div className="host-cam-badge">
                👑 HOST {hostStream ? '● LIVE' : ''}
              </div>
            </div>

            <div className="schmobbin-turn-pill">
              <span className="schmobbin-turn-star">★</span>
              {activePlayer?.avatar_url ? (
                <img src={activePlayer.avatar_url} alt="" className="schmobbin-turn-avatar" />
              ) : (
                <span className="schmobbin-turn-avatar">
                  {(activePlayer?.name || 'S').charAt(0).toUpperCase()}
                </span>
              )}
              <span>{currentTurnLabel}'S TURN</span>
              <span className="schmobbin-turn-star">★</span>
            </div>
          </div>

          <div className="jeopardy-grid">
            {boardCategories.map((cat) => (
              <div key={cat.id} className="board-column">
                <div className="category-header">{cat.title}</div>
                {BASE_TIERS.map((basePts) => {
                  const q = questions.find((item) => item.category_id === cat.id && item.points === basePts);
                  const isPlayed = q && playedIds.includes(q.id);
                  const isDisabled = !q || isPlayed;
                  const displayPoints = basePts * boardMultiplier;
                  return (
                    <button
                      key={basePts}
                      className={`point-tile ${isPlayed ? 'played' : ''}`}
                      disabled={isDisabled}
                      onClick={() => openQuestion(q)}
                    >
                      {q ? displayPoints : ''}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scoreboard unten: Jeder Spieler hat eigene Farbe (8 Farben im Solo-Modus, Teamfarbe im Team-Modus) */}
      <footer className="scoreboard-bar">
        {displayPlayers.map((p, idx) => {
          const teamNum = p.team_number || 1;
          const colorSlot = room.is_team_mode ? teamNum : (idx % 8) + 1;
          const isTurn = room.is_team_mode
            ? teamNum === room.active_team
            : p.id === room.active_player_id;
          const camStream = remoteStreams[p.id];

          return (
            <div
              key={p.id}
              className={`player-score-card cam-style team-border-${colorSlot} ${isTurn ? 'active-turn' : ''}`}
              onClick={() => selectActiveTurn(p.id, teamNum)}
            >
              {isTurn && <div className="cam-turn-indicator">🎯 AM ZUG</div>}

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

              <div className="cam-mini-controls" onClick={(e) => e.stopPropagation()}>
                <button className="score-mini-btn" onClick={() => updateTurnPoints(p.id, teamNum, -50)}>-50</button>
                <button className="score-mini-btn" onClick={() => updateTurnPoints(p.id, teamNum, 50)}>+50</button>
              </div>

              <div className={`cam-name-pill team-bg-${colorSlot}`}>
                {p.name}: {p.score}
              </div>
            </div>
          );
        })}
      </footer>

      {/* Schmobbin Fragen-Modal für den Host */}
      {activeQuestion && (
        <div className="question-overlay">
          <div className="schmobbin-question-card">
            <div className="schmobbin-q-topbar">
              <span className="schmobbin-cat-tag">
                # {categories.find((c) => c.id === activeQuestion.category_id)?.title || 'KATEGORIE'}
              </span>
              {((room.status === 'primary_answer' && room.answer_ends_at) ||
                (room.status === 'steal_open' && room.steal_ends_at)) && (
                <span style={{ color: barColor, fontWeight: 900 }}>⏱ {secondsLeft}s</span>
              )}
              <span className="schmobbin-pts-tag">{modalEffectivePoints} PTS ⚡</span>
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
                alt="Fragenbild (Klicken zum Vergrößern)"
                title="Klicken zum Vergrößern"
                className="modal-question-image"
                onClick={() => setZoomedImageUrl(activeQuestion.image_url)}
              />
            )}

            {activeQuestion.audio_url && (
              <AudioWaveformPlayer
                src={activeQuestion.audio_url}
                roomId={room.id}
                isHost={true}
              />
            )}
            <div className="schmobbin-q-body">{activeQuestion.question_text}</div>

            {room.status === 'reveal' ? (
              <>
                <div className="schmobbin-reveal-pill">{activeQuestion.answer_text}</div>
                <div className="modal-actions">
                  <button
                    className="btn-primary"
                    onClick={async () => {
                      const next = await getNextTurnFromDb();
                      await finishQuestion(next.nextPlayerId, next.nextTeam);
                    }}
                  >
                    Weiter zum Board →
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: '0.82rem', color: '#93c5fd', opacity: 0.85 }}>
                  (Host-Info – Lösung: {activeQuestion.answer_text})
                </div>

                {room.status === 'primary_answer' && (
                  <>
                    <div className="schmobbin-answering-pill">
                      {activePlayer?.avatar_url && (
                        <img src={activePlayer.avatar_url} alt="" className="schmobbin-turn-avatar" />
                      )}
                      <span>{currentTurnLabel} IS ANSWERING</span>
                    </div>
                    <div className="modal-actions">
                      {!room.answer_ends_at ? (
                        <button className="btn-primary" onClick={startPrimaryTimer}>
                          ⏱ 30s Timer starten
                        </button>
                      ) : (
                        <button className="btn-secondary" onClick={stopPrimaryTimer}>
                          ⏸ Timer stoppen
                        </button>
                      )}
                      <button className="btn-correct" onClick={handlePrimaryCorrect}>
                        Richtig (+{modalEffectivePoints})
                      </button>
                      <button className="btn-wrong" onClick={handlePrimaryWrong}>
                        Falsch (-{halfEffectivePoints} & Steal)
                      </button>
                    </div>
                  </>
                )}

                {room.status === 'steal_open' && (
                  <>
                    <div className="modal-status-banner status-steal">
                      STEAL OFFEN! Verbleibende {room.is_team_mode ? 'Teams' : 'Spieler'} dürfen buzzern! ({secondsLeft}s)
                    </div>
                    <div className="modal-actions">
                      <button
                        className="btn-secondary"
                        onClick={async () => {
                          const { data } = await supabase
                            .from('rooms')
                            .update({ status: 'reveal', steal_ends_at: null })
                            .eq('id', room.id)
                            .select()
                            .single();
                          if (data) {
                            lastStatusRef.current = data.status;
                            setRoom(data);
                          }
                        }}
                      >
                        Auflösen (Niemand weiß es)
                      </button>
                    </div>
                  </>
                )}

                {room.status === 'steal_buzzed' && (
                  <>
                    <div className="schmobbin-answering-pill" style={{ borderColor: '#22c55e' }}>
                      {buzzedPlayer?.avatar_url && (
                        <img src={buzzedPlayer.avatar_url} alt="" className="schmobbin-turn-avatar" />
                      )}
                      <span>🚨 {buzzedLabel} IS STEALING</span>
                    </div>
                    <div className="modal-actions">
                      <button className="btn-correct" onClick={handleStealCorrect}>
                        Steal Richtig (+{halfEffectivePoints})
                      </button>
                      <button className="btn-wrong" onClick={handleStealWrong}>
                        Steal Falsch (-{halfEffectivePoints})
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Bearbeiten-Pop-up für Kategorien */}
      {editingCategory && (
        <div className="question-overlay" onClick={() => setEditingCategory(null)}>
          <form
            className="editor-card edit-modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleUpdateCategory}
          >
            <div className="edit-modal-header">
              <h3>✏️ Kategorie bearbeiten</h3>
              <button
                type="button"
                className="btn-delete-small"
                onClick={() => setEditingCategory(null)}
              >
                ✕
              </button>
            </div>

            <input
              placeholder="Kategoriename..."
              value={editingCategory.title}
              onChange={(e) =>
                setEditingCategory((prev) => ({ ...prev, title: e.target.value }))
              }
              autoFocus
            />

            <div className="edit-modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEditingCategory(null)}
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={savingCategory}
                style={{ background: '#22c55e', color: '#052e16', padding: '10px 16px' }}
              >
                {savingCategory ? 'Speichert...' : 'Änderungen speichern'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bearbeiten-Pop-up für Fragen & Zitate inkl. Bild & Audio */}
      {editingQuestion && (
        <div className="question-overlay" onClick={() => setEditingQuestion(null)}>
          <form
            className="editor-card edit-modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleUpdateQuestion}
          >
            <div className="edit-modal-header">
              <h3>✏️ Frage / Zitat bearbeiten</h3>
              <button
                type="button"
                className="btn-delete-small"
                onClick={() => setEditingQuestion(null)}
              >
                ✕
              </button>
            </div>

            <div className="editor-select-row">
              <select
                value={editingQuestion.category_id}
                onChange={(e) =>
                  setEditingQuestion((prev) => ({ ...prev, category_id: e.target.value }))
                }
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
              <select
                value={editingQuestion.points}
                onChange={(e) =>
                  setEditingQuestion((prev) => ({ ...prev, points: Number(e.target.value) }))
                }
                style={{ maxWidth: '175px' }}
              >
                {BASE_TIERS.map((p) => (
                  <option key={p} value={p}>
                    Stufe {p / 100} ({p} / {p * 2} Pkt.)
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={3}
              placeholder="Frage oder Zitat eingeben..."
              value={editingQuestion.question_text}
              onChange={(e) =>
                setEditingQuestion((prev) => ({ ...prev, question_text: e.target.value }))
              }
            />

            <div className="editor-image-upload-row">
              <label className="editor-upload-label">
                {uploadingEditImage
                  ? 'Lädt hoch...'
                  : editingQuestion.image_url
                  ? '🖼️ Bild ersetzen'
                  : '🖼️ Bild hochladen'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleEditQuestionImageUpload}
                  disabled={uploadingEditImage}
                  style={{ display: 'none' }}
                />
              </label>
              <input
                placeholder="...oder Bild-URL einfügen (optional)"
                value={editingQuestion.image_url}
                onChange={(e) =>
                  setEditingQuestion((prev) => ({ ...prev, image_url: e.target.value }))
                }
                style={{ flex: 1, minWidth: '180px' }}
              />
              {editingQuestion.image_url && (
                <>
                  <img
                    src={editingQuestion.image_url}
                    alt="Vorschau"
                    className="editor-thumb-preview"
                  />
                  <button
                    type="button"
                    className="btn-delete-small"
                    title="Bild entfernen"
                    onClick={() =>
                      setEditingQuestion((prev) => ({ ...prev, image_url: '' }))
                    }
                  >
                    ✕
                  </button>
                </>
              )}
            </div>

            <div className="editor-image-upload-row">
              <label className="editor-upload-label">
                {uploadingEditAudio
                  ? 'Lädt Audio...'
                  : editingQuestion.audio_url
                  ? '🎵 Audio ersetzen'
                  : '🎵 Audio (MP3/WAV) hochladen'}
                <input
                  type="file"
                  accept="audio/*"
                  onChange={handleEditQuestionAudioUpload}
                  disabled={uploadingEditAudio}
                  style={{ display: 'none' }}
                />
              </label>
              <input
                placeholder="...oder Audio-URL einfügen (optional)"
                value={editingQuestion.audio_url}
                onChange={(e) =>
                  setEditingQuestion((prev) => ({ ...prev, audio_url: e.target.value }))
                }
                style={{ flex: 1, minWidth: '180px' }}
              />
              {editingQuestion.audio_url && (
                <button
                  type="button"
                  className="btn-delete-small"
                  title="Audio entfernen"
                  onClick={() =>
                    setEditingQuestion((prev) => ({ ...prev, audio_url: '' }))
                  }
                >
                  ✕
                </button>
              )}
            </div>

            {editingQuestion.audio_url && (
              <audio
                controls
                src={editingQuestion.audio_url}
                style={{ width: '100%', height: '38px' }}
              />
            )}

            <input
              placeholder="Richtige Antwort (nur für dich als Host sichtbar)"
              value={editingQuestion.answer_text}
              onChange={(e) =>
                setEditingQuestion((prev) => ({ ...prev, answer_text: e.target.value }))
              }
            />

            <div className="edit-modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEditingQuestion(null)}
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={savingQuestion || uploadingEditImage || uploadingEditAudio}
                style={{ background: '#38bdf8', color: '#082f49', padding: '10px 16px' }}
              >
                {savingQuestion ? 'Speichert...' : 'Änderungen speichern'}
              </button>
            </div>
          </form>
        </div>
      )}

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
    </div>
  );
}