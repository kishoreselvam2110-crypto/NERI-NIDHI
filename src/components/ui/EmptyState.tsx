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
        "w-full py-12 px-6 flex flex-col items-center justify-center text-center bg-white dark:bg-[#0F172A] border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-4",
        className
      )}
    >
      <IconContainer tone={tone} size="xl" className="shadow-xs">
        {icon || <FolderOpen className="w-6 h-6" />}
      </IconContainer>

      <div className="max-w-sm space-y-1">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
          {title}
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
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
