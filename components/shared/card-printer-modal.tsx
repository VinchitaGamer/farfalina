"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useAppStore } from "@/store/app-store";
import { Printer, X, CheckCircle2, SlidersHorizontal } from "lucide-react";

interface CardDimensions {
  widthCm: number;
  heightCm: number;
  paddingCm: number;
  fontSizePt: number;
}

const DEFAULT_DIMS: CardDimensions = {
  widthCm: 10.5,
  heightCm: 7.5,
  paddingCm: 0.8,
  fontSizePt: 11,
};

export default function CardPrinterModal() {
  const [mounted, setMounted] = useState(false);
  const { cardPrinterModalOpen, activeCardText, closeCardPrinter } = useAppStore();
  const [printed, setPrinted] = useState(false);
  const [editableText, setEditableText] = useState("");
  const [dims, setDims] = useState<CardDimensions>(DEFAULT_DIMS);
  const [showCalibrator, setShowCalibrator] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = window.localStorage.getItem("farfalina_card_dims");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<CardDimensions>;
        setDims({
          widthCm: Number(parsed.widthCm) > 2 ? Number(parsed.widthCm) : DEFAULT_DIMS.widthCm,
          heightCm: Number(parsed.heightCm) > 2 ? Number(parsed.heightCm) : DEFAULT_DIMS.heightCm,
          paddingCm: Number(parsed.paddingCm) >= 0 ? Number(parsed.paddingCm) : DEFAULT_DIMS.paddingCm,
          fontSizePt: Number(parsed.fontSizePt) >= 6 ? Number(parsed.fontSizePt) : DEFAULT_DIMS.fontSizePt,
        });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (cardPrinterModalOpen && activeCardText) {
      setPrinted(false);
      setEditableText((activeCardText.message || "").trim());
    }
  }, [cardPrinterModalOpen, activeCardText]);

  if (!cardPrinterModalOpen || !activeCardText || !mounted) return null;

  const updateDim = (key: keyof CardDimensions, val: number) => {
    const next = { ...dims, [key]: val };
    setDims(next);
    try {
      window.localStorage.setItem("farfalina_card_dims", JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handlePrint = () => {
    setPrinted(true);
    window.print();
  };

  return createPortal(
    <div id="printable-modal-portal">
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in duration-150 print:p-0 print:bg-white print:static"
        role="dialog"
        aria-modal="true"
      >
        <div className="keep-print-box w-full max-w-lg bg-white rounded-2xl border border-warm-200 shadow-2xl overflow-hidden print:max-w-none print:w-auto print:mx-auto print:border-none print:shadow-none print:rounded-none">
          {/* Modal Header (Hidden in print) */}
          <div className="flex items-center justify-between px-5 py-3.5 bg-warm-50 border-b border-warm-200 print:hidden">
            <div className="flex items-center gap-2 text-terracotta-700">
              <Printer className="h-4 w-4 text-terracotta-600" />
              <h3 className="font-bold text-sm text-warm-900">Impresión Limpia de Dedicatoria</h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCalibrator((prev) => !prev)}
                className="px-2.5 py-1 bg-white border border-warm-200 hover:bg-warm-100 rounded-lg text-[11px] font-bold text-warm-700 inline-flex items-center gap-1"
                title="Ajustar medidas en centímetros de la tarjeta física"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-terracotta-600" />
                <span>Medidas ({dims.widthCm}×{dims.heightCm} cm)</span>
              </button>
              <button
                onClick={closeCardPrinter}
                className="p-1 text-warm-400 hover:text-warm-700 rounded-lg transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Calibrator Controls (Hidden in print) */}
          {showCalibrator && (
            <div className="px-5 py-3 bg-warm-50/70 border-b border-warm-200 grid grid-cols-4 gap-2 text-[11px] print:hidden">
              <div>
                <label className="font-bold text-warm-700 block">Ancho (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  min="4"
                  max="22"
                  value={dims.widthCm}
                  onChange={(e) => updateDim("widthCm", Number(e.target.value) || 10)}
                  className="w-full p-1.5 bg-white border border-warm-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-warm-700 block">Alto (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  min="3"
                  max="22"
                  value={dims.heightCm}
                  onChange={(e) => updateDim("heightCm", Number(e.target.value) || 7)}
                  className="w-full p-1.5 bg-white border border-warm-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-warm-700 block">Margen (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="5"
                  value={dims.paddingCm}
                  onChange={(e) => updateDim("paddingCm", Number(e.target.value) || 0)}
                  className="w-full p-1.5 bg-white border border-warm-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-warm-700 block">Letra (pt)</label>
                <input
                  type="number"
                  step="0.5"
                  min="7"
                  max="24"
                  value={dims.fontSizePt}
                  onChange={(e) => updateDim("fontSizePt", Number(e.target.value) || 11)}
                  className="w-full p-1.5 bg-white border border-warm-200 rounded-lg font-mono font-bold"
                />
              </div>
            </div>
          )}

          {/* Body: Editable text + Clean Physical Card Area */}
          <div className="p-5 space-y-3 print:p-0">
            <div className="space-y-1 print:hidden">
              <label className="text-[11px] font-bold text-warm-700 flex justify-between">
                <span>Texto a imprimir (solo dedicatoria, sin bordes ni encabezados):</span>
                <span className="text-warm-400 font-normal">Para: {activeCardText.recipient}</span>
              </label>
              <textarea
                rows={3}
                value={editableText}
                onChange={(e) => setEditableText(e.target.value)}
                placeholder="Escribe aquí el mensaje de la dedicatoria..."
                className="w-full p-2.5 bg-warm-50 border border-warm-200 rounded-xl text-xs text-warm-900 focus:outline-none focus:border-terracotta-500"
              />
            </div>

            {/* Clean Printable Area — prints ONLY the dedication text inside the calibrated card size */}
            <div className="flex justify-center bg-warm-100/60 p-4 rounded-xl print:bg-white print:p-0 print:rounded-none">
              <div
                id="printable-card-sheet"
                style={
                  {
                    "--card-w": `${dims.widthCm}cm`,
                    "--card-h": `${dims.heightCm}cm`,
                    "--card-pad": `${dims.paddingCm}cm`,
                    "--card-font": `${dims.fontSizePt}pt`,
                    width: "var(--card-w)",
                    minHeight: "var(--card-h)",
                    padding: "var(--card-pad)",
                    fontSize: "var(--card-font)",
                  } as React.CSSProperties
                }
                className="bg-white border border-dashed border-warm-300 shadow-xs flex items-center justify-center text-center print:border-none print:shadow-none"
              >
                <p className="font-serif italic text-black leading-relaxed whitespace-pre-line break-words w-full">
                  {editableText}
                </p>
              </div>
            </div>

            {printed && (
              <div className="flex items-center gap-2 p-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-semibold print:hidden">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Impresión enviada. Las medidas quedan guardadas para las siguientes tarjetas.</span>
              </div>
            )}
          </div>

          {/* Footer (Hidden in print) */}
          <div className="flex items-center justify-between px-5 py-3.5 bg-warm-50 border-t border-warm-200 print:hidden">
            <span className="text-[11px] text-warm-500">Reverso limpio · Sin marcos ni logos</span>
            <div className="flex items-center gap-2">
              <button
                onClick={closeCardPrinter}
                className="px-4 py-2 bg-white border border-warm-300 text-warm-700 hover:bg-warm-100 rounded-xl text-xs font-semibold"
              >
                Cerrar
              </button>
              <button
                onClick={handlePrint}
                disabled={!editableText.trim()}
                className="px-4 py-2 bg-terracotta-500 hover:bg-terracotta-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-warm flex items-center gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{printed ? "Reimprimir" : "Imprimir Dedicatoria"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
