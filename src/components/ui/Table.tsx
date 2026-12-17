"use client";

import React, { forwardRef } from "react";
import { cn } from "@/lib/utils";

export const Table = forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <div className="relative w-full overflow-auto rounded-xl border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#101A2B]">
      <table
        ref={ref}
        className={cn("w-full caption-bottom text-xs text-left border-collapse min-w-[640px]", className)}
        {...props}
      />
    </div>
  )
);
Table.displayName = "Table";

export const TableHeader = forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead
      ref={ref}
      className={cn(
        "bg-slate-50 dark:bg-[#0B1423] border-b border-slate-200 dark:border-[#26364C] text-slate-600 dark:text-[#91A4BE] font-semibold uppercase tracking-wider text-[11px] font-sans",
        className
      )}
      {...props}
    />
  )
);
TableHeader.displayName = "TableHeader";

export const TableBody = forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody
      ref={ref}
      className={cn("divide-y divide-slate-100 dark:divide-[#26364C]/70 font-sans text-slate-900 dark:text-[#F0F5FF]", className)}
      {...props}
    />
  )
);
TableBody.displayName = "TableBody";

export const TableFooter = forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot
      ref={ref}
      className={cn("border-t border-slate-200 dark:border-[#26364C] bg-slate-50/50 dark:bg-[#0B1423]/70 font-medium", className)}
      {...props}
    />
  )
);
TableFooter.displayName = "TableFooter";

export const TableRow = forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        "transition-colors duration-100 hover:bg-slate-50/80 dark:hover:bg-[#142136]/75 motion-reduce:transition-none data-[state=selected]:bg-blue-50/70 dark:data-[state=selected]:bg-[#538BFF]/12",
        className
      )}
      {...props}
    />
  )
);
TableRow.displayName = "TableRow";

export const TableHead = forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <th
      ref={ref}
      className={cn("py-3 px-4 font-semibold text-left align-middle", className)}
      {...props}
    />
  )
);
TableHead.displayName = "TableHead";

export const TableCell = forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td
      ref={ref}
      className={cn("py-3 px-4 align-middle", className)}
      {...props}
    />
  )
);
TableCell.displayName = "TableCell";

export const TableCaption = forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption
      ref={ref}
      className={cn("mt-4 text-xs text-slate-500 dark:text-slate-400", className)}
      {...props}
    />
  )
);
TableCaption.displayName = "TableCaption";
