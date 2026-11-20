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

/** A heat cell at its deepest with a number on it: the first series over the surface, and the ink read on it. */
const deepestCell = (theme: Readonly<Record<string, string>>) => ({
	surface: composite(String(theme["--dd-series-1"]), String(theme["--dd-surface"]), MARK.deepest),
	text: { "--dd-ink": String(theme["--dd-ink"]) },
});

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

it("keeps a heat cell's number readable on its deepest shade, in both themes", () => {
	const result = audited({
		"light deepest cell": deepestCell(THEMES.light),
		"dark deepest cell": deepestCell(THEMES.dark),
	});
	expect(result).toMatch(/\n0 failure\(s\)/u);
});

it("uses the exported palette in the light, system-dark and explicit-dark dashboard themes", () => {
	for (const name of [...SERIES, "--dd-other"]) {
		const light = Object.entries(THEMES.light).find(([key]) => key === name)?.[1];
		const dark = Object.entries(THEMES.dark).find(([key]) => key === name)?.[1];
		// The system and explicit dark overrides precede the light :root palette.
		expect(declared(name)).toEqual([dark, dark, light]);
	}
});
