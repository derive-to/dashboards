import type { DrillSummary, DrillView } from "@derive-to/dashboards-core";
import type { KeyboardEvent } from "react";
import { useDashboards } from "../context";
import { countText, headOf } from "./counts";
import { usePictured } from "./OverTime";
import type { DrillController } from "./useDrill";

const VIEWS = ["breakdown", "trend", "items", "explanation"] as const;

/**
 * What the rows behind a step are called. A count with a condition of its own ("Times picked")
 * counts some of the source's rows, and the source's noun ("times it was offered") names all
 * of them: beside the count it would say every offer was a pick. Those rows are named by the
 * line's own label, as the header names them. Any other step's are the source's noun.
 */
function rowsName(summary: DrillSummary | undefined, locale: string | undefined) {
	const own = summary?.conditional === true ? summary.column?.label : undefined;
	return own ?? headOf(summary?.noun?.other, locale);
}

/**
 * The rows' tab, named for what the rows are where the source says ("Sessions"), with how many
 * there are behind this step: a reader knows what the tab lists before opening it.
 */
function RowsTab({ d }: { d: DrillController }) {
	const format = useDashboards();
	const count = d.summary?.itemCount;
	const name = rowsName(d.summary, format.locale) ?? format.messages.drillViews.items;
	return (
		<>
			{name}
			{count === undefined ? null : " "}
			{count === undefined ? null : (
				<span className="dd-drill-tab-count">{countText(count, format)}</span>
			)}
		</>
	);
}

/** The views as tabs, a roving tab stop moved by the arrow keys; one the drill cannot show is disabled, with its reason. */
export function Tabs({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const can = d.summary?.can;
	// Where the step over time is drawn beside the details, it is not also a view of theirs.
	const pictured = usePictured();
	if (can === undefined) return null;
	// Only the views this drill can show: a greyed tab with no words says nothing useful.
	const shown = VIEWS.filter(
		(v) => (can[v].ok && !(pictured && v === "trend")) || d.view?.by === v,
	);
	const open = (v: (typeof VIEWS)[number]) => {
		// Breakdown opens on the first field it offers, as a fresh step would.
		const first = d.summary?.offered[0]?.id;
		const view: DrillView =
			v === "breakdown" && first !== undefined ? { by: v, member: first } : { by: v };
		d.setView(view);
	};
	const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
		const tabs = [
			...event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]:not(:disabled)"),
		];
		const { target } = event;
		const at = target instanceof HTMLButtonElement ? tabs.indexOf(target) : -1;
		tabs[(at + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]?.focus();
	};
	return (
		<div className="dd-drill-tabs" role="tablist" onKeyDown={onKey}>
			{shown.map((v) => {
				const ok = can[v];
				const selected = d.view?.by === v;
				return (
					<button
						key={v}
						type="button"
						role="tab"
						aria-selected={selected}
						tabIndex={selected ? 0 : -1}
						disabled={!ok.ok}
						title={ok.ok ? undefined : messages.drillReasons[ok.code]}
						onClick={() => {
							open(v);
						}}
					>
						{v === "items" ? <RowsTab d={d} /> : messages.drillViews[v]}
					</button>
				);
			})}
		</div>
	);
}
