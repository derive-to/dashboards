import { fitted, kindView, type TileProps } from "derive-dashboards/react";
import { wardMap } from "./kinds.ts";

function WardMap({ data, options, editing, fit }: TileProps<typeof wardMap>) {
	const { rows } = data.beds;
	return (
		<div {...fitted(fit)} className="ward">
			{editing?.active === true ? (
				<label>
					Short at{" "}
					<input
						type="number"
						min={0}
						value={options.short}
						onChange={(event) => {
							editing.update({ short: Number(event.target.value) }, { step: "short" });
						}}
					/>
				</label>
			) : null}
			<ul>
				{rows.map((row) => (
					<li key={row.id} data-short={Number(row.value("free")) <= options.short}>
						<span>{row.text("ward")}</span>
						<b {...row.mark("free")}>{row.text("free")}</b>
					</li>
				))}
			</ul>
		</div>
	);
}

export const views = [kindView(wardMap, { Tile: WardMap, icon: "▦" })];
