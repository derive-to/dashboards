import {
	type Env,
	type HoverItem,
	type HoverStop,
	renderSvg,
	type Scene,
	type TextMeasurer,
	tableMeasure,
	type Words,
} from "@derive-to/dashboards-charts";
import { type ReactNode, useId, useMemo, useRef } from "react";
import { offers, opensAny, spokenOf, useChartEvents } from "./events";
import { LitLayer } from "./Overlay";
import { Live, liveText, SceneTable } from "./Reader";
import { type Size, useSize } from "./useSize";

// A chart in React: it measures its box, asks `draw` for a scene of that size, and writes the
// scene as one SVG string, the same markup a server renders. Over it, React draws only what
// moves: the lit stop's marks and its tooltip. The keyboard reaches every stop the pointer does.
// The picture and that layer share one box, the stage, which a pointer is read against and
// which is measured: the chart's own box may have padding, a border, or a note under the
// picture, which are not the scene's.

export type ChartProps = {
	/**
	 * Lays the chart out for a size: a chart kind with its data and options bound. The scene is
	 * made again only when the size or `draw` changes, so pass a stable function (`useCallback`).
	 */
	draw: (env: Env) => Scene;
	/** The chart's height in pixels; the box's own height when left out. */
	height?: number;
	/**
	 * A fixed width in pixels: for tests and pictures made off screen. With `height` too, the box
	 * is not measured at all; alone, it stands for the measured width.
	 */
	width?: number;
	/** How wide a text is; a table of a system face's widths by default. */
	measure?: TextMeasurer;
	locale?: string;
	words?: Words;
	/**
	 * A value chosen, with its stop: by a click, the item nearest the pointer, among all of the
	 * stop's items; by Enter or Space, the item the keyboard chose. The arrow keys across the way
	 * the stops run move between a stop's items: up and down where the stops run across the
	 * chart (over time), left and right where they run down it (a dumbbell's two values in a row).
	 */
	onSelect?: (stop: HoverStop, item: HoverItem) => void;
	/**
	 * Whether a value opens; every value does when left out. A value that does not is never
	 * selected: a click on it does nothing, Enter on it does nothing, and the hint and the pointer
	 * cursor are not shown for it.
	 */
	selectable?: (stop: HoverStop, item: HoverItem) => boolean;
	/**
	 * What selecting a value does, as the tooltip says it on screen ("Click to see what is behind
	 * it"), under a stop whose value nearest the pointer, or chosen by the keyboard, opens. Shown,
	 * never spoken: a screen reader hears `spoken`. Pass it with `onSelect`.
	 */
	hint?: string;
	/**
	 * What a screen reader hears for a value that opens, said in place of the value as it reads
	 * when the keyboard chooses it: a name for it that says it opens ("Open, 36. Open what is
	 * behind it."). Left out, or undefined for a value, the value is said as it reads.
	 */
	spoken?: (stop: HoverStop, item: HoverItem) => string | undefined;
	/**
	 * How to move through the chart's values that open, in the reader's words ("Points to open
	 * (arrow keys move between them)"): the chart's description for a screen reader, when some
	 * value of it opens. With nothing to open there is no instruction.
	 */
	instruction?: string;
	/** The hidden table's caption; the summary names the chart, and the table has none of its own. */
	caption?: string;
	/**
	 * What the hidden table writes for a value a stop does not have (a gap), and what the tooltip
	 * and the live region say at a stop with no value; blank when left out.
	 */
	noValue?: string;
	/** The stop lit, or undefined when none is: for a caller that links charts. */
	onHover?: (stop: HoverStop | undefined) => void;
	className?: string;
	/**
	 * What is shown under the picture, inside the chart's box (a tile's note). A measured chart
	 * draws its picture in the room the note leaves; a fixed `height` is the picture's own, and
	 * the note goes under it.
	 */
	children?: ReactNode;
};

/** The scene for a size, made again only when the size, `draw` or how text is read changes. */
function useScene(props: ChartProps, size: Size | undefined) {
	const { draw, measure = tableMeasure, locale, words } = props;
	const width = size?.width;
	const height = size?.height;
	return useMemo(
		() =>
			width === undefined || height === undefined
				? undefined
				: draw({
						width,
						height,
						measure,
						...(locale === undefined ? {} : { locale }),
						...(words === undefined ? {} : { words }),
					}),
		[draw, width, height, measure, locale, words],
	);
}

/**
 * The stage holds the picture and the layer over it, and takes the room the box has left over
 * what is under it. No line box under the picture: an inline SVG would sit on a text baseline,
 * a few pixels up.
 */
const STAGE = { position: "relative", lineHeight: 0, flex: "1 1 0", minHeight: 0 } as const;

/** The stage of a fixed height: the picture's own, not shared with what is under it. */
const stageOf = (height: number | undefined) =>
	height === undefined ? STAGE : { ...STAGE, flex: "none", height };

/** The picture as SVG text, its ids named under this chart's own, so two never share one. */
function usePicture(scene: Scene | undefined): string {
	const id = `dd${useId().replaceAll(/[^\w-]/gu, "")}`;
	return useMemo(() => (scene === undefined ? "" : renderSvg(scene, { id })), [scene, id]);
}

/**
 * The chart's box, named as the theme names a chart (`dd-chart`): named by the summary,
 * described by how to move through its values that open when some do, one tab stop when it has
 * stops to move through. Its stage has its height before anything is drawn in it, so the page
 * does not jump. It is marked drillable as the theme marks a chart (`data-drillable`: some value of it
 * opens), and `data-opens` while the value the lit stop means opens. It is a column: the
 * stage, then what is shown under it (a tile's note), and in a column of its own it takes the
 * room left.
 */
function boxOf(at: {
	props: ChartProps;
	scene: Scene | undefined;
	drillable: boolean;
	open: boolean;
	described: string | undefined;
}) {
	const { props, described } = at;
	const stops = at.scene?.hover?.stops.length ?? 0;
	return {
		className: props.className === undefined ? "dd-chart" : `dd-chart ${props.className}`,
		"aria-label": at.scene?.summary,
		"aria-describedby": described,
		tabIndex: stops > 0 ? 0 : undefined,
		"data-drillable": at.drillable,
		"data-opens": at.open,
		style: {
			position: "relative" as const,
			display: "flex",
			flexDirection: "column" as const,
			flex: "1 1 auto",
			minHeight: 0,
			// A fixed height is the picture's (the stage holds it), so the box is as tall as the
			// picture and what is under it; measured, the box fills its parent.
			height: props.height === undefined ? "100%" : "auto",
			width: props.width,
		},
	};
}

/**
 * Whether some value of the scene opens, and then the id of the instruction that describes the
 * chart, when there is one; with nothing to open, nothing describes it.
 */
function useDrillable(props: ChartProps, scene: Scene | undefined) {
	const { onSelect, selectable, instruction } = props;
	const drillable = useMemo(
		() => opensAny({ onSelect, selectable }, scene),
		[onSelect, selectable, scene],
	);
	const id = `${useId()}-how`;
	return { drillable, described: drillable && instruction !== undefined ? id : undefined };
}

/**
 * A chart, drawn from a scene. It is one tab stop: arrow keys along the way its stops run move
 * through them (left and right where they run across, up and down where they run down, as
 * bars do), Home and End jump to the ends, Escape clears, the arrow keys across that way
 * choose among a stop's values when it has more than one, and Enter or Space selects the value
 * chosen. Before its box is measured it is an empty box of its height, so the
 * page does not jump. Include `chart.css` for the tooltip's look and the focus ring.
 */
export function Chart(props: ChartProps) {
	const stage = useRef<HTMLDivElement>(null);
	const scene = useScene(props, useSize(stage, { width: props.width, height: props.height }));
	const svg = usePicture(scene);
	const { lit, stop, handlers } = useChartEvents(scene, props, stage);
	const open = offers(props, lit, stop);
	const said = spokenOf(props, lit, stop);
	const { drillable, described } = useDrillable(props, scene);
	return (
		// A group, not an image: an image's children are presentational, which would hide the data
		// table inside it, and a focusable image reads oddly. A group named by the summary and
		// called a chart is announced as "<summary>, chart" on focus, and its table stays readable.
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and a chart holds none
		<div
			role="group"
			aria-roledescription="chart"
			{...boxOf({ props, scene, drillable, open, described })}
			{...handlers}
		>
			<div ref={stage} className="dd-c-stage" style={stageOf(props.height)}>
				<div
					className="dd-chart-picture"
					aria-hidden="true"
					// biome-ignore lint/security/noDangerouslySetInnerHtml: renderSvg escapes every text and attribute it writes
					dangerouslySetInnerHTML={{ __html: svg }}
				/>
				{scene === undefined ? null : (
					<LitLayer
						scene={scene}
						stop={stop}
						pointer={lit?.at}
						hint={open ? props.hint : undefined}
						chosen={lit?.via === "key" ? lit.item : undefined}
						noValue={props.noValue}
					/>
				)}
			</div>
			{props.children}
			{scene === undefined ? null : (
				<SceneTable scene={scene} caption={props.caption} noValue={props.noValue} />
			)}
			<Live said={liveText(lit, stop, { said, noValue: props.noValue })} />
			{described === undefined ? null : (
				<div id={described} className="dd-sr-only">
					{props.instruction}
				</div>
			)}
		</div>
	);
}
