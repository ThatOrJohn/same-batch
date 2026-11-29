// Browser spike: Relate WASM in a dedicated worker, OPFS or in-memory store.
// Loads pipeline/load_params.json with pipeline/load.cypher, then runs the five
// queries in pipeline/queries.cypher. Serve the repo root (see site/spike/README.md).
import init, { RelateDb } from "../node_modules/@relate/relate-wasm/relate.js";
import { isWasmTrap } from "../node_modules/@relate/relate-wasm/trap.js";

const QUERY_PARAMS = [
  { a: "Chicken Enchiladas Verde", b: "Poblano Caesar Dressing" },
  { cascade: "rizo-lopez-2024" },
  { store: "H-E-B", from: "2026-02-28", through: "2026-08-31" },
  {},
  { q: "cilantro dressing" },
  { cascade: "jif-peanut-butter-2022" },
];

const log = (kind, data) => postMessage({ kind, ...data });

// Same splitting rule as pipeline/run_queries.py: drop // comment lines, split on ';'.
function statements(src) {
  return src.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n")
    .split(";").map((s) => s.trim()).filter(Boolean);
}

async function text(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.text();
}

function exec(db, q, params) {
  const t = performance.now();
  const env = JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
  return { env, ms: performance.now() - t };
}

function labelCounts(db) {
  const { env } = exec(db, "MATCH (n) UNWIND labels(n) AS l RETURN l, count(*) AS n ORDER BY l");
  if (env.error) throw new Error(env.error);
  return Object.fromEntries(env.rows.map((r) => [r.l, r.n]));
}

async function run({ mode, wipe }) {
  const t0 = performance.now();
  await init();
  log("step", { msg: `wasm init ${(performance.now() - t0).toFixed(0)} ms` });

  const t1 = performance.now();
  const db = mode === "opfs" ? await RelateDb.open("opfs://samebatch") : new RelateDb();
  log("step", { msg: `open ${mode === "opfs" ? "opfs://samebatch" : ":memory:"} ${(performance.now() - t1).toFixed(0)} ms` });

  if (wipe) {
    const { env } = exec(db, "MATCH (n) DETACH DELETE n");
    if (env.error) throw new Error(`wipe: ${env.error}`);
    log("step", { msg: "wiped store" });
  }

  const seed = await text("../../pipeline/load_params.json").then(JSON.parse);
  const EXPECTED = seed.expected; // computed by pipeline/build_params.py
  let counts = labelCounts(db);
  const existing = Object.values(counts).reduce((a, b) => a + b, 0);
  if (existing > 0) {
    log("step", { msg: `store already holds ${existing} nodes: skipped load (persistence check)` });
  } else {
    const cypher = await text("../../pipeline/load.cypher");
    const tl = performance.now();
    for (const [i, s] of statements(cypher).entries()) {
      // No browser transactions: each statement commits alone. A failure here
      // leaves a partial store, which the count check below catches.
      const { env, ms } = exec(db, s, { seed });
      if (env.error) throw new Error(`load statement ${i + 1}: ${env.error}`);
      log("load", { i: i + 1, ms, head: s.slice(0, 60) });
    }
    log("step", { msg: `load total ${(performance.now() - tl).toFixed(0)} ms` });
    counts = labelCounts(db);
  }
  const mismatch = Object.entries(EXPECTED).filter(([k, v]) => counts[k] !== v);
  log("counts", { counts, ok: mismatch.length === 0, mismatch });

  const qs = statements(await text("../../pipeline/queries.cypher"));
  for (const [i, q] of qs.entries()) {
    const { env, ms } = exec(db, q, QUERY_PARAMS[i]);
    log("query", { n: i + 1, ms, error: env.error, rows: env.rows?.length ?? 0, first: env.rows?.[0] ?? null });
  }
  log("done", { total: performance.now() - t0 });
}

onmessage = async (e) => {
  try {
    await run(e.data);
  } catch (err) {
    log("error", { msg: String(err?.message ?? err), trap: isWasmTrap(err) });
  }
};
