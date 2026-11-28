// Simplified U.S. Census state boundaries distributed by us-atlas (ISC).
import { readFileSync, writeFileSync } from "node:fs";
import { geoAlbersUsa, geoPath } from "d3-geo";
import { feature } from "topojson-client";

const atlas = JSON.parse(readFileSync(new URL("./node_modules/us-atlas/states-10m.json", import.meta.url)));
const codes = "01 AL 02 AK 04 AZ 05 AR 06 CA 08 CO 09 CT 10 DE 11 DC 12 FL 13 GA 15 HI 16 ID 17 IL 18 IN 19 IA 20 KS 21 KY 22 LA 23 ME 24 MD 25 MA 26 MI 27 MN 28 MS 29 MO 30 MT 31 NE 32 NV 33 NH 34 NJ 35 NM 36 NY 37 NC 38 ND 39 OH 40 OK 41 OR 42 PA 44 RI 45 SC 46 SD 47 TN 48 TX 49 UT 50 VT 51 VA 53 WA 54 WV 55 WI 56 WY";
const pairs = codes.match(/\d{2} [A-Z]{2}/g).map(pair => pair.split(" "));
const codeById = new Map(pairs);
const states = feature(atlas, atlas.objects.states).features.filter(state => codeById.has(state.id));
const path = geoPath(geoAlbersUsa().fitExtent([[8, 8], [612, 372]], { type: "FeatureCollection", features: states })).digits(1);
const coordinates = geoPath().digits(4);
writeFileSync(process.argv[2], JSON.stringify(states.map(state => ({
  code: codeById.get(state.id), name: state.properties.name, shape: path(state), boundary: coordinates(state)
}))));
