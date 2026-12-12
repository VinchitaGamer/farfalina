"use server";

import { prisma } from "@/lib/db";
import { z } from "zod";
import { ActionResponse } from "@/types/action-response";
import { calculateLoyaltyTier, buildPhoneLookupCandidates } from "@/lib/crm-utils";
import { getBoliviaDateStr, parseBoliviaNoonUtc } from "@/lib/utils";

const CreateFinancialExpenseSchema = z.object({
  category: z.enum([
    "Luz/Servicios",
    "Sueldos",
    "Gastos Administrativos",
    "Insumos/Proveedores",
    "Mantenimiento",
    "Otros",
  ]),
  amount: z.number().positive("El monto debe ser un valor positivo"),
  description: z.string().min(3, "La descripción debe tener al menos 3 caracteres"),
  expenseDate: z
    .string()
    .optional()
    .transform((val) => parseBoliviaNoonUtc(val || getBoliviaDateStr())),
  deductFromOpenShift: z.boolean().optional().default(false),
});

export type CreateFinancialExpenseInput = z.input<typeof CreateFinancialExpenseSchema>;

export async function createFinancialExpenseAction(
  rawInput: CreateFinancialExpenseInput
): Promise<ActionResponse> {
  try {
    const parsed = CreateFinancialExpenseSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Datos de egreso inválidos",
        code: "VALIDATION_ERROR",
      };
    }

    const { category, amount, description, expenseDate, deductFromOpenShift } = parsed.data;

    const expense = await prisma.$transaction(async (tx) => {
      let finalDesc = description.trim();
      if (deductFromOpenShift) {
        const activeShift = await tx.cashRegisterShift.findFirst({
          where: { status: "Open" },
          orderBy: { createdAt: "desc" },
        });
        if (activeShift) {
          await tx.cashRegisterShift.update({
            where: { id: activeShift.id },
            data: { totalExpenses: { increment: amount } },
          });
          if (!finalDesc.includes("[Efectivo Caja]")) {
            finalDesc = `${finalDesc} [Efectivo Caja]`;
          }
        }
      }

      return tx.financialExpense.create({
        data: {
          category,
          amount,
          description: finalDesc,
          expenseDate,
        },
      });
    });

    return {
      success: true,
      data: expense,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Error al registrar egreso";
    return {
      success: false,
      error: errorMessage,
      code: "EXPENSE_CREATE_ERROR",
    };
  }
}

export async function deleteFinancialExpenseAction(id: string): Promise<ActionResponse> {
  try {
    if (!id) {
      return { success: false, error: "ID de egreso requerido", code: "VALIDATION_ERROR" };
    }
    const existing = await prisma.financialExpense.findUnique({ where: { id } });
    if (!existing) {
      return { success: false, error: "Egreso no encontrado", code: "NOT_FOUND" };
    }

    await prisma.$transaction(async (tx) => {
      if (existing.description.includes("[Efectivo Caja]")) {
        const activeShift = await tx.cashRegisterShift.findFirst({
          where: { status: "Open" },
          orderBy: { createdAt: "desc" },
        });
        if (activeShift && existing.createdAt >= activeShift.createdAt) {
          await tx.cashRegisterShift.update({
            where: { id: activeShift.id },
            data: { totalExpenses: Math.max(0, activeShift.totalExpenses - existing.amount) },
          });
        }
      }
      await tx.financialExpense.delete({ where: { id } });
    });

    return { success: true, data: { id } };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Error al eliminar egreso";
    return { success: false, error: errorMessage, code: "EXPENSE_DELETE_ERROR" };
  }
}

export async function deletePOSTicketAction(id: string): Promise<ActionResponse> {
  try {
    if (!id) {
      return { success: false, error: "ID de ticket requerido", code: "VALIDATION_ERROR" };
    }

    const ticket = await prisma.pOSTicket.findUnique({ where: { id } });
    if (!ticket) {
      return { success: false, error: "El ticket no existe o ya fue eliminado", code: "NOT_FOUND" };
    }

    await prisma.$transaction(async (tx) => {
      const activeShift = await tx.cashRegisterShift.findFirst({
        where: { status: "Open" },
        orderBy: { createdAt: "desc" },
      });

      if (activeShift && ticket.createdAt >= activeShift.createdAt) {
        if (ticket.paymentMethod === "Efectivo") {
          await tx.cashRegisterShift.update({
            where: { id: activeShift.id },
            data: { totalSalesCash: Math.max(0, activeShift.totalSalesCash - ticket.totalAmount) },
          });
        } else if (ticket.paymentMethod === "QR") {
          await tx.cashRegisterShift.update({
            where: { id: activeShift.id },
            data: { totalSalesQR: Math.max(0, activeShift.totalSalesQR - ticket.totalAmount) },
          });
        } else if (ticket.paymentMethod === "Tarjeta") {
          await tx.cashRegisterShift.update({
            where: { id: activeShift.id },
            data: { totalSalesCard: Math.max(0, activeShift.totalSalesCard - ticket.totalAmount) },
          });
        }
      }

      // Revert CRMClient stats if customerPhone belonged to a registered Farfalina client
      const phoneCandidates = buildPhoneLookupCandidates(ticket.customerPhone);
      if (phoneCandidates.length > 0) {
        const client = await tx.cRMClient.findFirst({
          where: { environment: "farfalina", phone: { in: phoneCandidates } },
          include: { _count: { select: { events: true, campaigns: true } } },
        });
        if (client) {
          const nextCount = Math.max(0, client.purchaseCount - 1);
          if (
            nextCount === 0 &&
            !client.notes?.trim() &&
            !client.favoriteFlower?.trim() &&
            client._count.events === 0 &&
            client._count.campaigns === 0
          ) {
            await tx.cRMClient.delete({ where: { id: client.id } });
          } else {
            await tx.cRMClient.update({
              where: { id: client.id },
              data: {
                purchaseCount: nextCount,
                totalSpent: Math.max(0, client.totalSpent - ticket.totalAmount),
                loyaltyTier: calculateLoyaltyTier(nextCount),
              },
            });
          }
        }
      }

      await tx.pOSTicket.delete({ where: { id } });
    });

    return {
      success: true,
      data: { id, ticketNumber: ticket.ticketNumber },
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Error al eliminar ticket POS";
    return {
      success: false,
      error: errorMessage,
      code: "POS_TICKET_DELETE_ERROR",
    };
  }
}

export async function getFinancialMetricsAction(): Promise<ActionResponse> {
  try {
    // 1. Fetch all POS Tickets and Logistics Orders
    const [posTickets, orderDeliveries] = await Promise.all([
      prisma.pOSTicket.findMany({
        include: { ticketItems: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.orderDelivery.findMany({
        include: { recipeItems: { include: { rawIngredient: true } } },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // Build set of ticketNumbers paired to existing OrderDelivery records so unified orders are NEVER double-counted
    const pairedTicketNumbers = new Set<string>();
    for (const order of orderDeliveries) {
      if (order.linkedTicketNumber) {
        pairedTicketNumbers.add(order.linkedTicketNumber);
      }
      if (order.orderNumber.startsWith("PED-")) {
        pairedTicketNumbers.add(`TCK-${order.orderNumber.slice(4)}`);
      }
    }

    const standalonePosTickets = posTickets.filter((t) => !pairedTicketNumbers.has(t.ticketNumber));

    // Exclude external courier/motorizado delivery fees from store Net Income & Net Profit
    const totalPosSales = standalonePosTickets.reduce((acc, t) => acc + t.totalAmount, 0);
    const totalDeliveryFees = orderDeliveries.reduce((acc, o) => acc + (o.deliveryFee || 0), 0);
    const totalOrderProductSales = orderDeliveries.reduce(
      (acc, o) => acc + (o.salePrice > 0 ? o.salePrice : Math.max(0, o.total - (o.deliveryFee || 0))),
      0
    );
    const totalOrderSales = totalOrderProductSales;
    const totalGrossCollected = totalPosSales + totalOrderProductSales + totalDeliveryFees;
    const totalIncome = totalPosSales + totalOrderProductSales;

    // 2. Registered Expenses (Luz, Sueldos, Admin, Insumos/Proveedores, etc.)
    const expenses = await prisma.financialExpense.findMany({
      orderBy: { expenseDate: "desc" },
    });
    const totalExpensesCategory = expenses.reduce((acc: number, e: { amount: number }) => acc + e.amount, 0);

    // 3. Merma Loss
    const mermas = await prisma.mermaLog.findMany({
      include: { rawIngredient: true },
      orderBy: { createdAt: "desc" },
    });
    const totalMermaCost = mermas.reduce(
      (acc, m) => acc + m.quantityLost * (m.rawIngredient?.costPerUnit || 0),
      0
    );

    const totalExpenses = totalExpensesCategory + totalMermaCost;
    const netProfit = totalIncome - totalExpenses;

    // 4. Cash Register Shifts History (with shift tickets attached for report printing)
    const rawShifts = await prisma.cashRegisterShift.findMany({
      orderBy: { createdAt: "desc" },
    });
    const shifts = rawShifts.map((s) => {
      const endBound = s.closedAt ? new Date(s.closedAt) : new Date();
      const shiftTickets = posTickets.filter(
        (t) => t.createdAt >= s.createdAt && t.createdAt <= endBound
      );
      return { ...s, tickets: shiftTickets };
    });

    // 5. Top Selling Arrangements & Products Analysis (ZERO double-counting & ZERO delivery rows)
    const productSalesMap: Record<string, { name: string; quantity: number; revenue: number }> = {};

    standalonePosTickets.forEach((ticket) => {
      ticket.ticketItems.forEach((item) => {
        if (item.itemName.startsWith("Servicio de Delivery")) return;
        if (!productSalesMap[item.itemName]) {
          productSalesMap[item.itemName] = { name: item.itemName, quantity: 0, revenue: 0 };
        }
        productSalesMap[item.itemName].quantity += item.quantity;
        productSalesMap[item.itemName].revenue += item.price * item.quantity;
      });
    });

    orderDeliveries.forEach((order) => {
      const rawName = (order.arrangementName || "Arreglo Personalizado").trim();
      // Parse multi-item strings like "2x Ramo Rosas, 1x Girasol" if present
      const parts = rawName.split(/\s*\+\s*|\s*,\s*/).filter(Boolean);
      const netRev = order.salePrice > 0 ? order.salePrice : Math.max(0, order.total - (order.deliveryFee || 0));

      if (parts.length > 1) {
        let totalUnits = 0;
        const parsedParts = parts.map((p) => {
          const m = p.match(/^(\d+)\s*x\s+(.+)$/i);
          const qty = m ? Math.max(1, parseInt(m[1], 10)) : 1;
          const label = m ? m[2].trim() : p.trim();
          totalUnits += qty;
          return { qty, label };
        });
        parsedParts.forEach(({ qty, label }) => {
          if (!productSalesMap[label]) {
            productSalesMap[label] = { name: label, quantity: 0, revenue: 0 };
          }
          productSalesMap[label].quantity += qty;
          productSalesMap[label].revenue += totalUnits > 0 ? (netRev * qty) / totalUnits : 0;
        });
      } else {
        const singleMatch = rawName.match(/^(\d+)\s*x\s+(.+)$/i);
        const qty = singleMatch ? Math.max(1, parseInt(singleMatch[1], 10)) : 1;
        const label = singleMatch ? singleMatch[2].trim() : rawName;
        if (!productSalesMap[label]) {
          productSalesMap[label] = { name: label, quantity: 0, revenue: 0 };
        }
        productSalesMap[label].quantity += qty;
        productSalesMap[label].revenue += netRev;
      }
    });

    const topSellingProducts = Object.values(productSalesMap)
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
      .slice(0, 12);

    // 6. Most Used Raw Ingredients Analysis
    const ingredientUsageMap: Record<
      string,
      { id: string; name: string; type: string; unit: string; totalUsed: number; totalCost: number }
    > = {};

    orderDeliveries.forEach((order) => {
      order.recipeItems.forEach((item) => {
        const ingName = item.rawIngredient?.name || "Insumo";
        if (!ingredientUsageMap[item.rawIngredientId]) {
          ingredientUsageMap[item.rawIngredientId] = {
            id: item.rawIngredientId,
            name: ingName,
            type: item.rawIngredient?.type || "General",
            unit: item.rawIngredient?.unit || "unid",
            totalUsed: 0,
            totalCost: 0,
          };
        }
        ingredientUsageMap[item.rawIngredientId].totalUsed += item.quantityNeeded;
        ingredientUsageMap[item.rawIngredientId].totalCost +=
          item.quantityNeeded * (item.rawIngredient?.costPerUnit || item.unitCost || 0);
      });
    });

    const topUsedIngredients = Object.values(ingredientUsageMap)
      .sort((a, b) => b.totalUsed - a.totalUsed)
      .slice(0, 10);

    return {
      success: true,
      data: {
        summary: {
          totalIncome,
          totalGrossCollected,
          totalDeliveryFees,
          totalPosSales,
          totalOrderSales,
          totalExpensesCategory,
          totalMermaCost,
          totalExpenses,
          netProfit,
        },
        expenses,
        shifts,
        posTickets: standalonePosTickets,
        topSellingProducts,
        topUsedIngredients,
        mermas,
      },
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Error al calcular métricas financieras";
    return {
      success: false,
      error: errorMessage,
      code: "METRICS_FETCH_ERROR",
    };
  }
}
