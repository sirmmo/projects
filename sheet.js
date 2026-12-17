/* Sheet loading shared by index.html (list view) and graph.html (graph view).
 *
 * Both pages embed a snapshot of the three sheet tabs (PROJECTS / SERVICES /
 * MAPS, written between the DATA markers by build.py), paint from it
 * immediately, then call loadLive() to refresh from the published sheet.
 *
 * The CSV column names below mirror build.py's parsers — a sheet schema change
 * has to be made in both places.
 */

const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRTgXiDl9xtdUWBDITRCkGW0n2W4fIdgoNjlMzWJphk1G7AE-8J9sv8rp8CGkrH51vshv1a8TUtcc_i/pub?gid=0&single=true&output=csv";
const CATALOG_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRTgXiDl9xtdUWBDITRCkGW0n2W4fIdgoNjlMzWJphk1G7AE-8J9sv8rp8CGkrH51vshv1a8TUtcc_i/pub?gid=554397184&single=true&output=csv";
const MAPS_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRTgXiDl9xtdUWBDITRCkGW0n2W4fIdgoNjlMzWJphk1G7AE-8J9sv8rp8CGkrH51vshv1a8TUtcc_i/pub?gid=1984372056&single=true&output=csv";

/* ---- small shared helpers ---- */
const norm = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const splitList = v => (v || "").split(",").map(s => s.trim()).filter(s => s && s !== "--");
const uniq = a => [...new Set(a)];
const isFeat = p => (p.featured || "").toLowerCase() === "yes";
const ESC = s => (s || "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

/* `dominio` is free text: a bare host, a host + path, or a whole URL down to
   the query string. Link through domainURL(), print through domainLabel() —
   never concatenate a scheme onto it by hand. */
const domainURL = d => { const v = (d || "").trim(); return /^https?:\/\//i.test(v) ? v : "https://" + v; };
const domainLabel = d => (d || "").trim().replace(/^https?:\/\//i, "").replace(/\?.*$/, "").replace(/\/+$/, "");

/* ---- product / tool / library ----
   Every catalog service is one of three kinds, from the catalog's `categoria`
   column (Italian or English values):
     product  — something people use or play: an app, a game, a site, an atlas
     tool     — something you build or run things with: editors, CLIs, plugins,
                MCP servers, gateways, the services other projects sit on
     library  — a building block other code embeds: packages, engines, formats
                and vocabularies
   A service with the column left blank gets a kind guessed from its `type`. */
const KINDS = ["product", "tool", "library"];
const KIND_LABEL = { product: "Product", tool: "Tool", library: "Library" };
const KIND_PLURAL = { product: "Products", tool: "Tools", library: "Libraries" };
const KIND_BLURB = {
  product: "things people use or play",
  tool: "things you build and run projects with",
  library: "building blocks other code embeds",
};
/* Era: the catalog's `stato` column. Blank means a current project; old
   repos are filed as `da rivedere` (worth reviving with today's tools) or
   `antichità` (kept as history). Both views hide them until asked. */
const ERAS = ["current", "review", "old"];
const ERA_LABEL = { current: "Current", review: "To revisit", old: "Antiquities" };
const ERA_BLURB = {
  current: "what is being worked on",
  review: "old repos worth reviving with today's tools",
  old: "old repos kept as history",
};
function eraOf(s) {
  const v = ((s && s.status) || "").toLowerCase();
  if (/rived|revis|review/.test(v)) return "review";
  if (/antich|archiv|legacy|old/.test(v)) return "old";
  return "current";
}
const KIND_ALIAS = {
  prodotto: "product", prodotti: "product", product: "product", products: "product",
  strumento: "tool", strumenti: "tool", tool: "tool", tools: "tool",
  libreria: "library", librerie: "library", library: "library", libraries: "library", lib: "library",
};
const FRONT_TYPES = ["spa", "webfront", "blog", "desktop", "manual", "rpgmanual", "telegram", "chromeextension"];
function kindOf(s) {
  if (!s) return "product";
  const k = KIND_ALIAS[norm(s.kind)];
  if (k) return k;
  const types = splitList(s.type).map(norm);
  if (types.includes("library") && !types.some(t => FRONT_TYPES.includes(t))) return "library";
  if (types.length && types.every(t => t === "backend" || t === "docker")) return "tool";
  return "product";
}
/* A domain running several services shows the most user-facing of them. */
const bestKind = kinds => KINDS.find(k => kinds.includes(k)) || "product";
const KIND_SVG = {
  product: `<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="currentColor"/></svg>`,
  tool: `<svg width="10" height="10" viewBox="0 0 10 10"><rect x="1.2" y="1.2" width="7.6" height="7.6" rx="2" fill="currentColor"/></svg>`,
  library: `<svg width="10" height="10" viewBox="0 0 10 10"><path d="M5 .6 8.8 2.8v4.4L5 9.4 1.2 7.2V2.8z" fill="currentColor"/></svg>`,
};
const kindBadge = k => `<span class="kbadge k-${k}" title="${KIND_LABEL[k]}: ${KIND_BLURB[k]}">${KIND_SVG[k]}${KIND_LABEL[k]}</span>`;

/* ---- families ----
   Ecosystems are grouped into a handful of families (the catalog's `famiglia`
   column). The order below is the order they are laid out in; a family the
   sheet invents later goes after them, alphabetically. Each has a fixed hue. */
const FAMILY_ORDER = ["Maps & History", "Fantasy Worlds & RPG", "Games", "Knowledge & AI",
  "Apps & SaaS", "Dev & Infrastructure", "Clients"];
const FAMILY_HUE = { "Maps & History": 32, "Fantasy Worlds & RPG": 300, "Games": 352,
  "Knowledge & AI": 188, "Apps & SaaS": 142, "Dev & Infrastructure": 222, "Clients": 54 };
const OTHER_FAMILY = "Other";
const famRank = f => { const i = FAMILY_ORDER.indexOf(f); return i < 0 ? (f === OTHER_FAMILY ? 99 : 50) : i; };
const famSort = (a, b) => famRank(a) - famRank(b) || a.toLowerCase().localeCompare(b.toLowerCase());
const famHue = f => FAMILY_HUE[f] != null ? FAMILY_HUE[f]
  : f === OTHER_FAMILY ? null : [...f].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
const famColor = (f, l = 68, a = 1) => { const h = famHue(f); return h == null ? `rgba(150,160,185,${a})` : `hsla(${h},62%,${l}%,${a})`; };
/* The family an ecosystem belongs to, read off the catalog: the family most of
   its services are filed under. Used for rows the catalog does not describe. */
/* `famiglia` can list several families ("Fantasy Worlds & RPG, Maps & History").
   The first is the service's main one: it sets the colour and the graph column.
   Every one listed counts for filters, chips and grouping. */
const famsOf = s => splitList(s && s.family);

function ecoFamilies(services) {
  const votes = {};
  (services || []).forEach(s => {
    const f = famsOf(s)[0];
    if (!f) return;
    splitList(s.ecosystem).forEach(e => {
      const v = votes[norm(e)] = votes[norm(e)] || {};
      v[f] = (v[f] || 0) + 1;
    });
  });
  const out = {};
  Object.entries(votes).forEach(([e, v]) => { out[e] = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]; });
  return out;
}

/* ---- join the deployed list with the services catalog ---- */
function serviceIndex(services) {
  const idx = {};
  (services || []).forEach(s => { if (s.name) idx[norm(s.name)] = s; });
  return idx;
}

/* The services a deployed row points at: its (possibly comma-separated)
   `servizio` cell, falling back to a catalog entry named after the domain. */
function servicesFor(p, idx) {
  const svcs = splitList(p.service).map(n => idx[norm(n)]).filter(Boolean);
  if (!svcs.length && idx[norm(p.domain)]) return [idx[norm(p.domain)]];
  return svcs;
}

/* Maps are the named things a service hosts — OFM's worlds, say — filed under
   the service name in the `Project` column. That column is a list: a map used
   by several services ("OFM, GaiaWM") is one map, indexed under each of them. */
function mapIndex(maps) {
  const idx = {};
  (maps || []).forEach(m => {
    splitList(m.project).forEach(pr => {
      const k = norm(pr);
      (idx[k] = idx[k] || []).push(m);
    });
  });
  return idx;
}

/* Every map of every service a deployed row runs, each listed once however
   many of those services share it. */
function mapsFor(p, midx, svcs) {
  const keys = uniq(svcs.map(s => norm(s.name)).concat(splitList(p.service).map(norm)));
  return uniq(keys.flatMap(k => midx[k] || []));
}

function enrich(projects, services, maps) {
  const idx = serviceIndex(services);
  const midx = mapIndex(maps);
  const efam = ecoFamilies(services);
  return projects.map(p => {
    const svcs = servicesFor(p, idx);
    const listed = uniq(svcs.flatMap(famsOf));
    const families = listed.length ? listed : [efam[norm(p.ecosystem)] || OTHER_FAMILY];
    return Object.assign({}, p, {
      kind: bestKind(svcs.map(kindOf)),
      family: families[0],
      families,
      types: uniq(svcs.flatMap(s => splitList(s.type))),
      subtypes: uniq(svcs.flatMap(s => splitList(s.subtype))),
      repos: uniq(svcs.map(s => s.repo).filter(Boolean)),
      uses: uniq(svcs.flatMap(s => splitList(s.uses))),
      packages: uniq(svcs.map(s => s.package).filter(Boolean)),
      // The deployed row carries its own description now; the catalog's
      // Descrizione only still covers services described nowhere else.
      description: p.description || svcs.map(s => s.description).find(Boolean) || "",
      // The catalog files every service under an `ecosistema` of its own, which
      // can differ from the ecosystem the domain is deployed in.
      ecosystems: uniq([p.ecosystem].concat(svcs.flatMap(s => splitList(s.ecosystem))).filter(Boolean)),
      maps: mapsFor(p, midx, svcs),
    });
  });
}

/* ---- tiny RFC-4180-ish CSV parser ---- */
function parseCSV(text) {
  const rows = []; let row = [], field = "", i = 0, inQ = false;
  text = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  while (i < text.length) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i+1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else field += c;
    }
    i++;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function csvToProjects(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  const idx = name => head.indexOf(name);
  // The display-name column keeps moving: it is headed "e" today, used to be
  // blank (exported as "Column 1"), and "name" is the obvious future. Take the
  // first of those that exists — and never a bare "Column N", which is now the
  // sheet's reversed-domain sort key.
  // It has also been headed "a": failing every known name, take the first
  // column unless it is a known field.
  const KNOWN = ["status", "dominio", "featured", "attention", "ecosystem", "servizio", "be hosting",
    "fe hosting", "others", "forward to", "description"];
  let nameIdx = ["name", "e", "a", "column 1"].reduce(
    (found, want) => found >= 0 ? found : head.findIndex(h => h.toLowerCase() === want), -1);
  if (nameIdx < 0 && head.length && !KNOWN.includes(head[0].toLowerCase())) nameIdx = 0;
  const c = { name: nameIdx, dom: idx("dominio"), eco: idx("ecosystem"), svc: idx("servizio"),
    be: idx("BE hosting"), fe: idx("FE hosting"), oth: idx("others"), desc: idx("description"),
    st: idx("status"), fwd: idx("forward to"), att: idx("attention"), fea: idx("featured") };
  const g = (r, k) => (k >= 0 && r[k] != null ? r[k].trim() : "");
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (g(row, c.st).toLowerCase() !== "deployed") continue;
    out.push({ name: g(row, c.name), domain: g(row, c.dom), ecosystem: g(row, c.eco), service: g(row, c.svc),
      be: g(row, c.be), fe: g(row, c.fe), others: g(row, c.oth), description: g(row, c.desc),
      forward: g(row, c.fwd), attention: g(row, c.att), featured: g(row, c.fea) });
  }
  out.sort((a, b) => (a.ecosystem.toLowerCase() || "zzz").localeCompare(b.ecosystem.toLowerCase() || "zzz") || a.domain.toLowerCase().localeCompare(b.domain.toLowerCase()));
  return out;
}

function csvToServices(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  const idx = name => head.indexOf(name);
  // The category column is headed "categoria" in the sheet; the English names
  // are accepted too, in case it is ever renamed.
  const kindIdx = ["categoria", "category", "kind"].reduce(
    (found, want) => found >= 0 ? found : head.findIndex(h => h.toLowerCase() === want), -1);
  const famIdx = ["famiglia", "family"].reduce(
    (found, want) => found >= 0 ? found : head.findIndex(h => h.toLowerCase() === want), -1);
  const statIdx = ["stato", "status"].reduce(
    (found, want) => found >= 0 ? found : head.findIndex(h => h.toLowerCase() === want), -1);
  const c = { name: idx("Servizio"), type: idx("type"), sub: idx("subtype"), pkg: idx("package"),
    eco: idx("ecosistema"), uses: idx("uses"), repo: idx("Repo"), desc: idx("Descrizione"), kind: kindIdx,
    fam: famIdx, status: statIdx };
  const g = (r, k) => (k >= 0 && r[k] != null ? r[k].trim() : "");
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!g(row, c.name)) continue;
    out.push({ name: g(row, c.name), type: g(row, c.type), subtype: g(row, c.sub), package: g(row, c.pkg),
      ecosystem: g(row, c.eco), uses: g(row, c.uses), repo: g(row, c.repo), description: g(row, c.desc),
      kind: g(row, c.kind), family: g(row, c.fam), status: g(row, c.status) });
  }
  return out;
}

function csvToMaps(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  const idx = name => head.indexOf(name);
  const c = { proj: idx("Project"), name: idx("Name"), url: idx("url"), fran: idx("franchise") };
  const g = (r, k) => (k >= 0 && r[k] != null ? r[k].trim() : "");
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!g(row, c.name)) continue;
    out.push({ project: g(row, c.proj), name: g(row, c.name),
      url: g(row, c.url), franchise: g(row, c.fran) });
  }
  return out;
}

/* Fetch all three tabs. Resolves with the deployed rows plus the catalog and
   the maps (null when those tabs are unreachable — callers fall back to
   the embedded snapshot). Rejects only if the deployed tab itself fails. */
/* ---- ecosystems tab: parent, uses, logo ---- */
const ECOS_URL = MAPS_URL.replace(/gid=\d+/, "gid=147700616");
function csvToEcos(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const c = { name: head.indexOf("name"), parent: head.indexOf("child of"), uses: head.indexOf("uses"), logo: head.indexOf("logo") };
  const g = (r, k) => (k >= 0 && r[k] != null ? r[k].trim() : "");
  return rows.slice(1).filter(r => g(r, c.name)).map(r => ({
    name: g(r, c.name), parent: g(r, c.parent), uses: g(r, c.uses),
    logo: /^https?:\/\//.test(g(r, c.logo)) ? g(r, c.logo) : "" }));
}
/* Logos and parents (`child of`) by normalised ecosystem name; useEcos()
   refills both from the snapshot and again from the live sheet. */
const ECO_LOGO = {}, ECO_PARENT = {};
function useEcos(list) {
  [ECO_LOGO, ECO_PARENT].forEach(m => Object.keys(m).forEach(k => delete m[k]));
  (list || []).forEach(e => {
    const k = norm(e.name);
    if (e.logo && !ECO_LOGO[k]) ECO_LOGO[k] = e.logo;
    if (e.parent && !ECO_PARENT[k] && norm(e.parent) !== k) ECO_PARENT[k] = e.parent;
  });
}
/* An ecosystem and its ancestors, nearest first. The sheet is hand-edited, so
   a loop in `child of` just stops the walk. */
function ecoLineage(name) {
  const out = [], seen = new Set();
  for (let e = name; e && !seen.has(norm(e)); e = ECO_PARENT[norm(e)]) { seen.add(norm(e)); out.push(e); }
  return out;
}
const ecoParent = name => ECO_PARENT[norm(name || "")] || "";
// Does ecosystem `e` sit inside `target` (or is it `target`)?
const ecoIn = (e, target) => ecoLineage(e).some(a => norm(a) === norm(target));
// "OntoRAG › TCG-schema"
const ecoPath = name => ecoLineage(name).reverse().join(" › ");
/* Chips for a set of ecosystems, grouped under their parents: every ancestor is
   added, counts roll up to it, and children follow their parent with `depth`. */
function ecoTree(counts) {
  const all = {}, kids = {};
  Object.keys(counts).forEach(e => ecoLineage(e).forEach((a, i, l) => {
    all[a] = all[a] || 0;
    if (i + 1 < l.length) (kids[l[i + 1]] = kids[l[i + 1]] || new Set()).add(a);
  }));
  Object.entries(counts).forEach(([e, n]) => ecoLineage(e).forEach(a => { all[a] += n; }));
  const byName = (a, b) => (a.toLowerCase() || "~").localeCompare(b.toLowerCase() || "~");
  const out = [], seen = new Set();
  const walk = (e, depth) => {
    if (seen.has(e)) return;
    seen.add(e); out.push({ name: e, count: all[e], depth, sub: !!(kids[e] && kids[e].size) });
    [...(kids[e] || [])].sort(byName).forEach(k => walk(k, depth + 1));
  };
  Object.keys(all).filter(e => !ecoParent(e) || !(ecoParent(e) in all)).sort(byName).forEach(e => walk(e, 0));
  Object.keys(all).sort(byName).forEach(e => walk(e, 0));   // anything a loop hid
  return out;
}
const ecoChipStyle = d => d ? ` style="--d:${d}"` : "";
const ecoLogo = name => ECO_LOGO[norm(name || "")] || "";
const ecoLogoHTML = name => ecoLogo(name)
  ? `<img class="ecologo" src="${ESC(ecoLogo(name))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "";

function loadLive() {
  const soft = url => fetch(url, { cache: "no-store" }).then(r => r.ok ? r.text() : "").catch(() => "");
  return Promise.all([
    fetch(CSV_URL, { cache: "no-store" }).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }),
    soft(CATALOG_URL),
    soft(MAPS_URL),
    soft(ECOS_URL),
  ]).then(([pText, sText, iText, eText]) => ({
    projects: csvToProjects(pText),
    services: sText ? csvToServices(sText) : null,
    maps: iText ? csvToMaps(iText) : null,
    ecos: eText ? csvToEcos(eText) : null,
  }));
}

/* ---- presentation helpers shared by both views ---- */
function hostClass(token) {
  const t = token.toLowerCase();
  if (t.includes("gh") || t.includes("pages") || t.includes("github")) return "gh";
  if (t.includes("netlify")) return "net";
  if (t.includes("vercel")) return "ver";
  if (t.includes("server")) return "srv";
  if (t.includes("cloudflare")) return "cf";
  if (t.includes("medium") || t.includes("substack")) return "pub";
  return "ext";
}
function hostTokens(v) {
  return (v || "").split(/[,/]/).map(s => s.trim()).filter(s => s && s !== "--");
}
/* Service types are free text in the catalog; norm() folds "RPG Manual" and
   friends onto a class name. An unknown type falls back to the generic badge. */
const TYPE_KEYS = ["spa", "backend", "blog", "library", "manual", "rpgmanual", "webfront", "docker", "desktop"];
const TYPE_CLASS = t => "t-" + (TYPE_KEYS.includes(norm(t)) ? norm(t) : "other");
const repoLabel = u => u.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/$/, "") || u;

/* `package` mixes npm names, docker image refs and plain store URLs (itch.io,
   a hosted demo) — only the last of those is worth linking. */
const pkgURL = v => /^https?:\/\//i.test((v || "").trim()) ? (v || "").trim() : "";
const pkgLabel = v => pkgURL(v) ? domainLabel(v) : (v || "").trim();
const pkgHTML = v => {
  const u = pkgURL(v);
  return u
    ? `<a class="repo" href="${ESC(u)}" target="_blank" rel="noopener" title="${ESC(u)}">${PKG_SVG}${ESC(pkgLabel(v))}</a>`
    : `<span class="repo pkg" title="package">${PKG_SVG}${ESC(pkgLabel(v))}</span>`;
};
const GH_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38l-.01-1.49c-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48l-.01 2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>`;
const PKG_SVG = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M8 1.7 14 5v6l-6 3.3L2 11V5z"/><path d="M2 5l6 3.3L14 5M8 8.3v6"/></svg>`;
