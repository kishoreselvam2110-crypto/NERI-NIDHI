"use client";

import React, { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger"
  | "success";

export type ButtonSize = "xs" | "sm" | "md" | "lg";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      disabled = false,
      leftIcon,
      rightIcon,
      children,
      type = "button",
      ...props
    },
    ref
  ) => {
    const variantClasses: Record<ButtonVariant, string> = {
      primary:
        "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white shadow-xs border border-blue-800 dark:bg-[#2F68E8] dark:hover:bg-[#4178F6] dark:active:bg-[#2457CC] dark:text-[#F0F5FF] dark:border-[#538BFF]/50 focus-visible:ring-[#538BFF]",
      secondary:
        "bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-800 border border-slate-200 dark:bg-[#142136] dark:hover:bg-[#1B2B45] dark:text-[#F0F5FF] dark:border-[#26364C] focus-visible:ring-[#538BFF]",
      outline:
        "bg-transparent hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-300 dark:bg-[#0B1423]/60 dark:text-[#A5B5CA] dark:border-[#26364C] dark:hover:bg-[#142136] dark:hover:text-[#F0F5FF] focus-visible:ring-[#538BFF]",
      ghost:
        "bg-transparent hover:bg-slate-100 active:bg-slate-200 text-slate-700 dark:text-[#A5B5CA] dark:hover:bg-[#142136] dark:hover:text-[#F0F5FF] focus-visible:ring-[#538BFF]",
      danger:
        "bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-xs border border-rose-700 dark:bg-[#C94853] dark:hover:bg-[#D95964] dark:text-[#F0F5FF] dark:border-[#E87982]/50 focus-visible:ring-[#E87982]",
      success:
        "bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white shadow-xs border border-emerald-700 dark:bg-[#1E9B70] dark:hover:bg-[#27B282] dark:text-[#F0F5FF] dark:border-[#36C995]/50 focus-visible:ring-[#36C995]",
    };

    const sizeClasses: Record<ButtonSize, string> = {
      xs: "h-7 px-2.5 text-[11px] rounded-md gap-1.5",
      sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
      md: "h-9 px-4 text-xs font-semibold rounded-lg gap-2",
      lg: "h-10 px-5 text-sm font-semibold rounded-xl gap-2.5",
    };

    const isDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={cn(
          "inline-flex items-center justify-center font-medium transition-colors duration-150 select-none cursor-pointer",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#080E1B]",
          "disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed",
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {isLoading && (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        )}
        {!isLoading && leftIcon && <span className="shrink-0">{leftIcon}</span>}
        {children && <span>{children}</span>}
        {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = "Button";
