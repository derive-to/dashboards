import { parseMemberId, type Widget } from "@derive-to/dashboards-core";
import { useId, useState } from "react";
import { everyStatistic, measureOptions } from "../builder/options";
import { matching, type PickerOption } from "../builder/Picker";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { Input } from "../primitives";

// Before a question: every number the viewer may ask about, a column per source, narrowed by a
// search; then the host's own questions to start from. A number pressed asks for it.

/** One source's numbers: the source by name, the heading it reads under, and its rows. */
type SourceColumn = { source: string; group: string; rows: PickerOption[] };

/**
 * The numbers by source, each source once, in the order they come. A column is a source, by
 * its name: two sources a host gives the same label stay two columns, each with its own numbers.
 */
function columnsOf(options: readonly PickerOption[]): SourceColumn[] {
	const columns = new Map<string, SourceColumn>();
	for (const o of options) {
		const source = parseMemberId(o.id)?.source ?? o.group;
		const column = columns.get(source);
		if (column === undefined) columns.set(source, { source, group: o.group, rows: [o] });
		else column.rows.push(o);
	}
	return [...columns.values()];
}

/** One number: its name, and its unit at the right where it has one. */
function NumberRow({ option, onPick }: { option: PickerOption; onPick: () => void }) {
	return (
		<li>
			<button type="button" className="dd-explore-browse-row" onClick={onPick}>
				<span>{option.label}</span>
				{option.hint === undefined ? null : <span className="dd-explore-unit">{option.hint}</span>}
			</button>
		</li>
	);
}

/** One source: its name, what it holds where the model says, and its numbers. */
function Column(props: {
	name: string;
	about: string | undefined;
	rows: readonly PickerOption[];
	onPick: (id: string) => void;
}) {
	return (
		<div className="dd-explore-browse-column">
			<h3>{props.name}</h3>
			{props.about === undefined ? null : <p className="dd-explore-about">{props.about}</p>}
			<ul>
				{props.rows.map((o) => (
					<NumberRow
						key={o.id}
						option={o}
						onPick={() => {
							props.onPick(o.id);
						}}
					/>
				))}
			</ul>
		</div>
	);
}

/**
 * What the card says in place of its columns: the listing could not be read (with a way to ask
 * again), it holds no number, or the search finds none. Nothing while it loads or has columns.
 */
function Instead({ b, searched }: { b: Builder; searched: boolean }) {
	const { messages } = useDashboards();
	if (b.listing.state === "loading") return null;
	if (b.listing.state === "failed")
		return (
			<p className="dd-muted" role="alert">
				{messages.exploreNumbersFailed}{" "}
				<button type="button" className="dd-button dd-quiet" onClick={b.listing.again}>
					{messages.exploreTryAgain}
				</button>
			</p>
		);
	return (
		<p className="dd-muted">{searched ? messages.exploreNoNumber : messages.exploreNoNumbers}</p>
	);
}

/** Every number by source, and a search over them. */
function Numbers({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const [search, setSearch] = useState("");
	const found = matching(everyStatistic(measureOptions(b.meta)), search);
	const columns = columnsOf(found);
	const about = (source: string) => b.meta.sources.find((s) => s.name === source)?.description;
	return (
		<section
			className="dd-explore-browse"
			aria-label={messages.exploreNumbers}
			aria-busy={b.listing.state === "loading"}
		>
			<header className="dd-explore-browse-head">
				<Input
					type="search"
					className="dd-search dd-explore-browse-search"
					aria-label={messages.exploreSearchNumbers}
					placeholder={messages.exploreSearchNumbers}
					value={search}
					onChange={(event) => {
						setSearch(event.target.value);
					}}
				/>
			</header>
			{columns.length === 0 ? (
				<Instead b={b} searched={search !== ""} />
			) : (
				<div className="dd-explore-browse-columns">
					{columns.map((c) => (
						<Column
							key={c.source}
							name={c.group}
							about={about(c.source)}
							rows={c.rows}
							onPick={b.addMeasure}
						/>
					))}
				</div>
			)}
		</section>
	);
}

/** The host's questions to start from, each a chip that opens it. */
function Starts({ starts, onStart }: { starts: readonly Widget[]; onStart: (w: Widget) => void }) {
	const { messages } = useDashboards();
	const heading = useId();
	if (starts.length === 0) return null;
	return (
		<section className="dd-explore-starts" aria-labelledby={heading}>
			<h3 id={heading}>{messages.exploreStarts}</h3>
			<div className="dd-chips">
				{starts.map((w, i) => (
					<button
						key={`${w.title}${String(i)}`}
						type="button"
						className="dd-chip"
						onClick={() => {
							onStart(w);
						}}
					>
						{w.title}
					</button>
				))}
			</div>
		</section>
	);
}

/** The page before a question: the numbers to browse, then the host's starts. */
export function Browse(props: {
	b: Builder;
	starts: readonly Widget[];
	onStart: (w: Widget) => void;
}) {
	return (
		<div className="dd-explore-before">
			<Numbers b={props.b} />
			<Starts starts={props.starts} onStart={props.onStart} />
		</div>
	);
}
