import { IdbFs } from '@electric-sql/pglite';

/** Lo que se usa del sistema de archivos en memoria de PGlite. */
type Archivos = {
  readdir(p: string): string[];
  lstat(p: string): { mode: number; mtime: Date };
  isDir(m: number): boolean;
  isFile(m: number): boolean;
  readFile(p: string): Uint8Array;
};
type Interno = { Module: { FS: Archivos; IDBFS: { getDB(nombre: string, f: (e: unknown, db?: IDBDatabase) => void): void } } };

const ALMACEN = 'FILE_DATA';

/**
 * El disco del celular. PGlite guarda después de cada consulta y para eso relee la lista de los mil y pico
 * archivos de la base: en un celular sencillo tarda segundos. Este recuerda qué quedó guardado, escribe solo lo
 * que cambió, y todo en una sola transacción: o queda completo, o queda como estaba.
 * El formato es el mismo de PGlite, que es quien lo vuelve a leer al abrir.
 */
export class Disco extends IdbFs {
  /** Hay cambios sin escribir. */
  pendiente = false;
  /** Se llama cuando PGlite pide guardar. */
  alCambiar: () => void = () => {};
  private guardado = new Map<string, number>();
  private readonly raiz: string;

  constructor(nombre: string) {
    super(nombre);
    this.raiz = `/pglite/${nombre}`;
  }

  private get interno() { return this.pg as unknown as Interno; }

  /** Al abrir, PGlite trae todo a la memoria: eso es lo que ya está guardado. */
  override async initialSyncFs() {
    await super.initialSyncFs();
    this.guardado = this.listar();
  }

  override async syncToFs() {
    this.pendiente = true;
    this.alCambiar();
  }

  private listar(): Map<string, number> {
    const { FS } = this.interno.Module;
    const r = new Map<string, number>();
    const porVer = [this.raiz];
    while (porVer.length) {
      const carpeta = porVer.pop()!;
      for (const n of FS.readdir(carpeta)) {
        if (n === '.' || n === '..') continue;
        const p = `${carpeta}/${n}`;
        const s = FS.lstat(p);
        if (FS.isDir(s.mode)) porVer.push(p);
        r.set(p, s.mtime.getTime());
      }
    }
    return r;
  }

  abrir(): Promise<IDBDatabase> {
    return new Promise((ok, mal) => this.interno.Module.IDBFS.getDB(this.raiz, (e, db) => (db ? ok(db) : mal(e))));
  }

  /**
   * Copia los cambios (de una, sin pausas: nadie toca la base mientras tanto) y devuelve la promesa de que
   * quedaron escritos. Las consultas pueden seguir mientras el celular termina de escribir.
   */
  escribir(db: IDBDatabase): Promise<void> {
    const { FS } = this.interno.Module;
    const ahora = Date.now();
    const actual = this.listar();
    const cambiados = [...actual].filter(([p, t]) => this.guardado.get(p) !== t);
    const borrados = [...this.guardado.keys()].filter((p) => !actual.has(p));
    this.pendiente = false;
    if (!cambiados.length && !borrados.length) return Promise.resolve();

    const t = db.transaction([ALMACEN], 'readwrite');
    const almacen = t.objectStore(ALMACEN);
    let peso = 0;
    for (const [p] of cambiados) {
      const s = FS.lstat(p);
      if (FS.isFile(s.mode)) {
        const contents = FS.readFile(p);
        peso += contents.length;
        almacen.put({ timestamp: s.mtime, mode: s.mode, contents }, p);
      } else almacen.put({ timestamp: s.mtime, mode: s.mode }, p);
    }
    for (const p of borrados) almacen.delete(p);

    return new Promise<void>((ok, mal) => {
      t.oncomplete = () => {
        for (const p of borrados) this.guardado.delete(p);
        // Un archivo tocado en este mismo milisegundo podría volver a cambiar sin que se note en la hora: se repite
        for (const [p, hora] of cambiados) this.guardado.set(p, hora >= ahora ? -1 : hora);
        performance.measure('pilas-guardar', { start: performance.timeOrigin ? ahora - performance.timeOrigin : 0, detail: { archivos: cambiados.length, peso } });
        ok();
      };
      const fallo = () => { this.pendiente = true; mal(t.error ?? new Error('El celular no dejó guardar')); };
      t.onabort = fallo;
      t.onerror = fallo;
    });
  }
}
