# Passaggio a Firestore: guida in 10 minuti

Una volta sola. Il piano gratuito (Spark) basta e avanza: non serve carta di credito.

## 1. Crea il progetto Firebase
1. Vai su <https://console.firebase.google.com> → **Aggiungi progetto** (nome libero, Analytics non serve).
2. **Build → Firestore Database → Crea database** → scegli una regione europea → **modalità produzione**.

## 2. Attiva l'accesso con Google
1. **Build → Authentication → Inizia → Google → Abilita** (scegli la tua mail come mail di supporto).
2. **Authentication → Impostazioni → Domini autorizzati → Aggiungi dominio**:
   metti il dominio del sito, es. `tuonome.github.io` (`localhost` c'è già).

## 3. Collega il sito al progetto
1. **⚙️ Impostazioni progetto → Le tue app → icona `</>` (Web)** → registra l'app.
2. Copia i valori di `firebaseConfig` dentro **`firebase-config.js`** (sostituisci gli `INCOLLA_QUI`).

## 4. Regole di sicurezza
1. Apri **`firestore.rules`** e sostituisci `LA-TUA-MAIL@gmail.com` con **la tua mail Google**
   (puoi metterne più di una, separate da virgola).
2. **Firestore Database → Regole** → incolla tutto il file → **Pubblica**.

## 5. Carica i file su GitHub
Copia questi file nella cartella principale del repository (sostituendo quelli esistenti):
`index.html` `style.css` `script.js` `db.js` `admin.js` `admin.css` `admin-util.js` `admin-games.js`
`admin-tools.js` `firebase-config.js` `firestore.rules` `SETUP.md`.
**Lascia dov'è** la cartella `games/` e `games-data.js`: servono per l'importazione.

## 6. Importa i giochi (una volta)
1. Apri il sito → **⚙️** → **Accedi con Google**.
2. Scheda **🧰 Strumenti → Avvia importazione giochi**. Ridimensiona le foto e carica tutto su Firestore
   (crea anche il primo sondaggio, già aperto).
3. Facoltativo: **Importa voti storici** porta i voti di Supabase in un sondaggio chiuso.

Quando hai finito puoi cancellare dal repository `games-data.js` e le foto dentro `games/`
(**tieni `meeple.svg` e i PDF dei regolamenti**): il sito non le usa più.

---

## Controllo dopo la pubblicazione (2 minuti)
Le regole di sicurezza non sono state provate su un vero progetto Firebase. Verifica così:
1. Da un browser **senza** login: vota → deve comparire "Scelte inviate!".
2. Da un'altra finestra, accedi con una mail **non** tua: deve comparire "Account non autorizzato".
3. Con la tua mail: scheda Risultati → vedi il voto di prima.

Se al punto 1 compare un errore, controlla di aver pubblicato le regole e che esista un sondaggio aperto.

## Come funziona ora
- **Aggiungere un gioco:** ⚙️ → **Giochi → ＋ Nuovo gioco** → scatta o scegli la foto, trascina per inquadrare
  (zoom, ruota, "Migliora luce") → compila → **Salva**. Compare subito nel sito, senza ricaricare.
  La foto viene ritagliata 4:3, compressa in WebP (~50 KB) e salvata dentro Firestore.
- **Sondaggi:** uno per serata (scheda **Sondaggi**). Il sito vota sul sondaggio "attivo"; chiudendolo, nessuno può più votare.
  I voti degli altri sondaggi restano separati e consultabili.
- **Risultati:** in tempo reale, con classifica e barre, chi ha votato cosa, chi **non** ha ancora votato,
  filtro per data/ora, filtro per numero di persone presenti, export CSV.
- Chi vota due volte con lo stesso nome nello stesso sondaggio **sostituisce** il voto precedente (niente doppioni).
  Nota: i nomi non sono protetti da login, quindi chiunque potrebbe votare "al posto di" un altro; come prima.

## Limiti da conoscere
- Le foto stanno dentro Firestore (richiesto) perché Firebase Storage ora richiede il piano a pagamento.
  Ogni documento può pesare al massimo 1 MB: le foto compresse ne usano ~5%, nessun rischio.
- Piano gratuito: 50.000 letture/giorno. Ogni visita "a freddo" legge ~45 documenti, quelle successive usano la cache del browser.
