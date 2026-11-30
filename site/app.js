import { setupRecallMap, packageSummary } from "./recall-map.js";
import { SQ } from "./site-queries.js";
import { barcodeLookup, decodePhoto, openFoodFactsProductUrl } from "./barcode.js";

const checkedTime = document.querySelector("#data-last-checked time");
if (checkedTime?.dateTime.includes("T")) {
  const checkedDate = new Date(checkedTime.dateTime);
  if (!Number.isNaN(checkedDate.getTime())) {
    checkedTime.textContent = new Intl.DateTimeFormat(undefined, {
      year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(checkedDate);
  }
}

// Touch browsers can activate a bar without giving it focus.
document.querySelector(".coverage-bars").addEventListener("click", event => {
  event.target.closest("button")?.focus();
});

// ---- worker RPC ------------------------------------------------------------
const worker = new Worker("./db-worker.js", { type: "module" });
const pending = new Map();
let seq = 0;
const $status = document.getElementById("status");
let readyResolve, readyReject, graphError;
const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });

worker.onmessage = ({ data: m }) => {
  if (m.type === "status") return setStatus(m.text);
  if (m.type === "ready") {
    graphError = null;
    const how = m.mode === "opfs" ? "stored in your browser (OPFS)" : "in memory for this visit";
    // Once the graph is up, the engine line belongs with "How it runs", not under the map.
    document.getElementById("engine-status").textContent =
      `This visit: ${m.nodes.toLocaleString()} nodes ${how}, ${m.loaded ? "loaded" : "reopened"} in ${(m.ms / 1000).toFixed(1)} s.`;
    $status.hidden = true;
    console.log(`[same-batch] ready: ${m.mode}, ${m.loaded ? "loaded" : "reopened"}, init ${m.initMs.toFixed(0)} ms, open ${m.openMs.toFixed(0)} ms (${m.attempts} tries), load ${m.loadMs.toFixed(0)} ms, total ${m.ms.toFixed(0)} ms`);
    return readyResolve(m);
  }
  if (m.type === "fatal") return graphFailed(`Could not start the graph: ${m.error}`);
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  m.error ? p.reject(new Error(m.error)) : p.resolve(m.rows);
};
worker.onerror = (e) => graphFailed(`Worker error: ${e.message}`);
// Release the OPFS store promptly so a reload (or the next page) can reopen it.
addEventListener("pagehide", () => worker.terminate());
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });

function graphFailed(message) {
  graphError = new Error(message);
  readyReject(graphError);
  for (const request of pending.values()) request.reject(graphError);
  pending.clear();
  setStatus(message, true);
  if (document.getElementById("map-item").disabled) {
    document.getElementById("map-h").textContent = "Recalls unavailable";
    document.getElementById("map-counts").textContent = "Could not open the recall graph.";
    document.getElementById("map-viewport").removeAttribute("data-initial");
    document.getElementById("map-legend").hidden = true;
    document.getElementById("map-node").replaceChildren(h("option", {}, "Connections unavailable"));
  }
}

function setStatus(text, bad = false) {
  $status.hidden = false;
  $status.textContent = text;
  $status.classList.toggle("bad", bad);
}

async function query(nameOrCypher, params) {
  await ready;
  if (graphError) throw graphError;
  const id = ++seq;
  const msg = /^Q\d$/.test(nameOrCypher) ? { id, name: nameOrCypher, params } : { id, cypher: nameOrCypher, params };
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage(msg);
  });
}

// ---- DOM helpers (text only, never innerHTML with data) --------------------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false && kid !== "") el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const link = (url, text) => (safeUrl(url) ? h("a", { href: url, target: "_blank", rel: "noopener" }, text) : text);
const badge = (status, title) => h("span", { class: `badge ${status}`, title }, status);
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ""));
const note = (text, cls = "empty") => h("p", { class: cls }, text);

const fmt = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const date = (iso) => (iso ? fmt.format(new Date(iso + "T00:00:00Z")) : "date not stated");
const days = (from, to) => Math.round((new Date(to) - new Date(from)) / 864e5);
const lag = (root, d) => (root && d ? (days(root, d) >= 0 ? `+${days(root, d)} d` : `${days(root, d)} d`) : "");

function fail(el, err) {
  fill(el, note(`Query failed: ${err.message}`, "bad"));
  console.error(err);
}

// ---- shared lookups --------------------------------------------------------
let cascades = new Map(), storeOf = new Map();

function cascadeChip(id) {
  const c = cascades.get(id);
  return h("button", { type: "button", class: "chip", onclick: () => showCascade(id, true) }, c?.label ?? id);
}

function brandChip(name) {
  const store = storeOf.get(name);
  return h("span", { class: store ? "chip store" : "chip", title: store ? `${store} store brand` : null },
    name, store && store !== name ? h("small", {}, ` · ${store}`) : null);
}

// ---- 1. Connect two products (Q1) ------------------------------------------
const compareOut = document.getElementById("connect-out");
const traceButton = document.getElementById("connect-trace");
const productsById = new Map();
const productPickers = ["a", "b"].map(key => {
  const el = document.getElementById("prod-" + key);
  return {
    id: null, limit: 4, input: el.querySelector("input"), chosen: el.querySelector(".compare-selected"),
    find: el.querySelector(".compare-find"), results: el.querySelector(".compare-results"),
    status: el.querySelector(".compare-status"), more: el.querySelector(".compare-more"),
  };
});
const [firstProduct, secondProduct] = productPickers;
let compareVersion = 0;

const searchable = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();
const productContext = p => [...new Set([p.firm, ...p.brands].filter(Boolean))].join(" · ") || "Company and brand unavailable";

function renderProductPicker(picker, excluded) {
  const selected = productsById.get(picker.id);
  picker.find.hidden = Boolean(selected);
  picker.chosen.hidden = !selected;
  if (selected) {
    fill(picker.chosen, h("div", {}, h("strong", {}, selected.name), h("small", {}, productContext(selected))),
      h("button", { type: "button", class: "quiet", onclick: () => {
        chooseProduct(picker, null);
        picker.input.focus();
      } }, "Change"));
    return;
  }

  const first = picker === secondProduct ? productsById.get(firstProduct.id) : null;
  const available = productsById.size > 0 && (picker === firstProduct || first);
  picker.input.disabled = !available;
  const terms = searchable(picker.input.value).split(" ").filter(Boolean);
  const sharedCascade = p => first && p.cascades.some(id => first.cascades.includes(id));
  const matches = available ? [...productsById.values()]
    .filter(p => p.id !== excluded && terms.every(term => p.search.includes(term)))
    .sort((a, b) => Number(Boolean(sharedCascade(b))) - Number(Boolean(sharedCascade(a)))
      || (b.latest ?? "").localeCompare(a.latest ?? "") || a.name.localeCompare(b.name)) : [];
  // With an empty second search, lead with actual same-cascade candidates when available.
  const suggested = first && !terms.length ? matches.filter(sharedCascade) : [];
  const choices = suggested.length ? suggested : matches;
  const visible = choices.slice(0, picker.limit);
  picker.status.textContent = !available ? (picker === firstProduct ? "No products available." : "Choose the first product to see suggestions.")
    : !visible.length ? "No matching products." : suggested.length
      ? `${suggested.length} from the same recall cascade. Search to compare with any other product.`
      : `Showing ${visible.length} of ${choices.length} products.`;
  fill(picker.results, visible.map(product => h("button", { type: "button", class: "item-result", onclick: () => {
    chooseProduct(picker, product.id);
    if (firstProduct.id && secondProduct.id) traceButton.focus();
    else secondProduct.input.focus();
  } }, h("strong", {}, product.name),
  h("small", {}, productContext(product), product.latest ? ` · ${date(product.latest)}` : "",
    sharedCascade(product) && !suggested.length ? " · Same recall cascade" : ""))));
  picker.more.hidden = visible.length >= choices.length;
}

function renderProductPickers() {
  renderProductPicker(firstProduct, secondProduct.id);
  renderProductPicker(secondProduct, firstProduct.id);
  traceButton.disabled = !(firstProduct.id && secondProduct.id);
}

function chooseProduct(picker, id) {
  picker.id = id;
  picker.input.value = "";
  picker.limit = 4;
  if (picker === firstProduct) secondProduct.limit = 4;
  ++compareVersion;
  fill(compareOut);
  renderProductPickers();
}

function compareProduct(id) {
  openTool("connect");
  secondProduct.id = null;
  secondProduct.input.value = "";
  chooseProduct(firstProduct, id);
  secondProduct.input.focus({ preventScroll: true });
  document.getElementById("connect").scrollIntoView({ block: "start" });
}

async function setupProducts() {
  const rows = await query(SQ.products);
  for (const p of rows) {
    productsById.set(p.id, { ...p, search: searchable([p.name, p.firm, ...p.brands].join(" ")) });
  }
  for (const [picker, other] of [[firstProduct, secondProduct], [secondProduct, firstProduct]]) {
    picker.input.addEventListener("input", () => {
      picker.limit = 4;
      renderProductPicker(picker, other.id);
    });
    picker.more.addEventListener("click", () => {
      const next = picker.results.children.length;
      picker.limit += 4;
      renderProductPicker(picker, other.id);
      picker.results.children[next]?.focus();
    });
  }
  const example = document.getElementById("connect-example");
  const exampleIds = ["trader joe s|chicken enchiladas verde", "fresh creative foods|poblano caesar dressing"];
  example.hidden = !exampleIds.every(id => productsById.has(id));
  example.onclick = () => {
    [firstProduct, secondProduct].forEach((picker, i) => chooseProduct(picker, exampleIds[i]));
    traceButton.focus();
  };
  renderProductPickers();
  return rows;
}

async function connect() {
  const out = compareOut;
  const a = firstProduct.id, b = secondProduct.id;
  if (!a || !b) return;
  const request = ++compareVersion;
  fill(out, note("Tracing…", "muted"));
  try {
    const rows = await query("Q1", { a, b });
    if (request !== compareVersion) return;
    if (!rows.length) return fill(out, note("No connection found between these products in the major recall summaries."));
    const r = rows[0];
    const recallIds = r.nodes.filter((n) => n.kind === "Recall").map((n) => n.id);
    const productIds = r.nodes.filter((n) => n.kind === "Product").map((n) => n.id);
    const [recs, prods] = await Promise.all([query(SQ.recallInfo, { ids: recallIds }), query(SQ.productInfo, { ids: productIds })]);
    if (request !== compareVersion) return;
    const R = new Map(recs.map((x) => [x.id, x]));
    const P = new Map();
    for (const p of prods) if (!P.has(p.id) || p.store) P.set(p.id, p);

    // Only this path shape has a notice on each side of a single shared source.
    const sharedSource = r.nodes.map(n => n.kind).join("/") === "Product/Recall/Cascade/Recall/Product"
      && r.rels.map(rel => rel.type).join("/") === "COVERS/PART_OF/PART_OF/COVERS";
    const steps = [];
    r.nodes.forEach((n, i) => {
      if (i > 0 && !sharedSource) steps.push(edge(r.rels[i - 1], r.nodes[i - 1], n));
      if (n.kind === "Product") {
        const p = P.get(n.id) ?? {};
        steps.push(h("li", { class: "node product" },
          h("span", { class: "kind" }, "Product"), h("strong", {}, n.name),
          p.brand ? h("span", {}, "sold as ", brandChip(p.brand)) : h("span", { class: "muted" }, "brand not tied to this product")));
      } else if (n.kind === "Recall") {
        const x = R.get(n.id) ?? {};
        steps.push(h("li", { class: "node recall" },
          h("span", { class: "kind" }, "Recall"),
          h("strong", {}, x.firm ?? "firm not named"),
          h("span", {}, date(x.announced)),
          link(x.source, "company notice ↗")));
      } else if (n.kind === "Cascade") {
        const c = cascades.get(n.id);
        steps.push(h("li", { class: "node cascade" },
          h("span", { class: "kind" }, sharedSource ? "Shared recall source" : "Recall cascade"), h("strong", {}, c?.roots.join(", ") || n.label),
          h("span", {}, n.hazard), h("span", { class: "muted" }, c?.root_date ? `source recall ${date(c.root_date)}` : ""),
          link(n.source, "FDA cascade page ↗")));
      }
    });
    const pathCascades = r.nodes.filter(n => n.kind === "Cascade");
    const productMatch = r.rels.some(x => x.type === "SAME_AS");
    const hasSuspect = r.rels.some((x) => x.status === "suspected");
    let answer = "A chain of recall notices connects these products.";
    if (hasSuspect) answer = "This path depends on a suspected product match.";
    else if (!recallIds.length) answer = "The records link these product entries.";
    else if (recallIds.length === 1 && !productMatch) answer = "Both products appear in the same recall notice.";
    else if (pathCascades.length === 1 && !productMatch) {
      answer = ["Both products trace back to the ", h("strong", {}, pathCascades[0].label), " recall cascade."];
    }
    fill(out,
      sharedSource ? null : h("p", { class: "answer" }, answer),
      h("ol", { class: sharedSource ? "chain shared-source" : "chain" }, steps),
      h("p", { class: "muted small" }, "Check the original notices for affected lots and date codes."));
  } catch (e) { if (request === compareVersion) fail(out, e); }
}

function edge(rel, from, to) {
  const words = {
    COVERS: from.kind === "Product" ? "recalled by" : "covers",
    PART_OF: from.kind === "Recall" ? "traced to" : "also traced to",
    SAME_AS: rel.status === "suspected" ? "possible product match" : "same product as",
  }[rel.type] ?? rel.type.toLowerCase();
  return h("li", { class: "edge", "aria-hidden": rel.type === "SAME_AS" ? null : "true" },
    h("span", {}, words),
    rel.type === "SAME_AS" ? [" ", badge(rel.status ?? "suspected", rel.basis),
      h("small", { class: "muted" }, ` ${rel.basis ?? ""} `, link(rel.source, "First source ↗"),
        rel.source_b ? [" · ", link(rel.source_b, "Second source ↗")] : null)] : null);
}

// ---- 2. What else used it? (Q2 + Q6) ---------------------------------------
async function setupCascades() {
  const rows = await query(SQ.cascades);
  const sel = document.getElementById("cascade-pick");
  for (const c of rows) {
    cascades.set(c.id, c);
    sel.append(h("option", { value: c.id }, `${c.label} · ${c.recalls} recalls`));
  }
  sel.value = "rizo-lopez-2024";
  sel.addEventListener("change", () => showCascade(sel.value));
}

async function showCascade(id, scroll = false) {
  const out = document.getElementById("reach-out");
  const sel = document.getElementById("cascade-pick");
  sel.value = id;
  if (scroll) openTool("reach");
  if (scroll) document.getElementById("reach").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const c = cascades.get(id);
  fill(out, note("Loading…", "muted"));
  try {
    const [rows, beyond] = await Promise.all([query("Q2", { cascade: id }), query("Q6", { cascade: id })]);
    const groups = new Map();
    for (const r of rows) {
      const k = `${r.announced}|${r.firm}|${r.source}`;
      if (!groups.has(k)) groups.set(k, { ...r, products: [] });
      groups.get(k).products.push(r.product);
    }
    const root = c.root_date ?? c.first_recall;
    const span = Math.max(1, ...[...groups.values()].map((g) => days(root, g.announced)));
    const items = [...groups.values()].map((g) =>
      h("li", {},
        h("div", { class: "when" }, h("span", { class: "lag" }, lag(root, g.announced)), h("small", {}, date(g.announced))),
        h("div", { class: "bar", style: `--x:${Math.max(0, days(root, g.announced)) / span}`, "aria-hidden": "true" }),
        h("div", { class: "what" },
          h("strong", {}, g.firm ?? "firm not named"), " ", link(g.source, "notice ↗"),
          h("div", { class: "products" }, g.products.join(" · ")),
          g.recall_brands.length ? h("div", { class: "chips" }, g.recall_brands.map(brandChip)) : null)));
    fill(out,
      h("div", { class: "facts" },
        h("p", {}, h("strong", {}, c.roots.join(", ")), ` · ${c.hazard}`),
        h("p", { class: "muted small" },
          c.root_date ? `Source recall ${date(c.root_date)}. ` : "The page gives no source recall date; days count from the first listed recall. ",
          `${c.recalls} downstream recalls on `, link(c.source, "FDA's page ↗"),
          c.archived ? " (archived)." : ".", c.current_as_of ? ` Page current as of ${date(c.current_as_of)}.` : "")),
      h("ol", { class: "timeline" }, items),
      h("h3", {}, "Beyond FDA's table"),
      beyond.length
        ? [h("p", { class: "muted small" }, "Enforcement reports from firms the table doesn't list."),
           h("ul", { class: "plain" }, beyond.map((b) => h("li", {},
             badge(b.status, b.basis), " ", h("strong", {}, b.firm), ` · ${b.records} record${b.records > 1 ? "s" : ""} from ${date(b.first_initiated)}`,
             h("div", { class: "muted small" }, b.basis, " · ", b.sample.map((rn, i) => [i ? ", " : "", link(`https://api.fda.gov/food/enforcement.json?search=recall_number:"${rn}"`, rn)])))))]
        : note("No enforcement records from other firms for this cascade."));
  } catch (e) { fail(out, e); }
}

// ---- 3. Your store (Q3) ----------------------------------------------------
let storeVersion = 0;

function storeDateRange(now = new Date()) {
  const year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
  const through = new Date(Date.UTC(year, month, day));
  const lastDay = new Date(Date.UTC(year, month - 5, 0)).getUTCDate();
  const from = new Date(Date.UTC(year, month - 6, Math.min(day, lastDay)));
  return [from, through].map((value) => value.toISOString().slice(0, 10));
}

async function setupStore() {
  const [stores, [span]] = await Promise.all([query(SQ.retailers), query(SQ.firstDate)]);
  const sel = document.getElementById("store-pick");
  for (const s of stores) {
    sel.append(h("option", { value: s.name }, s.name));
    for (const b of s.brands) storeOf.set(b, s.name);
  }
  sel.value = "H-E-B";
  const from = document.getElementById("store-from");
  const through = document.getElementById("store-through");
  const allDates = document.getElementById("store-all-dates");
  [from.value, through.value] = storeDateRange();
  const refresh = () => showStore(sel.value, from.value, through.value);
  for (const field of [sel, from, through]) {
    field.disabled = false;
    field.addEventListener("change", refresh);
  }
  allDates.disabled = !span?.lo || !span.hi;
  allDates.addEventListener("click", () => {
    from.value = span.lo;
    through.value = span.hi;
    refresh();
  });
  return refresh;
}

async function showStore(store, from, through) {
  const version = ++storeVersion;
  const out = document.getElementById("store-out");
  if (!from || !through) return fill(out, note("Choose both announcement dates."));
  if (from > through) return fill(out, note("Choose a start date on or before the end date.", "bad"));
  const range = `${date(from)} through ${date(through)}`;
  try {
    const rows = await query("Q3", { store, from, through });
    if (version !== storeVersion) return;
    if (!rows.length) return fill(out, note(`No recalls naming ${store} brands were announced from ${range}.`));
    const by = new Map();
    for (const r of rows) {
      const k = r.cascade;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(r);
    }
    const nCasc = by.size;
    fill(out,
      h("p", { class: "answer" }, `${rows.length} product${rows.length > 1 ? "s" : ""} in ${nCasc} cascade${nCasc > 1 ? "s" : ""}, announced from ${range}.`),
      [...by].map(([title, rs]) => h("div", { class: "group" },
        h("h3", {}, [...cascades.values()].find((c) => c.title === title)?.label ?? title),
        h("ul", { class: "plain" }, rs.map((r) => h("li", {},
          h("strong", {}, r.product), " · ", brandChip(r.brand), " · ", date(r.announced), " ",
          r.link === "product" ? badge("documented", "This product is tied to the brand on the recall row or a package list")
                               : h("span", { class: "muted small" }, "recall row names this brand among others")))))),
      h("p", { class: "muted small" }, "Company announcement dates. FDA's tables don't give posting dates."));
  } catch (e) { if (version === storeVersion) fail(out, e); }
}

// ---- 4. Who keeps showing up? (Q4) -----------------------------------------
async function showRepeat() {
  const out = document.getElementById("repeat-out");
  try {
    const rows = await query("Q4");
    fill(out, h("ul", { class: "plain repeat" }, rows.map((r) => h("li", {},
      h("strong", {}, r.firm), h("span", { class: "count" }, `${r.cascades.length} cascades`),
      h("div", { class: "chips" }, r.cascades.map(cascadeChip))))));
  } catch (e) { fail(out, e); }
}

// ---- 5. Check your groceries (Q5 + enforcement search) ---------------------
const cartInput = document.getElementById("cart-q");
const cartOut = document.getElementById("cart-out");
const cartStatus = document.getElementById("cart-status");
let cartVersion = 0;

function setCartStatus(message, error = false) {
  cartStatus.textContent = message;
  cartStatus.classList.toggle("bad", error);
}

function productResult(p, traceItem) {
  const { item, ...packageDetails } = p;
  const matches = {
    "product name": "Product name text match",
    "package code": `Exact ${p.code_type} match`,
    "lot prefix": `Lot prefix match (${p.lot_prefix})`,
    "barcode": p.barcode_match,
  };
  return h("li", {},
    h("strong", {}, item || p.product),
    h("p", { class: "cart-match small" }, p.matched_fields.map((field) => matches[field]).join(" · ")),
    p.source ? h("div", { class: "package-detail" },
      h("div", {}, packageSummary(packageDetails, date)),
      link(p.source, "Package notice ↗"), ` · Announced ${date(p.announced)}`) : null,
    p.same_as ? h("div", { class: "small" }, badge(p.same_as_status, p.same_as_basis),
      p.same_as_status === "suspected" ? " possible match for " : " same product as ",
      `“${p.same_as}”. ${p.same_as_basis} · `,
      link(p.same_as_source, "First source ↗"), " · ", link(p.same_as_other_source, "Second source ↗")) : null,
    h("button", { type: "button", class: "trace-result", onclick: () => {
      traceItem(p.product_id, p.cascade_id, p.recall_id);
      document.getElementById("map-counts").focus({ preventScroll: true });
      document.querySelector(".atlas").scrollIntoView({ block: "start" });
    } }, p.announced ? `Trace the ${date(p.announced)} recall →` : "Trace this product →"),
    productsById.has(p.product_id) ? h("button", { type: "button", class: "trace-result", onclick: () =>
      compareProduct(p.product_id) }, "Compare with another product →") : null);
}

function enforcementResult(e) {
  return h("li", {},
    h("strong", {}, e.firm), ` · ${e.classification ?? ""} · ${e.status ?? ""} · recall started ${date(e.initiated)}`,
    h("p", { class: "cart-match small" }, `Text match in ${e.matched_fields.join(" and ")}`),
    h("div", { class: "products" }, e.product),
    e.code_info ? h("div", { class: "pkg" }, e.code_info) : null,
    link(e.source, `FDA enforcement report ${e.recall_number} ↗`),
    e.cascade_id ? h("div", { class: "small" }, badge(e.link_status, e.link_basis), " ", cascadeChip(e.cascade_id),
      h("span", { class: "muted" }, ` ${e.link_basis}`)) : null);
}

// Exact package codes for a barcode: run Q5 once per form the notices print (full UPC,
// without check digit, 10-digit manufacturer + item), then search enforcement code text.
async function barcodeSearch(lookup) {
  const [prodSets, enf] = await Promise.all([
    Promise.all(lookup.keys.map(({ key }) => query("Q5", { q: key }))),
    query(SQ.enforcementCode, { pattern: lookup.pattern }),
  ]);
  const seen = new Set();
  const prods = prodSets.flatMap((rows, i) => rows
    .filter((p) => p.matched_fields.includes("package code") && !seen.has(p.package_id) && seen.add(p.package_id))
    .map((p) => ({ ...p, matched_fields: ["barcode"], barcode_match: lookup.keys[i].label })));
  return [prods, enf];
}

// When one code appears in several recalls, say so: the code alone does not settle
// whether a package is affected; each notice limits its own date codes.
function sharedCodeNote(prods, demo) {
  const byCode = new Map();
  for (const p of prods.filter((p) => p.code && p.source && p.matched_fields.includes("package code"))) {
    byCode.set(p.code, [...(byCode.get(p.code) ?? []), p]);
  }
  const [code, rows] = [...byCode].find(([, r]) => new Set(r.map((p) => p.recall_id)).size > 1) ?? [];
  if (!code) return null;
  const notices = [...new Map(rows.map((p) => [p.recall_id, p])).values()]
    .sort((a, b) => (a.announced ?? "").localeCompare(b.announced ?? ""));
  return h("div", { class: "shared-code", role: "group", "aria-label": "What to notice" },
    demo ? h("span", { class: "demo-tag" }, "Demo") : null,
    h("strong", {}, `Code ${code} is in ${notices.length} separate recalls`),
    h("p", {}, "The code alone doesn't tell you whether your package is affected. Each notice covers only its own date codes, so compare the date on your package."),
    h("ol", {}, notices.map((p) => h("li", {},
      h("b", {}, p.date_codes ?? "Date codes not stated"), ` · announced ${date(p.announced)} · `,
      link(p.source, "Notice ↗")))));
}

async function cart(lookup = null, { demo = false } = {}) {
  const request = ++cartVersion;
  const q = cartInput.value.trim();
  cartOut.replaceChildren();
  if (!/[\p{L}\p{N}]/u.test(q)) return setCartStatus("Enter a product name, UPC, PLU or lot code.");
  // A typed 12- or 13-digit code with a valid check digit is searched like a scan.
  const typed = q.replace(/[ .-]/g, "");
  if (!lookup) {
    lookup = /^\d{12,13}$/.test(typed) ? barcodeLookup(typed) : null;
    showScan(lookup, null);
  }
  const label = lookup ? `barcode ${lookup.display} (${lookup.format})` : `“${q}”`;
  setCartStatus("Searching…");
  try {
    const [[prods, enf], traceItem] = await Promise.all([
      lookup ? barcodeSearch(lookup) : Promise.all([query("Q5", { q }), query(SQ.enforcementSearch, { q })]),
      mapReady]);
    if (request !== cartVersion) return;
    const count = prods.length + enf.length;
    if (!count) return setCartStatus(`No match for ${label} in the records searched`);
    setCartStatus(`${count} ${count === 1 ? "result" : "results"} for ${label}.`);
    fill(cartOut,
      sharedCodeNote(prods, demo),
      prods.length ? [h("h3", {}, "Cascade products and package notices"),
        prods.some((p) => p.source) ? note("Compare your package with each notice’s date or lot limits and distribution.", "hint") : null,
        h("ul", { class: "plain cart-results" }, prods.map((p) => productResult(p, traceItem)))] : null,
      enf.length ? [h("h3", {}, "Enforcement reports"), h("ul", { class: "plain cart-results" }, enf.map(enforcementResult))] : null);
  } catch (e) {
    if (request === cartVersion) setCartStatus(`Grocery search failed. ${e.message}`, true);
  }
}

// Scan barcode: a photo (camera or library) decoded in the browser, then the search above.
// The panel shows what was read (number + crop of the photo) so a miss can be told apart
// from a misread, and links to the matching Open Food Facts product page.
const cartPhoto = document.getElementById("cart-photo");
const scanOut = document.getElementById("cart-scan-out");
let cropUrl = null;

function showScan(lookup, crop) {
  // Searching the scanned number again keeps the photo crop.
  if (crop === null && lookup && cropUrl && scanOut.dataset.digits === lookup.digits.replace(/^0(?=\d{12}$)/, "")) crop = undefined;
  if (crop !== undefined) {
    if (cropUrl) URL.revokeObjectURL(cropUrl);
    cropUrl = crop ? URL.createObjectURL(crop) : null;
  }
  scanOut.dataset.digits = lookup ? lookup.digits.replace(/^0(?=\d{12}$)/, "") : "";
  scanOut.hidden = !lookup;
  if (!lookup) return scanOut.replaceChildren();
  fill(scanOut,
    cropUrl ? h("img", { src: cropUrl, alt: `Part of your photo where barcode ${lookup.display} was read` }) : null,
    h("div", {},
      h("p", { class: "scan-code" }, lookup.display),
      h("p", { class: "small muted" }, cropUrl
        ? `${lookup.format}, check digit valid. Compare with the numbers printed under the bars.`
        : `${lookup.format}, check digit valid.`),
      h("p", { class: "small" },
        h("a", { href: openFoodFactsProductUrl(lookup), target: "_blank", rel: "noreferrer" },
          "Look up this barcode on Open Food Facts ↗"))));
}

document.getElementById("cart-scan").addEventListener("click", () => cartPhoto.click());
cartPhoto.addEventListener("change", async () => {
  const file = cartPhoto.files[0];
  cartPhoto.value = ""; // the same photo can be chosen again
  if (!file) return;
  const request = ++cartVersion;
  cartOut.replaceChildren();
  showScan(null);
  setCartStatus("Reading the barcode…");
  try {
    const hit = await decodePhoto(file);
    if (request !== cartVersion) return;
    const lookup = hit && barcodeLookup(hit.digits, hit.format);
    if (!lookup) return setCartStatus("No UPC or EAN barcode found in that photo. Try a closer, sharper photo with the whole barcode in view, or type the digits printed under it.", true);
    cartInput.value = lookup.display;
    showScan(lookup, hit.crop);
    cart(lookup);
  } catch (e) {
    if (request === cartVersion) setCartStatus(`Could not read that photo. ${e.message}`, true);
  }
});

// ---- wire up ----------------------------------------------------------------
document.getElementById("connect-form").addEventListener("submit", (e) => { e.preventDefault(); connect(); });
document.getElementById("cart-form").addEventListener("submit", (e) => { e.preventDefault(); cart(); });
cartInput.addEventListener("input", () => {
  ++cartVersion;
  cartOut.replaceChildren();
  showScan(null);
  setCartStatus("");
});
// Hide the demo card for good (remembered in this browser); "Show the demo" in the cart tool brings it back.
{
  const root = document.documentElement;
  const set = (hidden) => {
    root.classList.toggle("demo-hidden", hidden);
    try { hidden ? localStorage.setItem("hide-demo", "1") : localStorage.removeItem("hide-demo"); } catch {}
  };
  document.getElementById("demo-hide").addEventListener("click", () => {
    set(true);
    document.getElementById("demo-show").focus({ preventScroll: true });
  });
  document.getElementById("demo-show").addEventListener("click", () => {
    set(false);
    document.getElementById("try-cart").scrollIntoView({ block: "center" });
    document.getElementById("try-cart").focus({ preventScroll: true });
  });
}
document.getElementById("try-cart").addEventListener("click", async () => {
  const tool = document.getElementById("cart");
  openTool(tool.id);
  cartInput.value = "62969";
  tool.scrollIntoView({ block: "start" });
  await cart(null, { demo: true });
  cartStatus.scrollIntoView({ block: "start" });
  cartStatus.setAttribute("tabindex", "-1");
  cartStatus.focus({ preventScroll: true });
});
document.getElementById("reset").addEventListener("click", () => {
  if (graphError) return location.reload();
  worker.postMessage({ type: "reset" });
  setStatus("Reloading the graph…");
});

const mapReady = (async () => {
  await ready;
  await setupCascades(); // cascade labels are used by the other sections
  const products = await setupProducts();
  return setupRecallMap({ products, cascades, query, h, link, date, showCascade, compareProduct });
})();

mapReady.then(async () => {
  const refreshStore = await setupStore();
  await Promise.all([showCascade("rizo-lopez-2024"), refreshStore(), showRepeat()]);
}).catch((e) => setStatus(graphError?.message ?? `Something went wrong: ${e.message}`, true));

// ---- theme: System / Dark / Light, mirrored into <meta name="color-scheme"> ----
{
  const meta = document.querySelector('meta[name="color-scheme"]');
  const pick = document.getElementById("theme");
  pick.value = meta.content;
  const apply = (value) => {
    meta.content = value;
    pick.value = value;
  };
  pick.addEventListener("change", () => {
    apply(pick.value);
    try { pick.value === "light dark" ? localStorage.removeItem("color-scheme") : localStorage.setItem("color-scheme", pick.value); } catch {}
  });
  addEventListener("storage", (e) => { if (e.key === "color-scheme") apply(e.newValue ?? "light dark"); });
}

// ---- tools accordion: a link to #cart (etc.) opens that tool ----------------
function openTool(id) {
  const el = id && document.getElementById(id);
  if (el instanceof HTMLDetailsElement) el.open = true;
}
// An open tool puts its id in the address bar, so the link can be shared.
document.addEventListener("toggle", (e) => {
  if (!e.target.matches?.("details.tool")) return;
  const id = e.target.id, here = location.hash === `#${id}`;
  if (e.target.open && !here) history.replaceState(null, "", `#${id}`);
  else if (!e.target.open && here) history.replaceState(null, "", location.pathname + location.search);
}, { capture: true });
document.addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (a) openTool(decodeURIComponent(a.hash.slice(1)));
});
addEventListener("hashchange", () => openTool(decodeURIComponent(location.hash.slice(1))));
openTool(decodeURIComponent(location.hash.slice(1)));
