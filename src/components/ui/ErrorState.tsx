"use client";

import React from "react";
import { AlertCircle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { IconContainer } from "./icons";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  code?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Regulatory Service Unreachable",
  message = "Failed to synchronize ledger records. Check gateway network status or credential access.",
  code,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "w-full min-h-[280px] flex flex-col items-center justify-center p-8 text-center space-y-4 bg-white dark:bg-[#101A2B] border border-rose-100 dark:border-[#E87982]/30 rounded-xl",
        className
      )}
    >
      <IconContainer tone="rose" size="xl" className="shadow-xs">
        <AlertCircle className="w-6 h-6 text-rose-600 dark:text-[#E87982]" aria-hidden="true" />
      </IconContainer>

      <div className="max-w-md space-y-1">
        <h4 className="text-base font-bold text-slate-900 dark:text-[#F0F5FF]">
          {title}
        </h4>
        <p className="text-xs text-slate-600 dark:text-[#A5B5CA] leading-relaxed">
          {message}
        </p>
        {code && (
          <code className="inline-block mt-2 font-mono text-[10px] bg-slate-100 dark:bg-[#0B1423] px-2.5 py-0.5 rounded-md text-slate-600 dark:text-[#91A4BE] border border-slate-200 dark:border-[#26364C]">
            ERR_CODE: {code}
          </code>
        )}
      </div>

      {onRetry && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onRetry}
          leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
        >
          Retry Connection
        </Button>
      )}
    </div>
  );
}
