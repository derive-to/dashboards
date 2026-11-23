import "../ui.css";
import "derive-dashboards/react/theme.css";
import "derive-dashboards/charts-react/chart.css";
import "../app.css";
import { createApp } from "vue";
import App from "./App.vue";

// The same sample as ../main.tsx, as a Vue app: its page is Vue, and the dashboards are the
// React ones, loaded when the first of them is shown.
createApp(App).mount("#root");
