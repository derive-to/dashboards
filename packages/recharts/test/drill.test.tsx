import { ENGLISH, type TileDrill } from "@derive-to/dashboards-react";
import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { BarTile } from "../src/index";
import { segmented } from "./draw";

// React runs effects and events synchronously inside act() in a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A drill that opens what it is asked, and has props for every row. */
function fakeDrill(): TileDrill & { opened: unknown[] } {
	const opened: unknown[] = [];
	return {
		opened,
		open: (row, entry) => {
			opened.push([row, entry]);
		},
		openAll: () => {
			opened.push("all");
		},
		items: () => {
			// No items here.
		},
		props: (row, entry) => ({
			role: "button",
			tabIndex: -1,
			"aria-label": `row ${JSON.stringify(row)}`,
			"data-drill": "",
			"data-roving": "",
			onClick: () => {
				opened.push([row, entry]);
			},
			onKeyDown: (e) => {
				if (e.key === "Enter") opened.push([row, entry]);
			},
		}),
	};
}

describe("a chart's marks drill", () => {
	it("opens every mark from the keyboard, each named, the total not among them", () => {
		const drill = fakeDrill();
		const host = document.createElement("div");
		const root = createRoot(host);
		act(() => {
			root.render(
				<BarTile
					answer={segmented}
					widget={{ kind: "bar", title: "T", queries: {} }}
					messages={ENGLISH}
					drill={drill}
				/>,
			);
		});
		const marks = [...host.querySelectorAll(".dd-chart-marks button")];
		expect(marks.map((b) => b.textContent)).toEqual(["row 0", "row 1", "row 2"]);
		act(() => {
			marks[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		});
		expect(drill.opened).toEqual([[2, "m1"]]);
		act(() => {
			root.unmount();
		});
	});
});
