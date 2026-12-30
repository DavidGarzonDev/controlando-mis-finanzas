// La app del celular completa en un navegador con tamaño de teléfono y un Android de mentiras:
//   npm run movil && node movil/pruebas/navegador.cjs [carpeta para capturas]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const APP = path.join(__dirname, '../../android/app/src/main/assets/app');
const FOTOS = process.argv[2];
const TIPOS = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2' };
// La misma regla de red que pone la app de Android (PaginaLocal.kt)
const CSP = /const val CSP = """([\s\S]*?)"""/.exec(fs.readFileSync(path.join(__dirname, '../../android/app/src/main/java/co/pilas/lector/PaginaLocal.kt'), 'utf8'))[1].replace(/\s+/g, ' ').trim();

const servidor = http.createServer((q, r) => {
  const f = path.join(APP, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TIPOS[path.extname(f)] ?? 'application/octet-stream', 'content-security-policy': CSP });
  fs.createReadStream(f).pipe(r);
});

/** El puente de Android, de mentiras: guarda en window.__android lo que la app le pide. */
function androidFalso() {
  const guardado = JSON.parse(localStorage.getItem('__android') ?? 'null') ?? { cola: [], leidas: [], avisos: [], respaldo: '', permiso: false };
  const a = (window.__android = guardado);
  const salvar = () => localStorage.setItem('__android', JSON.stringify(a));
  window.PilasApp = {
    estado: () => JSON.stringify({ version: '2.0', modelo: 'Prueba', conectado: true, errorLlave: '', permiso: a.permiso, pendientes: a.cola.length, bloqueo: true, bloqueoDisponible: true, escuchando: a.permiso, vistas: 3, ultimaVista: Date.now(), fabricante: 'xiaomi', apps: [{ paquete: 'com.nequi.MobileApp', nombre: 'Nequi', activa: true }], historial: [], actualizacion: { puedeInstalar: true, publicada: 0, descargada: false } }),
    conectar: () => true, desconectar() {}, abrirPermiso() { a.permiso = true; salvar(); window.dispatchEvent(new Event('pilas-volvio')); }, abrirAjustesApp() {}, abrirBateria() {}, cambiarApp() {}, bloqueo() {}, pintar() {},
    probar: () => window.PilasLocal.probar(), leerActuales: () => 0, buscarActualizacion() {}, reiniciarLector() {}, abrirInicioAutomatico() {},
    cola: () => JSON.stringify(a.cola), leida(id, estado, resumen, silenciar) { a.leidas.push({ id, estado, resumen, silenciar }); a.cola = a.cola.filter((x) => x.id !== id); salvar(); }, fallo(id) { a.fallos = (a.fallos ?? 0) + 1; salvar(); },
    avisar(x) { a.avisos.push(JSON.parse(x)); salvar(); }, guardarRespaldo(j) { a.respaldo = j; a.cuando = Date.now(); salvar(); return true; }, leerRespaldo: () => a.respaldo, infoRespaldo: () => String(a.cuando ?? 0),
    guardarArchivo(n, t, x) { a.archivo = { n, t, x }; return true; }, puedeAvisar: () => true, pedirAvisar() {}, lista() {}, hecho() {}, sitioAnterior: () => a.sitio ?? '', leerTraido: () => a.traido ?? '', borrarTraido() { a.traido = ''; }, traerDe(s) { a.pedido = s; a.traido = a.nube; window.dispatchEvent(new CustomEvent('pilas-traido', { detail: { ok: Boolean(a.nube), motivo: 'No encontré esa Pilas' } })); },
  };
}

(async () => {
  await new Promise((r) => servidor.listen(0, r));
  const url = `http://localhost:${servidor.address().port}/`;
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'pilas-'));
  const c = await chromium.launchPersistentContext(perfil, { viewport: { width: 390, height: 844 }, deviceScaleFactor: FOTOS ? 2 : 1, isMobile: true, hasTouch: true, colorScheme: 'light', locale: 'es-CO', timezoneId: 'America/Bogota' });
  c.setDefaultTimeout(8_000);
  await c.addInitScript(androidFalso);
  const errores = [];
  let p;
  const abrir = async () => {
    p = await c.newPage();
    p.on('pageerror', (e) => errores.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errores.push(m.text()); });
    await p.goto(url);
  };
  const foto = async (n) => { if (FOTOS) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(FOTOS, `${n}.png`) }); } };
  const sinDesborde = async (n) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: se sale de la pantalla`);
  const android = () => p.evaluate(() => window.__android);
  const paso = (t) => console.log(`✓ ${t}`);

  try {
    // 1. Primera vez
    let t = Date.now();
    await abrir();
    await p.getByRole('button', { name: 'Empezar' }).waitFor();
    console.log(`  primera vez (crea la base): ${Date.now() - t} ms`);
    await foto('1-bienvenida'); await sinDesborde('bienvenida');
    await p.getByRole('button', { name: 'Empezar' }).click();
    await p.getByRole('button', { name: 'Nequi' }).click();
    await p.getByRole('button', { name: 'Nu', exact: true }).click();
    await p.getByLabel('Cuánto hay en Nequi').fill('200000');
    await p.getByLabel('Cuánto hay en Nu').fill('1000000');
    await p.getByLabel('Cuánto hay en Efectivo').fill('50000');
    assert.equal(await p.getByLabel('Cuánto hay en Nu').inputValue(), '1.000.000');
    await foto('2-cuentas'); await sinDesborde('cuentas');
    await p.getByRole('button', { name: 'Continuar' }).click();
    await p.getByRole('button', { name: 'Dar permiso' }).waitFor();
    await foto('3-permiso');
    await p.getByRole('button', { name: 'Dar permiso' }).click();
    await p.getByRole('button', { name: 'Abrir Pilas' }).click();
    await p.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    paso('primera vez: cuentas, permiso y adentro');

    // Abrir el chat desde una notificación
    await p.evaluate(() => window.PilasLocal.abrirChat());
    await p.locator('.chat').waitFor();
    await p.goBack();
    await p.locator('.chat').waitFor({ state: 'detached' });

    // 2. Notificaciones que llegan solas
    await p.evaluate(async () => {
      const ahora = Date.now();
      window.__android.cola.push(
        { id: 'a1', texto: 'Nequi: Pagaste $15.000 en D1 SAS', app: 'Nequi', paquete: 'com.nequi.MobileApp', cuando: ahora },
        { id: 'a2', texto: 'Nequi: Pagaste $15.000 en D1 SAS', app: 'Mensajes', paquete: 'com.google.android.apps.messaging', cuando: ahora + 900 },
        { id: 'a3', texto: 'Uber: Pagaste $18.000 por tu viaje', app: 'Uber', paquete: 'com.ubercab', cuando: ahora },
        { id: 'a4', texto: 'Batería baja: queda 20 % de batería', app: 'Sistema', paquete: 'com.android.systemui', cuando: ahora },
      );
      await window.PilasLocal.cola();
    });
    let a = await android();
    assert.deepEqual(a.cola, [], 'la fila queda vacía');
    const estado = Object.fromEntries(a.leidas.map((x) => [x.id, x.estado]));
    console.log('  ', JSON.stringify(estado));
    assert.equal(estado.a1, 'registrado');
    assert.notEqual(estado.a2, 'registrado', 'la misma compra por SMS no se duplica');
    assert.equal(estado.a3, 'por_confirmar');
    assert.ok(!['registrado', 'por_confirmar'].includes(estado.a4), 'la batería no se anota');
    assert.equal(a.avisos.length, 2);
    console.log('  ', JSON.stringify(a.avisos));
    await p.getByText('¿Anoto este movimiento?').waitFor();
    await foto('4-inicio'); await sinDesborde('inicio');
    const pr = a.avisos.find((x) => x.clave === 'a3');
    await p.evaluate(([k, d]) => window.PilasLocal.boton(k, d), ['a3', pr.botones[0].dato]);
    await p.getByText('¿Anoto este movimiento?').waitFor({ state: 'detached' });
    paso('notificaciones: anota, no duplica, pregunta, ignora la batería y responde desde el aviso');

    // 3. Chat
    await p.getByRole('button', { name: 'Chat con Pilas' }).click();
    const escribir = async (x) => { await p.getByLabel('Escribe un gasto o una pregunta').fill(x); await p.getByRole('button', { name: 'Enviar' }).click(); await p.locator('.escribiendo').waitFor({ state: 'detached' }); };
    t = Date.now();
    await escribir('almuerzo 23 mil con nu');
    console.log(`  respuesta del chat: ${Date.now() - t} ms`);
    await p.getByText('Almuerzo').last().waitFor();
    await escribir('<b>hola</b> <img src=x onerror=alert()>');
    assert.equal(await p.locator('.chat img').count(), 0, 'lo que escribes no se vuelve HTML');
    await p.locator('.chat-menu').getByRole('button', { name: 'Hoy' }).click();
    await p.locator('.escribiendo').waitFor({ state: 'detached' });
    await foto('5-chat'); await sinDesborde('chat');
    await p.goBack();
    await p.locator('.chat').waitFor({ state: 'detached' });
    paso('chat: registra, responde, el menú funciona y Atrás lo cierra');

    // 4. Ajustes, copia en archivo y cambiar de mes
    await p.getByRole('button', { name: 'Ajustes' }).click();
    await foto('6-ajustes'); await sinDesborde('ajustes');
    await p.getByRole('button', { name: 'Probar', exact: true }).click();
    await p.getByText('Así la leería').waitFor();
    await p.getByRole('button', { name: 'Guardar en un archivo' }).click();
    await p.waitForFunction(() => window.__android.archivo);
    const archivo = (await android()).archivo;
    assert.deepEqual(JSON.parse(archivo.x).tablas.gastos.map((g) => g.monto).sort(), [15000, 18000, 23000], 'la copia trae los 3 gastos');
    await p.goBack();
    await p.locator('.ajustes').waitFor({ state: 'detached' });
    await p.getByRole('tab', { name: 'Movimientos' }).click();
    await foto('7-movimientos'); await sinDesborde('movimientos');
    await p.getByText('Excel').click();
    await p.waitForFunction(() => /csv/.test(window.__android.archivo.t));
    assert.match((await android()).archivo.x, /D1/i);
    await p.getByRole('tab', { name: 'Billetera' }).click(); await foto('8-billetera'); await sinDesborde('billetera');
    await p.getByRole('tab', { name: 'Plan' }).click(); await foto('9-plan'); await sinDesborde('plan');
    paso('ajustes, probar, copia en archivo, Excel y las cuatro pestañas');

    // 5. Un gasto con el formulario de siempre
    await p.getByRole('button', { name: 'Registrar', exact: true }).click();
    for (const t of '9000') await p.locator('.teclado').getByRole('button', { name: t, exact: true }).click();
    await p.locator('dialog input[name=concepto]').fill('Tinto');
    await p.locator('dialog button.primario').last().click();
    await p.waitForFunction(() => /Tinto/.test(localStorage.getItem('pilas-foto') ?? ''));
    await p.waitForTimeout(250); // lo que tarda en escribirse; después se mata la app sin avisarle
    paso('formulario de registrar');

    const g = await p.evaluate(() => performance.getEntriesByName('pilas-guardar').map((x) => ({ ms: Math.round(x.duration), kb: Math.round(x.detail.peso / 1024) })));
    const medio = (k) => g.map((x) => x[k]).sort((x, y) => x - y)[g.length >> 1];
    console.log(`  ${g.length} guardados: ${medio('ms')} ms y ${medio('kb')} KB (los normales); el primero ${g[0].ms} ms y ${g[0].kb} KB`);
    // 6. Cerrar la app y volver: todo sigue ahí
    await p.close();
    t = Date.now();
    await abrir();
    await p.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    const pintada = Date.now() - t;
    await p.evaluate(() => window.PilasLocal.copiar());
    console.log(`  volver a abrir: se ve en ${pintada} ms, base lista en ${Date.now() - t} ms`);
    const copia = JSON.parse((await android()).respaldo);
    assert.equal(copia.tablas.gastos.length, 4, 'los 4 gastos siguen después de cerrar');
    await p.close();
    paso('cerrar y abrir: no se pierde nada');

    // 7. En un celular lento (procesador 5 veces más lento)
    p = await c.newPage();
    const cd = await c.newCDPSession(p);
    await cd.send('Emulation.setCPUThrottlingRate', { rate: 5 });
    t = Date.now();
    await p.goto(url);
    await p.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    const vista = Date.now() - t;
    await p.evaluate(() => window.PilasLocal.copiar());
    console.log(`  celular lento: se ve en ${vista} ms, base lista en ${Date.now() - t} ms`);
    await p.close();

    // 8. Celular nuevo: aparece la copia y se restaura
    const respaldo = JSON.stringify(copia);
    const c2 = await chromium.launch();
    const p2 = await c2.newPage({ viewport: { width: 360, height: 640 }, colorScheme: 'dark' });
    p = p2;
    p2.on('pageerror', (e) => errores.push(e.message));
    await p2.addInitScript(androidFalso);
    await p2.addInitScript((r) => { if (!window.__android.respaldo) window.__android.respaldo = r; }, respaldo);
    await p2.goto(url);
    await p2.getByRole('button', { name: 'Usar estos datos' }).click();
    await p2.getByRole('button', { name: 'Dar permiso' }).click();
    await p2.getByRole('button', { name: 'Abrir Pilas' }).click();
    await p2.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    await foto('10-restaurada'); await sinDesborde('restaurada');
    assert.match(await p2.evaluate(() => localStorage.getItem('pilas-foto')), /Tinto/);
    paso('celular nuevo: encuentra la copia y queda igual');

    // 9. Traer los datos de la Pilas de internet; lo que llegó antes espera en la fila
    const c3 = await c2.newContext({ viewport: { width: 390, height: 844 } });
    p = await c3.newPage();
    p.on('pageerror', (e) => errores.push(e.message));
    await p.addInitScript(androidFalso);
    await p.addInitScript((r) => { const a = window.__android; if (!a.nube) { a.nube = r; a.sitio = 'https://mi-pilas.vercel.app'; a.cola.push({ id: 'z1', texto: 'Nequi: Pagaste $7.700 en CARULLA', app: 'Nequi', paquete: 'com.nequi.MobileApp', cuando: Date.now() }); } }, respaldo);
    await p.goto(url);
    await p.getByRole('button', { name: 'Traer mis datos' }).waitFor();
    await foto('11-traer'); await sinDesborde('traer');
    assert.equal((await android()).cola.length, 1, 'la compra espera a que termines');
    await p.getByRole('button', { name: 'Traer mis datos' }).click();
    await p.getByRole('button', { name: 'Usar estos datos' }).click();
    await p.getByRole('button', { name: 'Dar permiso' }).click();
    await p.getByRole('button', { name: 'Abrir Pilas' }).click();
    await p.waitForFunction(() => /CARULLA/i.test(localStorage.getItem('pilas-foto') ?? '') && window.__android.cola.length === 0);
    assert.match(await p.evaluate(() => localStorage.getItem('pilas-foto')), /Tinto/);
    await c2.close();
    paso('traer de internet: llegan los datos y después se lee lo que esperaba');

    assert.deepEqual(errores, [], 'sin errores en la consola');
    console.log('todo bien');
  } catch (e) {
    console.error('✗', e.message, '\nerrores de la página:', errores);
    if (FOTOS && p && !p.isClosed()) await p.screenshot({ path: path.join(FOTOS, 'fallo.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await c.close();
    servidor.close();
  }
})();
