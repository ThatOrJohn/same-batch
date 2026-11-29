// Relate in a dedicated worker. Opens opfs://samebatch (falls back to :memory:),
// loads data/load_params.json with data/load.cypher when the data version changed,
// then answers {id, name | cypher, params} messages with {id, rows, ms, error}.
import init, { RelateDb } from "./vendor/relate/relate.js";
import { isWasmTrap } from "./vendor/relate/trap.js";

let db, mode, named = {}, dead = false, attempts = 0;
const ready = boot();

function status(text, extra = {}) {
  postMessage({ type: "status", text, ...extra });
}

// Same splitting rule as pipeline/run_queries.py: drop // comment lines, split on ';'.
function statements(src) {
  return src.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n")
    .split(";").map((s) => s.trim()).filter(Boolean);
}

function run(q, params) {
  const env = JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
  if (env.error) throw new Error(env.error);
  return env.rows;
}

async function fetchText(path) {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.text();
}

async function dropOldStores(keep) {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const [entry] of root.entries()) {
      if ((entry.startsWith("sb-") || entry === "samebatch") && entry !== keep) {
        await root.removeEntry(entry, { recursive: true }).catch(() => {}); // busy in another tab: skip
      }
    }
  } catch { /* OPFS unavailable: nothing to clean */ }
}

async function boot(force = false) {
  const t0 = performance.now();
  status("Starting Relate (WebAssembly)…");
  // version.txt is a hash of load_params.json + load.cypher written by site/build.sh.
  // Each data version gets its own OPFS store (a fresh store reopens much faster than
  // one that was wiped and reloaded), and stores from older versions are deleted.
  const [tInit, versionText, queriesText] = await Promise.all([
    init().then(() => performance.now()),
    fetchText("./data/version.txt"),
    fetchText("./data/queries.cypher"),
  ]);
  const version = versionText.trim();
  if (!db) {
    const name = `sb-${version}`;
    await dropOldStores(name);
    // On a reload the previous page's worker can hold the OPFS handles for a moment: retry briefly.
    for (let attempt = 0; !db && attempt < 8; attempt++) {
      attempts = attempt + 1;
      try {
        db = await RelateDb.open(`opfs://${name}`);
        mode = "opfs";
      } catch (e) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
    if (!db) {
      // Another tab holds the store, or OPFS is unavailable: work in memory.
      db = new RelateDb();
      mode = "memory";
    }
  }
  const tOpen = performance.now();
  statements(queriesText).forEach((q, i) => (named[`Q${i + 1}`] = q));
  const have = run("MATCH (m:Meta) RETURN m.version AS v")[0]?.v;
  let loaded = false, loadMs = 0;
  if (force || have !== version) {
    const [paramsText, loadText] = await Promise.all(["./data/load_params.json", "./data/load.cypher"].map(fetchText));
    const seed = JSON.parse(paramsText);
    const tLoad = performance.now();
    status("Clearing old data…");
    run("MATCH (n) DETACH DELETE n");
    const stmts = statements(loadText);
    for (const [i, s] of stmts.entries()) {
      status(`Loading the graph into your browser… ${i + 1}/${stmts.length}`, { progress: (i + 1) / stmts.length });
      run(s, { seed }); // each statement commits alone in the browser build
    }
    const counts = Object.fromEntries(
      run("MATCH (n) UNWIND labels(n) AS l RETURN l, count(*) AS n").map((r) => [r.l, r.n]));
    const bad = Object.entries(seed.expected).filter(([k, v]) => counts[k] !== v);
    if (bad.length) throw new Error(`load incomplete: ${JSON.stringify(bad)}`);
    run("CREATE (:Meta {version: $v})", { v: version }); // written last: marks a complete load
    loaded = true;
    loadMs = performance.now() - tLoad;
  }
  const total = run("MATCH (n) WHERE NOT n:Meta RETURN count(n) AS n")[0].n;
  postMessage({ type: "ready", mode, loaded, nodes: total, ms: performance.now() - t0,
                initMs: tInit - t0, openMs: tOpen - tInit, loadMs, attempts, version });
}

onmessage = async ({ data: m }) => {
  if (m.type === "reset") {
    try { await boot(true); } catch (e) { postMessage({ type: "fatal", error: String(e.message ?? e) }); }
    return;
  }
  try {
    await ready;
    if (dead) throw new Error("database stopped; reload the page");
    const q = m.name ? named[m.name] : m.cypher;
    if (!q) throw new Error(`unknown query ${m.name}`);
    const t = performance.now();
    const rows = run(q, m.params);
    postMessage({ id: m.id, rows, ms: performance.now() - t });
  } catch (e) {
    if (isWasmTrap(e)) dead = true;
    postMessage({ id: m.id, error: String(e.message ?? e), trap: dead });
  }
};

ready.catch((e) => postMessage({ type: "fatal", error: String(e.message ?? e) }));
