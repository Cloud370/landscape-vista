import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateRouterCompatibility, MIN_SUPPORTED_LANDSCAPE_VERSION, SUPPORTED_LANDSCAPE_SERIES,
} from "../../src/lib/domain/compatibility.ts";

test("release floor and maintenance series agree", () => {
  assert.equal(evaluateRouterCompatibility(MIN_SUPPORTED_LANDSCAPE_VERSION), "supported");
  assert.equal(evaluateRouterCompatibility(`${MIN_SUPPORTED_LANDSCAPE_VERSION}-rc.1`), "outdated");
  assert.equal(SUPPORTED_LANDSCAPE_SERIES, "0.29");
});

const cases = {
  outdated: ["0.26.3", "0.28.9", "0.9.99", "0.29.0-rc.1", "v0.29.0-beta.2+linux"],
  supported: ["0.29.0", "v0.29.2", "0.29.2+abc", " 0.29.0+001 ", "0.29.10-rc.1"],
  newer: ["0.30.0", "0.30.0-alpha.1", "1.0.0", "v0.100.0+build.2"],
  unknown: [null, undefined, "", "dev", "0.29", "0.029.1", "0.29.0-01", "0.29.0-rc..1", "0.29.0+"],
};

for (const [status, versions] of Object.entries(cases)) {
  test(`router compatibility: ${status}`, () => {
    for (const version of versions) {
      assert.equal(evaluateRouterCompatibility(version), status, String(version));
    }
  });
}
