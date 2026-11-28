CREATE CONSTRAINT firm_name IF NOT EXISTS FOR (f:Firm) REQUIRE f.name IS UNIQUE;
CREATE CONSTRAINT brand_name IF NOT EXISTS FOR (b:Brand) REQUIRE b.name IS UNIQUE;
CREATE CONSTRAINT retailer_name IF NOT EXISTS FOR (s:Retailer) REQUIRE s.name IS UNIQUE;
CREATE CONSTRAINT cascade_id IF NOT EXISTS FOR (c:Cascade) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT recall_id IF NOT EXISTS FOR (r:Recall) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT product_id IF NOT EXISTS FOR (p:Product) REQUIRE p.id IS UNIQUE;
CREATE FULLTEXT INDEX product_text IF NOT EXISTS FOR (p:Product) ON EACH [p.name];

UNWIND $seed.cascades AS c
MERGE (x:Cascade {id: c.id})
SET x.title = c.title, x.hazard = c.hazard, x.root_date = date(c.root_date), x.source = c.source
MERGE (f:Firm {name: c.root})
MERGE (x)-[e:ROOTED_AT]->(f)
SET e.source = c.source, e.published = date(c.root_date);

UNWIND $seed.recalls AS r
MATCH (c:Cascade {id: r.cascade})
MERGE (x:Recall {id: r.id})
SET x.announced = date(r.announced), x.fda_posted = date(r.fda_posted), x.source = r.source
MERGE (f:Firm {name: r.firm})
MERGE (x)-[e1:PART_OF]->(c)
SET e1.source = r.source, e1.published = date(r.announced)
MERGE (x)-[e2:ISSUED_BY]->(f)
SET e2.source = r.source, e2.published = date(r.announced);

UNWIND $seed.recalls AS r
MATCH (x:Recall {id: r.id})
UNWIND r.products AS p
MERGE (y:Product {id: p.id})
SET y.name = p.name
MERGE (x)-[e:COVERS]->(y)
SET e.source = r.source, e.published = date(r.announced);

UNWIND $seed.recalls AS r
MATCH (x:Recall {id: r.id})
UNWIND r.brands AS bn
MERGE (b:Brand {name: bn})
MERGE (x)-[e:NAMES_BRAND]->(b)
SET e.source = r.source, e.published = date(r.announced);

UNWIND $seed.recalls AS r
WITH r WHERE r.product_brand IS NOT NULL
MATCH (b:Brand {name: r.product_brand})
UNWIND r.products AS p
MATCH (y:Product {id: p.id})
MERGE (y)-[e:SOLD_AS]->(b)
SET e.source = r.source, e.published = date(r.announced), e.basis = 'only brand listed on recall row';

UNWIND $seed.owners AS o
MERGE (b:Brand {name: o.brand})
MERGE (s:Retailer {name: o.retailer})
MERGE (b)-[e:STORE_BRAND_OF]->(s)
SET e.basis = 'well-established store brand';

UNWIND $seed.packages AS k
MATCH (y:Product {id: k.product})
MERGE (b:Brand {name: k.brand})
MERGE (y)-[e:SOLD_AS]->(b)
SET e.source = k.source, e.basis = 'package list names brand'
MERGE (g:Package {upc: k.upc})
SET g.size = k.size, g.use_by_start = date(k.use_by_start), g.use_by_end = date(k.use_by_end),
    g.date_location = k.date_location, g.source = k.source
MERGE (g)-[o:OF]->(y)
SET o.source = k.source;

UNWIND $seed.same_as AS s
MATCH (a:Product {id: s.a}), (b:Product {id: s.b})
MERGE (a)-[e:SAME_AS]->(b)
SET e.status = s.status, e.basis = s.basis, e.source = s.source, e.source_b = s.source_b;
