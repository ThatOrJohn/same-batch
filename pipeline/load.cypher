// Schema + load for pipeline/load_params.json, bound as $seed.
// CLI:     relate query --database ./graph.rl --fetch-params seed=pipeline/load_params.json < pipeline/load.cypher
// Browser: site/spike/worker.js runs each statement with {seed}. Each one commits alone there.
// Firms and brands are keyed by names.key(); `name` is the display spelling, `aliases` every spelling seen.

CREATE CONSTRAINT firm_key IF NOT EXISTS FOR (f:Firm) REQUIRE f.key IS UNIQUE;
CREATE CONSTRAINT brand_key IF NOT EXISTS FOR (b:Brand) REQUIRE b.key IS UNIQUE;
CREATE CONSTRAINT retailer_name IF NOT EXISTS FOR (s:Retailer) REQUIRE s.name IS UNIQUE;
CREATE CONSTRAINT cascade_id IF NOT EXISTS FOR (c:Cascade) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT recall_id IF NOT EXISTS FOR (r:Recall) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT product_id IF NOT EXISTS FOR (p:Product) REQUIRE p.id IS UNIQUE;
CREATE FULLTEXT INDEX product_text IF NOT EXISTS FOR (p:Product) ON EACH [p.name];

UNWIND $seed.firms AS f
MERGE (x:Firm {key: f.key})
SET x.name = f.name, x.aliases = f.aliases;

UNWIND $seed.brands AS b
MERGE (x:Brand {key: b.key})
SET x.name = b.name, x.aliases = b.aliases;

UNWIND $seed.cascades AS c
MERGE (x:Cascade {id: c.id})
SET x.label = c.label, x.title = c.title, x.hazard = c.hazard, x.source = c.source, x.root_date = date(c.root_date),
    x.root_basis = c.root_basis, x.root_date_basis = c.root_date_basis,
    x.current_as_of = date(c.current_as_of), x.archived = c.archived
WITH x, c
UNWIND c.roots AS rk
MATCH (f:Firm {key: rk})
MERGE (x)-[e:ROOTED_AT]->(f)
SET e.source = c.source, e.basis = c.root_basis, e.published = date(c.root_date);

UNWIND $seed.recalls AS r
MATCH (c:Cascade {id: r.cascade})
MERGE (x:Recall {id: r.id})
SET x.announced = date(r.announced), x.fda_posted = date(r.fda_posted), x.source = r.source,
    x.page = r.page, x.title = r.title, x.enforcement_url = r.enforcement_url,
    x.brand_text = r.brand_text, x.root_firm = r.root_firm
MERGE (x)-[e:PART_OF]->(c)
SET e.source = r.page, e.published = date(r.announced);

UNWIND $seed.recalls AS r
WITH r WHERE r.firm IS NOT NULL
MATCH (x:Recall {id: r.id}), (f:Firm {key: r.firm})
MERGE (x)-[e:ISSUED_BY]->(f)
SET e.source = r.page, e.published = date(r.announced), e.basis = r.firm_basis;

UNWIND $seed.recalls AS r
MATCH (x:Recall {id: r.id})
UNWIND r.products AS p
MERGE (y:Product {id: p.id})
SET y.name = p.name
MERGE (x)-[e:COVERS]->(y)
SET e.source = r.page, e.published = date(r.announced);

UNWIND $seed.recalls AS r
MATCH (x:Recall {id: r.id})
UNWIND r.brands AS bk
MATCH (b:Brand {key: bk})
MERGE (x)-[e:NAMES_BRAND]->(b)
SET e.source = r.page, e.published = date(r.announced);

UNWIND $seed.recalls AS r
WITH r WHERE r.product_brand IS NOT NULL
MATCH (b:Brand {key: r.product_brand})
UNWIND r.products AS p
MATCH (y:Product {id: p.id})
MERGE (y)-[e:SOLD_AS]->(b)
SET e.source = r.page, e.published = date(r.announced), e.basis = 'only brand listed on recall row';

UNWIND $seed.owners AS o
MATCH (b:Brand {key: o.brand})
MERGE (s:Retailer {name: o.retailer})
MERGE (b)-[e:STORE_BRAND_OF]->(s)
SET e.basis = o.basis;

UNWIND $seed.packages AS k
MATCH (r:Recall {id: k.recall})-[:COVERS]->(y:Product {id: k.product}), (b:Brand {key: k.brand})
MERGE (y)-[e:SOLD_AS]->(b)
SET e.source = k.source, e.basis = 'package notice names brand', e.published = r.announced
MERGE (g:Package {id: k.id})
SET g.item = k.item, g.upc = k.upc, g.code = k.code, g.code_key = k.code_key, g.code_type = k.code_type,
    g.date_codes = k.date_codes, g.lot_prefix = k.lot_prefix, g.scope = k.scope, g.size = k.size, g.use_by_start = date(k.use_by_start), g.use_by_end = date(k.use_by_end),
    g.date_location = k.date_location, g.source = k.source
MERGE (g)-[o:OF]->(y)
SET o.source = k.source, o.published = r.announced
MERGE (r)-[n:LISTS_PACKAGE]->(g)
SET n.source = k.source, n.published = r.announced;

UNWIND $seed.same_as AS s
MATCH (a:Product {id: s.a}), (b:Product {id: s.b})
MERGE (a)-[e:SAME_AS]->(b)
SET e.status = s.status, e.basis = s.basis, e.source = s.source, e.source_b = s.source_b;

CREATE CONSTRAINT enforcement_id IF NOT EXISTS FOR (e:Enforcement) REQUIRE e.recall_number IS UNIQUE;
CREATE FULLTEXT INDEX enforcement_product_text IF NOT EXISTS FOR (e:Enforcement) ON EACH [e.product];
CREATE FULLTEXT INDEX enforcement_code_text IF NOT EXISTS FOR (e:Enforcement) ON EACH [e.code_info];

UNWIND $seed.enforcement AS e
MERGE (x:Enforcement {recall_number: e.recall_number})
SET x.event_id = e.event_id, x.firm_name = e.firm_name, x.product = e.product, x.code_info = e.code_info,
    x.reason = e.reason, x.classification = e.classification, x.status = e.status,
    x.distribution = e.distribution, x.quantity = e.quantity, x.initiated = date(e.initiated),
    x.classified = date(e.classified), x.reported = date(e.reported), x.source = e.source
WITH x, e
MATCH (f:Firm {key: e.firm})
MERGE (x)-[i:ISSUED_BY]->(f)
SET i.source = e.source, i.basis = 'openFDA recalling_firm', i.published = date(e.reported);

UNWIND $seed.enforcement AS e
MATCH (x:Enforcement {recall_number: e.recall_number})
UNWIND e.cascades AS m
MATCH (c:Cascade {id: m.cascade})
MERGE (x)-[k:IN_CASCADE]->(c)
SET k.status = m.status, k.basis = m.basis, k.source = e.source, k.published = date(e.reported);

UNWIND $seed.reported_as AS a
MATCH (r:Recall {id: a.recall}), (x:Enforcement {recall_number: a.enf})
MERGE (r)-[k:REPORTED_AS]->(x)
SET k.status = a.status, k.basis = a.basis;
