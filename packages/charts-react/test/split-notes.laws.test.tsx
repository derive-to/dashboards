import type { ResultColumn, ResultRows } from "@derive-to/dashboards-core";
import { ENGLISH } from "@derive-to/dashboards-react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BarTile } from "../src/index";
import { namedFew, summedNote } from "../src/words";
import { answer, DONE, HOURS, PRIORITY, STATUS, TASKS, tileProps } from "./answer-parts";
import { stubResizeObserver } from "./stubs";

// Law: the note under a bar tile says truthfully what its bars hold. Over every split shape (a
// measure that adds up, summed whole; a rate, drawn by its first part; several measures), a
// part whose values are inside a bar is never named as not drawn, every part a bar adds up is
// named as added up, and only what no bar holds is named as not drawn.

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const OTHER = { mark: "other" as const };
const PARTS = [["high"], ["high", "low"], ["high", "low", OTHER]] as const;
const MEASURES: readonly (readonly ResultColumn[])[] = [[TASKS], [DONE], [TASKS, HOURS]];
const partName = (part: string | typeof OTHER) => (typeof part === "string" ? part : ENGLISH.other);

/** The two sentences a split shape's note must say: what each bar adds up, then what is left out. */
function told(parts: readonly string[], measures: readonly ResultColumn[]) {
	const summed = measures[0]?.additive === true;
	const rest = measures.slice(1).map((m) => m.label);
	const left = summed ? rest : [...parts.slice(1), ...rest];
	return [
		...(summed ? [summedNote(parts, ENGLISH)] : []),
		...(left.length > 0 ? [ENGLISH.notDrawn(namedFew(left, ENGLISH))] : []),
	].join(" ");
}

/** Every split of a small world: each status has a value for every part. */
const world = PARTS.flatMap((given) =>
	MEASURES.map((measures) => {
		const parts = given.map((part) => partName(part));
		const rows: ResultRows = ["open", "done"].flatMap((status, s) =>
			given.map((part, p) => [status, part, ...measures.map((_m, m) => s + p + m + 1)]),
		);
		return {
			name: `${measures.map((m) => m.label).join("+")} split by ${parts.join("+")}`,
			answer: answer([STATUS, PRIORITY, ...measures], rows),
			// With nothing to say, a tile has no note at all.
			note: told(parts, measures) || undefined,
		};
	}),
);

describe("law: a bar tile's note says what its bars hold", () => {
	it.each(world.map((w) => [w.name, w] as const))("%s", (_name, w) => {
		const { container } = render(<BarTile {...tileProps(w.answer, "bar")} />);
		expect(container.querySelector(".dd-chart-note")?.textContent).toBe(w.note);
	});
});
