import { type EditorProps, kindView, type TileProps } from "derive-dashboards/react";
import { salesGoal, soldIn } from "./kinds.ts";

type Props = TileProps<typeof salesGoal>;

/** How far along the season is: nothing where the widget has no goal, or its goal was not read. */
function Against({
	target,
	sold,
	cheer,
}: {
	target: Props["data"]["target"];
	sold: number;
	cheer: string;
}) {
	if (target.state === "failed") return <span>Last season could not be read.</span>;
	const [row] = target.state === "ready" ? target.rows : [];
	if (row === undefined) return null;
	const least = Number(row.value("sold"));
	return (
		<>
			<progress max={least} value={Math.min(sold, least)} aria-label="Of last season" />
			<span>of {row.text("sold")} last season</span>
			{sold >= least ? <em>{cheer}</em> : null}
		</>
	);
}

function SalesGoal({ data, options, context }: Props) {
	const [row] = data.sales.rows;
	if (row === undefined) return null;
	const cheer = options.cheer ?? `${context.shop} did it`;
	return (
		<div className="goal">
			<b {...row.mark("sold")}>{row.text("sold")}</b>
			<Against target={data.target} sold={Number(row.value("sold"))} cheer={cheer} />
		</div>
	);
}

function GoalEditor(props: EditorProps<typeof salesGoal>) {
	const { options, update, queries, setQuery, removeQuery } = props;
	return (
		<div className="goal-editor">
			<label>
				<input
					type="checkbox"
					checked={queries.target !== undefined}
					onChange={(event) => {
						if (event.target.checked) setQuery("target", soldIn("sale.lastSeason"));
						else removeQuery("target");
					}}
				/>
				Beat last season
			</label>
			<label>
				When it is met, say
				<input
					value={options.cheer ?? ""}
					onChange={(event) => {
						const { value } = event.target;
						if (value === "") update({}, { remove: ["cheer"] });
						else update({ cheer: value }, { step: "cheer" });
					}}
				/>
			</label>
		</div>
	);
}

export const views = [kindView(salesGoal, { Tile: SalesGoal, Editor: GoalEditor, icon: "◎" })];
