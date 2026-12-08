import { CHARTS_RENDERERS } from "@derive-to/dashboards-charts-react";
import type { TileResult, Widget } from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsProvider, Tile } from "@derive-to/dashboards-react";
import type { CSSProperties } from "react";
import { isRefused, type Working as Shown, type StoredAnswer, type StoredAnswers } from "./format";
import { Working } from "./Working";
import type { PageWords } from "./words";

export type PageChartProps = {
	/** The element's id: the tile's id, as a widget's is on a dashboard. */
	id: string;
	widget: Widget;
	/** The answer script's content; none on a page not yet filled. */
	stored: StoredAnswers | undefined;
	/** Whether the chart is waiting on its host for an answer: a live page's, as it opens. */
	asking?: boolean;
	working: Shown;
	/** A CSS length the chart is drawn at; none for as tall as what it holds. */
	height: string | undefined;
	locale: string | undefined;
	words: PageWords;
	/** A client that is never asked: a data page reads nothing. */
	client: DashboardsClient;
};

/** A stored answer as a tile's result: the answer (or its refusal) under the element's id. */
function resultOf(id: string, stored: StoredAnswer): TileResult {
	if (isRefused(stored)) return { widgetId: id, error: stored.error };
	const { filledAt: _at, endpoint: _from, labels: _labels, ...answer } = stored;
	return { ...answer, widgetId: id };
}

/** Text with `code` in backticks, as the words write a command: each part keyed by where it starts. */
function Said({ text }: { text: string }) {
	const parts = text.split("`").map((part, i, all) => ({
		part,
		code: i % 2 === 1,
		at: all.slice(0, i).join("`").length,
	}));
	return (
		<p className="dd-page-empty">
			{parts.map(({ part, code, at }) =>
				code ? <code key={at}>{part}</code> : <span key={at}>{part}</span>,
			)}
		</p>
	);
}

/**
 * The chart itself: its tile, drawn from its answer; a tile loading while its host is asked
 * for one; and words in its place where it has neither.
 */
function Drawn(props: PageChartProps) {
	const main = props.stored?.["main"];
	if (main === undefined && props.asking !== true) return <Said text={props.words.noData} />;
	return (
		<Tile
			widgetId={props.id}
			widget={props.widget}
			result={main === undefined ? undefined : resultOf(props.id, main)}
			loading={main === undefined}
			fit={props.height === undefined}
		/>
	);
}

/**
 * A page's chart: the widget's tile, framed with its title, description and CSV as on a
 * dashboard, drawn from the stored answer by the tile renderers a dashboard uses; no Rows, no
 * drill, no notes, no edit. Under it, how it was worked out. A chart with no answer yet says so,
 * and never draws as a zero; one still asking its host for its answer is a tile loading.
 */
export function PageChart(props: PageChartProps) {
	const main = props.stored?.["main"];
	const sized: CSSProperties | undefined =
		props.height === undefined ? undefined : { height: props.height };
	return (
		<DashboardsProvider
			client={props.client}
			renderers={CHARTS_RENDERERS}
			{...(props.locale === undefined ? {} : { locale: props.locale })}
		>
			<div
				className="dd-page-chart"
				style={sized}
				{...(props.height === undefined ? {} : { "data-height": "" })}
			>
				<Drawn {...props} />
			</div>
			{main === undefined || isRefused(main) || props.working === "none" ? null : (
				<Working widget={props.widget} answer={main} shown={props.working} words={props.words} />
			)}
		</DashboardsProvider>
	);
}

/** In a chart's place when its question or its answer could not be read. */
export function Unreadable({ words }: { words: PageWords }) {
	return <Said text={words.unreadable} />;
}
