// ============================================================
//  db.js — livello dati (Firestore). Usato dal sito pubblico.
//  Il pannello admin (admin.js) si carica solo al click.
// ============================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, serverTimestamp, query, where
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

export const app = initializeApp(firebaseConfig);

// Cache su IndexedDB: dalla seconda visita i giochi compaiono subito, senza rete.
let _db;
try {
  _db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (e) {
  _db = getFirestore(app);
}
export const db = _db;

export const isConfigured = !String(firebaseConfig.apiKey).startsWith('INCOLLA');

/** Giochi in tempo reale. cb(listaGiochi) viene chiamata a ogni cambiamento. */
export function watchGames(cb, onError) {
  return onSnapshot(collection(db, 'games'),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => onError && onError(err));
}

/** Sondaggio attivo (quello che riceve i voti dal sito pubblico). cb(poll|null) */
export function watchActivePoll(cb) {
  let unsubPoll = null;
  const unsubCfg = onSnapshot(doc(db, 'config', 'app'), s => {
    if (unsubPoll) { unsubPoll(); unsubPoll = null; }
    const id = s.data()?.activePollId;
    if (!id) { cb(null); return; }
    unsubPoll = onSnapshot(doc(db, 'polls', id),
      p => cb(p.exists() ? { id: p.id, ...p.data() } : null),
      () => cb(null));
  }, () => cb(null));
  return () => { unsubCfg(); if (unsubPoll) unsubPoll(); };
}

/**
 * Chi ha già votato nel sondaggio (solo i nomi, senza le scelte).
 * cb(Set di slug) — lo slug è quello di slugName(nome).
 */
export function watchVoters(pollId, cb) {
  return onSnapshot(query(collection(db, 'voters'), where('pollId', '==', pollId)),
    snap => cb(new Set(snap.docs.map(d => d.id.slice(pollId.length + 2)))),
    () => cb(new Set()));   // regole non ancora aggiornate: nessun nome nascosto, il voto funziona lo stesso
}

export function slugName(name) {
  const s = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || ('anon-' + Math.random().toString(36).slice(2, 8));
}

/**
 * Invia (o corregge) il voto di una persona nel sondaggio.
 * Stesso nome nello stesso sondaggio = il voto viene sostituito, niente doppioni.
 */
export async function submitVote({ pollId, name, gameIds }) {
  const id = `${pollId}__${slugName(name)}`;
  const clean = name.trim().slice(0, 40);
  const write = setDoc(doc(db, 'votes', id), {
    pollId, name: clean, gameIds, votedAt: serverTimestamp()
  });
  // Elenco pubblico "ha già votato" (solo il nome): serve a togliere il nome dai pulsanti.
  // Indipendente dal voto: se fallisce, il voto resta valido.
  setDoc(doc(db, 'voters', id), { pollId, name: clean, votedAt: serverTimestamp() }).catch(() => {});
  // Offline: Firestore tiene il voto in coda e lo spedisce appena torna la rete.
  const timeout = new Promise(res => setTimeout(() => res('pending'), 9000));
  return Promise.race([write.then(() => 'sent'), timeout]);
}
