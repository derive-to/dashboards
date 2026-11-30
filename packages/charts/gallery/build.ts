import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bars } from "./bars";
import { flow } from "./flow";
import { funnel } from "./funnel";
import { lines } from "./lines";
import { multiples } from "./multiples";
import { page } from "./page";
import { parts } from "./parts";
import { rings } from "./rings";
import { scatter } from "./scatter";
import { slopes } from "./slope";
import { stack } from "./stack";
import { swarm } from "./swarm";
import { tiles } from "./tiles";
import { treemap } from "./treemap";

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
		// The rings first, as the showpiece. Then numbers and grids, rows ranked, a whole cut into
		// its parts: one whole, a whole a row, then many parts; then shapes over time and in
		// space, two values to a dot, two to a row, and then one; then a quantity that moves, step
		// by step and then by branch.
		[
			rings,
			tiles,
			lines,
			bars,
			parts,
			stack,
			treemap,
			multiples,
			scatter,
			slopes,
			swarm,
			funnel,
			flow,
		],
	),
);
process.stdout.write(`${out}\n`);
