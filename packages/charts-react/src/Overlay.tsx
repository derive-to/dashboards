import {
	ENGLISH,
	type HoverItem,
	type HoverStop,
	heldNodes,
	litNodes,
	paintCss,
	renderNodes,
	type Scene,
	type SceneNode,
} from "@derive-to/dashboards-charts";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { anchorOf, tipPlace } from "./tip-place";
import { heldOf, roomFor } from "./tip-room";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

// What a lit stop draws over the picture: the marks the scene says light at it (`litNodes`),
// written by the same renderer as the picture, and a tooltip beside it. The picture itself
// never changes as the pointer moves; only this layer does.

/**
 * Layout the overlay cannot do without, set inline so it holds without any stylesheet. The
 * tooltip's look (its background, border and grid) is in `chart.css`.
 */
const LAYER: CSSProperties = { position: "absolute", inset: 0, pointerEvents: "none" };
const TIP: CSSProperties = { position: "absolute", left: 0, top: 0, pointerEvents: "none" };

/** A stop with a value a caller holds, and which of its values those are. */
export type Held = { stop: HoverStop; items: readonly HoverItem[] };

/**
 * What a caller's held stop (`ChartProps.held`) draws: the marks of the other stops faded back
 * (`heldNodes`), for as long as it is held, and the stop itself lit as a pointer over it lights
 * it, with no tooltip, while no stop is lit by a pointer or a key: one stop is lit at a time.
 */
export function HeldMarks(props: {
	scene: Scene | undefined;
	held: Held | undefined;
	lit: HoverStop | undefined;
}) {
	const { scene, held } = props;
	// The stop as its held values alone: along a line, only their own marks are lit.
	const own = useMemo(
		() => (held === undefined ? undefined : { ...held.stop, items: held.items }),
		[held],
	);
	if (scene === undefined || held === undefined || own === undefined) return null;
	return (
		<>
			<Veil scene={scene} held={held} />
			{props.lit === undefined ? <LitMarks scene={scene} stop={own} /> : null}
		</>
	);
}

/** Scene nodes over the picture, in the scene's own coordinates. */
function Layer({ scene, nodes, veil }: { scene: Scene; nodes: SceneNode[]; veil?: boolean }) {
	const marks = useMemo(() => renderNodes(nodes), [nodes]);
	const { width, height } = scene;
	return (
		<svg
			className={veil === true ? "dd-c-layer dd-c-veil" : "dd-c-layer"}
			aria-hidden="true"
			width={width}
			height={height}
			viewBox={`0 0 ${String(width)} ${String(height)}`}
			style={LAYER}
			// biome-ignore lint/security/noDangerouslySetInnerHtml: renderNodes escapes every text and attribute it writes
			dangerouslySetInnerHTML={{ __html: marks }}
		/>
	);
}

/** What fades the marks that are not of the values held; nothing for a stop that fades none. */
function Veil({ scene, held }: { scene: Scene; held: Held }) {
	const nodes = useMemo(() => heldNodes(scene, held.stop, held.items), [scene, held]);
	return nodes.length === 0 ? null : <Layer scene={scene} nodes={nodes} veil />;
}

/** The marks of a lit stop. */
function LitMarks({ scene, stop }: { scene: Scene; stop: HoverStop }) {
	const nodes = useMemo(() => litNodes(scene, stop), [scene, stop]);
	return <Layer scene={scene} nodes={nodes} />;
}

/**
 * One value of the tooltip: its swatch, its name, its value, and what it is read against;
 * marked when it is the value the keyboard chose.
 */
function Row({ item, chosen }: { item: HoverItem; chosen: boolean }) {
	return (
		<div className="dd-c-tip-row" data-chosen={chosen ? "" : undefined}>
			<span className="dd-c-swatch" style={{ background: paintCss(item.color) }} />
			<span className="dd-c-tip-label">{item.label}</span>
			<span className="dd-c-tip-value">{item.value}</span>
			{item.aside === undefined ? null : <span className="dd-c-tip-aside">{item.aside}</span>}
		</div>
	);
}

/** What a tooltip is placed by: its scene and stop, the pointer for a ranked bar, and its hint. */
export type TipAt = {
	scene: Scene;
	stop: HoverStop;
	pointer?: { x: number } | undefined;
	/** What selecting the stop does, said under its values. */
	hint?: string | undefined;
	/** A finger lit the stop: the hint is its way in, a button. */
	tappable?: boolean | undefined;
	/** The place of the item the keyboard chose, marked when the stop has more than one. */
	chosen?: number | undefined;
	/** What a stop with no value (a gap) says under its title, as the hidden table writes it. */
	noValue?: string | undefined;
	/** Says how many of the stop's values there was no room for, in the chart's words. */
	more?: ((count: number) => string) | undefined;
};

/**
 * The stop's values a tooltip holds: all of them, or in a box too short for all, a run of
 * `rows` of them with the chosen one among them, and under it how many are left out.
 */
function Values(at: Pick<TipAt, "stop" | "chosen" | "more"> & { rows: number }) {
	const { stop, chosen, more = ENGLISH.more } = at;
	const { from, to } = heldOf(stop.items.length, at.rows, chosen);
	const left = stop.items.length - (to - from);
	return (
		<>
			{stop.items.slice(from, to).map((item, i) => (
				<Row key={item.key} item={item} chosen={stop.items.length > 1 && from + i === chosen} />
			))}
			{left === 0 ? null : <div className="dd-c-tip-more">{more(left)}</div>}
		</>
	);
}

/**
 * The tooltip. It is placed once it is drawn, when its own size is known: beside the stop,
 * flipped to the left near the right edge, or for a ranked bar beside the pointer past every
 * row's reach, else over its row; always inside the chart's box. A box too short for all of a
 * stop's values holds as many as it has room for, the chosen one among them, and counts the
 * rest (`tip-room.ts`). A stop with no value says `noValue` under its title. Hidden from
 * screen readers, which hear the stop from the chart's live region instead.
 */
export function Tip({ scene, stop, pointer, hint, tappable, chosen, noValue, more }: TipAt) {
	const ref = useRef<HTMLDivElement>(null);
	// How many of this stop's values its box had room for when it was last drawn too tall.
	const [room, setRoom] = useState<{ stop: HoverStop; rows: number }>();
	const rows = room?.stop === stop ? room.rows : stop.items.length;
	// Placed again whenever what it holds may change its size, not only when it moves: the hint
	// comes and goes as the keyboard moves between one stop's values.
	useClientLayoutEffect(() => {
		const tip = ref.current;
		const { hover, width, height } = scene;
		if (tip === null || hover === undefined) return;
		const fits = roomFor(tip, height);
		if (fits !== undefined) {
			setRoom({ stop, rows: fits });
			return;
		}
		// If even the chosen row and its context need more room, let the reader scroll the bounded tip.
		tip.style.pointerEvents = tip.scrollHeight > tip.clientHeight ? "auto" : "none";
		const place = tipPlace(
			anchorOf(hover, stop, pointer),
			{ width: tip.offsetWidth, height: tip.offsetHeight },
			{ width, height },
		);
		tip.style.transform = `translate(${String(Math.round(place.left))}px, ${String(Math.round(place.top))}px)`;
	}, [scene, stop, pointer, hint, chosen, noValue, rows]);
	return (
		<div
			ref={ref}
			className="dd-c-tip"
			data-single={stop.items.length === 1 || undefined}
			aria-hidden="true"
			style={TIP}
		>
			<div className="dd-c-tip-title">
				{stop.title}
				{stop.note === undefined ? null : <span className="dd-c-tip-note">{stop.note}</span>}
			</div>
			<Values stop={stop} chosen={chosen} more={more} rows={rows} />
			{stop.items.length > 0 || noValue === undefined ? null : (
				<div className="dd-c-tip-empty">{noValue}</div>
			)}
			{hint === undefined || stop.items.length === 0 ? null : (
				<Hint hint={hint} tappable={tappable === true} />
			)}
		</div>
	);
}

/**
 * What selecting the stop does, under its values. A pointer reads it and clicks the mark. A
 * finger lit the stop with a tap and has no hover to read by, so for a finger it is the way in:
 * a button, which the chart opens the lit value by (`pointer.ts`), wherever the tooltip floats.
 * It is out of the tab order, as the tooltip is out of a screen reader's reading: the keyboard
 * and a screen reader open a value by the chart's own keys and its table.
 */
function Hint({ hint, tappable }: { hint: string; tappable: boolean }) {
	if (!tappable) return <div className="dd-c-tip-hint">{hint}</div>;
	return (
		<button
			type="button"
			tabIndex={-1}
			className="dd-c-tip-hint"
			data-tip-open=""
			style={{ pointerEvents: "auto" }}
		>
			{hint}
		</button>
	);
}

/** The lit stop's marks and tooltip, over the picture: a tooltip's own props, with no stop when none is lit. */
export function LitLayer(at: Omit<TipAt, "stop"> & { stop: HoverStop | undefined }) {
	const { scene, stop } = at;
	if (scene.hover === undefined || stop === undefined) return null;
	return (
		<>
			<LitMarks scene={scene} stop={stop} />
			<Tip
				scene={scene}
				stop={stop}
				pointer={at.pointer}
				hint={at.hint}
				tappable={at.tappable}
				chosen={at.chosen}
				noValue={at.noValue}
				more={at.more}
			/>
		</>
	);
}
