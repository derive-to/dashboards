import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { MARK, THEMES } from "../src/theme";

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

interface Palette {
	readonly surface: string;
	readonly series: Readonly<Record<string, string>>;
}

/** The six series a theme exports, on its surface. */
const exported = (theme: Readonly<Record<string, string>>): Palette => ({
	surface: String(theme["--dd-surface"]),
	series: Object.fromEntries(SERIES.map((name) => [name, String(theme[name])])),
});

/** The six series the stylesheet declares at one place in its order, on a surface. */
const written = (surface: string, at: number): Palette => ({
	surface,
	series: Object.fromEntries(SERIES.map((name) => [name, String(declared(name).at(at))])),
});

/**
 * A palette as the audit reads it: its six colours as marks held to a floor, every pair
 * compared in normal and simulated colour vision, and the first alone at the audit's 3:1. A
 * line, a column and a band's edge are all drawn in these colours at full strength; a band's
 * fill is a tint of its edge, which says where the band reaches, not which it is.
 */
function drawn(name: string, { surface, series }: Palette, floor: number) {
	return {
		[`${name} series`]: { surface, marks: series, floor, series: Object.keys(series) },
		[`${name} lone series`]: {
			surface,
			marks: Object.fromEntries(Object.entries(series).slice(0, 1)),
		},
	};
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

// A series is named in words beside it (legend, tooltip, table), so its colour need not carry
// the reading alone: 2:1 keeps it visible, and the first, which draws a lone series, keeps 3:1.
it("keeps the six series apart in every colour vision, each at 2:1 and the first at 3:1", () => {
	const result = audited({
		...drawn("light", exported(THEMES.light), 2),
		...drawn("dark", exported(THEMES.dark), 2),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

// The dark palette holds 3:1 as it is, so only the light one has a stronger twin.
it("holds every series at 3:1 for a viewer who asks for more contrast", () => {
	const result = audited({
		...drawn("light", written(THEMES.light["--dd-surface"], 3), 3),
		...drawn("dark", exported(THEMES.dark), 3),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

/** A heat cell at its deepest with a number on it: the first series over the surface, and the ink read on it. */
const deepestCell = (name: string, theme: Readonly<Record<string, string>>, hue: string) => ({
	[`${name} deepest cell`]: {
		surface: composite(hue, String(theme["--dd-surface"]), MARK.deepest),
		text: { "--dd-ink": String(theme["--dd-ink"]) },
	},
});

it("keeps a heat cell's number readable on its deepest shade, in every built-in palette", () => {
	const result = audited({
		...deepestCell("light", THEMES.light, THEMES.light["--dd-series-1"]),
		...deepestCell("dark", THEMES.dark, THEMES.dark["--dd-series-1"]),
		...deepestCell("light, more contrast", THEMES.light, String(declared("--dd-series-1").at(3))),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

it("uses the exported palette in the dashboard's themes, then the more-contrast light palette", () => {
	for (const name of SERIES) {
		const [systemDark, dark, light, strong] = declared(name);
		// The system and explicit dark overrides precede the light :root palette.
		expect([systemDark, dark, light]).toEqual([
			exported(THEMES.dark).series[name],
			exported(THEMES.dark).series[name],
			exported(THEMES.light).series[name],
		]);
		expect(declared(name)).toHaveLength(4);
		expect(strong).not.toBe(light);
	}
});
