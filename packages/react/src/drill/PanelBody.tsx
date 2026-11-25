import { Bars } from "./Bars";
import { Comparison } from "./Comparison";
import { FieldPicker, Operands } from "./Controls";
import type { PanelOptions } from "./DrillPanel";
import { ItemsBody } from "./ItemsBody";
import { ItemsFoot } from "./ItemsFoot";
import { Failed } from "./PanelStates";

export { SeeRows } from "./PanelStates";

import type { DrillController } from "./useDrill";

/** What the view shows: bars or columns, items, or a formula's parts. */
function Body({ d, props }: { d: DrillController; props: PanelOptions }) {
	const shown = d.shown;
	if (shown === undefined) return null;
	if (shown.by === "comparison") return d.answer && <Comparison answer={d.answer} view={shown} />;
	if (shown.by === "items") return <ItemsBody d={d} view={shown} props={props} />;
	if (shown.by === "explanation") return <Operands d={d} />;
	return (
		<Bars
			view={shown}
			summary={d.summary}
			{...(d.state?.entry === undefined ? {} : { entry: d.state.entry })}
			onOpen={d.open}
		/>
	);
}

/** A failed read, or the panel loading, or its body. */
export function Main({
	d,
	props,
	close,
}: {
	d: DrillController;
	props: PanelOptions;
	close: () => void;
}) {
	if (d.status === "error") return <Failed d={d} close={close} />;
	const Loading = props.components?.Loading;
	if (d.status === "loading")
		return Loading === undefined ? (
			<ul className="dd-drill-skeleton" aria-busy="true">
				{[0, 1, 2, 3].map((i) => (
					<li key={i} />
				))}
			</ul>
		) : (
			<Loading />
		);
	return (
		<>
			<FieldPicker d={d} />
			<div className="dd-drill-body" aria-busy={d.updating} data-updating={d.updating || undefined}>
				<Body d={d} props={props} />
				<ItemsFoot d={d} />
			</div>
		</>
	);
}
