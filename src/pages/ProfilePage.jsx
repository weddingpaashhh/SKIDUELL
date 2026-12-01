import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { playSound } from '../utils/sound';
import '../styles/ProfilePage.css';

export default function ProfilePage() {
  const { user, profile, updateProfile, signOut } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (profile) {
      setUsername(profile.username || '');
      setSoundEnabled(profile.sound_enabled ?? true);
    }
  }, [profile]);

  if (!user) {
    return (
      <div className="profile-container">
        <div className="profile-card">
          <h2>Nicht eingeloggt</h2>
          <p style={{ color: '#94a3b8' }}>Bitte melde dich auf der Startseite an, um dein Profil zu verwalten.</p>
          <button onClick={() => navigate('/')} className="btn-primary">Zur Startseite</button>
        </div>
      </div>
    );
  }

  async function handleAvatarUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setMessage('');
    const fileExt = file.name.split('.').pop();
    const filePath = `${user.id}/avatar_${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, file, { upsert: true });

    if (uploadError) {
      setUploading(false);
      alert('Fehler beim Bild-Upload: ' + uploadError.message);
      return;
    }

    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
    await updateProfile({ avatar_url: urlData.publicUrl });
    setUploading(false);
    setMessage('Profilbild aktualisiert!');
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!username.trim()) return;
    setSaving(true);
    setMessage('');
    try {
      await updateProfile({
        username: username.trim(),
        sound_enabled: soundEnabled,
      });
      setMessage('Einstellungen gespeichert!');
    } catch (err) {
      alert('Fehler beim Speichern: ' + err.message);
    }
    setSaving(false);
  }

  async function handleLogout() {
    await signOut();
    navigate('/');
  }

  return (
    <div className="profile-container">
      <div className="profile-topbar">
        <button onClick={() => navigate('/')} className="btn-secondary">← Zurück zur Lobby</button>
        <button onClick={handleLogout} style={{ background: '#ef4444', color: '#fff', padding: '8px 14px' }}>
          Ausloggen
        </button>
      </div>

      {/* Profil & Avatar */}
      <form className="profile-card" onSubmit={handleSaveSettings}>
        <h2>Dein Profil & Settings</h2>

        <div className="avatar-section">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt="Avatar" className="avatar-preview" />
          ) : (
            <div className="avatar-preview">
              {(profile?.username || 'S').charAt(0).toUpperCase()}
            </div>
          )}

          <div>
            <label className="avatar-upload-btn">
              {uploading ? 'Lädt hoch...' : 'Profilbild ändern'}
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarUpload}
                disabled={uploading}
                style={{ display: 'none' }}
              />
            </label>
            <p style={{ color: '#94a3b8', fontSize: '0.85rem', marginTop: '6px' }}>
              JPG, PNG oder WebP (wird auf dem Spielfeld & Buzzer angezeigt)
            </p>
          </div>
        </div>

        <div>
          <label style={{ display: 'block', marginBottom: '6px', color: '#cbd5e1', fontWeight: 700 }}>
            Anzeigename
          </label>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={18}
            required
          />
        </div>

        <div className="setting-row">
          <div>
            <strong>Soundeffekte & Buzzer-Ton</strong>
            <div style={{ fontSize: '0.85rem', color: '#94a3b8' }}>Buzzer-, Richtig- & Falsch-Sounds aktivieren</div>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => playSound('buzz', true)}
            >
              Test-Ton
            </button>
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              style={{ width: '22px', height: '22px', cursor: 'pointer' }}
            />
          </div>
        </div>

        {message && (
          <div style={{ color: '#4ade80', fontWeight: 700 }}>{message}</div>
        )}

        <button type="submit" className="btn-primary" disabled={saving} style={{ padding: '14px' }}>
          {saving ? 'Speichere...' : 'Einstellungen speichern'}
        </button>
      </form>

      {/* Match-Statistiken */}
      <div className="profile-card">
        <h2>Deine Statistiken</h2>
        <div className="stats-grid">
          <div className="stat-box">
            <div className="stat-value">{profile?.games_played ?? 0}</div>
            <div className="stat-label">Gespielte Matches</div>
          </div>
          <div className="stat-box">
            <div className="stat-value" style={{ color: '#22c55e' }}>{profile?.wins ?? 0}</div>
            <div className="stat-label">Siege</div>
          </div>
          <div className="stat-box">
            <div className="stat-value" style={{ color: '#facc15' }}>{profile?.total_points ?? 0}</div>
            <div className="stat-label">Gesamtpunkte</div>
          </div>
          <div className="stat-box">
            <div className="stat-value" style={{ color: '#f97316' }}>{profile?.steals_won ?? 0}</div>
            <div className="stat-label">Erfolgreiche Steals</div>
          </div>
        </div>
      </div>
    </div>
  );
}