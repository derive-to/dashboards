import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Chart } from "../src/index";
import { draw } from "./scenes";
import { stubResizeObserver } from "./stubs";

// A chart measures its box before the browser paints: the picture is in the page by the time
// anything else may look at it once React has written the box, which is the first microtask
// after that write. A chart measured in a later task (a passive effect) would be an empty box
// then, painted a frame before its picture.

declare global {
	/** Whether React expects its updates wrapped in `act`; the testing library sets it. */
	var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

beforeAll(() => {
	stubResizeObserver(200, 100);
});

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
	act(() => {
		root.render(null);
	});
});

/** Whether the picture is in the page when React's first write to it is first seen. */
function pictureAtFirstSight() {
	return new Promise<boolean>((resolve) => {
		const seen = new MutationObserver(() => {
			seen.disconnect();
			resolve(host.querySelector(".dd-chart-picture svg") !== null);
		});
		seen.observe(host, { childList: true, subtree: true });
		root.render(<Chart draw={draw} height={100} />);
	});
}

describe("a chart in a browser", () => {
	it("has its picture before the browser paints the box it measured", async () => {
		const was = globalThis.IS_REACT_ACT_ENVIRONMENT;
		globalThis.IS_REACT_ACT_ENVIRONMENT = false;
		const drawn = await pictureAtFirstSight();
		globalThis.IS_REACT_ACT_ENVIRONMENT = was;
		expect(drawn).toBe(true);
	});
});
