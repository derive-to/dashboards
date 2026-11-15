import type {
	Control,
	MetaMember,
	MetaResponse,
	Picks,
	Primitive,
} from "@derive-to/dashboards-core";
import { useContext, useMemo } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { ScopeContext } from "./scope";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a filter bar draws from: the dashboard's controls and the viewer's picks. */
export type FilterBarProps = {
	controls: readonly Control[];
	picks: Picks;
	onChange: (picks: Picks) => void;
	/** The dashboard's own time zone when it sets one; calendar days are read in it. */
	timezone?: string | undefined;
};

type Props = FilterBarProps;

function without(picks: Picks, id: string): Picks {
	return Object.fromEntries(Object.entries(picks).filter(([key]) => key !== id));
}

function DateRangeControl({
	control,
	picks,
	onChange,
}: { control: Extract<Control, { kind: "date_range" }> } & Omit<Props, "controls">) {
	const { messages } = useDashboards();
	return (
		<fieldset className="dd-control">
			<legend className="dd-control-label">{control.label}</legend>
			{control.presets.map((preset) => {
				const active = same(picks[control.id], preset);
				return (
					<button
						key={messages.range(preset)}
						type="button"
						className="dd-chip"
						aria-pressed={active}
						onClick={() => {
							onChange(active ? without(picks, control.id) : { ...picks, [control.id]: preset });
						}}
					>
						{messages.range(preset)}
					</button>
				);
			})}
		</fieldset>
	);
}

function selected(picks: Picks, id: string): readonly Primitive[] {
	const pick = picks[id];
	return typeof pick === "object" && pick !== null && "values" in pick ? pick.values : [];
}

type FilterProps = { control: Extract<Control, { kind: "filter" }> } & Omit<Props, "controls">;

const LOOKUP_LIMIT = 24;
const NONE: readonly Primitive[] = [];

/**
 * A filter control's values: its own list, or for "lookup" the values its member has that this
 * viewer can see, narrowed by `search` on the server. For any filter bar, the built-in one or yours.
 */
export function useControlValues(
	control: Extract<Control, { kind: "filter" }>,
	options: { search?: string; limit?: number } = {},
): { values: readonly Primitive[]; loading: boolean } {
	const { client } = useDashboards();
	const scope = useContext(ScopeContext);
	const own = control.values;
	const search = options.search ?? "";
	const limit = options.limit ?? LOOKUP_LIMIT;
	// While editing, the values are the draft's: a control added there, or on a dashboard never
	// published, has none in a published version.
	const draft = scope?.draft === true;
	const lookup =
		typeof own === "object" || scope === null
			? null
			: ["dd-values", scope.dashboardId, control.id, draft, search, limit];
	const fetched = useSWR(
		lookup,
		() =>
			client.controlValues({
				dashboardId: scope?.dashboardId ?? "",
				controlId: control.id,
				limit,
				...(search === "" ? {} : { search }),
				...(draft ? { draft: true as const } : {}),
			}),
		{ keepPreviousData: true },
	);
	// The same array while nothing changed, so a caller can depend on it in an effect.
	const ownValues = useMemo(() => {
		if (typeof own !== "object") return undefined;
		const needle = search.toLowerCase();
		return needle === "" ? own : own.filter((v) => String(v).toLowerCase().includes(needle));
	}, [own, search]);
	if (ownValues !== undefined) return { values: ownValues, loading: false };
	return { values: fetched.data?.values ?? NONE, loading: fetched.isLoading };
}

/** A member in the viewer's meta: its own source's dimension, or one a join reaches. */
export function fieldOf(meta: MetaResponse | undefined, member: string): MetaMember | undefined {
	const [sourceName, a, b] = member.split(".");
	const source = meta?.sources.find((s) => s.name === sourceName);
	if (source === undefined || a === undefined) return undefined;
	if (b === undefined) return source.dimensions.find((d) => d.id === member);
	const join = source.joins.find((j) => j.name === a);
	const target = meta?.sources.find((s) => s.name === join?.source);
	return target?.dimensions.find((d) => d.id === `${target.name}.${b}`);
}

/**
 * What the model says about each filter control's field: its type (a text list, a number, a yes
 * or no), value tones, number buckets and unit. A filter bar draws the right picker from it, with
 * nothing configured by the host. Undefined while loading, or for a viewer the meta is not open to.
 */
export function useFilterFields(
	controls: readonly Control[],
): Readonly<Record<string, MetaMember | undefined>> {
	const { client } = useDashboards();
	const { data } = useSWR(["dd-meta"], () => client.meta());
	return Object.fromEntries(
		controls.map((c) => [c.id, c.kind === "filter" ? fieldOf(data, c.member) : undefined]),
	);
}

/** A control's own values, or for "lookup" the values its member has that this viewer can see. */
function useValues(control: FilterProps["control"]): readonly Primitive[] {
	return useControlValues(control).values;
}

function FilterControl({ control, picks, onChange }: FilterProps) {
	const values = useValues(control);
	if (values.length === 0) return null;
	const chosen = selected(picks, control.id);
	const toggle = (value: Primitive) => {
		const next = chosen.includes(value)
			? chosen.filter((v) => v !== value)
			: control.multi
				? [...chosen, value]
				: [value];
		const op = next.length > 1 ? "in" : "equals";
		onChange(
			next.length === 0
				? without(picks, control.id)
				: { ...picks, [control.id]: { op, values: next } },
		);
	};
	return (
		<fieldset className="dd-control">
			<legend className="dd-control-label">{control.label}</legend>
			{values.map((value) => (
				<button
					key={String(value)}
					type="button"
					className="dd-chip"
					aria-pressed={chosen.includes(value)}
					onClick={() => {
						toggle(value);
					}}
				>
					{String(value)}
				</button>
			))}
		</fieldset>
	);
}

/** The dashboard's controls as toggles. A viewer's choices are picks; the server checks each one. */
export function FilterBar({ controls, picks, onChange }: Props) {
	const { messages } = useDashboards();
	if (controls.length === 0) return null;
	return (
		<div className="dd-filters">
			{controls.map((control) => {
				if (control.kind === "date_range")
					return (
						<DateRangeControl
							key={control.id}
							control={control}
							picks={picks}
							onChange={onChange}
						/>
					);
				if (control.kind === "filter")
					return (
						<FilterControl key={control.id} control={control} picks={picks} onChange={onChange} />
					);
				return null;
			})}
			{Object.keys(picks).length === 0 ? null : (
				<button
					type="button"
					className="dd-reset"
					onClick={() => {
						onChange({});
					}}
				>
					{messages.reset}
				</button>
			)}
		</div>
	);
}
