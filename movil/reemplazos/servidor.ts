/**
 * Lo que solo existe en el servidor (Neon, cookies, sesiones, llaves web, push, Telegram).
 * En el celular nada de esto se usa; si algo lo llama por error, falla con un mensaje claro.
 */
const no = (que: string) => (..._: unknown[]): never => { throw new Error(`${que}: no existe en la app del celular`); };

// @neondatabase/serverless
export const neon = no('Neon');
export const neonConfig: Record<string, unknown> = {};

// next/headers y next/og
export const cookies = no('cookies');
export const headers = no('headers');
export const ImageResponse = no('ImageResponse');

// lib/sesion: la huella de un texto sigue sirviendo (para no leer dos veces la misma notificación)
export async function huella(texto: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pilas:${texto}`));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}
export const aleatorio = (n = 32) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, '0')).join('');
export const COOKIE_RETO = 'pilas_reto';
export const retoFirmado = no('retoFirmado');
export const leerReto = no('leerReto');

// lib/dueno, lib/acceso, lib/llaves, lib/push, entrar/acciones
export const chatDueno = async (): Promise<string | null> => null;
export const chatDesdeVercel = () => false;
export const sesionesAbiertas = async () => [];
export const dispositivo = () => '';
export const cerrarTodas = async () => 0;
export const desbloquear = async () => 0;
export const opcionesRegistro = no('huella web');
export const guardarRegistro = no('huella web');
export const llaves = async () => [];
export const borrarLlave = async () => {};
export const llavePublicaPush = async () => null;
export const guardarSuscripcion = async () => {};
export const quitarSuscripcion = async () => {};
export const suscripciones = async () => [];
export const enviarPush = async () => 0;
export const sinHtml = (t: string) => t.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const salir = async () => {};
