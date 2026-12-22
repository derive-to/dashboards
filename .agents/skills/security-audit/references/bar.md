# Security Audit scoring

A critical finding blocks a pass. A high finding costs at least half the field’s weight.

| Field | Weight |
| --- | --- |
| Access and tenancy (every endpoint asks `can`; tenant scope on every read path) | 25 |
| Injection (values parameterized, identifiers quoted, nothing raw from a request) | 15 |
| Output (SVG and HTML escaped, links checked, CSV neutralized) | 15 |
| Requests (origin, content type, body size and depth, error text) | 10 |
| Secrets and seals (keys, constant-time checks, binding, expiry) | 10 |
| Denial of service (row caps, deadlines, bounded loops and regexes) | 10 |
| Agents (no tool exceeds the viewer's grants or publishes without a person) | 10 |
| Supply chain (`pnpm audit --prod`, exact pins) | 5 |
