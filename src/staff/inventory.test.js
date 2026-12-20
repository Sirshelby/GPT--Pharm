import { describe, expect, it } from "vitest";

import { daysUntil, expiryLabel, stockState } from "./inventory.js";

describe("expiry", () => {
  const today = "2026-12-20";

  it("counts days in whole days", () => {
    expect(daysUntil("2026-12-21", today)).toBe(1);
    expect(daysUntil("2027-03-20", today)).toBe(90);
    expect(daysUntil("2026-12-19", today)).toBe(-1);
  });

  it("only warns within 90 days", () => {
    expect(expiryLabel("2026-12-20", today)).toBe("Expired");
    expect(expiryLabel("2026-12-21", today)).toBe("Expires tomorrow");
    expect(expiryLabel("2027-01-19", today)).toBe("Expires in 30 days");
    expect(expiryLabel("2027-06-01", today)).toBeNull();
  });
});

describe("stockState", () => {
  it("leaves products that haven't been counted alone", () => {
    expect(stockState({ is_tracked: false, available: 0 }, 5).key).toBe("untracked");
  });

  it("treats the reorder level itself as low", () => {
    expect(stockState({ is_tracked: true, available: 5 }, 5).key).toBe("low");
    expect(stockState({ is_tracked: true, available: 6 }, 5).key).toBe("ok");
    expect(stockState({ is_tracked: true, available: 0 }, 5).key).toBe("out");
  });
});
