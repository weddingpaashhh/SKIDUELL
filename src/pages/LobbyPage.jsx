import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import '../styles/LobbyPage.css';

export default function LobbyPage() {
  const { user, profile, signIn, signUp } = useAuth();
  const navigate = useNavigate();

  const [joinCode, setJoinCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [selectedMode, setSelectedMode] = useState('jeopardy'); // 'jeopardy' | 'lie_game'
  const [loading, setLoading] = useState(false);

  // Auth-Formular States
  const [showAuthBox, setShowAuthBox] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');

  useEffect(() => {
    if (profile?.username) {
      setGuestName(profile.username);
    }
  }, [profile]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      if (authMode === 'login') {
        await signIn(email, password);
      } else {
        await signUp(email, password, username);
      }
      setShowAuthBox(false);
      setEmail('');
      setPassword('');
    } catch (err) {
      alert(err.message);
    }
    setLoading(false);
  }

  async function handleCreateRoom() {
    if (!isSupabaseConfigured) return;
    setLoading(true);

    let b1Ids = [];
    let b2Ids = [];

    if (selectedMode === 'jeopardy') {
      const { data: allCats } = await supabase
        .from('categories')
        .select('id')
        .order('sort_order', { ascending: true });

      const list = allCats || [];
      b1Ids = list.slice(0, 6).map((c) => c.id);
      b2Ids = list.slice(6, 12).map((c) => c.id);
    }

    const code = Math.random().toString(36).substring(2, 6).toUpperCase();
    const { data, error } = await supabase
      .from('rooms')
      .insert({
        code,
        status: 'lobby',
        game_mode: selectedMode,
        board_number: 1,
        host_id: user?.id || null,
        board1_category_ids: b1Ids,
        board2_category_ids: b2Ids,
        played_question_ids: [],
        lie_state: {},
      })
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
    const cleanCode = joinCode.trim().toUpperCase();
    const finalName = (profile?.username || guestName).trim();
    if (!cleanCode || !finalName) return;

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
      .insert({
        room_id: room.id,
        name: finalName,
        score: 0,
        profile_id: user?.id || null,
        avatar_url: profile?.avatar_url || null,
      })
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
      {/* Account-Leiste oben */}
      <div className="lobby-account-bar">
        {user ? (
          <>
            <div className="account-pill" onClick={() => navigate('/profile')}>
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="Avatar" className="account-avatar-mini" />
              ) : (
                <div className="account-avatar-mini">
                  {(profile?.username || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <div>{profile?.username || 'Spieler'}</div>
                <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                  {profile?.wins ?? 0} Siege · {profile?.total_points ?? 0} Pkt.
                </div>
              </div>
            </div>
            <button className="btn-secondary" onClick={() => navigate('/profile')}>
              Profil & Settings
            </button>
          </>
        ) : (
          <>
            <span style={{ color: '#94a3b8', fontSize: '0.9rem' }}>Gast-Modus</span>
            <button className="btn-primary" onClick={() => setShowAuthBox(!showAuthBox)}>
              {showAuthBox ? 'Schließen' : 'Login / Account erstellen'}
            </button>
          </>
        )}
      </div>

      {/* Optionales Login / Register Formular */}
      {!user && showAuthBox && (
        <form className="lobby-card" onSubmit={handleAuthSubmit}>
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => setAuthMode('login')}
            >
              Einloggen
            </button>
            <button
              type="button"
              className={`auth-tab ${authMode === 'register' ? 'active' : ''}`}
              onClick={() => setAuthMode('register')}
            >
              Registrieren
            </button>
          </div>

          {authMode === 'register' && (
            <input
              placeholder="Benutzername (z. B. Maik)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={18}
              required
            />
          )}
          <input
            type="email"
            placeholder="E-Mail-Adresse"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="Passwort (mind. 6 Zeichen)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
          />
          <button type="submit" className="btn-host" disabled={loading}>
            {authMode === 'login' ? 'Jetzt einloggen' : 'Account erstellen'}
          </button>
        </form>
      )}

      <div className="lobby-header">
        <h1 className="lobby-title">DUELL NIGHT</h1>
        <p className="lobby-subtitle">Live-Gameshows · Webcams · Custom Decks</p>
      </div>

      {/* Spiel beitreten */}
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
        {!user && (
          <input
            placeholder="Dein Gast-Name"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            maxLength={18}
            required
          />
        )}
        <button type="submit" className="btn-join" disabled={loading}>
          {user ? `Als ${profile?.username || 'Spieler'} beitreten` : 'Als Gast beitreten'}
        </button>
      </form>

      {/* Host Raum erstellen mit Modus-Auswahl */}
      <div className="lobby-card">
        <h2>Neues Match hosten</h2>
        <div className="mode-selector-grid">
          <button
            type="button"
            className={`mode-select-card ${selectedMode === 'jeopardy' ? 'active' : ''}`}
            onClick={() => setSelectedMode('jeopardy')}
          >
            <span className="mode-icon">🏆</span>
            <strong>Quiz-Duell</strong>
            <small>6×5 Board · 10s Steal-Buzzer</small>
          </button>

          <button
            type="button"
            className={`mode-select-card ${selectedMode === 'lie_game' ? 'active' : ''}`}
            onClick={() => setSelectedMode('lie_game')}
          >
            <span className="mode-icon">🤥</span>
            <strong>Wer lügt am besten?</strong>
            <small>Lügen erfinden · Bluffen · Aufdecken</small>
          </button>
        </div>

        <button onClick={handleCreateRoom} className="btn-host" disabled={loading}>
          {selectedMode === 'jeopardy' ? 'Quiz-Duell Raum erstellen' : 'Wer lügt am besten? starten'}
        </button>
      </div>
    </div>
  );
}