import { describe, expect, it } from "vitest";
import { formatFileSizeFromBytes, formatFileSizeFromMb } from "./fileSize";

describe("fileSize formatter (decimal units, truncated GB, no tilde)", () => {
  it("formats values below 1000 MB with one decimal place and no tilde", () => {
    expect(formatFileSizeFromMb(0)).toBe("0.0 MB");
    expect(formatFileSizeFromMb(42.74)).toBe("42.7 MB");
    expect(formatFileSizeFromMb(999.9)).toBe("999.9 MB");
    expect(formatFileSizeFromMb(150)).not.toContain("~");
  });

  it("switches to GB at exactly 1000 MB using decimal conversion (1 GB = 1000 MB)", () => {
    expect(formatFileSizeFromMb(1000)).toBe("1.00 GB");
    expect(formatFileSizeFromBytes(1_000_000_000)).toBe("1.00 GB");
    expect(formatFileSizeFromBytes(999_900_000)).toBe("999.9 MB");
  });

  it("truncates GB values to two decimal places instead of rounding", () => {
    expect(formatFileSizeFromMb(1635.3)).toBe("1.63 GB");
    expect(formatFileSizeFromMb(1639.9)).toBe("1.63 GB");
    expect(formatFileSizeFromMb(2999.9)).toBe("2.99 GB");
    expect(formatFileSizeFromBytes(1_635_300_000)).toBe("1.63 GB");
    expect(formatFileSizeFromBytes(1_639_999_999)).toBe("1.63 GB");
  });

  it("handles negative or non-finite inputs safely", () => {
    expect(formatFileSizeFromMb(-5)).toBe("0.0 MB");
    expect(formatFileSizeFromMb(Number.NaN)).toBe("0.0 MB");
    expect(formatFileSizeFromBytes(-100)).toBe("0.0 MB");
  });
});
