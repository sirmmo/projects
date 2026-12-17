# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static GitHub Pages site (`https://sirmmo.github.io/projects/`) that renders a
directory of deployed projects from a **published Google Sheet**. Two views over
the same data: `index.html` (cards) and `graph.html` (force-directed network).

No build system, no package manager, no dependencies, no tests. Python standard
library + vanilla browser JS only — keep it that way.

## Commands

```bash
python3 build.py                          # refetch all three sheet tabs, rewrite the embedded snapshots
python3 build.py deployed.csv catalog.csv data/ofm-maps.csv      # same, from local CSVs (offline)
python3 -m http.server                    # preview at http://localhost:8000
```

There is no linter or test suite. To sanity-check a JS change without a browser:

```bash
python3 -c "import re,pathlib;print(re.search(r'<script>\n(.*?)\n</script>',pathlib.Path('graph.html').read_text(),re.S).group(1))" > /tmp/x.js
node --check /tmp/x.js
```

## The data model

Four tabs of one published sheet, joined **in the browser** on the service name:

| Tab | Rows | Key columns |
| --- | --- | --- |
| `gid=0` — deployed domains | one per deployed domain | `e` (display name), `dominio`, `ecosystem`, `servizio`, `BE hosting`, `FE hosting`, `others`, `status`, `forward to`, `attention`, `featured`, `description` |
| `gid=554397184` — services catalog | one per service | `Servizio`, `type`, `subtype`, `package`, `ecosistema`, `uses`, `Repo`, `Descrizione`, `categoria`, `famiglia`, `stato` (then the metric columns, looked up from `metriche`) |
| `gid=1984372056` — maps | one per map | `Project` (a **list**), `Name`, `url`, `franchise` |
| `gid=147700616` — ecosystems | one per ecosystem | `name`, `child of`, `uses`, `logo` (an image URL) |

Things that will bite you:

- Column names are **mixed Italian/English** and the display-name column keeps
  moving: it has been headed `e`, `a` and nothing at all (exported as
  `Column 1`). Both parsers take the first of `name` / `e` / `a` / `Column 1`
  that exists, else the first column unless it is a known field, and
  deliberately ignore any other `Column N` — the sheet uses one of those for a
  reversed-domain sort key. If cards suddenly show bare domains, check this.
- Ecosystem logos come from the `ecosistemi` tab (`ECOS` snapshot literal,
  `csvToEcos()` live). `useEcos()` fills `ECO_LOGO`; `ecoLogoHTML()` renders the
  small image on card eyebrows, ecosystem chips and panels, and the graph draws
  it inside the hub pill (`logoImg()` caches the images and redraws on load).
  Only http(s) URLs are kept.
- The same tab's `child of` nests ecosystems (`ECO_PARENT`, filled by
  `useEcos()`). `ecoLineage()` walks up (a loop in the sheet just stops it),
  `ecoIn(e, parent)` is what every ecosystem filter tests, so choosing a parent
  keeps its sub-ecosystems too, and `ecoTree()` orders the Ecosystem chips with
  children after their parent (class `sub`) and counts rolled up. Card eyebrows
  print the path (`ecoPath()`: "OntoRAG › TCG-schema"). In the graph a parent
  gets a hub even with no service of its own, each child hub is linked to it
  (an `eco` link with `sub: true`, dashed, kept out of the family vote and the
  member list), and a parent stays visible while any sub-ecosystem does.
- `dominio` is free text: a bare host, a host + path, or a whole URL down to the
  query string. Link through `domainURL()`, print through `domainLabel()` —
  never concatenate a scheme onto it.
- Descriptions live on the **deployed row** (`description`); the catalog's
  `Descrizione` is only the fallback for services described nowhere else.
- Both tabs carry an ecosystem, and they disagree on purpose: `ecosystem` is the
  one the *domain* is deployed in, `ecosistema` the one the *service* is filed
  under. The graph unions them (deployment first, so it keeps the node colour);
  the list view groups by the deployed row's.
- Only rows with `status = deployed` are kept.
- The join is on `norm(name)` (lowercased, non-alphanumerics stripped), with a
  fallback to a catalog entry named after the domain. `servizio` may be a
  comma-separated list — one domain can run several services.
- `--` is a "not set" placeholder throughout, filtered out by `splitList()`.
- `categoria` sorts every service into **product / tool / library**
  (`prodotto` / `strumento` / `libreria`; English values accepted too).
  `kindOf()` in `sheet.js` reads it and guesses from `type` when it is blank;
  `enrich()` gives a deployed row the most user-facing kind of its services
  (`bestKind()`). In the graph the category lives on `n.cat`, because `n.kind`
  is already the node type (`svc` / `eco` / `map`).
- `famiglia` groups ecosystems into families. `FAMILY_ORDER` / `FAMILY_HUE` in
  `sheet.js` fix their order and colour; a new family the sheet invents still
  works (sorted after them, hue hashed from the name). A row the catalog does
  not describe takes the family of its ecosystem (`ecoFamilies()`, a vote over
  the catalog). In the graph it is `n.fam`; hubs take their members' majority.
  The column may list **several families**, comma-separated: `famsOf()` splits
  it. The first is the main one (colour, graph column, ecosystem vote); all of
  them count for filters, chip counts and grouping (`p.families`, `n.fams`).
  A deployed row gets the union of its services' families. The list puts a
  card under each of its families unless one is chosen (`groupFams()`); the
  layered graph puts a node in the chosen family's column if it lists it
  (`colFam()`), else in its main one.
- `stato` gives a service its **era**: blank is current; `da rivedere`
  (*to revisit*) and `antichità` (*antiquities*) file the old GitHub repos.
  `eraOf()` in `sheet.js` reads it. The graph shows only current services until
  the Era chips (or `?era=review|old|all`, or `?focus=` on an old repo) switch
  the others on; old ones are drawn faded, ones to revisit with a dotted halo.
  The list view keeps them out of the deployed bands and lists them in the
  **Antiquities** tab (`?kind=archive`), shaped by `archItems()` like deployed
  rows so `matches()` and the chips work on both. Old repos' ecosystems are
  hued after the current ones, so adding them never recolours a hub.
- A `uses` edge keeps `kind: "uses"` (springs, degree, panels) and gets
  `rel` = `built` / `runs` / `integ` from the target's kind; `edgeKey()` is what
  filters, chips and the legend key on.
- Maps are the named things a service hosts — OFM's worlds, say. They join on
  `Project` → service name, so they belong to the *service*, and every domain
  running that service shows them. `Project` is a **comma-separated list**: a
  map several services share (`OFM, GaiaWM`) is one map listed under each, not
  a copy per service. `url` can be blank; render the name as plain text then.
  `data/ofm-maps.csv` is a snapshot of that tab, usable as the offline fixture.

**The schema is parsed twice**: `build.py` (`clean_projects` / `clean_services` /
`clean_maps`) for the snapshot, and `sheet.js` (`csvToProjects` /
`csvToServices` / `csvToMaps`) for the live fetch. A sheet column change
means editing both.

## Architecture

Three layers of freshness, by design:

1. Each view boots from an **embedded snapshot** — `PROJECTS`, `SERVICES` and
   `MAPS` literals between the `/* DATA:START */` and `/* DATA:END */`
   markers — so the
   page renders instantly and still works with the sheet unreachable.
2. It then calls `loadLive()` and re-renders from the sheet, flipping the header
   status pill from *snapshot* to *live*.
3. `.github/workflows/refresh.yml` runs `build.py` daily and commits the result,
   so the snapshot never drifts far.

`build.py` only ever rewrites the text between those markers, in every file in
its `VIEWS` list. **The markers are the contract** — don't reformat or remove
them, and add any new view to `VIEWS`.

Shared code:

- `sheet.js` — sheet URLs, `parseCSV`, the two row parsers, `norm`/`splitList`/
  `uniq`/`ESC`, the `enrich()` join, and presentation helpers (`hostClass`,
  `TYPE_CLASS`, `repoLabel`, `GH_SVG`). Loaded as a classic script before each
  view's inline script, so **everything in it is a global** — don't redeclare
  those names in a view or the page dies with a redeclaration error.
- `shell.css` — design tokens, header, view switch, search, chips, badge
  vocabulary. View-specific layout stays in each file's inline `<style>`.

### index.html (list view)

`state` object → `matches()` filter → `render()` rebuilds everything via
`innerHTML` string templating. Every interpolation goes through `ESC()`. Cards
are grouped by ecosystem, with featured ones showcased on the unfiltered landing
view only. Accepts `?q=` to preseed the search.

### graph.html (graph view)

`buildGraph()` turns the same rows into a graph whose **nodes are services**
(the `uses` column connects service names, so services — not domains — are the
natural node) enriched with the deployed rows running them. Ecosystem hub nodes
are synthesised, otherwise most of the graph would be isolated vertices, and
each row of the maps tab becomes a leaf off the service(s) hosting it. Three
node kinds — `svc`, `eco`, `inst` — and five edge kinds: `uses`, `eco`, `fwd`,
`repo`, `hosts`.

- Two layouts (`state.layout`): **layers** (default) is computed, not
  simulated — `computeLayers()` gives every visible service a target cell
  (band = kind, column = family, rows chosen to match the window's aspect) and
  `settle()` eases nodes there; hubs and maps are hidden in it. **network** is
  the simulation below, with an extra pull towards a per-family anchor
  (`FAM_ANCHOR`) and a convex hull drawn per family.
- Layout is a plain O(n²) spring/charge simulation (~90 nodes, so no quadtree).
  `alpha` cools per tick; `reheat()` restarts the rAF loop.
- Initial positions come from a **seeded PRNG** (`mulberry32`) — the same graph
  every load. Hubs are seeded before services, because services are placed
  relative to their hub, and maps last of all, relative to their first host.
- Maps ride along with their hosts: `visible()` defers to them, `applyFilters()`
  recomputes maps *after* every adjustment to the services, and the `maps`
  edge chip (`edgeOn.hosts`) hides the nodes as well as the edges — they have no
  meaning without the service. `hosts` and `eco` edges say where a node belongs
  rather than what it depends on, so neither counts towards `deg`, which would
  otherwise balloon the one service that hosts dozens of them.
- `mapKey()` keys a map on **itself** — name *and* url, never a host. Keying on
  the host would split a shared map into one lookalike leaf per service instead
  of the single node that bridges them; leaving the url out would collapse the
  two different maps OFM both calls "Toril". `n.hosts` is therefore a list, and
  a map is visible while *any* of its hosts is. `svcPanel()` builds its jump
  buttons with the same helper — they have to agree or the buttons go dead.
- Services with no edge at all carry no relational information and are parked on
  an ellipse by `placeLoose()` instead of being simulated.
- Shapes draw in world space; **all text draws in screen space** at a fixed size,
  and `nodeR()` has a screen-space floor, so labels stay readable at any zoom.
  Use `px(v)` for anything that should be a constant number of screen pixels.
  `drawLabels()` drops labels that would collide with one already placed.
- Hit testing shares `nodeR()` with drawing — keep them in agreement. Hub pills
  store `w`/`h` divided by `view.s` for the same reason.
- Accepts `?focus=<service|ecosystem>`, falling back to a search highlight.

Free-text sheet values are mapped to CSS classes by `hostClass()` and
`TYPE_CLASS()`; a new hosting provider or service type needs a matching class in
`shell.css` or it silently falls back to the generic style.

## Project metrics (languages and size)

`tools/metrics.py` measures every catalogued service with
[scc](https://github.com/boyter/scc) and writes `data/metrics.csv`
(`Servizio`, `linguaggio`, `linguaggi`, `righe codice`, `file`, `KB`, `fonte`,
`misurato`). It runs **on the server**, not in Actions, because most of the code
only exists there: `tools/metrics-cron.sh` is installed as
`/etc/cron.d/projects-metrics` (Mondays) and pushes the CSV when it changes.

- The sheet pulls the file in: tab `metriche` is one `IMPORTDATA` of the raw
  CSV, and `progetti` looks it up by `Servizio` with one `ARRAYFORMULA`. So the
  script needs no Google credentials — only `git push`.
- Folders come from `tools/folders.local.json` (a git-ignored copy of the
  sheet's private `cartelle` tab — server paths are never committed), then a
  local clone whose origin is the catalog's `Repo`, then a shallow clone of the
  public repo in `/var/cache/projects-metrics`. Folders containing other
  projects' folders are dropped so nothing is counted twice.
- Only code counts: data and prose formats (`NOT_CODE`) are skipped unless a
  project has nothing else (Lilienstern games are TOML + `.lil` scripts).
- `python3 tools/metrics.py --only <service>` measures a few services and
  writes nothing — the way to check a new folder mapping.

## Deployment

GitHub Pages serves the repo root (`.nojekyll` is present, so every file ships).
Pushing to the default branch deploys. The daily workflow commits `index.html`
and `graph.html` as `chore: refresh deployed-projects snapshot` — expect that
noise in the log, and rebase rather than fight it.
