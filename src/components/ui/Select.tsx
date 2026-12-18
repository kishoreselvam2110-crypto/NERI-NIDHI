"use client";

import React, { forwardRef } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  errorMessage?: string;
  options: SelectOption[];
  selectSize?: "sm" | "md";
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      label,
      helperText,
      errorMessage,
      options,
      selectSize = "md",
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);
    const hasError = Boolean(errorMessage);

    const sizeClasses = {
      sm: "h-8 text-xs pl-2.5 pr-8",
      md: "h-9 text-xs pl-3 pr-8",
    }[selectSize];

    return (
      <div className="w-full space-y-1">
        {label && (
          <label
            htmlFor={selectId}
            className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA]"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          <select
            ref={ref}
            id={selectId}
            disabled={disabled}
            className={cn(
              "w-full appearance-none [-webkit-appearance:none] [-moz-appearance:none] bg-none rounded-lg bg-white dark:bg-[#0B1423] border text-slate-900 dark:text-[#F0F5FF] transition-colors duration-150 cursor-pointer",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-600 dark:focus-visible:ring-[#538BFF]/40 dark:focus-visible:border-[#538BFF]",
              "disabled:opacity-50 disabled:bg-slate-50 dark:disabled:bg-[#0D1728] disabled:cursor-not-allowed",
              hasError
                ? "border-rose-500 dark:border-[#E87982] focus-visible:ring-rose-500"
                : "border-slate-300 dark:border-[#26364C] hover:border-slate-400 dark:hover:border-[#3A5272]",
              sizeClasses,
              className
            )}
            aria-invalid={hasError ? "true" : undefined}
            {...props}
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled} className="dark:bg-[#101A2B] dark:text-[#F0F5FF]">
                {opt.label}
              </option>
            ))}
          </select>

          <span className="absolute right-2.5 text-slate-400 dark:text-[#91A4BE] pointer-events-none flex items-center shrink-0">
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </span>
        </div>

        {errorMessage && (
          <p className="text-[11px] text-rose-600 dark:text-[#E87982] font-medium">
            {errorMessage}
          </p>
        )}

        {!errorMessage && helperText && (
          <p className="text-[11px] text-slate-500 dark:text-[#91A4BE]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = "Select";
