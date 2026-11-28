// Lookup queries the page needs around the six demo queries (Q1–Q6 live in
// pipeline/queries.cypher and are run by name). Values always go in as $parameters.
export const SQ = {
  stats: `MATCH (n) WHERE NOT n:Meta UNWIND labels(n) AS l RETURN l, count(*) AS n`,

  products: `
    MATCH (p:Product)<-[:COVERS]-(r:Recall)-[:PART_OF]->(c:Cascade)
    OPTIONAL MATCH (r)-[:ISSUED_BY]->(f:Firm)
    RETURN p.id AS id, p.name AS name, max(r.announced) AS latest, collect(DISTINCT f.name)[0] AS firm,
           collect(DISTINCT c.id) AS cascades,
           COLLECT { MATCH (p)-[:SOLD_AS]->(b:Brand) RETURN b.name } AS brands
    ORDER BY toLower(name), firm`,

  cascades: `
    MATCH (c:Cascade)
    RETURN c.id AS id, c.label AS label, c.title AS title, c.hazard AS hazard, c.source AS source,
           c.root_date AS root_date, c.root_basis AS root_basis, c.root_date_basis AS root_date_basis,
           c.current_as_of AS current_as_of, c.archived AS archived,
           COLLECT { MATCH (c)-[:ROOTED_AT]->(f:Firm) RETURN f.name } AS roots,
           COUNT { (c)<-[:PART_OF]-(:Recall) } AS recalls,
           COUNT { (c)<-[:IN_CASCADE]-(:Enforcement) } AS enforcement,
           COLLECT { MATCH (c)<-[:PART_OF]-(r:Recall) RETURN min(r.announced) }[0] AS first_recall,
           COLLECT { MATCH (c)<-[:PART_OF]-(r:Recall) RETURN max(r.announced) }[0] AS latest_recall
    ORDER BY coalesce(root_date, first_recall) DESC`,

  retailers: `
    MATCH (s:Retailer)<-[:STORE_BRAND_OF]-(b:Brand)
    RETURN s.name AS name, collect(b.name) AS brands ORDER BY name`,

  firstDate: `MATCH (r:Recall) RETURN min(r.announced) AS lo, max(r.announced) AS hi`,

  // Firm, date and notice for the recalls on a Q1 path; brand/store for its products.
  recallInfo: `
    MATCH (r:Recall) WHERE r.id IN $ids
    OPTIONAL MATCH (r)-[i:ISSUED_BY]->(f:Firm)
    RETURN r.id AS id, f.name AS firm, i.basis AS firm_basis, r.announced AS announced,
           r.source AS source, r.title AS title,
           COLLECT { MATCH (r)-[:NAMES_BRAND]->(b:Brand) RETURN b.name } AS brands`,
  productInfo: `
    MATCH (p:Product) WHERE p.id IN $ids
    OPTIONAL MATCH (p)-[s:SOLD_AS]->(b:Brand)
    OPTIONAL MATCH (b)-[:STORE_BRAND_OF]->(st:Retailer)
    RETURN p.id AS id, p.name AS name, b.name AS brand, s.basis AS brand_basis, st.name AS store`,

  // A scanned barcode in enforcement code text, however the report spaces it ($pattern
  // comes from barcode.js and contains only digits and fixed syntax).
  enforcementCode: `
    MATCH (e:Enforcement) WHERE e.code_info =~ $pattern
    OPTIONAL MATCH (e)-[k:IN_CASCADE]->(c:Cascade)
    RETURN e.recall_number AS recall_number, e.firm_name AS firm, e.product AS product,
           e.code_info AS code_info, e.classification AS classification, e.status AS status,
           e.initiated AS initiated, e.reported AS reported, e.source AS source,
           c.id AS cascade_id, c.label AS cascade, k.status AS link_status, k.basis AS link_basis,
           ['code information'] AS matched_fields
    ORDER BY e.initiated DESC, recall_number, cascade_id LIMIT 12`,

  // Field-specific indexes identify where each enforcement text hit occurred.
  enforcementSearch: `
    CALL {
      MATCH (e:Enforcement)
      SEARCH e IN (FULLTEXT INDEX enforcement_product_text FOR $q LIMIT 12) SCORE AS score
      RETURN e, score, 'product description' AS matched_field
      UNION ALL
      MATCH (e:Enforcement)
      SEARCH e IN (FULLTEXT INDEX enforcement_code_text FOR $q LIMIT 12) SCORE AS score
      RETURN e, score, 'code information' AS matched_field
    }
    WITH e, max(score) AS score, collect(matched_field) AS matched_fields
    ORDER BY score DESC, e.recall_number LIMIT 12
    OPTIONAL MATCH (e)-[k:IN_CASCADE]->(c:Cascade)
    RETURN e.recall_number AS recall_number, e.firm_name AS firm, e.product AS product,
           e.code_info AS code_info, e.classification AS classification, e.status AS status,
           e.initiated AS initiated, e.reported AS reported, e.source AS source,
           c.id AS cascade_id, c.label AS cascade, k.status AS link_status, k.basis AS link_basis, matched_fields
    ORDER BY score DESC, recall_number, cascade_id`,
};
