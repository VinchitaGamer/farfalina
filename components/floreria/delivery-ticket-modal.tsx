"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Printer, X, Copy, Check } from "lucide-react";
import { formatCurrency, formatDateBolivia } from "@/lib/utils";
import { buildDeliveryWhatsAppMessage } from "@/lib/delivery-whatsapp";
import { toast } from "@/components/ui/toast";

export interface DeliveryThermalOrder {
  orderNumber?: string;
  clientName: string;
  clientPhone?: string | null;
  recipientName: string;
  recipientPhone?: string | null;
  address: string;
  zone?: string | null;
  mapsUrl?: string | null;
  deliveryDate: string | Date;
  deliveryTime: string;
  arrangementName: string;
  deliveryFee?: number | null;
  dedicationMessage?: string | null;
  paymentMethod?: string | null;
}

interface DeliveryTicketModalProps {
  isOpen: boolean;
  order: DeliveryThermalOrder | null;
  onClose: () => void;
}

export default function DeliveryTicketModal({ isOpen, order, onClose }: DeliveryTicketModalProps) {
  const [mounted, setMounted] = useState(false);
  const [paperWidth, setPaperWidth] = useState<"80mm" | "58mm">("80mm");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = window.localStorage.getItem("farfalina_thermal_width");
      if (saved === "58mm" || saved === "80mm") setPaperWidth(saved);
    } catch {
      // ignore
    }
  }, []);

  if (!isOpen || !order || !mounted) return null;

  const isPickup = Boolean(order.address && order.address.toLowerCase().includes("retiro en tienda"));

  const handleWidthChange = (w: "80mm" | "58mm") => {
    setPaperWidth(w);
    try {
      window.localStorage.setItem("farfalina_thermal_width", w);
    } catch {
      // ignore
    }
  };

  const handleCopy = async () => {
    const msg = buildDeliveryWhatsAppMessage({
      orderNumber: order.orderNumber,
      clientName: order.clientName,
      clientPhone: order.clientPhone,
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      address: order.address,
      zone: order.zone || "",
      mapsUrl: order.mapsUrl,
      deliveryDate: order.deliveryDate,
      deliveryTime: order.deliveryTime,
      arrangementName: order.arrangementName,
      deliveryFee: order.deliveryFee || 0,
      deliveryType: isPickup ? "pickup" : "delivery",
    });
    try {
      await navigator.clipboard.writeText(msg);
      setCopied(true);
      toast.success("Copiado para WhatsApp");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  return createPortal(
    <div id="printable-modal-portal">
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 print:p-0 print:bg-white print:static"
        role="dialog"
        aria-modal="true"
      >
        <div className="keep-print-box w-full max-w-md bg-white rounded-2xl border border-warm-200 shadow-2xl overflow-hidden print:border-none print:shadow-none print:rounded-none print:max-w-none print:w-auto">
          {/* Header (hidden in print) */}
          <div className="flex items-center justify-between px-4 py-3 bg-warm-50 border-b border-warm-200 print:hidden">
            <div className="flex items-center gap-2">
              <Printer className="h-4 w-4 text-terracotta-600" />
              <h3 className="font-bold text-xs text-warm-900">Ticket Térmico de Despacho / Delivery</h3>
            </div>
            <div className="flex items-center gap-1.5">
              {(["80mm", "58mm"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => handleWidthChange(w)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    paperWidth === w
                      ? "bg-terracotta-600 text-white border-terracotta-600"
                      : "bg-white text-warm-700 border-warm-300"
                  }`}
                >
                  {w}
                </button>
              ))}
              <button onClick={onClose} className="p-1 text-warm-400 hover:text-warm-800 rounded-lg">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Thermal Ticket Sheet */}
          <div className="p-4 flex justify-center bg-warm-100/50 print:p-0 print:bg-white">
            <div
              id="printable-delivery-thermal"
              style={{ width: paperWidth === "58mm" ? "56mm" : "76mm" }}
              className="bg-white text-black font-mono text-[11px] leading-tight p-3 border border-dashed border-warm-300 print:border-none print:p-1 space-y-2"
            >
              <div className="text-center border-b border-dashed border-black pb-1.5">
                <p className="font-extrabold text-xs uppercase tracking-wide">FARFALINA — DESPACHO</p>
                {order.orderNumber && <p className="font-bold text-xs">{order.orderNumber}</p>}
                <p className="text-[10px]">
                  {formatDateBolivia(order.deliveryDate)} · {order.deliveryTime || "Por coordinar"}
                </p>
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-1.5">
                <p className="text-[10px] uppercase font-bold">DESTINATARIO:</p>
                <p className="font-extrabold text-xs break-words">{order.recipientName || order.clientName}</p>
                {order.recipientPhone && (
                  <p className="font-bold text-xs">TEL: {order.recipientPhone}</p>
                )}
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-1.5">
                <p className="text-[10px] uppercase font-bold">
                  {isPickup ? "MODALIDAD:" : "DIRECCIÓN DE ENTREGA:"}
                </p>
                <p className="font-bold break-words">
                  {isPickup ? "RECOGER EN TIENDA" : order.address}
                </p>
                {!isPickup && order.zone && <p className="break-words">ZONA: {order.zone}</p>}
                {!isPickup && order.mapsUrl && (
                  <p className="text-[9px] break-all">MAPS: {order.mapsUrl}</p>
                )}
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-1.5">
                <p className="text-[10px] uppercase font-bold">PEDIDO / ARREGLO:</p>
                <p className="font-bold break-words">{order.arrangementName}</p>
                {!isPickup && (
                  <p className="font-bold">
                    TARIFA DELIVERY: {formatCurrency(order.deliveryFee || 0)}
                  </p>
                )}
              </div>

              <div className="text-[10px] space-y-0.5">
                <p>ENVÍA: {order.clientName}</p>
                {order.clientPhone && <p>CONTACTO CLIENTE: {order.clientPhone}</p>}
                {order.dedicationMessage?.trim() && (
                  <p>TARJETA: SÍ (Adjuntar sobre)</p>
                )}
              </div>

              <div className="pt-3 text-center text-[9px] border-t border-dashed border-black">
                Entregar con cuidado · Flores frescas
              </div>
            </div>
          </div>

          {/* Footer (hidden in print) */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-warm-50 border-t border-warm-200 print:hidden">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copiado" : "Copiar WhatsApp"}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 bg-white border border-warm-300 text-warm-700 hover:bg-warm-100 rounded-xl text-xs font-semibold"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-terracotta-600 hover:bg-terracotta-700 text-white rounded-xl text-xs font-bold shadow-warm inline-flex items-center gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Imprimir Ticket</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
