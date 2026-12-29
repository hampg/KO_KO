"use strict";

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const recordKinds = {
  branch:"Családi ágak", person:"Személyek", relationship:"Rokonság", journal:"Kutatási napló",
  finding:"Eredmények", question:"Nyitott kérdések", source:"Források", image:"Dokumentumképek", document:"Dokumentumok",
  place:"Helyek", contribution:"Családi közlések", observation:"Megfigyelések", hypothesis:"Feltevések",
  correction:"Helyesbítések", life_event:"Életúti események", task:"További teendők",
};
const factLabels = {
  genealogy_database:"Családtörténeti adatbázis adata",
  local_history_webpage:"Helytörténeti írás", full_pdf_biographical_entry:"Életrajz a nyomtatott kötetben",
  printed_obituary_image_checked:"A gyászjelentés oldalán ellenőrizve", memorial_webpage:"Sírhely adatlapja",
  supported:"Forrásokkal alátámasztott", provisional:"Előzetes megállapítás", disputed:"Ellentmondó adatok",
  unresolved:"Még tisztázatlan", refuted:"Cáfolt feltevés", reported:"Családi közlésből ismert",
  facsimile:"Az eredeti oldal képén ellenőrizve", excerpt:"Keresőkivonatból ismert", ocr:"Gépi szövegfelismerésből", original:"Eredeti iratban ellenőrizve",
  catalogue:"Levéltári vagy könyvtári katalógus", pdf_text:"Dokumentumszöveg ellenőrizve", secondary_source:"Másodlagos életrajzi forrás",
  family_report:"Családi közlés", unverified:"Ellenőrzésre vár",
  researched_historical_person:"Kutatott történeti személyjelölt", speculative_open:"Vizsgálat alatt álló feltevés",
  executed:"Elvégzett munka", planned:"Tervezett munka", interpretation:"Értelmezés", correction:"Helyesbítés",
  parent_child:"Szülő és gyermek", partners:"Társak", siblings:"Testvérek", other:"Egyéb kapcsolat",
  verbatim:"Betűhű átirat", excerpt_transcription:"Részletátirat", paraphrase:"Tartalmi összefoglaló", translation:"Fordítás", observation:"Megfigyelés",
};
const hrefRecord = row => `#tetel/${encodeURIComponent(row.publication_id)}/${row.version}`;

function familyCard(row, byId, imageURL, makeLink = hrefRecord, linkLabel = "Eredeti forrás") {
  const f = row.facts;
  const summary = [historicalDate(f.date),f.locator,f.repository,factLabels[f.certainty],factLabels[f.verification],
    factLabels[f.episode],factLabels[f.relationship],factLabels[f.text_kind]].filter(Boolean);
  const safeUrl = f.url && /^https?:\/\//i.test(f.url) ? f.url : "";
  const related = row.references.map(ref => byId.get(ref.publication_id)).filter(Boolean);
  return `<article class="record publication-card${row.kind === "question" ? " historical-question" : ""}">
    <h2>${esc(row.title)}</h2>
    ${summary.length ? `<p class="subtext">${summary.map(esc).join(" · ")}</p>` : ""}
    ${imageURL ? `<img class="release-image" src="${esc(imageURL)}" alt="${esc(row.title)}" loading="lazy">` : ""}
    ${row.text ? `<p class="receipt-text">${esc(row.text).replace(/\n\n/g, '</p><p class="receipt-text">')}</p>` : ""}
    ${f.uncertainty ? `<p class="subtext">${esc(f.uncertainty)}</p>` : ""}
    ${f.information_gain ? `<p>${esc(f.information_gain)}</p>` : ""}
    ${safeUrl ? `<p><a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${esc(f.catalogue_label || (f.catalogue_only ? "Levéltári tájékoztató" : linkLabel))}</a></p>` : ""}
    ${f.prompt ? `<p>${esc(f.prompt)}</p>` : ""}
    ${related.length ? `<p class="links">${related.map(ref => `<a href="${esc(makeLink(ref))}">${esc(ref.title)}</a>`).join("")}</p>` : ""}
    ${row.rights_basis ? `<p class="subtext">${esc(row.rights_basis)}</p>` : ""}
    ${row.media?.basis ? `<p class="subtext">${esc(row.media.basis)}</p>` : ""}
  </article>`;
}
