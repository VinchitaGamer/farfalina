/**
 * Caché en memoria de servidor con invalidación reactiva inmediata.
 * Elimina viajes redundantes de red/SSL a PostgreSQL en lecturas repetidas de catálogo y configuración,
 * invalidando al instante ante cualquier mutación (creación, edición, venta, alquiler o eliminación).
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalCacheStore = globalThis as unknown as {
  __farfalinaServerCache?: Map<string, CacheEntry<unknown>>;
};

function getStore(): Map<string, CacheEntry<unknown>> {
  if (!globalCacheStore.__farfalinaServerCache) {
    globalCacheStore.__farfalinaServerCache = new Map<string, CacheEntry<unknown>>();
  }
  return globalCacheStore.__farfalinaServerCache;
}

export async function withServerCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const store = getStore();
  const hit = store.get(key);
  const now = Date.now();
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }
  const value = await loader();
  store.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidateServerCache(...keys: string[]): void {
  const store = getStore();
  for (const k of keys) {
    store.delete(k);
  }
}
