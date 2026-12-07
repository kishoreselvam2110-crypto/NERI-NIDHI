"use client";

import React, { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ButtonVariant, ButtonSize } from "./Button";

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  "aria-label": string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  shape?: "rounded" | "circle";
  icon: React.ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      className,
      variant = "ghost",
      size = "md",
      shape = "rounded",
      isLoading = false,
      disabled = false,
      icon,
      "aria-label": ariaLabel,
      type = "button",
      ...props
    },
    ref
  ) => {
    const variantClasses: Record<ButtonVariant, string> = {
      primary:
        "bg-blue-700 hover:bg-blue-800 text-white shadow-xs border border-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500",
      secondary:
        "bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700",
      outline:
        "bg-transparent hover:bg-slate-50 text-slate-700 border border-slate-300 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-800",
      ghost:
        "bg-transparent hover:bg-slate-100 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800",
      danger:
        "bg-rose-600 hover:bg-rose-700 text-white shadow-xs border border-rose-700",
      success:
        "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs border border-emerald-700",
    };

    const sizeClasses: Record<ButtonSize, string> = {
      xs: "w-7 h-7 text-xs",
      sm: "w-8 h-8 text-xs",
      md: "w-9 h-9 text-sm",
      lg: "w-10 h-10 text-base",
    };

    const shapeClasses = shape === "circle" ? "rounded-full" : "rounded-lg";

    const isDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-label={ariaLabel}
        className={cn(
          "inline-flex items-center justify-center transition-colors duration-150 select-none shrink-0",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900",
          "disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed",
          variantClasses[variant],
          sizeClasses[size],
          shapeClasses,
          className
        )}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : (
          icon
        )}
      </button>
    );
  }
);

IconButton.displayName = "IconButton";
