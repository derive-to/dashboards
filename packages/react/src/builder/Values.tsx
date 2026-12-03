import type { Primitive } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import { useDebounced } from "../debounce";
import { type Condition, type Tree, treeOf } from "./filter-tree";
import type { Builder } from "./useBuilder";

/** One value's row: a check, on when it is chosen, and the value by its name. */
function ValueRow(props: { on: boolean; label: string; onClick: () => void }) {
	return (
		<button
			type="button"
			className="dd-value-option"
			aria-pressed={props.on}
			title={props.label}
			onClick={props.onClick}
		>
			<span className="dd-fb-check" data-on={props.on || undefined} aria-hidden />
			<span className="dd-value-text">{props.label}</span>
		</button>
	);
}

/**
 * A field's values as one list that scrolls, a check beside each chosen one; a value that is an
 * id shows by its name. What is chosen leads the list, so a search never hides it.
 */
function ValueList(props: {
	values: readonly Primitive[];
	labels: Readonly<Record<string, string>>;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { messages } = useDashboards();
	const rows = [...props.chosen, ...props.values.filter((v) => !props.chosen.includes(v))];
	if (rows.length === 0) return null;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box and legend; the list has one already
		<div className="dd-picker-list dd-value-list" role="group" aria-label={messages.searchValues}>
			{rows.map((v) => (
				<ValueRow
					key={String(v)}
					on={props.chosen.includes(v)}
					label={v === null ? messages.empty : (props.labels[String(v)] ?? String(v))}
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
	/** The source's list was cut before it was searched: more values exist than were read. */
	cut: boolean;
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
	// A page that is not the whole list says so under it, whatever it holds: an empty page of a
	// cut list is no proof the value does not exist, and a full one is not every value.
	if (props.cut)
		return (
			<p className="dd-builder-note">{props.empty ? messages.valuesCut : messages.valuesMore}</p>
		);
	return props.empty ? <p className="dd-builder-note">{messages.noValues}</p> : null;
}

/** A field's values to pick from: the ones this viewer can see, narrowed as they type. */
export function ValuePicker(props: {
	member: string;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { client, messages } = useDashboards();
	const [search, setSearch] = useState("");
	const [named, setNamed] = useState<Readonly<Record<string, string>>>({});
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
			<ValueList
				values={values.data?.values ?? []}
				labels={{ ...named, ...values.data?.labels }}
				chosen={props.chosen}
				onToggle={(v) => {
					// A chosen value keeps the name it was picked by, whatever the next search lists.
					const name = values.data?.labels?.[String(v)];
					if (name !== undefined) setNamed({ ...named, [String(v)]: name });
					props.onToggle(v);
				}}
			/>
			<ValuesState
				loading={values.isLoading}
				failed={values.error !== undefined}
				empty={values.data?.values.length === 0}
				cut={values.data?.more === true}
				retry={() => void values.mutate()}
			/>
		</>
	);
}

/** The conditions of a filter the builder edits, a group's among them. */
const conditionsIn = (tree: Tree): Condition[] =>
	tree.children.flatMap((child) =>
		child.kind === "condition" ? [child.node] : child.kind === "group" ? child.conditions : [],
	);

/**
 * How a filter's values read: a value of a field whose values are ids (`labelled` in the meta)
 * by its name, any other as itself. The names of what the filter holds are read once per field
 * (`/meta/values` with `keys`), and again only when the filter's values change.
 */
export function useValueWords(b: Builder): (member: string, value: Primitive) => string {
	const { client, messages } = useDashboards();
	const labelled = new Set(
		b.meta.sources.flatMap((s) => s.dimensions.filter((d) => d.labelled === true).map((d) => d.id)),
	);
	const held = new Map<string, Set<string>>();
	// The query's own filter, and each measure's: a condition reads by name wherever it is.
	const filters = [b.state.query?.filters, ...(b.state.query?.measures ?? []).map((m) => m.filter)];
	for (const c of filters.flatMap((filter) => conditionsIn(treeOf(filter)))) {
		if (!labelled.has(c.member)) continue;
		const keys = held.get(c.member) ?? new Set<string>();
		for (const v of c.values) if (v !== null) keys.add(String(v));
		held.set(c.member, keys);
	}
	const asked = [...held].map(([member, keys]) => [member, [...keys].toSorted()] as const);
	const names = useSWR(asked.length === 0 ? null : ["dd-filter-labels", asked], async () => {
		const read = await Promise.all(
			asked.map(async ([member, keys]) => {
				const page = await client.memberValues({ member, keys, limit: keys.length });
				return [member, page.labels ?? {}] as const;
			}),
		);
		return new Map(read);
	});
	return (member, value) =>
		value === null ? messages.empty : (names.data?.get(member)?.[String(value)] ?? String(value));
}
