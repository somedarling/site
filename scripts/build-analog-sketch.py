#!/usr/bin/env python3
"""Build the standalone HTML served by GitHub Pages."""
from base64 import b64encode
from pathlib import Path
import re


def inline_asset(source, closing_tag):
    contents = (app_dir / source).read_text(encoding="utf-8")
    if re.search(rf"</{closing_tag}\b", contents, re.IGNORECASE):
        raise ValueError(f"{source} contains an HTML closing tag")
    return contents


root = Path(__file__).resolve().parent.parent
app_dir = root / "analog-sketch"
template = (root / "scripts/analog-sketch-template.html").read_text(encoding="utf-8")
icon = b64encode((app_dir / "icon-192.png").read_bytes()).decode("ascii")
icon_url = "data:image/png;base64," + icon
template = re.sub(r'<link rel="manifest"[^>]*>', "", template)
template = re.sub(
    r'<link rel="apple-touch-icon"[^>]*>',
    f'<link rel="icon" href="{icon_url}"><link rel="apple-touch-icon" href="{icon_url}">',
    template,
)
template = re.sub(
    r'<link rel="stylesheet" href="([^"]+)">',
    lambda match: "<style>\n" + inline_asset(match[1], "style") + "</style>",
    template,
)
scripts = []


def collect_script(match):
    scripts.append("<script>\n" + inline_asset(match[1], "script") + "</script>")
    return ""


template = re.sub(r'<script defer src="([^"]+)"></script>', collect_script, template)
if not scripts or "</body>" not in template:
    raise ValueError("Missing app scripts or closing body tag")

html = template.replace("</body>", "\n".join(scripts) + "\n</body>", 1)
output = app_dir / "index.html"
output.write_text(html, encoding="utf-8")
