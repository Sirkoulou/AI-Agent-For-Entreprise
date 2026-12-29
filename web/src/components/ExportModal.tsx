"use client";

import React, { useState } from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Modal, Toast } from "@/components/ui";

export interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (format: "PDF" | "Excel") => void | Promise<void>;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  onExport,
}) => {
  useLocale();
  const [format, setFormat] = useState<"PDF" | "Excel">("PDF");
  const [isExporting, setIsExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);

  const handleExport = async () => {
    setIsExporting(true);
    setExportFailed(false);
    try {
      await onExport(format);
      onClose();
    } catch {
      setExportFailed(true);
    } finally {
      setIsExporting(false);
    }
  };

  const handleClose = () => {
    setExportFailed(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <>
      {exportFailed && (
        <Toast
          variant="error"
          message={TEXTS.toasts.exportFailed}
          onClose={() => setExportFailed(false)}
        />
      )}
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title={TEXTS.modals.exportReport.title}
        description={TEXTS.modals.exportReport.description}
        confirmLabel={TEXTS.modals.exportReport.confirm}
        onConfirm={handleExport}
        isLoading={isExporting}
      >
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-[12px]">
          <legend className="sr-only">{TEXTS.modals.exportReport.legend}</legend>
          <label className="flex items-center gap-[12px] text-[14.5px] text-[#0B1536] cursor-pointer">
            <input
              type="radio"
              name="export-format"
              value="PDF"
              checked={format === "PDF"}
              onChange={() => setFormat("PDF")}
              className="w-[18px] h-[18px] m-0 accent-[#1565E0] cursor-pointer"
            />
            {TEXTS.modals.exportReport.pdf}
          </label>
          <label className="flex items-center gap-[12px] text-[14.5px] text-[#0B1536] cursor-pointer">
            <input
              type="radio"
              name="export-format"
              value="Excel"
              checked={format === "Excel"}
              onChange={() => setFormat("Excel")}
              className="w-[18px] h-[18px] m-0 accent-[#1565E0] cursor-pointer"
            />
            {TEXTS.modals.exportReport.excel}
          </label>
        </fieldset>
      </Modal>
    </>
  );
};

export default ExportModal;
