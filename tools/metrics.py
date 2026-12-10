#!/usr/bin/env python3
"""Measure every catalogued project's languages and size, weekly.

For each service in the catalog tab it finds the code on this server, counts it
with scc (https://github.com/boyter/scc) and writes one row per service to
data/metrics.csv. The sheet's `metriche` tab pulls that file in with IMPORTDATA,
and the `progetti` tab looks the numbers up by service name, so the script never
needs Google credentials -- only a git push.

Where the code is, in order:
  1. tools/folders.local.json -- {service: [folder, ...]}, a local copy of the
     sheet's `cartelle` tab. It is git-ignored: server paths are not published.
     An entry starting with "!" leaves that subfolder out (generated pages
     committed next to the code, say).
  2. a clone on this server whose `origin` is the catalog's Repo URL;
  3. a shallow clone of that public repo, cached under CACHE.
A folder that contains another listed folder is a container (/srv/ofm holds a
dozen projects) and is dropped, so nothing is counted twice.

Only code is counted: data and prose formats (JSON, CSV, Markdown, YAML, ...)
are left out, as are files scc considers minified, generated or over 1 MB, and
whatever the project's .gitignore excludes.

Usage:
    python3 tools/metrics.py            # measure and write data/metrics.csv
    python3 tools/metrics.py --commit   # ... then commit and push it if it changed
    python3 tools/metrics.py --only Chord --only OFM   # a few services, no write
"""
import argparse
import csv
import datetime
import glob
import io
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
OUT = REPO / "data" / "metrics.csv"
FOLDERS = HERE / "folders.local.json"
CACHE = Path(os.environ.get("PROJECTS_METRICS_CACHE", "/var/cache/projects-metrics"))
SRV = Path(os.environ.get("PROJECTS_METRICS_ROOT", "/srv"))
SCC = os.environ.get("SCC", "scc")
CATALOG_URL = ("https://docs.google.com/spreadsheets/d/e/"
               "2PACX-1vRTgXiDl9xtdUWBDITRCkGW0n2W4fIdgoNjlMzWJphk1G7AE-8J9sv8rp8CGkrH51vshv1a8TUtcc_i"
               "/pub?gid=554397184&single=true&output=csv")

# Formats scc recognises that are data, configuration or prose, not code.
NOT_CODE = {
    "JSON", "JSONL", "CSV", "TSV", "SVG", "XML", "XML Schema", "Markdown", "Plain Text", "Text",
    "License", "gitignore", "YAML", "TOML", "INI", "ReStructuredText", "AsciiDoc", "Org",
    "Properties File", "Gemfile", "Makefile", "Docker ignore", "Git Config", "Patch",
    "Happy", "CSV Schema", "CloudFormation (YAML)", "CloudFormation (JSON)", "Jupyter", "LaTeX", "TeX", "BibTeX", "Batch", "Protocol Buffers",
    "SQL Data", "Dockerfile", "Nix", "Justfile", "Bazel", "CMake",
    "Autoconf", "m4", "Visual Studio Solution", "Visual Studio Project",
    "MSBuild", "Xcode Config", "Gradle", "Maven POM", "Lock File",
}
# Never a project's size, not even when it has nothing else.
PROSE = {"License", "Markdown", "Plain Text", "Text", "gitignore", "ReStructuredText",
         "AsciiDoc", "Org", "Docker ignore", "Git Config"}
# Extensions scc guesses wrong in these projects, never counted: .tt files are
# RDF Turtle (not Template Toolkit or Treetop), .cls are LaTeX classes (not
# VBA), .def are not module definitions, .sol are puzzle solutions (not Solidity).
MISDETECTED = {"TemplateToolkit", "Treetop", "Visual Basic for Applications", "Module-Definition", "Solidity"}
EXCLUDE_DIRS = [".git", ".hg", ".svn", "node_modules", "dist", "build", "target", "vendor",
                "venv", ".venv", "env", "__pycache__", "site-packages", ".next", ".nuxt",
                ".angular", ".svelte-kit", "coverage", ".cache", ".parcel-cache", ".turbo",
                "bower_components", "Pods", ".gradle", "DerivedData", "public/build"]

COLUMNS = ["Servizio", "linguaggio", "linguaggi", "righe codice", "file", "KB", "fonte", "misurato"]


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def repo_key(url):
    """owner/name of a GitHub URL, lowercased; '' for anything else."""
    m = re.search(r"github\.com[/:]([^/\s]+)/([^/\s#?]+?)(?:\.git)?/?$", (url or "").strip(), re.I)
    return (m.group(1) + "/" + m.group(2)).lower() if m else ""


def load_catalog(path=None):
    if path:
        text = Path(path).read_text(encoding="utf-8")
    else:
        req = urllib.request.Request(CATALOG_URL, headers={"User-Agent": "projects-metrics"})
        text = urllib.request.urlopen(req, timeout=60).read().decode("utf-8")
    rows = list(csv.DictReader(io.StringIO(text)))
    seen, out = set(), []
    for r in rows:
        name = (r.get("Servizio") or "").strip()
        if name and norm(name) not in seen:            # a duplicated row is measured once
            seen.add(norm(name))
            out.append({"name": name, "repo": (r.get("Repo") or "").strip()})
    return out


def local_clones():
    """origin owner/name -> clone root, for every git checkout up to 4 levels under SRV."""
    found = {}
    for depth in range(1, 5):
        for g in glob.glob(str(SRV / "/".join(["*"] * depth) / ".git")):
            root = os.path.dirname(g)
            try:
                url = subprocess.run(["git", "-C", root, "config", "--get", "remote.origin.url"],
                                     capture_output=True, text=True, timeout=10).stdout.strip()
            except Exception:
                continue
            k = repo_key(url)
            if k and k not in found:
                found[k] = root
    return found


def cached_clone(url):
    """A shallow, up-to-date clone of a public repo, or None."""
    k = repo_key(url)
    if not k:
        return None
    dest = CACHE / k.replace("/", "__")
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    https = "https://github.com/%s.git" % k
    try:
        if (dest / ".git").exists():
            subprocess.run(["git", "-C", str(dest), "fetch", "-q", "--depth", "1", "origin"],
                           check=True, capture_output=True, timeout=300, env=env)
            subprocess.run(["git", "-C", str(dest), "reset", "-q", "--hard", "FETCH_HEAD"],
                           check=True, capture_output=True, timeout=120, env=env)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["git", "clone", "-q", "--depth", "1", https, str(dest)],
                           check=True, capture_output=True, timeout=600, env=env)
        return str(dest)
    except Exception:
        return None


def dedupe_clones(folders):
    """Keep one folder per repository: the same repo cloned twice on the
    server would otherwise be counted twice."""
    seen, out = set(), []
    for f in folders:
        try:
            url = subprocess.run(["git", "-C", f, "config", "--get", "remote.origin.url"],
                                 capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            url = ""
        key = repo_key(url) or os.path.realpath(f)
        if key not in seen:
            seen.add(key)
            out.append(f)
    return out


def drop_containers(folders, everything):
    """Remove folders that are an ancestor of any other known folder."""
    def inside(child, parent):
        return child != parent and child.startswith(parent.rstrip("/") + "/")
    return [f for f in folders if not any(inside(o, f) for o in everything)]


def scc(folders, skip=()):
    # --large-line-count: a file past 8,000 lines is generated (a built
    # catalogue page, a data dump), not something anyone wrote.
    cmd = [SCC, "--format", "json", "--no-large", "--no-min-gen", "--no-complexity",
           "--large-line-count", "8000", "--large-byte-count", "600000",
           "--exclude-dir", ",".join(EXCLUDE_DIRS)]
    for path in skip:
        cmd += ["--not-match", "^" + re.escape(path.rstrip("/")) + "/"]
    cmd += folders
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip()[:300])
    return json.loads(res.stdout or "[]")


# Names scc gives the same files from run to run (.tex is TeX one week and
# LaTeX the next); merged so a renaming never shows up as a change.
SAME_AS = {"TeX": "LaTeX", "BASH": "Shell"}


def summarise(langs):
    merged = {}
    for l in langs:
        name = SAME_AS.get(l.get("Name"), l.get("Name"))
        m = merged.setdefault(name, {"Name": name, "Code": 0, "Count": 0, "Bytes": 0})
        for k in ("Code", "Count", "Bytes"):
            m[k] += l.get(k, 0)
    langs = [l for l in merged.values() if l["Name"] not in MISDETECTED]
    code = [l for l in langs if l.get("Name") not in NOT_CODE and l.get("Code", 0) > 0]
    total = sum(l["Code"] for l in code)
    if not total:
        # A project made only of data and rules (a Lilienstern game is TOML plus
        # scripts scc does not know) still gets a size, from those formats --
        # but a repo holding nothing but a README and a licence has no code.
        code = [l for l in langs if l.get("Code", 0) > 0 and l.get("Name") not in PROSE]
        total = sum(l["Code"] for l in code)
    if not total:
        return None
    code.sort(key=lambda l: -l["Code"])
    shares = []
    for l in code[:4]:
        pct = round(100 * l["Code"] / total)
        if pct >= 1:
            shares.append("%s %d%%" % (l["Name"], pct))
    return {
        "linguaggio": code[0]["Name"],
        "linguaggi": " · ".join(shares),
        "righe codice": total,
        "file": sum(l.get("Count", 0) for l in code),
        "KB": round(sum(l.get("Bytes", 0) for l in code) / 1024),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--catalog", help="read the catalog from a local CSV instead of the sheet")
    ap.add_argument("--only", action="append", help="measure just these services (no file written)")
    ap.add_argument("--commit", action="store_true", help="commit and push data/metrics.csv if it changed")
    a = ap.parse_args()

    catalog = load_catalog(a.catalog)
    mapping = {}
    if FOLDERS.exists():
        mapping = {norm(k): v for k, v in json.loads(FOLDERS.read_text(encoding="utf-8")).items()}
    clones = local_clones()
    every_folder = sorted({f for v in mapping.values() for f in v if not f.startswith("!")} | set(clones.values()))
    today = datetime.date.today().isoformat()

    rows, missing = [], []
    for svc in catalog:
        if a.only and norm(svc["name"]) not in {norm(o) for o in a.only}:
            continue
        folders, source = [], ""
        entries = mapping.get(norm(svc["name"]), [])
        skip = [e[1:] for e in entries if e.startswith("!")]
        listed = [f for f in entries if not f.startswith("!") and os.path.isdir(f)]
        if listed:
            folders, source = dedupe_clones(drop_containers(listed, every_folder) or listed[:1]), "server"
        elif repo_key(svc["repo"]) in clones:
            folders, source = [clones[repo_key(svc["repo"])]], "server"
        elif repo_key(svc["repo"]):
            c = cached_clone(svc["repo"])
            if c:
                folders, source = [c], "github"
        if not folders:
            missing.append(svc["name"])
            continue
        try:
            m = summarise(scc(folders, skip))
        except Exception as e:
            print("! %s: %s" % (svc["name"], e), file=sys.stderr)
            missing.append(svc["name"])
            continue
        if not m:
            missing.append(svc["name"])
            continue
        m.update({"Servizio": svc["name"], "fonte": source, "misurato": today})
        rows.append(m)
        print("%-34s %-12s %8d lines  %s" % (svc["name"][:34], m["linguaggio"][:12], m["righe codice"], m["linguaggi"]))

    print("\n%d measured, %d without code found: %s" % (len(rows), len(missing), ", ".join(missing)))
    if a.only:
        return

    OUT.parent.mkdir(exist_ok=True)
    rows.sort(key=lambda r: r["Servizio"].lower())
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    new = buf.getvalue()
    old = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
    # Only the measurement date changed? Then nothing moved: keep the old file.
    strip = lambda t: re.sub(r",\d{4}-\d{2}-\d{2}$", "", t, flags=re.M)
    if strip(new) == strip(old):
        print("no change in the metrics")
        return
    OUT.write_text(new, encoding="utf-8")
    print("wrote %s" % OUT)
    if a.commit:
        git = lambda *args: subprocess.run(["git", "-C", str(REPO)] + list(args), check=True)
        git("add", str(OUT.relative_to(REPO)))
        git("commit", "-q", "-m", "chore: refresh project metrics (languages and size)")
        git("pull", "-q", "--rebase")
        git("push", "-q")
        print("pushed")


if __name__ == "__main__":
    main()
