"use client";

import React, { useState, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";

export interface DropdownItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export interface DropdownProps {
  trigger: React.ReactNode;
  items: DropdownItem[];
  align?: "left" | "right";
  className?: string;
}

export function Dropdown({
  trigger,
  items,
  align = "right",
  className,
}: DropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const alignClasses = align === "right" ? "right-0" : "left-0";

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <div onClick={() => setIsOpen((prev) => !prev)} className="cursor-pointer">
        {trigger}
      </div>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          className={cn(
            "absolute z-50 mt-1.5 w-48 rounded-xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] shadow-xl py-1.5 focus:outline-none animate-in fade-in zoom-in-95 duration-100",
            alignClasses,
            className
          )}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (!item.disabled) {
                  item.onClick?.();
                  setIsOpen(false);
                }
              }}
              className={cn(
                "w-full flex items-center justify-between px-3.5 py-2 text-xs font-medium text-left transition-colors duration-100 cursor-pointer",
                item.danger
                  ? "text-rose-600 dark:text-[#E87982] hover:bg-rose-50 dark:hover:bg-[#E87982]/10"
                  : "text-slate-700 dark:text-[#A5B5CA] hover:bg-slate-100 dark:hover:bg-[#142136] dark:hover:text-[#F0F5FF]",
                item.disabled && "opacity-50 cursor-not-allowed"
              )}
            >
              <div className="flex items-center gap-2 truncate">
                {item.icon && <span className="shrink-0">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge && <span className="shrink-0">{item.badge}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
