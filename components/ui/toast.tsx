"use client";

import React from "react";
import { useToastStore, toast } from "@/store/toast-store";
import { CheckCircle2, AlertCircle, X, Info } from "lucide-react";

export { toast };

export function ToastContainer() {
  const { toasts, removeToast } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] sm:top-4 right-3 sm:right-5 z-[110] print:hidden flex flex-col gap-1.5 max-w-xs w-auto pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto px-3 py-2 rounded-xl shadow-lg border flex items-center justify-between gap-2.5 animate-in slide-in-from-top-2 fade-in duration-150 ${
            t.type === "success"
              ? "bg-emerald-950/95 text-emerald-50 border-emerald-700/80"
              : t.type === "error"
              ? "bg-rose-950/95 text-rose-50 border-rose-700/80"
              : "bg-warm-950/95 text-warm-50 border-warm-700/80"
          }`}
        >
          <div className="flex items-center gap-2">
            {t.type === "success" && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
            {t.type === "error" && <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />}
            {t.type === "info" && <Info className="h-4 w-4 text-warm-400 shrink-0" />}
            <span className="text-[11px] font-semibold leading-snug">{t.message}</span>
          </div>
          <button
            onClick={() => removeToast(t.id)}
            className="p-1 flex items-center justify-center hover:bg-white/10 rounded-md transition-colors text-white/60 hover:text-white active:scale-95 touch-manipulation shrink-0"
            aria-label="Cerrar notificación"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
