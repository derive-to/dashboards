/** A standalone chart received an input it cannot represent, with the field the caller can fix. */
export class ChartInputError extends TypeError {
	/** One code for every chart refusal, as each typed error of the library carries one. */
	readonly code = "CHART_INPUT";
	readonly field: string;

	constructor(field: string, message: string) {
		super(`${field}: ${message}`);
		this.name = "ChartInputError";
		this.field = field;
	}
}
