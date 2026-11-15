// The prebuilt filter bar (derive-dashboards/filter-bar) is the shadcn registry item compiled for
// apps without Tailwind or shadcn. Its source is the registry file with imports pointed at the
// package's own copies. `--check` fails when the copy has drifted from the registry source.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const source = await readFile(join(root, "registry/filter-bar/filter-bar.tsx"), "utf8");
const body = source.replace(/^(\/\/.*\n)+/u, "");
const copy = `// Generated from registry/filter-bar/filter-bar.tsx by scripts/sync-filter-bar.mjs. Do not edit.
${body
	.replaceAll('from "@/components/ui/', 'from "./ui/')
	.replaceAll('from "derive-dashboards/react"', 'from "@derive-to/dashboards-react"')
	.replaceAll('from "derive-dashboards/core"', 'from "@derive-to/dashboards-core"')}`;
const target = join(root, "packages/filter-bar/src/filter-bar.tsx");
if (process.argv.includes("--check")) {
	const current = await readFile(target, "utf8").catch(() => "");
	if (current !== copy) {
		console.error(
			"packages/filter-bar/src/filter-bar.tsx is out of date: run node scripts/sync-filter-bar.mjs",
		);
		process.exit(1);
	}
} else await writeFile(target, copy);
