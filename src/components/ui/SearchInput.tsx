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
        <span className="absolute left-2.5 text-slate-400 dark:text-slate-500 pointer-events-none flex items-center shrink-0">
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
            "w-full rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-600 dark:focus-visible:ring-blue-400 dark:bg-slate-900",
            "hover:border-slate-300 dark:hover:border-slate-700",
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
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded transition-colors"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : shortcutHint ? (
            <kbd className="hidden sm:inline-flex items-center justify-center h-5 px-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded shadow-2xs select-none">
              {shortcutHint}
            </kbd>
          ) : null}
        </div>
      </div>
    );
  }
);

SearchInput.displayName = "SearchInput";
