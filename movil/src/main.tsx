import '@fontsource-variable/manrope';
import '../../app/globals.css';
import './movil.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../components/App';
import { leerRespaldo } from '../../lib/respaldo';
import { Bienvenida } from './Bienvenida';
import { alCambiar } from './cambios';
import { cargar, ultimaFoto, type Datos } from './cargar';
import { deCero, describir, empezar, restaurar, yaEmpezo } from './copias';
import { borrarBase, guardarYa } from './motor';
import { leerRespaldoGuardado, lista } from './nativo';
import * as solo from './solo';

function Raiz() {
  const [datos, setDatos] = useState<Datos | null>(() => (yaEmpezo() ? ultimaFoto() : null));
  // La bienvenida no espera a la base: se ve de una mientras termina de abrir
  const [nueva, setNueva] = useState(() => !yaEmpezo());
  const [error, setError] = useState<string | null>(null);
  const turno = useRef(0);
  /** Ya empezaste a llenar la bienvenida: no se quita aunque ya haya cuentas. */
  const enBienvenida = useRef(false);

  const leer = useCallback(async () => {
    const yo = ++turno.current;
    try {
      const d = await cargar();
      if (yo !== turno.current) return; // ya hay una lectura más nueva en camino
      const vacia = !d.cuentas.length && !d.gastos.length && !d.ingresos.length;
      if (!vacia) empezar();
      // Vacía pero con una copia guardada: el celular borró los datos de la app. Se ofrece traerlos.
      if (vacia && yaEmpezo() && !deCero() && leerRespaldoGuardado()) setNueva(true);
      if (!vacia && !enBienvenida.current) setNueva(false);
      setDatos(d);
      setError(null);
    } catch (e) {
      console.error('No pude leer los datos', e);
      if (yo === turno.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    leer();
    const deja = alCambiar(leer);
    window.addEventListener('popstate', leer);
    window.addEventListener('pilas-volvio', leer);
    return () => { deja(); window.removeEventListener('popstate', leer); window.removeEventListener('pilas-volvio', leer); };
  }, [leer]);

  if (error && !datos && !enBienvenida.current) return <Danada detalle={error} reintentar={leer} />;
  if (nueva) return <Bienvenida alEmpezar={() => { enBienvenida.current = true; }} terminar={() => { enBienvenida.current = false; setNueva(false); leer(); solo.leerCola().catch(console.error); }} />;
  if (!datos) return <div className="abriendo"><img src="/logo-192.png" alt="" width={76} height={76} /><p>Abriendo tu Pilas…</p></div>;
  return <App {...datos} />;
}

/** La base no abrió: se puede reintentar o volver a la última copia guardada en el celular. */
function Danada({ detalle, reintentar }: { detalle: string; reintentar: () => void }) {
  const [copia] = useState(() => leerRespaldo(leerRespaldoGuardado()));
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState('');
  return (
    <main className="bienvenida">
      <img src="/logo-192.png" alt="" width={72} height={72} />
      <h1>No pude abrir tus datos</h1>
      <p>Cierra otras apps y vuelve a intentar. Tus datos no se han borrado.</p>
      <button className="btn primario grande" onClick={reintentar}>Reintentar</button>
      {copia && (
        <>
          <p className="nota">Si sigue igual, puedes volver a la última copia guardada: {describir(copia)}.</p>
          <button className="btn grande" disabled={ocupado} onClick={async () => {
            setOcupado(true);
            setFallo('');
            try { await borrarBase(); await restaurar(copia); reintentar(); } catch (e) { setFallo(e instanceof Error ? e.message : 'No se pudo.'); } finally { setOcupado(false); }
          }}>{ocupado ? 'Restaurando…' : 'Restaurar esa copia'}</button>
        </>
      )}
      {fallo && <p className="error" role="alert">{fallo}</p>}
      <details className="sub"><summary>Detalle</summary><code>{detalle}</code></details>
    </main>
  );
}

// Lo que Android puede pedir, con la app abierta o cerrada
(window as unknown as { PilasLocal: object }).PilasLocal = {
  cola: () => solo.leerCola(),
  dia: () => solo.dia(),
  boton: (clave: string, dato: string) => solo.boton(clave, dato),
  copiar: () => solo.copiar(),
  /** Android lo pide cuando sales de la app. */
  guardar: () => guardarYa(),
  probar: () => solo.probar(),
  /** Tocaste una notificación. Si las pantallas aún no están, el chat se abre apenas aparezcan. */
  abrirChat: () => { sessionStorage.setItem('pilas-abrir-chat', '1'); window.dispatchEvent(new Event('pilas-chat')); },
};

createRoot(document.getElementById('raiz')!).render(<Raiz />);
solo.cuidarCopias();
solo.leerCola().catch(console.error);
lista();
