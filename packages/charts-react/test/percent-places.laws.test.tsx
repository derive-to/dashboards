import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { BUILTIN_RENDERERS, ENGLISH } from "@derive-to/dashboards-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CHARTS_RENDERERS } from "../src/renderers";
import { byStatus, byStatusAndPriority, weekly, weeklyByStatus } from "./answers";

// The provider's `percentPlaces` reaches every percent a tile writes. Each kind is drawn from
// amounts and from rates, and all it says is read: its picture, its table and its summary. A
// kind that writes a percent of its own accord would leave one here with other decimals.

/** The same answer with every value a rate that has more decimals than are asked for. */
const rated = (of: TileAnswer): TileAnswer => {
	const isValue = (column: ResultColumn | undefined) => column?.role === "measure";
	return {
		...of,
		columns: of.columns.map((column) =>
			column.role === "measure"
				? { ...column, type: "float", format: "percent", additive: false }
				: column,
		),
		rows: of.rows.map((row) =>
			row.map((cell, i) => (isValue(of.columns[i]) && cell !== null ? 12.3456 + i : cell)),
		),
	};
};

const ANSWERS = { byStatus, byStatusAndPriority, weekly, weeklyByStatus };
const RENDERERS = { ...BUILTIN_RENDERERS, ...CHARTS_RENDERERS };

/** Every percent, and every change in points, in what a tile says. */
const percentsIn = (html: string) =>
	html.replaceAll(/<style.*?<\/style>| style="[^"]*"/gsu, "").match(/\d[\d,.]*(?:%| pts)/gu) ?? [];

describe("percentPlaces", () => {
	it.each(Object.entries(RENDERERS))("reaches every percent of the kind %s", (kind, Renderer) => {
		const said = Object.values(ANSWERS).flatMap((of) =>
			[of, rated(of)].flatMap((answer) =>
				percentsIn(
					renderToStaticMarkup(
						<Renderer
							answer={answer}
							widget={{ kind, title: "Tasks", queries: {} }}
							messages={ENGLISH}
							locale="en-US"
							percentPlaces={1}
						/>,
					),
				),
			),
		);
		expect(said.length).toBeGreaterThan(0);
		expect(said.filter((percent) => !/\.\d(?:%| pts)$/u.test(percent))).toEqual([]);
	});
});
