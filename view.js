"use strict";

const edition = window.archiveEdition;
const records = edition.records;
const byId = new Map(records.map(row => [row.publication_id, row]));
const content = document.querySelector("#family-content");
const search = document.querySelector("#site-search");
const nav = {
  eredmenyek: ["Eredmények", ["finding", "correction"]],
  naplo: ["Kutatási napló", ["journal"]],
  kerdesek: ["Nyitott kérdések", ["question"]],
  forrasok: ["Források", ["source"]],
  helyek: ["Helyek", ["place"]],
  dokumentumok: ["Dokumentumtár", ["image"]],
  archivum: ["Családi archívum", ["branch", "person", "life_event", "contribution"]],
};
const empty = '<p class="empty">Ebben a nézetben még nincs közölt tétel.</p>';
const heading = title => '<header class="page-heading"><h1>' + esc(title) + '</h1></header>';
const normalized = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("hu-HU");
const items = rows => '<ul class="scan-list">' + rows.map(row =>
  '<li><a href="' + esc(hrefRecord(row)) + '">' + esc(row.title) + '</a><p class="subtext">' +
  esc(recordKinds[row.kind]) + (row.facts.date ? " · " + esc(historicalDate(row.facts.date)) : "") + '</p></li>').join("") + '</ul>';
const open = records.filter(pedigree.openQuestion);
const sources = records.filter(row => row.kind === "source");
const progress = {
  questions: open.length,
  questions_total: records.filter(row => row.kind === "question").length,
  sources_total: sources.length,
  verified_sources: sources.filter(row => ["original","facsimile"].includes(row.facts.verification)).length,
};
const safePath = url => /^documents\/[a-zA-Z0-9._-]+$/.test(url || "") ? url : "";
const card = row => familyCard(row, byId, safePath(row.media?.thumb));

function render() {
  const [route, id, version] = location.hash.slice(1).split("/");
  for (const link of document.querySelectorAll(".family-mast nav a")) {
    if (link.hash.slice(1) === (route || "")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (route === "csaladfa") {
    const graph = pedigree.releaseTree(byId);
    content.innerHTML = heading("Családfa") + (graph.roots.length ? '<div id="pedigree"></div>' : empty);
    if (graph.roots.length) pedigree.mount(content.querySelector("#pedigree"), graph,
      {person: person => graph.people[person]?.url}, {person: id}, progress);
  } else if (route === "tetel") {
    const row = byId.get(id);
    if (!row || String(row.version) !== version) {
      content.innerHTML = heading("Ez a bejegyzés már nem érhető el") + '<p><a href="#">Áttekintés</a></p>';
      return;
    }
    const image = safePath(row.media?.web);
    const kind = row.media?.representation === "crop" ? "Kivágat" : "Teljes oldalkép";
    content.innerHTML = '<p class="record-foot"><a href="#">Áttekintés</a></p>' +
      familyCard(row, byId, image) +
      (image ? '<p><a href="' + esc(image) + '">' + kind + ' megnyitása</a></p>' : '') +
      (row.kind === "person" ? '<p><a href="#csaladfa/' + esc(id) + '">A családfán</a></p>' : '');
  } else if (route === "kereses") {
    const query = normalized(search.value.trim());
    const matching = query ? records.filter(row => normalized([
      row.title, row.text, ...Object.values(row.facts),
      ...row.references.map(ref => byId.get(ref.publication_id)?.title),
    ].join(" ")).includes(query)) : [];
    content.innerHTML = heading("Keresés") + (!query ? '<p>Írj be nevet, helyet vagy kifejezést.</p>' :
      (matching.length ? items(matching) : '<p>Nincs találat.</p>'));
  } else if (Object.hasOwn(nav, route)) {
    const [label, kinds] = nav[route];
    const rows = route === "kerdesek" ? open : records.filter(row => kinds.includes(row.kind));
    const originals = route === "dokumentumok" ? (edition.originals || []).filter(row => safePath(row.file)) : [];
    const links = row => '<p class="record-foot"><a href="' + esc(hrefRecord(row)) + '">Megnyitás</a></p>';
    content.innerHTML = heading(label) + (rows.length || originals.length ? rows.map(row =>
      '<div class="family-record">' + card(row) + links(row) + '</div>').join("") +
      originals.map(row => '<p><a href="' + esc(row.file) + '">' + esc(row.title) + '</a></p>').join("") : empty);
  } else {
    const sections = Object.entries(nav).map(([route, [label, kinds]]) => {
      const rows = (route === "kerdesek" ? open : records.filter(row => kinds.includes(row.kind))).slice(0, 4);
      return rows.length ? '<section class="panel"><h2><a href="#' + route + '">' + label + '</a></h2>' +
        items(rows) + '</section>' : '';
    });
    content.innerHTML = heading("Áttekintés") +
      '<section class="panel"><h2>Kutatási adatok</h2><p>' + progress.questions + ' nyitott kérdés · ' +
      progress.sources_total + ' forrás · ' + progress.verified_sources + ' eredeti vagy oldalképes forrás</p></section>' +
      (records.length ? sections.join("") : empty);
  }
}
search.form.addEventListener("submit", event => {
  event.preventDefault();
  if (location.hash === "#kereses") render();
  else location.hash = "kereses";
});
document.querySelector("#edition-stamp").textContent =
  (edition.sequence ?? 0) + ". kiadás · " + (edition.created_at?.slice(0, 10) || "keltezetlen mentés");
window.addEventListener("hashchange", render);
render();
