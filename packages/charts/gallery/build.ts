import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bars } from "./bars";
import { funnel } from "./funnel";
import { lines } from "./lines";
import { multiples } from "./multiples";
import { page } from "./page";
import { scatter } from "./scatter";
import { tiles } from "./tiles";

// Builds the gallery: every chart kind on sample data, as one HTML file with no dependencies.
// `pnpm --filter @derive-to/dashboards-charts gallery [out.html]`.

const out = resolve(process.argv[2] ?? "gallery/dist/index.html");
const theme =
	process.argv[3] === "light" || process.argv[3] === "dark" ? process.argv[3] : undefined;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
	out,
	page(
		{
			title: "Derive Charts",
			...(theme === undefined ? {} : { theme }),
			lead: "Charts that know what the numbers mean. Every picture here is laid out by pure functions on D3 scales and shapes, with no DOM, from data that says its unit, its grain and whether a period is still running.",
		},
		[tiles, lines, bars, multiples, scatter, funnel],
	),
);
process.stdout.write(`${out}\n`);
