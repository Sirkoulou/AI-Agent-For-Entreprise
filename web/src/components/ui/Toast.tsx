"use client";

import React, { useEffect } from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastProps {
  id?: string;
  variant?: ToastVariant;
  message: string;
  duration?: number;
  onClose?: () => void;
  className?: string;
}

export const Toast: React.FC<ToastProps> = ({
  variant = "success",
  message,
  duration = 4000,
  onClose,
  className = "",
}) => {
  useLocale();
  useEffect(() => {
    if (!duration || !onClose) return;
    const timer = setTimeout(() => {
      onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [duration, onClose]);

  // Styles identiques à Modales-Messages.html
  const variantConfig = {
    error: {
      role: "alert",
      styles: "bg-[#FDEFEF] border-[#F3C2C2] text-[#A11D1D]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-4 h-4 flex-none mt-[3px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      ),
    },
    success: {
      role: "status",
      styles: "bg-[#E9F8F0] border-[#A8E2C2] text-[#0B6B3A]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-4 h-4 flex-none mt-[3px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      ),
    },
    warning: {
      role: "alert",
      styles: "bg-[#FFF8E6] border-[#F3D68A] text-[#9A4B00]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-4 h-4 flex-none mt-[3px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      ),
    },
    info: {
      role: "status",
      styles: "bg-[#F3F7FE] border-[#C9DBFA] text-[#0B1536]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-4 h-4 flex-none mt-[3px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#1565E0"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
          <path d="M10 21a2 2 0 0 0 4 0" />
        </svg>
      ),
    },
  };

  const current = variantConfig[variant];

  return (
    <div
      role={current.role}
      className={`fixed top-4 left-4 right-4 z-[60] flex h-auto min-h-0 items-start gap-[12px] box-border p-[14px_20px] rounded-[12px] border text-[14.5px] leading-[1.5] shadow-sm font-sans md:left-auto md:right-4 md:w-auto md:max-w-[420px] ${current.styles} ${className}`.trim()}
    >
      {current.icon}
      <div className="flex-1">{message}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={TEXTS.common.close}
          className="flex-none p-1 -mr-1 -mt-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer border-0 bg-transparent text-inherit"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
};

export default Toast;
