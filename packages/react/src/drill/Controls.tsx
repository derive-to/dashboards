import type { Grain } from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { KitChoiceMenu } from "../filters/choice-menu";
import { formatCell } from "../format";
import { formatFull } from "../headline";
import { Input } from "../primitives";
import { useFit } from "./fit";
import { TrendPeriod } from "./Notes";
import type { DrillController } from "./useDrill";
import { ENGLISH_DRILL } from "./words";

type Option<T extends string> = { id: T; label: string; single?: true };

/**
 * The choices a row had no room for, in a menu at its end, drawn as one more button. It reads
 * as the one chosen when that one is among them, and as pressed. A chip of the row, it is always
 * the kit's own: a host's `Select` is a form field, not a chip (its menu is in the host's panel).
 */
function More<T extends string>(props: {
	options: readonly Option<T>[];
	chosen: T | undefined;
	onPick: (id: T) => void;
}) {
	const { messages } = useDashboards();
	const label = messages.drillMoreFields ?? ENGLISH_DRILL.drillMoreFields;
	const held = props.options.some((option) => option.id === props.chosen);
	return (
		<span className="dd-drill-chip dd-drill-more" data-pressed={held || undefined}>
			<KitChoiceMenu
				label={label}
				className="dd-drill-more-button"
				items={props.options}
				chosen={held ? props.chosen : undefined}
				onPick={props.onPick}
			/>
		</span>
	);
}

/**
 * One choice among a few, each a button and the one chosen pressed: every way to look at the
 * step is in view and one click away. They keep to one line: those it has no room for are in a
 * menu at its end (`More`), so none stands alone on a second line. A fieldset named for a
 * screen reader; for the eye a word before the buttons.
 */
function Choice<T extends string>(props: {
	/** What is being chosen, as a screen reader hears it: "Break down by". */
	name: string;
	options: readonly Option<T>[];
	chosen: T | undefined;
	onPick: (id: T) => void;
}) {
	const { messages } = useDashboards();
	const { row, within, fit } = useFit<HTMLDivElement, HTMLFieldSetElement>();
	const choices = props.options.filter((field) => !field.single);
	const shown = fit === undefined ? choices : choices.slice(0, fit);
	const rest = [...choices.slice(shown.length), ...props.options.filter((field) => field.single)];
	return (
		<fieldset className="dd-drill-by" ref={within}>
			<legend className="dd-sr-only">{props.name}</legend>
			<span aria-hidden="true">{messages.drillByShort ?? ENGLISH_DRILL.drillByShort}</span>
			<div className="dd-drill-chips" ref={row}>
				{shown.map((option) => (
					<button
						key={option.id}
						type="button"
						className="dd-drill-chip"
						aria-pressed={option.id === props.chosen}
						onClick={() => {
							props.onPick(option.id);
						}}
					>
						{option.label}
					</button>
				))}
			</div>
			{rest.length === 0 ? null : (
				<More options={rest} chosen={props.chosen} onPick={props.onPick} />
			)}
		</fieldset>
	);
}

/** Over time's grain, and its range in words where that is not the selection's own. */
function TrendControls({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
	if (shown?.by !== "trend") return null;
	const grains: readonly Grain[] = shown.grains ?? [];
	return (
		<div className="dd-drill-controls">
			{grains.length < 2 ? null : (
				<Choice
					name={messages.drillViews.trend}
					options={grains.map((id) => ({ id, label: messages.drillGrains[id] }))}
					chosen={shown.grain}
					onPick={(grain) => {
						d.setView({ by: "trend", grain });
					}}
				/>
			)}
			<TrendPeriod range={shown.range} summary={d.summary} />
		</div>
	);
}

/** The fields as one name, so a row of them counts again what fits when they change. */
const fieldsKey = (fields: readonly { id: string }[]) => fields.map((f) => f.id).join("|");

/**
 * Breakdown's field: each one it offers as a button on one line, those past its end in a menu.
 * A search in a field with more values than it draws; Over time's grain.
 */
export function FieldPicker({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
	if (shown?.by === "trend") return <TrendControls d={d} />;
	if (shown?.by !== "breakdown") return null;
	const member = shown.member ?? "";
	return (
		<div className="dd-drill-controls">
			<Choice
				key={fieldsKey(shown.offered)}
				name={messages.drillBy}
				options={shown.offered}
				chosen={member}
				onPick={(id) => {
					d.setView({ by: "breakdown", member: id });
				}}
			/>
			{shown.searchable === true ? (
				<Search d={d} member={member} text={shown.search ?? ""} />
			) : null}
		</div>
	);
}

const FIND = (
	<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
		<circle cx="7" cy="7" r="4.25" stroke="currentColor" strokeWidth="1.6" />
		<path d="m10.4 10.4 3.1 3.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
	</svg>
);

/**
 * Whether the search's field is open, and where focus goes as it opens and shuts: into the
 * field when its button is pressed, back to the button when it closes. A search already made
 * (a link, Back) is open from the start and takes no focus.
 */
function useSearchField(text: string) {
	const [open, setOpen] = useState(text !== "");
	const field = useRef<HTMLInputElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const asked = useRef(false);
	useEffect(() => {
		if (!asked.current) return;
		(open ? field.current : button.current)?.focus({ preventScroll: true });
	}, [open]);
	return {
		open,
		field,
		button,
		show: (next: boolean) => {
			asked.current = true;
			setOpen(next);
		},
	};
}

/**
 * A search in a field's values: a button until it is wanted, then a field at the end of the
 * line the fields are on. It asks again a moment after the person stops typing.
 */
function Search({ d, member, text }: { d: DrillController; member: string; text: string }) {
	const { messages } = useDashboards();
	const [typed, setTyped] = useState(text);
	const s = useSearchField(text);
	const { setView } = d;
	useEffect(() => {
		if (typed === text) return;
		const wait = setTimeout(() => {
			setView({ by: "breakdown", member, ...(typed === "" ? {} : { search: typed }) });
		}, 300);
		return () => {
			clearTimeout(wait);
		};
	}, [typed, text, member, setView]);
	if (!s.open)
		return (
			<button
				ref={s.button}
				type="button"
				className="dd-drill-icon dd-drill-find"
				aria-label={messages.drillSearch}
				title={messages.drillSearch}
				aria-expanded={false}
				onClick={() => {
					s.show(true);
				}}
			>
				{FIND}
			</button>
		);
	return (
		<Input
			ref={s.field}
			type="search"
			className="dd-drill-search"
			aria-label={messages.drillSearch}
			placeholder={messages.drillSearch}
			value={typed}
			onChange={(e) => {
				setTyped(e.target.value);
			}}
			onBlur={() => {
				// An empty field that focus has left is a button again.
				if (typed === "") s.show(false);
			}}
			onKeyDown={(e) => {
				// Escape clears a search first, then shuts the field; only then does it close the panel.
				// Prevented, too: a modal dialog closes on an Escape nothing prevented.
				if (e.key !== "Escape") return;
				e.preventDefault();
				e.stopPropagation();
				if (typed === "") s.show(false);
				else setTyped("");
			}}
		/>
	);
}

/** A ratio's Items: a toggle that lists only the rows its numerator counts. */
export function OnlyToggle({ d }: { d: DrillController }) {
	const format = useDashboards();
	const numerator = d.items.view?.numerator;
	if (numerator === undefined) return null;
	const count =
		numerator.count === undefined ? "" : formatCell(numerator.count, { type: "int" }, format);
	const only = numerator.only === true;
	return (
		<>
			<button
				type="button"
				className="dd-drill-only"
				aria-pressed={only}
				onClick={() => {
					const { numerator: _only, ...view } =
						d.view?.by === "items" ? d.view : { by: "items" as const, numerator: undefined };
					d.setView(only ? view : { ...view, numerator: true });
				}}
			>
				{format.messages.drillOnly(numerator.label, count)}
			</button>
			{numerator.unmarked === true ? (
				<p className="dd-tile-note">{format.messages.drillReasons.RATIO_UNMARKED}</p>
			) : null}
		</>
	);
}

/** A formula's parts: each measure it reads with its value, each opening its own drill. */
export function Operands({ d }: { d: DrillController }) {
	const format = useDashboards();
	const shown = d.shown;
	if (shown?.by !== "explanation") return null;
	return (
		<section>
			<h4>{format.messages.drillOperands}</h4>
			<ul className="dd-drill-operands">
				{shown.operands.map((o) => {
					const body = (
						<>
							<span>
								{o.label}{" "}
								<span className="dd-drill-scope">{format.messages.drillScope[o.scope]}</span>
							</span>{" "}
							{/* As the header writes a value in full: a rate as a percent, an amount in its unit. */}
							<strong>{formatFull(o.value, o.column ?? {}, format)}</strong>
						</>
					);
					const state = o.state;
					return (
						<li key={`${o.entry}-${o.scope}`}>
							{state === undefined || !o.can.ok ? (
								<div className="dd-drill-operand">{body}</div>
							) : (
								<button
									type="button"
									className="dd-drill-operand"
									onClick={() => {
										d.openState(state);
									}}
								>
									{body}
								</button>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
