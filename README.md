# Same Batch

> Two grocery products from two different stores. What did they have in common?

Same Batch traces food recalls through their supply chain: one recalled ingredient, the processors who used it, the brands and stores it reached, and what to check on the package. It runs entirely in your browser on [Relate](https://relatedb.ai), an embedded graph database.

**Status:** early build for the Relate by Neo4j hackathon (Nov 11 – Dec 11, 2026).

## Try it
_TODO: GitHub Pages link._

## What it answers
- **What did these have in common?** Shortest path between two products to their shared upstream supplier.
- **What else used it?** Everything a cascade reached, with the notice behind every link.
- **What reached my store, and when did it become public?** Store view with a date slider.
- **Who keeps showing up?** Processors and store brands that recur across cascades.
- **Is this thing affected?** Search a product; see size, UPC, use-by range, and where the date is printed.

## Run it locally
_TODO_

## Data sources
- FDA Major Product Recalls downstream tables and linked company notices
- openFDA food enforcement reports (weekly)

All public, no API keys.

## Relate capabilities used
_TODO: list as built (WASM/OPFS, path selectors, full-text SEARCH, CLI in CI, MCP, …)._

## Third-party and AI tools
_TODO: disclose libraries, and AI assistance (Claude, ChatGPT) used for ideation, code, and data extraction._

## License
_TODO: choose MIT or Apache-2.0._
