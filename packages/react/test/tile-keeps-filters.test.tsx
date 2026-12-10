import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardsProvider } from "../src/index";
import { Tile } from "../src/Tile";
import { fakeClient } from "./fake";

// A tile that ignores the filters viewers pick says so with a mark its hover and label name:
// a viewer sees why it does not change with a pick.
const markup = (keepFilters: boolean) =>
	renderToStaticMarkup(
		<DashboardsProvider client={fakeClient([])}>
			<Tile
				widgetId="w"
				widget={{
					kind: "table",
					title: "By reason",
					queries: {},
					...(keepFilters ? { display: { keepFilters: true } } : {}),
				}}
				loading={false}
				result={undefined}
			/>
		</DashboardsProvider>,
	);

it("marks a tile that ignores the filters viewers pick, and no other", () => {
	expect(markup(true)).toContain('aria-label="Ignores the filters viewers pick"');
	expect(markup(false)).not.toContain("dd-tile-keeps");
});
