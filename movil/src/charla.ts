import { sql } from '../../lib/db';
import type { Respuesta } from '../../lib/bot';
import type { Boton } from '../../lib/telegram';
import { asegurarEsquema } from './motor';

/** La conversación guardada en el celular: lo que escribes, lo que responde Pilas y lo que anota sola. */
export type Mensaje = { id: number; fecha: string; mio: boolean; html: string; botones: Boton[][] };

const oyentes = new Set<() => void>();
export const alCharlar = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
const contar = () => { for (const f of oyentes) f(); };

const fila = (r: Record<string, unknown>): Mensaje => ({
  id: Number(r.id), fecha: new Date(r.fecha as string).toISOString(), mio: Boolean(r.mio), html: String(r.html), botones: (r.botones as Boton[][] | null) ?? [],
});

export async function mensajes(limite = 120): Promise<Mensaje[]> {
  await asegurarEsquema();
  const r = await sql()`SELECT * FROM (SELECT * FROM charla ORDER BY id DESC LIMIT ${limite}) t ORDER BY id`;
  return r.map(fila);
}

export async function anotar(mio: boolean, r: Respuesta): Promise<number> {
  await asegurarEsquema();
  const html = typeof r === 'string' ? r : r.texto;
  const botones = typeof r === 'string' ? [] : r.botones;
  const [f] = await sql()`INSERT INTO charla (mio, html, botones) VALUES (${mio}, ${html}, ${JSON.stringify(botones)}::json) RETURNING id`;
  await sql()`DELETE FROM charla WHERE id < ${Number(f.id) - 400}`;
  contar();
  return Number(f.id);
}

export async function cambiar(id: number, html: string, botones: Boton[][]) {
  await sql()`UPDATE charla SET html = ${html}, botones = ${JSON.stringify(botones)}::json WHERE id = ${id}`;
  contar();
}
