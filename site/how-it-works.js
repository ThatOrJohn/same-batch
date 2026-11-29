const productId = "reser s fine foods|gyro family kit";
const cascadeId = "agrotato-cucumbers-2024";
const cypher = `MATCH (kit:Product {id: $product})
      <-[:COVERS]-(notice:Recall)
      -[:PART_OF]->(c:Cascade {id: $cascade})
MATCH (notice)-[:ISSUED_BY]->(issuer:Firm)
MATCH (c)<-[:PART_OF]-(r:Recall)
      -[:COVERS]->(p:Product)
MATCH (r)-[:ISSUED_BY]->(f:Firm)
RETURN kit.name AS kit, issuer.name AS issuer,
       notice.source AS noticeUrl, notice.id AS start,
       c.label AS cascade, c.source AS cascadeUrl,
       r.id AS recall, f.name AS firm,
       p.name AS product
ORDER BY recall, product`;

const get = id => document.getElementById(id);
const hops = [...document.querySelectorAll(".hop")];
const labels = ["Trace it back ↓", "Find the source ↓", "Reveal other notices ↓", "Start again"];
const captions = [];
let step = 0, timer;

function pause() {
  clearInterval(timer);
  timer = undefined;
  get("play").textContent = "Play walkthrough";
}

function show(next) {
  step = next;
  hops.forEach((hop, index) => { hop.hidden = index >= step; });
  get("caption").textContent = captions[step];
  get("advance").textContent = labels[step];
  if (step === hops.length) pause();
}

function point(kind, label, value) {
  const card = document.createElement("div");
  card.className = "point " + kind;
  const type = document.createElement("small");
  const name = document.createElement("strong");
  type.textContent = label;
  name.textContent = value;
  card.append(type, name);
  return card;
}

function populate(rows) {
  const first = rows[0];
  if (!first) throw new Error("The selected product is missing from this graph.");
  get("product").textContent = first.kit;
  get("firm").textContent = first.issuer;
  get("root").textContent = first.cascade;
  for (const [id, url] of [["notice-link", first.noticeUrl], ["source-link", first.cascadeUrl]]) {
    if (url?.startsWith("https://")) get(id).href = url;
    else get(id).hidden = true;
  }
  const others = new Map(rows.filter(r => r.recall !== first.start).map(r => [r.recall, r]));
  // Pick two distinct notices with contrasting products for the compact diagram.
  const branches = [...others.values()].sort((a, b) =>
    Number(b.product === "Mediterranean Inspired Party Tray") - Number(a.product === "Mediterranean Inspired Party Tray")).slice(0, 2);
  for (const row of branches) {
    const branch = document.createElement("div");
    branch.className = "branch";
    const edge = document.createElement("span");
    edge.className = "edge";
    edge.textContent = "covers";
    branch.append(point("notice", "Company notice", row.firm), edge, point("product", "Product", row.product));
    get("branches").append(branch);
  }
  captions.push("Start with the product name on the box.",
    first.issuer + " issued the notice covering the kit. You can open the notice from the graph.",
    "The FDA groups that notice with recalls involving cucumbers grown by Agrotato.",
    "Relate found " + others.size + " other company notices in this cascade. The graph shows " + branches.length + " here. Open the explorer for the full set.");
  get("advance").disabled = get("play").disabled = false;
  show(0);
}

get("advance").onclick = () => { pause(); show((step + 1) % (hops.length + 1)); };
get("play").onclick = () => {
  if (timer) return pause();
  if (step === hops.length) show(0);
  show(step + 1);
  if (step < hops.length) {
    timer = setInterval(() => show(step + 1), 7000);
    get("play").textContent = "Pause";
  }
};
get("statement").textContent = cypher;
const worker = new Worker("./db-worker.js", { type: "module" });
function fail() {
  pause();
  get("advance").disabled = get("play").disabled = true;
  get("caption").textContent = "Could not open this walkthrough. Reload to try again.";
  worker.terminate();
}
worker.onmessage = ({ data }) => {
  if (data.error) return fail();
  if (data.type === "ready") {
    worker.postMessage({ id: 1, cypher, params: { product: productId, cascade: cascadeId } });
  } else if (data.id === 1) {
    try { populate(data.rows); } catch { fail(); }
  }
};
worker.onerror = fail;
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
addEventListener("pagehide", () => { pause(); worker.terminate(); });
addEventListener("pageshow", e => { if (e.persisted && get("advance").disabled) location.reload(); });
