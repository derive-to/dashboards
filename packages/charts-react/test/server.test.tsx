// @vitest-environment node
import { useEffect, useLayoutEffect } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chart } from "../src/index";
import { useClientLayoutEffect } from "../src/size";

// On a server there is no window: a chart renders as its empty box, and runs no layout effect,
// which React 18 warns of there.

describe("a chart on a server", () => {
	it("uses a plain effect where a browser would use a layout effect", () => {
		expect(useClientLayoutEffect).toBe(useEffect);
		expect(useClientLayoutEffect).not.toBe(useLayoutEffect);
	});

	it("renders its empty box of its height", () => {
		const html = renderToString(
			<Chart
				draw={() => ({
					width: 0,
					height: 0,
					plot: { x: 0, y: 0, width: 0, height: 0 },
					summary: "",
					nodes: [],
				})}
				height={100}
			/>,
		);
		expect(html).toContain("height:100px");
	});
});
