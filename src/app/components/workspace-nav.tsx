"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { section: "WORKSPACE", slug: "overview", label: "Overview", icon: "◫", adminOnly: false },
  { section: "WORKSPACE", slug: "channels", label: "Channels", icon: "#", adminOnly: false },
  { section: "WORKSPACE", slug: "board", label: "Task board", icon: "▦", adminOnly: false },
  { section: "WORKSPACE", slug: "inbox", label: "Agent inbox", icon: "↳", adminOnly: false },
  { section: "KNOWLEDGE", slug: "docs", label: "Documents", icon: "▤", adminOnly: false },
  { section: "KNOWLEDGE", slug: "audit", label: "Audit log", icon: "◷", adminOnly: false },
  { section: "SETTINGS", slug: "settings/ai", label: "AI settings", icon: "⚙", adminOnly: true },
];

export function WorkspaceNav({ slug, isAdmin = false }: { slug: string; isAdmin?: boolean }) {
  const pathname = usePathname();
  const visibleSections = isAdmin
    ? ["WORKSPACE", "KNOWLEDGE", "SETTINGS"]
    : ["WORKSPACE", "KNOWLEDGE"];

  return (
    <nav aria-label="Workspace navigation">
      {visibleSections.map((section) => (
        <div key={section}>
          <p className="rail-label">{section}</p>
          <div className="nav-list">
            {links
              .filter((link) => link.section === section && (!link.adminOnly || isAdmin))
              .map((link) => {
                const href = `/w/${slug}/${link.slug}`;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    className={`nav-link${active ? " active nav-pill-active" : ""}`}
                    href={href}
                    key={link.slug}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="nav-icon" aria-hidden="true">{link.icon}</span>
                    <span>{link.label}</span>
                  </Link>
                );
              })}
          </div>
        </div>
      ))}
    </nav>
  );
}
