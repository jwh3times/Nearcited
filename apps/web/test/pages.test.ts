import { describe, expect, it } from "vitest";
import { pageProof } from "../src/lib/pages";

describe("what a page task's tiles say the scans saw", () => {
  it("is nothing until it is marked", () => {
    expect(pageProof({ before: null, since: null }, "Oct 7, 2026")).toBeNull();
  });

  it("sets the answers to its prompt before beside those since the day, and those citing the page", () => {
    expect(
      pageProof(
        {
          before: { answers: 8, named: 0, cited: 0 },
          since: { answers: 4, named: 1, cited: 2 },
        },
        "Oct 7, 2026",
      ),
    ).toEqual({
      before: { label: "Before", value: "Named in 0 of 8 answers to this prompt." },
      since: { label: "Since Oct 7, 2026", value: "Named in 1 of 4 answers." },
      cited: { label: "Cited the page", value: "2 of the 4 answers since." },
    });
  });

  it("has no citation tile while nobody has said where the page is", () => {
    expect(
      pageProof(
        {
          before: { answers: 0, named: 0, cited: null },
          since: { answers: 3, named: 0, cited: null },
        },
        "Oct 7, 2026",
      ),
    ).toEqual({
      before: { label: "Before", value: "No answer to this prompt in the scans before." },
      since: { label: "Since Oct 7, 2026", value: "Named in 0 of 3 answers." },
      cited: null,
    });
  });

  it("says it is too early while there are fewer than two answers since", () => {
    expect(
      pageProof(
        {
          before: { answers: 1, named: 0, cited: 0 },
          since: { answers: 1, named: 1, cited: 1 },
        },
        "Oct 7, 2026",
      ),
    ).toEqual({
      before: { label: "Before", value: "Named in 0 of 1 answer to this prompt." },
      since: { label: "Since Oct 7, 2026", value: "Too early to say. Only 1 answer to it yet." },
      cited: null,
    });
  });

  it("says so where no answer to the prompt came before or since", () => {
    expect(
      pageProof(
        {
          before: { answers: 0, named: 0, cited: 0 },
          since: { answers: 0, named: 0, cited: 0 },
        },
        "Oct 7, 2026",
      ),
    ).toEqual({
      before: { label: "Before", value: "No answer to this prompt in the scans before." },
      since: { label: "Since Oct 7, 2026", value: "Too early to say. No answer to it yet." },
      cited: null,
    });
  });
});
