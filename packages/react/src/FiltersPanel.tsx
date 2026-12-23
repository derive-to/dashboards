import {
	type CommandBody,
	type Control,
	type DateRange,
	type Doc,
	parseMemberId,
	type StoredFilter,
} from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type BuilderState, emptyBuilder } from "./builder/base";
import { FilterList, type Target } from "./builder/Filters";
import type { Meta } from "./builder/labels";
import { fieldOptions } from "./builder/options";
import { Picker, unhinted } from "./builder/Picker";
import { RangeEditor } from "./builder/RangeEditor";
import { Entry, Section } from "./builder/Sections";
import { type Builder, useBuilder } from "./builder/useBuilder";
import { isNumberType } from "./columns";
import { useDashboards } from "./context";
import { useDebounced } from "./debounce";
import type { DraftEditor } from "./draft";
import { Panel } from "./Panel";
import { Input } from "./primitives";

// What the whole dashboard is narrowed by, edited in one panel: the filter bar its viewers have,
// the dates and zone every tile reads, and a filter of its own for each source.

/** How long a change of dates or a filter waits for the next, so a run of them is one step. */
const PAUSE_MS = 500;

/** The days a dashboard starts on when it is first given dates of its own. */
const FIRST_DATES: DateRange = { last: 30, unit: "day", includeCurrent: true };

type Send = (command: CommandBody) => Promise<boolean>;

/**
 * A value changed in many small steps: held here while it changes, saved when that pauses or
 * the person leaves it, and the saved one again once the draft has it.
 */
function usePaused<T>(saved: T, save: (next: T) => Promise<boolean>) {
	const [held, setHeld] = useState<{ value: T }>();
	const settled = useDebounced(held, PAUSE_MS);
	const sent = useRef<{ value: T } | undefined>(undefined);
	const send = () => {
		if (held === undefined || sent.current === held) return;
		sent.current = held;
		const settle = async () => {
			await save(held.value);
			setHeld((now) => (now === held ? undefined : now));
		};
		void settle();
	};
	const sendNow = useRef(send);
	sendNow.current = send;
	useEffect(() => {
		if (settled !== undefined) sendNow.current();
	}, [settled]);
	// Closing the panel is leaving it.
	useEffect(
		() => () => {
			sendNow.current();
		},
		[],
	);
	return {
		value: held === undefined ? saved : held.value,
		set: (value: T) => {
			setHeld({ value });
		},
		onBlur: send,
	};
}

/** A line of a section that is on or off as a whole, with what it holds. */
function Removable(props: { label: string; onRemove: () => void }) {
	return <Entry label={props.label} onRemove={props.onRemove} />;
}

function Dates({ doc, send }: { doc: Doc; send: Send }) {
	const { messages } = useDashboards();
	const saved = doc.scope.dateRange;
	const { value, set, onBlur } = usePaused(saved, (range) =>
		send({ type: "scope.set", dateRange: range ?? null }),
	);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: hears its own fields lose focus; the fields are what a person uses.
		<div onBlur={onBlur}>
			<Section
				title={messages.dashboardDates}
				{...(value === undefined
					? {
							onAdd: () => {
								set(FIRST_DATES);
							},
						}
					: {})}
			>
				{value === undefined ? null : (
					<>
						<RangeEditor range={value} onChange={set} />
						<button
							type="button"
							className="dd-link"
							onClick={() => {
								set(undefined);
							}}
						>
							{messages.remove}
						</button>
					</>
				)}
			</Section>
		</div>
	);
}

const ZONES = () =>
	Intl.supportedValuesOf("timeZone").map((id) => {
		const [area = "", ...place] = id.split("/");
		return { id, label: (place.at(-1) ?? id).replaceAll("_", " "), group: area, aliases: [id] };
	});

function Zone({ doc, send }: { doc: Doc; send: Send }) {
	const { messages } = useDashboards();
	const [picking, setPicking] = useState(false);
	const zones = useMemo(() => (picking ? ZONES() : []), [picking]);
	const { timezone } = doc.scope;
	const close = () => {
		setPicking(false);
	};
	return (
		<Section
			title={messages.dashboardZone}
			onAdd={() => {
				setPicking(true);
			}}
		>
			{timezone === undefined ? null : (
				<Removable
					label={timezone.replaceAll("_", " ")}
					onRemove={() => void send({ type: "scope.set", timezone: null })}
				/>
			)}
			{picking ? (
				<Picker
					options={zones}
					placeholder={messages.dashboardZone}
					autoFocus
					onPick={(id) => {
						close();
						void send({ type: "scope.set", timezone: id });
					}}
					onClose={close}
				/>
			) : null}
		</Section>
	);
}

/** The tests a filter of the bar offers, by what its field holds. */
const opsOf = (type: string | undefined): Extract<Control, { kind: "filter" }>["ops"] => {
	if (isNumberType(type ?? "")) return ["between", "gte", "lte"];
	return type === "boolean"
		? ["equals", "in"]
		: ["equals", "in", "notEquals", "notIn", "set", "notSet"];
};

/** The sources the dashboard's tiles read, and those it has a filter for already. */
const sourcesOf = (doc: Doc): string[] => [
	...new Set([
		...Object.values(doc.widgets).flatMap((w) => Object.values(w.queries).map((q) => q.source)),
		...Object.keys(doc.scope.bySource),
	]),
];

/**
 * A filter for the bar on a field: with the same field of every other source the tiles read, by
 * its name, so one filter reaches all of them.
 */
function controlFor(meta: Meta, sources: readonly string[], member: string): Control | undefined {
	const options = new Map(
		sources.flatMap((source) => fieldOptions(meta, source).map((o) => [o.id, o] as const)),
	);
	const field = options.get(member);
	const ref = parseMemberId(member);
	if (field === undefined || ref === undefined) return undefined;
	const also = [...options.values()].flatMap((o) => {
		const other = parseMemberId(o.id);
		const alike = other?.name === ref.name && other.join === ref.join && o.hint === field.hint;
		return alike && o.id !== member ? [o.id] : [];
	});
	return {
		id: `f${crypto.randomUUID().slice(0, 8)}`,
		label: field.label,
		kind: "filter",
		member,
		...(also.length === 0 ? {} : { also }),
		ops: opsOf(field.hint),
		...(isNumberType(field.hint ?? "") ? {} : { values: "lookup" as const }),
		multi: true,
	};
}

/** The keys that move a filter along the bar, and by how much. */
const STEPS: Record<string, number | undefined> = { ArrowUp: -1, ArrowDown: 1 };

/** One filter of the bar: its grip, its name (typed over in place), and removing it. */
function BarFilter(props: { control: Control; at: number; send: Send; drag: Dragging }) {
	const { messages } = useDashboards();
	const { control, at, send, drag } = props;
	const [open, setOpen] = useState(false);
	const name = usePaused(control.label, (label) =>
		label.trim() === ""
			? Promise.resolve(false)
			: send({ type: "control.update", control: { ...control, label: label.trim() } }),
	);
	const move = (to: number) => {
		if (to >= 0 && to !== at) void send({ type: "control.move", id: control.id, to });
	};
	const grip = (
		<button
			type="button"
			className="dd-grip"
			draggable
			aria-label={`${messages.reorder}: ${control.label}`}
			onDragStart={() => {
				drag.start(control.id);
			}}
			onKeyDown={(event) => {
				const step = STEPS[event.key];
				if (step === undefined) return;
				event.preventDefault();
				move(at + step);
			}}
		>
			⋮⋮
		</button>
	);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a drop target for the grip's pointer drag; the grip itself moves by arrow keys.
		<div
			onDragOver={(event) => {
				event.preventDefault();
			}}
			onDrop={() => {
				drag.drop(at);
			}}
		>
			<Entry
				grip={grip}
				label={name.value}
				open={open}
				onOpen={() => {
					setOpen(!open);
				}}
				onRemove={() => void send({ type: "control.remove", id: control.id })}
			/>
			{open ? (
				<label className="dd-row">
					{messages.entryName}
					<Input
						type="text"
						className="dd-control dd-grow"
						value={name.value}
						onBlur={name.onBlur}
						onChange={(event) => {
							name.set(event.target.value);
						}}
					/>
				</label>
			) : null}
		</div>
	);
}

type Dragging = { start: (id: string) => void; drop: (to: number) => void };

/** The filters the dashboard's viewers have, in the order of the bar. */
function FilterBar({ doc, meta, send }: { doc: Doc; meta: Meta; send: Send }) {
	const { messages } = useDashboards();
	const [picking, setPicking] = useState(false);
	const dragged = useRef<string | undefined>(undefined);
	const sources = sourcesOf(doc);
	const close = () => {
		setPicking(false);
	};
	const drag: Dragging = {
		start: (id) => {
			dragged.current = id;
		},
		drop: (to) => {
			const id = dragged.current;
			dragged.current = undefined;
			if (id !== undefined && doc.controls[to]?.id !== id)
				void send({ type: "control.move", id, to });
		},
	};
	return (
		<Section
			title={messages.barFilters}
			onAdd={() => {
				setPicking(true);
			}}
		>
			{doc.controls.map((control, at) => (
				<BarFilter key={control.id} control={control} at={at} send={send} drag={drag} />
			))}
			{picking ? (
				<Picker
					options={unhinted(sources.flatMap((source) => fieldOptions(meta, source)))}
					placeholder={messages.searchOnlyFields}
					autoFocus
					onPick={(member) => {
						close();
						const control = controlFor(meta, sources, member);
						if (control !== undefined) void send({ type: "control.add", control });
					}}
					onClose={close}
				/>
			) : null}
		</Section>
	);
}

/** A source's filter as the builder edits one: the filter of a query that is never asked. */
const heldBy = (source: string, filters: StoredFilter | undefined): BuilderState => ({
	...emptyBuilder(),
	query: {
		kind: "aggregate",
		source,
		measures: [],
		...(filters === undefined ? {} : { filters }),
	},
});

/** The dashboard's own filter on one source: every tile that reads it is narrowed by it. */
function SourceFilter({ source, doc, send }: { source: string; doc: Doc; send: Send }) {
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	const { value, set } = usePaused(doc.scope.bySource[source], (filter) =>
		send({ type: "scope.set", bySource: { [source]: filter ?? null } }),
	);
	const b: Builder = useBuilder(undefined, {
		state: heldBy(source, value),
		onChange: (next) => {
			set(next.query?.filters);
		},
		unasked: true,
	});
	const label = b.meta.sources.find((s) => s.name === source)?.label;
	// A source the viewer's listing does not hold has no name to show, nor fields to pick.
	if (label === undefined) return null;
	return (
		<Section
			title={messages.sourceFilters(label)}
			onAdd={() => {
				setTarget({});
			}}
		>
			<FilterList b={b} scope={{}} target={target} setTarget={setTarget} />
		</Section>
	);
}

/** What the whole dashboard is narrowed by. Each change is a step of the draft, and one to undo. */
export function FiltersPanel(props: { edit: DraftEditor; doc: Doc; onClose: () => void }) {
	const { messages } = useDashboards();
	const { edit, doc } = props;
	const { meta } = useBuilder(undefined, NOTHING);
	const send: Send = (command) => edit.apply([command]);
	const sections: ReactNode = sourcesOf(doc).map((source) => (
		<SourceFilter key={source} source={source} doc={doc} send={send} />
	));
	return (
		<Panel title={messages.dashboardFilters} onClose={props.onClose}>
			<FilterBar doc={doc} meta={meta} send={send} />
			<Dates doc={doc} send={send} />
			<Zone doc={doc} send={send} />
			{sections}
		</Panel>
	);
}

/** A builder of nothing, for the viewer's listing it reads. */
const NOTHING = {
	state: emptyBuilder(),
	onChange: () => {
		// Nothing is built here.
	},
	unasked: true as const,
};
