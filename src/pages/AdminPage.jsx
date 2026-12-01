import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import '../styles/AdminPage.css';

export default function AdminPage() {
  const [categories, setCategories] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [boardNumber, setBoardNumber] = useState(1);

  const [catTitle, setCatTitle] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [points, setPoints] = useState(100);
  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');

  useEffect(() => {
    loadData();
  }, [boardNumber]);

  async function loadData() {
    const { data: cats } = await supabase
      .from('categories')
      .select('*')
      .eq('board_number', boardNumber)
      .order('sort_order', { ascending: true });

    setCategories(cats || []);
    if (cats?.length && !cats.some((c) => c.id === selectedCatId)) {
      setSelectedCatId(cats[0].id);
    }

    const { data: qs } = await supabase
      .from('questions')
      .select('*')
      .order('points', { ascending: true });
    setQuestions(qs || []);
  }

  async function handleAddCategory(e) {
    e.preventDefault();
    if (!catTitle.trim()) return;
    await supabase.from('categories').insert({
      title: catTitle.trim(),
      board_number: boardNumber,
      sort_order: categories.length,
    });
    setCatTitle('');
    loadData();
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
    loadData();
  }

  async function handleDeleteQuestion(id) {
    await supabase.from('questions').delete().eq('id', id);
    loadData();
  }

  async function handleResetPlayed() {
    await supabase
      .from('questions')
      .update({ is_played: false })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    alert('Alle Fragen sind wieder ungespielt!');
    loadData();
  }

  const pointOptions = boardNumber === 1 ? [100, 200, 300, 400, 500] : [200, 400, 600, 800, 1000];

  return (
    <div className="admin-container">
      <header className="admin-header">
        <h1>Fragen & Zitate Editor</h1>
        <div className="admin-header-actions">
          <button onClick={handleResetPlayed} style={{ background: '#f59e0b', color: '#000', padding: '10px 14px' }}>
            Alle Fragen zurücksetzen
          </button>
          <Link to="/" style={{ background: '#334155', color: '#fff', padding: '10px 14px', borderRadius: '10px', textDecoration: 'none', fontWeight: 700 }}>
            Zurück zur Lobby
          </Link>
        </div>
      </header>

      <div className="admin-tabs">
        <button
          className={`admin-tab-btn ${boardNumber === 1 ? 'active' : ''}`}
          onClick={() => { setBoardNumber(1); setPoints(100); }}
        >
          Board 1 (100 – 500)
        </button>
        <button
          className={`admin-tab-btn ${boardNumber === 2 ? 'active' : ''}`}
          onClick={() => { setBoardNumber(2); setPoints(200); }}
        >
          Board 2 (200 – 1000)
        </button>
      </div>

      <div className="admin-forms-grid">
        <form className="admin-card" onSubmit={handleAddCategory}>
          <h3>Neue Kategorie (Board {boardNumber})</h3>
          <input
            placeholder="z. B. Legendäre Zitate"
            value={catTitle}
            onChange={(e) => setCatTitle(e.target.value)}
          />
          <button type="submit" style={{ background: '#22c55e', color: '#052e16', padding: '12px' }}>
            Kategorie anlegen
          </button>
        </form>

        <form className="admin-card" onSubmit={handleAddQuestion}>
          <h3>Neue Frage / Zitat hinzufügen</h3>
          <div className="admin-select-row">
            <select value={selectedCatId} onChange={(e) => setSelectedCatId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <select value={points} onChange={(e) => setPoints(e.target.value)} style={{ maxWidth: '130px' }}>
              {pointOptions.map((p) => (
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
            placeholder="Richtige Antwort (nur für den Host)"
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
          />
          <button type="submit" style={{ background: '#38bdf8', color: '#082f49', padding: '12px' }}>
            Frage speichern
          </button>
        </form>
      </div>

      <div className="admin-categories-grid">
        {categories.map((cat) => (
          <div key={cat.id} className="admin-card">
            <h3 style={{ color: '#38bdf8' }}>{cat.title}</h3>
            {questions
              .filter((q) => q.category_id === cat.id)
              .map((q) => (
                <div key={q.id} className="admin-question-item">
                  <div className="admin-question-top">
                    <span>{q.points} Punkte</span>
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
  );
}