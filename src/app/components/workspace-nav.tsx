"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { section: "WORKSPACE", slug: "overview", label: "Overview", icon: "◫" },
  { section: "WORKSPACE", slug: "board", label: "Task board", icon: "▦" },
  { section: "WORKSPACE", slug: "inbox", label: "Agent inbox", icon: "↳" },
  { section: "KNOWLEDGE", slug: "docs", label: "Documents", icon: "▤" },
  { section: "KNOWLEDGE", slug: "audit", label: "Audit log", icon: "◷" },
];

export function WorkspaceNav({ slug }: { slug: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Workspace navigation">
      {["WORKSPACE", "KNOWLEDGE"].map((section) => (
        <div key={section}>
          <p className="rail-label">{section}</p>
          <div className="nav-list">
            {links
              .filter((link) => link.section === section)
              .map((link) => {
                const href = `/w/${slug}/${link.slug}`;
                const active = pathname === href;
                return (
                  <Link
                    className={`nav-link${active ? " active" : ""}`}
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
