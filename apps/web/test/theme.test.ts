import { describe, expect, it } from "vitest";
import { choiceFrom, storedValue } from "../src/lib/theme";

describe("storedValue", () => {
  it("keeps Device as no choice, so the device decides, and Light and Dark by name", () => {
    expect(storedValue("device")).toBeNull();
    expect(storedValue("light")).toBe("light");
    expect(storedValue("dark")).toBe("dark");
  });
});

describe("choiceFrom", () => {
  it("reads a stored Light or Dark, and anything else as Device", () => {
    expect(choiceFrom("light")).toBe("light");
    expect(choiceFrom("dark")).toBe("dark");
    expect(choiceFrom(null)).toBe("device");
    expect(choiceFrom("sepia")).toBe("device");
  });

  it("reads back what was stored", () => {
    for (const choice of ["device", "light", "dark"] as const) {
      expect(choiceFrom(storedValue(choice))).toBe(choice);
    }
  });
});
