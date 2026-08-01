import { describe, expect, it } from "vitest";

import {
  daysRemaining,
  extensionExpiry,
  isBlueFactor,
  isDistance,
  isEventContext,
  isListingPurpose,
  isRedFactor,
  isStrategy,
  isTrainerId,
} from "../src/domain/listings";

describe("listing domain", () => {
  it("accepts only nine-digit trainer IDs", () => {
    expect(isTrainerId("435963607")).toBe(true);
    expect(isTrainerId("43596360")).toBe(false);
    expect(isTrainerId("43596360A")).toBe(false);
  });

  it("keeps every filter inside a fixed vocabulary", () => {
    expect(isListingPurpose("both")).toBe(true);
    expect(isEventContext("loh")).toBe(true);
    expect(isDistance("middle")).toBe(true);
    expect(isStrategy("chaser")).toBe(true);
    expect(isBlueFactor("speed")).toBe(true);
    expect(isRedFactor("turf")).toBe(true);
    expect(isRedFactor("unknown")).toBe(false);
  });

  it("rounds remaining time up to whole days", () => {
    expect(daysRemaining(100 + 86401, 100)).toBe(2);
    expect(daysRemaining(90, 100)).toBe(0);
  });

  it("allows one week while capping the listing at fourteen days", () => {
    expect(extensionExpiry(100, 200)).toBe(200 + 7 * 86400);
    expect(extensionExpiry(100, 10 * 86400)).toBe(100 + 14 * 86400);
  });
});
