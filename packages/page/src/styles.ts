// A data page's own rules, beside the kit's theme and the charts' sheet. In the kit's layer,
// so a page's own unlayered rules win over every one of them, as a host's do.
export const PAGE_CSS = `@layer derive-dashboards {
	html {
		background: var(--dd-bg);
		color: var(--dd-ink);
	}
	dd-chart {
		display: block;
		margin: 1.5rem 0;
	}
	dd-value {
		font-variant-numeric: tabular-nums;
	}
	/* A live number that has not come yet holds its place in the sentence. */
	dd-value[aria-busy="true"]::after {
		content: "\\2026";
		color: var(--dd-muted);
	}
	/* Why a number did not come. A reader with a pointer holds it over the mark; for one whose
	   pointer can hold over nothing (a phone) it is in view, and it is always read out. */
	dd-value > [data-dd="why"] {
		color: var(--dd-muted);
	}
	@media (hover: hover) {
		dd-value > [data-dd="why"] {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
	/* As tall as what it holds, by the dashboards' rule: a table, a list, a number or a chart of
	   rows lying down sizes itself. A chart over time has no height of its own (on a dashboard it
	   keeps its rows), so on a page it gets one. */
	.dd-page-chart:not([data-height])
		> .dd-tile:not(:has([data-fit="content"], .dd-number, .dd-tile-state, .dd-page-empty)) {
		height: var(--dd-page-chart-height, 320px);
	}
	.dd-page-chart[data-height] {
		display: flex;
		flex-direction: column;
	}
	.dd-page-chart[data-height] > .dd-tile {
		flex: 1;
		min-height: 0;
	}
	.dd-page-empty {
		margin: 0;
		padding: 1rem;
		border: 1px dashed var(--dd-line);
		border-radius: var(--dd-radius, 8px);
		background: var(--dd-surface);
		color: var(--dd-muted);
	}
	.dd-page-working {
		margin-top: 0.5rem;
		font-size: 0.8125rem;
		color: var(--dd-muted);
	}
	.dd-page-working > summary {
		cursor: pointer;
		width: fit-content;
	}
	.dd-page-working dl {
		display: grid;
		grid-template-columns: fit-content(40%) minmax(0, 1fr);
		gap: 0.25rem 1rem;
		margin: 0.5rem 0;
	}
	.dd-page-working dt,
	.dd-page-working dd {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.dd-page-working dd {
		margin: 0;
		color: var(--dd-ink);
	}
	.dd-page-working ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.dd-page-working p {
		margin: 0.5rem 0 0.25rem;
		overflow-wrap: anywhere;
	}
	.dd-page-working pre {
		overflow: auto;
		max-height: 20rem;
		margin: 0;
		padding: 0.5rem;
		border: 1px solid var(--dd-line);
		border-radius: 6px;
		background: var(--dd-surface);
		color: var(--dd-ink);
		font-size: 0.75rem;
	}
	@media print {
		dd-chart {
			width: 100%;
			break-inside: avoid;
		}
		dd-chart .dd-tile-actions {
			display: none;
		}
		/* A picture is drawn for the width it had on screen, and nothing draws it again for the
		   paper. Where the paper is narrower it is scaled down whole, so no bar or label is cut. */
		dd-chart .dd-chart-picture > svg {
			max-width: 100%;
			height: auto;
		}
		/* A heading, and the sentence over a chart, stay on the chart's page. */
		:is(h1, h2, h3, h4, h5, h6),
		p:has(+ dd-chart) {
			break-after: avoid;
		}
		/* On paper a chart says what was read, under which filters, over which dates and when. The
		   question as JSON is for a reader who can copy it, and would give each chart a page. */
		.dd-page-working pre,
		.dd-page-question-label {
			display: none;
		}
		.dd-page-working::details-content {
			content-visibility: visible;
			display: block;
		}
	}
}
`;
