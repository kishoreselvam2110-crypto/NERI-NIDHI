"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight, Home } from "lucide-react";
import { cn } from "@/lib/utils";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  isCurrent?: boolean;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  showHome?: boolean;
  className?: string;
}

export function Breadcrumb({
  items,
  showHome = true,
  className,
}: BreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className={cn("flex items-center", className)}>
      <ol className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#91A4BE] flex-wrap">
        {showHome && (
          <li className="inline-flex items-center">
            <Link
              href="/fdr?tab=overview"
              className="hover:text-blue-600 dark:hover:text-[#538BFF] transition-colors p-0.5 rounded"
              aria-label="Home"
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
            </Link>
            <ChevronRight className="w-3 h-3 text-slate-400 dark:text-[#3A5272] mx-1 shrink-0" aria-hidden="true" />
          </li>
        )}

        {items.map((item, index) => {
          const isLast = index === items.length - 1 || item.isCurrent;

          return (
            <li key={item.label} className="inline-flex items-center">
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="hover:text-blue-600 dark:hover:text-[#538BFF] font-medium transition-colors truncate max-w-[200px]"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  className={cn(
                    "truncate max-w-[240px]",
                    isLast && "font-semibold text-slate-900 dark:text-[#F0F5FF]"
                  )}
                  aria-current={isLast ? "page" : undefined}
                >
                  {item.label}
                </span>
              )}

              {!isLast && (
                <ChevronRight className="w-3 h-3 text-slate-400 dark:text-[#3A5272] mx-1 shrink-0" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
