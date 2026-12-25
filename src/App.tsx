import { useEffect, useState } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { createWorker } from 'tesseract.js';

type Solution = { id: string; prompt: string; answer: string; created_at: string };
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;

function normalizeMathDelimiters(value: string) {
  return value
    .split("\\[").join("$$\n")
    .split("\\]").join("\n$$")
    .split("\\(").join("$")
    .split("\\)").join("$");
}

function FormattedAnswer({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>{normalizeMathDelimiters(content)}</ReactMarkdown>;
}

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('gdz-theme') === 'dark');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [user, setUser] = useState<any>(null); const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState(''); const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''); const [history, setHistory] = useState<Solution[]>([]);
  const [meshText, setMeshText] = useState(''); const [ocrBusy, setOcrBusy] = useState(false); const [meshStatus, setMeshStatus] = useState('');
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('gdz-theme', dark ? 'dark' : 'light'); }, [dark]);
  useEffect(() => { if (!supabase) return; supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null)); const { data } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null)); return () => data.subscription.unsubscribe(); }, []);
  useEffect(() => { if (user) loadHistory(); else setHistory([]); }, [user]);
  async function loadHistory() { if (!supabase) return; const { data } = await supabase.from('solutions').select('id,prompt,answer,created_at').order('created_at', { ascending: false }).limit(20); setHistory(data ?? []); }
  async function auth(mode: 'signin'|'signup') { if (!supabase) return; setMessage(''); const result = mode === 'signup' ? await supabase.auth.signUp({ email, password }) : await supabase.auth.signInWithPassword({ email, password }); if (result.error) setMessage(result.error.message); else if (mode === 'signup' && !result.data.session) setMessage('Проверь почту и подтверди регистрацию.'); }
  async function solve() {
    if (!supabase || !user) { setMessage('Сначала войди в аккаунт.'); return; }
    if (!prompt.trim()) return;
    setBusy(true); setMessage(''); setAnswer('');
    try {
      const { data, error } = await supabase.functions.invoke('solve-task', { body: { prompt } });
      if (error) {
        const context = (error as any).context;
        let detail = error.message;
        if (context && typeof context.clone === 'function') {
          try { const body = await context.clone().json(); detail = body.error || body.message || detail; }
          catch { try { detail = (await context.clone().text()) || detail; } catch {} }
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      setAnswer(data.answer); await loadHistory();
    } catch (e: any) { setMessage(e.message || 'Не удалось получить ответ.'); }
    finally { setBusy(false); }
  }
  return <div className="app"><header><a className="brand" href="#"><span className="logo">G</span> GDZMaster</a><div className="head-actions"><span className="tag">Учись с пониманием</span><button className="ghost" onClick={() => setDark(!dark)}>{dark ? '☀️ Светлая' : '🌙 Тёмная'}</button></div></header>
    <main><section className="hero"><div className="eyebrow">ТВОЙ УЧЕБНЫЙ ПОМОЩНИК</div><h1>Разберём задание<br/><em>вместе.</em></h1><p>Краткие решения, понятные объяснения и история твоих занятий — в одном месте.</p></section>
    {!supabase && <div className="notice">Подключи Supabase: добавь <b>VITE_SUPABASE_URL</b> и <b>VITE_SUPABASE_PUBLISHABLE_KEY</b> в настройки GitHub Actions Variables.</div>}
    <section className="panel auth"><div><h2>{user ? 'Ты вошёл в GDZMaster' : 'Вход и регистрация'}</h2><p className="muted">{user ? user.email : 'Создай аккаунт, чтобы сохранять историю решений.'}</p></div>{user ? <button className="secondary" onClick={() => supabase?.auth.signOut()}>Выйти</button> : <div className="auth-form"><input type="email" placeholder="Электронная почта" value={email} onChange={e=>setEmail(e.target.value)}/><input type="password" placeholder="Пароль" value={password} onChange={e=>setPassword(e.target.value)}/><div className="row"><button className="secondary" onClick={()=>auth('signin')} disabled={!supabase}>Войти</button><button className="primary" onClick={()=>auth('signup')} disabled={!supabase}>Регистрация</button></div></div>}</section>
    {user && <section className="panel mesh-panel"><div className="eyebrow">МЭШ · ИМПОРТ ЗАДАНИЙ</div><h2>Подключить задание из МЭШ</h2><p className="muted">Открой МЭШ, скопируй условие ЦДЗ и вставь сюда. Или загрузи скриншот — GDZMaster распознает текст на нём. Пароль и токен МЭШ не нужны.</p><a className="secondary mesh-link" href="https://school.mos.ru/" target="_blank" rel="noreferrer">Открыть официальный сайт МЭШ ↗</a><textarea value={meshText} onChange={e=>setMeshText(e.target.value)} placeholder="Вставь сюда текст задания из МЭШ…" rows={4}/><div className="solve-row"><label className="secondary mesh-link" style={{display:'inline-flex',alignItems:'center',cursor:ocrBusy?'wait':'pointer'}}> {ocrBusy ? 'Распознаю…' : 'Загрузить скриншот'} <input type="file" accept="image/*" disabled={ocrBusy} style={{display:'none'}} onChange={async e=>{const file=e.target.files?.[0]; if(!file)return; if(file.size>10*1024*1024){setMeshStatus('Файл слишком большой. Выбери изображение до 10 МБ.');e.target.value='';return;} setOcrBusy(true);setMeshStatus('Распознаю текст на изображении…');try{const worker=await createWorker('rus+eng');const result=await worker.recognize(file);await worker.terminate();const text=result.data.text.trim();if(text){setMeshText(prev=>prev ? prev+'\\n'+text : text);setMeshStatus('Текст распознан. Проверь его и нажми «Передать решателю».');}else setMeshStatus('Не удалось распознать текст. Попробуй более чёткий скриншот или вставь условие вручную.');}catch(err){setMeshStatus('Не удалось распознать изображение. Попробуй вставить текст задания вручную.');}finally{setOcrBusy(false);e.target.value='';}}}/></label><button className="primary" disabled={!meshText.trim()} onClick={()=>{setPrompt(meshText.trim());setMeshStatus('Задание перенесено в поле решателя ниже.');document.querySelector('.solver')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Передать решателю ↓</button></div>{meshStatus && <p className="message">{meshStatus}</p>}<p className="muted small">Это импорт текста/скриншота, а не автоматическое чтение списка ЦДЗ из аккаунта МЭШ. Автовход и отправка ответов в дневник не подключены.</p></section>}
    <section className="panel solver"><div className="section-title"><div><div className="eyebrow">ИИ-ПОМОЩНИК</div><h2>Какое задание разберём?</h2></div><span className="spark">✦</span></div><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Например: Математика, 6 класс, № 4.300 — или просто вставь условие задания..." rows={5}/><div className="solve-row"><span className="muted small">Определит предмет, при необходимости найдёт упражнение в интернете и сохранит решение в истории.</span><button className="primary" onClick={solve} disabled={busy || !supabase || !user}>{busy ? 'Думаю…' : 'Решить задание →'}</button></div>{message && <p className="message">{message}</p>}{answer && <div className="answer"><h3>Разбор задания</h3><FormattedAnswer content={answer}/></div>}</section>
    {user && <section className="panel"><div className="section-title"><h2>История решений</h2><button className="ghost" onClick={loadHistory}>Обновить</button></div>{history.length ? history.map(item=><article className="history" key={item.id}><b>{item.prompt}</b><div className="history-answer"><FormattedAnswer content={item.answer}/></div><small>{new Date(item.created_at).toLocaleString('ru-RU')}</small></article>) : <p className="muted">Пока здесь пусто. Реши первое задание!</p>}</section>}
    <footer>GDZMaster · Учебный помощник. Используй ответы, чтобы разобраться в теме.</footer></main></div>;
}
