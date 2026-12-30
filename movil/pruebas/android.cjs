// La app en un Android de verdad (emulador de GitHub Actions; también sirve con un celular conectado por USB):
//   node movil/pruebas/android.cjs pilas-debug.apk [carpeta para capturas]
const { _android } = require('playwright-core');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const [APK, FOTOS = 'fotos'] = process.argv.slice(2);
const PKG = 'co.pilas.lector.prueba', LECTOR = `${PKG}/co.pilas.lector.LectorService`;
fs.mkdirSync(FOTOS, { recursive: true });

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6 });
const sh = (c) => adb('shell', c);
const intento = (f, si_no = '') => { try { return f(); } catch { return si_no; } };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const paso = (t) => console.log(`✓ ${t}`);
const foto = (n) => fs.writeFileSync(path.join(FOTOS, `${n}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
const avisos = () => sh('dumpsys notification --noredact').split('NotificationRecord(').filter((x) => x.includes(`pkg=${PKG}`)).join('\n');
const cola = () => intento(() => sh(`run-as ${PKG} cat files/cola.json`), '[]');
const pid = () => intento(() => sh(`pidof ${PKG}`)).trim();

async function hasta(que, f, ms = 60_000) {
  const fin = Date.now() + ms;
  for (;;) {
    const r = await Promise.resolve().then(f).catch(() => null);
    if (r) return r;
    if (Date.now() > fin) throw new Error(`No pasó a tiempo: ${que}`);
    await dormir(700);
  }
}
/** Toca algo de la pantalla del celular (fuera de la página) por su texto. */
async function tocar(texto, ms = 20_000) {
  const caja = await hasta(`ver "${texto}" en la pantalla`, () => {
    sh('uiautomator dump /sdcard/v.xml');
    const x = sh('cat /sdcard/v.xml');
    const n = x.split('<node ').find((l) => new RegExp(`(text|content-desc)="${texto}"`, 'i').test(l));
    return n && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n);
  }, ms);
  const [a, b, c, d] = caja.slice(1).map(Number);
  sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`);
}

(async () => {
  const [cel] = await _android.devices();
  assert.ok(cel, 'no hay un Android conectado');
  cel.setDefaultTimeout(60_000);
  const pagina = async () => {
    const w = await cel.webView({ pkg: PKG }, { timeout: 90_000 });
    const p = await w.page();
    p.setDefaultTimeout(45_000);
    return p;
  };
  const abrir = () => sh(`am start -W -n ${PKG}/co.pilas.lector.MainActivity`);
  /** Cuánto tardan los guardados en este Android: el primero lleva la base completa. */
  const guardados = (p) => p.evaluate(() => performance.getEntriesByName('pilas-guardar').map((x) => `${Math.round(x.duration)}ms/${Math.round(x.detail.peso / 1024)}KB`).join(' '));
  /** De cada compra (ms): cuánto tardó Android en mostrarla, cuánto esperó en la fila y cada parte de la lectura. */
  const lecturas = (p) => p.evaluate(() => performance.getEntriesByName('pilas-leer').map((x) => JSON.stringify(x.detail).replaceAll('"', '')).join(' '));
  /** Qué tan ocupado está el aparato: cuadros por segundo, demora de un temporizador y quién usa el procesador. */
  const pulso = async (p, donde) => {
    const r = await p.evaluate(() => new Promise((ok) => {
      const t0 = performance.now();
      let cuadros = 0, peor = 0, antes = t0;
      const cuadro = () => { cuadros++; if (performance.now() - t0 < 3000) requestAnimationFrame(cuadro); };
      requestAnimationFrame(cuadro);
      const reloj = () => {
        const a = performance.now();
        peor = Math.max(peor, a - antes);
        antes = a;
        if (a - t0 < 3000) return setTimeout(reloj, 10);
        const vivas = document.getAnimations().filter((x) => x.playState === 'running').length;
        ok(`${Math.round(cuadros / 3)} cuadros/s, pausa más larga ${Math.round(peor)} ms, ${vivas} animaciones`);
      };
      reloj();
    }));
    const top = intento(() => sh('top -b -q -n 2 -d 2 -m 6 -o %CPU,ARGS')).split('\n').map((l) => l.trim().slice(0, 60)).filter((l) => /^\d/.test(l)).slice(-6).join(' · ');
    console.log(`  pulso ${donde}: ${r}`);
    console.log(`  procesador: ${top}`);
  };
  let abierta = null;
  const tiene = (p, re) => p.evaluate((x) => new RegExp(x, 'i').test(localStorage.getItem('pilas-foto') ?? ''), re.source);

  try {
    // 1. Instalar y primera vez
    adb('install', '-r', APK);
    sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    sh(`cmd notification allow_listener ${LECTOR}`);
    const t = Date.now();
    abrir();
    let p = await pagina();
    abierta = p;
    console.log('  WebView:', /Chrome\/(\d+)/.exec(await p.evaluate(() => navigator.userAgent))?.[1]);
    await p.getByRole('button', { name: 'Empezar' }).waitFor();
    console.log(`  se ve en ${Date.now() - t} ms`);
    await dormir(800); foto('1-bienvenida');
    await p.getByRole('button', { name: 'Empezar' }).click();
    for (const b of ['Nequi', 'Bancolombia']) await p.getByRole('button', { name: b, exact: true }).click();
    await p.getByLabel('Cuánto hay en Nequi').fill('200000');
    await p.getByLabel('Cuánto hay en Bancolombia').fill('900000');
    foto('2-cuentas');
    await p.getByRole('button', { name: 'Continuar' }).click();
    await p.getByRole('button', { name: 'Abrir Pilas' }).click();
    await p.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    await dormir(1500); foto('3-inicio');
    paso('instalar, primera vez y adentro');

    // 2. Un SMS del banco con la app abierta
    console.log('  guardados:', await guardados(p));
    await pulso(p, 'en el inicio');
    const sms = Date.now();
    adb('emu', 'sms', 'send', '85540', 'Bancolombia: Compraste $32.500 en EXITO CALI con tu T.Deb *1234');
    // La app de Mensajes del emulador, recién prendida, a veces tarda en mostrar el SMS: eso no es de Pilas
    await hasta('que Mensajes muestre el SMS', () => sh('dumpsys notification --noredact').includes('EXITO CALI'), 90_000);
    console.log(`  Mensajes lo mostró a los ${Date.now() - sms} ms`);
    await hasta('anotar el SMS', () => tiene(p, /EXITO/), 20_000);
    console.log(`  anotado en ${Date.now() - sms} ms`);
    console.log('  lecturas:', await lecturas(p));
    await hasta('avisar que lo anotó', () => /EXITO/i.test(avisos()), 20_000);
    const visto = Date.now();
    await p.getByText('Llevas $32.500').waitFor({ timeout: 15_000 });
    console.log(`  la pantalla se refresca sola (${Date.now() - visto} ms después)`);
    await dormir(800); foto('4-sms-abierta');
    paso('SMS del banco con la app abierta: anotado y avisado');

    // 3. Con la app cerrada del todo: Android vuelve a prender solo el lector
    sh('input keyevent BACK');
    await dormir(2500);
    const antes = pid();
    intento(() => sh(`run-as ${PKG} kill -9 ${antes}`));
    await hasta('que se cierre', () => pid() !== antes, 20_000);
    await hasta('que Android vuelva a prender el lector', () => pid(), 60_000);
    await dormir(3000);
    adb('emu', 'sms', 'send', '85540', 'Bancolombia: Compraste $18.900 en JUAN VALDEZ con tu T.Deb *1234');
    await hasta('avisar con la app cerrada', () => /JUAN VALDEZ/i.test(avisos()), 90_000);
    await hasta('que la fila quede vacía', () => cola().trim() === '[]', 30_000);
    assert.ok(!sh('dumpsys activity activities').split('\n').some((l) => /ResumedActivity/.test(l) && l.includes(PKG)), 'la app no se abrió');
    paso('SMS con la app cerrada: anotado y avisado sin abrirla');

    // 4. El botón de la notificación, sin abrir la app
    sh('cmd statusbar expand-notifications');
    await dormir(1500); foto('5-notificaciones');
    let aviso = await tocar('No era un gasto', 8_000).then(() => true, () => false);
    if (!aviso) { // plegada: se abre con la flechita
      for (let i = 0; i < 2; i++) { await tocar('Expand', 8_000).catch(() => {}); await dormir(1500); } // el grupo y después la primera
      foto('5b-desplegada');
      aviso = await tocar('No era un gasto', 8_000).then(() => true, () => false);
      if (!aviso) console.log('  en pantalla:', [...sh('cat /sdcard/v.xml').matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(' | ').slice(0, 1500));
    }
    if (aviso) {
      await hasta('la respuesta del botón', () => !/JUAN VALDEZ[\s\S]*No era un gasto/i.test(avisos()), 30_000);
      await dormir(1500); foto('6-respondida');
    } else console.log('::warning::No encontré el botón en la barra de notificaciones (puede estar plegada)');
    sh('cmd statusbar collapse');

    // 5. Abrir otra vez: todo sigue
    abrir();
    p = await pagina();
    await p.getByRole('button', { name: 'Registrar', exact: true }).waitFor();
    await hasta('ver el primer gasto', () => tiene(p, /EXITO/));
    if (aviso) { await hasta('que se haya borrado el segundo', async () => !(await tiene(p, /VALDEZ/)), 20_000); paso('botón de la notificación: borró el gasto sin abrir la app'); }
    else assert.ok(await tiene(p, /VALDEZ/));
    paso('abrir otra vez: los datos siguen');

    // 6. Chat, Atrás, la copia de seguridad y el modo oscuro
    await p.getByRole('button', { name: 'Chat con Pilas' }).click();
    await p.getByLabel('Escribe un gasto o una pregunta').fill('almuerzo 15 mil con nequi');
    await p.getByRole('button', { name: 'Enviar' }).click();
    await hasta('anotar desde el chat', () => tiene(p, /Almuerzo/));
    await dormir(800); foto('7-chat');
    sh('input keyevent BACK');
    await p.locator('.chat').waitFor({ state: 'detached' });
    await p.evaluate(() => window.PilasLocal.copiar());
    assert.match(sh(`run-as ${PKG} cat files/respaldo/pilas.json`).slice(0, 12), /^\{"pilas":1/);
    await p.evaluate(() => window.PilasLocal.dia());
    paso('chat, botón Atrás, copia de seguridad y aviso del día');
    sh('cmd uimode night yes');
    await dormir(4000); foto('8-oscuro');
    p = await pagina();
    await hasta('ponerse oscura con el celular', () => p.evaluate(() => document.documentElement.dataset.theme === 'dark'), 15_000);
    paso('tema oscuro automático');
    await p.getByRole('button', { name: 'Ajustes' }).click();
    await dormir(1200); foto('9-ajustes');
    sh('cmd uimode night no');

    // 7. Varias compras seguidas con la app abierta: todas, una sola vez y sin demorarse
    sh('input keyevent BACK');
    await dormir(4000);
    p = await pagina();
    await pulso(p, 'antes de la ráfaga');
    const tiendas = ['CARULLA', 'TERPEL', 'FARMATODO', 'CINEMARK', 'DOLLARCITY'];
    const rafaga = Date.now();
    for (const [i, x] of tiendas.entries()) {
      adb('emu', 'sms', 'send', '85540', `Bancolombia: Compraste $${21 + i}.700 en ${x} CALI con tu T.Deb *1234`);
      await dormir(2500);
    }
    await hasta('que se vea la última de la ráfaga', () => tiene(p, /DOLLARCITY/), 60_000);
    await hasta('que la fila quede vacía', () => cola().trim() === '[]', 30_000);
    console.log(`  ráfaga lista en ${Date.now() - rafaga} ms`);
    console.log('  lecturas:', await lecturas(p));
    await p.evaluate(() => window.PilasLocal.copiar());
    const todos = JSON.parse(sh(`run-as ${PKG} cat files/respaldo/pilas.json`)).tablas.gastos.map((g) => String(g.concepto).toUpperCase());
    for (const x of tiendas) assert.equal(todos.filter((c) => c.includes(x)).length, 1, `${x} debe estar una sola vez: ${todos.join(', ')}`);
    paso('cinco compras seguidas: todas anotadas una sola vez');
    console.log('todo bien en Android');
  } catch (e) {
    const resumen = String(e.message).split('\n')[0];
    console.log(`::error::${resumen}`);
    intento(() => foto('fallo'));
    const limite = (x) => Promise.race([x, dormir(8000).then(() => 'no contesta')]).catch((x2) => String(x2).slice(0, 300));
    if (abierta) {
      console.log('  guardados:', await limite(guardados(abierta)));
      console.log('  lecturas:', await limite(lecturas(abierta)));
      console.log('  la base contesta:', await limite(abierta.evaluate(() => window.PilasLocal.guardar().then(() => 'sí', (x) => String(x)))));
    }
    const registro = intento(() => adb('logcat', '-d', '-v', 'brief'));
    console.log('  motor:', intento(() => adb('logcat', '-d', '-v', 'time', '-s', 'Pilas')).split('\n').slice(-6).join(' | '));
    fs.writeFileSync(path.join(FOTOS, 'logcat.txt'), registro);
    fs.writeFileSync(path.join(FOTOS, 'avisos.txt'), intento(() => sh('dumpsys notification --noredact')));
    for (const l of registro.split('\n').filter((x) => /chromium.*CONSOLE|AndroidRuntime|onRenderProcessGone|LMK|lowmemorykiller/.test(x)).slice(-12)) console.log(`::error::${l.slice(0, 400)}`);
    console.log(`::error::fila: ${cola().slice(0, 400)} · pid ${pid()}`);
    process.exitCode = 1;
  } finally {
    await cel.close().catch(() => {});
    process.exit();
  }
})();
