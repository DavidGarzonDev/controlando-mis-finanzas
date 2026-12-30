import { neon, neonConfig, type NeonQueryFunction } from '@neondatabase/serverless';

let cliente: NeonQueryFunction<false, false> | null = null;

// Solo para desarrollo local (ver scripts/neon-local.mjs). En Vercel no se define.
if (process.env.NEON_LOCAL_ENDPOINT) neonConfig.fetchEndpoint = process.env.NEON_LOCAL_ENDPOINT;

/**
 * La app con todo en el celular (carpeta movil/) pone aquí su propia base, que habla igual que Neon:
 * lib/datos, lib/bot y lib/automatico son el mismo código en el servidor y en el celular.
 */
export function usarBase(base: unknown) {
  cliente = base as NeonQueryFunction<false, false>;
}

/** Conexión a Neon. Se crea la primera vez que se usa, no al compilar. */
export function sql() {
  if (!cliente) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Falta DATABASE_URL. Conecta Neon al proyecto en Vercel.');
    cliente = neon(url);
  }
  return cliente;
}
