import { describe, expect, it } from "vitest";
import {
  clearPerfSamples,
  getAllPerfSummaries,
  recordPerfSample,
  summarizePerfMetric,
} from "./perfTelemetry";

describe("perfTelemetry (opt-in local benchmark collector)", () => {
  it("computes accurate count, median, p95, and max and ignores invalid samples", () => {
    clearPerfSamples();
    expect(summarizePerfMetric("seek")).toBeNull();

    for (const v of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
      recordPerfSample("seek", v);
    }
    recordPerfSample("seek", -5);
    recordPerfSample("seek", Number.NaN);

    const summary = summarizePerfMetric("seek");
    expect(summary).toEqual({
      count: 10,
      medianMs: 60,
      p95Ms: 100,
      maxMs: 100,
    });
    expect(getAllPerfSummaries()["seek"]).toEqual(summary);
    clearPerfSamples();
    expect(summarizePerfMetric("seek")).toBeNull();
  });
});
