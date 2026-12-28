/**
 * Pure-JS server-side PDF text extraction using unpdf (no native binaries).
 * Gracefully falls back to empty string if PDF is scanned/encrypted/malformed.
 */
export async function extractPdfText(bytes: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const result = await extractText(pdf, { mergePages: true });
    const rawText = Array.isArray(result.text)
      ? result.text.join("\n\n")
      : String(result.text ?? "");
    return rawText
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 100_000);
  } catch (error) {
    console.warn("PDF text extraction skipped", {
      reason: error instanceof Error ? error.name : "unknown error",
    });
    return "";
  }
}
