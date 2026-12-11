import type { Metadata } from "next";
import "./globals.css";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/session";
import { logout } from "./actions";

export const metadata: Metadata = { title: "Kun OMS", description: "Kun Foods order and warehouse system" };

const NAV = [
  { href: "/", label: "Dashboard", area: "dashboard" },
  { href: "/verify", label: "Verify", area: "verify" },
  { href: "/pack", label: "Pack", area: "pack" },
  { href: "/dispatch", label: "Dispatch", area: "dispatch" },
  { href: "/cn", label: "CN stickers", area: "cn" },
  { href: "/audit", label: "Audit log", area: "audit" },
  { href: "/users", label: "Users", area: "users" },
] as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {s && (
          <header className="no-print border-b border-stone-200 bg-white">
            <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3">
              <span className="text-lg font-bold text-kun">Kun OMS</span>
              <nav className="flex flex-1 flex-wrap gap-1">
                {NAV.filter((n) => can(s.role, n.area)).map((n) => (
                  <a key={n.href} href={n.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-cream hover:text-kun">
                    {n.label}
                  </a>
                ))}
              </nav>
              <span className="text-sm text-stone-500">
                {s.name} · {s.role}
                {s.station ? ` · ${s.station}` : ""}
              </span>
              <form action={logout}>
                <button className="btn-ghost text-sm">Log out</button>
              </form>
            </div>
          </header>
        )}
        <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
