# Security

Derive Dashboards decides which rows a person may see. A bug there is a security bug.

## Report a vulnerability

Use "Report a vulnerability" on this repository's Security tab. Please do not open a public
issue. Include what you found, how to reproduce it, and the version or commit.

## What counts

- A row returned outside the viewer's tenant, row policy or a dashboard lock.
- A way for a query, a filter, a control or a plugin to widen what those allow.
- A public link that serves more than its dashboard at its stored version.

## Status

Pre-1.0. Published on npm as `derive-dashboards` (0.1.1 at the time of writing); report issues against the latest version. The defences and their checks are in [THREAT-MODEL.md](THREAT-MODEL.md).
