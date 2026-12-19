# Baglæns

En meget enkel webapp med tre store knapper – og ingen anden synlig tekst:

- **Optag** – sig en lille sætning.
- **Afspil bagvendt** – hør sætningen baglæns.
- **Afspil** – hør sætningen, som den blev sagt.

Man kan bagefter prøve selv: tryk **Optag** igen, prøv at sige det baglæns, og tryk **Afspil bagvendt**. Så hører man sit forsøg vendt om igen.

Alt foregår i browseren. Lyden bliver hverken uploadet, gemt eller sendt nogen steder – den forsvinder, når man lukker fanen.

## Sådan bruges den

1. Tryk **Optag** og sig fx “Jeg elsker is”. Optagelsen stopper af sig selv efter 20 sekunder – eller når man trykker **Stop**.
2. Tryk **Afspil bagvendt** for at høre optagelsen baglæns – eller **Afspil** for at høre den fremlæns.
3. Tryk **Optag** igen for at prøve selv. Hver ny optagelse erstatter den forrige.

## Prøv den

Siden er en ren statisk side uden build-trin og ligger på GitHub Pages:

**https://albertvnajbjerg-ux.github.io/reverse-voice-challenge/**

Åbn linket på telefonen. Første gang spørger browseren om lov til at bruge mikrofonen.

### Lokalt

Mikrofonen virker kun på `localhost` eller via `https://` – ikke hvis `index.html` åbnes direkte som fil. Kør derfor en lille lokal server i mappen:

```bash
python -m http.server 8000
```

…eller:

```bash
npx serve .
```

Åbn så <http://localhost:8000>.

## Telefonvenlig

- Tre store knapper og ikke andet synligt – ingen overskrift, hjælpetekst, timer, ikoner eller pynt.
- Knapperne fylder skærmen: under hinanden i portræt og på række i landskab og på brede skærme.
- Hele siden fylder skærmen (bruger `100dvh` og tager højde for sikkerhedszoner).
- Ingen vandret scroll, ingen zoom-bøvl og ingen popups.
- Hvis mikrofonen er blokeret, får Optag-knappen en rød kant i et par sekunder, og skærmlæsere får en forklaring.
- Ingen tredjeparts-scripts, ingen netværkskald, ingen cookies.

## Sådan virker det teknisk

- **Optagelse:** `MediaRecorder` optager mikrofonen (WebM/Opus i Chrome og Firefox, MP4/AAC i Safari).
- **Afkodning:** `AudioContext.decodeAudioData` laver optagelsen om til rå samples.
- **Trimning:** Stilhed i starten og slutningen skæres væk, så lyden starter med det samme.
- **Vending:** Hver kanal vendes sample for sample: `ud[i] = ind[længde − 1 − i]`.
- **Afspilning:** Web Audio afspiller enten den originale eller den bagvendte `AudioBuffer`.
- **Ingen afhængigheder:** Ren HTML, CSS og JavaScript. Ingen rammer, ingen build-kæde, ingen server.

## Filer

| Fil | Indhold |
| --- | --- |
| `index.html` | Siden med de tre knapper (og en skjult status til skærmlæsere) |
| `styles.css` | Enkel, nøgtern stil og mobil-layout |
| `app.js` | Optagelse, vending, afspilning og UI |
| `audio-utils.js` | Rene hjælpefunktioner: vending, trimning, bølgeform, WAV-kodning |
| `favicon.svg` | Ikon |
| `tests/audio-utils.test.js` | Enhedstests til lydlogikken (kræver Node 18+) |

## Tests

```bash
node --test tests/
```

Testene dækker vending af samples, trimning af stilhed, bølgeformsberegning, WAV-format og tidsformatering.

## Browserkrav

- Chrome, Edge, Firefox eller Safari i en nogenlunde ny version – både på computer og telefon.
- Mikrofonadgang (browseren spørger første gang).
- Siden skal køre på `https://` eller `localhost` for at mikrofonen må bruges.

## Licens

Fri at bruge, ændre og dele.
