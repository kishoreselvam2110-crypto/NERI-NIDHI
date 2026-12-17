"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

interface HeaderProps {
  title?: string;
  subtitle?: string;
  className?: string;
}

export function Header({ title, subtitle, className }: HeaderProps) {
  const pathname = usePathname();

  const navLinks = [
    { href: "/", label: "Portal Home", active: pathname === "/" },
    { href: "/fdr", label: "Control Room", active: pathname === "/fdr" },
    { href: "/fdr?tab=workbench", label: "Forensic Workbench", active: false },
    { href: "/fdr?tab=maturity", label: "Maturity Radar", active: false },
    { href: "/admin/dashboard", label: "Scrutiny Console", active: pathname === "/admin/dashboard" },
  ];

  return (
    <header
      className={cn(
        "w-full sticky top-0 z-40 border-b border-slate-200/80 dark:border-[#26364C] bg-white/90 dark:bg-[#0D1728]/95 backdrop-blur-md transition-colors",
        className
      )}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand / Title */}
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="h-9 w-9 rounded-lg bg-[#2F68E8] flex items-center justify-center text-white shadow-xs">
              <span className="text-base font-bold">🛡️</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-[#F0F5FF]">
                  FDR Guardian AI
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-teal-50 dark:bg-[#102633] text-teal-700 dark:text-[#23B8C8] border border-teal-200/60 dark:border-[#23B8C8]/30">
                  SIH26265
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#A5B5CA] font-medium hidden sm:block">
                Institutional Security Deposit &amp; Forensic Integrity System
              </p>
            </div>
          </Link>
        </div>

        {/* Center / Navigation Pills */}
        <nav className="hidden md:flex items-center gap-1 bg-slate-100/70 dark:bg-[#0B1423] p-1 rounded-xl border border-slate-200/60 dark:border-[#26364C] text-xs font-medium">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "px-3 py-1.5 rounded-lg transition-colors",
                link.active
                  ? "bg-white dark:bg-[#142136] text-slate-900 dark:text-[#F0F5FF] shadow-xs font-semibold"
                  : "text-slate-600 dark:text-[#A5B5CA] hover:text-slate-900 dark:hover:text-[#F0F5FF] hover:bg-white/50 dark:hover:bg-[#101A2B]"
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Right Action Buttons */}
        <div className="flex items-center gap-2.5">
          <Link
            href="/fdr"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#2F68E8] hover:bg-[#4178F6] shadow-xs transition-colors"
          >
            <span className="h-2 w-2 rounded-full bg-blue-200" />
            <span>Launch Control Room →</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
