# Moving the Goalposts

A satirical browser game about the UK immigration system, made for Free Movement.

## What is here

| File | What it is |
|---|---|
| `index.html` | **The whole game, as one self-contained file.**  |
| `real-figures/index.html` | The Real figures as a page of its own, at `/real-figures/`. Built from the same list as the pop-up, so do not edit it. Each entry has its own link, for example `/real-figures/#f_appeals`. |
| `src/figures.js` | Builds that page from the list in `src/page.html`. |
| `src/engine.js` | The game's rules and cards (source). |
| `src/page.html` | The page, styles and screens (source). It contains the marker `/*ENGINE*/` where the engine is inserted. |
| `font-licences/` | The licences of the two built-in typefaces: Public Sans (SIL Open Font Licence 1.1) and Special Elite (Apache Licence 2.0). |
| `og.png` | The link-preview picture (1200×630) shown when the game's address is shared on social media or in messaging apps. |
| `print-and-play.pdf` | The version to print and cut out, linked from the results page. |
| `CNAME` | The game's web address, for GitHub Pages. Do not delete it. |
| `tests/` | Checks to run before every push: see `tests/README.md`. |
| `build.py` | Rebuilds `index.html` and `real-figures/index.html` from the source files: `python3 build.py`. Needs Node. |

## Hosting it

`index.html` is a static file. It needs no server code, database or build step:

- It loads one thing from another site: the visit counter described below. Its two typefaces (Public Sans and Special Elite, Latin characters only) are built into the file. Links to sources (gov.uk, freemovement.org.uk and others) open only when a player taps them.
- It saves a game in progress in the player's own browser (`localStorage`), so a reload resumes the game. Names, routes and results are not sent to any server.
- Its "share" button uses the address the page is served from, so it needs no change when moved.
- **Except the link preview.** The `og:url` and `og:image` tags in `src/page.html` must be absolute addresses. They point at `https://goalposts.freemovement.org.uk/`, the game's address since 19 December 2026 (served by GitHub Pages; the `CNAME` file holds the address, so do not delete it). If the game ever moves, change both, rebuild and publish, and serve `og.png` alongside `index.html`.
- Links to freemovement.org.uk carry `utm_source=goalposts` tags, so Free Movement's Google Analytics can count visits the game sends. 
- **Visit counter.** The game uses Cloudflare Web Analytics to count visits. It sets no cookies and stores nothing in the browser. It loads only at `goalposts.freemovement.org.uk`, and not on a device where the player has tapped "Don't count me" (in the menu and at the end of How to play; that choice is kept in `localStorage`). If the game moves, change the address at the top of `src/page.html`.
- The Free Movement logo is built into the page as a small white image.

To serve it, put `index.html`, the `real-figures` folder, `og.png` and `print-and-play.pdf` in the web root of a static site (it is currently served by GitHub Pages from this repository's `main` branch), for example a subdomain such as `goalposts.freemovement.org.uk` served by nginx with HTTPS, and send it with `Content-Type: text/html; charset=utf-8`. The file is about 602KB, or about 233KB with gzip compression switched on in the server.

Players can play at the same time without limit: each player's browser runs its own copy of the game.

## Updating it

Change the files in `src/`, run `python3 build.py`, commit, and copy the new `index.html` to the server.
