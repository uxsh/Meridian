import { describe, expect, it } from "vitest";
import { HttpError } from "@/lib/errors";
import { hashDocumentContent, splitDocumentContent } from "@/lib/ingestion";

describe("document ingestion primitives", () => {
  it("deduplicates equivalent normalized text with a SHA-256 digest", () => {
    expect(hashDocumentContent(" launch\r\nbrief ")).toBe(
      hashDocumentContent("launch\nbrief"),
    );
    expect(hashDocumentContent("launch brief")).not.toBe(
      hashDocumentContent("meeting transcript"),
    );
  });

  it("chunks source text and rejects empty documents", () => {
    expect(splitDocumentContent("Opening\n\nClosing", 10)).toEqual([
      "Opening",
      "Closing",
    ]);
    expect(() => splitDocumentContent("  ")).toThrow(HttpError);
  });
});
