import {
	type Env,
	type HoverStop,
	renderSvg,
	type Scene,
	type TextMeasurer,
	tableMeasure,
	type Words,
} from "@derive-to/dashboards-charts";
import { useId, useMemo, useRef } from "react";
import { useChartEvents } from "./events";
import { type Ink, stopText } from "./hover";
import { inkOf } from "./ink";
import { HoverMarks, Tip } from "./Overlay";
import { HIDDEN, SceneTable } from "./SceneTable";
import { type Size, useSize } from "./size";

// A chart in React: it measures its box, asks `draw` for a scene of that size, and writes the
// scene as one SVG string, the same markup a server renders. Over it, React draws only what
// moves: the lit stop's marks and its tooltip. The keyboard reaches every stop the pointer does.
// The picture and that layer share one box, the stage, which a pointer is read against: the
// chart's own box may have padding or a border, which are not the scene's.

export type ChartProps = {
	/**
	 * Lays the chart out for a size: a chart kind with its data and options bound. The scene is
	 * made again only when the size or `draw` changes, so pass a stable function (`useCallback`).
	 */
	draw: (env: Env) => Scene;
	/** The chart's height in pixels; the box's own height when left out. */
	height?: number;
	/** A fixed width in pixels, which skips measuring: for tests and pictures made off screen. */
	width?: number;
	/** How wide a text is; a table of a system face's widths by default. */
	measure?: TextMeasurer;
	locale?: string;
	words?: Words;
	/** A stop chosen, by a click or by Enter or Space on the stop the keyboard is on. */
	onSelect?: (stop: HoverStop, index: number) => void;
	/** The stop lit, or undefined when none is: for a caller that links charts. */
	onHover?: (stop: HoverStop | undefined) => void;
	className?: string;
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
 * The stage holds the picture and the layer over it. No line box under the picture: an inline
 * SVG would sit on a text baseline, a few pixels up.
 */
const STAGE = { position: "relative", lineHeight: 0 } as const;

/** The picture as SVG text, its ids named under this chart's own, so two never share one. */
function usePicture(scene: Scene | undefined): string {
	const id = `dd${useId().replaceAll(/[^\w-]/gu, "")}`;
	return useMemo(() => (scene === undefined ? "" : renderSvg(scene, { id })), [scene, id]);
}

/** The lit stop's marks and tooltip, over the picture. */
function Lit(at: {
	scene: Scene;
	stop: HoverStop | undefined;
	pointer: { x: number } | undefined;
	ink: readonly Ink[] | undefined;
}) {
	const { scene, stop } = at;
	const { hover } = scene;
	if (hover === undefined || stop === undefined) return null;
	const size = { width: scene.width, height: scene.height };
	return (
		<>
			<HoverMarks hover={hover} stop={stop} plot={scene.plot} {...size} />
			<Tip hover={hover} stop={stop} pointer={at.pointer} ink={at.ink} {...size} />
		</>
	);
}

/**
 * The chart's box: named by the summary, one tab stop when it has stops to move through, and
 * its height before anything is drawn in it, so the page does not jump.
 */
function boxOf(props: ChartProps, scene: Scene | undefined) {
	const stops = scene?.hover?.stops.length ?? 0;
	return {
		className: props.className === undefined ? "dd-c-chart" : `dd-c-chart ${props.className}`,
		"aria-label": scene?.summary,
		tabIndex: stops > 0 ? 0 : undefined,
		"data-selectable": props.onSelect === undefined ? undefined : "",
		style: { position: "relative" as const, height: props.height ?? "100%", width: props.width },
	};
}

/**
 * A chart, drawn from a scene. It is one tab stop: arrow keys move through its stops (left and
 * right along x, up and down for ranked bars), Home and End jump to the ends, Escape clears,
 * Enter or Space selects. Before its box is measured it is an empty box of its height, so the
 * page does not jump. Include `chart.css` for the tooltip's look and the focus ring.
 */
export function Chart(props: ChartProps) {
	const ref = useRef<HTMLDivElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const scene = useScene(props, useSize(ref, { width: props.width, height: props.height }));
	const svg = usePicture(scene);
	const { measure = tableMeasure } = props;
	const ink = useMemo(
		() => (scene === undefined ? undefined : inkOf(scene, measure)),
		[scene, measure],
	);
	const { lit, stop, handlers } = useChartEvents(scene, props, stage);
	return (
		// A group, not an image: an image's children are presentational, which would hide the data
		// table inside it, and a focusable image reads oddly. A group named by the summary and
		// called a chart is announced as "<summary>, chart" on focus, and its table stays readable.
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and a chart holds none
		<div ref={ref} role="group" aria-roledescription="chart" {...boxOf(props, scene)} {...handlers}>
			<div ref={stage} className="dd-c-stage" style={STAGE}>
				<div
					className="dd-c-picture"
					aria-hidden="true"
					// biome-ignore lint/security/noDangerouslySetInnerHtml: renderSvg escapes every text and attribute it writes
					dangerouslySetInnerHTML={{ __html: svg }}
				/>
				{scene === undefined ? null : <Lit scene={scene} stop={stop} pointer={lit?.at} ink={ink} />}
			</div>
			{scene === undefined ? null : <SceneTable scene={scene} />}
			<div className="dd-c-live" aria-live="polite" style={HIDDEN}>
				{lit?.via === "key" && stop !== undefined ? stopText(stop) : ""}
			</div>
		</div>
	);
}
