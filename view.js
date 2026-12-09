"use strict";

const edition = window.archiveEdition;
const records = edition.records;
const byId = new Map(records.map(row => [row.publication_id, row]));
const content = document.querySelector("#family-content");
const search = document.querySelector("#site-search");
const introduction = records.find(row => row.kind === "journal" && row.facts.section === "introduction");
const methodology = records.find(row => row.kind === "journal" && row.facts.section === "methodology");
const participation = records.find(row => row.kind === "journal" && row.facts.section === "participation");
const localParentLabels = location.protocol === "file:" ? edition.local_parent_labels : undefined;
const outline = pedigree.branchOutline(records, localParentLabels);
const participationLink = "#kozremukodes";
const nav = {
  eredmenyek: ["Eredmények", ["finding", "correction"]],
  naplo: ["Kutatási napló", ["journal"]],
  kerdesek: ["Nyitott kérdések", ["question"]],
  forrasok: ["Források", ["source"]],
  helyek: ["Helyek", ["place"]],
  dokumentumok: ["Dokumentumtár", ["image"]],
  archivum: ["Családi archívum", ["branch", "person", "life_event", "contribution"]],
};
if (introduction) {
  document.title = "KO_KO · Családtörténeti kutatás";
  document.querySelector(".family-mast .brand").textContent = "KO_KO";
  const places = document.querySelector(".family-mast nav a[href='#helyek']");
  places.href = "#modszertan";
  places.textContent = "Módszertan";
  document.querySelector(".family-mast nav a[href='#archivum']").textContent = "Családi ágak";
  nav.archivum[0] = "Családi ágak";
  delete nav.helyek;
  if (participation) {
    const link = document.createElement("a");
    link.href = participationLink;
    link.textContent = participation.title;
    document.querySelector(".family-mast nav").append(link);
  }
}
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
const card = (row, image = safePath(row.media?.thumb)) => familyCard(row, byId, image, hrefRecord,
  introduction ? "Külső forráshivatkozás" : undefined);
const routeRows = (route, kinds) => route === "kerdesek" ? open : records.filter(row =>
  kinds.includes(row.kind) && (route !== "naplo" || !row.facts.section));
const paragraphs = row => row.text.split(/\n\n/).map(text => "<p>" + esc(text) + "</p>").join("");
const linked = (row, kind) => records.filter(item => item.kind === kind &&
  item.references.some(ref => ref.publication_id === row.publication_id));

function participationPage(id, version) {
  const target = byId.get(id);
  const reference = target && String(target.version) === version
    ? "https://hampg.github.io/KO_KO/" + hrefRecord(target) : "";
  const formUrl = participation.facts.url;
  const hasForm = /^(https:\/\/docs\.google\.com\/forms\/d\/e\/[a-zA-Z0-9_-]+\/viewform|https:\/\/forms\.gle\/[a-zA-Z0-9]+)$/.test(formUrl || "");
  content.innerHTML = heading(participation.title) +
    '<section class="panel">' + paragraphs(participation) + '</section>' +
    (reference ? '<section class="panel"><h2>' + esc(target.title) + '</h2>' +
      '<label for="contribution-reference">Tételhivatkozás</label><input id="contribution-reference" readonly value="' +
      esc(reference) + '"><button class="quiet-button" type="button" id="copy-reference">Hivatkozás másolása</button>' +
      '<p class="subtext" role="status"></p></section>' : '') +
    (hasForm ? '<p><a href="' + esc(formUrl) + '" target="_blank" rel="noopener noreferrer">Privát Google-űrlap megnyitása</a></p>' :
      '<p>A privát űrlap még nincs beállítva. Addig az egyeztetett családi csatornán juttathatod el az anyagot a projekt gazdájához.</p>');
  content.querySelector("#copy-reference")?.addEventListener("click", async () => {
    const field = content.querySelector("#contribution-reference");
    const status = content.querySelector('[role="status"]');
    try {
      await navigator.clipboard.writeText(reference);
      status.textContent = "A hivatkozás a vágólapra került.";
    } catch {
      field.focus();
      field.select();
      status.textContent = "A kijelölt hivatkozás kézzel másolható.";
    }
  });
}

function render() {
  const [route, id, version] = location.hash.slice(1).split("/");
  for (const link of document.querySelectorAll(".family-mast nav a")) {
    if (link.hash.slice(1) === (route || "")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (route === "kozremukodes" && participation) {
    participationPage(id, version);
  } else if (route === "csaladfa") {
    const graph = outline || pedigree.releaseTree(byId);
    content.innerHTML = heading("Családfa") + (localParentLabels ?
      '<p class="subtext">Gazdai névelőnézet. A nevek internetes közlése még elbírálásra vár.</p>' : '') + (outline ?
      '<p>A rajz az anyai kiindulópont első két felmenői nemzedékét mutatja. A kijelölt helyek a GEDCOM-ból ismert szerkezetet jelölik. A teljes importált ágak méretét a <a href="#archivum">családi ágak</a> bejegyzései adják meg.</p>' : '') +
      (graph.roots.length ? '<div id="pedigree"></div>' : empty);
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
      card(row, image) +
      (image ? '<p><a href="' + esc(image) + '">' + kind + ' megnyitása</a></p>' : '') +
      (row.kind === "person" ? '<p><a href="#csaladfa/' + esc(id) + '">A családfán</a></p>' : '');
    if (participation && ["person", "source", "image", "finding", "question", "branch"].includes(row.kind)) {
      content.insertAdjacentHTML("beforeend", '<p><a href="' + esc(participationLink + "/" + id + "/" + version) +
        '">Közreműködés ehhez a tételhez</a></p>');
    }
    if (row.kind === "branch") {
      const questions = linked(row, "question").filter(pedigree.openQuestion);
      if (questions.length) content.insertAdjacentHTML("beforeend",
        '<section class="panel"><h2>Az ág nyitott kérdései</h2>' + items(questions) + '</section>');
    } else if (row.kind === "source" && introduction) {
      const findings = linked(row, "finding");
      if (findings.length) content.insertAdjacentHTML("beforeend",
        '<section class="panel"><h2>A forrásra hivatkozó megállapítások</h2>' + items(findings) + '</section>');
    }
  } else if (route === "kereses") {
    const query = normalized(search.value.trim());
    const matching = query ? records.filter(row => normalized([
      row.title, row.text, ...Object.values(row.facts),
      ...row.references.map(ref => byId.get(ref.publication_id)?.title),
    ].join(" ")).includes(query)) : [];
    content.innerHTML = heading("Keresés") + (!query ? '<p>Írj be nevet, helyet vagy kifejezést.</p>' :
      (matching.length ? items(matching) : '<p>Nincs találat.</p>'));
  } else if (route === "modszertan" && methodology) {
    content.innerHTML = heading(methodology.title) + '<section class="panel">' + paragraphs(methodology) + '</section>';
  } else if (Object.hasOwn(nav, route)) {
    const [label, kinds] = nav[route];
    const rows = routeRows(route, kinds);
    const originals = route === "dokumentumok" ? (edition.originals || []).filter(row => safePath(row.file)) : [];
    const links = row => '<p class="record-foot"><a href="' + esc(hrefRecord(row)) + '">Megnyitás</a></p>';
    content.innerHTML = heading(label) + (rows.length || originals.length ? rows.map(row =>
      '<div class="family-record">' + card(row) + links(row) + '</div>').join("") +
      originals.map(row => '<p><a href="' + esc(row.file) + '">' + esc(row.title) + '</a></p>').join("") :
      route === "dokumentumok" && introduction ? '<p>A kiadás a dokumentumokról bibliográfiai leírást és olvasati megjegyzést közöl. A <a href="#forrasok">forrásjegyzék</a> megadja az elérhető nyilvános mutatókat és az ellenőrzés módját.</p>' : empty);
  } else {
    const sections = Object.entries(nav).map(([route, [label, kinds]]) => {
      const rows = routeRows(route,kinds).slice(0, 4);
      return rows.length ? '<section class="panel"><h2><a href="#' + route + '">' + label + '</a></h2>' +
        items(rows) + '</section>' : '';
    });
    content.innerHTML = heading(introduction?.title || "Áttekintés") +
      (introduction ? '<section class="panel">' + paragraphs(introduction) + '</section>' : '') +
      '<section class="panel"><h2>Kutatási adatok</h2><p>' + progress.questions + ' nyitott kérdés · ' +
      progress.sources_total + ' ' + (introduction ? 'közölt forrástétel' : 'forrás') + ' · ' + progress.verified_sources +
      ' eredeti vagy oldalképes forrás' + (introduction ? ' · ' + records.filter(row => row.kind === "finding").length +
      ' közölt megállapítás · ' + records.filter(row => row.kind === "correction").length + ' helyesbítés' : '') + '</p></section>' +
      (participation ? '<section class="panel"><h2><a href="' + participationLink + '">' +
        esc(participation.title) + '</a></h2></section>' : '') +
      (records.length ? sections.join("") : empty);
  }
}
search.form.addEventListener("submit", event => {
  event.preventDefault();
  if (location.hash === "#kereses") render();
  else location.hash = "kereses";
});
document.querySelector("#edition-stamp").textContent =
  (introduction ? "Nulladik nap, v1 · " : "") + (edition.sequence ?? 0) + ". kiadás · " +
  (edition.created_at?.slice(0, 10) || "keltezetlen mentés");
window.addEventListener("hashchange", render);
render();
