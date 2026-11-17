import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { type Env, tableMeasure } from "../src/index";
import { bars } from "./bars";
import { funnel } from "./funnel";
import { lines } from "./lines";
import { multiples } from "./multiples";
import { page } from "./page";
import { scatter } from "./scatter";
import { tiles } from "./tiles";

// Builds the gallery: every chart kind on sample data, as one HTML file with no dependencies.
// `pnpm --filter @derive-to/dashboards-charts gallery [out.html]`.

/** The page is 1240 wide with a 12-column grid, 16 between cards and 20 inside each. */
const PAGE = 1240 - 48;
const GAP = 16;
const PAD = 40;

/** The room a chart has in a card that spans some of the grid's columns. */
const card = (span: number, height: number): Env => ({
	width: Math.floor(((PAGE - 11 * GAP) / 12) * span + (span - 1) * GAP - PAD),
	height,
	measure: tableMeasure,
	locale: "en-US",
});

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
		[tiles(card), lines(card), bars(card), multiples(card), scatter(card), funnel(card)],
	),
);
process.stdout.write(`${out}\n`);
