import type { StoredQuery, Widget } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, assertType, describe, expect, it, vi } from "vitest";
import type { BuilderMessages } from "../src/builder/words";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

// A host that translates some display options keeps English for the others, and an option's
// name it misspells does not compile.

afterEach(cleanup);
const noop = (): void => {};

const TWO_MEASURES: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [
		{ id: "count", measure: "task.count" },
		{ id: "hours", measure: "task.hours" },
	],
};

describe("the words of the builder's display options", () => {
	it("keeps English for an option a host's words leave out", async () => {
		render(
			<DashboardsProvider
				client={client([])}
				locale="en-US"
				messages={{ optionNames: { secondary: "Deuxième chiffre" }, optionHelp: {} }}
			>
				<WidgetBuilder
					initial={{ kind: "number", title: "Tasks", queries: { main: TWO_MEASURES } }}
					onSave={vi.fn<(widget: Widget) => void>()}
					onCancel={noop}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("combobox", { name: "Deuxième chiffre" })).toBeTruthy();
		const main = screen.getByRole("combobox", { name: "Main number" });
		expect(main.getAttribute("aria-describedby")).toBeTruthy();
		expect(screen.getByText(/Automatic uses a calculation/u)).toBeTruthy();
	});

	it("names only the options the library draws", () => {
		assertType<BuilderMessages["optionNames"]>({ secondary: "Deuxième chiffre" });
		// @ts-expect-error No kind has an option by this name.
		assertType<BuilderMessages["optionNames"]>({ secondery: "Deuxième chiffre" });
		// @ts-expect-error No kind has an option by this name.
		assertType<BuilderMessages["optionHelp"]>({ fulll: "Every digit." });
	});
});
