import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import '../styles/LobbyPage.css';

export default function LobbyPage() {
  const [joinCode, setJoinCode] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleCreateRoom() {
    if (!isSupabaseConfigured) {
      alert('Supabase Environment Variables fehlen in Vercel!');
      return;
    }
    setLoading(true);
    const code = Math.random().toString(36).substring(2, 6).toUpperCase();
    const { data, error } = await supabase
      .from('rooms')
      .insert({ code, status: 'lobby', board_number: 1 })
      .select()
      .single();

    setLoading(false);
    if (error) {
      alert('Fehler beim Erstellen: ' + error.message);
      return;
    }
    navigate(`/host/${data.code}`);
  }

  async function handleJoinRoom(e) {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      alert('Supabase Environment Variables fehlen in Vercel!');
      return;
    }
    const cleanCode = joinCode.trim().toUpperCase();
    const cleanName = playerName.trim();
    if (!cleanCode || !cleanName) return;

    setLoading(true);
    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('code', cleanCode)
      .single();

    if (roomErr || !room) {
      setLoading(false);
      alert('Raumcode nicht gefunden!');
      return;
    }

    const { data: player, error: playerErr } = await supabase
      .from('players')
      .insert({ room_id: room.id, name: cleanName, score: 0 })
      .select()
      .single();

    setLoading(false);
    if (playerErr) {
      alert('Fehler beim Beitreten: ' + playerErr.message);
      return;
    }

    localStorage.setItem(`skiduell_player_${cleanCode}`, player.id);
    navigate(`/play/${cleanCode}`);
  }

  return (
    <div className="lobby-container">
      <div className="lobby-header">
        <h1 className="lobby-title">SKIDUELL</h1>
        <p className="lobby-subtitle">Quiz-Board & 10s Steal-Buzzer</p>
      </div>

      {!isSupabaseConfigured && (
        <div className="lobby-card" style={{ borderColor: '#ef4444', color: '#fca5a5' }}>
          Achtung: Supabase-Keys sind in Vercel noch nicht aktiv. Bitte in Vercel unter Settings → Environment Variables prüfen und neu deployen.
        </div>
      )}

      <form className="lobby-card" onSubmit={handleJoinRoom}>
        <h2>Spiel beitreten</h2>
        <input
          className="lobby-code-input"
          placeholder="RAUMCODE"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
          maxLength={6}
          required
        />
        <input
          placeholder="Dein Benutzername"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
          maxLength={18}
          required
        />
        <button type="submit" className="btn-join" disabled={loading}>
          {loading ? 'Verbinde...' : 'Beitreten'}
        </button>
      </form>

      <div className="lobby-card">
        <h2>Spielleiter (Host)</h2>
        <button onClick={handleCreateRoom} className="btn-host" disabled={loading}>
          Neuen Raum erstellen
        </button>
      </div>
    </div>
  );
}