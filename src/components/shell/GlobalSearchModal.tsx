"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { NAV_ITEMS, type NavItem } from "@/lib/navigation";
import {
  Search,
  DynamicIcon,
  X,
  ArrowRight,
  Layers,
  Filter,
  ShieldCheck,
  Sun,
  Moon,
} from "@/components/ui/icons";
import { cn } from "@/lib/utils";

export interface CommandPaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  category: "Navigation" | "Quick Filter" | "System Action";
  href?: string;
  action?: () => void;
  shortcut?: string;
  iconName?: string;
  badge?: string;
  badgeVariant?: "brand" | "amber" | "rose" | "neutral" | "emerald";
}

export interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  customItems?: CommandPaletteItem[];
  onToggleTheme?: () => void;
  onOpenRoleModal?: () => void;
}

const QUICK_FILTER_COMMANDS: CommandPaletteItem[] = [
  {
    id: "cmd-filter-action",
    title: "Filter: Action Required",
    subtitle: "Show instruments with pending liens, open discrepancies, or overdue renewals",
    category: "Quick Filter",
    href: "/fdr?tab=overview&filter=ACTION_REQUIRED",
    badge: "Attention",
    badgeVariant: "amber",
  },
  {
    id: "cmd-filter-duesoon",
    title: "Filter: Maturing Soon (<60D)",
    subtitle: "Show instruments approaching mandatory extension horizon",
    category: "Quick Filter",
    href: "/fdr?tab=overview&filter=MATURING_SOON",
    badge: "Maturity",
    badgeVariant: "amber",
  },
  {
    id: "cmd-filter-blocked",
    title: "Filter: Blocked Deposits",
    subtitle: "Show instruments with open discrepancies or missing bank liens",
    category: "Quick Filter",
    href: "/fdr?tab=overview&filter=BLOCKED",
    badge: "Critical",
    badgeVariant: "rose",
  },
  {
    id: "cmd-filter-verified",
    title: "Filter: Active & Verified",
    subtitle: "Show verified instruments with confirmed bank lien markers",
    category: "Quick Filter",
    href: "/fdr?tab=overview&filter=VERIFIED",
    badge: "Verified",
    badgeVariant: "emerald",
  },
];

export function GlobalSearchModal({
  isOpen,
  onClose,
  customItems = [],
  onToggleTheme,
  onOpenRoleModal,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  // Convert central NAV_ITEMS to CommandPaletteItem records
  const navCommands = useMemo<CommandPaletteItem[]>(() => {
    return [
      ...NAV_ITEMS.map((item) => ({
        id: `cmd-nav-${item.id}`,
        title: item.name,
        subtitle: item.description,
        category: "Navigation" as const,
        href: item.href,
        shortcut: item.shortcut,
        iconName: item.iconName,
        badge: item.badge,
        badgeVariant: item.badgeVariant,
      })),
      {
        id: "cmd-nav-document-vault",
        title: "Document Vault",
        subtitle: "Encrypted FDR document repository, SHA-256 verification, and 10-stage pipeline logs",
        category: "Navigation" as const,
        href: "/fdr?tab=documents",
        iconName: "file-text",
        badge: "Vault",
        badgeVariant: "brand" as const,
      },
    ];
  }, []);

  // System utility action commands
  const systemCommands = useMemo<CommandPaletteItem[]>(() => {
    const list: CommandPaletteItem[] = [];
    if (onToggleTheme) {
      list.push({
        id: "cmd-sys-theme",
        title: "Toggle Light / Dark Mode",
        subtitle: "Switch dashboard appearance theme",
        category: "System Action",
        action: onToggleTheme,
      });
    }
    if (onOpenRoleModal) {
      list.push({
        id: "cmd-sys-role",
        title: "Switch Scrutiny Officer Persona",
        subtitle: "Change role permissions view (Regional Director, Verifier, Auditor)",
        category: "System Action",
        action: onOpenRoleModal,
      });
    }
    return list;
  }, [onToggleTheme, onOpenRoleModal]);

  const allItems = useMemo(() => {
    return [...navCommands, ...QUICK_FILTER_COMMANDS, ...systemCommands, ...customItems];
  }, [navCommands, systemCommands, customItems]);

  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems.slice(0, 14);
    const q = query.toLowerCase().trim();
    return allItems
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
          item.category.toLowerCase().includes(q) ||
          (item.shortcut && item.shortcut.toLowerCase() === q)
      )
      .slice(0, 12);
  }, [allItems, query]);

  // Reset selected index when query results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Capture previous active element and restore focus on close
  useEffect(() => {
    if (isOpen) {
      previousActiveElementRef.current = document.activeElement as HTMLElement | null;
      document.body.style.overflow = "hidden";
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      document.body.style.overflow = "";
      setQuery("");
      if (previousActiveElementRef.current) {
        previousActiveElementRef.current.focus();
      }
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // Keyboard navigation inside modal
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1 < filteredItems.length ? prev + 1 : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : filteredItems.length - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filteredItems[selectedIndex]) {
          handleExecute(filteredItems[selectedIndex]);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, filteredItems, selectedIndex, onClose]);

  const handleExecute = (item: CommandPaletteItem) => {
    onClose();
    if (item.action) {
      item.action();
    } else if (item.href) {
      router.push(item.href);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Navigation & Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-100 motion-reduce:animate-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#101A2B] border border-slate-200 dark:border-[#26364C] rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-100 motion-reduce:animate-none flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Command Search Input Box */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] shrink-0">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#91A4BE] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-activedescendant={
              filteredItems[selectedIndex] ? `cmd-item-${filteredItems[selectedIndex].id}` : undefined
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a route or command (e.g., 'Forensic', 'Maturity', 'Register', 'Filter')..."
            className="w-full bg-transparent text-sm text-slate-900 dark:text-[#F0F5FF] placeholder-slate-400 dark:placeholder-[#91A4BE]/70 outline-none font-sans"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-slate-400 dark:text-[#91A4BE] border border-slate-300 dark:border-[#26364C] rounded bg-white dark:bg-[#142136] select-none">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div
          id="command-palette-results"
          role="listbox"
          className="max-h-[60vh] overflow-y-auto p-2 space-y-1 text-xs"
        >
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-slate-500 dark:text-[#A5B5CA] text-xs font-sans space-y-2">
              <p>No navigation destination or command matches &ldquo;{query}&rdquo;.</p>
              <p className="text-[11px] text-slate-400 dark:text-[#91A4BE]">
                Try searching for &ldquo;Command Center&rdquo;, &ldquo;Workbench&rdquo;, or &ldquo;Maturity&rdquo;.
              </p>
            </div>
          ) : (
            filteredItems.map((item, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={item.id}
                  id={`cmd-item-${item.id}`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleExecute(item)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={cn(
                    "w-full text-left px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer select-none",
                    isSelected
                      ? "bg-blue-50 dark:bg-[#538BFF]/14 ring-1 ring-inset ring-blue-500/40 dark:ring-[#538BFF]/45"
                      : "hover:bg-slate-50 dark:hover:bg-[#142136]"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={cn(
                        "p-1.5 rounded-lg shrink-0",
                        isSelected
                          ? "bg-blue-700 dark:bg-[#538BFF] text-white dark:text-[#080E1B]"
                          : "bg-slate-100 dark:bg-[#142136] text-slate-600 dark:text-[#A5B5CA]"
                      )}
                    >
                      {item.iconName ? (
                        <DynamicIcon name={item.iconName} size={16} />
                      ) : item.category === "Quick Filter" ? (
                        <Filter className="w-4 h-4" />
                      ) : (
                        <Layers className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-[#F0F5FF] truncate">
                          {item.title}
                        </span>
                        {item.badge && (
                          <span
                            className={cn(
                              "text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded-md",
                              item.badgeVariant === "amber"
                                ? "bg-amber-100 text-amber-800 dark:bg-[#E8B45A]/14 dark:text-[#F0C473]"
                                : item.badgeVariant === "rose"
                                ? "bg-rose-100 text-rose-800 dark:bg-[#E87982]/14 dark:text-[#F29199]"
                                : item.badgeVariant === "emerald"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-[#36C995]/14 dark:text-[#4ADBA6]"
                                : "bg-blue-100 text-blue-800 dark:bg-[#538BFF]/14 dark:text-[#8FB4FF]"
                            )}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <p className="text-[11px] text-slate-500 dark:text-[#91A4BE] truncate mt-0.5">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.shortcut && (
                      <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded border bg-slate-50 dark:bg-[#142136] text-slate-400 dark:text-[#91A4BE] border-slate-200 dark:border-[#26364C]">
                        {item.shortcut}
                      </kbd>
                    )}
                    <span className="text-[10px] text-slate-400 dark:text-[#91A4BE] font-sans flex items-center gap-1">
                      <span>{item.category}</span>
                      <ArrowRight className="w-3 h-3 text-slate-400 dark:text-[#91A4BE]" />
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts hint */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423] flex items-center justify-between text-[11px] text-slate-500 dark:text-[#91A4BE] font-sans shrink-0">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
          </div>
          <span>Esc to Close</span>
        </div>
      </div>
    </div>
  );
}

// Backward compatibility alias
export const CommandPalette = GlobalSearchModal;
