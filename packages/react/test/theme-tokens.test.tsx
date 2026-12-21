import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { theme } from "./stylesheet";

it("read every variable the guide offers a skin", () => {
	// A row of the skin table names its variables in its first cell; `to` is a run of series.
	const guide = readFileSync(join(process.cwd(), "../../docs/react.md"), "utf8");
	const rows = guide.split("\n").filter((line) => line.startsWith("| `--dd-"));
	const offered = rows.flatMap((row) => String(row.split("|")[1]).match(/--dd-[a-z0-9-]+/gu));
	expect(offered).toContain("--dd-number-size");
	// The chart packages read these two kinds themselves, a series' colour by its number.
	const ours = offered.filter((name) => !/^--dd-(?:series-\d|fit-most)$/u.test(String(name)));
	expect(ours.filter((name) => !theme.includes(`var(${name}`))).toEqual([]);
});
