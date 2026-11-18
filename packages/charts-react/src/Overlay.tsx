import {
	type HoverItem,
	type HoverStop,
	litNodes,
	paintCss,
	renderNodes,
	type Scene,
} from "@derive-to/dashboards-charts";
import { type CSSProperties, useMemo, useRef } from "react";
import { anchorOf, tipPlace } from "./tip-place";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

// What a lit stop draws over the picture: the marks the scene says light at it (`litNodes`),
// written by the same renderer as the picture, and a tooltip beside it. The picture itself
// never changes as the pointer moves; only this layer does.

/**
 * Layout the overlay cannot do without, set inline so it holds without any stylesheet. The
 * tooltip's look (its background, border and grid) is in `chart.css`, and what is hidden
 * (`dd-sr-only`) needs the theme's stylesheet.
 */
const LAYER: CSSProperties = { position: "absolute", inset: 0, pointerEvents: "none" };
const TIP: CSSProperties = { position: "absolute", left: 0, top: 0, pointerEvents: "none" };

/** The marks of a lit stop, in the scene's own coordinates. */
function LitMarks({ scene, stop }: { scene: Scene; stop: HoverStop }) {
	const marks = useMemo(() => renderNodes(litNodes(scene, stop)), [scene, stop]);
	const { width, height } = scene;
	return (
		<svg
			className="dd-c-layer"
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
	/** The place of the item the keyboard chose, marked when the stop has more than one. */
	chosen?: number | undefined;
	/** What a stop with no value (a gap) says under its title, as the hidden table writes it. */
	noValue?: string | undefined;
};

/**
 * The tooltip. It is placed once it is drawn, when its own size is known: beside the stop,
 * flipped to the left near the right edge, or for a ranked bar beside the pointer past every
 * row's reach, else over its row; always inside the chart's box. A stop with no value says
 * `noValue` under its title. Hidden from screen readers,
 * which hear the stop from the chart's live region instead.
 */
export function Tip({ scene, stop, pointer, hint, chosen, noValue }: TipAt) {
	const ref = useRef<HTMLDivElement>(null);
	// Placed again whenever what it holds may change its size, not only when it moves: the hint
	// comes and goes as the keyboard moves between one stop's values.
	useClientLayoutEffect(() => {
		const tip = ref.current;
		const { hover, width, height } = scene;
		if (tip === null || hover === undefined) return;
		const place = tipPlace(
			anchorOf(hover, stop, pointer),
			{ width: tip.offsetWidth, height: tip.offsetHeight },
			{ width, height },
		);
		tip.style.transform = `translate(${String(Math.round(place.left))}px, ${String(Math.round(place.top))}px)`;
	}, [scene, stop, pointer, hint, chosen, noValue]);
	return (
		<div ref={ref} className="dd-c-tip" aria-hidden="true" style={TIP}>
			<div className="dd-c-tip-title">
				{stop.title}
				{stop.note === undefined ? null : <span className="dd-c-tip-note">{stop.note}</span>}
			</div>
			{stop.items.map((item, i) => (
				<Row key={item.key} item={item} chosen={stop.items.length > 1 && i === chosen} />
			))}
			{stop.items.length > 0 || noValue === undefined ? null : (
				<div className="dd-c-tip-empty">{noValue}</div>
			)}
			{hint === undefined || stop.items.length === 0 ? null : (
				<div className="dd-c-tip-hint">{hint}</div>
			)}
		</div>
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
				chosen={at.chosen}
				noValue={at.noValue}
			/>
		</>
	);
}
