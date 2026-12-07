// The script a data page loads (`dist/page/page.global.js`): React, the tiles, the chart
// renderers and the styles in one file, which defines the page's elements as it runs.
import chartCss from "@derive-to/dashboards-charts-react/chart.css";
import themeCss from "@derive-to/dashboards-react/theme.css";
import { defineDataPage } from "./elements";

// Loaded where there is no page (a server importing every file of the package), it does nothing.
if (typeof customElements !== "undefined") defineDataPage({ css: [themeCss, chartCss] });
