import { IdbFs, PGlite } from '@electric-sql/pglite';
import { usarBase } from '../../lib/db';
import { asegurarEsquema as crearTablas } from '../../lib/esquema';
import { comoNeon } from './base';
import { crearTablasLocales } from './tablas';

/**
 * Prende la base de datos del celular (una sola vez) y deja las tablas al día.
 * Reemplaza a lib/esquema en la app: todo lo que toca datos espera primero a asegurarEsquema().
 */
const NOMBRE = 'pilas';
const CREADA = 'pilas-base';

/**
 * El disco del celular. PGlite guardaría después de cada consulta (lento en un celular sencillo): aquí se
 * juntan los cambios y se guardan de una, muy poco después, o enseguida cuando alguien llama a guardarYa().
 */
class Disco extends IdbFs {
  pendiente = false;
  override async syncToFs() {
    this.pendiente = true;
    programar();
  }
  escribir() {
    return super.syncToFs(false);
  }
}

let lista: Promise<void> | null = null;
let pg: PGlite | null = null;
let disco: Disco | null = null;
let espera: ReturnType<typeof setTimeout> | undefined;
let desde = 0;
let guardando: Promise<void> = Promise.resolve();

/** Apenas termina la tanda de consultas (30 ms sin nada nuevo), y nunca más de medio segundo después de la primera. */
function programar() {
  if (!desde) desde = Date.now();
  clearTimeout(espera);
  espera = setTimeout(() => { guardarYa().catch((e) => console.error('No pude guardar en el celular', e)); }, Math.max(0, Math.min(30, desde + 500 - Date.now())));
}

/** Espera a que todo lo hecho hasta ahora quede escrito en el celular. */
export function guardarYa(): Promise<void> {
  clearTimeout(espera);
  desde = 0;
  guardando = guardando.catch(() => {}).then(async () => {
    const d = disco;
    if (!pg || !d?.pendiente) return;
    d.pendiente = false;
    try {
      // Sin consultas en el medio: lo que se guarda es una foto completa de la base
      await pg.runExclusive(() => d.escribir());
    } catch (e) {
      d.pendiente = true;
      throw e;
    }
  });
  return guardando;
}

async function abrir(): Promise<PGlite> {
  if (!localStorage.getItem(CREADA)) {
    // Primera vez: la base ya viene creada dentro de la app (crearla en el celular tarda varios segundos)
    try {
      const semilla = await (await fetch('/base.tar.gz')).blob();
      disco = new Disco(NOMBRE);
      return await PGlite.create({ fs: disco, loadDataDir: semilla });
    } catch (e) {
      console.warn('No usé la base que viene en la app', e); // ya existía, o no se pudo leer: se abre normal
    }
  }
  disco = new Disco(NOMBRE);
  return PGlite.create({ fs: disco });
}

export function asegurarEsquema(): Promise<void> {
  lista ??= (async () => {
    pg = await abrir();
    usarBase(comoNeon(pg));
    await crearTablas();
    await crearTablasLocales();
    if (!localStorage.getItem(CREADA)) {
      await guardarYa();
      localStorage.setItem(CREADA, '1');
    }
  })().catch((e) => {
    lista = null;
    pg = null;
    throw e;
  });
  return lista;
}

/** Último recurso si la base se dañó: la borra para empezar limpia y restaurar la copia. */
export async function borrarBase() {
  clearTimeout(espera);
  if (disco) disco.pendiente = false;
  try { await pg?.close(); } catch { /* ya estaba cerrada */ }
  pg = null;
  disco = null;
  lista = null;
  localStorage.removeItem(CREADA);
  await new Promise<void>((ok, mal) => {
    const r = indexedDB.deleteDatabase(`/pglite/${NOMBRE}`);
    r.onsuccess = () => ok();
    r.onerror = () => mal(r.error);
    r.onblocked = () => mal(new Error('La base está en uso. Cierra la app del todo y ábrela otra vez.'));
  });
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') guardarYa().catch(console.error); });
