import type { Scene } from "@derive-to/dashboards-charts";
import type { ChartProps } from "./Chart";

// A chart's two boxes: the stage, which holds the picture and is measured, and the box around
// it, which also holds what is under the picture. Their layout is inline, so a chart holds
// without any stylesheet.

/**
 * The stage holds the picture and the layer over it, and takes the room the box has left over
 * what is under it. No line box under the picture: an inline SVG would sit on a text baseline,
 * a few pixels up.
 */
const STAGE = {
	position: "relative",
	lineHeight: 0,
	flex: "1 1 0",
	minHeight: 0,
	overflow: "clip",
} as const;

/**
 * A stage with stops to move through keeps a finger's sideways drag for itself, to move the
 * tooltip along, and leaves the page its scroll up and down and its pinch.
 */
const SCRUBBED = { ...STAGE, touchAction: "pan-y pinch-zoom" } as const;

/** The most a chart that fits its picture grows, where no theme says: about sixteen rows. */
const FIT_MOST = "var(--dd-fit-most, 560px)";

/**
 * The height the picture asks for (`asked`), when the chart is told to fit and its kind says
 * one; a height the chart is given is kept instead. A `draw` of the host's own may say a
 * height that is none (not a number, not finite, nothing or less): the chart then fills its
 * box, as one that asks for no height does.
 */
function fittedOf(props: ChartProps, asked: number | undefined): number | undefined {
	if (props.fit !== true || props.height !== undefined || asked === undefined) return undefined;
	return Number.isFinite(asked) && asked > 0 ? asked : undefined;
}

/**
 * The least height of a chart of rows' stage: the height that draws every row where a stylesheet
 * lets the chart grow (`--dd-chart-grow: 1`, as the theme sets on a dashboard's tile on a phone),
 * else none.
 */
const grownOf = (scene: Scene | undefined) =>
	scene?.wants === undefined
		? {}
		: { minHeight: `calc(var(--dd-chart-grow, 0) * ${String(scene.wants)}px)` };

/**
 * The stage, of a fixed height when one is given or asked for: the picture's own, not shared
 * with what is under it. A height the picture asks for stops at the most a tile grows.
 */
export function stageOf(
	props: ChartProps,
	at: { scene: Scene | undefined; asked: number | undefined },
) {
	const stage = {
		...((at.scene?.hover?.stops.length ?? 0) > 0 ? SCRUBBED : STAGE),
		...grownOf(at.scene),
	};
	if (props.height !== undefined) return { ...stage, flex: "none", height: props.height };
	const fitted = fittedOf(props, at.asked);
	if (fitted === undefined) return stage;
	return { ...stage, flex: "none", height: Math.ceil(fitted), maxHeight: FIT_MOST };
}

/**
 * How the box says what sizes it: `data-fit` when it is as tall as its picture asks, and
 * `data-rows` when it is a chart of rows with a height of its own (`Scene.wants`), which a
 * stylesheet sizes its box to.
 */
const sizedBy = (fitted: number | undefined, said: Scene | undefined) => ({
	"data-fit": fitted === undefined ? undefined : "content",
	"data-rows": said?.wants === undefined ? undefined : true,
});

/**
 * The chart's box, named as the theme names a chart (`dd-chart`): named by the summary,
 * described by how to move through its values that open when some do, one tab stop when it has
 * stops to move through. Its stage has its height before anything is drawn in it, so the page
 * does not jump. It is marked drillable as the theme marks a chart (`data-drillable`: some value of it
 * opens), and `data-opens` while the value the lit stop means opens; `data-rows` when it is a
 * chart of rows, with a height of its own to be sized to. It is a column: the stage, then what
 * is shown under it (a tile's note), and in a column of its own it takes the room left.
 */
export function boxOf(at: {
	props: ChartProps;
	said: Scene | undefined;
	/** The height the picture asks for, when its kind says one. */
	asked: number | undefined;
	drillable: boolean;
	open: boolean;
	described: string | undefined;
}) {
	const { props, described } = at;
	const stops = at.said?.hover?.stops.length ?? 0;
	const fitted = fittedOf(props, at.asked);
	const own = props.height !== undefined || fitted !== undefined;
	return {
		className: props.className === undefined ? "dd-chart" : `dd-chart ${props.className}`,
		"aria-label": at.said?.summary,
		"aria-describedby": described,
		tabIndex: stops > 0 ? 0 : undefined,
		"data-drillable": at.drillable,
		"data-opens": at.open,
		...sizedBy(fitted, at.said),
		style: {
			position: "relative" as const,
			display: "flex",
			flexDirection: "column" as const,
			flex: "1 1 auto",
			minHeight: 0,
			// In a host's grid or flex row the picture's width would hold the box open: it shrinks,
			// and is measured and drawn again for the room it has.
			minWidth: 0,
			// A height of the picture's own, given or asked for, is the stage's, so the box is as
			// tall as the picture and what is under it; measured, the box fills its parent.
			height: own ? "auto" : "100%",
			width: props.width,
		},
	};
}
