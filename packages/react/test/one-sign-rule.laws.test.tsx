// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Law: the sign a number is written with has one owner, core's `signOf` (a change says which
// way it went, anything else has a sign only below nothing). No module of the React kit sets
// `signDisplay` itself: the headline and a column's change spread `signOf` into the style they
// hand the number writer, so a change to the rule is made once.

const SRC = new URL("../src/", import.meta.url).pathname;

const sources = () =>
	readdirSync(SRC, { recursive: true, encoding: "utf8" })
		.filter((path) => /\.tsx?$/u.test(path))
		.map((path) => ({ path, text: readFileSync(`${SRC}${path}`, "utf8") }));

describe("law: one sign rule", () => {
	it("no module of the React kit sets a number's sign display itself", () => {
		const own = sources().filter(({ text }) => text.includes("signDisplay"));
		expect(own.map(({ path }) => path)).toEqual([]);
	});

	it("the headline and the change of a column read core's rule", () => {
		const readers = sources()
			.filter(({ text }) => /\bsignOf\(/u.test(text))
			.map(({ path }) => path);
		expect(readers).toEqual(expect.arrayContaining(["headline.ts", "change-text.ts"]));
	});
});
