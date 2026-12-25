import {
	ENGLISH,
	type Env,
	type HoverItem,
	type HoverStop,
	type Scene,
	type TextMeasurer,
	type Words,
} from "@derive-to/dashboards-charts";
import { useDashboardMotion } from "@derive-to/dashboards-react";
import { type ReactNode, useEffect, useId, useMemo, useRef } from "react";
import { boxOf, stageOf } from "./box";
import { useChartEvents } from "./events";
import { type Held, HeldMarks, LitLayer } from "./Overlay";
import { offers, opensAny, spokenOf } from "./opens";
import { Picture } from "./Picture";
import { Live, liveText, readerStyle, SceneTable } from "./Reader";
import type { ReaderPages } from "./reader-page";
import { useScenes } from "./useScene";

// A chart in React: it measures its box, asks `draw` for a scene of that size, and writes the
// scene as one SVG string, the same markup a server renders. Over it, React draws only what
// moves: the lit stop's marks and its tooltip. The keyboard reaches every stop the pointer does.
// The picture and that layer share one box, the stage, which a pointer is read against and
// which is measured: the chart's own box may have padding, a border, or a note under the
// picture, which are not the scene's. What the chart says (its summary, its table) is in a
// server's markup whether or not its picture can be (`useScene.ts`).

export type ChartProps = {
	/** Include mark keys on the SVG, for hosts that style individual data marks. */
	markKeys?: boolean;
	/** Select a series from its direct end label or with Shift+Enter on a point of that series. */
	onSeriesSelect?: ((key: string) => void) | undefined;
	/** Navigation text for paged reader tables. */
	tablePages?: ReaderPages;
	/**
	 * Shown over a picture that draws nothing past its header, when the data needs a larger plot:
	 * under the chart's title too. A chart that writes why it draws nothing ("No rows", "Too
	 * small to draw") keeps its own words.
	 */
	noPlot?: string;
	/**
	 * Lays the chart out for a size: a chart kind with its data and options bound. The scene is
	 * made again only when the size or `draw` changes, so pass a stable function (`useCallback`).
	 * A server calls it too, for the chart's words: with the size given, and a usual tile's room
	 * (640 by 360) for a width or a height left to be measured.
	 */
	draw: (env: Env) => Scene;
	/** The chart's height in pixels; the box's own height when left out. */
	height?: number;
	/**
	 * As tall as its picture asks. A chart of rows lying down (ranked bars, a funnel, a grid)
	 * says how tall it is with every row at its fullest and none left out (`Scene.natural`); told
	 * to fit, its stage is that tall, up to the most a tile grows (`--dd-fit-most`, 560 pixels
	 * unless a theme says otherwise), past which its rows close up and then are counted. The box
	 * then says so (`data-fit="content"`), for whatever sizes itself by what it holds. Small
	 * multiples say how tall a panel for every series is, and fit the same way. A chart that
	 * fills any height it is given (a line, columns or an area over time) asks for none and still
	 * fills its box, as does one with no room to draw a row. A `height` given is kept, and `fit`
	 * then does nothing. A chart told to fit is always measured, with a `width` given too: its
	 * most is the theme's to say, so a server writes its box at the height asked for, with the
	 * chart's words in it, and the picture comes in the browser. So that its box is that tall before
	 * it is measured, `draw` is first asked only for the height (`env.sizing`), which a chart of
	 * rows answers without laying a row out; pass `fit` for a chart of rows, since any other is
	 * laid out once more for nothing. The height is asked at the `width` given, or a usual tile's
	 * (640) until the box is measured: a grid of more rows than its cells allow at its real width
	 * asks again once measured, and is laid out a second time, as small multiples are whose real
	 * width gives another number of panels across.
	 */
	fit?: boolean;
	/**
	 * A fixed width in pixels: for tests and pictures made off screen. With `height` too, the box
	 * is not measured at all, and a server draws the picture; alone, it stands for the measured
	 * width.
	 */
	width?: number;
	/** How wide a text is; a table of a system face's widths by default. */
	measure?: TextMeasurer;
	locale?: string;
	/** The decimals of a share the chart works out (`Env.percentPlaces`). */
	percentPlaces?: number;
	words?: Words;
	/**
	 * A value chosen, with its stop: by a click, the item nearest the pointer, among all of the
	 * stop's items; by a finger, a tap on the item it already lit (the first tap lights it and
	 * shows its tooltip); by Enter or Space, the item the keyboard chose. The arrow keys across
	 * the way the stops run move between a stop's items: up and down where the stops run across
	 * the chart (over time), left and right where they run down it (a dumbbell's two values in a
	 * row).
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
	 * and the live region say at a stop with no value. Left out, the table and the tooltip leave
	 * it blank, and the live region, which has no blank to read, says the words' `unvalued` ("no
	 * value": "Paused no value"). A column that does not apply to a stop (`HoverStop.applies`: a
	 * flow's path has no share of all) is not said, and its cell is blank, or says why where the
	 * stop does (`HoverStop.reasons`: a flow's start has "no source").
	 */
	noValue?: string;
	/** The stop lit, or undefined when none is: for a caller that links charts. */
	onHover?: (stop: HoverStop | undefined) => void;
	/**
	 * The scene drawn, each time one is drawn anew (a new size, new data): for a caller that
	 * reads what the picture holds, such as the order its stops run in. Pass a stable function.
	 */
	onScene?: (scene: Scene) => void;
	/**
	 * A value held: the marks of the other stops fade back, so its own are the ones at full
	 * strength (where stops are bands: bars, columns, cells), and its stop stays lit as a pointer
	 * over it lights it, with no tooltip, while no other stop is lit. Where one stop has several
	 * values (a stack's parts, a group's columns) and some are held, only their own bars keep
	 * their strength. For a caller showing what is behind a value beside the chart, so the
	 * reader keeps sight of which value that is. Pass a stable function (`useCallback`).
	 */
	held?: (stop: HoverStop, item: HoverItem) => boolean;
	className?: string;
	/**
	 * What is shown under the picture, inside the chart's box (a tile's note). A measured chart
	 * draws its picture in the room the note leaves; a fixed `height` is the picture's own, and
	 * the note goes under it.
	 */
	children?: ReactNode;
};

/**
 * Whether some value of the scene opens, and then the id of the instruction that describes the
 * chart, when there is one; with nothing to open, nothing describes it.
 */
function useDrillable(props: ChartProps, scene: Scene | undefined) {
	const { onSelect, onSeriesSelect, selectable, instruction } = props;
	const endLabels = useMemo(
		() =>
			onSeriesSelect !== undefined &&
			scene?.nodes.some((node) => node.part === "end-label") === true,
		[onSeriesSelect, scene],
	);
	const drillable = useMemo(
		() => opensAny({ onSelect, selectable }, scene),
		[onSelect, selectable, scene],
	);
	const id = `${useId()}-how`;
	const canOpen = drillable || endLabels;
	return {
		drillable: canOpen,
		seriesProps: endLabels
			? { "aria-keyshortcuts": "Shift+Enter", "data-series-selectable": true }
			: {},
		described: canOpen && instruction !== undefined ? id : undefined,
	};
}

/** What the live region says of a value a stop lacks: the host's `noValue`, else the words' "no value". */
const spokenNone = (props: ChartProps) => props.noValue ?? props.words?.unvalued;

/**
 * A chart, drawn from a scene. It is one tab stop: arrow keys along the way its stops run move
 * through them (left and right where they run across, up and down where they run down, as
 * bars do), Home and End jump to the ends, Escape clears, the arrow keys across that way
 * choose among a stop's values when it has more than one, and Enter or Space selects the value
 * chosen. A finger lights a value with one tap and selects it with the next, and moves the
 * tooltip along as it drags across. Before its box is measured it has no picture: mounted in a
 * browser it is an empty box of its height for less than a frame; on a server, and over a
 * server's markup, the box already holds its summary and its table. Either way the page does
 * not jump when the picture comes. Include `chart.css` for the tooltip's look and the focus ring.
 */
/** The values a caller holds at a stop: the stop, and which of its values they are. */
function heldAt(stop: HoverStop, held: NonNullable<ChartProps["held"]>): Held[] {
	const items = stop.items.filter((item) => held(stop, item));
	return items.length === 0 ? [] : [{ stop, items }];
}

/** The first stop with a value a caller holds, on this scene, and its values held; undefined when there is none. */
function useHeld(scene: Scene | undefined, held: ChartProps["held"]) {
	return useMemo(
		() =>
			held === undefined
				? undefined
				: (scene?.hover?.stops ?? []).flatMap((stop) => heldAt(stop, held)).at(0),
		[scene, held],
	);
}

/** Tells a caller the scene drawn, once it is on the page. */
function useSceneTold(scene: Scene | undefined, onScene: ChartProps["onScene"]) {
	useEffect(() => {
		if (scene !== undefined) onScene?.(scene);
	}, [scene, onScene]);
}

/** Whether a finger lit the stop: its tooltip's hint is then the way in, a button. */
const byFinger = (lit: { via: string } | undefined) => lit?.via === "touch";

/** What is said aloud, and that Enter found nothing to open where it did. */
const withNothing = (said: string, nothing: boolean, words: Partial<Words> | undefined) =>
	nothing ? [said, words?.nothingToOpen ?? ENGLISH.nothingToOpen].join(" ") : said;

export function Chart(props: ChartProps) {
	const { mode } = useDashboardMotion();
	const stage = useRef<HTMLDivElement>(null);
	const { scene, said, asked } = useScenes(props, stage);
	useSceneTold(scene, props.onScene);
	const { lit, stop, nothing, handlers } = useChartEvents(scene, props, stage);
	const held = useHeld(scene, props.held);
	const open = offers(props, lit, stop);
	const spoken = spokenOf(props, lit, stop);
	const { drillable, described, seriesProps } = useDrillable(props, said);
	return (
		// A group, not an image: an image's children are presentational, which would hide the data
		// table inside it, and a focusable image reads oddly. A group named by the summary and
		// called a chart is announced as "<summary>, chart" on focus, and its table stays readable.
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and a chart holds none
		<div
			role="group"
			data-dd-motion={mode}
			aria-roledescription="chart"
			{...seriesProps}
			{...boxOf({ props, said, asked, drillable, open, described })}
			{...handlers}
		>
			<div ref={stage} className="dd-c-stage" style={stageOf(props, { scene, asked })}>
				<Picture scene={scene} noPlot={props.noPlot} markKeys={props.markKeys !== false} />
				<HeldMarks scene={scene} held={held} lit={stop} />
				{scene === undefined ? null : (
					<LitLayer
						scene={scene}
						stop={stop}
						pointer={lit?.at}
						hint={open ? props.hint : undefined}
						tappable={byFinger(lit)}
						chosen={lit?.item}
						noValue={props.noValue}
						more={props.words?.more}
					/>
				)}
			</div>
			{scene?.footnote === undefined ? null : <p className="dd-chart-note">{scene.footnote}</p>}
			{props.children}
			{said === undefined ? null : (
				<SceneTable
					scene={said}
					caption={props.caption}
					noValue={props.noValue}
					pages={props.tablePages}
				/>
			)}
			<Live
				said={withNothing(
					liveText(lit, stop, { said: spoken, noValue: spokenNone(props), scene }),
					nothing,
					props.words,
				)}
			/>
			{described === undefined ? null : (
				<div id={described} className="dd-sr-only" style={readerStyle}>
					{props.instruction}
				</div>
			)}
		</div>
	);
}
