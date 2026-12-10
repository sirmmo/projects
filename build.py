#!/usr/bin/env python3
"""Regenerate the embedded data snapshot inside the views.

Four published Google Sheet tabs feed the pages:
  * gid=0          -> the deployed-domains list (status = "deployed")
  * gid=554397184  -> the services catalog (type / subtype / ecosistema / repo …)
  * gid=1984372056 -> the maps a service hosts (OFM's worlds, say)
  * gid=147700616  -> the ecosystems (parent, uses, logo)

The browser joins them on the service name; this script just bakes a snapshot
of all three tabs into every view (between the DATA:START / DATA:END markers)
as a fallback for when the sheets are unreachable. The pages also live-fetch
all three tabs on load.

Usage:
    python3 build.py                                    # fetch all three tabs live
    python3 build.py deployed.csv catalog.csv worlds.csv [ecosystems.csv]  # from local CSV files
"""
import csv
import io
import json
import re
import sys
import urllib.request
from pathlib import Path

BASE = ("https://docs.google.com/spreadsheets/d/e/"
        "2PACX-1vRTgXiDl9xtdUWBDITRCkGW0n2W4fIdgoNjlMzWJphk1G7AE-8J9sv8rp8CGkrH51vshv1a8TUtcc_i"
        "/pub?gid={gid}&single=true&output=csv")
DEPLOYED_URL = BASE.format(gid="0")
CATALOG_URL = BASE.format(gid="554397184")
MAPS_URL = BASE.format(gid="1984372056")
ECOS_URL = BASE.format(gid="147700616")
HERE = Path(__file__).parent
VIEWS = [HERE / "index.html", HERE / "graph.html"]   # every page carrying the DATA markers


def load_csv(url, local=None):
    if local:
        text = Path(local).read_text(encoding="utf-8")
    else:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        text = urllib.request.urlopen(req, timeout=30).read().decode("utf-8")
    return list(csv.DictReader(io.StringIO(text)))


KNOWN_DEPLOYED = {"status", "dominio", "featured", "attention", "ecosystem", "servizio", "be hosting",
                  "fe hosting", "others", "forward to", "description"}


def name_key(rows):
    """The display-name column keeps moving: it has been headed 'e', 'a' and
    nothing at all (exported as 'Column 1'). Take the first of the names it has
    had; failing those, the first column, unless that is a known field. Never a
    later bare 'Column N', which is the sheet's reversed-domain sort key."""
    keys = list(rows[0].keys()) if rows else []
    lower = {(k or "").strip().lower(): k for k in keys}
    for want in ("name", "e", "a", "column 1"):
        if want in lower:
            return lower[want]
    if keys and (keys[0] or "").strip().lower() not in KNOWN_DEPLOYED:
        return keys[0]
    return None


def clean_projects(rows):
    nk = name_key(rows)
    out = []
    for r in rows:
        g = lambda k: (r.get(k) or "").strip()
        if g("status").lower() != "deployed":
            continue
        out.append({
            "name": g(nk) if nk else "",
            "domain": g("dominio"),
            "ecosystem": g("ecosystem"),
            "service": g("servizio"),
            "be": g("BE hosting"),
            "fe": g("FE hosting"),
            "others": g("others"),
            "description": g("description"),
            "forward": g("forward to"),
            "attention": g("attention"),
            "featured": g("featured"),
        })
    out.sort(key=lambda x: (x["ecosystem"].lower() or "zzz", x["domain"].lower()))
    return out


def clean_services(rows):
    out = []
    for r in rows:
        g = lambda k: (r.get(k) or "").strip()
        if not g("Servizio"):
            continue
        out.append({
            "name": g("Servizio"),
            "type": g("type"),
            "subtype": g("subtype"),
            "package": g("package"),
            "ecosystem": g("ecosistema"),
            "uses": g("uses"),
            "repo": g("Repo"),
            "description": g("Descrizione"),
            "kind": g("categoria") or g("category") or g("kind"),
            "family": g("famiglia") or g("family"),
            "status": g("stato") or g("status"),
        })
    return out


def clean_maps(rows):
    """The named things a service hosts, filed under the service name in the
    `Project` column -- OFM's worlds, say."""
    out = []
    for r in rows:
        g = lambda k: (r.get(k) or "").strip()
        if not g("Name"):
            continue
        out.append({
            "project": g("Project"),
            "name": g("Name"),
            "url": g("url"),
            "franchise": g("franchise"),
        })
    out.sort(key=lambda x: (x["project"].lower(), x["franchise"].lower() or "zzz", x["name"].lower()))
    return out


def clean_ecos(rows):
    """The ecosystems tab: parent (`child of`), the ecosystems it `uses`, and a
    `logo` URL. Only http(s) logos are kept."""
    out = []
    for r in rows:
        g = lambda k: (r.get(k) or "").strip()
        if not g("name"):
            continue
        logo = g("logo")
        out.append({
            "name": g("name"),
            "parent": g("child of"),
            "uses": g("uses"),
            "logo": logo if re.match(r"https?://", logo) else "",
        })
    return out


def main():
    a = sys.argv
    projects = clean_projects(load_csv(DEPLOYED_URL, a[1] if len(a) > 1 else None))
    services = clean_services(load_csv(CATALOG_URL, a[2] if len(a) > 2 else None))
    maps = clean_maps(load_csv(MAPS_URL, a[3] if len(a) > 3 else None))
    ecos = clean_ecos(load_csv(ECOS_URL, a[4] if len(a) > 4 else None))
    block = (
        "/* DATA:START */\n"
        f"const PROJECTS = {json.dumps(projects, ensure_ascii=False, indent=2)};\n"
        f"const SERVICES = {json.dumps(services, ensure_ascii=False, indent=2)};\n"
        f"const MAPS = {json.dumps(maps, ensure_ascii=False, indent=2)};\n"
        f"const ECOS = {json.dumps(ecos, ensure_ascii=False, indent=2)};\n"
        "/* DATA:END */"
    )
    written = []
    for view in VIEWS:
        html = view.read_text(encoding="utf-8")
        html, n = re.subn(r"/\* DATA:START \*/.*?/\* DATA:END \*/", lambda _: block, html, flags=re.DOTALL)
        if not n:
            raise SystemExit(f"{view.name}: DATA:START / DATA:END markers not found")
        view.write_text(html, encoding="utf-8")
        written.append(view.name)
    print(f"Wrote {len(projects)} deployed projects + {len(services)} catalog services "
          f"+ {len(maps)} maps + {len(ecos)} ecosystems ({sum(1 for e in ecos if e['logo'])} with a logo) "
          f"into {', '.join(written)}")


if __name__ == "__main__":
    main()
