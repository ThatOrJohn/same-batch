import { readFileSync, writeFileSync } from "node:fs";
import { branchRows, cascadeHeight, cascadeLayout } from "./cascade-layout.mjs";

const { cascades, recalls } = JSON.parse(readFileSync("pipeline/load_params.json", "utf8"));
const choices = cascades.map(cascade => {
  const notices = recalls.filter(recall => recall.cascade === cascade.id);
  const latest = notices.map(notice => notice.announced).filter(Boolean).sort().at(-1);
  return { label: cascade.label, date: latest || cascade.root_date || "", notices };
}).filter(choice => choice.notices.length)
  .sort((a, b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label));

const out = process.argv[2];
const initial = choices[0];
if (initial) {
  const notices = initial.notices.sort((a, b) =>
    (a.announced || "").localeCompare(b.announced || "") || a.id.localeCompare(b.id));
  const productCounts = notices.map(notice => new Set(notice.products.map(p => p.id)).size);
  const productLinks = productCounts.reduce((sum, count) => sum + count, 0);
  const caption = `${notices.length} linked recall${notices.length === 1 ? "" : "s"} · ${productLinks} product links`;
  const compactCounts = productCounts.map(() => 0);
  const firstProduct = productCounts.findIndex(Boolean);
  if (firstProduct >= 0) compactCounts[firstProduct] = productCounts[firstProduct];
  const ratio = (counts, compact) => {
    const layout = cascadeLayout(compact);
    const rows = counts.reduce((sum, count) => sum + branchRows(count, layout), 0);
    return `${layout.width} / ${cascadeHeight(rows, layout)}`;
  };
  const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const html = readFileSync(`${out}/index.html`, "utf8");
  writeFileSync(`${out}/index.html`, html
    .replace("<!--initial-heading-->FDA major product recalls", () => escape(initial.label))
    .replace("<!--initial-counts-->Opening the recall graph…", caption)
    .replace('id="map-viewport"', `id="map-viewport" data-initial style="--wide-ratio: ${ratio(productCounts, false)}; --compact-ratio: ${ratio(compactCounts, true)}"`));
}
