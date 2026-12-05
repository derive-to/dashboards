import { useContext, useRef } from "react";
import { useDashboards } from "../context";
import { type Need, needOf } from "./kind-needs";
import { fieldOptions } from "./options";
import { grainFor } from "./ranges";
import { Chip, OpenSection } from "./Sections";
import type { Builder } from "./useBuilder";

// What the picked kind still asks of the widget, said over the preview with what would give
// it: the first fields to group by, and its dates. A line of one value used to draw one bar
// and say nothing; now the builder says what a line draws from, one press away.

/** The fields offered at once; the rest are a search away, in Group by. */
const OFFERED = 4;

/** An offer: the builder, what to do once it is taken, and how to search every field instead. */
type Offer = { b: Builder; taken: () => void; search: () => void };

/** The fields of the widget's source it does not group by yet, in the model's order. */
function freeFields(b: Builder) {
	const query = b.state.query;
	const taken = new Set((query?.dimensions ?? []).map((d) => d.member));
	return fieldOptions(b.meta, query?.source ?? "", "group").filter((field) => !taken.has(field.id));
}

/** The fields to group by, the first few as chips and the rest behind one that opens Group by. */
function Fields({ b, taken, search }: Offer) {
	const { messages } = useDashboards();
	const fields = freeFields(b);
	if (fields.length === 0) return null;
	return (
		<>
			<span className="dd-muted">{messages.groupBy}</span>
			{fields.slice(0, OFFERED).map((field) => (
				<Chip
					key={field.id}
					add
					on={false}
					label={field.label}
					onClick={() => {
						b.addGroup(field.id);
						taken();
					}}
				/>
			))}
			{fields.length > OFFERED ? (
				<Chip add on={false} label={messages.moreFields} onClick={search} />
			) : null}
		</>
	);
}

/**
 * The widget's dates, where it has them and the kind is not drawn over them as it reads: at the
 * grain its range reads best at, or by day for a calendar, which reads no other grain (so one
 * drawn by week is offered its days too).
 */
function OverTime({ b, taken }: Offer) {
	const { messages } = useDashboards();
	const time = b.state.query?.time;
	const daily = b.state.kind === "calendar";
	if (time === undefined || (time.grain !== undefined && !daily)) return null;
	return (
		<Chip
			add
			on={false}
			label={daily ? messages.byDay : messages.overTime}
			onClick={() => {
				b.setTime({ grain: daily ? "day" : grainFor(time.range) });
				taken();
			}}
		/>
	);
}

/** The whole period, for a kind with no time axis whose widget is drawn over time. */
function Whole({ b, taken }: Offer) {
	const { messages } = useDashboards();
	return (
		<Chip
			add
			on={false}
			label={messages.allTime}
			onClick={() => {
				b.setTime({ grain: "total" });
				taken();
			}}
		/>
	);
}

/** A second measure, from the Measure section's own search. */
function Values({ add }: { add: () => void }) {
	const { messages } = useDashboards();
	return <Chip add on={false} label={messages.measure} onClick={add} />;
}

/** The needs a field answers. */
const BY_FIELD: ReadonlySet<Need> = new Set(["split", "cross", "steps"]);

/** The needs the widget's dates answer: periods are compared as a field's values are, and are one of a heatmap's two. */
const BY_DATES: ReadonlySet<Need> = new Set(["time", "split", "cross"]);

/** What would answer a need: fields, the widget's dates, or the whole period. */
function Offers({ need, add, ...offer }: Offer & { need: Need; add: () => void }) {
	return (
		<div className="dd-chips">
			{need === "values" ? <Values add={add} /> : null}
			{BY_FIELD.has(need) ? <Fields {...offer} /> : null}
			{BY_DATES.has(need) ? <OverTime {...offer} /> : null}
			{need === "whole" ? <Whole {...offer} /> : null}
		</div>
	);
}

/**
 * The line that says what the kind asks for, and the offers after it. Its region is always
 * there, empty while the kind has what it draws from, so a screen reader hears the line as it
 * comes. An offer taken may answer the need, and the chip pressed is then gone: focus goes to
 * the kind it was pressed for, the pressed chip over the note, never to the page.
 */
export function KindNeeds({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const fold = useContext(OpenSection);
	const root = useRef<HTMLDivElement>(null);
	const need = needOf(b.state.kind, b.state.query);
	const within = (selector: string) =>
		root.current?.closest(".dd-builder")?.querySelector<HTMLElement>(selector);
	const taken = () => {
		within('.dd-kinds [aria-pressed="true"]')?.focus();
	};
	// Group by is opened on its search. Where that search was open already the cursor is not
	// in it, so it is put there once the panel has drawn.
	const search = () => {
		fold?.setOpen(messages.groupBy, true);
		requestAnimationFrame(() => within(".dd-builder-panel .dd-picker .dd-search")?.focus());
	};
	// A second measure is added from the Measure section's search, opened as its own Add opens it.
	const add = () => {
		within(
			`.dd-builder-section[data-section="${CSS.escape(messages.measure)}"] > header .dd-link`,
		)?.click();
	};
	return (
		<div ref={root} className="dd-builder-needs" data-need={need}>
			{/* Said to a screen reader only: the offers under it name what is missing. */}
			<p role="status" className="dd-sr-only">
				{need === undefined ? null : messages.kindNeeds(b.state.kind, need)}
			</p>
			{need === undefined ? null : (
				<Offers b={b} need={need} taken={taken} search={search} add={add} />
			)}
		</div>
	);
}
