"use client";

import React, { useEffect, useCallback } from "react";
import Button from "./Button";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  children?: React.ReactNode;
  isLoading?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  confirmLabel,
  cancelLabel = TEXTS.common.cancel,
  onConfirm,
  children,
  isLoading = false,
}) => {
  useLocale();
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, handleKeyDown]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 p-0 md:p-4"
      onClick={onClose}
      aria-modal="true"
      role="dialog"
      aria-label={title}
    >
      {/* 
        Responsive : 
        Desktop = carte centrée 16px radius, border #DDE3EE, padding 24px 25px 22px
        Mobile (<768px) = bottom sheet, 20px radius haut, border-t #DDE3EE, padding 26px 24px 28px 
      */}
      <div
        className="w-full md:max-w-[440px] bg-white box-border rounded-t-[20px] md:rounded-[16px] border-t md:border border-[#DDE3EE] p-[26px_24px_28px] md:p-[24px_25px_22px] shadow-2xl md:shadow-lg transition-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="m-0 mb-[12px] md:mb-[12px] text-[16px] md:text-[15.5px] font-bold text-[#0B1536]">
          {title}
        </h3>

        {description && (
          <p className="m-0 mb-[16px] md:mb-[14px] text-[15px] md:text-[14.5px] leading-[1.5] text-[#566079]">
            {description}
          </p>
        )}

        {children && <div className="mb-[16px]">{children}</div>}

        <div className="flex flex-row gap-[10px] md:gap-[9px] md:justify-end">
          <Button
            variant="outline"
            size="md"
            className="flex-1 md:flex-initial h-[48px] md:h-[38px] text-[15px] md:text-[14.5px]"
            onClick={onClose}
            disabled={isLoading}
          >
            {cancelLabel}
          </Button>

          {confirmLabel && onConfirm && (
            <Button
              variant="primary"
              size="md"
              className="flex-1 md:flex-initial h-[48px] md:h-[38px] text-[15px] md:text-[14.5px]"
              onClick={onConfirm}
              disabled={isLoading}
            >
              {isLoading ? TEXTS.common.loading : confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default Modal;
