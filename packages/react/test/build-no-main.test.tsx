import type { Doc } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardsProvider } from "../src/context";
import type { DraftEditor } from "../src/draft";
import { BuildPage } from "../src/Editing";
import { doc as base, fakeClient } from "./fake";

afterEach(cleanup);

// Whether the builder's module has been read: a dashboard that never opens it must not read it.
const builder = vi.hoisted(() => ({ loaded: false }));
vi.mock("../src/builder/WidgetBuilder", (actual) => {
	builder.loaded = true;
	return actual();
});

describe("the builder's module", () => {
	it("is read when the builder first opens, not with the dashboard", async () => {
		expect(builder.loaded).toBe(false);
		const tab = base.tabs[0] as Doc["tabs"][number];
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<BuildPage doc={base} tab={tab} edit={{} as DraftEditor} onDone={() => {}} />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("combobox")).toBeTruthy();
		expect(builder.loaded).toBe(true);
	});
});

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
					onDone={() => {}}
				/>
			</DashboardsProvider>,
		);
		expect(screen.getByRole("alert").textContent).toContain("Funnel has no main query");
		expect(screen.queryByRole("searchbox")).toBeNull();
	});
});
