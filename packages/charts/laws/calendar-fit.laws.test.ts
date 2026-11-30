import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { calendarChart } from "../src/index";
import { envs } from "./arbitraries";
import { calendars } from "./calendar-cases";
import { sidesOf } from "./calendar-fit";

/**
 * The law of how a calendar fills its room: its arrangement is set by its span, but how many
 * month blocks stand in a row, or how many bands its weeks are cut into, is set by the box, and
 * is the one that gives the largest whole-pixel squares. No other number of blocks a row, or of
 * bands, would give a larger square in the same room.
 */
describe("a calendar's squares", () => {
	it("are as large as any number of blocks a row, or of bands, would give them in the same room", () => {
		fc.assert(
			fc.property(calendars, envs, (given, env) => {
				const scene = calendarChart(given.data(false), given.options, env);
				const sides = sidesOf({ ...given, scene, env });
				fc.pre(sides !== undefined);
				const drawn = sides?.drawn ?? 0;
				expect(sides?.others.filter((side) => side > drawn)).toEqual([]);
			}),
			{ numRuns: 300 },
		);
	});
});
