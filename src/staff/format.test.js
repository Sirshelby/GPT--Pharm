import { expect, it } from "vitest";

import { whatsappNumber } from "./format.js";

it("puts Nigerian numbers in the form WhatsApp expects", () => {
  expect(whatsappNumber("0803 123 4567")).toBe("2348031234567");
  expect(whatsappNumber("+234 803 123 4567")).toBe("2348031234567");
});
