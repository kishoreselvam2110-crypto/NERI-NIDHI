"use client";

import React, { forwardRef } from "react";
import { cn } from "@/lib/utils";

export type CardVariant = "default" | "elevated" | "subtle" | "interactive";
export type CardPadding = "none" | "sm" | "md" | "lg";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  (
    {
      className,
      variant = "default",
      padding = "none",
      children,
      ...props
    },
    ref
  ) => {
    const variantClasses: Record<CardVariant, string> = {
      default:
        "bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xs",
      elevated:
        "bg-white dark:bg-[#0F172A] border border-slate-300 dark:border-slate-700/80 shadow-md",
      subtle:
        "bg-slate-50 dark:bg-[#131D31] border border-slate-200/80 dark:border-slate-800/80",
      interactive:
        "bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xs hover:border-blue-500/60 dark:hover:border-blue-400/60 hover:shadow-md cursor-pointer transition-all duration-150",
    };

    const paddingClasses: Record<CardPadding, string> = {
      none: "",
      sm: "p-3 sm:p-4",
      md: "p-4 sm:p-5",
      lg: "p-6 sm:p-7",
    };

    return (
      <div
        ref={ref}
        className={cn(
          "rounded-xl text-slate-900 dark:text-slate-100 transition-colors duration-150",
          variantClasses[variant],
          paddingClasses[padding],
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
Card.displayName = "Card";

export function CardHeader({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-4",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2",
        className
      )}
      {...props}
    >
      {children}
    </h3>
  );
}

export function CardDescription({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        "text-xs text-slate-500 dark:text-slate-400 mt-0.5",
        className
      )}
      {...props}
    >
      {children}
    </p>
  );
}

export function CardContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("p-4 sm:p-5", className)} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "p-3 sm:p-4 bg-slate-50/50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
