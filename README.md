# Baglæns

En lille, fjollet webapp med **to knapper**:

- **Optag** – sig en lille sætning.
- **Afspil** – hør den samme sætning baglæns.

Og så er det ellers meningen, at man selv skal prøve at sige det baglæns: tryk **Optag** igen, sig det, du lige hørte (baglæns), og tryk **Afspil**. Nu vender appen dit forsøg om – og hvis du ramte nogenlunde, lyder det som den oprindelige sætning. Ellers lyder det bare sjovt.

Alt foregår i browseren. Lyden bliver hverken uploadet, gemt eller sendt nogen steder – den forsvinder, når du lukker fanen.

## Sådan bruges den

1. Tryk **Optag** og sig fx “Jeg elsker is” eller “Chokoladekage”. Optagelsen stopper af sig selv efter 20 sekunder – eller når du trykker **Stop**.
2. Tryk **Afspil**. Nu hører du optagelsen baglæns.
3. Vil du prøve selv? Tryk **Optag** igen, prøv at efterligne den baglænse lyd med din stemme, og tryk **Afspil**. Så hører du dit forsøg vendt om igen.
4. Tryk så mange gange, du vil. Hver ny optagelse erstatter den forrige.

## Prøv den

### På telefonen via GitHub Pages

Siden er en ren statisk side uden build-trin. Aktivér GitHub Pages under **Settings → Pages → Deploy from a branch → `main` → `/ (root)`**, og åbn:

`https://albertvnajbjerg-ux.github.io/reverse-voice-challenge/`

### Lokalt

Mikrofonen virker kun på `localhost` eller via `https://` – ikke hvis `index.html` åbnes direkte som fil. Kør derfor en lille lokal server i mappen:

```bash
python -m http.server 8000
```

…eller:

```bash
npx serve .
```

Åbn så <http://localhost:8000> i Chrome, Edge, Firefox eller Safari. På telefonen kan du åbne den lokale adresse fra samme Wi-Fi-netværk – men bemærk, at mikrofonen kræver HTTPS (eller localhost), så GitHub Pages er den nemmeste vej på mobilen.

## Telefonvenlig

- To store trykflader i tommelfingerstørrelse – ingen små links eller menuer.
- Hele siden fylder skærmen (bruger `100dvh` og tager højde for sikkerhedszoner ved notch).
- Virker både i portræt og landskab; i landskab står tekst og knapper side om side.
- Ingen vandret scroll, ingen zoom-bøvl og ingen popups.
- Klar besked, hvis mikrofonen er blokeret, eller hvis browseren ikke kan optage.
- Ingen tredjeparts-scripts, ingen netværkskald, ingen cookies.

## Sådan virker det teknisk

- **Optagelse:** `MediaRecorder` optager mikrofonen (WebM/Opus i Chrome og Firefox, MP4/AAC i Safari).
- **Afkodning:** `AudioContext.decodeAudioData` laver optagelsen om til rå samples.
- **Trimning:** Stilhed i starten og slutningen skæres væk, så den baglænse lyd starter med det samme.
- **Vending:** Hver kanal vendes sample for sample: `ud[i] = ind[længde − 1 − i]`.
- **Afspilning:** Web Audio afspiller den baglænse `AudioBuffer`.
- **Ingen afhængigheder:** Ren HTML, CSS og JavaScript. Ingen rammer, ingen build-kæde, ingen server.

## Filer

| Fil | Indhold |
| --- | --- |
| `index.html` | Siden med de to knapper |
| `styles.css` | Mobil-først design, animationer og landskabs-layout |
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
