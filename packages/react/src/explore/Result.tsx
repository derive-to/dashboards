import type { Widget } from "@derive-to/dashboards-core";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { KindNeeds } from "../builder/KindNeeds";
import { needOf } from "../builder/kind-needs";
import { inSentence } from "../builder/labels";
import { Body } from "../builder/Preview";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { csvOf } from "../export/csv";
import { downloadCsv } from "../export/download";
import { useDashboardMotion } from "../motion";
import { Segmented } from "../segmented";
import { TileBoundary } from "../tile-boundary";
import { type Breakdown, breakdownsFor, takeBreakdown } from "./breakdowns";
import { isOneNumber, kindsFor, segmentsOf } from "./kinds";
import { Menu } from "./Menu";
import { Pick } from "./Pick";

// The answer under the sentence: a bar with how it is drawn (the kinds that fit, then Chart or
// Table, CSV and Options), the chart itself, and a foot of steps to break it down. One number
// has no kinds to choose from, and its Options sit in the foot.

/** The kinds that fit, three as segments and the rest under More. */
function Kinds({ b, kinds }: { b: Builder; kinds: readonly string[] }) {
	const { messages } = useDashboards();
	const { shown, more } = segmentsOf(kinds, b.state.kind);
	const name = (k: string) => messages.kinds[k] ?? k;
	return (
		<Segmented
			label={messages.exploreDrawnAs}
			segments={shown.map((k) => ({ id: k, label: name(k) }))}
			chosen={b.state.kind}
			onPick={(k) => {
				b.setKind(k);
			}}
			after={
				more.length === 0 ? null : (
					<Pick
						role={messages.exploreMore}
						text={messages.exploreMore}
						name={messages.exploreMore}
						className="dd-explore-more"
						opens="menu"
						label={messages.exploreDrawnAs}
					>
						{(close) => (
							<Menu
								label={messages.exploreDrawnAs}
								options={more.map((k) => ({ id: k, label: name(k), group: "" }))}
								chosen={[]}
								onPick={(k) => {
									close();
									b.setKind(k);
								}}
							/>
						)}
					</Pick>
				)
			}
		/>
	);
}

/** Chart or Table: a table goes back to the chart drawn before it. */
function ShownAs({ b, chart }: { b: Builder; chart: string }) {
	const { messages } = useDashboards();
	const table = b.state.kind === "table";
	return (
		<Segmented
			label={messages.exploreShownAs}
			segments={[
				{ id: "chart", label: messages.exploreChart },
				{ id: "table", label: messages.exploreTable },
			]}
			chosen={table ? "table" : "chart"}
			onPick={(id) => {
				b.setKind(id === "table" ? "table" : chart);
			}}
		/>
	);
}

/** The answer as a CSV file, named by the title; not where the provider turns exports off. */
function Csv({ b, title }: { b: Builder; title: string }) {
	const { messages, csv } = useDashboards();
	const answer = b.preview.answer;
	if (!csv) return null;
	return (
		<button
			type="button"
			className="dd-button dd-quiet"
			aria-label={messages.csvLabel(title)}
			disabled={answer === undefined || b.preview.loading}
			onClick={() => {
				if (answer !== undefined) downloadCsv(title, csvOf(answer, messages));
			}}
		>
			{messages.csv}
		</button>
	);
}

/** A step's words: "By week", "By assignee name". */
function useStepText(b: Builder) {
	const { messages } = useDashboards();
	return (step: Breakdown) =>
		messages.exploreBy(
			step.kind === "grain"
				? messages.grains[step.grain]
				: inSentence(b.labelOf(step.member).replace(" › ", " ")),
		);
}

/** The steps to break the answer down, each a press away; Options beside them for one number. */
function Foot(props: { b: Builder; first: readonly string[]; options: ReactNode }) {
	const { messages } = useDashboards();
	const text = useStepText(props.b);
	const steps = breakdownsFor(props.b.state, props.b.meta, props.first);
	if (steps.length === 0 && props.options === null) return null;
	return (
		<div className="dd-explore-foot">
			{steps.length === 0 ? null : (
				<fieldset aria-label={messages.exploreBreakDown} className="dd-explore-steps">
					<span className="dd-explore-steps-label">{messages.exploreBreakDown}</span>
					{steps.map((s) => (
						<button
							key={s.kind === "grain" ? s.grain : s.member}
							type="button"
							className="dd-chip"
							onClick={() => {
								props.b.change((meta, state) => takeBreakdown(meta, state, s));
							}}
						>
							{text(s)}
						</button>
					))}
				</fieldset>
			)}
			{props.options}
		</div>
	);
}

/** The shape the answer is drawn in, for its height: over time, split, one number, a table. */
function shapeOf(b: Builder): string {
	const query = b.state.query;
	if (b.state.kind === "table") return "table";
	if (query === undefined || isOneNumber(query)) return "number";
	return query.time?.grain === undefined ? "split" : "time";
}

type Vars = CSSProperties & Record<`--dd-${string}`, string>;

/** How many rows the answer has, for a card that grows with its bars rather than a fixed one. */
function rowsOf(answer: { rows: readonly unknown[] } | undefined): Vars | undefined {
	return answer === undefined ? undefined : { "--dd-rows": String(answer.rows.length) };
}

/** The chart, drawn as a tile draws it; what the kind needs over it where it does not fit. */
function Answer({ b, widget }: { b: Builder; widget: Widget }) {
	const { messages, renderers, onError } = useDashboards();
	const { mode } = useDashboardMotion();
	const answer = b.preview.answer;
	const tile = answer === undefined ? undefined : { ...answer, widgetId: "preview" };
	const needs = needOf(b.state.kind, b.state.query) !== undefined;
	return (
		<div
			className="dd-explore-answer dd-tile"
			data-shape={shapeOf(b)}
			data-kind={b.state.kind}
			style={rowsOf(answer)}
			data-dd-motion={mode}
			aria-busy={b.preview.loading}
		>
			{needs ? <KindNeeds b={b} /> : null}
			<div className="dd-tile-body">
				<TileBoundary
					of={[answer, b.state.kind, renderers]}
					said={messages.tileFailed}
					tile={{ widgetId: "preview", kind: widget.kind }}
					told={onError}
				>
					<Body b={b} tile={tile} widget={widget} />
				</TileBoundary>
			</div>
		</div>
	);
}

/** The chart kind last drawn, for Chart to go back to after Table. */
function useLastChart(b: Builder, kinds: readonly string[]) {
	const last = useRef<string | undefined>(undefined);
	const kind = b.state.kind;
	if (kind !== "table" && kind !== "number") last.current = kind;
	const fits = last.current !== undefined && kinds.includes(last.current);
	return fits ? (last.current ?? "") : (kinds[0] ?? "bar");
}

/**
 * The answer: its bar, the chart, and its foot. `options` is the Options button, drawn in the
 * bar, or in the foot for one number.
 */
export function Result(props: {
	b: Builder;
	widget: Widget;
	options: ReactNode;
	favorites: readonly string[];
}) {
	const { b, widget } = props;
	const { renderers } = useDashboards();
	const query = b.state.query;
	const kinds = kindsFor(query, Object.keys(renderers));
	const chart = useLastChart(b, kinds);
	const one = query === undefined || isOneNumber(query);
	return (
		<section className="dd-explore-result">
			{one ? null : (
				<div className="dd-explore-bar">
					{b.state.kind === "table" ? null : <Kinds b={b} kinds={kinds} />}
					<span className="dd-grow" />
					{kinds.length === 0 ? null : <ShownAs b={b} chart={chart} />}
					<Csv b={b} title={widget.title} />
					{props.options}
				</div>
			)}
			<Answer b={b} widget={widget} />
			<Foot b={b} first={props.favorites} options={one ? props.options : null} />
		</section>
	);
}
