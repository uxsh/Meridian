import { describe, expect, it } from "vitest";
import {
  aggregateReactions,
  channelDisplayName,
  formatThreadPrompt,
  parseSearchQuery,
  slugifyChannelName,
} from "@/lib/channels";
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

  it("aggregates emoji reactions and marks current user reactions", () => {
    const aggregated = aggregateReactions(
      [
        { emoji: "👍", userId: "u1" },
        { emoji: "👍", userId: "u2" },
        { emoji: "🎉", userId: "u2" },
      ],
      "u1",
    );
    expect(aggregated).toEqual([
      { emoji: "👍", count: 2, reactedByMe: true },
      { emoji: "🎉", count: 1, reactedByMe: false },
    ]);
  });

  it("derives direct message display names from other participants", () => {
    expect(
      channelDisplayName(
        {
          name: "Alex Chen, Sam Patel",
          isDirect: true,
          members: [
            { userId: "u1", displayName: "Alex Chen" },
            { userId: "u2", displayName: "Sam Patel" },
          ],
        },
        "u1",
      ),
    ).toBe("Sam Patel");
    expect(channelDisplayName({ name: "leadership", isDirect: false }, "u1")).toBe("leadership");
  });

  it("parses Slack-style search filter operators", () => {
    expect(parseSearchQuery("in:#general from:alex kind:message launch plan")).toEqual({
      text: "launch plan",
      inChannel: "general",
      fromUser: "alex",
      kind: "message",
    });
    expect(parseSearchQuery("kind:doc brief")).toEqual({
      text: "brief",
      inChannel: undefined,
      fromUser: undefined,
      kind: "doc",
    });
  });

  it("validates channel and message payloads", () => {
    expect(channelCreateSchema.safeParse({ name: "general" }).success).toBe(true);
    expect(
      channelCreateSchema.safeParse({
        name: "leadership",
        isPrivate: true,
        memberIds: ["user-sam"],
      }).success,
    ).toBe(true);
    expect(channelCreateSchema.safeParse({ name: "a" }).success).toBe(false);
    expect(messageCreateSchema.safeParse({ body: "Hello team" }).success).toBe(true);
    expect(messageCreateSchema.safeParse({ body: "   " }).success).toBe(false);
  });
});
