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

/** The colour of a translucent area over its theme's surface, in displayed sRGB. */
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

it("keeps all six series distinguishable as lines and filled areas in both themes", () => {
	const themes = Object.fromEntries(
		Object.entries(THEMES).flatMap(([name, theme]) =>
			[1, MARK.areaFill].map((alpha) => {
				const surface = theme["--dd-surface"];
				const marks = Object.fromEntries(
					Object.entries(theme)
						.filter(([key]) => key.startsWith("--dd-series-"))
						.map(([key, color]) => [key, composite(color, surface, alpha)]),
				);
				return [name + String(alpha), { surface, marks, series: Object.keys(marks) }];
			}),
		),
	);
	const dir = mkdtempSync(join(tmpdir(), "dd-palette-"));
	try {
		const input = join(dir, "themes.json");
		writeFileSync(input, JSON.stringify(themes));
		const result = execFileSync("python3", ["-B", audit, input], { encoding: "utf8" });
		expect(result).toMatch(/\n0 failure\(s\)/u);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it("uses the exported palette in the light, system-dark and explicit-dark dashboard themes", () => {
	for (const [name, light] of Object.entries(THEMES.light).filter(([key]) =>
		key.startsWith("--dd-series-"),
	)) {
		const dark = Object.entries(THEMES.dark).find(([key]) => key === name)?.[1];
		const declarations = [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]+);`, "gu"))].map(
			(match) => match[1],
		);
		// The system and explicit dark overrides precede the light :root palette.
		expect(declarations).toEqual([dark, dark, light]);
	}
});
