// @vitest-environment node
import { describe, expect, it } from "vitest";
import { scriptTag, servedPage } from "../src/open-artifact/serve";
import { BAR, NUMBER, widgetScript } from "./fixture";

// What open-artifact serves of a data page, for pages written by hand: the same marks and the
// same script tag left out, however the tags are spelled.

const W = widgetScript(BAR);
const V = `<dd-value id="v">${widgetScript(NUMBER)}</dd-value>`;

describe("a data page as it is served", () => {
	it.each([
		[
			"a chart its author named gains the role a name is read out by",
			`<dd-chart id="c" aria-label="Mine">${W}</dd-chart>`,
			`<dd-chart data-anchor="c" role="figure" id="c" aria-label="Mine">${W}</dd-chart>`,
		],
		[
			"a chart its author gave a role keeps it",
			`<dd-chart id="c" role="img">${W}</dd-chart>`,
			`<dd-chart data-anchor="c" aria-label="Tasks by status" id="c" role="img">${W}</dd-chart>`,
		],
		[
			"a chart named by another element gains the label a comment is named by",
			`<h2 id="h">Mine</h2><dd-chart id="c" aria-labelledby="h">${W}</dd-chart>`,
			`<h2 id="h">Mine</h2><dd-chart data-anchor="c" role="figure" aria-label="Tasks by status" id="c" aria-labelledby="h">${W}</dd-chart>`,
		],
		[
			"a start tag written as self-closing gains its marks inside it",
			`<dd-chart id="c"/>${W}</dd-chart>`,
			`<dd-chart data-anchor="c" role="figure" aria-label="Tasks by status" id="c"/>${W}</dd-chart>`,
		],
		[
			"an attribute with no quotes that ends in a slash is kept whole",
			`<dd-chart id=c data-from=/reports/>${W}</dd-chart>`,
			`<dd-chart data-anchor="c" role="figure" aria-label="Tasks by status" id=c data-from=/reports/>${W}</dd-chart>`,
		],
		[
			"a tag name in capitals is marked the same",
			`<DD-CHART id="c">${W}</DD-CHART>`,
			`<DD-CHART data-anchor="c" role="figure" aria-label="Tasks by status" id="c">${W}</DD-CHART>`,
		],
		[
			"a script tag marked with spaces round the equals sign is left out",
			`${V}<script data-dd = "runtime" src="/page.js"></script>`,
			V,
		],
		[
			"a CDN tag that names no version is left out",
			`${V}<script src="https://cdn.jsdelivr.net/npm/derive-dashboards/dist/page/page.global.js"></script>`,
			V,
		],
		[
			"a page with no data element is the stored page, a script tag of its own and all",
			`<p>x</p><script src="https://cdn.jsdelivr.net/npm/derive-dashboards@0.37.0/dist/page/page.global.js"></script>`,
			`<p>x</p><script src="https://cdn.jsdelivr.net/npm/derive-dashboards@0.37.0/dist/page/page.global.js"></script>`,
		],
	])("%s", (_what, html, served) => {
		expect(servedPage(html)).toBe(served);
	});

	it("writes a script that holds an end tag so the page does not end it early", () => {
		const served = servedPage(
			`<dd-value id="v">${widgetScript(NUMBER)}</dd-value>`,
			scriptTag('console.log("</script><p>out</p>")'),
		);
		expect(served).toBe(
			`<dd-value id="v">${widgetScript(NUMBER)}</dd-value><script data-dd="runtime">console.log("<\\/script><p>out</p>")</script>`,
		);
	});
});
