---
"derive-dashboards": patch
---

The React parts run on React 18.2, as well as 18.3 and 19: the peer range is `^18.2.0 || ^19.0.0`, and `doctor` accepts 18.2. They use no API newer than 18.0; the React 18 check in CI now runs the oldest version claimed, 18.2.
