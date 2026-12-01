// ============================================================
//  admin-games.js — elenco giochi, editor guidato e ritaglio foto
// ============================================================
import { esc, toast, askConfirm, encodeCanvas, setHTML } from './admin-util.js';

const DIFF_HINT = ['Banale', 'Leggerissimo', 'Facile', 'Medio', 'Impegnativo', 'Pesante'];

// ────────────────────────────────────────────────────────────
//  ELENCO
// ────────────────────────────────────────────────────────────
export function gamesTabHTML(ctx) {
  return ctx.S.edit ? editorHTML(ctx) : `
    <div class="ad-toolbar">
      <input class="ad-input grow" data-bind="gq" type="search" placeholder="🔎 Cerca un gioco…" value="${esc(ctx.S.gq || '')}">
      <select class="ad-input" data-bind="gvis">
        <option value="all"${ctx.S.gvis === 'all' ? ' selected' : ''}>Tutti</option>
        <option value="visible"${ctx.S.gvis === 'visible' ? ' selected' : ''}>Visibili</option>
        <option value="hidden"${ctx.S.gvis === 'hidden' ? ' selected' : ''}>Nascosti</option>
      </select>
      <button class="ad-btn primary" data-act="g-new">＋ Nuovo gioco</button>
    </div>
    <div id="adGameStats" class="ad-muted"></div>
    <div id="adGameList" class="ad-list"></div>`;
}

export function renderGameList(ctx) {
  const list = document.getElementById('adGameList');
  if (!list) return;
  const { S } = ctx;
  const q = (S.gq || '').trim().toLowerCase();
  let rows = [...S.games].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it'));
  if (S.gvis === 'visible') rows = rows.filter(g => !g.hidden && g.image);
  if (S.gvis === 'hidden') rows = rows.filter(g => g.hidden || !g.image);
  if (q) rows = rows.filter(g => (g.name + ' ' + (g.tags || []).join(' ') + ' ' + g.macroCategory).toLowerCase().includes(q));

  const bytes = S.games.reduce((n, g) => n + (g.image ? g.image.length : 0), 0);
  const hiddenN = S.games.filter(g => g.hidden || !g.image).length;
  document.getElementById('adGameStats').textContent =
    `${S.games.length} giochi · ${S.games.length - hiddenN} visibili · ${hiddenN} nascosti · foto: ${(bytes / 1048576).toFixed(1)} MB`;

  if (!rows.length) {
    setHTML(list, `<div class="ad-empty">${S.games.length
      ? 'Nessun gioco corrisponde alla ricerca.'
      : 'Il catalogo è vuoto. Aggiungi un gioco oppure vai su <b>Strumenti</b> per importare quelli vecchi.'}</div>`);
    return;
  }
  setHTML(list, rows.map(g => `
    <div class="ad-grow${g.hidden || !g.image ? ' is-hidden' : ''}">
      ${g.image ? `<img class="ad-thumb" src="${g.image}" alt="" loading="lazy">` : '<div class="ad-thumb ad-nothumb">📷</div>'}
      <div class="ad-gbody">
        <b>${esc(g.name)}</b>
        <small>👥 ${g.players?.min}-${g.players?.max} · ⏱ ${g.time?.min}-${g.time?.max}' · ⚖ ${g.difficulty}/5 · ${esc(g.macroCategory)}</small>
        ${g.ribbon ? `<small>🎀 ${esc(g.ribbon)}</small>` : ''}
        ${!g.image ? '<small class="ad-warn">Manca la foto: non è visibile nel sito</small>' : g.hidden ? '<small class="ad-warn">Nascosto dal sito</small>' : ''}
      </div>
      <div class="ad-gact">
        <button class="ad-ico" data-act="g-edit" data-id="${esc(g.id)}" title="Modifica">✏️</button>
        <button class="ad-ico" data-act="g-toggle" data-id="${esc(g.id)}" title="${g.hidden ? 'Mostra' : 'Nascondi'}">${g.hidden ? '🙈' : '👁️'}</button>
        <button class="ad-ico" data-act="g-del" data-id="${esc(g.id)}" title="Elimina">🗑️</button>
      </div>
    </div>`).join(''));
}

// ────────────────────────────────────────────────────────────
//  EDITOR
// ────────────────────────────────────────────────────────────
function defaults(ctx) {
  const cats = categories(ctx);
  return {
    name: '', description: '', image: '', players: { min: 2, max: 4 }, time: { min: 30, max: 60 },
    tags: [], macroCategory: cats[0], difficulty: 2, pdfLink: '', hidden: false, ribbon: '', ribbonColor: 'gold'
  };
}
function categories(ctx) {
  const c = [...new Set(ctx.S.games.map(g => g.macroCategory).filter(Boolean))].sort();
  return c.length ? c : ['strategici', 'party game'];
}
function topTags(ctx, current) {
  const f = {};
  ctx.S.games.forEach(g => (g.tags || []).forEach(t => f[t] = (f[t] || 0) + 1));
  return Object.entries(f).sort((a, b) => b[1] - a[1]).map(x => x[0])
    .filter(t => !current.includes(t)).slice(0, 14);
}

function editorHTML(ctx) {
  const e = ctx.S.edit, g = e.game, cats = categories(ctx);
  const catKnown = cats.includes(g.macroCategory);
  return `
  <form id="adGForm" class="ad-form" autocomplete="off" novalidate>
    <div class="ad-formhead">
      <button type="button" class="ad-btn ghost" data-act="g-cancel">← Elenco</button>
      <h3>${e.id ? 'Modifica gioco' : 'Nuovo gioco'}</h3>
    </div>

    <section class="ad-card">
      <h4>📷 Foto</h4>
      <div id="adCrop"></div>
    </section>

    <section class="ad-card">
      <h4>📝 Dati</h4>
      <label class="ad-lbl">Nome *
        <input class="ad-input" name="name" maxlength="80" value="${esc(g.name)}" placeholder="Es. Cascadia">
      </label>
      <div class="ad-grid2">
        <label class="ad-lbl">Giocatori min <input class="ad-input" type="number" inputmode="numeric" name="pmin" min="1" max="50" value="${g.players.min}"></label>
        <label class="ad-lbl">Giocatori max <input class="ad-input" type="number" inputmode="numeric" name="pmax" min="1" max="50" value="${g.players.max}"></label>
        <label class="ad-lbl">Durata min (minuti) <input class="ad-input" type="number" inputmode="numeric" name="tmin" min="1" max="600" value="${g.time.min}"></label>
        <label class="ad-lbl">Durata max (minuti) <input class="ad-input" type="number" inputmode="numeric" name="tmax" min="1" max="600" value="${g.time.max}"></label>
      </div>

      <label class="ad-lbl">Categoria
        <select class="ad-input" name="cat">
          ${cats.map(c => `<option value="${esc(c)}"${c === g.macroCategory ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          ${catKnown ? '' : `<option value="${esc(g.macroCategory)}" selected>${esc(g.macroCategory)}</option>`}
          <option value="__new__">➕ Nuova categoria…</option>
        </select>
      </label>
      <input class="ad-input hidden" name="newcat" maxlength="30" placeholder="Nome nuova categoria">

      <div class="ad-lbl">Difficoltà
        <div class="ad-seg" id="adDiff">
          ${[0, 1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="diff" value="${n}"${n === Number(g.difficulty) ? ' checked' : ''}><span>${n}</span></label>`).join('')}
        </div>
        <small class="ad-muted" id="adDiffHint">${DIFF_HINT[g.difficulty] || ''} · il sito considera “facili” i giochi fino a 2</small>
      </div>

      <label class="ad-lbl">Tag <small class="ad-muted">(separati da virgola)</small>
        <input class="ad-input" name="tags" value="${esc((g.tags || []).join(', '))}" placeholder="strategico, familiare, carte">
      </label>
      <div class="ad-chips" id="adTagSug">${topTags(ctx, g.tags || []).map(t => `<button type="button" class="ad-chip" data-act="g-tag" data-tag="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div>

      <div class="ad-lbl">🎀 Fascia in evidenza <small class="ad-muted">(facoltativa: appare sulla copertina)</small>
        <input class="ad-input" name="ribbon" maxlength="40" value="${esc(g.ribbon || '')}" placeholder="Es. Consigliato per principianti">
        <div class="ad-seg ad-colors" id="adRibColor">
          ${[['gold', 'Oro'], ['green', 'Verde'], ['red', 'Rosso'], ['blue', 'Blu']].map(([k, n]) => `<label data-c="${k}"><input type="radio" name="ribc" value="${k}"${(g.ribbonColor || 'gold') === k ? ' checked' : ''}><span>${n}</span></label>`).join('')}
        </div>
        <div class="ad-chips">
          ${[['Consigliato per principianti', 'green'], ['Per esperti', 'red'], ['Novità', 'gold'], ['Ottimo in due', 'blue'], ['Da provare', 'gold'], ['Classicone', 'blue']]
            .map(([t, c]) => `<button type="button" class="ad-chip" data-act="g-rib" data-text="${esc(t)}" data-color="${c}">${esc(t)}</button>`).join('')}
        </div>
        <div class="ad-rib-prev" id="adRibPrev"></div>
      </div>

      <label class="ad-lbl">Regolamento <small class="ad-muted">(link a un sito o al PDF su GitHub, es. games/regole.pdf)</small>
        <input class="ad-input" name="pdf" type="text" value="${esc(g.pdfLink || '')}" placeholder="https://…">
      </label>

      <label class="ad-lbl">Descrizione
        <textarea class="ad-input" name="desc" rows="5" placeholder="Come si gioca, in due righe…">${esc(g.description)}</textarea>
      </label>
      <button type="button" class="ad-btn ghost small" data-act="g-gen">✨ Genera inizio descrizione dai dati</button>

      <label class="ad-switch"><input type="checkbox" name="visible"${g.hidden ? '' : ' checked'}> <span>Visibile nel sito</span></label>
    </section>

    <div class="ad-stickybar">
      <button type="button" class="ad-btn ghost" data-act="g-cancel">Annulla</button>
      <button type="submit" class="ad-btn primary" id="adGSave">💾 Salva gioco</button>
    </div>
  </form>`;
}

export function openEditor(ctx, id) {
  const base = id ? ctx.S.games.find(g => g.id === id) : null;
  ctx.S.edit = {
    id: id || null,
    game: base
      ? { ...defaults(ctx), ...base, players: { ...base.players }, time: { ...base.time }, tags: [...(base.tags || [])] }
      : defaults(ctx)
  };
  ctx.render();
}

/** Da chiamare dopo che l'HTML dell'editor è nel DOM */
export function mountEditor(ctx) {
  const e = ctx.S.edit;
  const form = document.getElementById('adGForm');
  if (!e || !form) return;

  const crop = createCropper(document.getElementById('adCrop'), { initial: e.game.image, initialClass: e.game.imageClass || '' });
  e.crop = crop;

  const catSel = form.elements.cat;
  catSel.onchange = () => {
    const isNew = catSel.value === '__new__';
    form.elements.newcat.classList.toggle('hidden', !isNew);
    if (isNew) form.elements.newcat.focus();
  };
  form.querySelectorAll('input[name=diff]').forEach(r => r.onchange = () => {
    document.getElementById('adDiffHint').textContent =
      `${DIFF_HINT[r.value]} · il sito considera “facili” i giochi fino a 2`;
  });
  form.elements.ribbon.addEventListener('input', () => updateRibbonPreview());
  form.querySelectorAll('input[name=ribc]').forEach(r => r.onchange = () => updateRibbonPreview());
  updateRibbonPreview();
  form.onsubmit = ev => { ev.preventDefault(); saveGame(ctx); };
}

function updateRibbonPreview() {
  const f = document.getElementById('adGForm')?.elements, box = document.getElementById('adRibPrev');
  if (!f || !box) return;
  const t = f.ribbon.value.trim();
  const color = document.querySelector('#adRibColor input:checked')?.value || 'gold';
  box.classList.toggle('empty', !t);
  box.innerHTML = t ? `<div class="game-ribbon ribbon-${color}"><span>${esc(t)}</span></div>` : '';
}

export function unmountEditor(ctx) {
  ctx.S.edit?.crop?.destroy?.();
}

function readForm(ctx) {
  const f = document.getElementById('adGForm').elements;
  const n = k => parseInt(f[k].value, 10);
  const cat = f.cat.value === '__new__' ? f.newcat.value.trim().toLowerCase() : f.cat.value;
  return {
    name: f.name.value.trim(),
    description: f.desc.value.trim(),
    players: { min: n('pmin'), max: n('pmax') },
    time: { min: n('tmin'), max: n('tmax') },
    macroCategory: cat,
    difficulty: parseInt(document.querySelector('#adDiff input:checked')?.value ?? '2', 10),
    tags: [...new Set(f.tags.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))],
    pdfLink: f.pdf.value.trim().replace(/^\/+(?=games\/)/, ''),
    ribbon: f.ribbon.value.trim(),
    ribbonColor: document.querySelector('#adRibColor input:checked')?.value || 'gold',
    hidden: !f.visible.checked
  };
}

function validate(d, hasImage) {
  if (!d.name) return 'Scrivi il nome del gioco.';
  if (!(d.players.min >= 1 && d.players.max >= d.players.min)) return 'Controlla il numero di giocatori (min ≤ max).';
  if (!(d.time.min >= 1 && d.time.max >= d.time.min)) return 'Controlla la durata (min ≤ max).';
  if (!d.macroCategory) return 'Scegli o scrivi una categoria.';
  if (!hasImage) return 'Aggiungi una foto: senza foto il gioco non compare nel sito.';
  return null;
}

async function saveGame(ctx) {
  const { S, fs, db } = ctx;
  const e = S.edit;
  const d = readForm(ctx);
  const hasImage = e.crop.hasNew() || !!e.game.image;
  const err = validate(d, hasImage);
  if (err) { toast(err, 'err'); return; }

  const btn = document.getElementById('adGSave');
  btn.disabled = true; btn.textContent = 'Salvataggio…';
  try {
    const data = {
      ...d,
      playtimeCategory: d.time.max < 30 ? '< 30 min' : d.time.max <= 60 ? 'Tra 30 e 60 min' : '> 60 min',
      updatedAt: fs.serverTimestamp()
    };
    if (!d.pdfLink) data.pdfLink = fs.deleteField();
    if (!d.ribbon) { data.ribbon = fs.deleteField(); data.ribbonColor = fs.deleteField(); }
    if (e.crop.hasNew()) {
      const out = await e.crop.export();
      data.image = out.dataUrl;
      const cls = e.crop.imageClass();      // formato card scelto ('' = standard)
      data.imageClass = cls || fs.deleteField();
    }
    const ref = e.id ? fs.doc(db, 'games', e.id) : fs.doc(fs.collection(db, 'games'));
    await fs.setDoc(ref, data, { merge: true });
    toast(e.id ? 'Gioco aggiornato ✓' : 'Gioco aggiunto ✓');
    unmountEditor(ctx);
    S.edit = null;
    ctx.render();
  } catch (ex) {
    console.error(ex);
    toast('Errore nel salvataggio: ' + (ex.code || ex.message), 'err');
    btn.disabled = false; btn.textContent = '💾 Salva gioco';
  }
}

// ────────────────────────────────────────────────────────────
//  AZIONI (click delegati dal core)
// ────────────────────────────────────────────────────────────
export async function onGameAction(ctx, act, el) {
  const { S, fs, db } = ctx;
  switch (act) {
    case 'g-new': openEditor(ctx, null); return true;
    case 'g-edit': openEditor(ctx, el.dataset.id); return true;
    case 'g-cancel': unmountEditor(ctx); S.edit = null; ctx.render(); return true;
    case 'g-toggle': {
      const g = S.games.find(x => x.id === el.dataset.id);
      await fs.updateDoc(fs.doc(db, 'games', g.id), { hidden: !g.hidden, updatedAt: fs.serverTimestamp() });
      toast(g.hidden ? 'Ora è visibile nel sito' : 'Nascosto dal sito');
      return true;
    }
    case 'g-del': {
      const g = S.games.find(x => x.id === el.dataset.id);
      const ok = await askConfirm(`Eliminare <b>${esc(g.name)}</b> per sempre?<br><small>I voti già dati restano, ma il gioco sparisce dalle classifiche con il nome.</small>`,
        { okText: 'Elimina', danger: true });
      if (ok) { await fs.deleteDoc(fs.doc(db, 'games', g.id)); toast('Gioco eliminato'); }
      return true;
    }
    case 'g-tag': {
      const inp = document.querySelector('#adGForm [name=tags]');
      inp.value = inp.value.trim().replace(/,$/, '');
      inp.value += (inp.value ? ', ' : '') + el.dataset.tag;
      el.remove();
      return true;
    }
    case 'g-rib': {
      const f = document.getElementById('adGForm').elements;
      f.ribbon.value = el.dataset.text;
      const r = document.querySelector(`#adRibColor input[value="${el.dataset.color}"]`); if (r) r.checked = true;
      updateRibbonPreview();
      return true;
    }
    case 'g-gen': {
      const d = readForm(ctx);
      const rng = (a, b) => a === b ? a : `${a}-${b}`;
      const ta = document.querySelector('#adGForm [name=desc]');
      const intro = `${d.name || 'Questo gioco'} è un gioco da tavolo per ${rng(d.players.min, d.players.max)} giocatori della durata di circa ${rng(d.time.min, d.time.max)} minuti, in cui i partecipanti `;
      ta.value = ta.value.trim() ? ta.value.trim() + '\n\n' + intro : intro;
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      return true;
    }
  }
  return false;
}

export function onGameInput(ctx, el) {
  if (el.dataset.bind === 'gq') { ctx.S.gq = el.value; renderGameList(ctx); return true; }
  if (el.dataset.bind === 'gvis') { ctx.S.gvis = el.value; renderGameList(ctx); return true; }
  return false;
}

// ────────────────────────────────────────────────────────────
//  CROPPER — ritaglio quadrato (= card sul telefono), zoom, rotazione, "migliora luce"
// ────────────────────────────────────────────────────────────
// Formati della card SUL TELEFONO (devono restare uguali a style.css, @media max-width: 600px).
// Sono le proporzioni che il sito ha sempre avuto: 180px di altezza (standard) e 140px ("img-horizontal").
const SHAPES = {
  std: { label: '▯ Standard', cls: '', ratio: 339 / 360 },
  low: { label: '▭ Bassa', cls: 'img-horizontal', ratio: 339 / 280 }
};
// L'adattamento automatico che il sito applica già alle foto (classi in style.css)
const FOCUS_Y = { 'img-soft-cover': 0.3, 'img-focus-top': 0, 'img-focus-bottom': 1 };

function createCropper(mount, { initial, initialClass = '' }) {
  let shape = initialClass === 'img-horizontal' ? 'low' : 'std';
  let focusY = FOCUS_Y[initialClass] ?? 0.5;
  let fitMode = initialClass === 'img-contain' || initialClass === 'img-square';
  const W = 678;
  let H = Math.round(W / SHAPES[shape].ratio);
  mount.innerHTML = `
    <div class="ad-crop">
      <div class="ad-drop" data-el="drop">
        <canvas width="${W}" height="${H}"></canvas>
        <div class="ad-drop-hint" data-el="hint">
          <div class="ad-drop-ico">📷</div>
          <b>Scatta o scegli una foto</b>
          <small>puoi anche trascinarla qui o incollarla (Ctrl+V)</small>
        </div>
      </div>
      <div class="ad-crop-tools hidden" data-el="tools">
        <label class="ad-zoom">🔍 <input type="range" min="1" max="4" step="0.01" value="1" data-el="zoom"></label>
        <button type="button" class="ad-btn ghost small" data-el="rot">⟳ Ruota</button>
        <button type="button" class="ad-btn ghost small" data-el="reset">⤢ Adatta</button>
        <div class="ad-shape" data-el="shape">Formato card:
          ${Object.entries(SHAPES).map(([k, s]) => `<button type="button" class="ad-btn ghost small" data-shape="${k}">${s.label}</button>`).join('')}
        </div>
        <label class="ad-chk"><input type="checkbox" data-el="enh" checked> ✨ Migliora luce</label>
      </div>
      <div class="ad-crop-row">
        <button type="button" class="ad-btn ghost small" data-el="pick">📁 <span data-el="picklbl">Scegli foto</span></button>
        <span class="ad-muted" data-el="info">Due dita: sposta, zooma e ruota la foto</span>
      </div>
      <div class="ad-cardprev-wrap">
        <div class="ad-muted">Così appare sul telefono:</div>
        <div class="ad-cardprev">
          <canvas width="340" height="340" data-el="pv"></canvas>
          <div class="game-icons"><div class="game-icon">👥 1-4</div><div class="game-icon">⏱️ 20-40'</div><div class="difficulty-icon easy">⚖️ 2/5</div></div>
        </div>
      </div>
      <input type="file" accept="image/*" hidden data-el="file">
    </div>`;

  const $ = k => mount.querySelector(`[data-el="${k}"]`);
  const cv = mount.querySelector('canvas');
  const ctx2 = cv.getContext('2d', { willReadFrequently: true });
  const zoom = $('zoom'), enhBox = $('enh'), info = $('info');
  const pv = $('pv'), pvCtx = pv.getContext('2d');

  function applyShape() {
    H = Math.round(W / SHAPES[shape].ratio);
    cv.height = H;
    $('drop').style.aspectRatio = `${W} / ${H}`;
    pv.height = Math.round(pv.width * H / W);
    pv.style.aspectRatio = `${W} / ${H}`;
    mount.querySelectorAll('[data-shape]').forEach(b => b.classList.toggle('on', b.dataset.shape === shape));
    if (work) { cover = Math.max(W / iw, H / ih); fitZ = Math.min(W / iw, H / ih) / cover; draw(); }
    else { ctx2.fillStyle = '#1d2540'; ctx2.fillRect(0, 0, W, H); }
  }

  let work = null, iw = 0, ih = 0, cover = 1, z = 1, cx = 0, cy = 0, ang = 0;
  let fitZ = 1, bg = '#1d2540', loaded = false, dirty = false, fromExisting = false, dragging = false, infoTimer;
  const touch = () => { dirty = true; };
  applyShape();
  mount.querySelectorAll('[data-shape]').forEach(b => b.onclick = () => {
    if (b.dataset.shape === shape) return;
    shape = b.dataset.shape; touch(); applyShape();
  });

  // Foto già salvata: si apre nello strumento, così si può inquadrare/zoomare/ruotare senza ricaricarla.
  // Finché non tocchi nulla, al salvataggio resta identica.
  if (initial) {
    const im = new Image();
    im.onload = () => {
      setSource(im, true);
      enhBox.checked = false;            // non alterare i colori se non lo chiedi tu
      info.textContent = 'Foto attuale · due dita per spostare, zoomare e ruotare';
    };
    im.src = initial;
  } else {
    ctx2.fillStyle = '#1d2540'; ctx2.fillRect(0, 0, W, H);
  }

  function setSource(bmp, existing = false) {
    const bw = bmp.naturalWidth || bmp.width, bh = bmp.naturalHeight || bmp.height;
    const k = Math.min(1, 2000 / Math.max(bw, bh));
    work = document.createElement('canvas');
    work.width = Math.round(bw * k); work.height = Math.round(bh * k);
    work.getContext('2d').drawImage(bmp, 0, 0, work.width, work.height);
    bmp.close?.();
    fromExisting = existing;
    if (!existing) { loaded = true; dirty = false; enhBox.checked = true; focusY = 0.5; fitMode = false; }
    $('hint').classList.add('hidden');
    $('tools').classList.remove('hidden');
    $('picklbl').textContent = 'Cambia foto';
    resetView();
  }

  function resetView() {
    iw = work.width; ih = work.height;
    cover = Math.max(W / iw, H / ih);
    const contain = Math.min(W / iw, H / ih);
    fitZ = contain / cover;
    zoom.min = Math.min(0.3, fitZ * 0.5).toFixed(2);
    // Parte esattamente come il sito mostra la foto: object-fit cover (o contain) + object-position
    z = fitMode ? fitZ : 1;
    zoom.value = z; cx = iw / 2; ang = 0;
    const vh = H / (cover * z);
    cy = vh < ih ? vh / 2 + focusY * (ih - vh) : ih / 2;
    const t = document.createElement('canvas'); t.width = t.height = 1;
    const tc = t.getContext('2d'); tc.drawImage(work, 0, 0, 1, 1);
    const [r, g, b] = tc.getImageData(0, 0, 1, 1).data;
    bg = `rgb(${r},${g},${b})`;
    draw();
  }

  // Vista libera: centro (cx,cy) in coordinate foto, zoom z, angolo ang. Anteprima = esportazione.
  function draw() {
    if (!work) return;
    const s = cover * z;
    ctx2.setTransform(1, 0, 0, 1, 0, 0);
    ctx2.fillStyle = bg; ctx2.fillRect(0, 0, W, H);
    ctx2.imageSmoothingQuality = 'high';
    ctx2.translate(W / 2, H / 2); ctx2.rotate(ang); ctx2.scale(s, s); ctx2.translate(-cx, -cy);
    ctx2.drawImage(work, 0, 0);
    ctx2.setTransform(1, 0, 0, 1, 0, 0);
    if (enhBox.checked && !dragging) enhance();
    pvCtx.drawImage(cv, 0, 0, pv.width, pv.height);
    clearTimeout(infoTimer);
    infoTimer = setTimeout(async () => {
      if (dragging || (fromExisting && !dirty)) return;
      const o = await encodeCanvas(cv);
      info.textContent = `Foto pronta · ${o.type === 'image/webp' ? 'WebP' : 'JPEG'} · ${Math.round(o.bytes / 1024)} KB`;
    }, 350);
  }

  // Auto-livelli: stira le luci e le ombre (1%–99%)
  function enhance() {
    const id = ctx2.getImageData(0, 0, W, H), d = id.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) hist[(d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8]++;
    const total = W * H;
    let lo = 0, acc = 0; while (lo < 255 && acc + hist[lo] < total * 0.01) acc += hist[lo++];
    let hi = 255; acc = 0; while (hi > 0 && acc + hist[hi] < total * 0.01) acc += hist[hi--];
    if (hi - lo < 40) return;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = ((v - lo) / (hi - lo)) * 255;
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    ctx2.putImageData(id, 0, 0);
  }

  async function loadFile(f) {
    if (!f || !f.type.startsWith('image/')) { toast('Quel file non è un’immagine', 'err'); return; }
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(f));
      setSource(bmp);
    } catch (e) {
      console.error(e);
      toast('Impossibile leggere la foto (prova JPG o PNG)', 'err');
    }
  }

  // ── input: file, drag&drop, incolla
  const file = $('file');
  $('pick').onclick = () => file.click();
  $('drop').addEventListener('click', ev => { if (!work && ev.target.closest('[data-el=hint], canvas')) file.click(); });
  file.onchange = () => { loadFile(file.files[0]); file.value = ''; };
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, ev => { ev.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', ev => loadFile(ev.dataTransfer.files[0]));
  const onPaste = ev => {
    const it = [...(ev.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (it) { ev.preventDefault(); loadFile(it.getAsFile()); }
  };
  document.addEventListener('paste', onPaste);

  // ── strumenti
  zoom.oninput = () => { z = parseFloat(zoom.value); touch(); draw(); };
  enhBox.onchange = () => { touch(); draw(); };
  $('reset').onclick = () => { if (work) resetView(); };
  $('rot').onclick = () => { if (!work) return; ang += Math.PI / 2; touch(); draw(); };

  // ── gesti: 1 dito sposta; 2 dita spostano + zoomano + ruotano insieme (come le mappe)
  const pts = new Map(); let prevPair = null;
  const cpos = ev => { const r = cv.getBoundingClientRect(), k = W / r.width; return { x: (ev.clientX - r.left) * k, y: (ev.clientY - r.top) * k }; };
  const pairOf = () => {
    const [a, b] = [...pts.values()];
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, t: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  // punto della foto che sta sotto il punto-schermo (px,py)
  const toImg = (px, py, s, a) => {
    const dx = (px - W / 2) / s, dy = (py - H / 2) / s, c = Math.cos(a), n = Math.sin(a);
    return { x: cx + dx * c + dy * n, y: cy - dx * n + dy * c };
  };
  cv.addEventListener('pointerdown', ev => {
    if (!work) return;
    cv.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, cpos(ev));
    dragging = true; prevPair = pts.size === 2 ? pairOf() : null;
  });
  cv.addEventListener('pointermove', ev => {
    if (!pts.has(ev.pointerId)) return;
    const prev = pts.get(ev.pointerId), cur = cpos(ev);
    pts.set(ev.pointerId, cur);
    touch();
    const s = cover * z, c = Math.cos(ang), n = Math.sin(ang);
    if (pts.size === 1) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      cx -= (dx * c + dy * n) / s; cy -= (-dx * n + dy * c) / s;
    } else if (pts.size === 2) {
      const p = pairOf();
      if (prevPair) {
        const anchor = toImg(prevPair.mx, prevPair.my, s, ang);          // punto foto sotto le dita prima
        z = Math.min(4, Math.max(parseFloat(zoom.min), z * p.d / prevPair.d));
        ang += p.t - prevPair.t;
        const s2 = cover * z, c2 = Math.cos(ang), n2 = Math.sin(ang);
        const dx = (p.mx - W / 2) / s2, dy = (p.my - H / 2) / s2;       // ...e rimettilo sotto le dita ora
        cx = anchor.x - (dx * c2 + dy * n2); cy = anchor.y - (-dx * n2 + dy * c2);
        zoom.value = z;
      }
      prevPair = p;
    }
    draw();
  });
  const end = ev => {
    pts.delete(ev.pointerId); prevPair = pts.size === 2 ? pairOf() : null;
    if (!pts.size) { dragging = false; draw(); }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', ev => {
    if (!work) return; ev.preventDefault(); touch();
    if (ev.shiftKey) ang += ev.deltaY * 0.002;
    else z = Math.min(4, Math.max(parseFloat(zoom.min), z * Math.exp(-ev.deltaY * 0.0015)));
    zoom.value = z; draw();
  }, { passive: false });

  return {
    hasNew: () => loaded || dirty,
    imageClass: () => SHAPES[shape].cls,
    async export() { dragging = false; draw(); return encodeCanvas(cv); },
    destroy() { document.removeEventListener('paste', onPaste); }
  };
}
