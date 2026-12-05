import type { DrillGroupedView } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Bars } from "../src/drill/Bars";
import { Columns } from "../src/drill/Trend";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);
it.each<[string, string, Pick<DrillGroupedView, "throughNow">]>([
	[receipt.computedAt, "so far", {}],
	["2026-11-10T23:45:00Z", "so far", { throughNow: true }],
	["2026-11-10T23:45:00Z", "part of the period", { throughNow: false }],
	["2026-11-03T00:00:00Z", "part of the period", {}],
])("opens on the completed month and names the partial period ending %s", (end, note, cutoff) => {
	const october = {
		label: "2026-10-01",
		from: "2026-10-01T00:00:00Z",
		to: "2026-11-01T00:00:00Z",
	};
	const november = {
		label: "2026-11-01",
		from: october.to,
		to: "2026-12-01T00:00:00Z",
		partial: "end" as const,
	};
	const view: DrillGroupedView = {
		by: "trend",
		...cutoff,
		grain: "month",
		offered: [],
		drill: { answer: "sealed" },
		answer: {
			columns: [
				{ id: "t", type: "time", role: "time", grain: "month", label: "Month" },
				{ id: "m1", role: "measure", type: "int", label: "Orders" },
			],
			rows: [
				[october.label, 131],
				[november.label, 16],
			],
			time: { grain: "month", buckets: [october, november] },
			receipt: { ...receipt, range: { from: october.from, to: end } },
			status: "complete",
		},
	};
	const { container } = render(
		<DashboardsProvider locale="en-US" client={fakeClient([])}>
			<Bars view={view} onOpen={() => {}} />
		</DashboardsProvider>,
	);
	expect(container.querySelector("figcaption")?.textContent).toMatch(/Oct.*131/u);
	fireEvent.focus(screen.getByRole("button", { name: new RegExp("Nov.*" + note, "u") }));
	expect(container.querySelector("figcaption")?.textContent).toMatch(
		new RegExp("Nov.*" + note + ".*16", "u"),
	);
});

it("lets a keyboard reader inspect a bucket with no drill target", () => {
	const { container } = render(
		<Columns
			bars={[
				{ bar: { name: "Oct", text: "131", width: 100, negative: false } },
				{ bar: { name: "Nov", text: "16", width: 12, negative: false, note: "so far" } },
			]}
			onOpen={() => {}}
		/>,
	);
	const mark = screen.getByRole("img", { name: /Nov.*so far.*16/u });
	const october = screen.getByRole("img", { name: /Oct/u });
	expect(october.tabIndex).toBe(0);
	expect(mark.tabIndex).toBe(-1);
	october.focus();
	fireEvent.keyDown(october, { key: "ArrowRight" });
	expect(document.activeElement).toBe(mark);
	expect(mark.tabIndex).toBe(0);
	expect(container.querySelector("figcaption")?.textContent).toMatch(/Nov.*16/u);
	fireEvent.keyDown(mark, { key: "Home" });
	expect(document.activeElement).toBe(october);
});

it("previews a touched period before opening it", () => {
	const opened: string[] = [];
	const bars = ["Jan", "Feb"].map((name) => ({
		bar: { name, text: "10", width: 100, negative: false },
		selection: name,
	}));
	const { container } = render(
		<Columns
			bars={bars}
			onOpen={(s) => {
				opened.push(s);
			}}
		/>,
	);
	const january = screen.getByRole("button", { name: "Jan, 10" });
	const tap = () => {
		fireEvent.pointerDown(january, { pointerType: "touch" });
		fireEvent.click(january, { detail: 1 });
	};
	tap();
	expect(opened).toEqual([]);
	expect(container.querySelector("figcaption")?.textContent).toContain("Jan");
	tap();
	expect(opened).toEqual(["Jan"]);
});

it("keeps every dated selection reachable while bounding the number of columns on screen", () => {
	const bars = Array.from({ length: 2001 }, (_, i) => ({
		bar: { name: String(i), text: "1", width: 100, negative: false },
		selection: String(i),
	}));
	const { container } = render(<Columns bars={bars} onOpen={() => {}} />);
	expect(container.querySelectorAll("ol li").length).toBe(400);
	expect(screen.getByRole("button", { name: "2000, 1" })).toBeTruthy();
	const prev = screen.getByRole("button", { name: "Previous page" });
	while (prev.getAttribute("aria-disabled") !== "true") fireEvent.click(prev);
	expect(screen.getByRole("button", { name: "0, 1" })).toBeTruthy();
});

it("follows the most recent keyboard or pointer interaction when they inspect different periods", () => {
	const bars = ["Jan", "Feb", "Mar"].map((name, i) => ({
		bar: { name, text: String(i), width: 50, negative: false },
		selection: name,
	}));
	const { container } = render(<Columns bars={bars} onOpen={() => {}} />);
	const january = screen.getByRole("button", { name: "Jan, 0" });
	const february = screen.getByRole("button", { name: "Feb, 1" });
	const caption = () => container.querySelector("figcaption")?.textContent;
	fireEvent.pointerOver(january, { pointerType: "mouse" });
	expect(caption()).toBe("Jan 0");
	fireEvent.focus(february);
	expect(caption()).toBe("Feb 1");
	fireEvent.pointerMove(january, { pointerType: "mouse" });
	expect(caption()).toBe("Jan 0");
	fireEvent.keyDown(february, { key: "End" });
	expect(caption()).toBe("Mar 2");
	fireEvent.pointerMove(january, { pointerType: "mouse" });
	fireEvent.keyDown(screen.getByRole("button", { name: "Mar, 2" }), { key: "End" });
	expect(caption()).toBe("Mar 2");
});

it("opens on the last period with a value, not an empty last day", () => {
	const { container } = render(
		<Columns
			bars={[
				{ bar: { name: "Dec 3", text: "4", width: 40, negative: false } },
				{ bar: { name: "Dec 4", text: "9", width: 90, negative: false } },
				{ bar: { name: "Dec 5", text: "0", width: 0, negative: false } },
			]}
			onOpen={() => {}}
		/>,
	);
	expect(container.querySelector("figcaption")?.textContent).toMatch(/Dec 4.*9/u);
});
