import {
	COLUMN_LEAST,
	COLUMN_MOST,
	type ColumnSetting,
	type DurationUnit,
} from "@derive-to/dashboards-core";
import { type ReactNode, useRef, useState } from "react";
import { useDashboards } from "../context";
import { ChoiceMenu } from "../filters/choice-menu";
import { Popover } from "../filters/popover";
import type { SortBy, TileColumn } from "../kinds/types";
import { Input } from "../primitives";
import type { ColumnEdit } from "./edit";

const UNITS: readonly DurationUnit[] = ["day", "hour", "minute", "second"];
const PLACES_MOST = 6;

/** A thing a menu does: it closes the menu, then does it. */
export function MenuStep(props: { label: string; off?: boolean; onPick: () => void }) {
	return (
		<button
			type="button"
			className="dd-fb-preset dd-tab-item"
			aria-disabled={props.off === true}
			onClick={() => {
				if (props.off !== true) props.onPick();
			}}
		>
			{props.label}
		</button>
	);
}

/** A number of a column's setting, or empty for what the table would choose. */
function NumberPart(props: {
	label: string;
	value: number | undefined;
	least: number;
	most: number;
	onSet: (value?: number) => void;
}) {
	const { messages } = useDashboards();
	const { value, least, most, onSet } = props;
	// Half a number typed is kept here until it is one the column takes.
	const [typed, setTyped] = useState<string>();
	return (
		<label className="dd-row">
			{props.label}
			<Input
				type="number"
				className="dd-control dd-places"
				min={least}
				max={most}
				placeholder={messages.optionAutomatic}
				value={typed ?? value ?? ""}
				onChange={(event) => {
					const text = event.target.value;
					const number = Number(text);
					setTyped(text);
					if (text === "") onSet();
					else if (Number.isInteger(number) && number >= least && number <= most) onSet(number);
				}}
				onBlur={() => {
					setTyped(undefined);
				}}
			/>
		</label>
	);
}

/** How a column's numbers are written: only what its type can be. */
function Format(props: { column: TileColumn; setting: ColumnSetting; set: Sets }) {
	const { messages } = useDashboards();
	const { column, setting, set } = props;
	if (column.part === "group" || (column.type !== "number" && column.type !== "duration"))
		return null;
	return (
		<>
			<NumberPart
				label={messages.places}
				value={setting.places}
				least={0}
				most={PLACES_MOST}
				onSet={(places) => {
					set({ places }, "places");
				}}
			/>
			{column.type === "duration" ? (
				<ChoiceMenu
					label={messages.durationUnit}
					items={[
						{ id: "", label: messages.optionAutomatic },
						...UNITS.map((unit) => ({ id: unit, label: messages.durationUnits[unit] })),
					]}
					chosen={setting.durationUnit ?? ""}
					onPick={(unit) => {
						set({ durationUnit: unit === "" ? undefined : unit });
					}}
				/>
			) : null}
		</>
	);
}

type Sets = (
	change: { readonly [Part in keyof ColumnSetting]?: ColumnSetting[Part] | undefined },
	typing?: keyof ColumnSetting,
) => void;

/** Ordering by a column, either way, and back to the table's own order. */
function Sorting(props: { column: TileColumn; sorting: Sorts; close: () => void }) {
	const { messages } = useDashboards();
	const { column, sorting } = props;
	if (!column.sortable) return null;
	const now = sorting.sorted?.id === column.id ? sorting.sorted.way : undefined;
	const step = (way: SortBy["way"]) => (
		<MenuStep
			label={messages.sortColumn(column.type, way)}
			off={now === way}
			onPick={() => {
				props.close();
				sorting.sort({ id: column.id, way });
			}}
		/>
	);
	return (
		<>
			{step("descending")}
			{step("ascending")}
			{now === undefined ? null : (
				<MenuStep
					label={messages.sortNone}
					onPick={() => {
						props.close();
						sorting.sort();
					}}
				/>
			)}
		</>
	);
}

type Sorts = { sorted: SortBy | undefined; sort: (by?: SortBy) => void };

/** Its place among the columns, hiding it, and bringing back the ones out of sight. */
function Places(props: { edit: ColumnEdit; id: string; close: () => void }) {
	const { messages } = useDashboards();
	const { edit, id, close } = props;
	const hidden = edit.all.filter(({ setting }) => setting.hidden === true);
	const move = (label: string, by: -1 | 1) => {
		const to = edit.beside(id, by);
		return (
			<MenuStep
				label={label}
				off={to === undefined}
				onPick={() => {
					close();
					if (to !== undefined) edit.moveTo(id, to);
				}}
			/>
		);
	};
	return (
		<>
			{move(messages.moveColumnLeft, -1)}
			{move(messages.moveColumnRight, 1)}
			<MenuStep
				label={messages.hideColumn}
				// The last one in sight stays: with none there would be no heading to bring one back from.
				off={edit.all.length - hidden.length < 2}
				onPick={() => {
					close();
					edit.set(id, { hidden: true });
				}}
			/>
			{hidden.map(({ column, setting }) => (
				<MenuStep
					key={column.id}
					label={messages.showColumn(setting.label ?? column.label)}
					onPick={() => {
						close();
						edit.set(column.id, { hidden: undefined });
					}}
				/>
			))}
		</>
	);
}

export type ColumnMenuProps = {
	column: TileColumn;
	/** The table's column steps (`useTable(…).edit`). */
	edit: ColumnEdit;
	/** The table's own order, where a column may be sorted by. */
	sorting?: Sorts | undefined;
	/** What a host adds under the rest: its own steps for this column (`MenuStep`). */
	children?: ReactNode | ((close: () => void) => ReactNode);
};

/**
 * A column's heading while its table is edited: its name, which opens what can be done to the
 * column. Only what the column can have is offered: a column of text has no decimals. Dragging
 * the heading moves the column.
 */
export function ColumnMenu(props: ColumnMenuProps) {
	const { messages } = useDashboards();
	const { column, edit, sorting, children } = props;
	const { id } = column;
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	const setting = edit.all.find((placed) => placed.column.id === id)?.setting ?? {};
	/** What the rows call it, which an empty name goes back to. */
	const plain = edit.all.find((placed) => placed.column.id === id)?.column.label ?? column.label;
	const close = () => {
		setOpen(false);
	};
	const set: Sets = (change, typing) => {
		edit.set(id, change, typing);
	};
	const label = messages.columnOptions(column.label);
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-column"
				aria-label={label}
				aria-haspopup="dialog"
				aria-expanded={open}
				{...edit.drag(id)}
				onClick={(event) => {
					event.currentTarget.focus({ preventScroll: true });
					setOpen(!open);
				}}
			>
				{column.label}
			</button>
			<Popover
				anchor={anchor}
				open={open}
				onClose={close}
				label={label}
				className="dd-tab-menu-pop dd-column-menu"
			>
				<div className="dd-fb-menu">
					<label className="dd-row">
						{messages.entryName}
						<Input
							type="text"
							className="dd-control dd-grow"
							placeholder={plain}
							value={setting.label ?? ""}
							onChange={(event) => {
								const text = event.target.value;
								set({ label: text === "" ? undefined : text }, "label");
							}}
						/>
					</label>
					<NumberPart
						label={messages.width}
						value={setting.width}
						least={COLUMN_LEAST}
						most={COLUMN_MOST}
						onSet={(width) => {
							set({ width }, "width");
						}}
					/>
					<Format column={column} setting={setting} set={set} />
					{sorting === undefined ? null : (
						<Sorting column={column} sorting={sorting} close={close} />
					)}
					<Places edit={edit} id={id} close={close} />
					{typeof children === "function" ? children(close) : children}
				</div>
			</Popover>
		</>
	);
}
