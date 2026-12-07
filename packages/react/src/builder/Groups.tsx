import type { StoredQuery } from "@derive-to/dashboards-core";
import { createContext, useContext, useState } from "react";
import { useDashboards } from "../context";
import { Checkbox, Input } from "../primitives";
import { OwnFilter } from "./Filters";
import { Inline } from "./inline";
import { sourceIn } from "./labels";
import { fieldOptions } from "./options";
import { Picker, type PickerOption, unhinted } from "./Picker";
import { Chip, Entry, OpenSection, Section, type SectionProps } from "./Sections";
import { hidesEmpty } from "./state";
import type { Builder } from "./useBuilder";

type Group = NonNullable<StoredQuery["dimensions"]>[number];

/**
 * A host's favorite fields to group by: listed first under `heading`, in this order. With
 * `toggle`, each row of the field search has a star that adds or removes it.
 */
export type Favorites = {
	members: readonly string[];
	heading: string;
	toggle?: (member: string) => void;
	/** Whether this person may change a field's star; one they may not shows a plain star. */
	canToggle?: (member: string) => boolean;
};

/** The favorites a host gave the builder, for its field search. */
export const FavoriteFields = createContext<Favorites | undefined>(undefined);

/** The keys that move a group, and by how much. */
const STEPS: Record<string, number | undefined> = { ArrowUp: -1, ArrowDown: 1 };

/** How many of a group's values to keep. */
function LimitInput({ b, group }: { b: Builder; group: Group }) {
	const { messages } = useDashboards();
	return (
		<label className="dd-row">
			{messages.keepTop}
			<Input
				type="number"
				min={1}
				max={1000}
				value={group.limit ?? ""}
				onChange={(event) => {
					const n = Number(event.target.value);
					if (Number.isInteger(n) && n >= 1) b.cutGroup(group.id, { limit: n });
				}}
			/>
		</label>
	);
}

/** The longest name a group's column is given. */
const NAME_MOST = 80;

/** A group's own name on the tile; empty goes back to its field's. */
function NameInput({ b, group }: { b: Builder; group: Group }) {
	const { messages } = useDashboards();
	return (
		<label className="dd-row">
			{messages.entryName}
			<Input
				type="text"
				className="dd-control dd-grow"
				maxLength={NAME_MOST}
				placeholder={b.labelOf(group.member)}
				value={group.label ?? ""}
				onChange={(event) => {
					b.renameGroup(group.id, event.target.value);
				}}
			/>
		</label>
	);
}

/** A group's name, its top N, what ranks it, and whether the rest show as Other; edited in place. */
function CutEditor({ b, group, onClose }: { b: Builder; group: Group; onClose: () => void }) {
	const { messages } = useDashboards();
	const measures = b.state.query?.measures ?? [];
	const by = group.rankBy?.by ?? measures[0]?.id ?? "";
	const dir = group.rankBy?.dir ?? "desc";
	return (
		<Inline onClose={onClose}>
			<NameInput b={b} group={group} />
			<LimitInput b={b} group={group} />
			<div className="dd-chips">
				{messages.rankBy}
				{measures.map((m) => (
					<Chip
						key={m.id}
						on={by === m.id}
						label={m.label ?? b.labelOf(m.measure)}
						onClick={() => {
							b.cutGroup(group.id, { rankBy: { by: m.id, dir } });
						}}
					/>
				))}
				<Chip
					on={dir === "desc"}
					label={messages.rankMost}
					onClick={() => {
						b.cutGroup(group.id, { rankBy: { by, dir: "desc" } });
					}}
				/>
				<Chip
					on={dir === "asc"}
					label={messages.rankFewest}
					onClick={() => {
						b.cutGroup(group.id, { rankBy: { by, dir: "asc" } });
					}}
				/>
			</div>
			<RestAsOther b={b} group={group} />
			<HideEmpty b={b} group={group} />
		</Inline>
	);
}

/**
 * Whether a group's empty values are left out: a "has a value" condition on its field in the
 * query's own filter. Not offered where a host edits the filter itself, for a field asked with
 * parameters (a condition names a field alone), or where the filter could not say it.
 */
function HideEmpty({ b, group }: { b: Builder; group: Group }) {
	const { messages } = useDashboards();
	const own = useContext(OwnFilter);
	const query = b.state.query;
	if (!own || group.params !== undefined || query === undefined) return null;
	const hidden = hidesEmpty(query, group.member);
	return (
		<Checkbox
			className="dd-row"
			checked={hidden}
			onChange={(checked) => {
				b.hideEmpty({ member: group.member, hidden: checked });
			}}
		>
			{messages.hideEmpty}
		</Checkbox>
	);
}

/** Whether the rest past a group's top values shows as Other, where its source answers one. */
function RestAsOther({ b, group }: { b: Builder; group: Group }) {
	const { messages } = useDashboards();
	if (sourceIn(b.meta, b.state.query?.source ?? "")?.other === false) return null;
	return (
		<Checkbox
			className="dd-row"
			checked={group.other === true}
			onChange={(checked) => {
				b.cutGroup(group.id, { other: checked });
			}}
		>
			{messages.groupRest}
		</Checkbox>
	);
}

type RowProps = {
	b: Builder;
	group: Group;
	index: number;
	open: boolean;
	onOpen: () => void;
	onDrag: () => void;
	onDrop: () => void;
};

/** One group, with its grip: drag it, or press the arrow keys on it, to reorder. */
function GroupRow({ b, group, index, open, onOpen, onDrag, onDrop }: RowProps) {
	const { messages } = useDashboards();
	// A source that answers no Other shows none, whatever an opened widget asked for.
	const answers = sourceIn(b.meta, b.state.query?.source ?? "")?.other !== false;
	const other = group.other === true && answers ? ` · ${messages.other}` : "";
	const detail =
		group.limit === undefined ? undefined : `${messages.topValues(group.limit)}${other}`;
	const grip = (
		<button
			type="button"
			className="dd-grip"
			draggable
			aria-label={messages.reorder}
			onDragStart={onDrag}
			onKeyDown={(event) => {
				const step = STEPS[event.key];
				if (step === undefined) return;
				event.preventDefault();
				b.moveGroup(group.id, index + step);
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
			onDrop={onDrop}
		>
			<Entry
				label={group.label ?? b.labelOf(group.member)}
				detail={detail}
				open={open}
				onOpen={onOpen}
				onRemove={() => {
					b.removeGroup(group.id);
				}}
				grip={grip}
			/>
			{open ? <CutEditor b={b} group={group} onClose={onOpen} /> : null}
		</div>
	);
}

/**
 * A host's favorite fields first, under their own heading, in the host's order; each row with a
 * star where the host lets a person change them.
 */
function starred(options: PickerOption[], favorites: Favorites | undefined): PickerOption[] {
	if (favorites === undefined) return options;
	const { members, toggle, heading, canToggle } = favorites;
	const picked = new Set(members);
	const byId = new Map(options.map((o) => [o.id, o]));
	const withStar = (o: PickerOption): PickerOption => {
		const on = picked.has(o.id);
		if (toggle === undefined || canToggle?.(o.id) === false)
			return on ? { ...o, star: { on, toggle: undefined } } : o;
		const flip = () => {
			toggle(o.id);
		};
		return { ...o, star: { on, toggle: flip } };
	};
	const first = [...picked].flatMap((id) => {
		const found = byId.get(id);
		return found === undefined ? [] : [{ ...withStar(found), group: heading }];
	});
	const rest = options.filter((o) => !picked.has(o.id));
	return [...first, ...rest.map((o) => withStar(o))];
}

/** The search for a field to group by: `onDone` once one is picked, `onClose` when it is left with none. */
function AddField(props: { b: Builder; onDone: () => void; onClose: () => void }) {
	const { messages } = useDashboards();
	const favorites = useContext(FavoriteFields);
	const { b } = props;
	return (
		<Picker
			options={starred(
				unhinted(fieldOptions(b.meta, b.state.query?.source ?? "", "group")),
				favorites,
			)}
			placeholder={messages.searchOnlyFields}
			autoFocus
			onPick={(id) => {
				b.addGroup(id);
				props.onDone();
			}}
			onClose={props.onClose}
		/>
	);
}

/**
 * Group by: the fields that split the measure, in order; the first is the x axis. Opened with
 * no field yet, or opened to search (`fold.search`), it is the search for one. Closing the
 * search of a section with no field folds it back to its line: there is nothing else there.
 */
export function GroupSection({ b, extra }: SectionProps) {
	const { messages } = useDashboards();
	const fold = useContext(OpenSection);
	const [adding, setAdding] = useState(false);
	const [open, setOpen] = useState<string>();
	const [dragged, setDragged] = useState<string>();
	const query = b.state.query;
	if (query === undefined) return null;
	const groups = query.dimensions ?? [];
	const none = groups.length === 0;
	const asked = fold?.open === messages.groupBy && fold.search;
	/** The search is done with: a field was picked, or it was left. */
	const done = (folds: boolean) => {
		setAdding(false);
		fold?.setOpen(folds ? undefined : messages.groupBy);
	};
	return (
		<Section
			title={messages.groupBy}
			summary={
				groups.length === 0
					? messages.noGroups
					: groups.map((g) => g.label ?? b.labelOf(g.member)).join(", ")
			}
			onAdd={() => {
				setAdding(true);
			}}
		>
			{groups.map((g, i) => (
				<GroupRow
					key={g.id}
					b={b}
					group={g}
					index={i}
					open={open === g.id}
					onOpen={() => {
						setOpen(open === g.id ? undefined : g.id);
					}}
					onDrag={() => {
						setDragged(g.id);
					}}
					onDrop={() => {
						if (dragged !== undefined) b.moveGroup(dragged, i);
						setDragged(undefined);
					}}
				/>
			))}
			{adding || none || asked ? (
				<AddField
					b={b}
					onDone={() => {
						done(false);
					}}
					onClose={() => {
						done(none);
					}}
				/>
			) : null}
			{extra}
		</Section>
	);
}
