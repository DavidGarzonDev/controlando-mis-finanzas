'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { BatteryCharging, Check, Fingerprint, Settings, Smartphone, X, Zap } from 'lucide-react';
import { conectarCelular } from '@/app/actions';
import { LOCAL } from '@/lib/lugar';

/**
 * Pilas dentro de la app de Android. La app pone window.PilasApp para que esta página active el
 * registro automático (leer las notificaciones del banco), abra el permiso y muestre lo último que llegó.
 */
type AppPilas = {
  estado(): string;
  conectar(llave: string): boolean;
  desconectar(): void;
  abrirPermiso(): void;
  abrirAjustesApp(): void;
  abrirBateria(): void;
  cambiarApp(paquete: string, activa: boolean): void;
  bloqueo(activo: boolean): void;
  pintar(): void;
  probar(): void;
  leerActuales?(): number;
  permitirActualizaciones?(): void;
  buscarActualizacion?(): void;
  instalarActualizacion?(): boolean;
  reiniciarLector?(): void;
  abrirInicioAutomatico?(): void;
};
export type EstadoApp = {
  version: string; modelo: string; conectado: boolean; errorLlave: string; permiso: boolean; pendientes: number;
  bloqueo: boolean; bloqueoDisponible: boolean;
  /** Android tiene conectado el lector (le está pasando las notificaciones). Ausente en versiones viejas de la app. */
  escuchando?: boolean; vistas?: number; ultimaVista?: number; fabricante?: string;
  /** Por app: cuántas notificaciones vio, cuántas con plata, cuántas mandó y qué pasó con la última (nunca el texto). */
  versionCodigo?: number;
  actualizacion?: { puedeInstalar: boolean; publicada: number; descargada: boolean };
  diagnostico?: { paquete: string; nombre: string; vistas: number; plata?: number; enviadas?: number; motivo: string; ultima: number }[];
  apps: { paquete: string; nombre: string; activa: boolean }[];
  historial: { fecha: number; app: string; resumen: string; estado: string }[];
};

declare global {
  interface Window { PilasApp?: AppPilas }
}

export const appNativa = (): AppPilas | null => (typeof window !== 'undefined' && window.PilasApp ? window.PilasApp : null);

function leer(): EstadoApp | null {
  try {
    const app = appNativa();
    return app ? (JSON.parse(app.estado()) as EstadoApp) : null;
  } catch {
    return null;
  }
}

/** Estado del celular, que se refresca al volver de Ajustes (la app avisa con "pilas-volvio"). */
export function useApp() {
  const [e, setE] = useState<EstadoApp | null>(null);
  const [enApp, setEnApp] = useState(false);
  const refrescar = useCallback(() => setE(leer()), []);
  useEffect(() => {
    setEnApp(Boolean(appNativa()));
    refrescar();
    const al = () => refrescar();
    window.addEventListener('pilas-volvio', al);
    document.addEventListener('visibilitychange', al);
    const t = setInterval(al, 8000);
    return () => { window.removeEventListener('pilas-volvio', al); document.removeEventListener('visibilitychange', al); clearInterval(t); };
  }, [refrescar]);
  return { enApp, e, refrescar };
}

/** Crea la llave de este celular en tu Pilas, se la da a la app y abre el permiso si falta. */
async function activar(e: EstadoApp): Promise<string | null> {
  const app = appNativa();
  if (!app) return 'Abre Pilas desde la app de Android.';
  // Con todo en el celular no hay a dónde conectarse: solo se prende
  const llave = LOCAL ? '' : (await conectarCelular(e.modelo || 'Celular Android')).llave;
  if (!app.conectar(llave)) return 'La app no aceptó la conexión. Ciérrala y ábrela otra vez.';
  if (!e.permiso) app.abrirPermiso();
  return null;
}

const MOTIVOS: Record<string, string> = {
  enviada: LOCAL ? 'la leyó Pilas' : 'la mandó a tu Pilas',
  sin_plata: 'no traía plata',
  no_es_banco: 'no es un banco y no decía un pago claro',
  sistema: 'es del celular o de un juego, nunca se lee',
  resumen_sin_plata: 'resumen sin plata',
  repetida: 'repetida, no se duplicó',
  apagada: 'apagaste esta app',
  sin_conectar: 'falta activar el registro',
  vieja: 'era de hace más de 2 días',
  chat: 'es un chat, se ignora',
  fija: 'notificación fija, se ignora',
};

const ESTADOS: Record<string, string> = {
  registrado: 'Registrado',
  repetida: 'Ya había llegado por otro lado: no se duplicó',
  ya_registrado: 'Ya lo habías anotado: no se duplicó',
  no_es_movimiento: 'No era un movimiento',
  ignorada: 'No se anotó',
  por_confirmar: 'Tenía dudas: te pregunté antes de anotarla',
  limite: 'Demasiadas en una hora',
};

const hace = (ms: number) => {
  const min = Math.round((Date.now() - ms) / 60_000);
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} días`;
};
const CAPAS = /xiaomi|redmi|poco|huawei|honor|oppo|realme|oneplus|vivo|iqoo|samsung/;

const hora = (ms: number) => new Date(ms).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Tarjeta "Registro automático" cuando estás dentro de la app: activar, permiso, probar, apps y últimos avisos. */
export function EsteCelular({ avisar, e, refrescar }: { avisar: (m: string) => void; e: EstadoApp; refrescar: () => void }) {
  const [pendiente, iniciar] = useTransition();
  const [prueba, setPrueba] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const al = (ev: Event) => {
      const d = (ev as CustomEvent<{ ok: boolean; codigo: number; resumen: string }>).detail;
      setPrueba(d.ok ? `✓ Funciona. Así la leería: ${d.resumen}` : d.codigo === 401 ? 'La llave ya no sirve: actívalo otra vez.' : 'No pude llegar a tu Pilas. ¿Hay internet?');
      refrescar();
    };
    window.addEventListener('pilas-prueba', al);
    return () => window.removeEventListener('pilas-prueba', al);
  }, [refrescar]);

  const activo = e.conectado && e.permiso && !e.errorLlave;
  const app = appNativa()!;

  return (
    <article className="conexion celular">
      <header className="conexion-cab">
        <span className="conexion-ico verde" aria-hidden><Zap size={20} /></span>
        <div>
          <h3>Registro automático</h3>
          <p>Pilas lee las notificaciones de tus bancos en este celular (Nequi, Bancolombia, Nu, SMS, correo…) y registra cada compra sola, sin duplicar.</p>
        </div>
      </header>

      {!e.conectado || e.errorLlave ? (
        <>
          {e.errorLlave && <p className="error">{e.errorLlave}</p>}
          <button className="btn primario" disabled={pendiente} onClick={() => iniciar(async () => {
            setError((await activar(e)) ?? '');
            refrescar();
          })}>
            <Zap size={16} aria-hidden /> {pendiente ? 'Activando…' : 'Activar registro automático'}
          </button>
          {error && <p className="error">{error}</p>}
        </>
      ) : !e.permiso ? (
        <>
          <p className="ia-estado"><b className="neg">Falta un paso:</b> darle permiso a Pilas para leer las notificaciones.</p>
          <button className="btn primario" onClick={() => app.abrirPermiso()}><Settings size={16} aria-hidden /> Dar permiso</button>
          <p className="nota">
            Activa <b>Pilas</b> en la lista y vuelve. Si Android dice <i>Configuración restringida</i>:
            {' '}<button className="enlace" onClick={() => app.abrirAjustesApp()}>abre los ajustes de la app</button>, toca ⋮ arriba a la derecha → <b>Permitir configuración restringida</b>, y vuelve a intentar.
          </p>
        </>
      ) : (
        <>
          <p className="ia-estado"><Check size={16} aria-hidden className="pos" /> <b className="pos">Activo en este celular</b>{e.pendientes > 0 ? <> · {e.pendientes} {LOCAL ? 'por leer' : 'por mandar (sin internet)'}</> : null}</p>
          {e.escuchando === false ? (
            <div className="aviso-lector">
              <b>Android todavía no le está pasando las notificaciones a Pilas.</b>
              <p>{CAPAS.test(e.fabricante ?? '') ? 'En tu celular pasa casi siempre por el ahorro de batería. Haz esto y vuelve aquí:' : 'Haz esto y vuelve aquí:'}</p>
              <ol>
                {app.abrirInicioAutomatico && <li><button className="enlace" onClick={() => app.abrirInicioAutomatico!()}>Activa el inicio automático de Pilas</button></li>}
                <li><button className="enlace" onClick={() => app.abrirAjustesApp()}>En los ajustes de Pilas → Ahorro de batería → Sin restricciones</button></li>
                {app.reiniciarLector && <li><button className="enlace" onClick={() => { app.reiniciarLector!(); setTimeout(refrescar, 2500); avisar('Reiniciando el lector…'); }}>Reiniciar el lector</button></li>}
              </ol>
            </div>
          ) : e.escuchando ? (
            <p className="nota">Escuchando: ha visto {e.vistas ?? 0} {e.vistas === 1 ? 'notificación' : 'notificaciones'}{e.ultimaVista ? `, la última ${hace(e.ultimaVista)}` : ''}. {LOCAL ? 'Ninguna sale del celular' : 'Solo las de plata salen del celular'}; si no es de un banco, te pregunta antes de anotar.</p>
          ) : null}
          <div className="invitacion-botones">
            <button className="btn chico" onClick={() => { setPrueba('Probando…'); app.probar(); }}>Probar</button>
            {app.leerActuales && (
              <button className="btn chico" onClick={() => {
                const n = app.leerActuales!();
                avisar(n < 0 ? 'Android aún no conectó el lector: sigue los pasos de arriba' : n ? `Encontré ${n} ${n === 1 ? 'notificación' : 'notificaciones'} de plata` : 'No hay notificaciones de plata en la barra');
                setTimeout(refrescar, 2500);
              }}>Leer las que están en la barra</button>
            )}
          </div>
          {prueba && <p className="nota">{prueba}</p>}
        </>
      )}

      {e.apps.length > 0 && (
        <details className="celular-apps">
          <summary>Apps que mandan movimientos ({e.apps.filter((a) => a.activa).length})</summary>
          <ul className="conexion-lista">
            {e.apps.map((a) => (
              <li key={a.paquete}>
                <span><b>{a.nombre}</b><small>{a.activa ? 'Se registra' : 'Apagada'}</small></span>
                <label className="interruptor mini">
                  <input type="checkbox" defaultChecked={a.activa} onChange={(ev) => { app.cambiarApp(a.paquete, ev.currentTarget.checked); refrescar(); }} aria-label={`Leer ${a.nombre}`} />
                </label>
              </li>
            ))}
          </ul>
          <p className="sub">Apaga las que no sean de tus bancos.</p>
        </details>
      )}

      {e.diagnostico && e.diagnostico.length > 0 && (
        <details className="celular-apps">
          <summary>Lo que ve Pilas en cada app</summary>
          <ul className="conexion-lista">
            {e.diagnostico.map((d) => (
              <li key={d.paquete}>
                <span>
                  <b>{d.nombre}</b>
                  <small>
                    {d.vistas} {d.vistas === 1 ? 'notificación' : 'notificaciones'} · {d.plata ?? 0} con plata · {d.enviadas ?? 0} {LOCAL ? 'leídas' : 'mandadas'}
                    {' · '}la última {hace(d.ultima)}: {MOTIVOS[d.motivo] ?? d.motivo}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <p className="sub">Solo se cuentan; el texto de las que no son de plata no se guarda.</p>
        </details>
      )}

      {e.historial.length > 0 && (
        <details className="celular-apps">
          <summary>Últimos avisos</summary>
          <ul className="conexion-lista">
            {e.historial.map((h, i) => (
              <li key={i}>
                <span>
                  <b>{h.resumen || h.app}</b>
                  <small>{hora(h.fecha)} · {h.app} · {ESTADOS[h.estado] ?? h.estado}</small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="celular-extra">
        {!LOCAL && e.bloqueoDisponible && (
          <label className="interruptor">
            <input type="checkbox" defaultChecked={e.bloqueo} onChange={(ev) => { app.bloqueo(ev.currentTarget.checked); avisar(ev.currentTarget.checked ? 'Pilas pedirá tu huella al abrir' : 'Pilas ya no pedirá la huella'); }} />
            <span><b><Fingerprint size={15} aria-hidden /> Pedir huella al abrir Pilas</b><small>Con tu huella, rostro o el PIN del celular.</small></span>
          </label>
        )}
        {activo && (
          <button className="enlace" onClick={() => app.abrirBateria()}><BatteryCharging size={14} aria-hidden /> Si deja de registrar, quita la optimización de batería</button>
        )}
        {e.conectado && (
          <button className="enlace neg" onClick={async () => { app.desconectar(); refrescar(); avisar('Registro automático apagado en este celular'); }}>
            <X size={14} aria-hidden /> Apagar el registro automático
          </button>
        )}
        {!LOCAL && <Actualizaciones e={e} app={app} avisar={avisar} refrescar={refrescar} />}
        {!LOCAL && <small className="sub">Pilas para Android {e.version} · {e.modelo}</small>}
      </div>
    </article>
  );
}

/** La app se actualiza sola: permiso de una vez, estado y "buscar ahora". */
export function Actualizaciones({ e, app, avisar, refrescar }: { e: EstadoApp; app: AppPilas; avisar: (m: string) => void; refrescar: () => void }) {
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const al = (ev: Event) => {
      const d = (ev as CustomEvent<{ lista: boolean; publicada: number }>).detail;
      setBuscando(false);
      avisar(d.lista ? 'Hay una versión nueva: se instala cuando salgas de la app' : 'Ya tienes la última versión');
      refrescar();
    };
    window.addEventListener('pilas-actualizacion', al);
    return () => window.removeEventListener('pilas-actualizacion', al);
  }, [avisar, refrescar]);
  if (!e.actualizacion || !app.buscarActualizacion) return null;
  const a = e.actualizacion;
  return (
    <div className="actualizaciones">
      {!a.puedeInstalar ? (
        <>
          <p className="nota"><b>Actualizaciones automáticas:</b> dale permiso a Pilas una sola vez para instalar sus propias versiones nuevas (solo instala las firmadas con su misma llave).</p>
          <button className="btn chico primario" onClick={() => app.permitirActualizaciones?.()}>Activar actualizaciones automáticas</button>
        </>
      ) : a.descargada ? (
        <>
          <p className="nota"><b>Versión nueva lista.</b> Se instala sola cuando salgas de la app.</p>
          <button className="btn chico" onClick={() => { if (!app.instalarActualizacion?.()) avisar('No se pudo instalar ahora; se intenta al salir de la app'); }}>Instalar ahora</button>
        </>
      ) : (
        <p className="nota">✓ Pilas se actualiza sola. <button className="enlace" disabled={buscando} onClick={() => { setBuscando(true); app.buscarActualizacion!(); }}>{buscando ? 'Buscando…' : 'Buscar ahora'}</button></p>
      )}
    </div>
  );
}

/** En el inicio, dentro de la app: una sola invitación a activar el registro automático. */
export function InvitacionRegistro({ avisar }: { avisar: (m: string) => void }) {
  const { enApp, e, refrescar } = useApp();
  const [oculta, setOculta] = useState(true);
  const [pendiente, iniciar] = useTransition();
  useEffect(() => {
    try { setOculta(localStorage.getItem('invitacion-registro') === 'no'); } catch { setOculta(false); }
  }, []);
  if (!enApp || !e || oculta || (e.conectado && e.permiso && !e.errorLlave)) return null;
  const faltaPermiso = e.conectado && !e.permiso && !e.errorLlave;
  return (
    <aside className="invitacion-registro" aria-label="Registro automático">
      <span className="conexion-ico verde" aria-hidden><Smartphone size={20} /></span>
      <div>
        <b>{faltaPermiso ? 'Falta un paso para registrar solo' : 'Que tus compras se registren solas'}</b>
        <p>{faltaPermiso ? 'Dale permiso a Pilas para leer las notificaciones del banco.' : 'Pilas lee las notificaciones de tus bancos y anota cada compra, sin duplicar.'}</p>
        <div className="invitacion-botones">
          <button className="btn chico primario" disabled={pendiente} onClick={() => iniciar(async () => {
            if (faltaPermiso) appNativa()?.abrirPermiso();
            else {
              const err = await activar(e);
              if (err) avisar(err);
            }
            refrescar();
          })}>{pendiente ? 'Activando…' : faltaPermiso ? 'Dar permiso' : 'Activar'}</button>
          <button className="btn chico" onClick={() => { try { localStorage.setItem('invitacion-registro', 'no'); } catch {} setOculta(true); }}>Ahora no</button>
        </div>
      </div>
    </aside>
  );
}

