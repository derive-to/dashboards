// Checking and filling a data page, in Node: no browser. `checkPage` names what is wrong with a
// page's questions; `fillPage` runs them and writes the answers in; `answerPage` answers a live
// page, which holds no answers and asks as it opens. `ask` is the one seam to the dashboards
// endpoint: over HTTP from the CLI, or `dashboards.call` in the host's own job.

export type { AnswerPage, AskedElement, PageAnswer, PageAnswers, PageQuestions } from "../format";
export { type AnswerOptions, answerPage } from "./answer";
export type { Ask } from "./ask";
export { checkPage } from "./check";
export { type FillOptions, type FillResult, fillPage, unfillPage } from "./fill";
export { pageWidgetScripts } from "./html";
export { issueLine, type PageIssue } from "./issues";
export type { RuntimeMode } from "./runtime";
export { mapPageQueries } from "./widgets";
