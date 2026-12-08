import type { Widget } from "@derive-to/dashboards-core";
import { useId, useState } from "react";
import { everyStatistic, measureOptions } from "../builder/options";
import { matching, type PickerOption } from "../builder/Picker";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { Input } from "../primitives";

// Before a question: every number the viewer may ask about, a column per source, narrowed by a
// search; then the host's own questions to start from. A number pressed asks for it.

/** The options in their groups, each group once, in the order they come. */
function columnsOf(options: readonly PickerOption[]): { group: string; rows: PickerOption[] }[] {
	const columns: { group: string; rows: PickerOption[] }[] = [];
	for (const o of options) {
		const column = columns.find((c) => c.group === o.group);
		if (column === undefined) columns.push({ group: o.group, rows: [o] });
		else column.rows.push(o);
	}
	return columns;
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
					{messages.drillRetry}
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
	// A column is named by its source's label, so that is how its source is found again.
	const about = (label: string) => b.meta.sources.find((s) => s.label === label)?.description;
	return (
		<section className="dd-explore-browse" aria-label={messages.exploreNumbers}>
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
							key={c.group}
							name={c.group}
							about={about(c.group)}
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
