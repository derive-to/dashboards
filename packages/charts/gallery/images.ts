import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { paintCss, renderSvg, SURFACE, THEMES } from "../src/index";
import { flow } from "./flow";
import { roomOf, type Section } from "./page";
import { parts } from "./parts";
import { rings } from "./rings";
import { slopes } from "./slope";
import { stack } from "./stack";
import { swarm } from "./swarm";
import { tiles } from "./tiles";
import { treemap } from "./treemap";

// Draws one gallery card of each of the eleven kinds the docs show beside their sections
// (`docs/react.md`, "Parts, stacks, treemaps, flows and swarms" and "Chords, looms, slopes,
// intervals, densities, calendars and rings") as a picture that stands alone: every colour
// written out from the light theme, on its surface with a card's room round it, no key on a
// mark. Run from packages/charts: `pnpm images [out dir]`, docs/images by default.

/** The room round a picture, as a gallery card has inside its edge. */
const ROOM = 20;

/** Text as SVG writes it. */
const safe = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * A picture with room round it on the theme's surface, titled: the picture is set inside, moved
 * in by the room, and keeps its own summary for a screen reader.
 */
function framed(svg: string, at: { width: number; height: number; title: string }): string {
	const width = String(at.width + 2 * ROOM);
	const height = String(at.height + 2 * ROOM);
	const surface = paintCss(SURFACE, THEMES.light);
	const inner = svg.replace("<svg", `<svg x="${String(ROOM)}" y="${String(ROOM)}"`);
	const size = `width="${width}" height="${height}"`;
	return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${width} ${height}"><title>${safe(at.title)}</title><rect ${size} fill="${surface}"/>${inner}</svg>`;
}

/** The card each kind is shown by, by its title in its gallery section. */
const SHOWN: readonly [file: string, section: Section, title: string][] = [
	["parts", parts, "Labels on the parts"],
	["stack", stack, "Stacked, totals at the ends"],
	["treemap", treemap, "Which few parts are most of it"],
	["flow", flow, "Where the cancels went"],
	["swarm", swarm, "Sized, and coloured by row"],
	["chord", rings, "Who moved, and who gained"],
	["loom", rings, "A loom from last year to this"],
	["slope", slopes, "The order then, the order now"],
	["interval", slopes, "Clear of the line, or not settled"],
	["density", swarm, "Two spreads, one over the other"],
	["calendar", tiles, "A quarter, a block for each month"],
];

const out = resolve(process.argv[2] ?? "../../docs/images");
mkdirSync(out, { recursive: true });
for (const [file, section, title] of SHOWN) {
	const card = section.cards.find((one) => one.title === title);
	if (card === undefined) throw new Error(`No card "${title}" in ${section.title}.`);
	const scene = card.draw(roomOf(card));
	const svg = framed(renderSvg(scene, { theme: THEMES.light, markKeys: false }), {
		width: scene.width,
		height: scene.height,
		title: `${section.title}: ${card.title}`,
	});
	const path = join(out, `${file}.svg`);
	writeFileSync(path, `${svg}\n`);
	process.stdout.write(`${path} ${String(Buffer.byteLength(svg))} bytes\n`);
}
