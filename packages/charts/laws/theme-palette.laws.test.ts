import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { strengthOf } from "../src/marks/shade";
import { TINT_WORDS_RULE, tintPaint, WORDS_TURN, wordsOn } from "../src/scene/tint";
import { MARK, THEMES } from "../src/theme";
import { WORD_PAINTS } from "./flow-ground";

const root = new URL("../../../", import.meta.url);
const audit = fileURLToPath(new URL(".agents/skills/ux-benchmark/references/contrast.py", root));
const css = readFileSync(new URL("packages/react/theme.css", root), "utf8");
const chartCss = readFileSync(new URL("packages/charts-react/chart.css", root), "utf8");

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

/** A token's colour laid on a theme's surface at a strength, as a page mixes it (`tintCss`). */
const tinted = (theme: Readonly<Record<string, string>>, paint: string, strength: number) =>
	tintPaint({ tint: paint, strength }, (token) => token, theme).fill;

/** A displayed sRGB colour's three channels, from 0 to 1. */
const channels = (hex: string) =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);

/**
 * How well a text colour reads on a background, by APCA (0.0.98G): its lightness contrast, from
 * 0 to about 106, the same whichever of the two is lighter. WCAG 2's ratio overrates a dark word
 * on a mid-tone colour, and underrates a white one: APCA is what the words' rule is set by.
 */
function apca(text: string, background: string): number {
	const y = (hex: string) => {
		const [r = 0, g = 0, b = 0] = channels(hex).map((c) => c ** 2.4);
		const v = 0.212_672_9 * r + 0.715_152_2 * g + 0.072_175 * b;
		// APCA's soft clamp near black: its exponent is 1.414 by the spec, not the square root of two.
		return v < 0.022 ? v + (0.022 - v) ** (1414 / 1000) : v;
	};
	const [t, b] = [y(text), y(background)];
	const contrast = b > t ? (b ** 0.56 - t ** 0.57) * 1.14 : (t ** 0.62 - b ** 0.65) * 1.14;
	return contrast < 0.1 ? 0 : (contrast - 0.027) * 100;
}

/** The two colours a word on a tint may be written in. */
const WORDS = ["#ffffff", "#161616"] as const;

/** The least a word on a tint reads at, by APCA: over the line for a number read up close. */
const LEAST_WORDS = 50;
/**
 * How far the colour not chosen may read better than the one chosen: near the turn, where the
 * two read alike. Where white's contrast and dark's meet moves a few hundredths of lightness
 * about the turn from one hue to another.
 */
const TURN_SLACK = 7;

/**
 * Words on a tint that do not read: in each theme, on every colour of the palette and Other,
 * at every strength from the palest to the colour itself, each word is white or dark as the
 * rule picks (`wordsOn`), and is below the least, or reads worse than the other colour by more
 * than the turn's slack.
 */
function wordsOff(themes: Readonly<Record<string, Readonly<Record<string, string>>>>) {
	return Object.entries(themes).flatMap(([name, theme]) =>
		[...SERIES, "--dd-other"].flatMap((paint) =>
			Array.from({ length: 47 }, (_v, i) => strengthOf(i / 46)).flatMap((strength) => {
				const background = tinted(theme, paint, strength);
				const chosen = wordsOn({ tint: paint, strength }, theme) ?? "";
				const other = WORDS.find((word) => word !== chosen) ?? "";
				const [reads, against] = [apca(chosen, background), apca(other, background)];
				return reads >= LEAST_WORDS && against - reads <= TURN_SLACK
					? []
					: [
							`${name} ${paint} at ${strength.toFixed(2)}: ${chosen} reads ${reads.toFixed(1)}, ${other} ${against.toFixed(1)}`,
						];
			}),
		),
	);
}

/** A rule's text with its spaces made one, so the stylesheet's layout of it does not count. */
const squeezed = (rule: string) => rule.replaceAll(/\s+/gu, " ").trim();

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

it("writes each word on a shaded mark white or dark, whichever reads better, and never below Lc 50, on every colour at every shade in both themes", () => {
	expect(wordsOff(THEMES)).toEqual([]);
});

it("turns words white where white reads better, at one lightness for every colour", () => {
	// The turn sits where white's contrast and a near-black's meet on a neutral grey.
	// White mixed evenly into black is a grey of that lightness.
	const grey = (l: number) => tinted({ "--dd-surface": "#000000", g: "#ffffff" }, "g", l);
	const meet = Array.from({ length: 101 }, (_v, i) => i / 100).find(
		(l) => apca(WORDS[1], grey(l)) >= apca(WORDS[0], grey(l)),
	);
	expect(Math.abs((meet ?? 0) - WORDS_TURN)).toBeLessThanOrEqual(0.03);
});

it("carries the words' rule in the charts' stylesheet, and the same turn in a table's heat cells", () => {
	expect(squeezed(chartCss)).toContain(squeezed(TINT_WORDS_RULE));
	// Where a security policy drops the inline style that names the tint, the words are read
	// against the surface, as the ink is, and never fall to black.
	expect(TINT_WORDS_RULE).toContain("var(--dd-on, var(--dd-surface))");
	const turns = [...css.matchAll(/clamp\(0\.2, \(([\d.]+) - l\) \* 1000000, 1\)/gu)].map((m) =>
		Number(m[1]),
	);
	expect(turns.length).toBeGreaterThanOrEqual(2);
	expect(new Set(turns)).toEqual(new Set([WORDS_TURN]));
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

it("shades a table's heat cells as a grid shades its cells: from the palest to the colour itself, mixed evenly into the surface, resting or under the pointer", () => {
	const ends = [...css.matchAll(/calc\((\d+)% \+ var\(--dd-heat\) \* (\d+)%\)/gu)].map((shade) => ({
		least: Number(shade[1]) / 100,
		most: (Number(shade[1]) + Number(shade[2])) / 100,
	}));
	expect(ends.length).toBeGreaterThanOrEqual(2);
	expect(ends[0]).toEqual({ least: MARK.palest, most: 1 });
	expect(ends.filter((end) => end.least < MARK.palest || end.most !== 1)).toEqual([]);
	expect(css).toMatch(
		/--dd-heat-fill: color-mix\(\s*in oklab,[^;]+var\(--dd-heat-strength\),\s*var\(--dd-surface\)\s*\)/u,
	);
	// Under the pointer the cell keeps its own shade, which its words are worked out from, and
	// never takes the row's wash: white words on the wash did not read.
	expect(css).toMatch(
		/tr:hover > td\[data-heat="true"\] \{[^}]*background: var\(--dd-heat-fill\);/u,
	);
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

/**
 * The least change of lightness a reader tells apart at a glance between two neighbouring
 * shades. A light colour (the palette's orange) spans less lightness from the surface to itself
 * than a dark one, so its even tenths are the smallest, some 3.6 apart.
 */
const TOLD_APART = 3.5;
/** How much larger one tenth of a ramp's steps of lightness may be than another, and still be even. */
const EVEN = 1.6;

/**
 * Law: a heat grid's shades are told apart, and evenly, in every theme. Each tenth of the way
 * from the palest cell to the deepest is a step of lightness a reader sees, in the light theme
 * and in the dark, and no tenth's step is much larger than another's: the low cells are not
 * bunched together, and neither are the high ones (an ease that spread the low ones once
 * squeezed every cell from 70% to 100% into one shade).
 */
it("steps evenly from a heat grid's palest cell to its deepest, each tenth told apart, in a light and a dark theme", () => {
	const themes: Readonly<Record<string, Readonly<Record<string, string>>>> = THEMES;
	const off = Object.entries(themes).flatMap(([name, theme]) =>
		SERIES.slice(0, 2).flatMap((series) => {
			const shade = (at: number) => lightness(tinted(theme, series, strengthOf(at)));
			const steps = Array.from({ length: 10 }, (_v, i) =>
				Math.abs(shade((i + 1) / 10) - shade(i / 10)),
			);
			const [least, most] = [Math.min(...steps), Math.max(...steps)];
			return least >= TOLD_APART && most <= least * EVEN
				? []
				: [`${name} ${series}: tenths step ${steps.map((step) => step.toFixed(1)).join(", ")}`];
		}),
	);
	expect(off).toEqual([]);
});
