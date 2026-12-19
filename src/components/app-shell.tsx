"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "持仓" },
  { href: "/reports", label: "日报" },
  { href: "/alerts", label: "提醒" },
  { href: "/settings", label: "设置" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 pb-24 pt-6 sm:px-6 md:pb-10">
      <header className="mb-6 flex items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-xs tracking-[0.18em] text-muted-foreground">HOLDINGS WATCH</p>
          <h1 className="mt-1 text-2xl font-medium tracking-tight">持股盯盘</h1>
        </div>
        <nav className="hidden gap-1 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm",
                pathname === link.href ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="flex-1">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 border-t border-border bg-background/95 px-2 py-2 backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-6xl grid-cols-4 gap-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "rounded-lg py-2 text-center text-sm",
                pathname === link.href ? "bg-foreground text-background" : "text-muted-foreground",
              )}
            >
              {link.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function Pct({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className="text-muted-foreground">—</span>;
  }
  const tone = value > 0 ? "text-red-600" : value < 0 ? "text-emerald-700" : "text-muted-foreground";
  const sign = value > 0 ? "+" : "";
  return <span className={tone}>{sign}{value.toFixed(2)}%</span>;
}
