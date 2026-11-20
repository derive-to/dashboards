import { sharedDisplay, type TileResult, type Widget } from "@derive-to/dashboards-core";
import { memo, useContext, useState } from "react";
import { useDashboards } from "./context";
import type { TileDrill } from "./drill/props";
import { Roving } from "./roving";
import { SeriesSlotsContext } from "./scope";
import { seriesSlots } from "./series-slots";
import { rendererOf, TileState, Unrendered } from "./TileState";

// A tile's body: its answer drawn by its kind's renderer, or the state it is in instead
// (`TileState.tsx`), with the marks of whatever is drawn one tab stop (`roving.tsx`).

type BodyProps = {
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	drill: TileDrill | undefined;
	/** Whether the tile is as tall as what it holds (`TileRendererProps.fit`). */
	fit?: boolean | undefined;
};

/** Whether an answer has rows to draw. */
export const drawable = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/** The answer drawn: a memo of its own, so a change to the tile's buttons or badge never draws the chart again. */
const Body = memo(function Body({ widget, result, loading, drill, fit }: BodyProps) {
	const { renderers, locale, messages, link } = useDashboards();
	// Outside a dashboard (one tile on a page of the host's) the tile keeps a book of its own, so
	// a filter still repaints no series of it.
	const shared = useContext(SeriesSlotsContext);
	const [own] = useState(seriesSlots);
	const slots = shared ?? own;
	if (!drawable(result)) {
		const { empty } = sharedDisplay(widget.display);
		return <TileState result={result} loading={loading} empty={empty ?? messages.noData} />;
	}
	const Renderer = rendererOf(renderers, widget.kind);
	return Renderer === undefined ? (
		<Unrendered kind={widget.kind} />
	) : (
		<Renderer
			answer={result}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
			{...(drill === undefined ? {} : { drill })}
			{...(link === undefined ? {} : { link })}
			{...(fit === true ? { fit } : {})}
			timeZone={result.receipt.calendar.timezone}
			slots={slots}
		/>
	);
});

/** A tile's body: its answer or its state, its marks one tab stop with arrow keys between them. */
export function TileBody(props: BodyProps) {
	return (
		<Roving className="dd-tile-body">
			<Body {...props} />
		</Roving>
	);
}
