import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import '../styles/PlayerPage.css';

export default function PlayerPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState(null);
  const [me, setMe] = useState(null);
  const [buzzing, setBuzzing] = useState(false);

  const playerId = localStorage.getItem(`skiduell_player_${code}`);

  useEffect(() => {
    if (!playerId) {
      navigate('/');
      return;
    }
    loadInitial();
  }, [code, playerId]);

  useEffect(() => {
    if (!room?.id || !playerId) return;

    const channel = supabase
      .channel(`player_room_${room.id}_${playerId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, (payload) => {
        setRoom(payload.new);
        setBuzzing(false);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'players', filter: `id=eq.${playerId}` }, (payload) => {
        setMe(payload.new);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id, playerId]);

  async function loadInitial() {
    const { data: roomData } = await supabase.from('rooms').select('*').eq('code', code).single();
    if (!roomData) {
      navigate('/');
      return;
    }
    setRoom(roomData);

    const { data: playerData } = await supabase.from('players').select('*').eq('id', playerId).single();
    if (!playerData) {
      navigate('/');
      return;
    }
    setMe(playerData);
  }

  async function handleBuzz() {
    if (buzzing || room?.status !== 'steal_open') return;
    if (room?.active_player_id === playerId) return; // Eigene Frage darf man nicht stealen

    setBuzzing(true);
    // Atomares Update: Nur erfolgreich, wenn status noch 'steal_open' ist
    await supabase
      .from('rooms')
      .update({
        status: 'steal_buzzed',
        buzzed_player_id: playerId,
        steal_ends_at: null,
      })
      .eq('id', room.id)
      .eq('status', 'steal_open');
  }

  if (!room || !me) return <div className="player-container">Verbinde mit Raum {code}...</div>;

  const isMyOwnTurn = room.active_player_id === me.id;
  const canSteal = room.status === 'steal_open' && !isMyOwnTurn;
  const iWonSteal = room.status === 'steal_buzzed' && room.buzzed_player_id === me.id;

  let buzzerClass = 'buzzer-btn buzzer-locked';
  let buzzerLabel = 'Gesperrt';
  let hintText = 'Warte auf nächste Runde...';

  if (room.status === 'lobby') {
    hintText = 'Du bist in der Lobby! Warte bis der Host startet.';
  } else if (room.status === 'board') {
    hintText = isMyOwnTurn ? 'Du bist dran! Wähle eine Kategorie & Punktzahl.' : 'Ein anderer Spieler wählt gerade eine Frage.';
  } else if (room.status === 'primary_answer') {
    buzzerLabel = isMyOwnTurn ? 'Du antwortest' : 'Warten...';
    hintText = isMyOwnTurn ? 'Beantworte deine gewählte Frage!' : 'Wenn die Antwort falsch ist, öffnet sich gleich der Steal-Buzzer!';
  } else if (canSteal) {
    buzzerClass = 'buzzer-btn buzzer-steal-ready';
    buzzerLabel = 'STEAL!';
    hintText = 'JETZT DRÜCKEN UM ZU ANTWORTEN!';
  } else if (room.status === 'steal_open' && isMyOwnTurn) {
    buzzerLabel = 'Gesperrt';
    hintText = 'Die anderen haben 10 Sekunden zum Stealen...';
  } else if (iWonSteal) {
    buzzerClass = 'buzzer-btn buzzer-won';
    buzzerLabel = 'DU BIST DRAN!';
    hintText = 'Sag jetzt deine Antwort!';
  } else if (room.status === 'steal_buzzed') {
    buzzerLabel = 'Zu spät!';
    hintText = 'Jemand anderes war schneller am Buzzer.';
  }

  return (
    <div className="player-container">
      <header className="player-header">
        <div>
          <div className="player-info-name">{me.name}</div>
          <div className="player-info-room">Raum: {room.code}</div>
        </div>
        <div className={`player-score-pill ${me.score < 0 ? 'negative' : ''}`}>
          {me.score} Pkt.
        </div>
      </header>

      <main className="buzzer-area">
        <button className={buzzerClass} onClick={handleBuzz} disabled={!canSteal || buzzing}>
          <span>{buzzerLabel}</span>
        </button>
      </main>

      <footer className="player-footer-hint">{hintText}</footer>
    </div>
  );
}