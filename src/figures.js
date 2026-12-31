/* Builds real-figures/index.html, the Real figures page with its own address, from the same
   list (SRC, FSEC, FACTS) and the same factsPage() that the game's pop-up uses in src/page.html.
   So there is one list to edit. Run by build.py; needs Node. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const page = fs.readFileSync(path.join(__dirname, "page.html"), "utf8");
const LTR = require("./engine.js");
const URL_ = "https://goalposts.freemovement.org.uk/real-figures/";

function between(start, end) {
  const a = page.indexOf(start);
  if (a < 0 || page.indexOf(start, a + 1) >= 0) throw new Error("page.html must contain exactly once: " + start);
  const b = page.indexOf(end, a);
  if (b < 0) throw new Error("page.html: no end found for: " + start);
  return page.slice(a, b + end.length);
}
const code = [between("const esc = ", "\n"), between("const fmt = ", "\n"), between("const SRC = {", "\n};"), between("const FSEC = [", "\n];"),
  between("const FACTS = [", "\n];"), between("const FACT = ", "\n"), between("const fmTag = ", "\n"), between("const srcHTML = ", "\n"), between("const BAR_KEY = ", "\n"), between("function barsHTML(f) {", "\n}"), between("function factsPage() {", "\n}")].join("\n");
const listed = vm.runInNewContext(code + "\n({ order: FSEC.flatMap(x => x[3]), all: FACTS.map(f => f.id) })", { LTR });
if ([...listed.order].sort().join() !== [...listed.all].sort().join()) throw new Error("FSEC must list every entry in FACTS exactly once");
let body = vm.runInNewContext(code + "\nfactsPage()", { LTR });
if (/undefined|NaN|\[object/.test(body)) throw new Error("Real figures page: bad text in the output");
body = body.replace("<h2>The real figures</h2>", "<h1>The real figures</h1>").replace(/<h3 /g, "<h2 ").replace(/<\/h3>/g, "</h2>")
  .replace(/<div class="fact" id="(f_\w+)"><h4>([\s\S]*?)<\/h4>/g, '<div class="fact" id="$1"><h3>$2 <a class="lnk" href="#$1" aria-label="Link to this entry">#</a></h3>');

const fonts = page.match(/@font-face\{[^}]*\}/g).join("\n");
const counter = between("/* Visit counter:", "})();");
const bars = between("/* outcome bars", "/* end outcome bars */");
const logo = page.match(/<a class="fmby"[\s\S]*?<img src="([^"]+)"/)[1];
const desc = "What happens on each immigration route, and the real fees, refusal rates, waiting times and rule changes behind Moving the Goalposts, the UK immigration game, with sources and the assumptions the game makes.";

fs.mkdirSync(path.join(root, "real-figures"), { recursive: true });
fs.writeFileSync(path.join(root, "real-figures", "index.html"), `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<!-- Built by src/figures.js. Do not edit: change the list in src/page.html and run python3 build.py -->
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The real figures behind Moving the Goalposts</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${URL_}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Free Movement">
<meta property="og:title" content="The real figures behind Moving the Goalposts">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${URL_}">
<meta property="og:image" content="https://goalposts.freemovement.org.uk/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script>
${counter}
</script>
<style>
${fonts}
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;background:#4a5845;color:#1d1d1d;font:16px/1.5 "Public Sans",Arial,sans-serif}
a{color:#1d4f7a}a:focus-visible{outline:3px solid #ffd166;outline-offset:2px}
.top,main{max-width:800px;margin:0 auto}
.top{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;justify-content:space-between;padding:16px;color:#f4f1e8}
.top a{color:#f4f1e8}.top b{font-size:20px}.top img{height:23px;vertical-align:-4px;margin-left:4px}
.play{display:inline-block;background:#c8102e;color:#fff!important;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:2px}
main{background:#fbf7ec;border:2px solid #1d1d1d;margin-bottom:40px}
.leaf{padding:9px 24px 7px;background:#1d1d1d;color:#fbf7ec;font:12px "Special Elite",monospace;letter-spacing:.14em}
.in{padding:22px 24px 28px}
h1,h2{font-family:"Special Elite",monospace;font-weight:400;line-height:1.2}
h1{font-size:30px;margin:0 0 8px}h2{font-size:21px;margin:30px 0 6px;border-bottom:1.5px solid #1d1d1d;padding-bottom:3px;scroll-margin-top:12px}
h3{font-size:17px;margin:4px 0}
.fnav{display:flex;flex-wrap:wrap;gap:6px 16px;margin:12px 0}
.fact{border-top:1px solid #d9d3c3;padding:10px 0;scroll-margin-top:12px}h2+.fact{border-top:0}.fact p{margin:5px 0}
.fact:target{background:#fff3d1;box-shadow:-12px 0 0 #fff3d1,12px 0 0 #fff3d1}
.srcs{font-size:14px;color:#5b6266;overflow-wrap:anywhere}
.est{display:inline-block;font-size:11px;font-weight:600;background:#ffd166;color:#3a2a00;border-radius:4px;padding:1px 6px;vertical-align:middle}
.mem{font-size:11px;border:1px solid #c9c2b3;border-radius:4px;padding:0 4px}
${bars}
.lnk{font-weight:400;text-decoration:none;padding:0 6px}
.end{border-top:1.5px solid #1d1d1d;margin-top:20px;padding-top:18px}
</style>
</head>
<body>
<header class="top"><div><b>Moving the Goalposts</b><br>The UK immigration game, by <a href="https://freemovement.org.uk/?utm_source=goalposts&amp;utm_medium=referral&amp;utm_campaign=moving_the_goalposts&amp;utm_content=figures"><img src="${logo}" alt="Free Movement"></a></div><a class="play" href="../">Play the game</a></header>
<main><div class="leaf" aria-hidden="true">LEAFLET MTG/3 &middot; THE REAL FIGURES</div><div class="in">
${body}
<p class="end"><a class="play" href="../">Play the game</a></p>
</div></main>
</body>
</html>
`);
console.log("Wrote real-figures/index.html");
