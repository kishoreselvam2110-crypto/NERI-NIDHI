"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  side?: "right" | "left";
  size?: "sm" | "md" | "lg" | "xl";
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Drawer({
  isOpen,
  onClose,
  title,
  description,
  side = "right",
  size = "md",
  children,
  footer,
  className,
}: DrawerProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl sm:max-w-2xl",
  }[size];

  const sideClasses = {
    right: "right-0 inset-y-0 animate-in slide-in-from-right duration-200 border-l",
    left: "left-0 inset-y-0 animate-in slide-in-from-left duration-200 border-r",
  }[side];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 overflow-hidden bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "fixed w-full bg-white dark:bg-[#101A2B] border-slate-200 dark:border-[#26364C] shadow-2xl flex flex-col h-full",
          sideClasses,
          sizeClasses,
          className
        )}
      >
        <div className="p-5 border-b border-slate-100 dark:border-[#26364C] dark:bg-[#0D1728] flex items-center justify-between gap-4 shrink-0">
          <div>
            {title && (
              <h3 className="text-base font-bold text-slate-900 dark:text-[#F0F5FF]">
                {title}
              </h3>
            )}
            {description && (
              <p className="text-xs text-slate-500 dark:text-[#A5B5CA] mt-0.5">
                {description}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 dark:text-[#91A4BE] hover:text-slate-600 dark:hover:text-[#F0F5FF] rounded-lg hover:bg-slate-100 dark:hover:bg-[#142136] transition-colors cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>

        {footer && (
          <div className="p-4 border-t border-slate-100 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
