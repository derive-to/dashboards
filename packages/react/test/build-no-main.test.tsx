import type { Doc } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { DraftEditor } from "../src/draft";
import { BuildPage } from "../src/Editing";
import { DashboardsProvider } from "../src/index";
import { doc as base, fakeClient } from "./fake";

afterEach(cleanup);

describe("opening the builder on a widget it cannot edit", () => {
	it("says why and offers the way back, not an empty builder", () => {
		const doc = {
			...base,
			widgets: { ...base.widgets, plugin: { kind: "funnel", title: "Funnel", queries: {} } },
		} as Doc;
		const tab = doc.tabs[0] as Doc["tabs"][number];
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<BuildPage
					doc={doc}
					tab={tab}
					edit={{} as DraftEditor}
					widgetId="plugin"
					onDone={() => null}
				/>
			</DashboardsProvider>,
		);
		expect(screen.getByRole("alert").textContent).toContain("Funnel has no main query");
		expect(screen.queryByRole("searchbox")).toBeNull();
	});
});
