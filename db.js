// ============================================================
//  db.js — livello dati (Firestore). Usato dal sito pubblico.
//  Il pannello admin (admin.js) si carica solo al click.
// ============================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, serverTimestamp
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
  const write = setDoc(doc(db, 'votes', id), {
    pollId, name: name.trim().slice(0, 40), gameIds, votedAt: serverTimestamp()
  });
  // Offline: Firestore tiene il voto in coda e lo spedisce appena torna la rete.
  const timeout = new Promise(res => setTimeout(() => res('pending'), 9000));
  return Promise.race([write.then(() => 'sent'), timeout]);
}
