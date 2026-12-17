"use server";

import { prisma } from "@/lib/db";
import { z } from "zod";
import { ActionResponse } from "@/types/action-response";
import { buildPhoneLookupCandidates, buildFallbackCRMContactKey } from "@/lib/crm-utils";
import { parseBoliviaNoonUtc } from "@/lib/utils";

// -------------------------------------------------------------
// Schemas
// -------------------------------------------------------------

const EnvironmentEnum = z.enum(["farfalina", "carissma"]).default("farfalina");
export type CRMEnvironment = z.infer<typeof EnvironmentEnum>;

const CreateClientSchema = z.object({
  name: z.string().min(2, "El nombre es requerido"),
  phone: z.string().optional().default(""),
  environment: EnvironmentEnum.optional().default("farfalina"),
  favoriteFlower: z.string().optional(),
  notes: z.string().optional(),
});

export type CreateClientInput = z.input<typeof CreateClientSchema>;

const UpdateClientSchema = z.object({
  id: z.string().min(1, "ID requerido"),
  name: z.string().min(2, "El nombre es requerido"),
  phone: z.string().optional().default(""),
  favoriteFlower: z.string().optional(),
  notes: z.string().optional(),
});

export type UpdateClientInput = z.infer<typeof UpdateClientSchema>;

const CreateSpecialEventSchema = z.object({
  clientId: z.string().optional(),
  environment: EnvironmentEnum.optional().default("farfalina"),
  title: z.string().min(2, "El título del evento es requerido"),
  eventType: z.string().min(1, "El tipo de evento es requerido"),
  eventDate: z.string().min(1, "La fecha del evento es requerida"),
  description: z.string().optional(),
  promo: z.string().optional(),
});

export type CreateSpecialEventInput = z.input<typeof CreateSpecialEventSchema>;

const ContentCampaignSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(2, "El título de la pieza de contenido es requerido"),
  funnelStage: z.enum([
    "Descubrimiento/Conciencia",
    "Consideración/Interés",
    "Conversión/Acción",
    "Fidelización",
  ]),
  socialNetwork: z.enum(["Instagram", "Facebook", "TikTok", "WhatsApp", "Otra"]),
  format: z.enum(["Post", "Reel", "Story", "Live", "Ads", "Colaboración"]),
  summary: z.string().optional(),
  cost: z.number().nonnegative().optional().default(0),
  results: z.string().optional(),
  viewsCount: z.number().int().nonnegative().optional().default(0),
  conversionsCount: z.number().int().nonnegative().optional().default(0),
  startDate: z.string().min(1, "La fecha de inicio es requerida"),
  durationDays: z.number().int().min(1, "La duración mínima es de 1 día").default(1),
  responsible: z.string().min(2, "El responsable o creador es requerido"),
  color: z.string().default("#E07A5F"),
  status: z.enum(["Planificado", "En Producción", "Publicado", "Concluido"]).default("Planificado"),
  clientId: z.string().optional().nullable(),
});

export type ContentCampaignInput = z.infer<typeof ContentCampaignSchema>;

const LoyaltyConfigSchema = z.object({
  targetCount: z.number().int().min(1, "La meta debe ser de al menos 1 compra"),
  rewardText: z.string().min(2, "El texto del beneficio es requerido"),
  minSpent: z.number().nonnegative().optional().default(0),
});

export type LoyaltyConfigInput = z.infer<typeof LoyaltyConfigSchema>;

// -------------------------------------------------------------
// Server Actions
// -------------------------------------------------------------

export async function getCRMDataAction(environment: "farfalina" | "carissma" = "farfalina"): Promise<ActionResponse> {
  try {
    const env = environment === "carissma" ? "carissma" : "farfalina";

    const [clients, events, campaigns, existingLoyalty] = await Promise.all([
      prisma.cRMClient.findMany({
        where: { environment: env },
        include: {
          events: {
            where: { environment: env },
          },
          campaigns: true,
        },
        orderBy: { purchaseCount: "desc" },
      }),
      prisma.cRMSpecialEvent.findMany({
        where: { environment: env },
        include: { client: true },
        orderBy: { eventDate: "asc" },
      }),
      prisma.contentCampaign.findMany({
        include: { client: true },
        orderBy: { startDate: "asc" },
      }),
      prisma.loyaltyConfig.findUnique({
        where: { id: "default" },
      }),
    ]);

    let loyaltyConfig = existingLoyalty;

    if (!loyaltyConfig) {
      loyaltyConfig = await prisma.loyaltyConfig.create({
        data: {
          id: "default",
          targetCount: 5,
          rewardText: "1 Ramo Gratis",
          minSpent: 0,
        },
      });
    }

    return {
      success: true,
      data: {
        clients,
        events,
        campaigns,
        loyaltyConfig,
      },
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Error al obtener datos de CRM y Marketing";
    return {
      success: false,
      error: errorMessage,
      code: "CRM_FETCH_ERROR",
    };
  }
}

export async function searchCRMClientsAction(
  query: string = "",
  environment: "farfalina" | "carissma" = "farfalina"
): Promise<ActionResponse> {
  try {
    const env = environment === "carissma" ? "carissma" : "farfalina";
    const q = (query || "").trim();
    if (!q) {
      const clients = await prisma.cRMClient.findMany({
        where: { environment: env },
        take: 8,
        orderBy: { purchaseCount: "desc" },
      });
      return { success: true, data: clients };
    }

    const phoneCandidates = buildPhoneLookupCandidates(q);
    const digitsOnly = q.replace(/\D/g, "");

    const clients = await prisma.cRMClient.findMany({
      where: {
        environment: env,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { phone: { contains: q } },
          ...(digitsOnly.length >= 4 ? [{ phone: { contains: digitsOnly } }] : []),
          ...(phoneCandidates.length > 0 ? [{ phone: { in: phoneCandidates } }] : []),
        ],
      },
      take: 8,
      orderBy: { purchaseCount: "desc" },
    });

    return {
      success: true,
      data: clients,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al buscar clientes",
      code: "CRM_SEARCH_ERROR",
    };
  }
}


export async function updateLoyaltyConfigAction(rawInput: LoyaltyConfigInput): Promise<ActionResponse> {
  try {
    const parsed = LoyaltyConfigSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Configuración inválida",
        code: "VALIDATION_ERROR",
      };
    }

    const updated = await prisma.loyaltyConfig.upsert({
      where: { id: "default" },
      update: {
        targetCount: parsed.data.targetCount,
        rewardText: parsed.data.rewardText,
        minSpent: parsed.data.minSpent || 0,
      },
      create: {
        id: "default",
        targetCount: parsed.data.targetCount,
        rewardText: parsed.data.rewardText,
        minSpent: parsed.data.minSpent || 0,
      },
    });

    return {
      success: true,
      data: updated,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al guardar configuración de fidelización",
      code: "LOYALTY_CONFIG_UPDATE_ERROR",
    };
  }
}

export async function createCRMClientAction(rawInput: CreateClientInput): Promise<ActionResponse> {
  try {
    const parsed = CreateClientSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Datos de cliente inválidos",
        code: "VALIDATION_ERROR",
      };
    }

    const { name, phone, environment, favoriteFlower, notes } = parsed.data;
    const cleanPhone = (phone || "").replace(/\D/g, "");
    const hasValidPhone = cleanPhone.length >= 6;
    const finalPhoneKey = hasValidPhone ? cleanPhone : buildFallbackCRMContactKey(phone, name.trim());

    const existing = hasValidPhone
      ? await prisma.cRMClient.findFirst({
          where: {
            environment,
            phone: { in: buildPhoneLookupCandidates(cleanPhone) },
          },
        })
      : await prisma.cRMClient.findFirst({
          where: {
            environment,
            name: { equals: name.trim(), mode: "insensitive" },
          },
        });

    if (existing) {
      const updated = await prisma.cRMClient.update({
        where: { id: existing.id },
        data: {
          name: name.trim(),
          ...(hasValidPhone && (existing.phone.startsWith("S/T:") || existing.phone.startsWith("RED:"))
            ? { phone: cleanPhone }
            : {}),
          favoriteFlower: favoriteFlower?.trim() || existing.favoriteFlower,
          notes: notes ? (existing.notes ? `${existing.notes} | ${notes.trim()}` : notes.trim()) : existing.notes,
        },
      });
      return {
        success: true,
        data: updated,
      };
    }

    const newClient = await prisma.cRMClient.create({
      data: {
        name: name.trim(),
        phone: finalPhoneKey,
        environment,
        favoriteFlower: favoriteFlower?.trim() || null,
        notes: notes?.trim() || null,
        totalSpent: 0,
        purchaseCount: 0,
        loyaltyTier: "Bronce",
      },
    });

    return {
      success: true,
      data: newClient,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al registrar cliente",
      code: "CLIENT_CREATE_ERROR",
    };
  }
}

export async function updateCRMClientAction(rawInput: UpdateClientInput): Promise<ActionResponse> {
  try {
    const parsed = UpdateClientSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Datos de cliente inválidos",
        code: "VALIDATION_ERROR",
      };
    }

    const { id, name, phone, favoriteFlower, notes } = parsed.data;
    const cleanPhone = (phone || "").replace(/\D/g, "");
    const hasValidPhone = cleanPhone.length >= 6;
    const finalPhoneKey = hasValidPhone ? cleanPhone : buildFallbackCRMContactKey(phone, name.trim());

    const currentClient = await prisma.cRMClient.findUnique({ where: { id } });
    if (!currentClient) {
      return {
        success: false,
        error: "Cliente no encontrado",
        code: "NOT_FOUND",
      };
    }

    const duplicate = await prisma.cRMClient.findFirst({
      where: {
        id: { not: id },
        environment: currentClient.environment,
        phone: hasValidPhone ? { in: buildPhoneLookupCandidates(cleanPhone) } : finalPhoneKey,
      },
    });
    if (duplicate) {
      return {
        success: false,
        error: `Ya existe otro cliente registrado con ese contacto (${duplicate.name}).`,
        code: "DUPLICATE_PHONE",
      };
    }

    const updated = await prisma.cRMClient.update({
      where: { id },
      data: {
        name: name.trim(),
        phone: finalPhoneKey,
        favoriteFlower: favoriteFlower?.trim() || null,
        notes: notes?.trim() || null,
      },
    });

    return {
      success: true,
      data: updated,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al actualizar cliente",
      code: "CLIENT_UPDATE_ERROR",
    };
  }
}

export async function deleteCRMClientAction(clientId: string): Promise<ActionResponse> {
  try {
    await prisma.cRMClient.delete({
      where: { id: clientId },
    });

    return {
      success: true,
      data: { id: clientId },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al eliminar cliente",
      code: "CLIENT_DELETE_ERROR",
    };
  }
}

export async function createContentCampaignAction(rawInput: ContentCampaignInput): Promise<ActionResponse> {
  try {
    const parsed = ContentCampaignSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Datos de contenido/campaña inválidos",
        code: "VALIDATION_ERROR",
      };
    }

    const {
      title,
      funnelStage,
      socialNetwork,
      format,
      summary,
      cost,
      results,
      viewsCount,
      conversionsCount,
      startDate,
      durationDays,
      responsible,
      color,
      status,
      clientId,
    } = parsed.data;

    const start = parseBoliviaNoonUtc(startDate);
    const end = new Date(start.getTime() + (durationDays - 1) * 86_400_000);

    const campaign = await prisma.contentCampaign.create({
      data: {
        title,
        funnelStage,
        socialNetwork,
        format,
        summary: summary || null,
        cost: cost || 0,
        results: results || null,
        viewsCount: viewsCount || 0,
        conversionsCount: conversionsCount || 0,
        startDate: start,
        endDate: end,
        durationDays,
        responsible,
        color: color || "#E07A5F",
        status: status || "Planificado",
        clientId: clientId || null,
      },
      include: { client: true },
    });

    return {
      success: true,
      data: campaign,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al crear pieza de contenido / campaña",
      code: "CONTENT_CAMPAIGN_CREATE_ERROR",
    };
  }
}

export async function updateContentCampaignAction(rawInput: ContentCampaignInput): Promise<ActionResponse> {
  try {
    const parsed = ContentCampaignSchema.safeParse(rawInput);
    if (!parsed.success || !parsed.data.id) {
      return {
        success: false,
        error: parsed.success ? "ID de campaña requerido" : parsed.error.issues[0]?.message,
        code: "VALIDATION_ERROR",
      };
    }

    const {
      id,
      title,
      funnelStage,
      socialNetwork,
      format,
      summary,
      cost,
      results,
      viewsCount,
      conversionsCount,
      startDate,
      durationDays,
      responsible,
      color,
      status,
      clientId,
    } = parsed.data;

    const start = parseBoliviaNoonUtc(startDate);
    const end = new Date(start.getTime() + (durationDays - 1) * 86_400_000);

    const updated = await prisma.contentCampaign.update({
      where: { id },
      data: {
        title,
        funnelStage,
        socialNetwork,
        format,
        summary: summary || null,
        cost: cost || 0,
        results: results || null,
        viewsCount: viewsCount || 0,
        conversionsCount: conversionsCount || 0,
        startDate: start,
        endDate: end,
        durationDays,
        responsible,
        color: color || "#E07A5F",
        status: status || "Planificado",
        clientId: clientId || null,
      },
      include: { client: true },
    });

    return {
      success: true,
      data: updated,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al actualizar pieza de contenido / campaña",
      code: "CONTENT_CAMPAIGN_UPDATE_ERROR",
    };
  }
}

export async function deleteContentCampaignAction(campaignId: string): Promise<ActionResponse> {
  try {
    await prisma.contentCampaign.delete({
      where: { id: campaignId },
    });

    return {
      success: true,
      data: { id: campaignId },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al eliminar pieza de contenido",
      code: "CONTENT_CAMPAIGN_DELETE_ERROR",
    };
  }
}

export async function createSpecialEventAction(rawInput: CreateSpecialEventInput): Promise<ActionResponse> {
  try {
    const parsed = CreateSpecialEventSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Datos del evento inválidos",
        code: "VALIDATION_ERROR",
      };
    }

    const { clientId, environment, title, eventType, eventDate, description, promo } = parsed.data;

    const newEvent = await prisma.cRMSpecialEvent.create({
      data: {
        clientId: clientId || null,
        environment,
        title,
        eventType,
        eventDate: new Date(`${eventDate.split("T")[0]}T12:00:00.000Z`),
        description,
        promo,
      },
      include: { client: true },
    });

    return {
      success: true,
      data: newEvent,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al registrar evento especial",
      code: "EVENT_CREATE_ERROR",
    };
  }
}

// Aliases for convenience
export async function createCRMSpecialEventAction(input: Parameters<typeof createSpecialEventAction>[0]) {
  return createSpecialEventAction(input);
}

export async function deleteSpecialEventAction(eventId: string): Promise<ActionResponse> {
  try {
    await prisma.cRMSpecialEvent.delete({
      where: { id: eventId },
    });

    return {
      success: true,
      data: { id: eventId },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al eliminar evento especial",
      code: "EVENT_DELETE_ERROR",
    };
  }
}

export async function deleteCRMSpecialEventAction(eventId: string) {
  return deleteSpecialEventAction(eventId);
}

export async function cleanupZeroHistoryClientsAction(
  environment: "farfalina" | "carissma" = "carissma"
): Promise<ActionResponse> {
  try {
    const env = environment === "carissma" ? "carissma" : "farfalina";
    const candidates = await prisma.cRMClient.findMany({
      where: {
        environment: env,
        purchaseCount: { lte: 0 },
      },
      include: {
        _count: { select: { events: true, campaigns: true } },
      },
    });

    const removableIds = candidates
      .filter((c) => c._count.events === 0 && c._count.campaigns === 0)
      .map((c) => c.id);

    if (removableIds.length === 0) {
      return { success: true, data: { deletedCount: 0 } };
    }

    const res = await prisma.cRMClient.deleteMany({
      where: { id: { in: removableIds } },
    });

    return { success: true, data: { deletedCount: res.count } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al limpiar clientes sin historial",
      code: "CRM_CLEANUP_ERROR",
    };
  }
}
