import type { Primitive } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import { useDebounced } from "../debounce";
import { Chip } from "./Sections";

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
export function ValuePicker(props: {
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
