import { act, cleanup, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

// A resize is the charts' to answer, each by its own measured box: the dashboard, its grid and
// its tiles hold no size, so a window that changes size draws none of them again. A 12-tile
// resize's cost is the charts' redraw alone, never a redraw of the board around them.

it("draws nothing of the dashboard again when the window is resized", async () => {
	const commits: string[] = [];
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Profiler
				id="board"
				onRender={(_id, phase) => {
					commits.push(phase);
				}}
			>
				<Dashboard id="default:acme" />
			</Profiler>
		</DashboardsProvider>,
	);
	expect(await screen.findByText("1,234")).toBeTruthy();
	const before = commits.length;
	act(() => {
		for (const width of [1200, 1100, 900, 700]) {
			Object.defineProperty(globalThis, "innerWidth", { configurable: true, value: width });
			globalThis.dispatchEvent(new Event("resize"));
		}
	});
	expect(commits.length).toBe(before);
});
