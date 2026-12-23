import { readOptions, type Widget } from "@derive-to/dashboards-core";
import { useContext, useMemo } from "react";
import { useDashboards } from "../context";
import { ENGLISH } from "../english";
import type { TileRendererProps } from "../renderers/props";
import { Loading, NotRead, Refused } from "../StateSaid";
import { answersOf, leadOf } from "../tile-queries";
import { BoardFactsContext, TileEditingContext } from "./context";
import { readyFrom } from "./rows";
import type { Frame, KindView, Ready, TileData } from "./types";
import { useOwnRows } from "./useOwnRows";

// A kind's view drawn as a tile: its options read as its kind reads them, what its queries
// answered, and how it is edited. Until there is something to draw the tile says so itself, so
// a view draws what it has and never a loading or a failed state.

type Drawn = { view: KindView; tile: TileRendererProps };

/** What each query the kind names came to, by its name. */
function slotsOf({ view, tile }: Drawn): Record<string, TileData> {
	const { answer, widget } = tile;
	const lead = leadOf(answer);
	const others = answersOf(answer) ?? {};
	const read = (name: string): TileData => {
		const query = widget.queries[name];
		if (query === undefined) return { state: "none" };
		if (name === lead) return readyFrom(answer, { query, format: tile, drill: tile.drill });
		const other = others[name];
		if (other === undefined) return { state: "loading" };
		return "error" in other
			? { state: "failed", error: other.error }
			: readyFrom(other, { query, format: tile });
	};
	return Object.fromEntries(Object.keys(view.kind.queries).map((name) => [name, read(name)]));
}

/** What the page around the tile gives a view, of what it gives a renderer. */
function frameOf(
	tile: TileRendererProps,
	at: { widgetId: string; dashboardId: string | undefined },
): Frame {
	const { answer: _answer, widget, ...frame } = tile;
	const { widgetId, dashboardId } = at;
	const on = dashboardId === undefined ? {} : { dashboardId };
	return { ...frame, ...on, widgetId, title: widget.title };
}

function useOptions(view: KindView, display: Widget["display"]) {
	return useMemo(() => readOptions(view.kind, display), [view.kind, display]);
}

type Told = { frame: Frame; options: unknown };

/** A view of what the server answered. */
function Asked({ view, tile, frame, options }: Drawn & Told) {
	const { context } = useDashboards();
	const editing = useContext(TileEditingContext);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the rest of a tile's props are the frame's, and change with it.
	const data = useMemo(() => slotsOf({ view, tile }), [view, tile.answer, tile.widget, tile.drill]);
	return (
		<view.Tile
			{...frame}
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `slotsOf` gives each query the kind names, and `kindView` tied the Tile to those names
			data={data as Record<string, TileData> & { own: Ready }}
			options={options}
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `kindView` tied the view to its kind's context; the provider holds the host's own
			context={context as never}
			{...(editing === undefined ? {} : { editing })}
		/>
	);
}

/** A view of rows it reads itself, its state said for it until there are some. */
function Own({ view, tile, frame, options, read }: Drawn & Told & { read: Reads }) {
	const { context } = useDashboards();
	const editing = useContext(TileEditingContext);
	const own = useOwnRows({ read, options, context, format: tile, widgetId: frame.widgetId });
	if (own.state === "loading") return <Loading />;
	if (own.state === "failed") return <NotRead said={own.error.message} again={own.retry} />;
	return (
		<view.Tile
			{...frame}
			data={{ own }}
			options={options}
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `kindView` tied the view to its kind's context; the provider holds the host's own
			context={context as never}
			{...(editing === undefined ? {} : { editing })}
		/>
	);
}

type Reads = NonNullable<KindView["useData"]>;

/** Draws a widget by its kind's view. */
export function KindTile({ view, tile }: Drawn) {
	const { messages } = tile;
	const editing = useContext(TileEditingContext);
	const dashboardId = useContext(BoardFactsContext)?.dashboardId;
	const read = useOptions(view, tile.widget.display);
	const widgetId = tile.answer.widgetId === "" ? (editing?.widgetId ?? "") : tile.answer.widgetId;
	if (!read.ok)
		return <Refused message={(messages.optionsUnread ?? ENGLISH.optionsUnread)(view.kind.label)} />;
	const told = {
		view,
		tile,
		frame: frameOf(tile, { widgetId, dashboardId }),
		options: read.options,
	};
	return view.useData === undefined ? <Asked {...told} /> : <Own {...told} read={view.useData} />;
}
