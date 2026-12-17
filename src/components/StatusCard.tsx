import React from "react";
import { cn } from "@/lib/utils";

interface StatusCardProps {
  label: string;
  status: string;
  description: string;
  className?: string;
}

export function StatusCard({ label, status, description, className }: StatusCardProps) {
  return (
    <div className={cn("p-5 rounded-xl border border-zinc-200 dark:border-[#26364C] bg-white/80 dark:bg-[#101A2B] shadow-xs", className)}>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-500 dark:text-[#91A4BE]">{label}</h3>
        <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-[#142136] text-zinc-700 dark:text-[#A5B5CA] font-mono border border-transparent dark:border-[#26364C]">
          {status}
        </span>
      </div>
      <p className="text-sm text-zinc-600 dark:text-[#A5B5CA]">{description}</p>
    </div>
  );
}
