// Checking and filling a data page, in Node: no browser. `checkPage` names what is wrong with a
// page's questions; `fillPage` runs them and writes the answers in. `ask` is the one seam to
// the dashboards endpoint: over HTTP from the CLI, or `dashboards.call` in the host's own job.

export type { Ask } from "./ask";
export { checkPage } from "./check";
export { type FillOptions, type FillResult, fillPage, unfillPage } from "./fill";
export { issueLine, type PageIssue } from "./issues";
export type { RuntimeMode } from "./runtime";
