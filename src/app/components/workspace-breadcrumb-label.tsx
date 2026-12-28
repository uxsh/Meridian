"use client";

import { usePathname } from "next/navigation";

const SECTION_LABELS: Record<string, string> = {
  overview: "Overview",
  channels: "Channels",
  activity: "Mentions & Saved",
  board: "Board",
  inbox: "Inbox",
  docs: "Docs",
  audit: "Activity",
  "settings/members": "Members",
  "settings/security": "Security",
  "settings/ai": "AI Settings",
  settings: "Settings",
};

function getSectionLabel(pathname: string, slug: string): string {
  const prefix = `/w/${slug}/`;
  const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
  const cleaned = rest.replace(/\/+$/, "");
  if (!cleaned) return "Overview";

  if (SECTION_LABELS[cleaned]) return SECTION_LABELS[cleaned];

  const segments = cleaned.split("/");
  if (segments.length >= 2) {
    const twoSeg = `${segments[0]}/${segments[1]}`;
    if (SECTION_LABELS[twoSeg]) return SECTION_LABELS[twoSeg];
  }

  return SECTION_LABELS[segments[0]] ?? "Workspace";
}

export function WorkspaceBreadcrumbLabel({ slug }: { slug: string }) {
  const pathname = usePathname();
  return <span className="breadcrumb-tail">{getSectionLabel(pathname, slug)}</span>;
}
