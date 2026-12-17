"use client";

import React, { forwardRef } from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  errorMessage?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  inputSize?: "sm" | "md";
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      helperText,
      errorMessage,
      leftIcon,
      rightIcon,
      inputSize = "md",
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);
    const hasError = Boolean(errorMessage);

    const sizeClasses = {
      sm: "h-8 text-xs px-2.5",
      md: "h-9 text-xs px-3",
    }[inputSize];

    return (
      <div className="w-full space-y-1">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA]"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <span className="absolute left-2.5 text-slate-400 dark:text-[#91A4BE] pointer-events-none flex items-center shrink-0">
              {leftIcon}
            </span>
          )}

          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            className={cn(
              "w-full rounded-lg bg-white dark:bg-[#0B1423] border text-slate-900 dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/70 transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-600 dark:focus-visible:ring-[#538BFF]/40 dark:focus-visible:border-[#538BFF]",
              "disabled:opacity-50 disabled:bg-slate-50 dark:disabled:bg-[#0D1728] disabled:cursor-not-allowed",
              hasError
                ? "border-rose-500 dark:border-[#E87982] focus-visible:ring-rose-500 focus-visible:border-rose-500"
                : "border-slate-300 dark:border-[#26364C] hover:border-slate-400 dark:hover:border-[#3A5272]",
              leftIcon && "pl-8 sm:pl-9",
              rightIcon && "pr-8 sm:pr-9",
              sizeClasses,
              className
            )}
            aria-invalid={hasError ? "true" : undefined}
            aria-describedby={
              hasError
                ? `${inputId}-error`
                : helperText
                ? `${inputId}-helper`
                : undefined
            }
            {...props}
          />

          {rightIcon && (
            <span className="absolute right-2.5 text-slate-400 dark:text-[#91A4BE] flex items-center shrink-0">
              {rightIcon}
            </span>
          )}
        </div>

        {errorMessage && (
          <p
            id={`${inputId}-error`}
            className="text-[11px] text-rose-600 dark:text-[#E87982] font-medium"
          >
            {errorMessage}
          </p>
        )}

        {!errorMessage && helperText && (
          <p
            id={`${inputId}-helper`}
            className="text-[11px] text-slate-500 dark:text-slate-400"
          >
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = "Input";
