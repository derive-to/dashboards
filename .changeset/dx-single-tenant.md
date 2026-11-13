---
"@derive-to/dashboards-core": minor
"derive-dashboards": patch
"@derive-to/dashboards-cli": patch
---

`defineModel` refuses a filter or row rule whose operator does not exist (`FILTER_OP_UNKNOWN`) and a rule that compares with a viewer value other than `id`, `roles` or `attributes.<name>` (`POLICY_VIEWER_REF_INVALID`), instead of failing every request. A request on a path that answers another method says which one, and a body's problems read as sentences. The CLI takes `--help` (`-h`, `help`), names an unknown flag or command with the usage instead of a stack trace, and says where a missing model goes.
