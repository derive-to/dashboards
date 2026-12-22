import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { barChart, measure, THEMES } from "@derive-to/dashboards-charts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Chart } from "../src/index";

// A host that themes its page with the charts' `THEMES` alone, and gives a chart no caption:
// the chart's box still draws a focus ring in a colour those themes give, at 3:1 on the surface
// in both, and its reader's table still has a name.

afterEach(cleanup);

// Tests run from the package's folder, as every test here reads its files.
const audit = join(process.cwd(), "../../.agents/skills/ux-benchmark/references/contrast.py");
const css = readFileSync(join(process.cwd(), "chart.css"), "utf8");

/** The colour the focus ring's outline falls back to last: the last token it names. */
function lastRingToken(): string {
	const rule = /\.dd-chart:focus-visible \{([^}]*)\}/u.exec(css)?.[1] ?? "";
	const outline = /outline: ([^;]*);/u.exec(rule)?.[1] ?? "";
	const tokens = [...outline.matchAll(/var\((--dd-[a-z0-9-]+)/gu)].map((match) => String(match[1]));
	return tokens.at(-1) ?? "";
}

/** A summary's first sentence, less its full stop. */
const firstSentence = (summary: string) => /^.+?(?=\.(?:\s|$))/u.exec(summary)?.[0] ?? "";

/** What the colour audit says of the ring in a colour, as a mark at 3:1 on each theme's surface. */
function audited(token: string) {
	const themes: Readonly<Record<string, Readonly<Record<string, string>>>> = THEMES;
	const marks = Object.fromEntries(
		Object.entries(themes).map(([name, theme]) => [
			name,
			{ surface: String(theme["--dd-surface"]), marks: { [token]: String(theme[token]) } },
		]),
	);
	const dir = mkdtempSync(join(tmpdir(), "dd-ring-"));
	try {
		const input = join(dir, "ring.json");
		writeFileSync(input, JSON.stringify(marks));
		return execFileSync("python3", ["-B", audit, input], { encoding: "utf8" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe("a chart themed by THEMES alone", () => {
	it("draws its focus ring in a colour both themes give, at 3:1 on the surface", () => {
		const last = lastRingToken();
		expect(Object.keys(THEMES.light)).toContain(last);
		expect(Object.keys(THEMES.dark)).toContain(last);
		expect(audited(last)).toMatch(/\n0 failure\(s\)/u);
	});
});

describe("a chart given no caption", () => {
	it("names its reader's table by the first sentence of its summary", () => {
		const rows = [
			{ label: "Pro", value: 48_200 },
			{ label: "Team", value: 31_900 },
		];
		const scene = barChart(
			rows,
			{ measure: measure("Revenue", { currency: "USD" }) },
			{ width: 400, height: 200, measure: () => 10 },
		);
		render(<Chart draw={() => scene} width={400} height={200} />);
		const first = firstSentence(scene.summary);
		expect(first).toBe("Bar chart of Revenue, 2 rows");
		expect(screen.getByRole("table", { name: first })).not.toBeNull();
	});
});
