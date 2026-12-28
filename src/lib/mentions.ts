import { prisma } from "@/lib/prisma";

export type MemberRef = {
  userId: string;
  displayName: string;
  email: string;
};

/**
 * Matches @DisplayName, @FirstName, or @emailPrefix tokens inside message bodies
 * against workspace members, returning unique matched user IDs.
 */
export function extractMentionedUserIds(
  body: string,
  members: MemberRef[],
  excludeUserId?: string,
): string[] {
  const lower = body.toLowerCase();
  const matched = new Set<string>();
  for (const member of members) {
    if (excludeUserId && member.userId === excludeUserId) continue;
    const displayLower = member.displayName.toLowerCase();
    const firstLower = displayLower.split(/\s+/)[0] ?? "";
    const emailHandle = member.email.split("@")[0]?.toLowerCase() ?? "";

    const candidates = [displayLower, firstLower, emailHandle].filter(
      (c) => c.length >= 2,
    );
    for (const candidate of candidates) {
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`@${escaped}(?![a-z0-9._-])`, "i");
      if (re.test(lower)) {
        matched.add(member.userId);
        break;
      }
    }
  }
  return [...matched];
}

export async function syncMessageMentions(input: {
  workspaceId: string;
  channelId: string;
  messageId: string;
  authorId: string;
  body: string;
}): Promise<string[]> {
  const memberships = await prisma.membership.findMany({
    where: { workspaceId: input.workspaceId },
    include: { user: { select: { id: true, displayName: true, email: true } } },
  });
  const memberRefs: MemberRef[] = memberships.map((m) => ({
    userId: m.user.id,
    displayName: m.user.displayName,
    email: m.user.email,
  }));
  const userIds = extractMentionedUserIds(input.body, memberRefs, input.authorId);
  if (userIds.length === 0) return [];

  for (const userId of userIds) {
    await prisma.messageMention.upsert({
      where: {
        messageId_userId: {
          messageId: input.messageId,
          userId,
        },
      },
      create: {
        workspaceId: input.workspaceId,
        channelId: input.channelId,
        messageId: input.messageId,
        userId,
      },
      update: {},
    });
  }
  return userIds;
}

/**
 * Lightweight character-trigram similarity score (0..1) for typo-tolerant matching
 * in both demo mode and non-pg_trgm Postgres fallback.
 */
export function trigramSimilarity(a: string, b: string): number {
  const normalize = (s: string) => `  ${s.toLowerCase().trim()}  `;
  const na = normalize(a);
  const nb = normalize(b);
  if (na === nb) return 1;
  if (na.length < 3 || nb.length < 3) return 0;
  const setA = new Set<string>();
  const setB = new Set<string>();
  for (let i = 0; i <= na.length - 3; i++) setA.add(na.slice(i, i + 3));
  for (let i = 0; i <= nb.length - 3; i++) setB.add(nb.slice(i, i + 3));
  let intersection = 0;
  for (const gram of setA) {
    if (setB.has(gram)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Computes relevance score combining exact substring, word overlap, and trigram similarity.
 */
export function rankTextRelevance(text: string, query: string): number {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return 0;
  if (lowerText.includes(lowerQuery)) return 1.0 + Math.min(0.5, lowerQuery.length / 40);
  const terms = lowerQuery.split(/\s+/).filter(Boolean);
  let termScore = 0;
  for (const term of terms) {
    if (lowerText.includes(term)) {
      termScore += 0.6;
    } else {
      const words = lowerText.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
      let best = 0;
      for (const word of words) {
        const sim = trigramSimilarity(word, term);
        if (sim > best) best = sim;
      }
      if (best >= 0.32) termScore += best * 0.5;
    }
  }
  return termScore / Math.max(1, terms.length);
}
