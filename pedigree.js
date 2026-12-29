"use strict";

globalThis.pedigree = (() => {
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;",
  })[char]);
  const statusNames = {
    verified:"Eredeti forrással igazolt", reported:"Közölt, ellenőrzésre vár",
    hypothesis:"Feltételezett rokonság", disputed:"Vitatott", unknown:"Ismeretlen őshely",
  };
  const glyph = { verified:"●", reported:"◐", hypothesis:"◇", disputed:"×", unknown:"○" };
  const ordinal = new Intl.NumberFormat("hu");
  const edgeRole = {father:"Apa", mother:"Anya"};
  const maxDepth = 7;
  const generationNames = ["Kiindulópont","Szülők","Nagyszülők","Dédszülők","Ükszülők","Szépszülők","Ősszülők"];

  function generationLabel(generation) {
    return generationNames[generation] || `${generation}. generációs felmenők`;
  }

  function slots(graph, root, depth, branch = "") {
    if (!graph?.people[root]) return [];
    const edges = new Map();
    for (const edge of graph.parents) {
      if (!graph.people[edge.parent]) continue;
      const key = edge.child + "/" + edge.role;
      const ordered = edges.get(key) || new Map();
      const item = ordered.get(edge.parent);
      const weight = ["hypothesis","reported","verified","disputed"];
      if (!item || weight.indexOf(edge.status) > weight.indexOf(item.status)) ordered.set(edge.parent,edge);
      edges.set(key, ordered);
    }
    const scoped = graph.roots.includes(root) && Boolean(graph.branch_slots);
    const branchSlots = graph.branch_slots ?? {};
    const target = scoped && branch ? Number(Object.keys(branchSlots).find(key => branchSlots[key] === branch)) : 0;
    const result = [];
    function visit(index, parentSlot, generation, id, seen, inherited, options, role) {
      if (target && generation >= 2 && inherited !== branch && branchSlots[index] !== branch) return;
      if (target && generation < 2 && index > 1 && target >> (2-generation) !== index) return;
      const currentBranch = (scoped ? branchSlots[index] : graph.people[id]?.branch) || inherited;
      const status = options.length && !id ? "disputed" : options[0]?.status || "unknown";
      const slot = { index, generation, parentSlot, id, status, options, role, branch:currentBranch };
      result.push(slot);
      if (generation === depth) return;
      const ancestry = new Set(seen);
      if (id) ancestry.add(id);
      for (const [offset, role] of ["father","mother"].entries()) {
        const candidates = [...(edges.get(id + "/" + role)?.values() ?? [])];
        const candidate = candidates.length === 1 ? candidates[0] : null;
        const parent = candidate && !ancestry.has(candidate.parent) ? candidate.parent : null;
        visit(index*2 + offset, index, generation+1, parent, ancestry, currentBranch, candidates, role);
      }
    }
    visit(1,null,0,root,new Set(),"",[],"");
    if (!scoped && branch) {
      const path = new Set([1]);
      for (const row of result) if (row.branch === branch) {
        for (let key = row.index; key >= 1; key >>= 1) path.add(key);
      }
      return result.filter(row => path.has(row.index));
    }
    return result;
  }

  function displayedSlots(graph, root, branch = "") {
    const full = slots(graph,root,maxDepth,branch);
    const depth = Math.max(0,...full.filter(row => row.id || row.options.length).map(row => row.generation));
    return full.filter(row => row.generation <= depth);
  }

  function metrics(list, graph) {
    const ancestors = list.filter(row => row.generation > 0);
    const known = ancestors.filter(row => row.id && !graph.people[row.id]?.withheld &&
      !["hypothesis","disputed"].includes(row.status));
    const unique = new Set(known.map(row => row.id));
    const reached = Math.max(0,...known.map(row => row.generation));
    let full = 0;
    for (let g=1; g<=reached; g++) {
      const generation = ancestors.filter(row => row.generation === g);
      if (!generation.length || generation.some(row => !known.includes(row))) break;
      full = g;
    }
    const edges = new Map();
    for (const row of ancestors) {
      for (const option of row.options.filter(edge => !edge.layoutOnly)) {
        const key = [option.child,option.parent,option.role].join("/");
        const rank = row.status === "disputed" ? "disputed" : option.status;
        if (edges.get(key) !== "disputed") edges.set(key,rank);
      }
    }
    return {slots:ancestors.length, known:known.length, unique:unique.size, reached, full,
      depth:Math.max(0,...ancestors.map(row => row.generation)), links:edges.size,
      verified:[...edges.values()].filter(value => value === "verified").length,
      reported:[...edges.values()].filter(value => value === "reported").length,
      hypotheses:[...edges.values()].filter(value => value === "hypothesis").length,
      disputed:[...edges.values()].filter(value => value === "disputed").length,
      events:[...unique].reduce((total,id) => total + (graph.people[id]?.events ?? []).filter(event => event.status === "verified").length, 0)};
  }

  function openQuestion(row) {
    return ["open", "unresolved", "active"].includes(row.facts.question_status);
  }

  function recordStatus(row, latest) {
    if (row.facts.certainty === "disputed") return "disputed";
    if (row.facts.certainty === "reported" || row.facts.verification === "first_person_family_account") return "reported";
    const evidence = row.references.filter(ref => ["source","evidence","corroborating_source","supporting_source"].includes(ref.role))
      .map(ref => latest.get(ref.publication_id)).filter(Boolean);
    const original = evidence.some(item => ["source","observation","document"].includes(item.kind) &&
      ["facsimile","original"].includes(item.facts.verification));
    return ["supported","primary_source","documented","documented_by_common_parents","documented_by_parent_registers"].includes(row.facts.certainty) && original
      ? "verified" : "hypothesis";
  }

  function releaseTree(latest) {
    const records = [...latest.values()];
    const kindByPerson = new Map();
    for (const row of records) for (const ref of row.references) {
      if (ref.role !== "person") continue;
      const key = ref.publication_id;
      if (!kindByPerson.has(key)) kindByPerson.set(key,[]);
      kindByPerson.get(key).push(row);
    }
    const rows = records.filter(row => row.kind === "person");
    const people = Object.fromEntries(rows.map(row => {
      const links = kindByPerson.get(row.publication_id) || [];
      const refs = kind => [...row.references.map(ref => latest.get(ref.publication_id)),...links]
        .filter(other => other?.kind === kind);
      const distinct = kind => [...new Map(refs(kind).map(other => [other.publication_id,other])).values()];
      const url = other => "#tetel/" + encodeURIComponent(other.publication_id) + "/" + other.version;
      return [row.publication_id,{id:row.publication_id, name:row.title, description:row.text, withheld:row.facts.withheld,
        birthDate:row.facts.birth_date || row.facts.birth, fanNote:row.facts.fan_note, vgssPositions:row.facts.vgss_positions,
        names: row.facts.name_variant ? [row.facts.name_variant] : [], life: row.facts.date, url:url(row),
        places:distinct("place").map(place => place.title), events:distinct("life_event").filter(event => !event.facts.superseded_by).map(event => ({
          label:event.title,date:event.facts.date,detail:[event.text,event.facts.place_note].filter(Boolean).join(" · "),
          place:event.references.map(ref => latest.get(ref.publication_id)).find(item => item?.kind === "place")?.title,
          status:event.facts.place_status === "uncertain" || event.facts.certainty === "disputed" ? "disputed" :
            event.facts.certainty === "supported" && ["original","facsimile"].includes(event.facts.verification) ? "verified" : "reported",
          url:url(event),
        })), sources:distinct("source").map(source => ({label:source.title,url:url(source)})),
        questions:distinct("question").filter(openQuestion)
          .map(question => ({label:question.title,url:url(question)})),
        findings:distinct("finding").map(finding => ({statement:finding.title,url:url(finding)})),
      }];
    }));
    const parents = records.filter(row => row.kind === "relationship" && row.facts.relationship === "parent_child" &&
      row.facts.certainty !== "refuted").flatMap(row => {
      const child = row.references.find(ref => ref.role === "child")?.publication_id;
      const parent = row.references.find(ref => ["father","mother"].includes(ref.role));
      if (!people[child] || !people[parent?.publication_id] || child === parent.publication_id) return [];
      const cited = row.references.filter(ref => ["source","evidence"].includes(ref.role))
        .map(ref => latest.get(ref.publication_id)).filter(Boolean);
      const evidence = cited.some(item => ["source","observation"].includes(item.kind) &&
        ["facsimile","original"].includes(item.facts.verification));
      const status = row.facts.certainty === "disputed" ? "disputed" :
        ["supported","primary_source"].includes(row.facts.certainty) && evidence ? "verified" :
        row.facts.certainty === "reported" ? "reported" : "hypothesis";
      return [{id:row.publication_id,child,parent:parent.publication_id,role:parent.role,status,basis:row.facts.verification === "family_report" ? "imported" : undefined,url:urlFor(row)}];
    });
    const siblings = records.filter(row => row.kind === "relationship" &&
      ["siblings","half_siblings"].includes(row.facts.relationship) && row.facts.certainty !== "refuted").flatMap(row => {
      const members = [...new Set(row.references.filter(ref => people[ref.publication_id]).map(ref => ref.publication_id))];
      return members.length === 2 ? [{id:row.publication_id,members,half:row.facts.relationship === "half_siblings",
        status:recordStatus(row,latest),url:urlFor(row),text:row.text}] : [];
    });
    function urlFor(row) {
      return "#tetel/" + encodeURIComponent(row.publication_id) + "/" + row.version;
    }
    const ancestorIds = new Set(parents.map(row => row.parent));
    const roots = Object.keys(people).filter(id => !ancestorIds.has(id));
    const branches = Object.fromEntries(records.filter(row => row.kind === "branch" && rows.some(person =>
      person.references.some(ref => ref.role === "branch" && ref.publication_id === row.publication_id)))
      .map(row => [row.publication_id,row.title]));
    for (const row of rows) {
      const branch = row.references.find(ref => ref.role === "branch" && Object.hasOwn(branches,ref.publication_id));
      if (branch) people[row.publication_id].branch = branch.publication_id;
    }
    return {people,parents,siblings,roots:roots.length ? roots : Object.keys(people),branches,maternal:false};
  }

  function positionedTree(latest) {
    const named = new Map([...latest.values()].filter(row => row.kind === "person" && row.facts.pedigree_slot)
      .map(row => [row.facts.pedigree_slot,row.publication_id]));
    if (!named.size) return null;
    const graph = releaseTree(latest);
    const branchSlots = Object.fromEntries([...latest.values()]
      .filter(row => row.kind === "branch" && row.facts.branch_slot)
      .map(row => [row.facts.branch_slot,row.publication_id]));
    const reportedPositions = new Set([...latest.values()].filter(row => row.kind === "branch")
      .flatMap(row => row.facts.pedigree_positions || []));
    const all = new Map(named);
    for (const slot of [...named.keys(),...reportedPositions]) {
      for (let cursor = slot; cursor; cursor >>= 1) {
        if (all.has(cursor)) continue;
        const id = "withheld-" + cursor;
        all.set(cursor,id);
        graph.people[id] = {id, name:cursor === 1 ? "Kiindulópont" : "Név nélkül",
          diagram_name:cursor === 1 ? "Kiindulópont" : "", withheld:true};
      }
    }
    const placements = new Set(graph.parents.map(edge => edge.child + "/" + edge.parent + "/" + edge.role));
    for (const [slot,parent] of all) {
      if (slot === 1) continue;
      const childSlot = slot >> 1;
      const child = all.get(childSlot);
      const role = slot % 2 ? "mother" : "father";
      if (placements.has(child + "/" + parent + "/" + role)) continue;
      const reported = reportedPositions.has(slot) || (named.has(slot) && !named.has(childSlot));
      graph.parents.push({child,parent,role,status:reported ? "reported" : "unknown",
        basis:reported ? "imported" : undefined,layoutOnly:!reported});
    }
    const researchCandidates = [...latest.values()].filter(row => row.kind === "person" && row.facts.tree_candidate)
      .sort((a,b) => (b.facts.candidate_since || 0) - (a.facts.candidate_since || 0) ||
        a.title.localeCompare(b.title,"hu"))
      .map(row => row.publication_id);
    return {...graph, roots:[all.get(1)], positioned:true, branch_slots:branchSlots, research_candidates:researchCandidates,
      branches:Object.fromEntries(Object.values(branchSlots).map(id => [id,latest.get(id).title]))};
  }

  function branchOutline(rows, parentLabels = []) {
    const groups = new Map(rows.filter(row => row.kind === "branch" && row.facts.branch_slot)
      .map(row => [Number(row.facts.branch_slot),row]));
    if (groups.size !== 4) return null;
    const labels = ["Anyai kiindulópont",parentLabels[0] || "Apai oldal",parentLabels[1] || "Anyai oldal"];
    const people = {}, parents = [], branches = {}, branch_slots = {};
    for (let slot = 1; slot <= 7; slot++) {
      const id = String(slot);
      const group = groups.get(slot);
      people[id] = {id, name:group?.title || labels[slot - 1], description:group?.text,
        url:group ? "#tetel/" + group.publication_id + "/" + group.version : ""};
      if (group) {
        branches[id] = group.title;
        branch_slots[slot] = id;
      }
      if (slot > 1) parents.push({parent:id, child:String(slot >> 1),
        role:slot % 2 ? "mother" : "father", status:"reported", basis:"imported"});
    }
    return {people,parents,branches,branch_slots,roots:["1"],root_label:"Kiindulópont",outline:true};
  }

  function siblingLineage(graph, current) {
    const rows = [], queue = [], seen = new Set();
    for (const row of current.filter(item => item.id && !graph.people[item.id]?.withheld)) {
      const copy = {...row,derived:false};
      rows.push(copy);
      queue.push(copy);
      seen.add(row.id + "/" + row.generation);
    }
    while (queue.length) {
      const row = queue.shift();
      if (row.generation >= maxDepth) continue;
      const byRole = new Map();
      for (const edge of graph.parents.filter(item => !item.layoutOnly && item.child === row.id &&
        graph.people[item.parent] && !graph.people[item.parent].withheld)) {
        const candidates = byRole.get(edge.role) || [];
        candidates.push(edge);
        byRole.set(edge.role,candidates);
      }
      for (const candidates of byRole.values()) {
        if (candidates.length !== 1) continue;
        const edge = candidates[0], generation = row.generation + 1;
        if (seen.has(edge.parent + "/" + generation)) continue;
        const parent = {index:null,generation,parentSlot:null,id:edge.parent,status:edge.status,
          options:[edge],role:edge.role,branch:graph.people[edge.parent].branch || row.branch,derived:true};
        seen.add(edge.parent + "/" + generation);
        rows.push(parent);
        queue.push(parent);
      }
    }
    return rows.sort((a,b) => a.generation-b.generation || (a.index ?? Number.MAX_SAFE_INTEGER)-(b.index ?? Number.MAX_SAFE_INTEGER) ||
      graph.people[a.id].name.localeCompare(graph.people[b.id].name,"hu"));
  }

  function siblingsFor(graph, id) {
    if (!id || !graph.people[id]) return [];
    const realEdges = graph.parents.filter(edge => !edge.layoutOnly);
    const ownParents = realEdges.filter(edge => edge.child === id);
    const ownParentIds = new Set(ownParents.map(edge => edge.parent));
    const explicit = (graph.siblings || []).filter(relation => relation.members.includes(id));
    const ids = new Set(explicit.flatMap(relation => relation.members.filter(other => other !== id)));
    for (const edge of realEdges) if (edge.child !== id && ownParentIds.has(edge.parent)) ids.add(edge.child);
    const rank = {verified:0,reported:1,hypothesis:2,unknown:2,disputed:3};
    return [...ids].filter(other => graph.people[other] && !graph.people[other].withheld).map(other => {
      const otherParents = realEdges.filter(edge => edge.child === other);
      const shared = new Set([...ownParentIds].filter(parent => otherParents.some(edge => edge.parent === parent)));
      const direct = explicit.filter(relation => relation.members.includes(other));
      const half = direct.some(relation => relation.half);
      const edges = [...ownParents,...otherParents].filter(edge => shared.has(edge.parent));
      const statuses = [...edges.map(edge => edge.status),...direct.map(relation => relation.status)];
      const status = statuses.reduce((weakest,current) => (rank[current] ?? 2) > (rank[weakest] ?? 2) ? current : weakest,"verified");
      const sharedNames = [...shared].map(parent => graph.people[parent]?.name).filter(Boolean);
      const kind = half ? "Féltestvér" : direct.length || shared.size > 1 ? "Testvér" : "Testvérkapcsolat";
      let note = half ? "A közzétett kapcsolat kifejezetten féltestvérként jelöli." :
        shared.size === 1 ? "Egy ismert közös szülő alapján; a másik szülői kapcsolat nem nyilvános, ezért a teljes vagy féltestvéri viszony itt nem eldöntött." :
        shared.size > 1 ? (status === "reported" ? "A családi közlés két közös szülőt nevez meg." : "Két ismert közös szülő alapján.") :
        "Külön közzétett testvérkapcsolat; közös szülői él nem szerepel a nyilvános fában.";
      if (sharedNames.length) note += " Közös szülő" + (sharedNames.length > 1 ? "k" : "") + ": " + sharedNames.join(", ") + ".";
      return {id:other,status:status === "unknown" ? "hypothesis" : status,kind,note,
        url:direct[0]?.url || edges[0]?.url || ""};
    }).sort((a,b) => {
      const first = graph.people[a.id], second = graph.people[b.id];
      return (first.birthDate || "9999").localeCompare(second.birthDate || "9999") || first.name.localeCompare(second.name,"hu");
    });
  }

  function siblingList(graph, ancestor, items) {
    return `<ul class="ped-sibling-list">${items.map(item => `<li>
      <button type="button" data-sibling-person="${escape(item.id)}" data-sibling-ancestor="${escape(ancestor.id)}" data-sibling-generation="${ancestor.generation ?? ""}">
        <span>${escape(graph.people[item.id].name)}</span>
        <small class="is-${item.status}">${glyph[item.status]} ${escape(item.kind)} · ${escape(statusNames[item.status])}</small>
      </button><p>${escape(item.note)}</p></li>`).join("")}</ul>`;
  }

  function siblingDetails(graph, ancestor, profiles = false) {
    const items = siblingsFor(graph,ancestor.id);
    if (!items.length) return "";
    const list = profiles ? `<ul class="ped-sibling-list">${items.map(item => {
      const person = graph.people[item.id];
      return `<li><a href="${escape(person.url)}">${escape(person.name)}</a>
        <small class="is-${item.status}">${glyph[item.status]} ${escape(statusNames[item.status])}</small></li>`;
    }).join("")}</ul>` : siblingList(graph,ancestor,items);
    return `<section class="ped-sibling-card"><h3>Testvérek <span>${items.length}</span></h3>${list}</section>`;
  }

  function label(graph, row) {
    const title = row.id ? graph.people[row.id].name : row.options.length > 1 ? "Versengő jelöltek" : "Ismeretlen őshely";
    return [title, generationLabel(row.generation), row.generation && statusNames[row.status], row.role && edgeRole[row.role], graph.branches[row.branch]]
      .filter(Boolean).join(" · ");
  }

  function place(generation, index, gap = 0) {
    const offset = index - 2**generation;
    return (offset + gap) * (180 / 2**generation) - 180;
  }

  function polar(radius, angle) {
    const radians = angle * Math.PI / 180;
    return [500+radius*Math.cos(radians), 478+radius*Math.sin(radians)];
  }

  function sector(inner, outer, begin, end) {
    const a = polar(outer,begin), b = polar(outer,end), c = polar(inner,end), d = polar(inner,begin);
    return `M${a} A${outer},${outer} 0 ${end-begin>180 ? 1:0} 1 ${b} L${c} A${inner},${inner} 0 0 0 ${d} Z`;
  }

  function titleFor(graph,row) {
    return row.id && (!graph.people[row.id].withheld || row.index === 1) ? (!row.generation && graph.roots.includes(row.id) && graph.root_label || graph.people[row.id].diagram_name || graph.people[row.id].name)
      : row.options.length > 1 ? "Jelöltek" : "";
  }

  function branchTone(graph, branch) {
    return graph.branch_slots ? Object.values(graph.branch_slots).indexOf(branch) : -1;
  }

  function svgLink(graph,row,content) {
    const withheld = row.generation > 0 && row.id && graph.people[row.id]?.withheld ? " is-withheld" : "";
    return `<a tabindex="${row.index === 1 ? 0 : -1}" href="#oshely" data-slot="${row.index}" class="ped-slot is-${row.generation ? row.status : "root"}${withheld}" data-branch="${escape(row.branch)}" data-branch-tone="${branchTone(graph,row.branch)}" aria-label="${escape(label(graph,row))}">${content}</a>`;
  }

  function splitName(name) {
    const words = name.split(" ");
    let best = [name];
    for (let i = 1; i < words.length; i++) {
      const pair = [words.slice(0,i).join(" "), words.slice(i).join(" ")];
      if (Math.max(...pair.map(text => text.length)) < Math.max(...best.map(text => text.length))) best = pair;
    }
    return best;
  }

  function svgLines(lines) {
    return `<text>${lines.map((line,index) => `<tspan x="0" y="${(index - (lines.length - 1)/2)*1.12}em">${escape(line)}</tspan>`).join("")}</text>`;
  }

  function fan(graph,list,depth) {
    const spacing = 400 / (Math.max(1,depth) + 2.8);
    const firstRing = spacing * 2.2;
    const shapes = list.map(row => {
      if (!row.generation) return svgLink(graph,row,`<rect x="425" y="456" width="150" height="35" rx="3"/>
        <text class="fan-root" x="500" y="474">${escape(titleFor(graph,row))}</text>`);
      const begin = place(row.generation,row.index), end = begin + 180/2**row.generation;
      const gap = Math.min(.17,(end-begin)*.1);
      const start = begin + gap, stop = end - gap;
      const inner = 55 + (row.generation > 1 ? firstRing + (row.generation-2)*spacing : 0);
      const outer = inner + (row.generation === 1 ? firstRing : spacing) - 2;
      const angle = (start+stop)/2;
      const [x,y] = polar((inner+outer)/2,angle);
      const rotation = row.generation === 1 ? 0 : angle+90;
      const rotations = row.generation >= 3 ? [angle+90,90,angle] : [rotation];
      const name = fanLabelName(graph,row);
      const split = row.generation === 1 ? splitName(name) : [name];
      return svgLink(graph,row,`<path d="${sector(inner,outer,start,stop)}"/>
        ${name ? `<g class="fan-label" visibility="hidden" data-generation="${row.generation}" data-bounds="${[inner,outer,start,stop].join(",")}" data-translation="translate(${x} ${y})" data-rotations="${rotations.join(",")}" transform="translate(${x} ${y}) rotate(${rotation})">
          ${svgLines([name])}${row.generation === 1 && split.length > 1 ? svgLines(split) : ""}</g>` : ""}`);
    });
    return `<svg class="ped-svg" viewBox="36 12 928 490" aria-label="Legyezőcsaládfa">
      <defs><pattern id="ped-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V7"/></pattern></defs>
      ${shapes.slice(1).join("")}${shapes[0] ?? ""}
    </svg>`;
  }

  function labelFits(box, matrix, [inner,outer,start,stop], margin = 2) {
    const corners = [[box.x-margin,box.y-margin],[box.x+box.width+margin,box.y-margin],
      [box.x+box.width+margin,box.y+box.height+margin],[box.x-margin,box.y+box.height+margin]]
      .map(([x,y]) => new DOMPoint(x,y).matrixTransform(matrix))
      .map(point => [point.x-500, point.y-478]);
    return corners.every(([x,y], index) => {
      const phi = Math.atan2(y,x)*180/Math.PI;
      const [u,v] = corners[(index+1)%4];
      const dx = u-x, dy = v-y;
      const t = Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy)));
      return phi >= start && phi <= stop && Math.hypot(x,y) <= outer && Math.hypot(x+t*dx,y+t*dy) >= inner;
    });
  }

  function fanLabelName(graph,row) {
    const name = titleFor(graph,row).trim();
    if (!name) return "";
    const words = name.split(/\s+/);
    if (row.generation === 1) return "";
    return words[0];
  }

  function fitFanLabels(svg, baseScale, zoom) {
    if (!baseScale) return;
    const root = svg.querySelector(".fan-root");
    if (root) {
      root.style.fontSize = (12/baseScale) + "px";
      const plate = root.previousElementSibling;
      const width = root.getBBox().width + 16;
      plate.setAttribute("x",500-width/2);
      plate.setAttribute("width",width);
    }
    for (const group of svg.querySelectorAll(".fan-label")) {
      const bounds = group.dataset.bounds.split(",").map(Number);
      const first = group.dataset.generation === "1";
      const rotations = group.dataset.rotations.split(",").map(Number);
      const translation = group.dataset.translation;
      for (const text of group.children) text.setAttribute("visibility","hidden");
      group.setAttribute("visibility","hidden");
      const sizes = zoom > 1 ? [11,10,10/zoom] : [11,10];
      for (const size of sizes) {
        group.style.fontSize = (size/baseScale) + "px";
        let placed = false;
        for (const text of group.children) {
          const box = text.getBBox();
          const attempts = first ? [.5,.58,.64,.42].map(fraction => ({fraction,rotation:0})) : rotations.map(rotation => ({fraction:.5,rotation}));
          for (const {fraction,rotation} of attempts) {
            let position = translation;
            if (first) {
              const [inner,outer,start,stop] = bounds;
              const [x,y] = polar(inner + (outer-inner)*fraction,(start+stop)/2);
              position = `translate(${x} ${y})`;
            }
            group.setAttribute("transform",`${position} rotate(${rotation})`);
            const margin = size < 10 ? 1/zoom : 2;
            if (!labelFits(box,group.transform.baseVal.consolidate().matrix,bounds,margin)) continue;
            text.removeAttribute("visibility");
            group.removeAttribute("visibility");
            placed = true;
            break;
          }
          if (placed) break;
        }
        if (placed) break;
      }
    }
  }

  function vertical(graph,list,depth) {
    list = list.filter(row => row.id || row.options.length);
    const bySlot = new Map(list.map(row => [row.index,row]));
    const leaves = list.filter(row => ![row.index*2,row.index*2+1].some(index => bySlot.has(index)))
      .sort((a,b) => a.index/2**a.generation-b.index/2**b.generation);
    const leaf = new Map(leaves.map((row,i) => [row.index,61+i*122]));
    const positions = new Map();
    for (const row of [...list].reverse()) {
      const children = [row.index*2,row.index*2+1].map(index => positions.get(index)?.x).filter(x => x != null);
      const x = children.length ? children.reduce((a,b) => a+b,0)/children.length : leaf.get(row.index) ?? 61;
      positions.set(row.index,{x,y:(depth-row.generation)*55+23});
    }
    const width = Math.max(122,leaves.length*122);
    const lines = list.filter(row => row.parentSlot && bySlot.has(row.parentSlot)).map(row => {
      const here = positions.get(row.index), below = positions.get(row.parentSlot), join = (here.y+below.y)/2;
      return `<path class="ped-edge is-${row.status}" d="M${here.x} ${here.y+17} V${join} H${below.x} V${below.y-17}"/>`;
    }).join("");
    const nodes = list.map(row => {
      const {x,y} = positions.get(row.index);
      const name = titleFor(graph,row);
      const lines = name.length > 24 ? splitName(name).flatMap(part => part.length > 14 ? splitName(part) : [part]).reduce(
        (rows, part, index) => index < 3 ? [...rows,part] : [...rows.slice(0,2),rows[2]+" "+part],[])
        : name.length > (graph.positioned || graph.outline && row.generation === 1 ? 13 : 17) ? splitName(name) : [name];
      const label = lines.map((line,i) => `<tspan x="${x}" dy="${i ? 10.5 : 0}">${escape(line)}</tspan>`).join("");
      return svgLink(graph,row,`<rect x="${x-57}" y="${y-17}" width="114" height="34" rx="3"/>
        ${row.generation ? `<text x="${x-50}" y="${y}" class="status-glyph">${glyph[row.status]}</text>` : ""}
        <text class="vertical-name" x="${x}" y="${y-(lines.length-1)*5.25}">${label}</text>`);
    }).join("");
    return `<svg class="ped-svg ped-vertical" width="${width}" height="${depth*55+46}" viewBox="0 0 ${width} ${depth*55+46}" aria-label="Vertikális családfa">${lines}${nodes}</svg>`;
  }

  function details(graph,person,slot,refs,{showTitle = true} = {}) {
    const render = (label,url) => url ? `<a href="${escape(url)}">${escape(label)}</a>` : escape(label);
    const boxes = (title,items) => items.length ? `<section><h3>${title}</h3><ul>${items.map(item => `<li>${item}</li>`).join("")}</ul></section>` : "";
    let body = slot?.generation ? `<p class="subtext">${glyph[slot.status]} ${statusNames[slot.status]} · ${generationLabel(slot.generation)}</p>` : "";
    if (!person) {
      return `<h2 tabindex="-1">${slot.options.length > 1 ? "Versengő jelöltek" : "Ismeretlen őshely"}</h2>${body}
        ${boxes("Jelöltek",slot.options.map(edge => render(graph.people[edge.parent].name,refs.person(edge.parent)) || ""))}
        ${slot.options.length ? "" : '<p>Ehhez az őshelyhez nincs megjeleníthető adat.</p>'}`;
    }
    const relations = graph.parents.filter(edge => !edge.layoutOnly && [edge.child,edge.parent].includes(person.id)).map(edge => {
      const parent = edge.parent === person.id;
      const other = graph.people[parent ? edge.child : edge.parent];
      return other ? `${parent ? "Gyermek" : edgeRole[edge.role]} · ${render(other.name,refs.person(other.id))}
        <small>${render(statusNames[edge.status],edge.url)}</small>` : "";
    }).filter(Boolean);
    body += person.life_dates?.length ? `<p>${person.life_dates.map(item => escape(item.label + " · " + historicalDate(item.date))).join(" · ")}</p>` : "";
    body += person.life ? `<p>${escape(historicalDate(person.life))}</p>` : "";
    body += person.description ? `<p>${escape(person.description)}</p>` : "";
    if (slot && person.vgssPositions) body += `<p class="subtext">KO_KO őshely · ${person.vgssPositions.join(", ")}</p>`;
    body += person.names?.length ? `<p class="subtext">${person.names.map(escape).join(" · ")}</p>` : "";
    body += boxes("Rokonság",relations);
    body += boxes("Életút",(person.events || []).map(event => [
      render(event.label,event.url), escape(historicalDate(event.date)), escape(event.place), escape(event.detail),
      event.status === "reported" ? '<small>Közölt adat</small>' : "",
    ].filter(Boolean).join(" · ")));
    body += boxes("Helyek",(person.places || []).map(escape));
    body += boxes("Források és dokumentumok",(person.sources || []).map(source =>
      `${render(source.doc ? "Olvasás · "+source.label : source.label,source.url || (source.doc && refs.document?.(source.doc,person.id)) || (source.id && refs.source?.(source.id)))}${source.locator ? ' · '+escape(source.locator) : ""}`));
    body += boxes("Nyitott kérdések",(person.questions || []).map(item =>
      render(item.label,item.url || refs.question?.(item.id))));
    body += boxes("Eredmények",(person.findings || []).map(item =>
      `${render(item.statement,item.url)}${{provisional:" <small>Előzetes megállapítás</small>",disputed:" <small>Vitatott</small>",refuted:" <small>Cáfolt</small>"}[item.status] || ""}`));
    return `${showTitle ? `<h2 tabindex="-1">${escape(person.name)}</h2>` : ""}${body}
      <div class="links">${person.url || (slot && refs.profile) ? render("Adatlap és hivatkozások",person.url || refs.profile(person.id)) : ""}
        ${refs.contribute?.(person.id) ? render("Írj erről a személyről",refs.contribute(person.id)) : ""}</div>`;
  }

  function progress(m, other = {}) {
    const rows = [
      ["Ismert őshelyek",m.known,m.slots,"A kiválasztott fa kijelölt őshelyei."],
      ["Egyedi felmenők",m.unique,null,"Ugyanaz a személy egyszer számít."],
      ["Generációs mélység",m.reached,m.depth,`Teljesen kitöltött az első ${m.full} generáció.`],
      ["Igazolt kapcsolatok",m.verified,m.links,"Eredeti irat vagy ellenőrzött oldalkép alapján."],
      ...(m.hypotheses ? [["Feltételezett kapcsolatok",m.hypotheses,m.links,"A legyezőn rombusz jelöli a még vizsgált rokoni kapcsolatokat."]] : []),
      ["Ellenőrzésre váró kapcsolatok",m.reported,m.links,"Közölt vagy importált kapcsolatok."],
      ["Nyitott kérdések",other.questions,other.questions_total,"A megjeleníthető kérdésjegyzékben."],
      ["Dokumentált életúti események",m.events,null,"Ellenőrzött események az egyedi felmenők körében."],
      ["Ellenőrzött források",other.verified_sources,other.sources_total,"Egyedi forrástételek a megjeleníthető forrásjegyzékben."],
    ];
    return `<dl class="progress-grid">${rows.map(([name,value,total,note]) => `<div><dt>${escape(name)}</dt>
       <dd>${value == null ? "—" : ordinal.format(value)}${total == null ? "" : `<small> / ${ordinal.format(total)}</small>`}</dd>
       ${total > 0 ? `<meter value="${value}" min="0" max="${total}" aria-label="${escape(name)}"></meter>` : ""}
       <dd class="subtext">${escape(note)}</dd></div>`).join("")}</dl>`;
  }

  function mount(node,graph,refs,initial = {}, other = {}) {
    if (!node || !graph?.roots.length) return;
    const visibleRoot = !graph.root_label && initial.person && graph.roots.find(id =>
      slots(graph,id,maxDepth).some(row => row.id === initial.person));
    const original = visibleRoot || graph.roots[0];
    let root = initial.subtree && graph.people[initial.subtree] ? initial.subtree : original;
    let depth = 0;
    let branch = graph.branches[initial.branch] ? initial.branch : "";
    let view = initial.view === "vertical" ? "vertical" : "fan";
    let active = 1, zoom = 1, drag, pointerMoved, showSiblings = false;
    const navPeople = (id,ref) => {
      const match = current.find(row => row.id === id && row.index !== active) || current.find(row => row.id === id);
      return match ? `#oshely-${match.index}` : refs.person(id,ref);
    };
    node.innerHTML = `<div class="ped-toolbar">
      <div role="group" class="ped-switch" aria-label="Családfanézet"><button type="button" class="quiet-button" data-tree-view="fan">Legyező</button><button type="button" class="quiet-button" data-tree-view="vertical">Vertikális fa</button></div>
      ${Object.keys(graph.branches).length ? `<label>Családi ág <select data-branch><option value="">Minden ág</option>${
        Object.entries(graph.branches).map(([id,name]) => `<option value="${escape(id)}">${escape(name)}</option>`).join("")}</select></label>` : ""}
      <button type="button" class="quiet-button ped-sibling-toggle" data-siblings aria-pressed="false" hidden>Testvérek megjelenítése</button>
    </div><div class="ped-layout"><div>
      <div class="ped-tools"><div class="zoom-actions" aria-label="Családfa nagyítása" role="group">
        <button class="quiet-button" type="button" data-scale="-1" aria-label="Kicsinyítés">−</button><output aria-live="polite">100%</output><button class="quiet-button" type="button" data-scale="1" aria-label="Nagyítás">+</button>
        <button class="quiet-button" type="button" data-scale="reset">Alaphelyzet</button></div>
        <button class="quiet-button" type="button" data-inspect hidden>${graph.outline ? "Ág adatai" : "Adatlap"}</button>
        <button class="quiet-button" type="button" data-return hidden>Vissza a teljes fához</button>
      </div>
      ${Object.keys(graph.branches).length ? `<ul class="ped-branches" aria-label="Családi ágak">${Object.entries(graph.branches).map(([id,name]) =>
        `<li data-branch="${escape(id)}" data-branch-tone="${branchTone(graph,id)}"><span aria-hidden="true"></span>${escape(name)}</li>`).join("")}</ul>` : ""}
      <div class="ped-hypotheses" hidden></div>
      <div class="ped-scroll" tabindex="0" role="region" aria-label="Családfa. A nyílbillentyűkkel mozgatható."><div class="ped-geometry"></div></div>
      <section class="ped-siblings" aria-label="Testvérek generációnként" hidden></section>
      ${graph.research_candidates?.length ? `<details class="ped-candidates"><summary><span>${graph.research_candidates.length}</span> lehetséges rokon</summary><p>Még vizsgáljuk, hogyan kapcsolódhatnak a családhoz. Válassz egy nevet, és nézd meg, mit tudunk róla.</p><div></div></details>` : ""}
      <p class="ped-number-guide"><a href="#tetel/pub-6ae7521911afcedd356c35b5ac085734/2">Mit jelent az őshelyszám?</a></p>
      <details class="ped-text"${graph.positioned ? " open" : ""}><summary>Felmenők generációnként</summary><div></div></details>
      </div><div><aside class="ped-person" aria-label="${graph.outline ? "A kijelölt hely" : "Személyi adatlap"}"></aside>
      <section class="ped-legend"><h3>Mit jelentenek a jelek?</h3>
        <ul class="ped-key" aria-label="Jelmagyarázat">${Object.entries(statusNames).map(([id,name]) =>
          `<li class="is-${id}"><span aria-hidden="true">${glyph[id]}</span> ${name}</li>`).join("")}</ul>
      </section></div></div>
      ${graph.outline ? "" : '<section class="panel ped-progress"><h2>Kutatási adatok</h2><div></div></section>'}`;
    const q = selector => node.querySelector(selector);
    const scroller = q(".ped-scroll"), canvas = q(".ped-geometry"), person = q(".ped-person");
    const branchSelect = q("[data-branch]");
    const card = document.createElement("div");
    card.className = "ped-tooltip";
    card.id = "ped-tooltip";
    card.role = "tooltip";
    card.hidden = true;
    node.append(card);
    let current = [], siblingLineageRows = [], cardTarget, touched;

    function closeCard() {
      card.hidden = true;
      cardTarget?.removeAttribute("aria-describedby");
      cardTarget = null;
    }

    function showCard(target, point) {
      const row = current.find(slot => slot.index === Number(target.dataset.slot));
      if (!row) return;
      closeCard();
      const entry = graph.people[row.id];
      const name = entry?.name || (row.options.length > 1 ? "Versengő jelöltek" : "Ismeretlen őshely");
      const dates = entry?.life_dates?.map(item => item.label + " " + historicalDate(item.date)) ?? [];
      if (entry?.life) dates.push(historicalDate(entry.life));
      const evidenceLabel = row.options.length === 1 && row.options[0].basis === "imported"
        && row.status === "reported" ? "Importált kapcsolat" : statusNames[row.status];
      const lines = [...dates,generationLabel(row.generation), graph.branches[row.branch],
        row.generation ? evidenceLabel : "", !entry ? row.index + ". őshely" : ""].filter(Boolean);
      card.innerHTML = `<b>${escape(name)}</b><span>${lines.map(escape).join(" · ")}</span>`;
      card.hidden = false;
      cardTarget = target;
      target.setAttribute("aria-describedby",card.id);
      const rect = target.querySelector("path, rect")?.getBoundingClientRect() ?? target.getBoundingClientRect();
      const x = point?.clientX ?? rect.left + rect.width/2;
      const y = point?.clientY ?? rect.top + rect.height/2;
      const width = card.offsetWidth, height = card.offsetHeight;
      card.style.left = Math.round(Math.max(8,Math.min(innerWidth-width-8,x+12))) + "px";
      card.style.top = Math.round(Math.max(8,Math.min(innerHeight-height-8,y+14+height > innerHeight ? y-height-10 : y+14))) + "px";
    }

    function relativeBody(slot) {
      const self = graph.people[slot.id];
      if (graph.outline) {
        person.innerHTML = `<h2 tabindex="-1">${escape(self.name)}</h2>` +
          (self.description ? `<p>${escape(self.description)}</p><p><a href="${escape(self.url)}">Az ág bejegyzése</a></p>` : "");
        return;
      }
      person.innerHTML = details(graph,self,slot,{...refs,person:navPeople}) +
        (self && view === "vertical" && showSiblings ? siblingDetails(graph,slot) : "") +
        (self && !self.withheld && slot.generation && slot.index != null ? '<p><button class="quiet-button" type="button" data-branch-in>Ennek a személynek az ősei</button></p>' : "");
    }

    function setActive(index) {
      const slot = current.find(row => row.index === Number(index));
      if (!slot) return;
      active = slot.index;
      for (const element of canvas.querySelectorAll("[data-slot]")) element.classList.toggle("is-selected",Number(element.dataset.slot) === active);
      relativeBody(slot);
      q("[data-inspect]").hidden = active === 1;
    }

    function siblingContext(button) {
      const id = button.dataset.siblingAncestor;
      const generation = button.dataset.siblingGeneration === "" ? null : Number(button.dataset.siblingGeneration);
      return siblingLineageRows.find(row => row.id === id && row.generation === generation) || {id,generation,index:null,derived:true};
    }

    function showSibling(button) {
      const ancestor = siblingContext(button), entry = graph.people[button.dataset.siblingPerson];
      if (!entry || !ancestor.id) return;
      const relation = siblingsFor(graph,ancestor.id).find(item => item.id === entry.id);
      closeCard();
      person.innerHTML = `<p class="subtext">Oldalági rokon${ancestor.generation != null ? " · "+escape(generationLabel(ancestor.generation)) : ""}${relation ? " · "+glyph[relation.status]+" "+escape(relation.kind) : ""}</p>
        <p><button type="button" class="quiet-button" data-sibling-back data-sibling-ancestor="${escape(ancestor.id)}" data-sibling-generation="${ancestor.generation ?? ""}">Vissza: ${escape(graph.people[ancestor.id].name)}</button></p>` +
        details(graph,entry,null,refs);
      person.querySelector("h2").focus();
    }

    function zoomLimit() {
      if (view !== "fan") return 3;
      return Math.max(3, Math.min(8, Math.ceil(2600 / scroller.clientWidth)));
    }

    function scaleBy(next,center = true) {
      const oldWidth = canvas.offsetWidth;
      const oldHeight = canvas.offsetHeight;
      const x = scroller.scrollLeft+scroller.clientWidth/2;
      const y = scroller.scrollTop+scroller.clientHeight/2;
      zoom = Math.min(zoomLimit(), next);
      const svg = canvas.querySelector("svg");
      if (!svg) return;
      const natural = Number(svg.getAttribute("width"));
      const size = view === "fan" ? scroller.clientWidth : Math.min(natural, Math.max(scroller.clientWidth, natural*.74));
      canvas.style.width = (size*zoom) + "px";
      svg.style.width = "100%";
      svg.style.height = "auto";
      if (view === "fan") fitFanLabels(svg,size/svg.viewBox.baseVal.width,zoom);
      if (view === "vertical") {
        const names = svg.querySelectorAll(".vertical-name");
        for (const name of names) {
          const box = name.getBBox();
          const safeWidth = name.closest(".ped-slot").classList.contains("is-root") ? 106 : 91;
          name.setAttribute("visibility", box.width > safeWidth ? "hidden" : "visible");
        }
      }
      if (center && oldWidth && oldHeight) {
        scroller.scrollTo(x * canvas.offsetWidth / oldWidth - scroller.clientWidth/2,
          y * canvas.offsetHeight / oldHeight - scroller.clientHeight/2);
      }
      q("output").value = Math.round(zoom*100) + "%";
      q('[data-scale="-1"]').disabled = zoom <= .5;
      q('[data-scale="1"]').disabled = zoom >= zoomLimit();
    }

    function refreshSiblings() {
      const panel = q(".ped-siblings"), toggle = q("[data-siblings]");
      toggle.hidden = view !== "vertical";
      toggle.setAttribute("aria-pressed",String(showSiblings));
      panel.hidden = view !== "vertical" || !showSiblings;
      if (panel.hidden) { panel.innerHTML = ""; return; }
      siblingLineageRows = siblingLineage(graph,current);
      const generations = [...new Set(siblingLineageRows.map(row => row.generation))];
      panel.innerHTML = `<h2>Testvérek generációnként</h2>
        <p>A listák a közzétett testvér- és szülő–gyermek kapcsolatokat mutatják. A kutatott felmenőjelöltek nem kapnak új őshelyszámot; a testvérek oldalági rokonként, saját adatlapukon nyílnak meg.</p>` +
        generations.map(generation => {
          const rows = siblingLineageRows.filter(row => row.generation === generation).map(row => ({row,items:siblingsFor(graph,row.id)}));
          const withSiblings = rows.filter(item => item.items.length);
          return `<section><h3>${escape(generationLabel(generation))}</h3>${withSiblings.length ? withSiblings.map(({row,items}) => {
            const place = row.derived ? "Kutatott felmenőjelölt · nincs külön őshelyszám" : row.index ? `${row.index}. őshely` : "";
            const status = row.generation ? `${glyph[row.status]} ${statusNames[row.status]}` : "";
            return `<details class="ped-sibling-group"><summary><span>${escape(graph.people[row.id].name)}</span>
              <small>${escape([place,status].filter(Boolean).join(" · "))} · ${items.length} testvér</small></summary>${siblingList(graph,row,items)}</details>`;
          }).join("") : "<p>Ebben a generációban a nyilvános kapcsolatok nem neveznek meg testvért.</p>"}</section>`;
        }).join("");
    }

    function refreshCandidates() {
      const panel = q(".ped-candidates");
      if (!panel) return;
      const candidates = graph.research_candidates.filter(id => graph.people[id] && (!branch || graph.people[id].branch === branch));
      panel.querySelector("summary span").textContent = candidates.length;
      panel.querySelector("div").innerHTML = candidates.length ? candidates.map(id => {
        const entry = graph.people[id];
        return `<button type="button" class="ped-candidate" data-candidate="${escape(id)}"><span aria-hidden="true">◇</span> ${escape(entry.name)}<small>${escape(graph.branches[entry.branch] || "Családtörténeti jelölt")}</small></button>`;
      }).join("") : "<p>Nincs új jelölt a kiválasztott családi ágon.</p>";
    }

    function refresh(id = 1) {
      closeCard();
      touched = null;
      const isOriginal = graph.roots.includes(root);
      if (!isOriginal) branch = "";
      if (branchSelect) { branchSelect.value = branch; branchSelect.disabled = !isOriginal; }
      q("[data-return]").hidden = isOriginal;
      for (const button of node.querySelectorAll("[data-tree-view]")) button.setAttribute("aria-pressed", button.dataset.treeView === view);
      current = displayedSlots(graph,root,branch);
      depth = Math.max(0,...current.map(row => row.generation));
      canvas.innerHTML = view === "fan" ? fan(graph,current,depth) : vertical(graph,current,depth);
      scroller.dataset.mode = view;
      const listed = graph.positioned ? current.filter(row => row.id && !graph.people[row.id]?.withheld) : current;
      q(".ped-text div").innerHTML = [...new Set(listed.map(row => row.generation))].map(g => {
        const subset = listed.filter(row => row.generation === g);
        return `<section><h3>${escape(generationLabel(g))}</h3><ul>${subset.map(row =>
          `<li><button type="button" class="ped-text-link" data-slot="${row.index}">${row.generation ? row.index+" · " : ""}${escape(g ? label(graph,row) : titleFor(graph,row))}</button></li>`).join("")}</ul></section>`;
      }).join("");
      if (!graph.outline) q(".ped-progress > div").innerHTML = progress(metrics(current,graph),other);
      refreshSiblings();
      refreshCandidates();
      const legend = q(".ped-branches");
      if (legend) legend.hidden = !current.some(row => row.branch);
      const candidates = current.filter(row => row.id && row.status === "hypothesis");
      const leads = (graph.research_candidates || []).map(id => graph.people[id])
        .filter(entry => entry?.fanNote && (isOriginal || entry.branch === graph.people[root].branch) &&
          (!branch || entry.branch === branch));
      const candidateLinks = q(".ped-hypotheses");
      candidateLinks.hidden = (!candidates.length && !leads.length) || view !== "fan";
      const names = candidates.map(row =>
        `<button class="ped-text-link" data-slot="${row.index}" aria-label="${escape(label(graph,row))}">◇ ${row.index}. ${escape(titleFor(graph,row))}</button>`).join("");
      const research = leads.map(entry =>
        `<button type="button" class="ped-text-link" data-candidate="${escape(entry.id)}">${escape(entry.name)} · ${escape(entry.fanNote)}</button>`).join("");
      candidateLinks.innerHTML = (names ? '<strong>Felmenőjelöltek</strong>' + names : '') +
        (research ? '<strong>Kapcsolódó személyek · nyitott azonosítás</strong>' + research : '');
      setActive(current.some(row => row.index === Number(id)) ? id : 1);
      scaleBy(1,false);
      scroller.scrollTo((scroller.scrollWidth-scroller.clientWidth)/2,view === "vertical" ? scroller.scrollHeight : 0);
      if (view === "fan" && candidates.some(row => row.index === active)) focusCandidate();
    }

    function focusCandidate() {
      scaleBy(zoomLimit(),false);
      const sector = canvas.querySelector(`[data-slot="${active}"] path`).getBoundingClientRect();
      const frame = scroller.getBoundingClientRect();
      scroller.scrollBy((sector.left + sector.right - frame.left - frame.right) / 2,
        (sector.top + sector.bottom - frame.top - frame.bottom) / 2);
    }

    node.addEventListener("click",event => {
      const button = event.target.closest("button,a");
      if (!button) return;
      if (button.dataset.siblingPerson) {
        event.preventDefault();
        showSibling(button);
        return;
      }
      if (button.hasAttribute("data-sibling-back")) {
        event.preventDefault();
        const ancestor = siblingContext(button);
        if (ancestor.index != null && current.some(row => row.index === ancestor.index)) setActive(ancestor.index);
        else relativeBody(ancestor);
        person.querySelector("h2")?.focus();
        return;
      }
      if (button.dataset.candidate) {
        event.preventDefault();
        closeCard();
        const entry = graph.people[button.dataset.candidate];
        for (const element of canvas.querySelectorAll("[data-slot]")) element.classList.remove("is-selected");
        person.innerHTML = '<p class="subtext">' + escape(entry.fanNote || 'Lehetséges rokon · a kapcsolatot még vizsgáljuk') + '</p>' + details(graph,entry,null,refs) +
          (view === "vertical" && showSiblings ? siblingDetails(graph,{id:entry.id,generation:null}) : "");
        person.querySelector("h2")?.focus();
        return;
      }
      if (button.dataset.slot) {
        event.preventDefault();
        if (!pointerMoved) {
          setActive(button.dataset.slot);
          if (button.closest(".ped-hypotheses")) {
            focusCandidate();
            return;
          }
          if (button.closest("svg") && event.pointerType === "touch" && touched !== button) {
            touched = button;
            showCard(button,event);
          } else if (button.matches("button") || event.detail === 0 || event.pointerType === "touch") {
            closeCard();
            person.querySelector("h2").focus();
          }
        }
      } else if (button.hash?.startsWith("#oshely-")) {
        event.preventDefault();
        setActive(button.hash.slice(8));
        person.querySelector("h2").focus();
      } else if (button.hasAttribute("data-inspect")) { person.querySelector("h2").focus(); }
      else if (button.hasAttribute("data-siblings")) { showSiblings = !showSiblings; refresh(active); }
      else if (button.dataset.treeView) { view = button.dataset.treeView; refresh(active); }
      else if (button.dataset.scale) {
        scaleBy(button.dataset.scale === "reset" ? 1 : Math.max(.5,zoom+.25*Number(button.dataset.scale)));
      } else if (button.hasAttribute("data-branch-in")) {
        root = current.find(row => row.index === active).id;
        refresh();
        scroller.focus();
      } else if (button.hasAttribute("data-return")) {
        root = original;
        refresh();
        scroller.focus();
      }
    });
    branchSelect?.addEventListener("change",()=>{branch = branchSelect.value; refresh(active);});
    canvas.addEventListener("pointerover",event => {
      const target = event.target.closest("[data-slot]");
      if (target && event.pointerType === "mouse" && !drag && target !== cardTarget) showCard(target,event);
    });
    canvas.addEventListener("pointerout",event => {
      if (event.pointerType === "mouse" && cardTarget && !(event.relatedTarget instanceof Node && cardTarget.contains(event.relatedTarget))) closeCard();
    });
    canvas.addEventListener("focusin",event => {
      if (event.target.matches("[data-slot]")) {
        canvas.querySelector('[tabindex="0"]')?.setAttribute("tabindex","-1");
        event.target.setAttribute("tabindex","0");
        showCard(event.target);
      }
    });
    canvas.addEventListener("focusout",closeCard);
    scroller.addEventListener("scroll",closeCard,{passive:true});
    window.addEventListener("scroll",closeCard,{passive:true});
    scroller.addEventListener("keydown",event => {
      if (event.key === "Escape") closeCard();
      const focused = event.target.closest("a[data-slot]");
      if (focused && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) {
        event.preventDefault();
        const index = Number(focused.dataset.slot);
        const nodes = [...canvas.querySelectorAll("a[data-slot]")].sort((a,b) => a.dataset.slot-b.dataset.slot);
        const i = nodes.indexOf(focused);
        const neighbor = {ArrowLeft:nodes[i-1],ArrowRight:nodes[i+1],
          ArrowUp:canvas.querySelector(`[data-slot="${index*2}"],[data-slot="${index*2+1}"]`),
          ArrowDown:canvas.querySelector(`[data-slot="${Math.floor(index/2)}"]`)}[event.key];
        neighbor?.focus();
        return;
      }
      const delta = {ArrowLeft:[-48,0],ArrowRight:[48,0],ArrowUp:[0,-48],ArrowDown:[0,48]}[event.key];
      if (!delta) return;
      event.preventDefault();
      scroller.scrollBy(...delta);
    });
    scroller.addEventListener("pointerdown", event => {
      pointerMoved = false;
      if (event.button !== 0 || event.pointerType !== "mouse") return;
      closeCard();
      drag = {x:event.clientX,y:event.clientY,left:scroller.scrollLeft,top:scroller.scrollTop};
    });
    scroller.addEventListener("pointermove", event => {
      if (!drag || (!pointerMoved && Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)) return;
      if (!pointerMoved) scroller.setPointerCapture(event.pointerId);
      pointerMoved = true;
      scroller.scrollTo(drag.left+drag.x-event.clientX,drag.top+drag.y-event.clientY);
    });
    for (const name of ["pointerup","pointercancel","lostpointercapture","pointerleave"])
      scroller.addEventListener(name,()=>{drag = null; setTimeout(()=>{pointerMoved=false;},0);});
    refresh((initial.person && slots(graph,root,maxDepth,branch).find(row => row.id === initial.person)?.index) || 1);
    const updateSize = new ResizeObserver(() => { if (node.isConnected) scaleBy(zoom); });
    updateSize.observe(scroller);
    const remove = new MutationObserver(() => {
      if (!node.isConnected) { window.removeEventListener("scroll",closeCard); updateSize.disconnect(); remove.disconnect(); }
    });
    remove.observe(node.parentElement,{childList:true});
  }

  function coverage(graph,root) {
    if (!root || !graph.branch_slots) return "";
    const all = slots(graph, root, maxDepth);
    const reached = Math.max(0,...all.filter(row => row.id || row.options.length).map(row => row.generation));
    if (reached < 2) return "";
    return `<ul class="coverage-strips">${Object.entries(graph.branches).map(([id,name]) => {
      const generations = Array.from({length:reached-1},(_,i) => {
        const subset = all.filter(row => row.branch === id && row.generation === i+2);
      const known = subset.filter(row => row.id && !["hypothesis","disputed"].includes(row.status)).length;
        const caption = `${i+2}. generáció, ${known} ismert őshely ${subset.length} helyből`;
        return `<li title="${caption}" aria-label="${caption}"><span>${i+2}.</span> <span>${known}/${subset.length}</span></li>`;
      });
      return `<li><span>${escape(name)}</span><ol>${generations.join("")}</ol></li>`;
    }).join("")}</ul>`;
  }

  return {slots,displayedSlots,metrics,mount,progress,releaseTree,positionedTree,branchOutline,details,coverage,openQuestion,generationLabel,siblingsFor,siblingLineage,siblingDetails};
})();
