import type { Control } from "@derive-to/dashboards-core";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDashboards } from "../context";
import type { Held } from "../held";
import { useSaysDates } from "../says-dates";
import { Chip } from "./chip";
import { BarContext, type BarState, type FilterBarOptions, useBar, useWords } from "./context";
import { type FilterBarProps, useChosenLabels, useFilterFields } from "./hooks";
import { FilterMenu } from "./menu";
import { PhoneBar } from "./phone";
import { usePortalMotion } from "./portal-motion";
import {
	picksOf,
	type Undo,
	useBarPicks,
	useFromLink,
	useNarrow,
	useShortcuts,
	useShown,
} from "./state";

const PINNED = 4;

/**
 * Reset, once the viewer has picked something: back to the dashboard's own filters. Whose the
 * picks are is the button's title, so it is said a pointer away and read after its name ("Only
 * you see these filters"), and it is written beside it while they are still a link's ("From a
 * link"), since the viewer did not pick those.
 */
function Status({ linked, onReset }: { linked: boolean; onReset: () => void }) {
	const words = useWords();
	const { messages } = useDashboards();
	const { picks } = useBar();
	if (Object.keys(picks).length === 0) return null;
	const whose = linked ? words.fromLink : words.yourView;
	return (
		<div className="dd-fb-status">
			{linked ? <span className="dd-fb-quiet">{words.fromLink}</span> : null}
			<button type="button" className="dd-fb-link" title={whose} onClick={onReset}>
				{messages.reset}
			</button>
		</div>
	);
}

/** "Status filter removed · Undo", for a few seconds after a removal. */
function UndoToast({
	undo,
	onUndo,
	row,
}: {
	undo: Undo | null;
	onUndo: (u: Undo) => void;
	row: Held<HTMLDivElement>;
}) {
	const toast = useRef<HTMLDivElement>(null);
	const mode = usePortalMotion(undo !== null, row, toast);
	const words = useWords();
	if (undo === null) return null;
	return createPortal(
		<div
			className="dd-fb dd-fb-toast"
			ref={toast}
			data-dd-motion={mode}
			role="status"
			aria-live="polite"
		>
			{undo.cleared ? words.cleared : words.removed(undo.labels)}
			<button
				type="button"
				className="dd-fb-toast-action"
				onClick={() => {
					onUndo(undo);
				}}
			>
				{words.undo}
			</button>
		</div>,
		document.body,
	);
}

/** On a wider screen: the date chip, the shown filters' chips, Filter, and the status. */
function DesktopBar({
	row,
	controls,
	pinned,
	linked,
	removeLast,
	onReset,
}: {
	row: Held<HTMLDivElement>;
	controls: readonly Control[];
	pinned: number;
	linked: boolean;
	removeLast: () => void;
	onReset: () => void;
}) {
	const words = useWords();
	const { picks } = useBar();
	const [menu, setMenu] = useState(false);
	const [openId, setOpenId] = useState<string | null>(null);
	const { visible, hidden } = useShown(controls, picks, pinned);
	const openMenu = () => {
		setMenu(true);
	};
	useShortcuts(openMenu, removeLast);
	const date = controls.find((c) => c.kind === "date_range");
	const setOpen = (id: string) => (o: boolean) => {
		setOpenId(o ? id : null);
	};
	const chip = (c: Control) => (
		<Chip key={c.id} control={c} open={openId === c.id} setOpen={setOpen(c.id)} />
	);
	const last = visible.at(-1);
	return (
		<div className="dd-fb dd-fb-bar" ref={row} role="toolbar" aria-label={words.filters(0)}>
			{date === undefined ? null : chip(date)}
			{visible.slice(0, -1).map((c) => chip(c))}
			{/* The last chip and Filter wrap together, so Filter never sits alone on a row. */}
			<span className="dd-fb-keep">
				{last === undefined ? null : chip(last)}
				<FilterMenu
					controls={controls}
					open={menu}
					setOpen={setMenu}
					openChip={setOpenId}
					hidden={hidden}
				/>
			</span>
			<Status linked={linked} onReset={onReset} />
		</div>
	);
}

/**
 * The dashboard's filter bar, built in: one chip per filter, F to add one with typed suggestions,
 * Shift+F to remove the last, Undo, Reset. Unset filters past the first `pinned` wait in the
 * Filter menu, so a dashboard with many filters keeps one calm row; on a phone everything moves
 * into a sheet. It reads field types, tones, buckets and units from the model.
 *
 * Every part carries a `dd-fb-*` class and the theme styles it in its own cascade layer, so your
 * CSS wins without `!important`; colors and sizes are the theme's `--dd-*` variables.
 */
export function FilterBar({
	controls: given,
	picks,
	onChange,
	timezone,
	span,
	period,
	...options
}: FilterBarProps & FilterBarOptions) {
	// Its date control says the dashboard's dates at every width, so the dashboard says them
	// nowhere else.
	useSaysDates();
	// A filter for each source is the host's own bar's: this bar draws the fields and the dates.
	const controls = useMemo(() => given.filter((c) => c.kind !== "filters"), [given]);
	const fields = useFilterFields(controls);
	const narrow = useNarrow();
	const row = useRef<HTMLDivElement>(null);
	const { setPick, removeLast, reset, undo, takeBack } = useBarPicks(controls, picks, onChange);
	// What the bar draws, resets and calls a link's are its own controls' picks, never a host's.
	const own = useMemo(() => picksOf(controls, picks, "bar"), [controls, picks]);
	const linked = useFromLink(own);
	const labels = useChosenLabels(controls, own, fields);
	if (controls.length === 0) return null;
	const bar: BarState = { fields, options, timezone, span, period, picks: own, setPick, labels };
	return (
		<BarContext.Provider value={bar}>
			{narrow ? (
				<PhoneBar row={row} controls={controls} removeLast={removeLast} onReset={reset} />
			) : (
				<DesktopBar
					row={row}
					controls={controls}
					pinned={options.pinned ?? PINNED}
					linked={linked}
					removeLast={removeLast}
					onReset={reset}
				/>
			)}
			<UndoToast row={row} undo={undo} onUndo={takeBack} />
		</BarContext.Provider>
	);
}
