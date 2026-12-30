import { sql } from '../../lib/db';

/** Lo que solo existe en la app: la conversación del chat. */
export async function crearTablasLocales() {
  await sql()`CREATE TABLE IF NOT EXISTS charla (
    id SERIAL PRIMARY KEY, fecha TIMESTAMPTZ NOT NULL DEFAULT now(), mio BOOLEAN NOT NULL, html TEXT NOT NULL, botones JSON)`;
}
