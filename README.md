# feest photobooth · Femke 26 & Tom 60

een photobooth in de browser voor het feest. vier foto's met aftellen, de strip
rolt eruit, je kiest een van de 5 lijsten en dan gaat hij mee naar
huis: via een QR-code op je eigen telefoon, of geprint.

- **`/`** — eerst een draaiende 3d-taart van letters met "26 ♥ 60" erop. tik
  erop en de photobooth komt op.
- **`/foto?u=…`** — waar een gast terechtkomt na het scannen van de QR-code: zijn
  eigen strip met een knop om hem in zijn foto's te bewaren.

## lokaal draaien

```bash
npm install
npm run dev
```

de camera werkt alleen via **https** of op `localhost`. test op een telefoon dus
via de vercel-link, niet via `http://192.168.x.x`.

## online zetten (vercel)

1. zet deze map in een github-repo en importeer hem in vercel. de standaard
   instellingen kloppen (`npm run build`, output `dist`).
2. **voor de QR-code:** ga in vercel naar je project → **storage** → **create** →
   **blob**, en koppel hem aan het project. vercel zet dan zelf
   de sleutels. daarna één keer opnieuw deployen.
   zonder blob werkt alles behalve "naar je telefoon"; de booth zegt dat dan ook.
3. open de site op het apparaat van de booth (ipad of laptop) en geef de camera
   toegang.

over de uploads: een strip wordt alleen geüpload als iemand op "naar je
telefoon" tikt. de link bevat een willekeurige code en komt alleen in de
QR-code te staan, maar wie de link heeft kan de foto zien. na het feest kun je
alles weggooien in vercel → storage → je blob store → `strips/`.

## galerij en diavoorstelling

elke strip wordt een paar seconden nadat hij klaar is vanzelf opgeslagen (de
laatste versie per gast, dus met de lijst die hij uiteindelijk koos).

- **`/galerij`** — alle strips van de avond, los of allemaal tegelijk als zip te
  downloaden. code: **2660** (aan te passen met de omgevingsvariabele
  `GALLERY_CODE` in vercel).
- **`/dia`** — diavoorstelling voor een tv of laptop op het feest: drie strips
  naast elkaar, nieuwe strips komen meteen vooraan. tik één keer op het scherm
  voor beeldvullend.

## printen

"printen" maakt een vel van **10×15 cm** met de strip twee keer naast elkaar,
zoals een echte photobooth: in het midden doorknippen. kies in het printvenster
papierformaat 10×15 (4×6 inch) en marges "geen". het werkt met elke printer die
het apparaat kent, ook airprint-fotoprinters.

## mini-print (bluetooth fotoprinter)

"mini-print" maakt van dezelfde vier foto's een kaartje van 2×2 in het formaat
van kleine fotoprinters (5,4 × 8,2 cm, zoals de silvergear van de action). het
kaartje komt in je foto's of downloads; open dan de app van de printer
(HeyPhoto) en kies de nieuwste foto.

## waar alles zit

```
src/lib/config.ts           namen, de tekst en de datum (zaterdag 2 januari 2027) op de strip
src/lib/handoff.ts          upload + QR-code, en het printvel
api/upload.js               de vercel-functie die een strip in blob zet
src/pages/Photo.tsx         de pagina die een gast na het scannen ziet
src/lib/filters.ts          de looks (feest, champagne, jaren '60, Y2K, …)
src/invite/asciiCake.ts     de 3d-taart en het letter-raster
scripts/make-frames.py      tekent de 5 lijsten (cairo) en schrijft frames/manifest.json
scripts/make-stickers.mjs   tekent alle stickers en de bloemenrand
```

lijsten opnieuw tekenen: `pip install cairocffi` en dan `python3 scripts/make-frames.py`.
stickers opnieuw tekenen: `node scripts/make-stickers.mjs`.
