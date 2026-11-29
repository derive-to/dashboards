import type { Command } from "derive-dashboards/core";

export const PROPOSAL_VIEWER = "x-acme-proposal-viewer";
export type Addition = Extract<Command, { type: "widget.add" }>;
