# Tombola – OpenCV in Web Worker (fix avvio worker)

Questa versione corregge l'avvio del Web Worker: l'URL temporaneo del worker non viene più revocato prima che il browser abbia caricato lo script. Sono stati aggiunti un timeout di avvio, messaggi d'errore più espliciti e un percorso esplicito per il file WebAssembly di OpenCV.

## Avvio consigliato
1. Estrai tutto lo ZIP in una cartella.
2. Apri un terminale nella cartella estratta.
3. Avvia un server locale:
   - Windows: `py -m http.server 8000`
   - In alternativa: `python -m http.server 8000`
4. Apri Brave e visita `http://localhost:8000` (se la cartella contiene `index.html` al suo interno, entra nella relativa cartella).
5. Seleziona le foto e premi **Leggi le cartelle con OpenCV**.

È necessaria una connessione Internet per scaricare OpenCV.js 4.10.0 e il relativo WebAssembly. OpenCV è l'unico motore: non viene usato Tesseract né un servizio OCR esterno.

## Diagnostica
Se il worker non parte entro 12 secondi, l'app mostra un messaggio invece di restare indefinitamente in attesa. Se OpenCV non si inizializza nel worker, compare un errore dedicato dopo il timeout.
