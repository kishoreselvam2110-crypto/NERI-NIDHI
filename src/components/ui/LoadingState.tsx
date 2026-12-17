import React from "react";

export function LoadingState({
  message = "Loading regulatory data...",
  subtext = "Syncing ledger with core banking nodes",
}: {
  message?: string;
  subtext?: string;
}) {
  return (
    <div className="w-full min-h-[280px] flex flex-col items-center justify-center p-8 text-center space-y-4 rounded-xl bg-transparent">
      <div className="relative">
        <div className="w-10 h-10 rounded-full border-3 border-slate-200 dark:border-[#26364C] border-t-teal-600 dark:border-t-[#23B8C8] animate-spin" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-800 dark:text-[#F0F5FF]">{message}</p>
        <p className="text-xs text-slate-500 dark:text-[#91A4BE] mt-0.5">{subtext}</p>
      </div>
    </div>
  );
}
