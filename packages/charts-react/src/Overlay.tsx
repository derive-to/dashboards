import type { Box, Hover, HoverStop } from "@derive-to/dashboards-charts";
import { type CSSProperties, useRef } from "react";
import { anchorOf, type Ink, paint, tipPlace } from "./hover";
import { useClientLayoutEffect } from "./size";

// What a lit stop draws over the picture: a soft box over its band, or a hairline rule through
// the plot, a ringed dot at each value, and a tooltip beside it. The picture itself never
// changes as the pointer moves; only this layer does.

/** Layout the overlay cannot do without, set inline so the chart works with no stylesheet. */
const LAYER: CSSProperties = { position: "absolute", inset: 0, pointerEvents: "none" };
const TIP: CSSProperties = { position: "absolute", left: 0, top: 0, pointerEvents: "none" };

/** The band as a soft box, or for stops along x a rule through the plot; nothing else. */
function Guide({ hover, stop, plot }: { hover: Hover; stop: HoverStop; plot: Box }) {
	if (stop.band !== undefined)
		return (
			<rect
				className="dd-c-band"
				x={stop.band.x}
				y={stop.band.y}
				width={stop.band.width}
				height={stop.band.height}
				rx={3}
				fill="var(--dd-ink)"
				opacity={0.06}
			/>
		);
	if (hover.snap !== "x") return null;
	// Half a pixel off the whole puts a 1px rule on one row of pixels, crisp.
	const x = Math.round(stop.x) + 0.5;
	return (
		<line
			className="dd-c-rule"
			x1={x}
			x2={x}
			y1={plot.y}
			y2={plot.y + plot.height}
			stroke="var(--dd-muted)"
			strokeOpacity={0.6}
			strokeWidth={1}
		/>
	);
}

/** The marks of a lit stop, in the scene's own coordinates. */
export function HoverMarks(at: {
	hover: Hover;
	stop: HoverStop;
	plot: Box;
	width: number;
	height: number;
}) {
	const { stop } = at;
	return (
		<svg
			className="dd-c-layer"
			aria-hidden="true"
			width={at.width}
			height={at.height}
			viewBox={`0 0 ${String(at.width)} ${String(at.height)}`}
			style={LAYER}
		>
			<Guide hover={at.hover} stop={stop} plot={at.plot} />
			{stop.band === undefined
				? stop.items.map((item) => (
						<circle
							key={item.key}
							cx={item.x}
							cy={item.y}
							r={4}
							fill={paint(item.color)}
							stroke="var(--dd-surface)"
							strokeWidth={2}
						/>
					))
				: null}
		</svg>
	);
}

/** One value of the tooltip: its swatch, its name, its value, and what it is read against. */
function Row({ item }: { item: HoverStop["items"][number] }) {
	return (
		<div className="dd-c-tip-row">
			<span className="dd-c-swatch" style={{ background: paint(item.color) }} />
			<span className="dd-c-tip-label">{item.label}</span>
			<span className="dd-c-tip-value">{item.value}</span>
			{item.aside === undefined ? null : <span className="dd-c-tip-aside">{item.aside}</span>}
		</div>
	);
}

/** What a tooltip is placed by: its stop, the chart's size, and for ranked bars the pointer and the rows' ink. */
export type TipAt = {
	hover: Hover;
	stop: HoverStop;
	width: number;
	height: number;
	pointer?: { x: number } | undefined;
	ink?: readonly Ink[] | undefined;
};

/**
 * The tooltip. It is placed once it is drawn, when its own size is known: beside the stop,
 * flipped to the left near the right edge, or for a ranked bar beside the pointer clear of the
 * rows' ink, else over its row; always inside the chart's box. Hidden from screen readers, which
 * hear the stop from the chart's live region instead.
 */
export function Tip(at: TipAt) {
	const ref = useRef<HTMLDivElement>(null);
	const { hover, stop, width, height, pointer, ink } = at;
	useClientLayoutEffect(() => {
		const tip = ref.current;
		if (tip === null) return;
		const place = tipPlace(
			anchorOf(hover, stop, { pointer, ink }),
			{ width: tip.offsetWidth, height: tip.offsetHeight },
			{ width, height },
		);
		tip.style.transform = `translate(${String(Math.round(place.left))}px, ${String(Math.round(place.top))}px)`;
	}, [hover, stop, width, height, pointer, ink]);
	return (
		<div ref={ref} className="dd-c-tip" aria-hidden="true" style={TIP}>
			<div className="dd-c-tip-title">
				{stop.title}
				{stop.note === undefined ? null : <span className="dd-c-tip-note">{stop.note}</span>}
			</div>
			{stop.items.map((item) => (
				<Row key={item.key} item={item} />
			))}
		</div>
	);
}
