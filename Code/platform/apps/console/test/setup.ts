import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Without this, one test's mounted tree stays in document.body and the next test's
// findBy* can match the previous test's node — which surfaced once the app gained a
// session gate and two trees could coexist.
afterEach(cleanup);
