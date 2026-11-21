import { configure } from "@testing-library/react";

// A `findBy` waits for the screen to settle, a second by default. That is enough alone, but
// the packages' suites run side by side, and on a busy machine a wait that would have passed
// timed out with nothing drawn yet. It gets the time a poll gets (`expect.poll` in the config).
configure({ asyncUtilTimeout: 5000 });
