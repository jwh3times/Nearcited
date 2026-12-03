import { describe, expect, it } from "vitest";
import { choiceFrom, storedValue, themeAttribute } from "../src/lib/theme";

describe("storedValue", () => {
  it("stores Device as no choice, and Light and Dark by name", () => {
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

describe("themeAttribute", () => {
  it("sets no theme for Device, so the device decides, and names Light or Dark", () => {
    expect(themeAttribute("device")).toBeNull();
    expect(themeAttribute("light")).toBe("light");
    expect(themeAttribute("dark")).toBe("dark");
  });
});
