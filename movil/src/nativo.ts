import { appNativa } from '../../components/AppNativa';

/** Lo que la app de Android le da a Pilas además de lo de siempre (ver PuenteLocal en Kotlin). */
export type EnCola = { id: string; texto: string; app?: string; paquete?: string; cuando?: number; llego?: number; permitidaDesde?: number };
export type Aviso = { clave: string; titulo: string; texto: string; botones?: { texto: string; dato: string }[]; discreto?: boolean };
type Nativo = {
  cola(): string;
  leida(id: string, estado: string, resumen: string, silenciar: boolean): void;
  fallo(id: string): void;
  avisar(aviso: string): void;
  guardarRespaldo(json: string): boolean;
  leerRespaldo(): string;
  infoRespaldo(): string;
  guardarArchivo(nombre: string, tipo: string, texto: string): boolean;
  puedeAvisar(): boolean;
  pedirAvisar(): void;
  sitioAnterior(): string;
  traerDe(sitio: string): void;
  leerTraido(): string;
  borrarTraido(): void;
  lista(): void;
};

const nativo = () => appNativa() as unknown as (Partial<Nativo> | null);

export const cola = (): EnCola[] => { try { return JSON.parse(nativo()?.cola?.() ?? '[]') as EnCola[]; } catch { return []; } };
export const leida = (id: string, estado: string, resumen: string, silenciar: boolean) => nativo()?.leida?.(id, estado, resumen, silenciar);
export const fallo = (id: string) => nativo()?.fallo?.(id);
export const avisar = (a: Aviso) => nativo()?.avisar?.(JSON.stringify(a));
export const puedeAvisar = () => nativo()?.puedeAvisar?.() ?? true;
export const pedirAvisar = () => nativo()?.pedirAvisar?.();
/** La dirección de la Pilas de internet que ya usaba esta app ("" si nunca). */
export const sitioAnterior = () => nativo()?.sitioAnterior?.() ?? '';
/** Abre esa Pilas para que entres y descarga tus datos. Avisa con el evento "pilas-traido". */
export const traerDe = (sitio: string) => nativo()?.traerDe?.(sitio);
export const leerTraido = () => nativo()?.leerTraido?.() ?? '';
export const borrarTraido = () => nativo()?.borrarTraido?.();
export const guardarRespaldo = (json: string) => nativo()?.guardarRespaldo?.(json) ?? false;
export const leerRespaldoGuardado = () => nativo()?.leerRespaldo?.() ?? '';
/** Cuándo se guardó la última copia automática (0 = nunca). */
export const fechaRespaldo = () => Number(nativo()?.infoRespaldo?.() ?? 0);
/** La app ya puede recibir pedidos (leer la cola, avisos del día). */
export const lista = () => nativo()?.lista?.();

/** Deja un archivo en Descargas (en un navegador normal, lo descarga). */
export function guardarArchivo(nombre: string, tipo: string, texto: string): boolean {
  const n = nativo();
  if (n?.guardarArchivo) return n.guardarArchivo(nombre, tipo, texto);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
