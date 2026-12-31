"""Build index.html from the two source files, and real-figures/index.html from the figures in page.html.

index.html is src/page.html with the marker /*ENGINE*/ replaced by src/engine.js.
Run from this folder:  python3 build.py
"""
import subprocess
from pathlib import Path

here = Path(__file__).parent
page = (here / "src" / "page.html").read_text()
engine = (here / "src" / "engine.js").read_text()
assert page.count("/*ENGINE*/") == 1, "page.html must contain /*ENGINE*/ exactly once"
(here / "index.html").write_text(page.replace("/*ENGINE*/", engine))
print("Wrote index.html")
subprocess.run(["node", str(here / "src" / "figures.js")], check=True)  # needs Node
