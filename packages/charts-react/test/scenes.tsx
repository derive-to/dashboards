import type { HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";

// Scenes written by hand for the chart's tests: three months of one series, and the same
// months washed, drawn again, with a gap, with two series named alike, and as ranked bars.

const stop = (x: number, title: string, value: string): HoverStop => ({
	key: title,
	x,
	y: 40,
	title,
	items: [{ key: "s", label: "Signups", value, color: "--dd-series-1", x, y: 40 }],
});

/** Three months of one series, stops along x at 20, 100 and 180. */
export const SCENE: Scene = {
	width: 200,
	height: 100,
	plot: { x: 10, y: 10, width: 180, height: 80 },
	summary: "Line chart of Signups over 3 months.",
	nodes: [{ kind: "rect", x: 10, y: 10, width: 20, height: 20, fill: "--dd-series-1" }],
	hover: {
		snap: "x",
		stops: [stop(20, "Jan", "120"), stop(100, "Feb", "140"), stop(180, "Mar", "90")],
	},
};

export const draw = () => SCENE;
/** The same scene with a wash, which the picture defines as a gradient. */
const WASHED: Scene = {
	...SCENE,
	nodes: [{ kind: "path", d: "M0 0L10 10", fill: { fade: "--dd-series-1", from: 0.2, to: 0 } }],
};
export const washed = () => WASHED;

/** The same months drawn again with new values. */
const REDRAWN: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [stop(20, "Jan", "130"), stop(100, "Feb", "150"), stop(180, "Mar", "95")],
	},
};
export const redrawn = () => REDRAWN;

/** The months with February missing: a stop with no value. */
const GAP: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [
			stop(20, "Jan", "120"),
			{ key: "Feb", x: 100, y: 40, title: "Feb", items: [] },
			stop(180, "Mar", "90"),
		],
	},
};
export const gap = () => GAP;

/** An item of a stop, by key, label and value, its dot at a height. */
const item = (key: string, label: string, value: string, y = 0): HoverItem => ({
	key,
	label,
	value,
	color: "--dd-series-1",
	x: 0,
	y,
});

/** Two series named alike, over two stops. */
export const ALIKE: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [
			{ key: "Jan", x: 20, y: 0, title: "Jan", items: [item("a", "Tasks", "1", 20)] },
			{
				key: "Feb",
				x: 100,
				y: 0,
				title: "Feb",
				items: [item("a", "Tasks", "3", 20), item("b", "Tasks", "4", 80)],
			},
		],
	},
};
export const alike = () => ALIKE;

/** Ranked bars: each row's stop keyed by its row, every item a value of one measure. */
const RANKED: Scene = {
	...SCENE,
	hover: {
		snap: "y",
		stops: [
			{ key: "1", x: 0, y: 10, title: "done", items: [item("value", "Tasks", "9")] },
			{ key: "0", x: 0, y: 30, title: "open", items: [item("value", "Tasks", "4")] },
		],
	},
};
export const ranked = () => RANKED;
