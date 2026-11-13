// Writes packages/core/test/fixtures/schema-baseline.json: the tables as this release has them.
// Run it only when a release means to change the schema; the schema test then holds every later
// change to the rule a release follows (add tables, and columns that are nullable or have a
// default; never change or remove one).
//
//   pnpm schema:baseline
import { writeFileSync } from "node:fs";
import { TABLES } from "../packages/core/src/store/schema.ts";

const out = new URL("../packages/core/test/fixtures/schema-baseline.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(TABLES, null, "\t")}\n`);
console.log(`Wrote ${out.pathname}`);
