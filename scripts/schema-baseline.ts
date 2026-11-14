// Writes packages/core/test/fixtures/schema-baseline.json: the tables as this release has them,
// stamped with the release. `pnpm version-packages` runs it after `changeset version`, so every release
// is the baseline the next one is checked against; the schema test fails when the stamp and the
// package's version differ. Before 1.0, a release that means to break the schema runs it by hand.
//
//   pnpm schema:baseline
import { readFileSync, writeFileSync } from "node:fs";
import { TABLES } from "../packages/core/src/store/schema.ts";

// The release is the published package's version: core itself is private and never versioned.
const core = new URL("../packages/derive-dashboards/package.json", import.meta.url);
const parsed: unknown = JSON.parse(readFileSync(core, "utf8"));
const version =
	typeof parsed === "object" && parsed !== null ? String(Reflect.get(parsed, "version")) : "";
const out = new URL("../packages/core/test/fixtures/schema-baseline.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ release: version, tables: TABLES }, null, "\t")}\n`);
console.log(`Wrote ${out.pathname} for ${version}`);
