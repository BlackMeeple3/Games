// ============================================================
//  admin-util.js — piccoli attrezzi condivisi dal pannello admin
// ============================================================

export const FB = 'https://www.gstatic.com/firebasejs/10.14.1/';

export const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Scrive l'HTML solo se è cambiato: evita ridisegni inutili (e tocchi persi su mobile) */
export function setHTML(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

export const pad = n => String(n).padStart(2, '0');

export function fmtDateTime(d) {
  if (!d) return '—';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtAgo(d) {
  if (!d) return '';
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'adesso';
  if (s < 3600) return Math.floor(s / 60) + ' min fa';
  if (s < 86400) return Math.floor(s / 3600) + ' h fa';
  return Math.floor(s / 86400) + ' g fa';
}

export function timeToMin(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

// ── Toast ───────────────────────────────────────────────────
let toastTimer;
export function toast(msg, kind = 'ok') {
  let el = document.getElementById('adToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'adToast';
    document.body.appendChild(el);
  }
  el.className = 'ad-toast show ' + kind;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), kind === 'err' ? 5000 : 2400);
}

// ── Dialog (al posto di confirm/prompt del browser) ─────────
function dialog(html, onMount) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'ad-dialog-ov';
    ov.innerHTML = `<div class="ad-dialog" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(ov);
    const close = v => { ov.remove(); resolve(v); };
    ov.addEventListener('click', e => { if (e.target === ov) close(null); });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
    onMount(ov, close);
  });
}

export function askConfirm(message, { okText = 'Conferma', danger = false, title = 'Sei sicuro?' } = {}) {
  return dialog(`
    <h3>${esc(title)}</h3>
    <p>${message}</p>
    <div class="ad-dialog-btns">
      <button class="ad-btn ghost" data-v="0">Annulla</button>
      <button class="ad-btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(okText)}</button>
    </div>`, (ov, close) => {
    ov.querySelectorAll('[data-v]').forEach(b => b.onclick = () => close(b.dataset.v === '1'));
    ov.querySelector('[data-v="1"]').focus();
  }).then(v => v === true);
}

export function askText(title, value = '', okText = 'Salva') {
  return dialog(`
    <h3>${esc(title)}</h3>
    <input class="ad-input" maxlength="60" value="${esc(value)}">
    <div class="ad-dialog-btns">
      <button class="ad-btn ghost" data-v="0">Annulla</button>
      <button class="ad-btn primary" data-v="1">${esc(okText)}</button>
    </div>`, (ov, close) => {
    const inp = ov.querySelector('input');
    inp.focus(); inp.select();
    const ok = () => close(inp.value.trim() || null);
    ov.querySelector('[data-v="1"]').onclick = ok;
    ov.querySelector('[data-v="0"]').onclick = () => close(null);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
  });
}

// ── CSV ─────────────────────────────────────────────────────
export function downloadCSV(filename, rows) {
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// ── Immagini: da canvas a data-URL leggera (WebP, JPEG se non supportato) ──
export async function encodeCanvas(canvas, targetKB = 110) {
  const toBlob = (type, q) => new Promise(r => canvas.toBlob(r, type, q));
  let blob = null;
  for (const q of [0.82, 0.74, 0.66, 0.58, 0.5]) {
    blob = await toBlob('image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', q); // Safari vecchi
    if (blob.size <= targetKB * 1024) break;
  }
  const dataUrl = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
  return { dataUrl, bytes: blob.size, type: blob.type };
}

/** Riduce un'immagine (URL o Blob) mantenendo le proporzioni. Usata per importare le vecchie foto. */
export async function resizeToDataUrl(source, maxSide = 640) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return encodeCanvas(c);
}

export function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
