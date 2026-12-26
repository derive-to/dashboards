import { describe, expect, it } from "vitest";
import { startNow } from "../src/tile-stages";

/**
 * When a stream's tiles start, on every small world: up to nine tiles, any split between those
 * on screen and those after, one to six at a time, each finishing in every order there is (which
 * tile finishes does not matter to `startNow`, only that one does). Every state a stream can
 * reach is visited once.
 */
type World = { first: number; jobs: number; width: number };
type State = { started: number; running: number };

const WORLDS: World[] = Array.from({ length: 9 }, (_, i) => i + 1).flatMap((jobs) =>
	Array.from({ length: jobs + 1 }, (_, first) => first).flatMap((first) =>
		[1, 2, 3, 4, 6].map((width) => ({ first, jobs, width })),
	),
);

/** The state once nothing more starts, and each number started on the way. */
function settle(world: World, state: State): State & { groups: number[] } {
	const more = startNow({ ...world, ...state });
	if (more === 0) return { ...state, groups: [] };
	const next = settle(world, { started: state.started + more, running: state.running + more });
	return { ...next, groups: [more, ...next.groups] };
}

/** Every state a world's stream rests in, from its start until nothing runs. */
function resting(world: World) {
	const states = [settle(world, { started: 0, running: 0 })];
	for (const state of states)
		if (state.running > 0) states.push(settle(world, { ...state, running: state.running - 1 }));
	return states;
}

/** What a stream may never do, by name; each says whether a state of it does. */
const BROKEN: Record<string, (world: World, state: State) => boolean> = {
	"runs more than it may": ({ width }, { running }) => running > width,
	"starts a tile nobody asked for": ({ jobs }, { started }) => started > jobs,
	"leaves a place empty while a tile on screen waits": ({ first, width }, { started, running }) =>
		running < width && started < first,
	"starts one below the screen before any on it answered": ({ first }, { started, running }) =>
		first > 0 && started > first && started === running,
	"stops with tiles still to start": ({ jobs }, { started, running }) =>
		running === 0 && started < jobs,
};

const brokenIn = (world: World) =>
	resting(world).flatMap((state) =>
		Object.keys(BROKEN).filter((name) => BROKEN[name]?.(world, state) === true),
	);

describe("the tiles of one request", () => {
	it.each(WORLDS)("all start, on screen first, $width at most: $first of $jobs", (world) => {
		expect(brokenIn(world)).toEqual([]);
		expect(resting(world).at(-1)).toMatchObject({ started: world.jobs, running: 0 });
	});

	it("start three together below the screen, so near ones can share a read", () => {
		expect(settle({ first: 0, jobs: 9, width: 6 }, { started: 0, running: 0 }).groups).toEqual([
			3, 3,
		]);
		// One slow tile on screen holds up none below it.
		const slow = { first: 2, jobs: 8, width: 6 };
		expect(settle(slow, { started: 2, running: 1 })).toMatchObject({ started: 5, running: 4 });
	});
});
