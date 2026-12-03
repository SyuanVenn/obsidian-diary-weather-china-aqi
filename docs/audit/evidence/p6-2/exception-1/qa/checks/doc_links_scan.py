import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
docs = sorted(
    p
    for p in root.rglob("*.md")
    if "node_modules" not in p.parts and ".git" not in p.parts and "audit" not in p.parts
)
link_re = re.compile(r"\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
sensitive_patterns = [
    re.compile(r"/home/"),
    re.compile(r"/Users/"),
    re.compile(r"/tmp/"),
    re.compile(r"[A-Za-z]:\\\\Users\\\\"),
    re.compile(r"(?<![A-Za-z0-9_])\.env(?:\.[A-Za-z0-9_.-]+)?"),
]
internal = 0
broken = []
sensitive = []
for doc in docs:
    text = doc.read_text(encoding="utf-8")
    for m in link_re.finditer(text):
        target = m.group(1)
        if target.startswith(("http://", "https://", "mailto:", "#")):
            continue
        internal += 1
        clean = target.split("#", 1)[0]
        if not clean:
            continue
        resolved = (doc.parent / clean).resolve()
        if not resolved.exists():
            broken.append({"file": str(doc.relative_to(root)), "target": target})
    for pat in sensitive_patterns:
        for m in pat.finditer(text):
            line_no = text[: m.start()].count("\n") + 1
            sensitive.append({"file": str(doc.relative_to(root)), "line": line_no, "match": m.group(0)})

result = {
    "docs_checked": len(docs),
    "docs": [str(d.relative_to(root)) for d in docs],
    "internal_links": internal,
    "broken": broken,
    "sensitive_hits": sensitive,
}
print(json.dumps(result, indent=2))
sys.exit(0 if not broken and not sensitive else 1)
