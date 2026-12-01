import { describe, expect, it } from "vitest";
import { retiredIds } from "./helpers/specIds";

describe("scenario checker", () => {
  it("retires IDs listed as replaced", () => {
    expect(
      retiredIds(
        "- SB-09, replaced by DEL-02\n- SB-18, replaced by ONE-01 and ONE-02",
      ),
    ).toEqual(new Set(["SB-09", "SB-18"]));
  });
});
