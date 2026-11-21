import type { Env, Scene } from "@derive-to/dashboards-charts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Profiler, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { draw, ranked, SCENE } from "./scenes";

// What a chart does again, and how often. A box that changes size is drawn at once the first
// time, then again only once its size settles: a drag that reports ten sizes draws one picture
// at the last, not ten. A pointer that moves without reaching another value draws nothing at all.
// The hidden table, most of a chart's elements, is made once for a scene and not again as
// stops light.

type Watcher = { tell: ResizeObserverCallback; target: Element; self: ResizeObserver };

/** The page's observers, each told its box's size by hand. */
const page = { watchers: [] as Watcher[] };

class Told {
	readonly #tell: ResizeObserverCallback;
	constructor(tell: ResizeObserverCallback) {
		this.#tell = tell;
	}
	observe(target: Element) {
		page.watchers.push({ tell: this.#tell, target, self: this });
	}
	unobserve() {}
	disconnect() {
		page.watchers = page.watchers.filter((watcher) => watcher.self !== this);
	}
}

beforeEach(() => {
	page.watchers = [];
	vi.stubGlobal("ResizeObserver", Told);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Every observed box is told a new size, in a task of its own, as an observer tells it. */
function resize(width: number, height = 100) {
	act(() => {
		for (const { tell, target, self } of page.watchers) {
			// SAFETY: the chart reads only the entry's content box.
			const entry = { target, contentRect: { width, height } } as unknown as ResizeObserverEntry;
			tell([entry], self);
		}
	});
}

/** Time passes on the page's clock (fake timers). */
function wait(ms: number) {
	act(() => {
		vi.advanceTimersByTime(ms);
	});
}

/** A measured chart, and the sizes it asks `draw` for, in order. */
function measured() {
	const sizes: string[] = [];
	const seen = (env: Env) => {
		sizes.push(`${String(env.width)}x${String(env.height)}`);
		return SCENE;
	};
	const { unmount } = render(<Chart draw={seen} />);
	return { sizes, unmount };
}

describe("a chart whose box changes size", () => {
	it("draws the first size it is told at once", () => {
		const { sizes } = measured();
		resize(200);
		expect(sizes).toEqual(["200x100"]);
	});

	it("draws the first size immediately and the last size after a continuous drag settles", () => {
		vi.useFakeTimers();
		const { sizes } = measured();
		resize(200);
		resize(210);
		resize(220);
		resize(230);
		expect(sizes).toEqual(["200x100"]);
		wait(150);
		expect(sizes).toEqual(["200x100", "230x100"]);
	});

	it("takes no notice of being told the size it already has: its wait to settle runs on", () => {
		vi.useFakeTimers();
		const { sizes } = measured();
		resize(200);
		resize(200);
		resize(210);
		wait(100);
		// Told 210 again, 100 ms into a 120 ms wait: the wait is not started over.
		resize(210);
		wait(30);
		expect(sizes).toEqual(["200x100", "210x100"]);
	});

	it("leaves no timer behind, and draws no more, once it is gone", () => {
		vi.useFakeTimers();
		const { sizes, unmount } = measured();
		resize(200);
		resize(210);
		unmount();
		expect(vi.getTimerCount()).toBe(0);
		wait(200);
		expect(sizes).toEqual(["200x100"]);
	});
});

const chart = () => screen.getByRole("group");

/** A chart of a fixed size, and how many times React has committed it. */
function committed(ui: ReactElement) {
	const commits = { count: 0 };
	const onRender = () => {
		commits.count += 1;
	};
	render(
		<Profiler id="chart" onRender={onRender}>
			{ui}
		</Profiler>,
	);
	return commits;
}

/** How many commits a run of pointer moves makes, after the first has lit its stop. */
function commitsOver(commits: { count: number }, moves: readonly [number, number][]) {
	const [first, ...rest] = moves;
	fireEvent.pointerMove(chart(), { clientX: first?.[0], clientY: first?.[1] });
	const lit = commits.count;
	for (const [x, y] of rest) fireEvent.pointerMove(chart(), { clientX: x, clientY: y });
	return commits.count - lit;
}

/** A scene that counts how often its table's columns are read: once each time the table is made. */
function tabled() {
	const reads = { count: 0 };
	const hover = {
		snap: "x" as const,
		stops: SCENE.hover?.stops ?? [],
		get columns() {
			reads.count += 1;
			return [{ key: "s", label: "Signups" }];
		},
	};
	const scene: Scene = { ...SCENE, hover };
	return { reads, drawn: () => scene };
}

describe("a pointer moving over a chart", () => {
	it("draws nothing while it stays on one stop over time", () => {
		const commits = committed(<Chart draw={draw} width={200} height={100} />);
		const moves = [95, 97, 99, 101, 103, 105].map((x, i): [number, number] => [x, 20 + i * 10]);
		expect(commitsOver(commits, moves)).toBe(0);
	});

	it("draws nothing while it moves up and down one ranked bar's row, or less than a pixel along it", () => {
		const commits = committed(<Chart draw={ranked} width={200} height={100} />);
		const moves: [number, number][] = [
			[50, 4],
			[50, 8],
			[50.2, 12],
			[49.8, 16],
		];
		expect(commitsOver(commits, moves)).toBe(0);
	});

	it("moves a ranked bar's tooltip along with it, a pixel at a time", () => {
		const commits = committed(<Chart draw={ranked} width={200} height={100} />);
		const moves: [number, number][] = [
			[50, 8],
			[51, 8],
			[52, 8],
		];
		expect(commitsOver(commits, moves)).toBe(2);
	});
});

describe("the hidden table", () => {
	it("is made once for a scene, and not again as stops light and clear", () => {
		const { reads, drawn } = tabled();
		render(<Chart draw={drawn} width={200} height={100} />);
		const made = reads.count;
		for (const x of [20, 100, 180]) fireEvent.pointerMove(chart(), { clientX: x, clientY: 50 });
		for (const key of ["ArrowLeft", "ArrowLeft", "Escape"]) fireEvent.keyDown(chart(), { key });
		expect(made).toBeGreaterThan(0);
		expect(reads.count).toBe(made);
	});
});
