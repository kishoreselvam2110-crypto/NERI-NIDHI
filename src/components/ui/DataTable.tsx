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
      <div className="w-full p-8 text-center bg-white border border-[#E5E7EB] rounded-xl space-y-3 shadow-xs">
        <span className="inline-block h-6 w-6 rounded-full border-2 border-[#3758F9] border-t-transparent animate-spin" />
        <p className="text-xs font-semibold text-[#6B7280]">Retrieving ledger records...</p>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="w-full py-12 px-4 text-center bg-white border border-dashed border-[#E5E7EB] rounded-xl">
        <p className="text-xs text-[#6B7280] font-mono">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div
      className={`w-full overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white shadow-xs ${className}`}
    >
      <table
        aria-label={tableAriaLabel}
        className="w-full text-left text-xs border-collapse min-w-[640px]"
      >
        <thead>
          <tr
            className={`bg-[#F8FAFC] border-b border-[#E5E7EB] text-[#475569] font-semibold uppercase tracking-wider text-[11px] font-mono ${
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
        <tbody className="divide-y divide-[#F3F4F6] font-mono text-[#111827]">
          {data.map((item) => {
            const id = keyExtractor(item);
            const isSelected = selectedId === id;

            return (
              <tr
                key={id}
                onClick={() => onRowClick?.(item)}
                className={`transition-colors duration-150 motion-reduce:transition-none ${
                  isSelected
                    ? "bg-blue-50/70 ring-1 ring-inset ring-[#3758F9]"
                    : onRowClick
                    ? "cursor-pointer hover:bg-blue-50/40"
                    : "hover:bg-gray-50/60"
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-3 px-4 ${
                      col.align === "right"
                        ? "text-right tabular-nums font-mono"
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
