---
"derive-dashboards": minor
---

Works with React 18.3 as well as React 19. The peer range for `react` and `react-dom` is now `^18.3.0 || ^19.0.0`. Nothing in the components used a React 19 feature; a few refs were typed in a way only React 19's types accept, and are now typed for both. CI runs the component and chart tests, and their type check, on React 18.3.1 beside React 19, and `derive-dashboards doctor` takes React 18.3. The filter bar that `derive-dashboards add` copies into an app still needs React 19.
