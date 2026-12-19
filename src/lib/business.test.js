import { expect, it } from "vitest";

import { friendlyTime } from "./business.js";

it("shows opening times the way people say them", () => {
  expect(friendlyTime("08:00")).toBe("8am");
  expect(friendlyTime("12:00")).toBe("12pm");
  expect(friendlyTime("21:30")).toBe("9:30pm");
  expect(friendlyTime("00:15")).toBe("12:15am");
});
