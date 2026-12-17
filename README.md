# Moving the Goalposts

A satirical browser game about the UK immigration system, made for Free Movement.

## What is here

| File | What it is |
|---|---|
| `index.html` | **The whole game, as one self-contained file.** This is the only file a web server needs. |
| `src/engine.js` | The game's rules and cards (source). |
| `src/page.html` | The page, styles and screens (source). It contains the marker `/*ENGINE*/` where the engine is inserted. |
| `build.py` | Rebuilds `index.html` from the two source files: `python3 build.py`. |

## Hosting it

`index.html` is a static file. It needs no server code, database or build step:

- The only thing it loads from another site is two typefaces (Public Sans and Special Elite) from Google Fonts. If they fail to load, the page falls back to the browser's own fonts and still works. It loads no scripts or images from elsewhere. Links to sources (gov.uk, freemovement.org.uk and others) open only when a player taps them.
- It saves a game in progress in the player's own browser (`localStorage`), so a reload resumes the game. Nothing is sent to any server.
- Its "share" button uses the address the page is served from, so it needs no change when moved.

To serve it, put `index.html` in the web root of a static site, for example a subdomain such as `goalposts.freemovement.org.uk` served by nginx with HTTPS, and send it with `Content-Type: text/html; charset=utf-8`. The file is about 300KB, or about 89KB with gzip compression switched on in the server.

Players can play at the same time without limit: each player's browser runs its own copy of the game.

## Updating it

Change the files in `src/`, run `python3 build.py`, commit, and copy the new `index.html` to the server.
