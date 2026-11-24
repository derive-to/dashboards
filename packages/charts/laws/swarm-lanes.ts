import { ENGLISH, type Scene } from "../src/index";
import { cleaned } from "../src/kinds/swarm-data";
import { layoutOf } from "../src/kinds/swarm-layout";
import { of } from "./scene";
import { focusOf, type Given, optionsOf } from "./swarm-cases";
import { dots } from "./swarm-dots";

// What the laws of a swarm read of the lanes over its rows, where the medians' names are
// written: the names read off the scene, and the lanes off the layout the scene was drawn from,
// laid out again from the same points and options.

/** The layout a generated swarm is drawn from. */
function layoutFor(given: Given) {
	const focus = focusOf(given);
	const rule = {
		...optionsOf(given),
		focus: focus.length === 0 ? undefined : new Set(focus),
		ends: given.label === "ends",
	};
	const words = {
		ungrouped: ENGLISH.swarm.ungrouped,
		median: ENGLISH.swarm.median,
		env: given.env,
	};
	return layoutOf(cleaned(given.points), rule, words);
}

/**
 * Every way the medians' names and their lanes disagree: some rows' medians named and not
 * others'; a lane kept over rows whose medians are not named; a name written with no lane for
 * it; and, with no lane, a row's pile that does not take the whole of its row's height.
 */
export function lanesAstray(scene: Scene, given: Given): string[] {
	if (dots(scene).length === 0) return [];
	const layout = layoutFor(given);
	const names = of(scene, "reference", "text").length;
	const lines = of(scene, "reference", "line").length;
	const failures = [
		...(names > 0 && names !== lines ? [`${String(names)} of ${String(lines)} medians named`] : []),
		...(layout.lane > 0 && names === 0 ? ["a lane kept with no median named"] : []),
		...(layout.lane === 0 && names > 0 ? ["a median named with no lane"] : []),
	];
	const short = layout.piles.flatMap((pile, slot) => {
		const band = layout.bands[slot];
		const whole = band !== undefined && pile.y === band.y && pile.height === band.height;
		return layout.lane > 0 || whole ? [] : [`row ${String(slot)} keeps an empty lane`];
	});
	return [...failures, ...short];
}

/**
 * Every way the line under the plot misspeaks of the medians' lines: it says what the dashed
 * lines are while their names are written over them, or when there are none.
 */
export function dashedAstray(scene: Scene): string[] {
	const names = of(scene, "reference", "text").length;
	const lines = of(scene, "reference", "line").length;
	const said = of(scene, "more", "text").some((t) => (t.full ?? t.text).includes("Dashed lines"));
	return said && (names > 0 || lines === 0)
		? [`says what the dashed lines are, with ${String(lines)} lines and ${String(names)} named`]
		: [];
}
