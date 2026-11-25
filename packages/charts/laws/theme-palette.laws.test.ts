import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { strengthOf } from "../src/marks/shade";
import { MARK, THEMES } from "../src/theme";
import { WORD_PAINTS } from "./flow-ground";

const root = new URL("../../../", import.meta.url);
const audit = fileURLToPath(new URL(".agents/skills/ux-audit/references/contrast.py", root));
const css = readFileSync(new URL("packages/react/theme.css", root), "utf8");

/** A colour at some strength over a surface, in displayed sRGB. */
function composite(color: string, surface: string, alpha: number) {
	const channels = [1, 3, 5].map((at) => {
		const ink = Number.parseInt(color.slice(at, at + 2), 16);
		const bg = Number.parseInt(surface.slice(at, at + 2), 16);
		return Math.round(ink * alpha + bg * (1 - alpha))
			.toString(16)
			.padStart(2, "0");
	});
	return "#" + channels.join("");
}

const SERIES = Object.keys(THEMES.light).filter((key) => key.startsWith("--dd-series-"));

/** Every colour the stylesheet gives a token, in the order it is written. */
const declared = (name: string) =>
	[...css.matchAll(new RegExp(`${name}: (#[0-9a-f]+);`, "gu"))].map((match) => String(match[1]));

/**
 * A theme as the audit reads it: its six series and Other as marks at 3:1 on the surface,
 * every pair of them compared in normal and simulated colour vision. A line, a column and a
 * band's edge are drawn in these colours at full strength; a band's fill is a tint of its
 * edge, which says where the band reaches, not which it is.
 */
function drawn(theme: Readonly<Record<string, string>>) {
	const names = [...SERIES, "--dd-other"];
	return {
		surface: String(theme["--dd-surface"]),
		marks: Object.fromEntries(names.map((name) => [name, String(theme[name])])),
		series: names,
	};
}

/**
 * Heat cells at their deepest with a number on them, as the audit reads them: a series over
 * the surface at the strength a grid stops at, and the ink read on it. A grid's own colour and
 * its negative are the palette's first two unless it is told a slot, and go deeper than the
 * strength every colour of the six is held to.
 */
function deepestCells(name: string, theme: Readonly<Record<string, string>>) {
	const cell = (series: string, strength: number) => ({
		surface: composite(String(theme[series]), String(theme["--dd-surface"]), strength),
		text: { "--dd-ink": String(theme["--dd-ink"]) },
	});
	return Object.fromEntries<ReturnType<typeof cell>>([
		...SERIES.slice(0, 2).map(
			(series) => [`${name} ${series} own`, cell(series, MARK.deepest)] as const,
		),
		...SERIES.map((series) => [`${name} ${series} any`, cell(series, MARK.deepestAny)] as const),
		...SERIES.map(
			(series, at) =>
				[`${name} ${series} own place`, cell(series, Number(MARK.deepestBy[at]))] as const,
		),
	]);
}

/** What the colour audit says of these themes. */
function audited(themes: Readonly<Record<string, unknown>>) {
	const dir = mkdtempSync(join(tmpdir(), "dd-palette-"));
	try {
		const input = join(dir, "themes.json");
		writeFileSync(input, JSON.stringify(themes));
		return execFileSync("python3", ["-B", audit, input], { encoding: "utf8" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

it("holds the six series and Other at 3:1 and keeps every pair apart in every colour vision", () => {
	const result = audited({ light: drawn(THEMES.light), dark: drawn(THEMES.dark) });
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

it("keeps a heat cell's number readable on its deepest shade, in every colour a grid may wear", () => {
	const result = audited({
		...deepestCells("light", THEMES.light),
		...deepestCells("dark", THEMES.dark),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

it("writes a flow's words, on their ring of the surface, at 4.5:1 in both themes", () => {
	const words = (theme: Readonly<Record<string, string>>) => ({
		surface: String(theme["--dd-surface"]),
		text: Object.fromEntries(WORD_PAINTS.map((paint) => [paint, String(theme[paint])])),
	});
	const result = audited({ light: words(THEMES.light), dark: words(THEMES.dark) });
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

/**
 * The order the stylesheet writes a token's colours in: system dark, then explicit dark, then
 * light for a series and Other, whose light palette follows the dark overrides; light first
 * for every other token.
 */
const written = (name: string, light: string, dark: string | undefined) =>
	name.startsWith("--dd-series-") || name === "--dd-other"
		? [dark, dark, light]
		: [light, dark, dark];

it("writes every colour of the exported themes in the stylesheet, each in its own theme's block", () => {
	for (const [name, light] of Object.entries(THEMES.light)) {
		const dark = Object.entries(THEMES.dark).find(([key]) => key === name)?.[1];
		expect(declared(name)).toEqual(written(name, light, dark));
	}
});

it("shades a table's heat cells no deeper than a grid's, resting or under the pointer", () => {
	const deepest = [...css.matchAll(/calc\((\d+)% \+ var\(--dd-heat\) \* (\d+)%\)/gu)].map(
		(shade) => (Number(shade[1]) + Number(shade[2])) / 100,
	);
	expect(deepest.length).toBeGreaterThanOrEqual(3);
	expect(Math.max(...deepest)).toBeLessThanOrEqual(MARK.deepest);
});

/** A displayed sRGB colour's lightness, CIE L* from 0 (black) to 100 (white). */
function lightness(hex: string) {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return y > 216 / 24_389 ? 116 * Math.cbrt(y) - 16 : (24_389 / 27) * y;
}

/** The least change of lightness a reader tells apart at a glance between two neighbouring shades. */
const TOLD_APART = 5;

/**
 * Law: a heat grid's low cells are told apart in every theme. The palest cell and one a tenth of
 * the way up the range differ in lightness by a step a reader sees, in the light theme and in
 * the dark, where a hue thinly laid over the surface changes least.
 */
it("tells a heat grid's palest cell from one a tenth up its range, in a light and a dark theme", () => {
	const themes: Readonly<Record<string, Readonly<Record<string, string>>>> = THEMES;
	const steps = Object.entries(themes).flatMap(([name, theme]) =>
		SERIES.slice(0, 2).map((series) => {
			const shade = (at: number) =>
				lightness(
					composite(
						String(theme[series]),
						String(theme["--dd-surface"]),
						strengthOf(at, MARK.deepest),
					),
				);
			return { name: `${name} ${series}`, step: Math.abs(shade(0.1) - shade(0)) };
		}),
	);
	expect(steps.filter((s) => s.step < TOLD_APART)).toEqual([]);
});
