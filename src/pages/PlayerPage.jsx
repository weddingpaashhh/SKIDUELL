import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { playSound } from '../utils/sound';
import '../styles/PlayerPage.css';

export default function PlayerPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const soundEnabled = profile?.sound_enabled ?? true;

  const [room, setRoom] = useState(null);
  const [me, setMe] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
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

  useEffect(() => {
    if (room?.status !== 'steal_open' || !room?.steal_ends_at) {
      setSecondsLeft(0);
      return;
    }

    const interval = setInterval(() => {
      const diff = Math.ceil((new Date(room.steal_ends_at).getTime() - Date.now()) / 1000);
      setSecondsLeft(diff > 0 ? diff : 0);
    }, 200);

    return () => clearInterval(interval);
  }, [room?.status, room?.steal_ends_at]);

  async function loadInitialData() {
    const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
    if (!roomData) {
      navigate('/');
      return;
    }
    setRoom(roomData);
    await refreshPlayers(roomData.id);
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
  const canSteal = room.status === 'steal_open' && !isMyPrimaryTurn;
  const iBuzzedFirst = room.status === 'steal_buzzed' && room.buzzed_player_id === playerId;

  const sortedRank = [...allPlayers].sort((a, b) => b.score - a.score).findIndex((p) => p.id === playerId) + 1;

  let buttonClass = 'buzzer-button buzzer-locked';
  let mainLabel = 'Gesperrt';
  let subLabel = 'Warte auf nächste Frage';

  if (room.status === 'lobby') {
    mainLabel = 'Bereit!';
    subLabel = 'Host startet gleich...';
  } else if (room.status === 'finished') {
    buttonClass = 'buzzer-button buzzer-won';
    mainLabel = `Platz #${sortedRank}`;
    subLabel = `Endstand: ${me.score} Punkte`;
  } else if (room.status === 'board') {
    if (isMyPrimaryTurn) {
      buttonClass = 'buzzer-button buzzer-active-turn';
      mainLabel = 'Du bist dran!';
      subLabel = 'Wähle eine Kategorie';
    } else {
      mainLabel = 'Board aktiv';
      subLabel = `Aktuell Platz #${sortedRank}`;
    }
  } else if (room.status === 'primary_answer') {
    if (isMyPrimaryTurn) {
      buttonClass = 'buzzer-button buzzer-active-turn';
      mainLabel = 'Antworte!';
      subLabel = 'Nur du darfst lösen';
    } else {
      mainLabel = 'Bereit machen';
      subLabel = 'Bei falscher Antwort kommt der Steal!';
    }
  } else if (room.status === 'steal_open') {
    if (isMyPrimaryTurn) {
      mainLabel = 'Gesperrt';
      subLabel = 'Deine Antwort war falsch';
    } else {
      buttonClass = 'buzzer-button buzzer-steal-ready';
      mainLabel = 'STEAL!';
      subLabel = `Noch ${secondsLeft}s – Jetzt drücken!`;
    }
  } else if (room.status === 'steal_buzzed') {
    if (iBuzzedFirst) {
      buttonClass = 'buzzer-button buzzer-won';
      mainLabel = 'DU HAST STEAL!';
      subLabel = 'Sag jetzt deine Lösung!';
    } else {
      mainLabel = 'Zu langsam!';
      subLabel = 'Jemand anderes war schneller';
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

      <main className="buzzer-area">
        <button className={buttonClass} onClick={handleStealBuzz} disabled={!canSteal}>
          <span>{mainLabel}</span>
          <span className="buzzer-subtext">{subLabel}</span>
        </button>
      </main>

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