// The script a data page loads (`dist/page/page.global.js`): React, the tiles, the chart
// renderers and the styles in one file, which defines the page's elements as it runs.
import chartCss from "@derive-to/dashboards-charts-react/chart.css";
import themeCss from "@derive-to/dashboards-react/theme.css";
import { defineDataPage } from "./elements";
import { type AnswerPage, isRecord } from "./format";

const isAnswerer = (value: unknown): value is AnswerPage => typeof value === "function";

/**
 * What makes the page live, where whatever serves it said how before this script ran:
 * `globalThis.deriveDataPage = { live }`. A page that says nothing draws only what it holds.
 */
function liveSet(): AnswerPage | undefined {
	const set: unknown = Reflect.get(globalThis, "deriveDataPage");
	const live = isRecord(set) ? set["live"] : undefined;
	return isAnswerer(live) ? live : undefined;
}

// Loaded where there is no page (a server importing every file of the package), it does nothing.
if (typeof customElements !== "undefined") {
	const live = liveSet();
	defineDataPage({ css: [themeCss, chartCss], ...(live === undefined ? {} : { live }) });
}
