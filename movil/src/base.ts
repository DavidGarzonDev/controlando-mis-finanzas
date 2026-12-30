import { types, type PGlite, type Transaction } from '@electric-sql/pglite';

/**
 * La base de datos dentro del celular: Postgres de verdad (PGlite) con la misma forma de llamarla que Neon:
 *   sql()`SELECT … ${x}` · sql().query('… $1', [x]) · sql().transaction([consulta, consulta])
 * Los valores llegan con los mismos tipos que en el servidor (bigint y numeric como texto, fechas como Date).
 */
type Fila = Record<string, unknown>;
type Ejecutor = Pick<PGlite | Transaction, 'query'>;

const comillas = (t: string) => '"' + t.split('\\').join('\\\\').split('"').join('\\"') + '"';

/** Como el servidor manda los valores: todo es texto y Postgres decide el tipo. */
function comoTexto(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return '{' + v.map((x) => (x == null ? 'NULL' : Array.isArray(x) ? comoTexto(x) : comillas(comoTexto(x)))).join(',') + '}';
  if (typeof v === 'object' && v !== null) return JSON.stringify(v);
  return String(v);
}

/** Tipos que PGlite convertiría a su manera: bool, enteros, texto, json, decimales, fechas y sus listas. */
const OIDS = [16, 20, 21, 23, 25, 114, 700, 701, 1042, 1043, 1082, 1114, 1184, 1186, 1700, 3802, 1000, 1005, 1007, 1009, 1015, 1016, 1231];
const serializers = Object.fromEntries(OIDS.map((o) => [o, comoTexto]));

const fechaLocal = (s: string) => {
  const [a, m, d] = s.split('-').map(Number);
  return new Date(a, m - 1, d);
};
const parsers = {
  [types.INT8]: (v: string) => v,
  [types.NUMERIC]: (v: string) => v,
  [types.DATE]: fechaLocal,
};

/** Una consulta que se ejecuta cuando alguien la espera (igual que Neon): así `transaction` las corre todas juntas. */
class Consulta implements PromiseLike<Fila[]> {
  private hecha: Promise<Fila[]> | null = null;

  constructor(private pg: PGlite, readonly texto: string, readonly valores: unknown[]) {}

  async en(db: Ejecutor): Promise<Fila[]> {
    const valores = this.valores.map((v) => (v === undefined ? null : v));
    return (await db.query<Fila>(this.texto, valores, { parsers, serializers })).rows;
  }

  private correr() {
    this.hecha ??= this.en(this.pg);
    return this.hecha;
  }

  then<A = Fila[], B = never>(si?: ((v: Fila[]) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.correr().then(si, no);
  }
  catch<B = never>(no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.correr().catch(no);
  }
  finally(f?: (() => void) | null) {
    return this.correr().finally(f);
  }
}

export function comoNeon(pg: PGlite) {
  const sql = (partes: TemplateStringsArray, ...valores: unknown[]) =>
    new Consulta(pg, partes.reduce((t, p, i) => t + (i ? '$' + i : '') + p, ''), valores);
  return Object.assign(sql, {
    query: (texto: string, valores: unknown[] = []) => new Consulta(pg, texto, valores),
    transaction: (consultas: Consulta[]) =>
      pg.transaction(async (tx) => {
        const r: Fila[][] = [];
        for (const c of consultas) r.push(await c.en(tx));
        return r;
      }),
  });
}
