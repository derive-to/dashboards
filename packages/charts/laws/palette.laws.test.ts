import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OTHER, paintsOf } from "../src/index";
import { anySlots, colors } from "./arbitraries";
import { palette, placed } from "./scene-reads";

/**
 * The palette rule serves every kind, worked out here apart from the chart (`placed`): a thing
 * wears its own colour, else Other's grey, else its slot's place, the lowest of two slots a
 * palette apart keeping it and the other taking the first place still free, so only past the
 * palette's six do two things share a colour. A thing with its own colour still holds its
 * slot's place. A chart whose things wear its own colour unless they ask for a place (ranked
 * bars) paints a thing with no slot in that colour.
 */

/** A slot as a host might send it: whole, past the palette and below zero, part of a place, or not a finite number. */
const slot = fc.oneof(
	{ weight: 4, arbitrary: anySlots },
	{ weight: 1, arbitrary: fc.double({ min: -20, max: 20, noNaN: true }) },
);

/** A thing to paint: a slot or none, sometimes its own colour, sometimes Other. */
type Thing = { slot?: number; color?: string; other?: boolean };

const thing: fc.Arbitrary<Thing> = fc.record(
	{ slot, color: colors.filter((color) => color !== undefined), other: fc.boolean() },
	{ requiredKeys: [] },
);

/** The things' colours, as owed: its own, else Other's grey, else its place's, else `own`. */
function owed(things: readonly Thing[], own: string): string[] {
	const places = placed(things.map((one) => (one.other === true ? undefined : one.slot)));
	return things.map((one, i) => one.color ?? (one.other === true ? OTHER : (places[i] ?? own)));
}

/** The things each with a slot: one with none takes its place in the list. */
const slotted = (things: readonly Thing[]): Thing[] =>
	things.map((one, i) => ({ ...one, slot: one.slot ?? i }));

describe("the palette", () => {
	it("gives each thing with a slot its place by the one rule, whatever order the things come in", () => {
		fc.assert(
			fc.property(fc.array(thing, { maxLength: 9 }), (given) => {
				const all = slotted(given);
				expect(paintsOf(all)).toEqual(owed(all, "no place"));
			}),
		);
	});

	it("with a colour of the chart's own, gives it to each thing with no slot, colour or Other, and places the rest", () => {
		fc.assert(
			fc.property(fc.array(thing, { maxLength: 9 }), slot, (given, chart) => {
				expect(paintsOf(given, palette(chart))).toEqual(owed(given, palette(chart)));
			}),
		);
	});
});
