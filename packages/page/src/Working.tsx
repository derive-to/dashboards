import type { QueryAnswer, Widget } from "@derive-to/dashboards-core";
import { formatInstant, formatPeriod, useDashboards } from "@derive-to/dashboards-react";
import type { ReactNode } from "react";
import { filterLines } from "./filter-words";
import type { Filled, Working as Shown } from "./format";
import type { PageWords } from "./words";

type Props = {
	widget: Widget;
	answer: QueryAnswer & Filled;
	shown: Exclude<Shown, "none">;
	words: PageWords;
};

/** One line of the block: what it is, and what it was. */
function Line({ term, children }: { term: string; children: ReactNode }) {
	return (
		<>
			<dt>{term}</dt>
			<dd>{children}</dd>
		</>
	);
}

/** Each filter the answer was read under, in words, one to a line; "None" for none. */
function Filters({ answer, words }: Pick<Props, "answer" | "words">) {
	const name = (id: string) => answer.labels?.[id] ?? id;
	const lines = filterLines(answer.receipt.filter, name, words);
	if (lines.length === 0) return <>{words.noFilters}</>;
	return (
		<ul>
			{lines.map((line, i) => (
				<li key={`${line}@${lines.slice(0, i).filter((l) => l === line).length}`}>{line}</li>
			))}
		</ul>
	);
}

/** The notes the receipt carries: an answer cut at the row cap, values left out. */
function Warnings({ answer, words }: Pick<Props, "answer" | "words">) {
	const { warnings } = answer.receipt;
	if (warnings.length === 0) return null;
	return (
		<Line term={words.warnings}>
			<ul>
				{warnings.map((w) => (
					<li key={`${w.code}:${w.message}`}>{w.message}</li>
				))}
			</ul>
		</Line>
	);
}

/**
 * "How this was worked out", under a chart: what was read, under which filters, over which
 * dates (and the dates it was compared with), when and from where it was fetched, the
 * receipt's notes, and the question itself. All of it is the stored answer's: nothing is asked.
 */
export function Working({ widget, answer, shown, words }: Props) {
	const format = useDashboards();
	const { receipt } = answer;
	const zone = receipt.calendar.timezone;
	const sources = receipt.sources.map((s) => answer.labels?.[s] ?? s).join(", ");
	const fetched = formatInstant(answer.filledAt, format.locale, zone);
	return (
		<details className="dd-page-working" data-dd="working" open={shown === "open"}>
			<summary>{words.working}</summary>
			<dl>
				<Line term={words.readFrom}>{sources}</Line>
				<Line term={words.filters}>
					<Filters answer={answer} words={words} />
				</Line>
				<Line term={words.dates}>
					{receipt.range === undefined ? words.allTime : formatPeriod(receipt.range, format, zone)}
				</Line>
				{answer.compare === undefined ? null : (
					<Line term={words.compared}>{formatPeriod(answer.compare.range, format, zone)}</Line>
				)}
				<Warnings answer={answer} words={words} />
			</dl>
			<p>{words.fetched(fetched, answer.endpoint)}</p>
			<p className="dd-page-question-label">{words.question}</p>
			<pre>{JSON.stringify(widget.queries, null, 2)}</pre>
		</details>
	);
}
