"use client";

import React, { forwardRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onClear?: () => void;
  shortcutHint?: string;
  inputSize?: "sm" | "md";
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      className,
      value: controlledValue,
      defaultValue = "",
      onChange,
      onClear,
      shortcutHint = "/",
      inputSize = "md",
      placeholder = "Search instruments, banks, UTR...",
      ...props
    },
    ref
  ) => {
    const isControlled = controlledValue !== undefined;
    const [internalValue, setInternalValue] = useState(defaultValue);
    const currentValue = isControlled ? controlledValue : internalValue;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      if (!isControlled) {
        setInternalValue(val);
      }
      onChange?.(val);
    };

    const handleClear = () => {
      if (!isControlled) {
        setInternalValue("");
      }
      onChange?.("");
      onClear?.();
    };

    const sizeClasses = {
      sm: "h-8 text-xs pl-8 pr-14",
      md: "h-9 text-xs pl-9 pr-16",
    }[inputSize];

    return (
      <div className="relative w-full flex items-center">
        <span className="absolute left-2.5 text-slate-400 dark:text-[#91A4BE] pointer-events-none flex items-center shrink-0">
          <Search className="w-4 h-4" aria-hidden="true" />
        </span>

        <input
          ref={ref}
          type="text"
          value={currentValue}
          onChange={handleChange}
          onKeyDown={(e) => {
            if (e.key === "Escape" && currentValue) {
              e.preventDefault();
              handleClear();
            }
          }}
          placeholder={placeholder}
          className={cn(
            "w-full rounded-lg bg-slate-50 dark:bg-[#0B1423] border border-slate-200 dark:border-[#26364C] text-slate-900 dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70 transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-600 dark:focus-visible:ring-[#538BFF]/40 dark:focus-visible:border-[#538BFF]",
            "hover:border-slate-300 dark:hover:border-[#3A5272]",
            sizeClasses,
            className
          )}
          {...props}
        />

        <div className="absolute right-2 flex items-center gap-1">
          {currentValue ? (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-slate-600 dark:text-[#91A4BE] dark:hover:text-[#F0F5FF] rounded transition-colors cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : shortcutHint ? (
            <kbd className="hidden sm:inline-flex items-center justify-center h-5 px-1.5 text-[10px] font-mono text-slate-500 dark:text-[#91A4BE] bg-white dark:bg-[#142136] border border-slate-200 dark:border-[#26364C] rounded select-none">
              {shortcutHint}
            </kbd>
          ) : null}
        </div>
      </div>
    );
  }
);

SearchInput.displayName = "SearchInput";
