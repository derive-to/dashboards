import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RangeEditor } from "../src/builder/RangeEditor";
import { createDashboardsClient, DashboardsProvider } from "../src/index";

// Fixed days set from outside the editor (the dashboard's range, an undo) show as themselves.

afterEach(() => {
	cleanup();
});

const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
const ui = (range: { from: string; to: string }) => (
	<DashboardsProvider client={client}>
		<RangeEditor range={range} onChange={() => {}} />
	</DashboardsProvider>
);

const shown = (container: HTMLElement) =>
	[...container.querySelectorAll<HTMLInputElement>("input[type=date]")].map((i) => i.value);

describe("a range's days", () => {
	it("show the range given, and the new one when it changes", () => {
		const { container, rerender } = render(ui({ from: "2026-11-28", to: "2026-12-05" }));
		expect(shown(container)).toEqual(["2026-11-28", "2026-12-04"]);
		rerender(ui({ from: "2026-11-01", to: "2026-11-08" }));
		expect(shown(container)).toEqual(["2026-11-01", "2026-11-07"]);
	});
});
