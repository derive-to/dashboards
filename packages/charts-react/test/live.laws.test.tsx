import type { HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";
import { describe, expect, it } from "vitest";
import { itemText, liveText } from "../src/Reader";
import { SCENE } from "./scenes";

// Law: what a key reads out at a stop is that stop's row of the table. Every series is said,
// in the table's order (the legend's), a series with no value there by the word for no value,
// the value that opens in its place too; and what that value says to do comes last, after
// every value, never between two.

const SERIES = ["open", "done", "late"].map((key) => ({ key, label: key }));
const NO_VALUE = "–";
const OPENS = (item: HoverItem) => `${itemText(item)}. Open what is behind it.`;

/** A stop with a value for the series `has` names, in the series' order. */
const stopOf = (has: readonly boolean[]): HoverStop => ({
	key: "Jan 12",
	title: "Jan 12",
	x: 0,
	y: 0,
	items: SERIES.flatMap((s, i) =>
		has[i] === true ? [{ ...s, value: String(i + 1), color: "--dd-series-1", x: 0, y: i }] : [],
	),
});

/** Every stop of a small world: each series there or not, at least one there. */
const world = [0, 1, 2, 3, 4, 5, 6, 7]
	.map((bits) => SERIES.map((_s, i) => (bits & (1 << i)) !== 0))
	.filter((has) => has.some(Boolean))
	.map((has) => {
		const stop = stopOf(has);
		const scene: Scene = { ...SCENE, hover: { snap: "x", columns: SERIES, stops: [stop] } };
		const values = SERIES.map((s, i) => `${s.label} ${has[i] === true ? String(i + 1) : NO_VALUE}`);
		const [chosen] = stop.items;
		return {
			has,
			stop,
			scene,
			read: ["Jan 12", ...values].join(". "),
			spoken: chosen === undefined ? "" : OPENS(chosen),
		};
	});

const lit = { index: 0, via: "key" as const, item: 0, moved: "stop" as const };

describe("law: a key reads out a stop's whole row", () => {
	it.each(world.map((w) => [w.has.join(","), w] as const))("present: %s", (_has, w) => {
		expect(liveText(lit, w.stop, { noValue: NO_VALUE, scene: w.scene })).toBe(w.read);
	});

	it.each(world.map((w) => [w.has.join(","), w] as const))(
		"present: %s, the first value opening: the instruction last",
		(_has, w) => {
			const said = liveText(lit, w.stop, { noValue: NO_VALUE, scene: w.scene, said: w.spoken });
			expect(said.endsWith("Open what is behind it.")).toBe(true);
			expect(said.split("Open what is behind it.")).toHaveLength(2);
			// Every series said, first in the legend's order, the value that opens among them.
			const at = SERIES.map((s) => said.indexOf(`${s.label} `));
			expect(at.every((i) => i >= 0)).toBe(true);
			expect(at).toEqual(at.toSorted((a, b) => a - b));
		},
	);
});
