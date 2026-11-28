// The first lens follows edges from one Product. The second opens its cascade and
// shows the other notices and products in that cascade. All node IDs come from Relate.
const itemQuery = `
  MATCH (p:Product {id: $id})
  RETURN p.name AS name,
    COLLECT { MATCH (p)-[s:SOLD_AS]->(b:Brand)
              RETURN b {.name, source: s.source, basis: s.basis, stores: COLLECT {
                MATCH (b)-[o:STORE_BRAND_OF]->(t:Retailer) RETURN t {.name, basis: o.basis} }} } AS brands,
    COLLECT { MATCH (r:Recall)-[:LISTS_PACKAGE]->(k:Package)-[:OF]->(p) RETURN k {.*, announced: r.announced} } AS packages,
    COLLECT { MATCH (p)-[s:SAME_AS]-(t:Product)
              RETURN t {.name, .id, status: s.status, basis: s.basis, source: s.source, otherSource: s.source_b} } AS matches,
    COLLECT { MATCH (p)<-[:COVERS]-(r:Recall)-[:PART_OF]->(c:Cascade)
              RETURN r {.id, .title, .source, .announced, cascade: c.id,
                listedBrands: COLLECT { MATCH (r)-[:NAMES_BRAND]->(b:Brand) RETURN b.name },
                firms: COLLECT { MATCH (r)-[i:ISSUED_BY]->(f:Firm) RETURN f {.name, basis: i.basis} },
                reports: COLLECT { MATCH (r)-[k:REPORTED_AS]->(e:Enforcement)
                  RETURN e {.recall_number, .source, status: k.status, basis: k.basis} }} } AS notices`;

const cascadeQuery = `
  MATCH (r:Recall)-[:PART_OF]->(:Cascade {id: $id})
  OPTIONAL MATCH (r)-[:ISSUED_BY]->(f:Firm)
  OPTIONAL MATCH (r)-[:COVERS]->(p:Product)
  RETURN r.id AS recall, r.source AS source, r.announced AS announced, r.title AS title,
         f.name AS firm, p.id AS product, p.name AS name ORDER BY announced, recall, name`;

function svg(tag, attrs, value) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
  if (value) el.textContent = value;
  return el;
}

export function packageSummary(k, date) {
  return [k.item, k.size, k.code && `${k.code_type} ${k.code}`, k.date_codes,
    k.use_by_start && `Use by ${date(k.use_by_start)} – ${date(k.use_by_end)}`,
    k.date_location, k.lot_prefix && `Lot starts with ${k.lot_prefix}`, k.scope].filter(Boolean).join(" · ");
}

export async function setupRecallMap({ products, cascades, query, h, link, date, showCascade }) {
  const itemSelect = document.getElementById("map-item");
  const picker = document.getElementById("map-node");
  const plot = document.getElementById("map-plot");
  const details = document.getElementById("map-details");
  const counts = document.getElementById("map-counts");
  const back = document.getElementById("map-back");
  const compact = matchMedia("(max-width: 600px)");
  const panel = document.getElementById("item-panel");
  const search = document.getElementById("item-search");
  const results = document.getElementById("item-results");
  const prev = document.getElementById("item-prev"), next = document.getElementById("item-next");
  const byId = new Map(products.map(p => [p.id, p]));
  const ordered = [...products].sort((a, b) => (b.latest || "").localeCompare(a.latest || "") ||
    (a.firm || "").localeCompare(b.firm || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const searchable = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, "");
  const pageSize = 4;
  let offset = 0;
  function renderResults() {
    const terms = searchable(search.value).trim().split(/\s+/);
    const matches = ordered.filter(p => {
      const words = searchable([p.name, ...p.brands, p.firm].join(" "));
      return terms.every(term => words.includes(term));
    });
    const page = matches.slice(offset, offset + pageSize);
    results.replaceChildren(...page.map(p => h("button", { type: "button", class: "item-result", onclick: () => {
      closePanel();
      itemSelect.focus();
      loadItem(p.id);
    } }, h("strong", {}, p.name), h("small", {}, date(p.latest), " · ", p.firm || p.brands.join(" / ") || "FDA table"))));
    document.getElementById("item-count").textContent = matches.length ?
      `${offset + 1}–${offset + page.length} of ${matches.length} · newest first` : "No matching items";
    prev.disabled = offset === 0;
    next.disabled = offset + pageSize >= matches.length;
  }
  function closePanel() {
    panel.hidden = true;
    itemSelect.setAttribute("aria-expanded", "false");
  }
  itemSelect.addEventListener("click", () => {
    if (!panel.hidden) return closePanel();
    offset = 0;
    search.value = "";
    renderResults();
    panel.hidden = false;
    itemSelect.setAttribute("aria-expanded", "true");
    search.focus();
  });
  search.addEventListener("input", () => { offset = 0; renderResults(); });
  prev.onclick = () => { offset -= pageSize; renderResults(); if (prev.disabled) next.focus(); };
  next.onclick = () => { offset += pageSize; renderResults(); if (next.disabled) prev.focus(); };
  const wrapper = document.getElementById("item-picker");
  wrapper.addEventListener("keydown", e => {
    if (e.key === "Escape" && !panel.hidden) { e.preventDefault(); closePanel(); itemSelect.focus(); }
  });
  document.addEventListener("pointerdown", e => { if (!wrapper.contains(e.target)) closePanel(); });
  wrapper.addEventListener("focusout", e => { if (e.relatedTarget && !wrapper.contains(e.relatedTarget)) closePanel(); });
  itemSelect.disabled = !products.length;

  const button = (text, fn) => h("button", { type: "button", class: "map-action", onclick: fn }, text);
  const summary = (...children) => h("p", {}, ...children);
  const packageDetail = k => h("div", { class: "atlas-example" }, packageSummary(k, date), link(k.source, "Package source ↗"), h("small", {}, "Recall announced " + date(k.announced)));
  let version = 0, currentItem, currentCascade, item, cascadeRows, selected = 0;

  async function loadItem(id) {
    const request = ++version;
    closePanel();
    const product = byId.get(id);
    document.getElementById("item-name").textContent = product.name;
    document.getElementById("item-date").textContent = product.latest ? `Announced ${date(product.latest)}` : "Announcement date unavailable";
    itemSelect.setAttribute("aria-label", `Change recalled item, ${product.name}, ${date(product.latest)}`);
    currentItem = id;
    currentCascade = null;
    item = null;
    reset("Tracing this item…");
    try {
      const [result] = await query(itemQuery, { id });
      if (request !== version) return;
      if (!result) throw new Error("This product is missing from the graph.");
      item = result;
      draw();
    } catch (e) { if (request === version) reset(e.message); }
  }

  async function openCascade(id) {
    const request = ++version;
    currentCascade = id;
    cascadeRows = null;
    reset("Following the other recalls…");
    try {
      const result = await query(cascadeQuery, { id });
      if (request !== version) return;
      cascadeRows = result;
      draw();
    } catch (e) { if (request === version) reset(e.message); }
  }

  function reset(message) {
    plot.replaceChildren();
    details.replaceChildren();
    picker.disabled = true;
    picker.replaceChildren();
    back.hidden = !currentCascade;
    counts.textContent = message;
    selected = 0;
  }
  function reach(c) { return button(`Explore ${c.recalls} linked recalls →`, () => openCascade(c.id)); }

  function draw() {
    if (!item || (currentCascade && !cascadeRows)) return;
    const W = compact.matches ? 390 : 660, H = compact.matches ? 330 : 370;
    const nodes = [];
    function add(kind, title, parent, angle, radius, info, opts = {}) {
      const x = W / 2 + (W / 2 - 31) * radius * Math.cos(angle);
      const y = H / 2 + (H / 2 - 28) * radius * Math.sin(angle);
      nodes.push({ kind, title, parent, x, y, info, ...opts });
      return nodes.length - 1;
    }
    if (!currentCascade) {
      const notices = item.notices;
      const contexts = [...new Set(notices.map(r => r.cascade))].map(id => cascades.get(id));
      counts.textContent = "Item connections";
      add("origin", item.name, null, 0, 0, () => [
        summary(item.brands.map(b => b.name).join(" / ")),
        ...item.packages.map(packageDetail),
        ...notices.map(r => h("div", { class: "atlas-example" }, date(r.announced), link(r.source, "Company recall notice ↗"))),
        ...contexts.map(reach)
      ]);
      const total = notices.length + item.brands.length + item.packages.length + item.matches.length;
      let index = 0;
      const nextAngle = () => -.80 + 2 * Math.PI * index++ / total;
      for (const r of notices) {
        const a = nextAngle(), c = cascades.get(r.cascade);
        const recall = add("recall", r.firms.map(f => f.name).join(" / ") || "Company notice", 0, a, .41, () => [
          summary("Recall announced ", date(r.announced)), summary(r.title), link(r.source, "Company notice ↗"),
          r.listedBrands.length ? summary("Brands listed for this notice: ", r.listedBrands.join(", ")) : null,
          ...r.firms.filter(f => f.basis !== "table").map(f => summary(f.basis)),
          r.reports.length ? h("details", {}, h("summary", {}, `${r.reports.length} linked enforcement reports`),
            ...r.reports.map(e => h("div", { class: "atlas-example" }, link(e.source, e.recall_number + " ↗"), `${e.status} · ${e.basis}`))) : null,
          reach(c)
        ]);
        const cascade = add("cascade", c.label, recall, a, .72, () => [
          summary(c.hazard), link(c.source, "FDA cascade ↗"), reach(c)
        ]);
        c.roots.forEach((f, j) => add("supplier", f, cascade, a + (j - (c.roots.length - 1) / 2) * .29, 1,
          () => [summary(c.root_basis), link(c.source, "Supplier source ↗"), reach(c)]));
      }
      for (const b of item.brands) {
        const a = nextAngle();
        const brand = add("brand", b.name, 0, a, .52, () => [summary(b.basis), link(b.source, "Brand source ↗")]);
        b.stores.forEach((s, j) => add("retailer", s.name, brand, a + j * .2, .92, () => [summary(s.basis)]));
      }
      for (const k of item.packages) {
        add("package", k.code ? `${k.code_type} ${k.code}` : k.size || "Package", 0, nextAngle(), .72, () => [packageDetail(k)]);
      }
      for (const m of item.matches) {
        add("match", m.name, 0, nextAngle(), .78, () => [summary(`${m.status} identity match · ${m.basis}`),
          link(m.source, "First notice ↗"), " · ", link(m.otherSource, "Second source ↗"), button("Trace this product →", () => loadItem(m.id))],
          { suspected: m.status === "suspected" });
      }
    } else {
      const c = cascades.get(currentCascade), groups = new Map();
      for (const r of cascadeRows) {
        if (!groups.has(r.recall)) groups.set(r.recall, { ...r, products: [] });
        if (r.product) groups.get(r.recall).products.push(r);
      }
      counts.textContent = `${groups.size} recalls in this cascade`;
      add("origin", c.label, null, 0, 0, () => [summary(c.roots.join(" / ")), summary(c.hazard),
        link(c.source, "FDA cascade ↗"), button("Explore the timeline ↓", () => showCascade(c.id, true))]);
      [...groups.values()].forEach((r, i) => {
        const a = 2 * Math.PI * i / groups.size - .8;
        const rec = add("recall", r.firm || r.title || "Company notice", 0, a, .56, () => [
          summary(date(r.announced)), link(r.source, "Company notice ↗"),
          ...r.products.map(p => button("Trace " + p.name + " →", () => loadItem(p.product)))
        ]);
        r.products.forEach((p, j) => {
          const spread = (j + .5) / r.products.length - .5;
          add("product", p.name, rec, a + spread * Math.min(1.15, 5.8 / groups.size), .98, () => [
            summary(r.firm, " · ", date(r.announced)), link(r.source, "Company notice ↗"),
            button("Trace this product →", () => loadItem(p.product))
          ], { featured: p.product === currentItem });
        });
      });
    }

    const lines = svg("g", {}), dots = svg("g", {}), labels = svg("g", { class: "map-labels" });
    plot.setAttribute("viewBox", `0 0 ${W} ${H}`);
    plot.setAttribute("aria-label", `${counts.textContent} for ${item.name}. Explore the nodes with Inspect a connection.`);
    plot.replaceChildren(lines, dots, labels);
    nodes.forEach((n, i) => {
      if (n.parent !== null) {
        const from = nodes[n.parent];
        n.line = svg("path", { d: `M${from.x} ${from.y} L${n.x} ${n.y}`, class: "map-edge" + (n.suspected ? " suspected" : "") });
        lines.append(n.line);
      }
      n.group = svg("g", { class: `map-mark ${n.kind}` });
      const size = i === 0 ? 13 : n.kind === "product" ? 3.7 : 6;
      n.group.append(svg("title", {}, n.kind + " · " + n.title), svg("circle", { cx: n.x, cy: n.y, r: size + 5, class: "hit" }),
        svg("circle", { cx: n.x, cy: n.y, r: size, class: "dot" }));
      n.group.addEventListener("click", () => inspect(i));
      dots.append(n.group);
    });
    picker.replaceChildren(...nodes.map((n, i) => h("option", { value: i },
      (i === 0 ? (currentCascade ? "Cascade" : "Product") : n.kind.charAt(0).toUpperCase() + n.kind.slice(1)) + " · " + n.title)));
    picker.disabled = false;
    function inspect(index) {
      selected = index;
      picker.value = String(index);
      const n = nodes[index];
      const lit = new Set([0]);
      const tips = index ? [n] : nodes.filter(m => m.featured || (!currentCascade && m.kind === "supplier"));
      for (const tip of tips) {
        for (let i = nodes.indexOf(tip); i !== null; i = nodes[i].parent) lit.add(i);
      }
      labels.replaceChildren();
      nodes.forEach((m, i) => {
        m.group.classList.toggle("lit", lit.has(i));
        m.line?.classList.toggle("lit", lit.has(i));
      });
      // Reserve the node hit areas and place the active label first. Small screens
      // can omit a crowded label; every full name remains in the native selector.
      const occupied = nodes.map(m => ({ x: m.x - 8, y: m.y - 8, w: 16, h: 16 }));
      const priority = [index, ...lit, ...nodes.keys()];
      for (const i of new Set(priority)) {
        if (!lit.has(i) && (currentCascade || nodes.length > 11)) continue;
        const m = nodes[i], limit = compact.matches ? 23 : 33;
        const title = m.title.length > limit ? m.title.slice(0, limit - 1) + "…" : m.title;
        const role = i === 0 ? (currentCascade ? "cascade" : "selected item") : m.suspected ? "suspected match" : m.kind;
        const text = svg("text", {});
        const caption = svg("tspan", { class: "label-kind" }, role.toUpperCase());
        const name = svg("tspan", { dy: 14 }, title);
        text.append(caption, name);
        labels.append(text);
        const w = Math.max(caption.getComputedTextLength?.() || role.length * 6,
          name.getComputedTextLength?.() || title.length * 7) + 4;
        const h = 30;
        const candidates = [[m.x - w / 2, m.y + 16], [m.x - w / 2, m.y - h - 13],
          [m.x + 12, m.y - h / 2], [m.x - w - 12, m.y - h / 2]];
        const spots = candidates.map(([x, y]) => ({ x: Math.max(2, Math.min(W - w - 2, x)),
          y: Math.max(2, Math.min(H - h - 2, y)), w, h }));
        const spot = spots.find(s => !occupied.some(t => s.x < t.x + t.w && t.x < s.x + s.w &&
          s.y < t.y + t.h && t.y < s.y + s.h)) || (i === index ? spots[0] : null);
        if (!spot) { text.remove(); continue; }
        occupied.push(spot);
        text.setAttribute("y", spot.y + 9);
        text.setAttribute("text-anchor", "middle");
        for (const span of [caption, name]) span.setAttribute("x", spot.x + w / 2);
      }
      details.replaceChildren(h("small", { class: "map-kind" }, index ? n.kind : currentCascade ? "Recall cascade" : "Selected item"),
        h("h2", {}, n.title), ...n.info().filter(v => v != null));
    }
    picker.onchange = () => inspect(Number(picker.value));
    inspect(selected < nodes.length ? selected : 0);
  }
  back.addEventListener("click", () => { ++version; currentCascade = null; selected = 0; back.hidden = true; draw(); });
  compact.addEventListener("change", draw);
  if (ordered.length) await loadItem(ordered[0].id);
  else document.getElementById("item-name").textContent = "No recalled items available";
  return loadItem;
}
