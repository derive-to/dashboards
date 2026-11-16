import type { Primitive, StoredFilter } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import { useDebounced } from "../debounce";
import { fieldOptions } from "./options";
import { Picker } from "./Picker";
import { Chip, Entry, Section, type SectionProps } from "./Sections";
import { filterLeaves } from "./state";
import type { Builder } from "./useBuilder";

type EditorProps = { b: Builder; member: string; onDone: () => void };

/** A field's values as chips, the chosen ones pressed. */
function ValueChips(props: {
	values: readonly Primitive[];
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { messages } = useDashboards();
	return (
		<div className="dd-chips">
			{props.values.map((v) => (
				<Chip
					key={String(v)}
					on={props.chosen.includes(v)}
					label={v === null ? messages.empty : String(v)}
					onClick={() => {
						props.onToggle(v);
					}}
				/>
			))}
		</div>
	);
}

/** What the value list is doing when it has nothing to show: loading, failed (with Retry), or empty. */
function ValuesState(props: {
	loading: boolean;
	failed: boolean;
	empty: boolean;
	retry: () => void;
}) {
	const { messages } = useDashboards();
	if (props.failed)
		return (
			<p className="dd-builder-error" role="alert">
				{messages.readFailed}{" "}
				<button type="button" className="dd-button dd-quiet" onClick={props.retry}>
					{messages.drillRetry}
				</button>
			</p>
		);
	if (props.loading) return <p className="dd-builder-note">{messages.loading}</p>;
	return props.empty ? <p className="dd-builder-note">{messages.noValues}</p> : null;
}

/** A field's values to pick from: the ones this viewer can see, narrowed as they type. */
function ValuePicker(props: {
	member: string;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { client, messages } = useDashboards();
	const [search, setSearch] = useState("");
	const sent = useDebounced(search, 250);
	const values = useSWR(["dd-member-values", props.member, sent], () =>
		client.memberValues({
			member: props.member,
			limit: 50,
			...(sent === "" ? {} : { search: sent }),
		}),
	);
	return (
		<>
			<input
				className="dd-search"
				type="search"
				placeholder={messages.searchValues}
				value={search}
				onChange={(event) => {
					setSearch(event.target.value);
				}}
			/>
			<ValueChips
				values={values.data?.values ?? []}
				chosen={props.chosen}
				onToggle={props.onToggle}
			/>
			<ValuesState
				loading={values.isLoading}
				failed={values.error !== undefined}
				empty={values.data?.values.length === 0}
				retry={() => void values.mutate()}
			/>
		</>
	);
}

/** A new filter: is or is not, and values from what this viewer can see of the field. */
function FilterEditor({ b, member, onDone }: EditorProps) {
	const { messages } = useDashboards();
	const [chosen, setChosen] = useState<readonly Primitive[]>([]);
	const [negate, setNegate] = useState(false);
	const toggle = (v: Primitive) => {
		setChosen((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v]));
	};
	const add = () => {
		b.addFilter({ member, values: chosen, negate });
		onDone();
	};
	return (
		<div className="dd-inline">
			<div className="dd-chips">
				<b>{b.labelOf(member)}</b>
				<Chip
					on={!negate}
					label={messages.is}
					onClick={() => {
						setNegate(false);
					}}
				/>
				<Chip
					on={negate}
					label={messages.isNot}
					onClick={() => {
						setNegate(true);
					}}
				/>
			</div>
			<ValuePicker member={member} chosen={chosen} onToggle={toggle} />
			<div className="dd-row">
				<button type="button" className="dd-button" onClick={onDone}>
					{messages.cancel}
				</button>
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={chosen.length === 0}
					onClick={add}
				>
					{messages.addFilter}
				</button>
			</div>
		</div>
	);
}

/** "is done, review" or "is not done", in the viewer's words. */
function leafDetail(f: StoredFilter, words: { is: string; isNot: string; empty: string }): string {
	if (!("values" in f)) return "";
	const values = f.values.map((v) => (v === null ? words.empty : String(v))).join(", ");
	return `${f.op === "notIn" ? words.isNot : words.is} ${values}`;
}

/** Filters: the widget's own, on top of whatever the dashboard applies. */
export function FilterSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const [adding, setAdding] = useState(false);
	const [member, setMember] = useState<string>();
	const query = b.state.query;
	if (query === undefined) return null;
	const leaves = filterLeaves(query.filters);
	const done = () => {
		setMember(undefined);
		setAdding(false);
	};
	return (
		<Section
			title={messages.filters}
			onAdd={() => {
				setAdding(true);
			}}
		>
			{leaves.length === 0 && !adding ? <p className="dd-muted">{messages.noFilters}</p> : null}
			{leaves.map((f) => (
				<Entry
					key={f.id}
					label={"member" in f ? b.labelOf(f.member) : f.id}
					detail={leafDetail(f, messages)}
					onRemove={() => {
						b.removeFilter(f.id);
					}}
				/>
			))}
			{adding && member === undefined ? (
				<Picker
					options={fieldOptions(b.meta, query.source)}
					placeholder={messages.searchFields}
					autoFocus
					onPick={setMember}
					onClose={done}
				/>
			) : null}
			{member === undefined ? null : <FilterEditor b={b} member={member} onDone={done} />}
		</Section>
	);
}
