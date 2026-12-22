// ============================================================
//  admin.js — pannello admin (si carica solo al click sull'ingranaggio)
//   • accesso con Google (solo mail autorizzate in firestore.rules)
//   • risultati dei voti in tempo reale
//   • sondaggi multipli (aprire / chiudere / archiviare)
//   • gestione giochi con editor e ritaglio foto
// ============================================================
import { db, app, watchGames, slugName } from './db.js';
import {
  FB, esc, toast, setHTML, askConfirm, askText, fmtDateTime, fmtAgo, timeToMin, pad, downloadCSV, chunk
} from './admin-util.js';
import * as fs from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  gamesTabHTML, renderGameList, mountEditor, unmountEditor, onGameAction, onGameInput
} from './admin-games.js';
import { toolsTabHTML, onToolsAction } from './admin-tools.js';

// CSS caricato solo ora (il sito pubblico resta leggero)
const cssLink = document.createElement('link');
cssLink.rel = 'stylesheet'; cssLink.href = 'admin.css';
document.head.appendChild(cssLink);
const cssReady = new Promise(r => { cssLink.onload = cssLink.onerror = r; });

const auth = getAuth(app);
const root = document.getElementById('adminPanel');

const S = {
  authReady: false, user: null, isAdmin: false,
  tab: 'results',
  games: [], polls: [], activePollId: null, pollCounts: {},
  pollId: null, votes: [],
  filters: { from: '', fromT: '', to: '', toT: '', players: '', onlyFit: false },
  showZero: false, expanded: new Set(),
  gq: '', gvis: 'all', edit: null
};
const ctx = { S, db, fs, render, toast };
let unsubs = [], unsubVotes = null, built = false, authBound = false;

const PRESET_NAMES = () => [...document.querySelectorAll('#nameButtonsGrid .name-preset-btn')]
  .map(b => b.dataset.name).filter(n => n && n !== '__altro__');

// ────────────────────────────────────────────────────────────
//  APRI / CHIUDI
// ────────────────────────────────────────────────────────────
export async function openAdmin() {
  await cssReady;
  if (!built) { buildShell(); built = true; }
  root.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (!authBound) {
    authBound = true;
    onAuthStateChanged(auth, async user => {
      S.user = user; S.authReady = true; S.isAdmin = false;
      if (user) {
        try { await fs.getDoc(fs.doc(db, 'adminProbe', 'x')); S.isAdmin = true; }
        catch (e) { if (e.code !== 'permission-denied') console.error(e); }
      }
      stopData();
      if (S.isAdmin && !root.classList.contains('hidden')) startData();
      render();
    });
  } else if (S.isAdmin) {
    startData();
  }
  render();
}

function closeAdmin() {
  if (S.edit) { unmountEditor(ctx); S.edit = null; }
  stopData();
  root.classList.add('hidden');
  document.body.style.overflow = 'auto';
}

// ────────────────────────────────────────────────────────────
//  DATI IN TEMPO REALE
// ────────────────────────────────────────────────────────────
function startData() {
  stopData();
  unsubs.push(watchGames(list => { S.games = list; refreshData(); }, e => toast('Giochi: ' + e.code, 'err')));
  unsubs.push(fs.onSnapshot(fs.collection(db, 'polls'), snap => {
    S.polls = snap.docs.map(d => ({ id: d.id, ...d.data(), at: d.data().createdAt?.toDate?.() || new Date() }))
      .sort((a, b) => b.at - a.at);
    if (!S.pollId || !S.polls.some(p => p.id === S.pollId)) {
      S.pollId = (S.polls.find(p => p.id === S.activePollId) || S.polls[0])?.id || null;
      subscribeVotes();
    }
    refreshData(true);
  }, e => toast('Sondaggi: ' + e.code, 'err')));
  unsubs.push(fs.onSnapshot(fs.doc(db, 'config', 'app'), s => {
    S.activePollId = s.data()?.activePollId || null;
    if (!S.pollId && S.activePollId) { S.pollId = S.activePollId; subscribeVotes(); }
    refreshData(true);
  }));
}

function stopData() {
  unsubs.forEach(u => u()); unsubs = [];
  if (unsubVotes) { unsubVotes(); unsubVotes = null; }
}

function subscribeVotes() {
  if (unsubVotes) { unsubVotes(); unsubVotes = null; }
  S.votes = [];
  if (!S.pollId) return;
  unsubVotes = fs.onSnapshot(
    fs.query(fs.collection(db, 'votes'), fs.where('pollId', '==', S.pollId)),
    snap => {
      S.votes = snap.docs.map(d => {
        const v = d.data();
        return { id: d.id, name: v.name, gameIds: v.gameIds || [], at: v.votedAt?.toDate?.() || new Date() };
      }).sort((a, b) => b.at - a.at);
      refreshData();
    },
    e => toast('Voti: ' + (e.code === 'permission-denied' ? 'permesso negato' : e.message), 'err'));
}

/** Aggiorna solo la parte dinamica della scheda aperta (non tocca moduli in modifica) */
function refreshData(pollsChanged = false) {
  if (!S.isAdmin) return;
  if (S.tab === 'results') {
    if (pollsChanged) fillPollSelect();
    renderResultsData();
  } else if (S.tab === 'games' && !S.edit) renderGameList(ctx);
  else if (S.tab === 'polls') renderPolls();
}

// ────────────────────────────────────────────────────────────
//  GUSCIO + RENDER
// ────────────────────────────────────────────────────────────
function buildShell() {
  root.innerHTML = `
  <div class="ad-sheet" role="dialog" aria-modal="true" aria-label="Pannello admin">
    <header class="ad-head">
      <h2>Pannello Admin</h2>
      <div class="ad-user" id="adUser"></div>
      <button class="ad-x" data-act="close" aria-label="Chiudi">✕</button>
    </header>
    <nav class="ad-tabs hidden" id="adTabs">
      <button data-act="tab" data-tab="results">📊 <span>Risultati</span></button>
      <button data-act="tab" data-tab="games">🎲 <span>Giochi</span></button>
      <button data-act="tab" data-tab="polls">🗳️ <span>Sondaggi</span></button>
      <button data-act="tab" data-tab="tools">🧰 <span>Strumenti</span></button>
    </nav>
    <main class="ad-body" id="adBody"></main>
  </div>`;

  root.addEventListener('click', async e => {
    if (e.target === root) { closeAdmin(); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    try {
      if (await onCore(act, el)) return;
      if (act.startsWith('g-') && await onGameAction(ctx, act, el)) return;
      if (act.startsWith('t-') && await onToolsAction(ctx, act, el)) return;
    } catch (err) {
      console.error(err);
      toast(err.code === 'permission-denied' ? 'Permesso negato: questo account è admin?' : (err.message || 'Errore'), 'err');
    }
  });
  const onBind = e => {
    const el = e.target;
    if (!el.dataset?.bind) return;
    // I campi di testo si aggiornano mentre scrivi ('input'); il 'change' scatta anche al
    // semplice blur e ridisegnerebbe la lista proprio mentre tocchi un bottone (tocco perso).
    const isText = el.tagName === 'INPUT' && ['text', 'search', 'number'].includes(el.type);
    if (e.type === 'change' && isText) return;
    if (onGameInput(ctx, el)) return;
    onFilterBind(el);
  };
  root.addEventListener('input', onBind);
  root.addEventListener('change', onBind);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !root.classList.contains('hidden') && !document.querySelector('.ad-dialog-ov')) closeAdmin(); });
}

function render() {
  const body = document.getElementById('adBody');
  const tabs = document.getElementById('adTabs');
  const userEl = document.getElementById('adUser');

  if (!S.authReady) {
    tabs.classList.add('hidden'); userEl.innerHTML = '';
    body.innerHTML = '<div class="ad-center ad-muted">Controllo accesso…</div>';
    return;
  }
  if (!S.user) {
    tabs.classList.add('hidden'); userEl.innerHTML = '';
    body.innerHTML = `
      <div class="ad-center ad-login">
        <div class="ad-login-ico">🔐</div>
        <h3>Area riservata</h3>
        <p class="ad-muted">Accedi con l’account Google autorizzato per vedere i risultati e gestire i giochi.</p>
        <button class="ad-gbtn" data-act="login">
          <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
          Accedi con Google
        </button>
        <p class="ad-err" id="adLoginErr"></p>
      </div>`;
    return;
  }
  userEl.innerHTML = `${S.user.photoURL ? `<img src="${esc(S.user.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}
    <span>${esc(S.user.email || '')}</span><button class="ad-link" data-act="logout">Esci</button>`;

  if (!S.isAdmin) {
    tabs.classList.add('hidden');
    body.innerHTML = `
      <div class="ad-center ad-login">
        <div class="ad-login-ico">⛔</div>
        <h3>Account non autorizzato</h3>
        <p class="ad-muted"><b>${esc(S.user.email || '')}</b> non è nell’elenco degli admin.<br>
        Aggiungi questa mail in <code>firestore.rules</code> (funzione <code>isAdmin</code>) e pubblica le regole, poi riprova.</p>
        <button class="ad-btn primary" data-act="logout">Usa un altro account</button>
      </div>`;
    return;
  }

  tabs.classList.remove('hidden');
  tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  switch (S.tab) {
    case 'results': body.innerHTML = resultsShell(); fillPollSelect(); renderResultsData(); break;
    case 'games':
      body.innerHTML = gamesTabHTML(ctx);
      if (S.edit) mountEditor(ctx); else renderGameList(ctx);
      break;
    case 'polls': body.innerHTML = pollsShell(); renderPolls(); break;
    case 'tools': body.innerHTML = toolsTabHTML(ctx); break;
  }
}

// ────────────────────────────────────────────────────────────
//  AZIONI DEL CORE
// ────────────────────────────────────────────────────────────
async function onCore(act, el) {
  switch (act) {
    case 'close': closeAdmin(); return true;
    case 'login': {
      const err = document.getElementById('adLoginErr');
      err.textContent = '';
      try { await signInWithPopup(auth, new GoogleAuthProvider()); }
      catch (e) {
        const m = {
          'auth/popup-blocked': 'Il browser ha bloccato la finestra di accesso: consentila e riprova.',
          'auth/popup-closed-by-user': 'Accesso annullato.',
          'auth/cancelled-popup-request': 'Accesso annullato.',
          'auth/unauthorized-domain': 'Questo dominio non è autorizzato: in Firebase → Authentication → Impostazioni → Domini autorizzati aggiungi il dominio del sito.',
          'auth/operation-not-allowed': 'L’accesso con Google non è attivo: Firebase → Authentication → Metodo di accesso → abilita Google.'
        }[e.code];
        err.textContent = m || ('Errore di accesso: ' + (e.code || e.message));
      }
      return true;
    }
    case 'logout': if (S.edit) { unmountEditor(ctx); S.edit = null; } await signOut(auth); return true;
    case 'tab':
      if (S.edit) { unmountEditor(ctx); S.edit = null; }
      S.tab = el.dataset.tab; render();
      document.getElementById('adBody').scrollTop = 0;
      if (S.tab === 'polls') loadPollCounts();
      return true;

    // — risultati
    case 'r-expand': {
      const id = el.dataset.id;
      S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id);
      renderResultsData(); return true;
    }
    case 'r-zero': S.showZero = !S.showZero; renderResultsData(); return true;
    case 'v-del': {
      const v = S.votes.find(x => x.id === el.dataset.id);
      if (await askConfirm(`Cancellare il voto di <b>${esc(v.name)}</b>?`, { okText: 'Cancella', danger: true })) {
        await fs.deleteDoc(fs.doc(db, 'votes', v.id)); toast('Voto cancellato');
        fs.deleteDoc(fs.doc(db, 'voters', v.id)).catch(() => {});   // il nome torna tra i pulsanti
      }
      return true;
    }
    case 'r-csv-votes': exportVotes(); return true;
    case 'r-csv-rank': exportRanking(); return true;
    case 'r-reset': {
      const p = pollById(S.pollId);
      if (!S.votes.length) { toast('Non ci sono voti da cancellare'); return true; }
      if (await askConfirm(`Cancellare tutti i <b>${S.votes.length}</b> voti di <b>${esc(p?.name || '')}</b>?<br><small>L’azione non si può annullare. Gli altri sondaggi non vengono toccati.</small>`,
        { okText: 'Cancella tutto', danger: true })) {
        await deleteVotes(S.votes.map(v => v.id)); toast('Voti cancellati');
      }
      return true;
    }
    case 'f-reset':
      S.filters = { from: '', fromT: '', to: '', toT: '', players: '', onlyFit: false };
      syncFilterInputs(); renderResultsData(); return true;
    case 'f-quick': quickRange(el.dataset.q); return true;
    case 'f-voters':
      S.filters.players = String(S.votes.length || ''); syncFilterInputs(); renderResultsData(); return true;

    // — sondaggi
    case 'p-toggle': {
      const p = pollById(el.dataset.id || S.pollId);
      await fs.updateDoc(fs.doc(db, 'polls', p.id), { status: p.status === 'open' ? 'closed' : 'open' });
      toast(p.status === 'open' ? 'Sondaggio chiuso 🔒' : 'Sondaggio riaperto 🟢');
      return true;
    }
    case 'p-activate': await activatePoll(el.dataset.id); return true;
    case 'p-rename': {
      const p = pollById(el.dataset.id);
      const n = await askText('Rinomina sondaggio', p.name);
      if (n) await fs.updateDoc(fs.doc(db, 'polls', p.id), { name: n });
      return true;
    }
    case 'p-view': S.pollId = el.dataset.id; subscribeVotes(); S.tab = 'results'; render(); return true;
    case 'p-del': {
      const p = pollById(el.dataset.id);
      if (await askConfirm(`Eliminare il sondaggio <b>${esc(p.name)}</b> e <b>tutti i suoi voti</b>?`, { okText: 'Elimina', danger: true })) {
        const snap = await fs.getDocs(fs.query(fs.collection(db, 'votes'), fs.where('pollId', '==', p.id)));
        await deleteVotes(snap.docs.map(d => d.id));
        await fs.deleteDoc(fs.doc(db, 'polls', p.id));
        if (S.activePollId === p.id) await fs.setDoc(fs.doc(db, 'config', 'app'), { activePollId: fs.deleteField() }, { merge: true });
        toast('Sondaggio eliminato');
      }
      return true;
    }
    case 'p-create': {
      const name = document.getElementById('adNewPoll').value.trim();
      if (!name) { toast('Dai un nome al sondaggio', 'err'); return true; }
      const active = document.getElementById('adNewActive').checked;
      const ref = fs.doc(fs.collection(db, 'polls'));
      const b = fs.writeBatch(db);
      b.set(ref, { name, status: 'open', createdAt: fs.serverTimestamp() });
      if (active) {
        if (S.activePollId && pollById(S.activePollId)) b.update(fs.doc(db, 'polls', S.activePollId), { status: 'closed' });
        b.set(fs.doc(db, 'config', 'app'), { activePollId: ref.id }, { merge: true });
      }
      await b.commit();
      S.pollId = ref.id; subscribeVotes();
      toast(active ? 'Sondaggio creato e attivo 🟢' : 'Sondaggio creato');
      document.getElementById('adNewPoll').value = defaultPollName();
      return true;
    }
  }
  return false;
}

const pollById = id => S.polls.find(p => p.id === id);
const defaultPollName = () => { const d = new Date(); return `Serata ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };

async function activatePoll(id) {
  const b = fs.writeBatch(db);
  if (S.activePollId && S.activePollId !== id && pollById(S.activePollId)) b.update(fs.doc(db, 'polls', S.activePollId), { status: 'closed' });
  b.update(fs.doc(db, 'polls', id), { status: 'open' });
  b.set(fs.doc(db, 'config', 'app'), { activePollId: id }, { merge: true });
  await b.commit();
  toast('Ora il sito vota su questo sondaggio 🟢');
}

async function deleteVotes(ids) {
  for (const part of chunk(ids, 400)) {
    const b = fs.writeBatch(db);
    part.forEach(id => b.delete(fs.doc(db, 'votes', id)));
    await b.commit();
    // stessi id nell'elenco pubblico "ha votato" (a parte: se le regole sono vecchie non blocca nulla)
    const v = fs.writeBatch(db);
    part.forEach(id => v.delete(fs.doc(db, 'voters', id)));
    await v.commit().catch(() => {});
  }
}

// ────────────────────────────────────────────────────────────
//  RISULTATI
// ────────────────────────────────────────────────────────────
function resultsShell() {
  const f = S.filters;
  return `
  <div class="ad-toolbar">
    <select class="ad-input grow" id="adPollSel" data-bind="poll" aria-label="Sondaggio"></select>
    <span id="adPollState"></span>
  </div>

  <details class="ad-card ad-filt" id="adFilt"${hasFilters() ? ' open' : ''}>
    <summary>🔎 Filtri <span class="ad-badge" id="adFiltBadge"></span></summary>
    <div class="ad-chips">
      <button class="ad-chip" data-act="f-quick" data-q="hour">Ultima ora</button>
      <button class="ad-chip" data-act="f-quick" data-q="3h">Ultime 3 ore</button>
      <button class="ad-chip" data-act="f-quick" data-q="today">Oggi</button>
      <button class="ad-chip" data-act="f-reset">✕ Azzera</button>
    </div>
    <div class="ad-fgrid">
      <label class="ad-lbl">Dal <input class="ad-input" type="date" data-bind="f-from" value="${f.from}"></label>
      <label class="ad-lbl">dalle ore <input class="ad-input" type="time" data-bind="f-fromT" value="${f.fromT}"></label>
      <label class="ad-lbl">Al <input class="ad-input" type="date" data-bind="f-to" value="${f.to}"></label>
      <label class="ad-lbl">alle ore <input class="ad-input" type="time" data-bind="f-toT" value="${f.toT}"></label>
    </div>
    <p class="ad-muted">Se metti solo le ore (senza date) conta quella fascia oraria di ogni giorno.</p>
    <div class="ad-fgrid">
      <label class="ad-lbl">Persone che giocano <input class="ad-input" type="number" inputmode="numeric" min="1" max="50" data-bind="f-players" placeholder="es. 5" value="${f.players}"></label>
      <label class="ad-switch"><input type="checkbox" data-bind="f-onlyfit"${f.onlyFit ? ' checked' : ''}> <span>Solo giochi adatti a quel numero</span></label>
    </div>
    <button class="ad-btn ghost small" data-act="f-voters">👥 Usa il numero di chi ha votato</button>
  </details>

  <div id="adResData"></div>`;
}

function fillPollSelect() {
  const sel = document.getElementById('adPollSel');
  if (!sel) return;
  sel.innerHTML = S.polls.length
    ? S.polls.map(p => `<option value="${esc(p.id)}"${p.id === S.pollId ? ' selected' : ''}>${esc(p.name)}${p.id === S.activePollId ? ' · attivo' : ''}${p.status === 'closed' ? ' 🔒' : ''}</option>`).join('')
    : '<option>Nessun sondaggio</option>';
  const p = pollById(S.pollId);
  document.getElementById('adPollState').innerHTML = p
    ? `<button class="ad-btn small ${p.status === 'open' ? 'ghost' : 'primary'}" data-act="p-toggle" data-id="${esc(p.id)}">${p.status === 'open' ? '🔒 Chiudi voto' : '🟢 Riapri voto'}</button>`
    : '';
}

function hasFilters() { const f = S.filters; return !!(f.from || f.fromT || f.to || f.toT || f.players); }

function onFilterBind(el) {
  const k = el.dataset.bind;
  if (k === 'poll') { S.pollId = el.value; subscribeVotes(); fillPollSelect(); renderResultsData(); return; }
  const map = { 'f-from': 'from', 'f-fromT': 'fromT', 'f-to': 'to', 'f-toT': 'toT', 'f-players': 'players' };
  if (map[k]) S.filters[map[k]] = el.value;
  else if (k === 'f-onlyfit') S.filters.onlyFit = el.checked;
  else return;
  renderResultsData();
}

function syncFilterInputs() {
  const f = S.filters;
  const set = (k, v) => { const e = document.querySelector(`[data-bind="${k}"]`); if (e) e.value = v; };
  set('f-from', f.from); set('f-fromT', f.fromT); set('f-to', f.to); set('f-toT', f.toT); set('f-players', f.players);
  const c = document.querySelector('[data-bind="f-onlyfit"]'); if (c) c.checked = f.onlyFit;
}

function quickRange(q) {
  const now = new Date(), d = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`, t = x => `${pad(x.getHours())}:${pad(x.getMinutes())}`;
  const f = S.filters;
  if (q === 'today') { f.from = d(now); f.fromT = '00:00'; f.to = d(now); f.toT = '23:59'; }
  else { const from = new Date(now.getTime() - (q === 'hour' ? 1 : 3) * 3600e3); f.from = d(from); f.fromT = t(from); f.to = d(now); f.toT = t(now); }
  syncFilterInputs(); renderResultsData();
}

function inRange(v) {
  const f = S.filters, at = v.at;
  if (f.from || f.to) {
    if (f.from && at < new Date(`${f.from}T${f.fromT || '00:00'}:00`)) return false;
    if (f.to && at > new Date(`${f.to}T${f.toT || '23:59'}:59.999`)) return false;
    return true;
  }
  if (f.fromT || f.toT) {                       // solo fascia oraria
    const m = at.getHours() * 60 + at.getMinutes();
    const a = f.fromT ? timeToMin(f.fromT) : 0, b = f.toT ? timeToMin(f.toT) : 1439;
    return a <= b ? (m >= a && m <= b) : (m >= a || m <= b);   // 22:00–02:00 ok
  }
  return true;
}

function computeRanking(votes) {
  const tally = new Map();
  votes.forEach(v => v.gameIds.forEach(id => {
    if (!tally.has(id)) tally.set(id, []);
    tally.get(id).push(v.name);
  }));
  const byId = new Map(S.games.map(g => [g.id, g]));
  const N = parseInt(S.filters.players, 10) || 0;
  const rows = [...new Set([...byId.keys(), ...tally.keys()])].map(id => {
    const g = byId.get(id), voters = tally.get(id) || [];
    return {
      id, g, voters, count: voters.length,
      name: g?.name || '(gioco eliminato)',
      fit: !N ? true : !!g && g.players.min <= N && N <= g.players.max
    };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'it'));
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.count !== prev) { rank = i + 1; prev = r.count; } r.rank = rank; });
  return rows;
}

function renderResultsData() {
  const box = document.getElementById('adResData');
  if (!box) return;
  const badge = document.getElementById('adFiltBadge');

  if (!S.polls.length) {
    setHTML(box, `<div class="ad-empty">Non c’è ancora nessun sondaggio.<br>Creane uno dalla scheda <b>🗳️ Sondaggi</b> (o importa i giochi da <b>🧰 Strumenti</b>, che ne crea uno in automatico).</div>`);
    return;
  }
  const votes = S.votes.filter(inRange);
  if (badge) badge.textContent = hasFilters() ? `${votes.length}/${S.votes.length} voti` : '';

  const rows = computeRanking(votes);
  const total = votes.reduce((n, v) => n + v.gameIds.length, 0);
  const voted = rows.filter(r => r.count > 0);
  const poll = pollById(S.pollId);

  // — riepilogo
  let html = `
  <div class="ad-kpis">
    <div class="ad-kpi"><b>${votes.length}</b><span>partecipanti</span></div>
    <div class="ad-kpi"><b>${total}</b><span>voti dati</span></div>
    <div class="ad-kpi"><b>${voted.length}</b><span>giochi votati</span></div>
    <div class="ad-kpi"><b>${votes.length ? (total / votes.length).toFixed(1) : '0'}</b><span>giochi a testa</span></div>
  </div>`;

  if (!votes.length) {
    html += `<div class="ad-empty">${S.votes.length ? 'Nessun voto in questa fascia di date/ore.' : 'Ancora nessun voto' + (poll?.status === 'closed' ? ' (sondaggio chiuso)' : ' — appena arrivano li vedi qui in tempo reale ✨')}</div>`;
    setHTML(box, html);
    return;
  }

  // — podio
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const podium = voted.filter(r => r.rank <= 3 && r.fit).slice(0, 3);
  if (podium.length) {
    html += `<div class="ad-podium">${podium.map(r => `
      <div class="ad-pod r${r.rank}">
        <div class="ad-medal">${medal[r.rank]}</div>
        ${r.g?.image ? `<img src="${r.g.image}" alt="">` : '<div class="ad-nothumb big">🎲</div>'}
        <b>${esc(r.name)}</b>
        <span>${r.count} ${r.count === 1 ? 'voto' : 'voti'} · ${Math.round(r.count / votes.length * 100)}%</span>
      </div>`).join('')}</div>`;
  }

  // — classifica
  let list = rows;
  if (S.filters.onlyFit && S.filters.players) list = list.filter(r => r.fit);
  const zero = list.filter(r => r.count === 0);
  const shown = S.showZero ? list : list.filter(r => r.count > 0);
  const max = voted[0]?.count || 1;
  html += `<h4 class="ad-h">Classifica${S.filters.players ? ` <small>· per ${esc(S.filters.players)} persone</small>` : ''}</h4><div class="ad-rank">`;
  html += shown.map(r => {
    const open = S.expanded.has(r.id);
    return `
    <div class="ad-rrow${r.fit ? '' : ' nofit'}${open ? ' open' : ''}">
      <button class="ad-rmain" data-act="r-expand" data-id="${esc(r.id)}" aria-expanded="${open}">
        <span class="ad-rpos">${r.count ? r.rank : '–'}</span>
        ${r.g?.image ? `<img class="ad-thumb" src="${r.g.image}" alt="" loading="lazy">` : '<span class="ad-thumb ad-nothumb">🎲</span>'}
        <span class="ad-rbody">
          <b>${esc(r.name)}</b>
          <span class="ad-bar"><i style="width:${Math.max(r.count ? 4 : 0, r.count / max * 100)}%"></i></span>
          ${r.g ? `<small>👥 ${r.g.players.min}-${r.g.players.max}${!r.fit ? ' · non adatto a ' + esc(S.filters.players) : ''}</small>` : ''}
        </span>
        <span class="ad-rcount"><b>${r.count}</b><small>${Math.round(r.count / votes.length * 100)}%</small></span>
      </button>
      ${open ? `<div class="ad-voters">${r.voters.length ? r.voters.map(n => `<span class="ad-chip static">${esc(n)}</span>`).join('') : '<span class="ad-muted">Nessuno</span>'}</div>` : ''}
    </div>`;
  }).join('');
  html += '</div>';
  if (zero.length) html += `<button class="ad-btn ghost small" data-act="r-zero">${S.showZero ? 'Nascondi' : 'Mostra anche'} i ${zero.length} giochi senza voti</button>`;

  // — chi manca
  const all = new Set(S.votes.map(v => slugName(v.name)));
  const missing = PRESET_NAMES().filter(n => !all.has(slugName(n)));
  html += `<h4 class="ad-h">Chi non ha ancora votato <small>· ${missing.length}</small></h4>
    <div class="ad-chips">${missing.length ? missing.map(n => `<span class="ad-chip static miss">${esc(n)}</span>`).join('') : '<span class="ad-muted">Hanno votato tutti 🎉</span>'}</div>`;

  // — voti singoli
  html += `<h4 class="ad-h">Voti ricevuti <small>· ${votes.length}</small></h4><div class="ad-votes">` +
    votes.map(v => `
    <div class="ad-vote">
      <div class="ad-vhead">
        <b>${esc(v.name)}</b>
        <span class="ad-muted" title="${esc(fmtDateTime(v.at))}">${fmtDateTime(v.at)} · ${fmtAgo(v.at)}</span>
        <button class="ad-ico" data-act="v-del" data-id="${esc(v.id)}" title="Cancella questo voto">🗑️</button>
      </div>
      <div class="ad-chips">${v.gameIds.map(id => `<span class="ad-chip static">${esc(S.games.find(g => g.id === id)?.name || id)}</span>`).join('')}</div>
    </div>`).join('') + '</div>';

  html += `<div class="ad-actions">
      <button class="ad-btn ghost" data-act="r-csv-rank">⬇ Classifica (CSV)</button>
      <button class="ad-btn ghost" data-act="r-csv-votes">⬇ Voti singoli (CSV)</button>
      <button class="ad-btn danger" data-act="r-reset">🗑 Azzera i voti di questo sondaggio</button>
    </div>`;
  setHTML(box, html);
}

function exportRanking() {
  const votes = S.votes.filter(inRange), rows = computeRanking(votes).filter(r => r.count > 0);
  downloadCSV(`classifica-${slugName(pollById(S.pollId)?.name || 'sondaggio')}.csv`,
    [['Posizione', 'Gioco', 'Voti', '% partecipanti', 'Chi lo ha votato'],
      ...rows.map(r => [r.rank, r.name, r.count, Math.round(r.count / votes.length * 100) + '%', r.voters.join(', ')])]);
}
function exportVotes() {
  const votes = S.votes.filter(inRange);
  downloadCSV(`voti-${slugName(pollById(S.pollId)?.name || 'sondaggio')}.csv`,
    [['Partecipante', 'Data', 'Ora', 'N. giochi', 'Giochi'],
      ...votes.map(v => [v.name, `${pad(v.at.getDate())}/${pad(v.at.getMonth() + 1)}/${v.at.getFullYear()}`, `${pad(v.at.getHours())}:${pad(v.at.getMinutes())}`,
        v.gameIds.length, v.gameIds.map(id => S.games.find(g => g.id === id)?.name || id).join(', ')])]);
}

// ────────────────────────────────────────────────────────────
//  SONDAGGI
// ────────────────────────────────────────────────────────────
function pollsShell() {
  return `
  <section class="ad-card">
    <h4>＋ Nuovo sondaggio</h4>
    <p class="ad-p">Un sondaggio per serata: i voti restano separati e li ritrovi sempre qui sotto.</p>
    <div class="ad-toolbar">
      <input class="ad-input grow" id="adNewPoll" maxlength="60" value="${esc(defaultPollName())}">
      <button class="ad-btn primary" data-act="p-create">Crea</button>
    </div>
    <label class="ad-switch"><input type="checkbox" id="adNewActive" checked> <span>Rendilo subito il sondaggio del sito (chiude quello attuale)</span></label>
  </section>
  <div id="adPollList" class="ad-list"></div>`;
}

async function loadPollCounts() {
  await Promise.all(S.polls.map(async p => {
    try {
      const c = await fs.getCountFromServer(fs.query(fs.collection(db, 'votes'), fs.where('pollId', '==', p.id)));
      S.pollCounts[p.id] = c.data().count;
    } catch { /* offline: pazienza */ }
  }));
  if (S.tab === 'polls') renderPolls();
}

function renderPolls() {
  const el = document.getElementById('adPollList');
  if (!el) return;
  if (!S.polls.length) { setHTML(el, '<div class="ad-empty">Nessun sondaggio. Creane uno qui sopra.</div>'); return; }
  setHTML(el, S.polls.map(p => {
    const active = p.id === S.activePollId, open = p.status === 'open';
    const n = S.pollCounts[p.id];
    return `
    <div class="ad-prow${active ? ' active' : ''}">
      <div class="ad-pbody">
        <b>${esc(p.name)}</b>
        <small>${fmtDateTime(p.at)}${n != null ? ` · ${n} ${n === 1 ? 'partecipante' : 'partecipanti'}` : ''}</small>
        <div>
          ${active ? '<span class="ad-tag live">● Sul sito</span>' : ''}
          <span class="ad-tag ${open ? 'open' : 'closed'}">${open ? 'Aperto' : 'Chiuso'}</span>
        </div>
      </div>
      <div class="ad-pact">
        <button class="ad-btn small primary" data-act="p-view" data-id="${esc(p.id)}">📊 Risultati</button>
        ${active ? '' : `<button class="ad-btn small ghost" data-act="p-activate" data-id="${esc(p.id)}">Usa sul sito</button>`}
        <button class="ad-btn small ghost" data-act="p-toggle" data-id="${esc(p.id)}">${open ? '🔒 Chiudi' : '🟢 Riapri'}</button>
        <button class="ad-ico" data-act="p-rename" data-id="${esc(p.id)}" title="Rinomina">✏️</button>
        <button class="ad-ico" data-act="p-del" data-id="${esc(p.id)}" title="Elimina">🗑️</button>
      </div>
    </div>`;
  }).join(''));
}
