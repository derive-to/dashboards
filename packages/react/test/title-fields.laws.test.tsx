// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Law: a field a title is typed in takes no more than a title may hold, and reads that from
// its one owner, core's `TITLE_MOST`: no module of the React kit writes a `maxLength` of its
// own number, and the fields that take a title (the dashboard's, a widget's in the builder and
// in Explore, a tab's)
// each stop at the limit.

const SRC = new URL("../src/", import.meta.url).pathname;

const sources = () =>
	readdirSync(SRC, { recursive: true, encoding: "utf8" })
		.filter((path) => path.endsWith(".tsx"))
		.map((path) => ({ path, text: readFileSync(`${SRC}${path}`, "utf8") }));

describe("law: one limit for a title", () => {
	it("no field's most characters is a number written where the field is", () => {
		const own = sources().filter(({ text }) => /maxLength=\{\d/u.test(text));
		expect(own.map(({ path }) => path)).toEqual([]);
	});

	it("the dashboard's, a widget's and a tab's title fields stop at the limit", () => {
		const stops = sources()
			.filter(({ text }) => text.includes("maxLength={TITLE_MOST}"))
			.map(({ path }) => path);
		expect(stops.toSorted()).toEqual([
			"Header.tsx",
			"Tile.tsx",
			"builder/WidgetBuilder.tsx",
			"explore/Explore.tsx",
			"kinds/EditPages.tsx",
			"tabs/NameField.tsx",
		]);
	});
});
