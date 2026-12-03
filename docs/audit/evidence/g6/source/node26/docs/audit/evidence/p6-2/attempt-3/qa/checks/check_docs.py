import json
import re
from pathlib import Path

root = Path("/tmp/diary-p62-qa3")
docs = [root / "README.md", root / "PRD.md", *sorted((root / "docs").glob("*.md"))]
link_re = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
sensitive_re = re.compile(r"(/home/|/Users/|/tmp/|C:\\Users\\|\bghp_[A-Za-z0-9]+|\bgithub_pat_[A-Za-z0-9_]+|\bsk-[A-Za-z0-9]{10,})")

internal_links = 0
broken = []
sensitive_hits = []

for doc in docs:
    text = doc.read_text(encoding="utf-8")
    for m in sensitive_re.finditer(text):
        sensitive_hits.append({"file": str(doc.relative_to(root)), "match": m.group(0)})
    for m in link_re.finditer(text):
        target = m.group(1).strip()
        if target.startswith(("http://", "https://", "mailto:", "#")):
            continue
        internal_links += 1
        rel_target = target.split("#", 1)[0]
        resolved = (doc.parent / rel_target).resolve()
        if not resolved.exists():
            broken.append({"file": str(doc.relative_to(root)), "target": target})

result = {
    "docs_checked": len(docs),
    "internal_links": internal_links,
    "broken": broken,
    "sensitive_hits": sensitive_hits,
}
print(json.dumps(result, indent=2))
if broken or sensitive_hits:
    raise SystemExit(1)
