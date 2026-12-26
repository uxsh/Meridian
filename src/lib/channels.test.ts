import { describe, expect, it } from "vitest";
import { formatThreadPrompt, slugifyChannelName } from "@/lib/channels";
import { channelCreateSchema, messageCreateSchema } from "@/lib/validation";

describe("channel helpers and validation", () => {
  it("slugifies channel names cleanly", () => {
    expect(slugifyChannelName("Launch Ops!")).toBe("launch-ops");
    expect(slugifyChannelName("  Engineering / Core  ")).toBe("engineering-core");
    expect(slugifyChannelName("___")).toBe("");
  });

  it("formats thread discussion prompts for human-reviewed proposals", () => {
    const prompt = formatThreadPrompt("general", [
      { authorName: "Alex", body: "Ship checklist?" },
      { authorName: "Sam", body: "Let's review Friday." },
    ]);
    expect(prompt).toContain("#general");
    expect(prompt).toContain("Alex: Ship checklist?");
    expect(prompt).toContain("Sam: Let's review Friday.");
    expect(prompt).toContain("reviewable proposal");
  });

  it("validates channel and message payloads", () => {
    expect(channelCreateSchema.safeParse({ name: "general" }).success).toBe(true);
    expect(channelCreateSchema.safeParse({ name: "a" }).success).toBe(false);
    expect(messageCreateSchema.safeParse({ body: "Hello team" }).success).toBe(true);
    expect(messageCreateSchema.safeParse({ body: "   " }).success).toBe(false);
  });
});
