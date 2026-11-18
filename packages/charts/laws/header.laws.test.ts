import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Header } from "../src/index";
import { envs } from "./arbitraries";
import { KINDS } from "./every-kind";

/**
 * A header line a host leaves empty is no line: a chart of any kind whose title, subtitle or
 * source is an empty string draws the same picture, and says the same, as the chart with that
 * line left out. It takes no room and draws no text. Every kind is drawn on its own small input
 * (`KINDS`), so a kind added there keeps this law too. (A stat has no header but its title.)
 */

/** A header line as a host might send it: some words, an empty string, or none. */
const line = fc.option(fc.constantFrom("", "Revenue by plan", "Where it came from"), {
	nil: undefined,
});

/** Any header, its lines each some words, empty, or left out. */
const headerLines: fc.Arbitrary<Header> = fc
	.record({ title: line, subtitle: line, source: line })
	.map((given) =>
		Object.fromEntries(Object.entries(given).filter(([, text]) => text !== undefined)),
	);

/** The header with every empty line left out. */
const saying = (header: Header): Header =>
	Object.fromEntries(Object.entries(header).filter(([, text]) => text !== ""));

describe.each(Object.entries(KINDS))("a %s chart", (_name, kind) => {
	it("draws and says the same with a header line empty as with it left out", () => {
		fc.assert(
			fc.property(headerLines, envs, (header, env) => {
				expect(JSON.stringify(kind.headed(header, env))).toBe(
					JSON.stringify(kind.headed(saying(header), env)),
				);
			}),
		);
	});
});
