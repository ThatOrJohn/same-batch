import { renderCascadeGraph, svg } from "./cascade-graph.js";
import { setupDistributionMap } from "./distribution-map.js";
import { reasonBadge, setupRecallReasons } from "./recall-reasons.js";

const itemQuery = `
  MATCH (p:Product {id: $id})
  RETURN p.name AS name,
    COLLECT { MATCH (p)-[s:SOLD_AS]->(b:Brand)
              RETURN b {.name, source: s.source, basis: s.basis, stores: COLLECT {
                MATCH (b)-[o:STORE_BRAND_OF]->(t:Retailer) RETURN t {.name, basis: o.basis} }} } AS brands,
    COLLECT { MATCH (r:Recall)-[:LISTS_PACKAGE]->(k:Package)-[:OF]->(p)
              RETURN k {.*, recallId: r.id, announced: r.announced} } AS packages,
    COLLECT { MATCH (p)-[s:SAME_AS]-(t:Product)
              RETURN t {.name, .id, status: s.status, basis: s.basis, source: s.source, otherSource: s.source_b} } AS matches,
    COLLECT { MATCH (p)<-[:COVERS]-(r:Recall)-[:PART_OF]->(c:Cascade)
              RETURN r {.id, .title, .source, .announced, cascade: c.id,
                listedBrands: COLLECT { MATCH (r)-[:NAMES_BRAND]->(b:Brand) RETURN b.name },
                firms: COLLECT { MATCH (r)-[i:ISSUED_BY]->(f:Firm) RETURN f {.name, basis: i.basis} },
                reports: COLLECT { MATCH (r)-[k:REPORTED_AS]->(e:Enforcement)
                  RETURN e {.recall_number, .source, .distribution, status: k.status, basis: k.basis} }} } AS notices`;

const cascadeQuery = `
  MATCH (r:Recall)-[:PART_OF]->(:Cascade {id: $id})
  OPTIONAL MATCH (r)-[:ISSUED_BY]->(f:Firm)
  OPTIONAL MATCH (r)-[:COVERS]->(p:Product)
  RETURN r.id AS recall, r.source AS source, r.announced AS announced, r.title AS title,
         f.name AS firm, p.id AS product, p.name AS name,
         COLLECT { MATCH (r)-[k:REPORTED_AS]->(e:Enforcement) WHERE k.status = "documented"
                   RETURN e {.source, .distribution} } AS reports
  ORDER BY announced, recall, name`;

export function packageSummary(k, date) {
  return [k.item, k.size, k.code && `${k.code_type} ${k.code}`, k.date_codes,
    k.use_by_start && `Use by ${date(k.use_by_start)} – ${date(k.use_by_end)}`,
    k.date_location, k.lot_prefix && `Lot starts with ${k.lot_prefix}`, k.scope].filter(Boolean).join(" · ");
}

export async function setupRecallMap({ products, cascades, query, h, link, date, showCascade, compareProduct }) {
  const itemSelect = document.getElementById("map-item");
  const picker = document.getElementById("map-node");
  const plot = document.getElementById("map-plot");
  const heading = document.getElementById("map-h");
  const legend = document.getElementById("map-legend");
  const details = document.getElementById("map-details");
  const counts = document.getElementById("map-counts");
  const back = document.getElementById("map-back");
  // Layout follows the plot's own width, not the window: the inspector column
  // takes space from the plot on mid-size screens.
  let compact = false;
  const canDrag = matchMedia("(hover: hover) and (pointer: fine)");
  const peek = document.getElementById("map-peek");
  const expanded = new Set();
  let version = 0, currentItem, currentCascade, item, cascadeRows, selected = 0;
  const dragHint = document.getElementById("map-drag-hint");
  const viewport = document.getElementById("map-viewport");
  const renderDistribution = setupDistributionMap({ h, link });
  const panel = document.getElementById("item-panel");
  const search = document.getElementById("item-search");
  const results = document.getElementById("item-results");
  const prev = document.getElementById("item-prev"), next = document.getElementById("item-next");
  const searchable = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  const announcement = c => c.latest_recall || c.root_date || c.first_recall || "";
  const ordered = [...cascades.values()].filter(c => c.recalls)
    .sort((a, b) => announcement(b).localeCompare(announcement(a)) || a.label.localeCompare(b.label));
  const aliases = new Map(ordered.map(c => [c.id, [c.label, c.title, c.hazard, ...c.roots]]));
  for (const product of products) {
    for (const id of product.cascades) {
      aliases.get(id)?.push(product.name, product.firm, ...product.brands);
    }
  }
  const searchText = new Map([...aliases].map(([id, words]) => [id, searchable(words.join(" "))]));
  const pageSize = 4;
  let offset = 0;
  function renderResults() {
    const terms = searchable(search.value).split(/\s+/);
    const matches = ordered.filter(c => terms.every(term => searchText.get(c.id).includes(term)));
    const page = matches.slice(offset, offset + pageSize);
    results.replaceChildren(...page.map(c => h("button", { type: "button", class: "item-result",
      "aria-current": c.id === currentCascade ? "true" : null, onclick: () => {
      closePanel();
      itemSelect.focus();
      chooseCascade(c.id);
    } }, h("strong", {}, c.label), h("small", {}, date(announcement(c)), " · ",
      `${c.recalls} linked recall${c.recalls === 1 ? "" : "s"}`, c.id === currentCascade ? " · showing now" : ""))));
    document.getElementById("item-count").textContent = matches.length ?
      `${offset + 1}–${offset + page.length} of ${matches.length} · newest first` : "No matching cascades";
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
    closeReasons();
    search.focus();
  });
  // Arrow keys move between the search box and the results.
  panel.addEventListener("keydown", e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [search, ...results.querySelectorAll("button")];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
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
  itemSelect.disabled = !ordered.length;
  const closeReasons = setupRecallReasons({ cascades: ordered, announcement, date, h, link,
    current: () => currentCascade, onOpen: closePanel, choose: id => {
    closePanel();
    chooseCascade(id);
    counts.focus({ preventScroll: true });
    viewport.closest(".atlas").scrollIntoView({ block: "start" });
  } });

  const button = (text, fn) => h("button", { type: "button", class: "map-action", onclick: fn }, text);
  const summary = (...children) => h("p", {}, ...children);
  const dateField = (label, value) => value && h("p", { class: "notice-date" }, label, " ",
    h("time", { datetime: value }, date(value)));
  const packageDetail = k => h("div", { class: "atlas-example" }, packageSummary(k, date), link(k.source, "Package source ↗"), h("small", {}, "Recall announced " + date(k.announced)));

  async function loadItem(id, cascadeId, recallId) {
    const request = ++version;
    closePanel();
    currentItem = id;
    currentCascade = null;
    item = null;
    reset("Tracing this item…");
    try {
      const [result] = await query(itemQuery, { id });
      if (request !== version) return;
      if (!result) throw new Error("This product is missing from the graph.");
      item = result;
      const primary = [...item.notices].sort((a, b) =>
        (b.announced || "").localeCompare(a.announced || ""))[0];
      const context = item.notices.find(notice => notice.cascade === cascadeId) || primary;
      if (context) await openCascade(context.cascade, recallId);
      else showItem();
    } catch (e) { if (request === version) reset(e.message); }
  }

  function chooseCascade(id) {
    currentItem = null;
    item = null;
    return openCascade(id);
  }

  async function openCascade(id, recallId) {
    const request = ++version;
    const initial = viewport.hasAttribute("data-initial") && !currentCascade;
    currentCascade = id;
    const c = cascades.get(id);
    heading.textContent = c.label;
    cascadeRows = null;
    if (!initial) reset("Opening the recall cascade…");
    try {
      const result = await query(cascadeQuery, { id });
      if (request !== version) return;
      cascadeRows = result;
      expanded.clear();
      // Show one complete branch on narrow screens; the other notices can be opened individually.
      const firstProduct = !currentItem && result.find(row => row.product);
      if (firstProduct) expanded.add(firstProduct.recall);
      draw(recallId);
    } catch (e) { if (request === version) reset(e.message); }
  }

  function reset(message) {
    viewport.removeAttribute("data-initial");
    plot.replaceChildren();
    plot.classList.remove("cascade-plot");
    dragHint.hidden = true;
    legend.hidden = true;
    peek.hidden = true;
    renderDistribution();
    details.replaceChildren();
    picker.disabled = true;
    picker.replaceChildren();
    back.hidden = !item || !currentCascade;
    counts.textContent = message;
    selected = 0;
  }
  function reach(c) { return button(`Explore ${c.recalls} linked recalls →`, () => openCascade(c.id)); }

  function draw(recallId) {
    if (currentCascade ? !cascadeRows : !item) return;
    back.hidden = !currentCascade || !item;
    dragHint.hidden = !currentCascade || !canDrag.matches;
    legend.hidden = !currentCascade;
    plot.classList.toggle("cascade-plot", Boolean(currentCascade));
    plot.classList.toggle("compact", compact);
    const W = compact ? 360 : 660, H = compact ? 460 : 370;
    const nodes = [];
    function add(kind, title, parent, angle, radius, info, opts = {}) {
      const x = W / 2 + (W / 2 - 31) * radius * Math.cos(angle);
      const y = H / 2 + (H / 2 - 28) * radius * Math.sin(angle);
      nodes.push({ kind, title, parent, x, y, info, ...opts });
      return nodes.length - 1;
    }
    let distributionRows = [];
    if (!currentCascade) {
      const notices = item.notices.map(notice => ({
        ...notice,
        firm: notice.firms.map(f => f.name).join(" / ")
      }));
      distributionRows = notices;
      const contexts = [...new Set(notices.map(r => r.cascade))].map(id => cascades.get(id));
      counts.textContent = "Item connections";
      add("origin", item.name, null, 0, 0, () => [
        summary(item.brands.map(b => b.name).join(" / ")),
        ...item.packages.map(packageDetail),
        ...notices.map(r => h("div", { class: "atlas-example" }, date(r.announced), link(r.source, "Company recall notice ↗"))),
        ...contexts.map(reach), button("Compare with another product →", () => compareProduct(currentItem))
      ]);
      const total = notices.length + item.brands.length + item.packages.length + item.matches.length;
      let index = 0;
      const nextAngle = () => -.80 + 2 * Math.PI * index++ / total;
      for (const r of notices) {
        const a = nextAngle(), c = cascades.get(r.cascade);
        const recall = add("recall", r.firm || "Company notice", 0, a, .41, () => [
          summary("Recall announced ", date(r.announced)), summary(r.title), link(r.source, "Company notice ↗"),
          r.listedBrands.length ? summary("Brands listed for this notice: ", r.listedBrands.join(", ")) : null,
          ...r.firms.filter(f => f.basis !== "table").map(f => summary(f.basis)),
          r.reports.length ? h("details", {}, h("summary", {}, `${r.reports.length} linked enforcement reports`),
            ...r.reports.map(e => h("div", { class: "atlas-example" }, link(e.source, e.recall_number + " ↗"), `${e.status} · ${e.basis}`))) : null,
          reach(c)
        ], { notice: r });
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
      distributionRows = [...groups.values()];
      const featuredNotice = r => r.products.some(p => p.product === currentItem);
      distributionRows.sort((a, b) => Number(featuredNotice(b)) - Number(featuredNotice(a)));
      counts.textContent = `${groups.size} linked recall${groups.size === 1 ? "" : "s"} · ${cascadeRows.filter(r => r.product).length} product links`;
      add("origin", c.label, null, 0, 0, () => [reasonBadge(c.hazard, h),
        dateField("Latest notice", announcement(c)), link(c.source, "FDA recall summary ↗"),
        button("Explore the timeline ↓", () => showCascade(c.id, true))],
      { detailTitle: c.roots.join(" / ") || c.label });
      for (const r of distributionRows) {
        const rec = add("recall", r.firm || r.title || "Company notice", 0, 0, 0, () => [
          reasonBadge(c.hazard, h), dateField("Announced", r.announced), link(r.source, "Company notice ↗"),
          ...r.products.map(p => button("Trace " + p.name + " →", () => loadItem(p.product, c.id)))
        ], { notice: r, productCount: r.products.length });
        const open = !compact || expanded.has(r.recall) || featuredNotice(r);
        nodes[rec].collapsed = !open;
        for (const p of r.products) {
          const index = add("product", p.name, rec, 0, 0, () => [
            reasonBadge(c.hazard, h), r.firm && summary(r.firm), dateField("Announced", r.announced), link(r.source, "Company notice ↗"),
            ...(p.product === currentItem ? item.packages.filter(k => k.recallId === r.recall).map(packageDetail) : []),
            p.product === currentItem
              ? button("Inspect item connections →", showItem)
              : button("Trace this product →", () => loadItem(p.product, c.id)),
            button("Compare with another product →", () => compareProduct(p.product))
          ], { featured: p.product === currentItem, notice: r, hidden: !open });
          if (r.recall === recallId && p.product === currentItem) selected = index;
        }
      }
    }

    const graphName = currentCascade ? cascades.get(currentCascade).label : item.name;
    plot.setAttribute("aria-label", `${counts.textContent} for ${graphName}. Explore the nodes with Inspect a connection.`);
    const labels = svg("g", { class: "map-labels" });
    if (currentCascade) {
      viewport.removeAttribute("data-initial");
      renderCascadeGraph(plot, nodes, compact, index => {
        const n = nodes[index];
        const id = n.notice?.recall;
        // A notice holding the traced item is neither collapsed nor in the set: it stays open.
        if (compact && n.kind === "recall" && (n.collapsed || expanded.has(id))) {
          if (n.collapsed) expanded.add(id); else expanded.delete(id);
          selected = index;
          return draw();
        }
        inspect(index);
      });
    } else {
      const lines = svg("g", {}), dots = svg("g", {});
      plot.setAttribute("viewBox", `0 0 ${W} ${H}`);
      plot.replaceChildren(lines, dots, labels);
      nodes.forEach((n, i) => {
        if (n.parent !== null) {
          const from = nodes[n.parent];
          n.line = svg("path", { d: `M${from.x} ${from.y} L${n.x} ${n.y}`, class: "map-edge" + (n.suspected ? " suspected" : "") });
          lines.append(n.line);
        }
        n.group = svg("g", { class: `map-mark ${n.kind}` });
        const size = i === 0 ? 13 : 6;
        n.group.append(svg("title", {}, n.kind + " · " + n.title), svg("circle", { cx: n.x, cy: n.y, r: compact ? 22 : size + 5, class: "hit" }),
          svg("circle", { cx: n.x, cy: n.y, r: size, class: "dot" }));
        n.group.addEventListener("click", () => inspect(i));
        dots.append(n.group);
      });
    }
    picker.replaceChildren(...nodes.map((n, i) => h("option", { value: i },
      (i === 0 ? (currentCascade ? "Cascade" : "Product") : n.kind.charAt(0).toUpperCase() + n.kind.slice(1)) + " · " + n.title)));
    picker.disabled = false;
    function inspect(index) {
      selected = index;
      picker.value = String(index);
      const n = nodes[index];
      if (n.hidden) {
        // Chosen from the selector while folded away: open its notice first.
        expanded.add(nodes[n.parent].notice.recall);
        selected = index;
        return draw();
      }
      const lit = new Set([0]);
      const tips = index ? [n] : nodes.filter(m => m.featured || (!currentCascade && m.kind === "supplier"));
      if (currentCascade && n.kind === "recall") tips.push(...nodes.filter(m => m.parent === index));
      for (const tip of tips) {
        for (let i = nodes.indexOf(tip); i !== null; i = nodes[i].parent) lit.add(i);
      }
      nodes.forEach((m, i) => {
        m.group?.classList.toggle("lit", lit.has(i));
        m.group?.classList.toggle("active", i === index);
        m.line?.classList.toggle("lit", lit.has(i));
      });
      if (!currentCascade) {
        labels.replaceChildren();
        // Reserve the node hit areas and place the active label first. Small screens
        // can omit a crowded label; every full name remains in the native selector.
        const occupied = nodes.map(m => ({ x: m.x - 8, y: m.y - 8, w: 16, h: 16 }));
        const priority = [index, ...lit, ...nodes.keys()];
        for (const i of new Set(priority)) {
          if (!lit.has(i) && nodes.length > 11) continue;
          const m = nodes[i], limit = compact ? 23 : 33;
          const title = m.title.length > limit ? m.title.slice(0, limit - 1) + "…" : m.title;
          const role = i === 0 ? "selected item" : m.suspected ? "suspected match" : m.kind;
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
      }
      const distributionScope = n.notice
        ? `${n.notice.firm || n.notice.title || "Company notice"} · Notice-level distribution`
        : currentCascade ? `${cascades.get(currentCascade).label} · All linked notices` : item.name;
      renderDistribution(distributionScope, n.notice ? [n.notice] : distributionRows);
      const kind = index ? n.kind : currentCascade ? "Recall cascade" : "Selected item";
      peek.querySelector(".map-kind").textContent = kind;
      peek.querySelector("strong").textContent = n.title;
      peek.hidden = false;
      details.replaceChildren(h("small", { class: "map-kind" }, kind),
        h("h2", {}, n.detailTitle ?? n.title), ...n.info().filter(Boolean));
      if (distributionRows.length) details.append(h("a", {
        href: "#distribution", class: "map-distribution-link"
      }, "View distribution map ↓"));
    }
    picker.onchange = () => inspect(Number(picker.value));
    inspect(selected < nodes.length ? selected : 0);
  }
  function showItem() {
    ++version;
    currentCascade = null;
    selected = 0;
    heading.textContent = item.name;
    draw();
  }
  back.addEventListener("click", showItem);
  const resized = () => {
    const next = viewport.offsetWidth < 560;
    if (next !== compact) { compact = next; draw(); }
  };
  compact = viewport.offsetWidth < 560;
  new ResizeObserver(resized).observe(viewport);
  canDrag.addEventListener("change", () => draw());
  peek.querySelector("button").addEventListener("click", () =>
    details.closest(".atlas-inspector").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  const requested = new URLSearchParams(location.search).get("cascade");
  if (ordered.length) await chooseCascade(cascades.has(requested) ? requested : ordered[0].id);
  else {
    reset("No recall cascades available");
  }
  return loadItem;
}
