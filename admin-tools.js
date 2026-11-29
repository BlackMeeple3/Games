// ============================================================
//  admin-tools.js — importer una-tantum dal vecchio sito
//   1) giochi + foto da games-data.js e cartella games/  → Firestore
//   2) vecchi voti da Supabase                           → Firestore
// ============================================================
import { esc, toast, askConfirm, resizeToDataUrl, chunk } from './admin-util.js';

const SUPABASE_URL = 'https://axdwlpufjxbjxqtuveal.supabase.co';
const SUPABASE_KEY = 'sb_publishable_j3_92NhNt3Ui-GDFxbpcbQ_Km4oDBDg';

export function toolsTabHTML(ctx) {
  const n = ctx.S.games.length;
  return `
  <section class="ad-card">
    <h4>📦 Importa giochi e foto dal vecchio sito</h4>
    <p class="ad-p">Legge <code>games-data.js</code> e la cartella <code>games/</code> del sito, ridimensiona ogni foto
    (WebP leggero) e carica tutto su Firestore. Si fa <b>una volta sola</b>.
    Se una foto non si trova col nome esatto prova maiuscole/estensioni diverse; se non c’è affatto il gioco viene importato come <i>nascosto</i>.</p>
    <label class="ad-switch"><input type="checkbox" id="adImpOver"> <span>Sovrascrivi i giochi già presenti (${n} nel catalogo)</span></label>
    <button class="ad-btn primary" data-act="t-import-games">▶ Avvia importazione giochi</button>
  </section>

  <section class="ad-card">
    <h4>🗳️ Importa i vecchi voti da Supabase</h4>
    <p class="ad-p">Porta i voti già raccolti in un sondaggio chiuso chiamato “Storico (Supabase)”,
    così non perdi la cronologia. Se il vecchio database è stato disattivato, l’operazione si ferma con un avviso e non succede nulla.</p>
    <button class="ad-btn primary" data-act="t-import-votes">▶ Importa voti storici</button>
  </section>

  <pre id="adLog" class="ad-log hidden"></pre>`;
}

function logger() {
  const el = document.getElementById('adLog');
  el.classList.remove('hidden');
  el.textContent = '';
  return msg => { el.textContent += msg + '\n'; el.scrollTop = el.scrollHeight; };
}

async function loadLegacyGames() {
  const res = await fetch('games-data.js', { cache: 'no-store' });
  if (!res.ok) throw new Error('games-data.js non trovato nella cartella del sito');
  const text = await res.text();
  const arr = new Function(text + '\nreturn gamesRaw;')();
  if (!Array.isArray(arr)) throw new Error('games-data.js non contiene gamesRaw');
  return arr;
}

// Cerca la foto anche se il nome non coincide al 100% (maiuscole, .jpg/.jpeg/.png)
async function findImage(path) {
  const m = path.match(/^(.*\/)?([^/]+?)(\.[A-Za-z]+)?$/);
  const dir = m[1] || '', base = m[2], ext = m[3] || '';
  const exts = [...new Set([ext, '.jpg', '.jpeg', '.png', '.webp', '.JPG', '.JPEG', '.PNG'])];
  const bases = [...new Set([base, base.toLowerCase()])];
  const cands = [path];
  for (const b of bases) for (const e of exts) cands.push(`${dir}${b}${e}`);
  for (const c of [...new Set(cands)]) {
    try {
      const r = await fetch(encodeURI(c), { cache: 'force-cache' });
      if (r.ok && (r.headers.get('content-type') || '').startsWith('image/')) return { url: c, blob: await r.blob() };
    } catch { /* prova la prossima */ }
  }
  return null;
}

async function importGames(ctx) {
  const { S, fs, db } = ctx;
  const log = logger();
  const overwrite = document.getElementById('adImpOver').checked;
  let legacy;
  try { legacy = await loadLegacyGames(); } catch (e) { log('✗ ' + e.message); toast(e.message, 'err'); return; }
  log(`Trovati ${legacy.length} giochi nel vecchio elenco.`);

  const existing = new Set(S.games.map(g => g.id));
  let done = 0, skipped = 0, noImg = [];
  for (const [i, g] of legacy.entries()) {
    if (existing.has(g.id) && !overwrite) { skipped++; log(`↷ ${g.name}: già presente`); continue; }
    const { image: imgPath, pdfLink, ...rest } = g;
    const doc = { ...rest, updatedAt: fs.serverTimestamp() };
    if (pdfLink) doc.pdfLink = pdfLink.replace(/^\/+(?=games\/)/, '');   // percorso relativo: funziona ovunque
    try {
      const found = await findImage(imgPath);
      if (found) {
        const out = await resizeToDataUrl(found.blob);
        doc.image = out.dataUrl;
        log(`✓ [${i + 1}/${legacy.length}] ${g.name} — ${Math.round(out.bytes / 1024)} KB${found.url !== imgPath ? ' (trovata come ' + found.url + ')' : ''}`);
      } else {
        doc.image = ''; doc.hidden = true; noImg.push(g.name);
        log(`⚠ [${i + 1}/${legacy.length}] ${g.name}: foto non trovata → importato come nascosto`);
      }
      await fs.setDoc(fs.doc(db, 'games', g.id), doc);
      done++;
    } catch (e) {
      log(`✗ ${g.name}: ${e.code || e.message}`);
    }
  }

  // primo sondaggio, se non ce n'è nessuno
  if (!S.polls.length) {
    const ref = fs.doc(fs.collection(db, 'polls'));
    await fs.setDoc(ref, { name: 'Primo sondaggio', status: 'open', createdAt: fs.serverTimestamp() });
    await fs.setDoc(fs.doc(db, 'config', 'app'), { activePollId: ref.id }, { merge: true });
    log('✓ Creato il sondaggio “Primo sondaggio” (aperto e attivo)');
  }

  log(`\nFatto: ${done} importati, ${skipped} saltati${noImg.length ? ', senza foto: ' + noImg.join(', ') : ''}.`);
  if (noImg.length) log('Per i giochi senza foto: Giochi → ✏️ → aggiungi la foto → compaiono nel sito.');
  toast(`Importati ${done} giochi ✓`);
}

async function importVotes(ctx) {
  const { fs, db } = ctx;
  const log = logger();
  const ok = await askConfirm('Importare i voti storici da Supabase in un nuovo sondaggio chiuso?', { okText: 'Importa' });
  if (!ok) { log('Annullato.'); return; }
  const get = async table => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&order=id.asc&limit=10000`, { headers: { apikey: SUPABASE_KEY } });
    if (!r.ok) throw new Error(`Supabase (${table}): HTTP ${r.status}`);
    return r.json();
  };
  try {
    log('Scarico i dati da Supabase…');
    const [parts, sels] = await Promise.all([get('participants'), get('selections')]);
    log(`Trovati ${parts.length} partecipanti e ${sels.length} scelte.`);
    const byP = new Map();
    sels.forEach(s => { if (!byP.has(s.participant_id)) byP.set(s.participant_id, []); byP.get(s.participant_id).push(s.game_id); });
    const votes = parts.filter(p => byP.has(p.id));
    if (!votes.length) { log('Nessun voto da importare.'); return; }

    const pollRef = fs.doc(fs.collection(db, 'polls'));
    await fs.setDoc(pollRef, { name: 'Storico (Supabase)', status: 'closed', createdAt: fs.Timestamp.fromDate(new Date(parts[0].created_at || Date.now())) });
    for (const part of chunk(votes, 400)) {
      const b = fs.writeBatch(db);
      part.forEach(p => b.set(fs.doc(db, 'votes', `legacy_${p.id}`), {
        pollId: pollRef.id, name: p.name || 'Anonimo', gameIds: [...new Set(byP.get(p.id))],
        votedAt: fs.Timestamp.fromDate(new Date(p.created_at || Date.now()))
      }));
      await b.commit();
    }
    log(`✓ Importati ${votes.length} voti nel sondaggio “Storico (Supabase)”.`);
    toast('Voti storici importati ✓');
  } catch (e) {
    log('✗ ' + e.message);
    log('Il vecchio database non risponde (forse è stato sospeso o protetto): niente è stato modificato.');
    toast('Importazione voti non riuscita', 'err');
  }
}

export async function onToolsAction(ctx, act, el) {
  if (act === 't-import-games') { el.disabled = true; await importGames(ctx); el.disabled = false; return true; }
  if (act === 't-import-votes') { el.disabled = true; await importVotes(ctx); el.disabled = false; return true; }
  return false;
}
