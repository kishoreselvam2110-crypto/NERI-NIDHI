import React from "react";

export interface Column<T> {
  key: string;
  header: string;
  render?: (item: T) => React.ReactNode;
  align?: "left" | "center" | "right";
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (item: T) => string;
  emptyMessage?: string;
  isLoading?: boolean;
  onRowClick?: (item: T) => void;
  selectedId?: string | null;
  tableAriaLabel?: string;
  stickyHeader?: boolean;
  className?: string;
}

export function DataTable<T>({
  columns,
  data,
  keyExtractor,
  emptyMessage = "No records found matching regulatory query.",
  isLoading = false,
  onRowClick,
  selectedId,
  tableAriaLabel = "Regulatory Ledger Table",
  stickyHeader = true,
  className = "",
}: DataTableProps<T>) {
  if (isLoading) {
    return (
      <div className="w-full p-8 text-center bg-white dark:bg-[#101A2B] border border-[#E5E7EB] dark:border-[#26364C] rounded-xl space-y-3">
        <span className="inline-block h-6 w-6 rounded-full border-2 border-[#3758F9] dark:border-[#538BFF] border-t-transparent animate-spin" />
        <p className="text-xs font-semibold text-[#6B7280] dark:text-[#A5B5CA]">Retrieving ledger records...</p>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="w-full py-12 px-6 text-center bg-slate-50/70 dark:bg-[#0B1423] border border-dashed border-slate-200 dark:border-[#26364C] rounded-xl space-y-1.5">
        <p className="text-sm font-semibold text-slate-700 dark:text-[#F0F5FF]">No ledger instruments match this view</p>
        <p className="text-xs text-[#6B7280] dark:text-[#91A4BE] font-sans">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div
      className={`w-full overflow-x-auto rounded-xl border border-[#E5E7EB] dark:border-[#26364C] bg-white dark:bg-[#101A2B] ${className}`}
    >
      <table
        aria-label={tableAriaLabel}
        className="w-full text-left text-xs border-collapse min-w-[640px]"
      >
        <thead>
          <tr
            className={`bg-[#F8FAFC] dark:bg-[#0B1423] border-b border-[#E5E7EB] dark:border-[#26364C] text-[#475569] dark:text-[#91A4BE] font-semibold uppercase tracking-wider text-[11px] font-sans ${
              stickyHeader ? "sticky top-0 z-10 backdrop-blur-xs" : ""
            }`}
          >
            {columns.map((col) => (
              <th
                key={col.key}
                className={`py-3 px-4 ${
                  col.align === "right"
                    ? "text-right"
                    : col.align === "center"
                    ? "text-center"
                    : "text-left"
                } ${col.className || ""}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F3F4F6] dark:divide-[#26364C]/70 font-sans text-[#111827] dark:text-[#F0F5FF]">
          {data.map((item) => {
            const id = keyExtractor(item);
            const isSelected = selectedId === id;

            return (
              <tr
                key={id}
                onClick={() => onRowClick?.(item)}
                className={`transition-colors duration-150 motion-reduce:transition-none ${
                  isSelected
                    ? "bg-blue-50/70 dark:bg-[#538BFF]/14 ring-1 ring-inset ring-[#3758F9] dark:ring-[#538BFF]"
                    : onRowClick
                    ? "cursor-pointer hover:bg-blue-50/40 dark:hover:bg-[#142136]"
                    : "hover:bg-gray-50/60 dark:hover:bg-[#142136]/70"
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-3 px-4 ${
                      col.align === "right"
                        ? "text-right tabular-nums font-sans"
                        : col.align === "center"
                        ? "text-center"
                        : "text-left"
                    } ${col.className || ""}`}
                  >
                    {col.render
                      ? col.render(item)
                      : ((item as Record<string, unknown>)[col.key] as React.ReactNode) ?? "-"}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
