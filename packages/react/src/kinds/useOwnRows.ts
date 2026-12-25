import {
	canonical,
	type DateRange,
	isDateRange,
	sharedDisplay,
	type Widget,
} from "@derive-to/dashboards-core";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useDashboards } from "../context";
import { exportRows } from "../export/csv";
import type { CellFormat, Messages } from "../messages";
import { BoardFactsContext, OwnFileContext } from "./context";
import { answerFrom, readyOwn } from "./rows";
import type { BoardFacts, KindView, OwnData, OwnReady, OwnRequest, OwnRows, SortBy } from "./types";

/** A tile drawn outside a dashboard (in a page that edits one): no filters. */
const NO_FACTS: Partial<BoardFacts> & Pick<BoardFacts, "scope" | "controls" | "picks"> = {
	scope: { bySource: {} },
	controls: [],
	picks: {},
};

/** The dates in force: the viewer's pick, else the dashboard's. */
function datesOf({ controls, picks, scope }: typeof NO_FACTS): DateRange | undefined {
	const control = controls.find((c) => c.kind === "date_range");
	const picked = control === undefined ? undefined : picks[control.id];
	return picked !== undefined && isDateRange(picked) ? picked : scope.dateRange;
}

/** What of the dashboard a widget reads by: it may keep its own dates, or take no filter pick. */
function heldTo(facts: typeof NO_FACTS, display: Widget["display"]): typeof NO_FACTS {
	const { keepDateRange = false, keepFilters = false } = sharedDisplay(display);
	if (!keepDateRange && !keepFilters) return facts;
	const taken = facts.controls.filter(
		(c) => !(c.kind === "date_range" ? keepDateRange : keepFilters),
	);
	const ids = new Set(taken.map((control) => control.id));
	const { dateRange: _own, ...scope } = facts.scope;
	return {
		...facts,
		scope: keepDateRange ? scope : facts.scope,
		picks: Object.fromEntries(Object.entries(facts.picks).filter(([id]) => ids.has(id))),
	};
}

/** What the rows are asked for now, one object while nothing they depend on changes. */
function useRequest(
	{ options, display }: { options: unknown; display: Widget["display"] },
	sort: SortBy | undefined,
): OwnRequest {
	const { contextKey } = useDashboards();
	const facts = heldTo(useContext(BoardFactsContext) ?? NO_FACTS, display);
	const { scope, controls, picks, dashboardId } = facts;
	const dateRange = datesOf(facts);
	const key = canonical(
		[options, dashboardId, scope, controls, picks, sort, contextKey].map((v) => v ?? null),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key is all of it as text, so an equal request made again is the same.
	return useMemo(
		() => ({
			key,
			dashboardId,
			scope: dateRange === undefined ? scope : { ...scope, dateRange },
			dateRange,
			controls,
			picks,
			sort,
		}),
		[key],
	);
}

/**
 * The rows a read gave to draw: those asked for, or the ones it offers while they load. Rows it
 * says are ready but that answer another question are neither.
 */
function drawnOf(data: OwnData, key: string): { rows: OwnRows; updating: boolean } | undefined {
	if (data.state === "failed") return undefined;
	if (data.state === "loading")
		return data.before === undefined ? undefined : { rows: data.before, updating: true };
	return data.rows.for === key ? { rows: data.rows, updating: false } : undefined;
}

type Failed = Extract<OwnData, { state: "failed" }>;

/**
 * The rows a kind's view reads itself, as its Tile takes them. The order a person asks for is
 * part of what is asked, so it is of every row, not of those here. An answer to an earlier
 * question never takes the place of a later one's: it is drawn as being updated.
 */
export function useOwnRows(a: {
	read: NonNullable<KindView["useData"]>;
	options: unknown;
	display: Widget["display"];
	context: unknown;
	format: CellFormat & { messages: Messages };
	widgetId: string;
}): OwnReady | Failed | { state: "loading" } {
	const { read, options, display, format, widgetId } = a;
	const [sort, setSort] = useState<SortBy>();
	const request = useRequest({ options, display }, sort);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `kindView` tied the view to its kind's context; the provider holds the host's own
	const data = read({ options, request, context: a.context as never });
	const kept = useRef<{ rows: OwnRows; sort: SortBy | undefined } | undefined>(undefined);
	const drawn = drawnOf(data, request.key);
	// The latest rows to what is asked now: what a reader sees while the next question is out.
	if (drawn !== undefined && !drawn.updating) kept.current = { rows: drawn.rows, sort };
	const rows =
		drawn !== undefined && !drawn.updating ? drawn.rows : (kept.current?.rows ?? drawn?.rows);
	// How the rows shown are ordered: what is asked for now is not, until its rows are here.
	const sorted = kept.current?.sort;
	useOwnFile(rows, format.messages, widgetId);
	const { locale, percentPlaces, messages, timeZone } = format;
	const ready = useMemo(
		() =>
			rows === undefined
				? undefined
				: readyOwn(rows, {
						widgetId,
						format: {
							messages,
							...(locale === undefined ? {} : { locale }),
							...(percentPlaces === undefined ? {} : { percentPlaces }),
							...(timeZone === undefined ? {} : { timeZone }),
						},
					}),
		[rows, widgetId, messages, locale, percentPlaces, timeZone],
	);
	return useMemo(() => {
		if (data.state === "failed") return data;
		if (ready === undefined) return { state: "loading" };
		const sorts = ready.columns.some((column) => column.sortable);
		return {
			...ready,
			...(rows?.for === request.key ? {} : { updating: true as const }),
			...(sorts ? { sorted, sort: setSort } : {}),
		};
	}, [data, ready, rows, request.key, sorted]);
}

/** Offers the rows as a file in the tile's menu: every row where the view can read them all. */
function useOwnFile(rows: OwnRows | undefined, messages: Messages, widgetId: string) {
	const offer = useContext(OwnFileContext);
	const latest = useRef(rows);
	latest.current = rows;
	const any = rows !== undefined && rows.rows.length > 0;
	useEffect(() => {
		offer(
			any
				? () => {
						const now = latest.current;
						if (now === undefined) return Promise.resolve([]);
						if (now.csv !== undefined) return now.csv();
						return Promise.resolve(exportRows(answerFrom(now, widgetId), messages));
					}
				: undefined,
		);
		return () => {
			offer();
		};
	}, [any, offer, messages, widgetId]);
}
