# Feasibility notes (2026-11-28)

Seed: 5 FDA major-recall cascades, 49 downstream recall rows, 42 firms, 41 brands (`poc/seed.json`).

## Verdict
The graph holds up. The payoff is **across** cascades: the same processors and store brands recur year after year.

## Cross-cascade overlaps (computed by poc/build_seed.py)
- Firms in 2 cascades: Fresh Creative Foods (cotija '24, cucumbers '24); Taylor Fresh Foods (cotija '24, jalapeños '26); Dairyland/Hardie's (cucumbers '24, jalapeños '26); JFE/Snowfox, Supreme Produce, Walmart (cucumbers '24 and '25); Albertsons (cotija '24, cucumbers '25).
- Retailers via store brands: Walmart (Marketside, Freshness Guaranteed) 5 of 5; Trader Joe's 3; Sprouts 3; H-E-B 2 (cotija '24, jalapeños '26).
- Same labels under different processors: Created Fresh and Jack and Olive (Bix Produce '23, Coastal Companies '25). Owner unverified.

## Demo facts verified against sources
- H-E-B Poblano Caesar Dressing: 12 oz bottle, UPC 41220.94807, use-by 1/14/2024–3/31/2024, date printed below the label. Source: Fresh Creative Foods product list, https://www.fda.gov/media/176078/download
- Trader Joe's Chicken Enchiladas Verde: TJ notice names Rizo-López as the cotija maker; announced 2/7/2024, FDA posted 2/8/2024. Source: https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/trader-joes-recalls-certain-products-containing-cotija-cheese-because-they-may-be-contaminated
- Root-to-first-downstream lag: cotija 27 days (1/11 → 2/7/2024); jalapeños 17 days; cantaloupe 5; Agrotato cucumbers 4; Bedner cucumbers 2.
- Entity resolution example: TJ notice "Cilantro Salad Dressing" SKU 36420 = FCF list "Trader Joe's Cilantro Dressing" UPC 00003.64201. Same bottle, two notices.

## Corrections to the original draft
- The Bedner page names no distributor, only "its wholesale distributor." Find another source or drop the claim.
- FDA cascade tables have no foodservice entries, hence the shopper persona.

## FDA Major Product Recalls index (page updated 8/21/2026)
https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/major-product-recalls
13 current + 4 archived, all food: jalapeños '26, powdered milk '26, cucumbers '24 (Agrotato) and '25 (Bedner), cotija '24, frozen shrimp Cs-137 '25, prepared pasta meals '25, cantaloupe '23, peanut butter '22, onions '21 (ProSource/Keeler) and '20 (Thomson), Almark hard-boiled eggs, Mann Packing '19; archived McCain '18, Mann '17, DKH cheese '17, frozen vegetables '16.
Seeded: jalapeños '26, cucumbers '24 and '25, cotija '24, cantaloupe '23.

## Known risks
- Seed rows came from a page reader, not a parser. The cantaloupe table looks short. Build a real HTML parser.
- Package detail (size, UPC, use-by, date location) lives mostly in linked PDFs and exists for only a few products per cascade.
- The weekly openFDA feed adds recall records, not supplier links. New links still come from reading notices. Say so in the README.
- Draft queries have never run in Relate.
