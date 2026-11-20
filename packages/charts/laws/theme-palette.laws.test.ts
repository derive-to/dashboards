import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { THEMES } from "../src/theme";

const root = new URL("../../../", import.meta.url);
const audit = fileURLToPath(new URL(".agents/skills/ux-audit/references/contrast.py", root));
const css = readFileSync(new URL("packages/react/theme.css", root), "utf8");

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

it("holds every series at 3:1 for a viewer who asks for more contrast", () => {
	const result = audited({
		...drawn("light", written(THEMES.light["--dd-surface"], 3), 3),
		...drawn("dark", written(THEMES.dark["--dd-surface"], 4), 3),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

it("uses the exported palette in the dashboard's themes, then the more-contrast palettes", () => {
	for (const name of SERIES) {
		const [systemDark, dark, light, strong, strongDark, strongSystemDark] = declared(name);
		// The system and explicit dark overrides precede the light :root palette.
		expect([systemDark, dark, light]).toEqual([
			exported(THEMES.dark).series[name],
			exported(THEMES.dark).series[name],
			exported(THEMES.light).series[name],
		]);
		expect(strongSystemDark).toBe(strongDark);
		expect(declared(name)).toHaveLength(6);
		expect(strong).not.toBe(light);
	}
});
