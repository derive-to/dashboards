import type { Env } from "@derive-to/dashboards-charts";
import { cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { draw, SCENE } from "./scenes";
import { stubResizeObserver } from "./stubs";

// A chart whose box is measured in the browser: over a server's markup it takes the words the
// server wrote as they are, then draws its picture in the box it measures. Mounted in a browser
// with no server markup it has nothing to match, so it draws once, for its box.

beforeAll(() => {
	stubResizeObserver(200, 100);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/** A page holding what a server wrote for a chart of a height. This test page has a window, so React 18 warns of the layout effect; a server has none. */
function served() {
	const quiet = vi.spyOn(console, "error").mockReturnValue();
	const host = document.createElement("div");
	host.innerHTML = renderToString(<Chart draw={draw} height={100} caption="Signups" />);
	quiet.mockRestore();
	return host;
}

/** The sizes a chart asks `draw` for, in order. */
function sizesAsked() {
	const sizes: string[] = [];
	const seen = (env: Env) => {
		sizes.push(`${String(env.width)}x${String(env.height)}`);
		return SCENE;
	};
	return { sizes, seen };
}

describe("a chart over a server's markup", () => {
	it("keeps the table the server wrote, with no mismatch, and draws its picture in the box it measures", () => {
		const host = served();
		const table = host.querySelector("table");
		const errors = vi.spyOn(console, "error").mockReturnValue();
		const mismatched = vi.fn<(error: unknown) => void>();
		render(<Chart draw={draw} height={100} caption="Signups" />, {
			container: host,
			hydrate: true,
			onRecoverableError: mismatched,
		});
		expect(table?.textContent).toBe("SignupsSignupsJan120Feb140Mar90");
		expect(host.querySelector("table")).toBe(table);
		expect(host.querySelector(".dd-chart-picture svg")?.getAttribute("width")).toBe("200");
		expect([mismatched.mock.calls, errors.mock.calls]).toEqual([[], []]);
	});
});

describe("a chart mounted in a browser", () => {
	it("draws once, for the box it measured: it has no server's words to match", () => {
		const { sizes, seen } = sizesAsked();
		render(<Chart draw={seen} height={100} />);
		expect(sizes).toEqual(["200x100"]);
	});
});
