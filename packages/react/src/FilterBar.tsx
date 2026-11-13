import type { Control, Picks, Primitive } from "@derive-to/dashboards-core";
import { useContext } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { ScopeContext } from "./scope";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Props = { controls: readonly Control[]; picks: Picks; onChange: (picks: Picks) => void };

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

/** A control's own values, or for "lookup" the values its member has that this viewer can see. */
function useValues(control: FilterProps["control"]): readonly Primitive[] {
	const { client } = useDashboards();
	const scope = useContext(ScopeContext);
	const own = control.values;
	// While editing, the values are the draft's: a control added there, or on a dashboard never
	// published, has none in a published version.
	const draft = scope?.draft === true;
	const lookup =
		typeof own === "object" || scope === null
			? null
			: ["dd-values", scope.dashboardId, control.id, draft];
	const fetched = useSWR(lookup, () =>
		client.controlValues({
			dashboardId: scope?.dashboardId ?? "",
			controlId: control.id,
			limit: LOOKUP_LIMIT,
			...(draft ? { draft: true as const } : {}),
		}),
	);
	return typeof own === "object" ? own : (fetched.data?.values ?? []);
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
