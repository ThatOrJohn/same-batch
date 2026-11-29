// Same Batch -- graph model and demo queries.
// Verified on Relate v1.4.0 (2026-11-28) against ./graph.rl loaded by pipeline/load.cypher.
// Run all five: pipeline/run_queries.py. Dialect and model fixes: docs/feasibility.md.

// ---- Model ----------------------------------------------------------------
// (:Cascade {id, title, hazard, root_date, root_basis, source, archived})-[:ROOTED_AT {basis}]->(:Firm {key, name, aliases})
// (:Recall {id, announced, fda_posted, source = company notice, page, title, enforcement_url})-[:PART_OF]->(:Cascade)
// (:Recall)-[:ISSUED_BY {basis: 'table' | 'guessed from notice title'}]->(:Firm)
// (:Recall)-[:COVERS]->(:Product {id: "<firm key>|<name key>", name})
// (:Recall)-[:NAMES_BRAND]->(:Brand {key, name, aliases})        // FDA tables list brands per recall row
// (:Product)-[:SOLD_AS {basis}]->(:Brand)           // only when one brand on the row, or a package list says so
// (:Brand)-[:STORE_BRAND_OF {basis}]->(:Retailer {name})
// (:Product)-[:SAME_AS {status, basis, source}]->(:Product)   // status 'suspected' unless a source states it
// (:Recall)-[:LISTS_PACKAGE]->(:Package {id, code, size, use_by_start, use_by_end, date_codes, date_location, source})-[:OF]->(:Product)
// Dates are DATE values. Edges carry {source, published}.
// Schema + load: pipeline/load.cypher.

// ---- Q1  "What did these two have in common?" -----------------------------
// Walk the supply chain only. With an untyped hop the shortest path cut through a
// shared Brand node, skipping the cascade. Names match case-insensitively (FDA tables
// vary: "Poblano Caesar dressing"); a name shared by several products gives several paths.
// $a and $b are product ids or names. `nodes`/`rels` carry every property, for the site.
MATCH (a:Product) WHERE a.id = $a OR toLower(a.name) = toLower($a)
MATCH (b:Product) WHERE b.id = $b OR toLower(b.name) = toLower($b)
MATCH p = ANY SHORTEST (a)-[:COVERS|PART_OF|SAME_AS]-+(b)
WITH p, [n IN nodes(p) WHERE n:Recall][0] AS r
OPTIONAL MATCH (r)-[:PART_OF]->(c:Cascade)
RETURN [n IN nodes(p) | coalesce(n.name, n.label, n.id)] AS chain, length(p) AS hops,
       c.id AS cascade_id, c.label AS cascade, c.hazard AS hazard, c.root_date AS root_date,
       COLLECT { MATCH (c)-[:ROOTED_AT]->(f:Firm) RETURN f.name } AS roots,
       [n IN nodes(p) | n {.*, kind: labels(n)[0]}] AS nodes,
       [x IN relationships(p) | x {.*, type: type(x)}] AS rels
LIMIT 5;

// ---- Q2  "What else used it?"  (reach from the root) ----------------------
MATCH (c:Cascade {id: $cascade})<-[:PART_OF]-(r:Recall)-[:COVERS]->(p:Product), (r)-[:ISSUED_BY]->(f:Firm)
OPTIONAL MATCH (p)-[:SOLD_AS]->(b:Brand)
OPTIONAL MATCH (b)-[:STORE_BRAND_OF]->(s:Retailer)
RETURN r.announced AS announced, f.name AS firm, p.name AS product, b.name AS brand, s.name AS store,
       COLLECT { MATCH (r)-[:NAMES_BRAND]->(x:Brand) RETURN x.name } AS recall_brands, r.source AS source
ORDER BY announced, firm, product LIMIT 200;

// ---- Q3  "What reached my store within this announcement date range?" -----
// Retailer reach is recall-level (NAMES_BRAND), because most rows don't tie brands
// to individual products. Filters on the company announcement date: the seed has
// no FDA posting dates yet. Pass $from and $through as ISO date strings.
MATCH (s:Retailer {name: $store})<-[:STORE_BRAND_OF]-(b:Brand)<-[:NAMES_BRAND]-(r:Recall)-[:PART_OF]->(c:Cascade)
WHERE r.announced >= date($from) AND r.announced <= date($through)
MATCH (r)-[:COVERS]->(p:Product)
// A product-level SOLD_AS beats the recall-level brand list: if the product is tied
// to brands and none is this one, drop it (e.g. FCF Cilantro Dressing is TJ, not H-E-B).
WITH c, b, r, p, EXISTS { (p)-[:SOLD_AS]->(b) } AS direct
WHERE direct OR NOT EXISTS { (p)-[:SOLD_AS]->(:Brand) }
RETURN c.title AS cascade, b.name AS brand, p.name AS product,
       CASE WHEN direct THEN 'product' ELSE 'recall names brand' END AS link,
       r.announced AS announced, r.fda_posted AS fda_posted
ORDER BY announced, product LIMIT 100;

// ---- Q4  "Who keeps showing up?"  (repeat intermediaries) ------------------
// Only firms the table names (basis 'table'); firms guessed from notice titles are left out.
MATCH (f:Firm)<-[i:ISSUED_BY]-(:Recall)-[:PART_OF]->(c:Cascade)
WHERE i.basis = 'table'
WITH f, collect(DISTINCT c.id) AS cascades
WHERE size(cascades) > 1
RETURN f.name AS firm, cascades ORDER BY size(cascades) DESC, firm LIMIT 50;

// ---- Q5  "Is this thing in my cart affected?"  (full-text lookup) ----------
// BM25, no stemming: "dressings" will not match "dressing".
CALL {
  MATCH (p:Product)
  SEARCH p IN (FULLTEXT INDEX product_text FOR $q LIMIT 10) SCORE AS score
  WITH p, score WHERE NOT ($q =~ '^[0-9][0-9 .-]*$')
  OPTIONAL MATCH (pkg:Package)-[:OF]->(p)
  RETURN p, pkg, score, 'product name' AS matched_field
  UNION ALL
  MATCH (pkg:Package)-[:OF]->(p:Product)
  WHERE pkg.code_key = replace(replace(replace($q, '.', ''), '-', ''), ' ', '')
     OR (pkg.lot_prefix IS NOT NULL AND toUpper($q) STARTS WITH pkg.lot_prefix)
  RETURN p, pkg, 1000 AS score,
         CASE WHEN pkg.code_key = replace(replace(replace($q, '.', ''), '-', ''), ' ', '')
              THEN 'package code' ELSE 'lot prefix' END AS matched_field
}
WITH p, pkg, matched_field, max(score) AS score ORDER BY score DESC
WITH p, pkg, max(score) AS score, collect(matched_field) AS matched_fields
OPTIONAL MATCH (pkg)<-[:LISTS_PACKAGE]-(r:Recall)-[:PART_OF]->(c:Cascade)
OPTIONAL MATCH (p)-[sa:SAME_AS]-(twin:Product)
RETURN p.id AS product_id, p.name AS product, score, matched_fields, pkg.id AS package_id, pkg.item AS item, pkg.size AS size, pkg.upc AS upc,
       pkg.code AS code, pkg.code_type AS code_type, pkg.lot_prefix AS lot_prefix,
       pkg.use_by_start AS use_by_start, pkg.use_by_end AS use_by_end, pkg.date_codes AS date_codes,
       pkg.date_location AS date_location, pkg.scope AS scope, pkg.source AS source, r.announced AS announced,
       r.id AS recall_id, c.id AS cascade_id,
       twin.name AS same_as, sa.status AS same_as_status, sa.basis AS same_as_basis,
       sa.source AS same_as_source, sa.source_b AS same_as_other_source
ORDER BY score DESC, product, announced, size;

// ---- Q6  "Beyond the table": enforcement records in a cascade from firms the FDA table doesn't list
// IN_CASCADE.status: 'documented' (table links the event, or the record names the root supplier)
// or 'suspected' (record mentions only the ingredient within the date window).
MATCH (c:Cascade {id: $cascade})<-[k:IN_CASCADE]-(e:Enforcement)-[:ISSUED_BY]->(f:Firm)
// Also skip records a table row already links to (e.g. event 90285: the Coblentz notice is filed as Walnut Creek Chocolate).
// Comments must sit on their own lines: the runners strip // lines, then join each statement onto one line.
WHERE NOT EXISTS { (f)<-[:ISSUED_BY]-(:Recall)-[:PART_OF]->(c) }
  AND NOT EXISTS { (:Recall)-[:REPORTED_AS]->(e) }
RETURN f.name AS firm, k.status AS status, k.basis AS basis, count(e) AS records,
       min(e.initiated) AS first_initiated, collect(e.recall_number)[0..3] AS sample
ORDER BY status, records DESC, firm LIMIT 50;
