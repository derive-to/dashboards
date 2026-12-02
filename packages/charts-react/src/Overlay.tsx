import {
	anchorOf,
	ENGLISH,
	type HoverItem,
	type HoverStop,
	heldNodes,
	litNodes,
	paintCss,
	renderNodes,
	type Scene,
	type SceneNode,
	tipOutside,
	tipPlace,
} from "@derive-to/dashboards-charts";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { heldOf, roomFor, tooShort } from "./tip-room";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

// What a lit stop draws over the picture: the marks the scene says light at it (`litNodes`),
// written by the same renderer as the picture, and a tooltip beside it. The picture itself
// never changes as the pointer moves; only this layer does. A chart whose marks cross is lit
// by fading the rest of its plot and drawing the stop's own marks again; that too is `litNodes`.

/**
 * Layout the overlay cannot do without, set inline so it holds without any stylesheet. The
 * tooltip's look (its background, border and grid) is in `chart.css`.
 */
const LAYER: CSSProperties = { position: "absolute", inset: 0, pointerEvents: "none" };
const TIP: CSSProperties = { position: "absolute", left: 0, top: 0, pointerEvents: "none" };
/**
 * A tooltip outside its box is in the page's top layer, over everything and clipped by nothing:
 * it is placed in the window, and gives up the margins and the edges a popover has by default.
 */
const OUTSIDE: CSSProperties = { ...TIP, position: "fixed", inset: "0 auto auto 0", margin: 0 };

/** A stop with a value a caller holds, and which of its values those are. */
export type Held = { stop: HoverStop; items: readonly HoverItem[] };

/**
 * What a caller's held stop (`ChartProps.held`) draws: the marks of the other stops faded back
 * (`heldNodes`), for as long as it is held, and the stop itself lit as a pointer over it lights
 * it, with no tooltip, while no stop is lit by a pointer or a key: one stop is lit at a time.
 *
 * In a chart that isolates (`Hover.isolate`), where marks cross, a stop is read alone: what
 * fades the rest already holds the held stop's own marks, drawn again over it, and that is all
 * of how such a stop is lit. So it is drawn once, and gives way whole to a stop lit by a pointer
 * or a key, which fades the rest for itself; a second veil over the first would fade the
 * picture twice.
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
	const free = props.lit === undefined;
	if (scene.hover?.isolate === true) return free ? <Veil scene={scene} held={held} /> : null;
	return (
		<>
			<Veil scene={scene} held={held} />
			{free ? <LitMarks scene={scene} stop={own} /> : null}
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

/** Whether the page can draw an element in its top layer (the Popover API): every current browser can. */
const floats = (tip: HTMLElement) => typeof tip.showPopover === "function";

/**
 * Puts a tooltip in the page's top layer, or takes it out. There no box of the host's clips it
 * and nothing is drawn over it, and it stays where it is in the document, so it keeps the
 * theme's variables and its typeface.
 */
function float(tip: HTMLElement, on: boolean) {
	// The attribute is there exactly while the tooltip is in the top layer: both are set here alone.
	if (!floats(tip) || on === tip.hasAttribute("popover")) return;
	if (on) {
		tip.setAttribute("popover", "manual");
		tip.showPopover();
	} else {
		tip.hidePopover();
		tip.removeAttribute("popover");
	}
}

/** How far each edge of a box is from the same edge of the window; its left and top are its corner there. */
function windowRoom(box: Element) {
	const { left, top, right, bottom } = box.getBoundingClientRect();
	const { clientWidth, clientHeight } = document.documentElement;
	return { left, top, right: clientWidth - right, bottom: clientHeight - bottom };
}

const moveTo = (tip: HTMLElement, left: number, top: number) => {
	tip.style.transform = `translate(${String(Math.round(left))}px, ${String(Math.round(top))}px)`;
};

/** A tooltip as it is drawn, with the stage it is over: nothing before it is drawn, or for a scene with no stops. */
function drawnOf(tip: HTMLElement | null, scene: Scene) {
	const stage = tip?.parentElement ?? null;
	const { hover } = scene;
	return tip === null || stage === null || hover === undefined ? undefined : { tip, stage, hover };
}

type Drawn = NonNullable<ReturnType<typeof drawnOf>>;
type Placed = Pick<TipAt, "scene" | "stop" | "pointer">;

/**
 * Places a tooltip inside its box. A tooltip with more values than the box has room for is not
 * placed: the number it has room for is given back, for it to be drawn again with those.
 */
function placeInside({ tip, hover }: Drawn, { scene, stop, pointer }: Placed): number | undefined {
	const fits = roomFor(tip, scene.height);
	if (fits !== undefined) return fits;
	// If even the chosen row and its context need more room, let the reader scroll the bounded tip.
	tip.style.pointerEvents = tip.scrollHeight > tip.clientHeight ? "auto" : "none";
	const size = { width: tip.offsetWidth, height: tip.offsetHeight };
	const at = tipPlace(anchorOf(hover, stop, pointer), size, scene);
	moveTo(tip, at.left, at.top);
	return undefined;
}

function overlaps(
	actions: DOMRect,
	tip: { left: number; top: number; width: number; height: number },
) {
	return (
		tip.left < actions.right &&
		tip.left + tip.width > actions.left &&
		tip.top < actions.bottom &&
		tip.top + tip.height > actions.top
	);
}

/** Places a tooltip outside its box: in the window, from where its box is in it now. */
function placeOutside({ tip, stage, hover }: Drawn, { scene, stop, pointer }: Placed) {
	const around = windowRoom(stage);
	const size = { width: tip.offsetWidth, height: tip.offsetHeight };
	const at = tipOutside(anchorOf(hover, stop, pointer), size, scene, around);
	const left = around.left + at.left;
	const top = around.top + at.top;
	const actions = stage
		.closest(".dd-tile")
		?.querySelector(".dd-tile-actions")
		?.getBoundingClientRect();
	const covers = actions !== undefined && overlaps(actions, { left, top, ...size });
	const below = around.top + scene.height + 8;
	if (covers && below + size.height <= document.documentElement.clientHeight)
		moveTo(tip, left, below);
	else if (covers && actions.left > size.width + 8) moveTo(tip, actions.left - size.width - 8, top);
	else moveTo(tip, left, top);
}

/**
 * Places the tooltip once it is drawn, and again whenever what it holds may change its size:
 * the hint comes and goes as the keyboard moves between one stop's values. Says how many of
 * the stop's values the tooltip holds, and whether it stands outside its box.
 */
function usePlaced(ref: { current: HTMLDivElement | null }, at: TipAt) {
	const { scene, stop, pointer, hint, chosen, noValue } = at;
	// How many of this stop's values its box had room for when it was last drawn too tall.
	const [room, setRoom] = useState<{ stop: HoverStop; rows: number }>();
	// The scene whose box was found too short for a tooltip of one value: its tooltips stand outside it.
	const [short, setShort] = useState<Scene>();
	const outside = short === scene;
	const rows = !outside && room?.stop === stop ? room.rows : stop.items.length;
	// Puts a tooltip that stands outside its box where its box now is.
	const follow = useRef<(() => void) | undefined>(undefined);
	useClientLayoutEffect(() => {
		const drawn = drawnOf(ref.current, scene);
		if (drawn === undefined) return;
		if (!outside && floats(drawn.tip) && tooShort(drawn.tip, scene.height)) {
			setShort(scene);
			return;
		}
		float(drawn.tip, outside);
		const place = () => {
			placeOutside(drawn, { scene, stop, pointer });
		};
		follow.current = outside ? place : undefined;
		follow.current?.();
		const fits = outside ? undefined : placeInside(drawn, { scene, stop, pointer });
		if (fits !== undefined) setRoom({ stop, rows: fits });
	}, [scene, stop, pointer, hint, chosen, noValue, rows, outside]);
	// A tooltip in the window follows its box as the page scrolls or the window changes size.
	useEffect(() => {
		if (!outside) return;
		const again = () => follow.current?.();
		window.addEventListener("scroll", again, { capture: true, passive: true });
		window.addEventListener("resize", again);
		return () => {
			window.removeEventListener("scroll", again, { capture: true });
			window.removeEventListener("resize", again);
		};
	}, [outside]);
	return { rows, outside };
}

/**
 * The tooltip. It is placed once it is drawn, when its own size is known: a margin clear of what
 * its stop lights, on whichever side has room, or for a ranked bar beside the pointer past every
 * row's reach, else over its row; always inside the chart's box (`tipPlace`). A box too short for all of a
 * stop's values holds as many as it has room for, the chosen one among them, and counts the
 * rest (`tip-room.ts`). A box too short for a tooltip of even one value (the small chart beside
 * a headline number) holds none of it: the tooltip stands outside the box, over it or under it,
 * in the page's top layer, where nothing clips it (`tipOutside`). A stop with no value says
 * `noValue` under its title. Hidden from screen readers, which hear the stop from the chart's
 * live region instead.
 */
export function Tip(at: TipAt) {
	const { stop, hint, tappable, chosen, noValue, more } = at;
	const ref = useRef<HTMLDivElement>(null);
	const { rows, outside } = usePlaced(ref, at);
	return (
		<div
			ref={ref}
			className="dd-c-tip"
			data-single={stop.items.length === 1 || undefined}
			data-outside={outside || undefined}
			aria-hidden="true"
			style={outside ? OUTSIDE : TIP}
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
