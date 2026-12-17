# Moving the Goalposts

A satirical browser game about the UK immigration system, made for Free Movement.

## What is here

| File | What it is |
|---|---|
| `index.html` | **The whole game, as one self-contained file.** This is the only file a web server needs. |
| `src/engine.js` | The game's rules and cards (source). |
| `src/page.html` | The page, styles and screens (source). It contains the marker `/*ENGINE*/` where the engine is inserted. |
| `font-licences/` | The licences of the two built-in typefaces: Public Sans (SIL Open Font Licence 1.1) and Special Elite (Apache Licence 2.0). |
| `build.py` | Rebuilds `index.html` from the two source files: `python3 build.py`. |

## Hosting it

`index.html` is a static file. It needs no server code, database or build step:

- It loads nothing from other sites. Its two typefaces (Public Sans and Special Elite, Latin characters only) are built into the file. Links to sources (gov.uk, freemovement.org.uk and others) open only when a player taps them.
- It saves a game in progress in the player's own browser (`localStorage`), so a reload resumes the game. Nothing is sent to any server.
- Its "share" button uses the address the page is served from, so it needs no change when moved.

To serve it, put `index.html` in the web root of a static site (it is currently served by GitHub Pages from this repository's `main` branch), for example a subdomain such as `goalposts.freemovement.org.uk` served by nginx with HTTPS, and send it with `Content-Type: text/html; charset=utf-8`. The file is about 409KB, or about 172KB with gzip compression switched on in the server.

Players can play at the same time without limit: each player's browser runs its own copy of the game.

## Updating it

Change the files in `src/`, run `python3 build.py`, commit, and copy the new `index.html` to the server.
