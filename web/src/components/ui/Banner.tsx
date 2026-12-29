"use client";

import React from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

export type BannerVariant = "warning" | "error" | "info" | "success";

export interface BannerProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BannerVariant;
  onClose?: () => void;
}

export const Banner: React.FC<BannerProps> = ({
  variant = "warning",
  onClose,
  className = "",
  children,
  ...props
}) => {
  useLocale();
  // Styles conformes à Chat-Alerte.html et Modales-Messages.html
  const variantConfig = {
    warning: {
      styles: "bg-[#FFF8E6] border-[#F3D68A] text-[#9A4B00]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-[18px] h-[18px] flex-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      ),
    },
    error: {
      styles: "bg-[#FDEFEF] border-[#F3C2C2] text-[#A11D1D]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-[18px] h-[18px] flex-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      ),
    },
    info: {
      styles: "bg-[#F3F7FE] border-[#C9DBFA] text-[#0B1536]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-[18px] h-[18px] flex-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#1565E0"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
          <path d="M10 21a2 2 0 0 0 4 0" />
        </svg>
      ),
    },
    success: {
      styles: "bg-[#E9F8F0] border-[#A8E2C2] text-[#0B6B3A]",
      icon: (
        <svg
          aria-hidden="true"
          className="w-[18px] h-[18px] flex-none"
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
  };

  const current = variantConfig[variant];

  return (
    <div
      role="alert"
      className={`box-border min-h-[52px] flex items-center gap-[12px] px-[20px] py-[12px] rounded-[12px] border text-[15px] font-sans ${current.styles} ${className}`.trim()}
      {...props}
    >
      {current.icon}
      <div className="flex-1 leading-[1.45]">{children}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={TEXTS.common.close}
          className="flex-none p-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer border-0 bg-transparent text-inherit"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
};

export default Banner;
