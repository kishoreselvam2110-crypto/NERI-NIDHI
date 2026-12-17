"use client";

import React from "react";
import { FolderOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconContainer, type IconContainerTone } from "./icons";
import { Button } from "./Button";

export interface EmptyStateProps {
  title?: string;
  description?: string;
  icon?: React.ReactNode;
  tone?: IconContainerTone;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  title = "No Records Found",
  description = "No instruments match the selected filter criteria or regulatory query.",
  icon,
  tone = "slate",
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "w-full py-12 px-6 flex flex-col items-center justify-center text-center bg-slate-50/70 dark:bg-[#0B1423] border border-dashed border-slate-200 dark:border-[#26364C] rounded-xl space-y-4",
        className
      )}
    >
      <IconContainer tone={tone} size="xl">
        {icon || <FolderOpen className="w-6 h-6" />}
      </IconContainer>

      <div className="max-w-sm space-y-1">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-[#F0F5FF]">
          {title}
        </h4>
        <p className="text-xs text-slate-500 dark:text-[#A5B5CA] leading-relaxed">
          {description}
        </p>
      </div>

      {actionLabel && onAction && (
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
