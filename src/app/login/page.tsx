"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        setErrorMessage(
          payload.message ||
            payload.error ||
            "Authentication failed. Verify your institutional or officer credentials."
        );
        setIsSubmitting(false);
        return;
      }

      router.push("/fdr");
      router.refresh();
    } catch {
      setErrorMessage("Unable to reach the authentication service. Retry shortly.");
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F4F7FB] dark:bg-[#080E1B] text-[#0F172A] dark:text-[#F0F5FF] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#26364C] bg-white dark:bg-[#101A2B] p-7 shadow-2xl space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-md bg-blue-50 dark:bg-[#538BFF]/12 border border-blue-200 dark:border-[#538BFF]/30 px-2.5 py-1 text-[11px] font-sans font-semibold text-blue-700 dark:text-[#8FB4FF] tracking-wide">
            <span>FDR Guardian AI</span>
            <span className="text-[#23B8C8]">·</span>
            <span className="font-mono">SIH26265</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F0F5FF]">
            Regulatory &amp; Institutional Sign In
          </h1>
          <p className="text-xs text-slate-600 dark:text-[#A5B5CA] leading-relaxed">
            Authenticate with a verified server-issued account to access the FDR Command Center.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-[#E87982]/40 bg-rose-50 dark:bg-[#E87982]/12 px-3.5 py-2.5 text-xs text-rose-800 dark:text-[#F29199] font-medium"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA]"
            >
              Institutional / Officer Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@regulatory.local"
              className="w-full rounded-xl border border-slate-300 dark:border-[#26364C] bg-slate-50 dark:bg-[#0B1423] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/60 focus:border-[#538BFF] focus:outline-none focus:ring-2 focus:ring-[#538BFF]/30"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-700 dark:text-[#A5B5CA]"
            >
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-[#26364C] bg-slate-50 dark:bg-[#0B1423] px-3.5 py-2.5 text-sm text-slate-900 dark:text-[#F0F5FF] placeholder:text-slate-400 dark:placeholder:text-[#91A4BE]/60 focus:border-[#538BFF] focus:outline-none focus:ring-2 focus:ring-[#538BFF]/30"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-blue-700 dark:bg-[#2F68E8] hover:bg-blue-800 dark:hover:bg-[#4178F6] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white dark:text-[#F0F5FF] border border-transparent dark:border-[#538BFF]/40 transition-colors cursor-pointer"
          >
            {isSubmitting ? "Signing In..." : "Sign In"}
          </button>
        </form>

        <div className="pt-3 border-t border-slate-200 dark:border-[#26364C] flex items-center justify-between text-[11px] text-slate-500 dark:text-[#91A4BE]">
          <Link href="/fdr" className="hover:text-slate-900 dark:hover:text-[#F0F5FF] underline underline-offset-2">
            Return to /fdr status view
          </Link>
          <span className="font-mono text-[10px]">HttpOnly Session Guard</span>
        </div>
      </div>
    </main>
  );
}
