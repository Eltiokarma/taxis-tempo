// El modo despacho con las dos pantallas abiertas a la vez, en Chromium: la
// central (carreras.html) habla por un micrófono de mentira y el conductor
// (conductor.html) desliza con el dedo. Servidor de verdad en el medio.
//
// Cuatro recorridos: taxi y mototaxi, cada uno con la central a 1366 y el
// conductor a 360, y al revés. Deja las capturas en `shots/carreras/`.
//
// Lo que se defiende: que la voz SUENE con el CSP puesto, que nunca se lea «es
// tuya» sin que el servidor lo haya confirmado, que sin red no diga LIBRE, y
// que los estados del mapa se distingan sin color.
const RAIZ = require('path').join(__dirname, '..');
const S = __dirname;
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const { chromium } = require('playwright-core');
const interceptarHttps = require('./cdn.js');

const DB = S + '/carreras-ui-test.db';
const P = 3197, API = `http://localhost:${P}`, CLAVE = 'clave-de-prueba';
const SHOT = S + '/shots/carreras';
const ENV = { ...process.env, PORT: String(P), DB_FILE: DB, DISPATCH_PASSWORD: 'despacho99', MODO: 'demo',
  STATE_INTERVAL_MS: '300', SIN_SENAL_MS: '6000', TILES_DIR: S + '/tiles-fixture' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const ok = (n, c, e) => {
  if (c !== true) fallas++;
  console.log((c === true ? '  ok   ' : '  FALLA') + '  ' + n + (e !== undefined && c !== true ? '  → ' + JSON.stringify(e) : ''));
};
async function hasta(cond, ms = 8000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond().catch(() => false)) return true; await sleep(80); }
  return false;
}
const pedir = (metodo, ruta, token, cuerpo) => fetch(API + ruta, {
  method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: cuerpo ? JSON.stringify(cuerpo) : undefined,
}).then(async r => ({ s: r.status, b: await r.json().catch(() => null) }));
const login = async (user) => (await pedir('POST', '/auth/login', null, { user, password: CLAVE })).b;
const consola = (...a) => execFileSync('node', [RAIZ + '/server/empresa.js', ...a], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });

const CENTRO = { lat: -15.4950, lng: -70.1330 };
const aMetros = (norte, este = 0) => ({ lat: CENTRO.lat + norte / 111320, lng: CENTRO.lng + este / 107270 });

async function empresa(id, tipo, letra, cuantas) {
  consola('alta', id, 'Empresa ' + tipo, '--ruta', id + '-F', '--despacho', id + '-C', '--clave', CLAVE, '--tipo', tipo);
  consola('gerencia', id, id + '-G', CLAVE);
  const g = (await login(id + '-G')).token;
  const v = [];
  for (let i = 1; i <= cuantas; i++) {
    v.push(`${letra}-0${i}`);
    await pedir('POST', '/admin/vehicles', g, { vehicleId: v[i - 1] });
    await pedir('POST', '/admin/users', g, { unitId: v[i - 1], name: ['Rosa Ticona', 'Elmer Ccama', 'Saturnino Choquehuanca', 'Ana Colque', 'Justo Huanca'][i - 1], password: CLAVE, vehicleId: v[i - 1] });
  }
  return { id, v, central: id + '-C' };
}

(async () => {
  for (const f of ['', '-wal', '-shm']) fs.rmSync(DB + f, { force: true });
  fs.mkdirSync(SHOT, { recursive: true });
  const servidor = spawn('node', [RAIZ + '/server/index.js'], { env: ENV, stdio: ['ignore', 'ignore', 'pipe'] });
  servidor.stderr.on('data', d => process.stderr.write('[srv] ' + d));
  for (let i = 0; i < 80; i++) { await sleep(200); try { await fetch(API + '/ping'); break; } catch {} }

  // La hoja común copia los colores del tema día del panel: que no se separen
  const dia = fs.readFileSync(RAIZ + '/project/despacho.html', 'utf8').split('\n  day: {')[1].split('\n  },')[0].toUpperCase();
  const raiz = fs.readFileSync(RAIZ + '/project/carreras-comun.css', 'utf8').split(':root {')[1].split('}')[0];
  const huerfanos = [...raiz.matchAll(/--([\w]+): (#[0-9A-F]{6})/gi)].filter(([, , c]) => c !== '#FFFFFF' && !dia.includes(c.toUpperCase())).map(x => x[1]);
  ok('los colores de carreras-comun.css salen del tema día', huerfanos.length === 0, huerfanos);
  const noche = fs.readFileSync(RAIZ + '/project/despacho.html', 'utf8').split('\n  night: {')[1].split('\n  },')[0].toUpperCase();
  const css = fs.readFileSync(RAIZ + '/project/carreras-comun.css', 'utf8'), deNoche = css.split('[data-tema=noche] {')[1].split('}')[0];
  const sueltos = [...deNoche.matchAll(/--([\w]+): (#[0-9A-F]{6})/gi)].filter(([, , c]) => !noche.includes(c.toUpperCase())).map(x => x[1]);
  ok('y los de noche, del tema noche', sueltos.length === 0, sueltos);
  const rojos = ['carreras.html', 'conductor.html', 'carreras-comun.css', 'carreras-comun.js'].flatMap(f => fs.readFileSync(RAIZ + '/project/' + f, 'utf8').split('\n').filter(l => /ff2d55/i.test(l)));
  ok('el rojo de emergencia está en un solo lugar: el SOS de noche', rojos.length === 1 && /--sos: #ff2d55/i.test(rojos[0]), rojos);

  const nav = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=user-gesture-required'] });
  const errores = [];
  async function abrir(pagina, ancho, geo) {
    const movil = ancho < 900;
    const ctx = await nav.newContext({ viewport: { width: ancho, height: movil ? 740 : 768 }, deviceScaleFactor: 2, isMobile: movil, hasTouch: movil,
      locale: 'es-PE', timezoneId: 'America/Lima', serviceWorkers: 'block',
      permissions: ['microphone', 'geolocation'], geolocation: geo ? { latitude: geo.lat, longitude: geo.lng, accuracy: 10 } : undefined });
    await interceptarHttps(ctx);
    const p = await ctx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', e => errores.push(`${pagina} ${ancho}: ${e.message}`));
    p.on('console', m => { if (/Content Security Policy|La voz no sonó|TypeError|ReferenceError/.test(m.text())) errores.push(`${pagina} ${ancho}: ${m.text().slice(0, 200)}`); });
    await p.goto(API + '/' + pagina, { waitUntil: 'domcontentloaded' });
    return p;
  }
  async function entrar(p, usuario) {
    await p.fill('input[name=usuario]', usuario); await p.fill('input[name=clave]', CLAVE);
    await p.click('#ingreso button');
  }
  const seLee = (p, sel, re, ms) => hasta(async () => re.test(await p.locator(sel).innerText()), ms);
  async function medir(p, donde) {
    const m = await p.evaluate(() => {
      const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'; };
      const chicos = [], fuera = [], dedos = [], cortados = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const el = w.currentNode.parentElement, t = w.currentNode.textContent.trim();
        if (!t || ['SCRIPT', 'STYLE'].includes(el.tagName) || !visible(el) || el.closest('.leaflet-container, .rapidas')) continue;   // las respuestas rápidas se deslizan de costado
        if (parseFloat(getComputedStyle(el).fontSize) < 12) chicos.push(t.slice(0, 30));
        const g = document.createRange(); g.selectNodeContents(w.currentNode);
        for (const r of g.getClientRects()) if (r.width && (r.left < -1 || r.right > innerWidth + 1)) fuera.push(t.slice(0, 30));
      }
      for (const el of document.querySelectorAll('button, input, select, a.liso')) if (visible(el) && (el.type === 'checkbox' ? el.closest('label') : el).getBoundingClientRect().height < 44) dedos.push(el.textContent.trim().slice(0, 30));
      for (const el of document.querySelectorAll('button, h1, h2, .pantalla p')) if (visible(el) && el.scrollWidth > el.clientWidth + 2) cortados.push(el.textContent.trim().slice(0, 30));
      return { sobra: Math.max(0, document.documentElement.scrollWidth - innerWidth), chicos, fuera, dedos, cortados };
    });
    ok(`${donde}: nada se sale, se corta ni queda chico`, !m.sobra && !(m.chicos.length + m.fuera.length + m.dedos.length + m.cortados.length), m);
  }
  const foto = async (p, nombre) => { await sleep(350); await p.screenshot({ path: `${SHOT}/${nombre}.png` }); await medir(p, nombre); };

  // Deslizar, con el dedo donde hay dedo y con el ratón donde no
  async function deslizar(p, parte) {
    const { width, height } = p.viewportSize(), y = height - 60, x0 = parte > 0 ? width * .1 : width * .9, pasos = 8;
    const cdp = p.viewportSize().width < 900 ? await p.context().newCDPSession(p) : null;
    const a = (i) => x0 + width * parte * i / pasos;
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= pasos; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a(i), y }] }); await sleep(15); }
      return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await p.mouse.move(x0, y); await p.mouse.down();
    for (let i = 1; i <= pasos; i++) { await p.mouse.move(a(i), y); await sleep(15); }
    return () => p.mouse.up();
  }

  async function recorrido(e, tipo, anchoCentral, anchoConductor) {
    const T = (n) => `[${tipo} ${anchoCentral}/${anchoConductor}] ${n}`, sello = `${tipo}-${anchoCentral}-${anchoConductor}`;
    const [A, B, MUDA, AUSENTE, OCUPADA] = e.v;
    const t = {}; for (const v of [B, MUDA, AUSENTE, OCUPADA]) t[v] = (await login(v)).token;
    const gps = (v, d) => pedir('POST', '/gps', t[v], { posiciones: [{ ...d, speed: 10, timestamp: Date.now() }], presencia: v === AUSENTE ? 'ausente' : 'ruta' });
    const lugar = { [B]: aMetros(650, 350), [MUDA]: aMetros(-500, 420), [AUSENTE]: aMetros(-350, -480), [OCUPADA]: aMetros(420, -520) };
    for (const v in lugar) { await pedir('POST', '/presencia', t[v], { estado: v === AUSENTE ? 'ausente' : 'ruta', motivo: v === AUSENTE ? 'manual' : undefined }); await gps(v, lugar[v]); }
    await pedir('POST', '/disponible', t[OCUPADA], { libre: false });
    const pulso = setInterval(() => { for (const v of [B, AUSENTE, OCUPADA]) gps(v, lugar[v]).catch(() => {}); }, 1500);

    // ── el conductor empieza turno ──
    const c = await abrir('conductor.html', anchoConductor, aMetros(260, -180));
    await entrar(c, A);
    await c.waitForSelector('#puerta:not([hidden])');
    ok(T('la puerta dice qué unidad es'), (await c.innerText('#p-unidad')) === A);
    await foto(c, sello + '-conductor-1-puerta');
    await c.click('#empezar');
    ok(T('empezar turno: LIBRE a pantalla completa'), await seLee(c, '#t-titulo', /^LIBRE$/));
    ok(T('el taxímetro del tablero dice sus horas y carreras de hoy'), await seLee(c, '#t-metro', /^\d+:\d\d\s*horas hoy\s*\d+\s*carreras$/), await c.innerText('#t-letrero'));
    ok(T('el letrero de techo está encendido'), /prendido/.test(await c.getAttribute('#t-letrero', 'class')));
    await foto(c, sello + '-conductor-2-libre');

    // ── la central ve quién está ──
    const k = await abrir('carreras.html', anchoCentral);
    await entrar(k, e.central);
    await k.waitForSelector('#app:not([hidden])');
    const estados = { [A]: 'libre', [B]: 'libre', [MUDA]: 'sinsenal', [AUSENTE]: 'ausente', [OCUPADA]: 'ocupada' };
    const vistos = () => k.evaluate(() => Object.fromEntries([...document.querySelectorAll('.marca-unidad .uni')].map(u => [u.textContent, { clase: u.classList[1], borde: getComputedStyle(u).borderTopStyle, radio: getComputedStyle(u).borderTopLeftRadius, dibujo: u.querySelector('svg').innerHTML }])));
    ok(T('el mapa muestra a cada una en su estado'), await hasta(async () => { const m = await vistos(); return Object.entries(estados).every(([v, x]) => m[v]?.clase === x); }, 15000), await vistos());
    const m = await vistos();
    ok(T('los cuatro estados se distinguen sin color: dibujo y borde'), new Set([A, MUDA, AUSENTE, OCUPADA].map(v => m[v].dibujo)).size === 4 && new Set([A, MUDA, AUSENTE, OCUPADA].map(v => m[v].borde + m[v].radio)).size === 4);
    ok(T('paso 1: pide tocar el mapa, sin escribir nada'), /Toca en el mapa/.test(await k.innerText('#paso')));
    await foto(k, sello + '-central-1-mapa');

    // ── toca, habla, manda ──
    const tocarMapa = async () => { const b = await k.locator('#mapa').boundingBox(); await k.mouse.click(b.x + b.width * .5, b.y + b.height * .5); };
    const hablar = async (ms) => {
      const b = await k.locator('#hablar').boundingBox();
      await k.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await k.mouse.down(); await sleep(ms); return () => k.mouse.up();
    };
    await tocarMapa();
    await k.waitForSelector('#hablar');
    let soltar = await hablar(250); await soltar();
    ok(T('un toque corto no manda nada: pide mantener apretado'), await seLee(k, '#paso', /corta|[Mm]antén apretado mientras/));
    await k.fill('#ref', 'Portón verde, frente al colegio');
    soltar = await hablar(1600);
    ok(T('mientras habla se ve cuánto queda'), /Quedan 1\d s/.test(await k.innerText('#hablar')), await k.innerText('#hablar'));
    await foto(k, sello + '-central-2-hablando');
    await soltar();
    ok(T('paso 3: la más cercana arriba, con su distancia'), await hasta(async () => (await k.locator('.mandar').first().getAttribute('data-manda')) === A && /\d+ m|km/.test(await k.locator('.mandar').first().innerText())), await k.innerText('#paso'));
    ok(T('y sólo las libres con señal'), JSON.stringify((await k.locator('.mandar').evaluateAll(x => x.map(b => b.dataset.manda))).sort()) === JSON.stringify([A, B].sort()));
    await foto(k, sello + '-central-3-mandar');
    await k.locator('.mandar').first().click();

    // ── suena ──
    await c.waitForSelector('#oferta:not([hidden])');
    ok(T('la voz suena sola, con el CSP puesto'), await hasta(() => c.evaluate(() => { const v = document.getElementById('voz'); return v.src.startsWith('data:audio/') && v.currentTime > .1 && !v.error; }), 5000), await c.evaluate(() => { const v = document.getElementById('voz'); return [v.src.slice(0, 40), v.currentTime, v.error && v.error.message, v.paused]; }));
    ok(T('la central ve a quién fue, que llegó y los segundos'), await hasta(async () => { const x = await k.innerText('#paso'); return x.includes(A) && /Le llegó al teléfono/.test(x) && /\b(1\d|20)\b/.test(x); }), await k.innerText('#paso'));
    ok(T('mientras suena no dice que sea suya'), !/tuya/i.test(await c.innerText('body')));
    await foto(c, sello + '-conductor-3-suena');
    await foto(k, sello + '-central-4-esperando');

    // ── deslizar poco no cuenta; a la izquierda la deja ──
    let soltarDedo = await deslizar(c, .4); await soltarDedo(); await sleep(400);
    ok(T('menos de medio ancho no contesta nada'), await c.isVisible('#oferta') && /Le suena a/.test(await k.innerText('#paso')));
    soltarDedo = await deslizar(c, -.7);
    ok(T('al pasar la mitad se ve qué va a pasar'), await c.evaluate(() => document.getElementById('oferta').className.includes('deja listo')), await c.evaluate(() => document.getElementById('oferta').className));
    await soltarDedo();
    ok(T('la dejó: vuelve la lista con la siguiente arriba'), await hasta(async () => /la dejó/.test(await k.innerText('#paso')) && (await k.locator('.mandar').first().getAttribute('data-manda')) === B), await k.innerText('#paso'));
    ok(T('el conductor sigue LIBRE'), await seLee(c, '#t-titulo', /^LIBRE$/));
    await foto(k, sello + '-central-5-vuelve');

    // ── a la siguiente, que también la deja; y otra vez a la primera ──
    await k.locator('.mandar').first().click();
    await hasta(async () => (await pedir('GET', '/mi-carrera', t[B])).b.oferta);
    const oB = (await pedir('GET', '/mi-carrera', t[B])).b.oferta;
    const rB = await pedir('POST', '/mi-carrera/responder', t[B], { ofertaId: oB.ofertaId, toma: false });
    ok(T('la segunda también la deja'), rB.s === 200, rB);
    await hasta(async () => (await k.locator('.mandar').count()) === 2);
    await k.locator(`.mandar[data-manda="${A}"]`).click();
    await c.waitForSelector('#oferta:not([hidden])');

    // ── la toma, pero la respuesta tarda: no se da por tomada ──
    let cortado = true;
    await c.route('**/mi-carrera/responder', r => cortado ? r.abort() : r.continue());
    soltarDedo = await deslizar(c, .7); await soltarDedo();
    await sleep(900);
    ok(T('sin confirmación del servidor dice «Avisando…», no «es tuya»'), /Avisando/.test(await c.innerText('#t-titulo')) && !await c.isVisible('#tomada') && !/\bEs tuya/.test(await c.innerText('body')), await c.innerText('body'));
    cortado = false;
    ok(T('cuando el servidor confirma, recién ahí es suya'), await hasta(() => c.isVisible('#tomada')));
    ok(T('con el mapa, la referencia y el botón'), /Portón verde/.test(await c.innerText('#c-ref')) && /Ya llegué/.test(await c.innerText('#avanzar')) && /google\.com\/maps\/dir.*-15\./.test(await c.getAttribute('#c-ir', 'href')) && await c.isVisible('#mapa .marca-cliente'));
    ok(T('la central ve que la tomó'), await seLee(k, '#paso', new RegExp(`${A} tomó la carrera`)));
    ok(T('y en el mapa pasó a ocupada'), await hasta(async () => (await vistos())[A].clase === 'ocupada'));
    await hasta(() => c.evaluate(() => [...document.querySelectorAll('#mapa img.leaflet-tile')].some(i => i.complete && i.naturalWidth > 1)), 4000);
    await foto(c, sello + '-conductor-4-tomada');
    await foto(k, sello + '-central-6-tomada');

    // ── se va la red ──
    await c.context().setOffline(true);
    ok(T('sin red lo dice, y la carrera no se pierde de la vista'), await seLee(c, '#c-aviso', /Sin red/) && await c.isVisible('#tomada'));
    await c.context().setOffline(false);
    ok(T('vuelve la red: se pone al día sola'), await hasta(async () => !await c.isVisible('#c-aviso'), 15000));
    // ── los pasos, y arrepentirse ──
    const botonEn = async () => Math.round((await c.locator('#avanzar').boundingBox()).y), y0 = await botonEn();
    await sleep(1300); await c.click('#avanzar');
    ok(T('ya llegué: la central lo ve'), await seLee(k, '#paso', /espera al cliente/) && await seLee(c, '#avanzar', /Cliente a bordo/));
    ok(T('un segundo toque seguido no salta un paso'), await c.isDisabled('#avanzar'));
    await c.click('#c-volver');
    ok(T('volver un paso, también en la central'), await seLee(c, '#avanzar', /Ya llegué/) && await seLee(k, '#paso', /va por el cliente/));
    await sleep(1300); await c.click('#avanzar'); await seLee(c, '#avanzar', /Cliente a bordo/); await sleep(1300); await c.click('#avanzar');
    ok(T('cliente a bordo'), await seLee(k, '#paso', /lleva al cliente/) && await seLee(c, '#avanzar', /Terminé la carrera/));
    ok(T('el botón grande nunca se movió'), Math.abs(await botonEn() - y0) <= 1, [y0, await botonEn()]);

    // ── hablarse ──
    await k.click('[data-haz=escribirle]'); await k.fill('#m-texto', 'Te esperan en la puerta 2'); await k.press('#m-texto', 'Enter');
    ok(T('un mensaje de la central aparece sobre la carrera'), await seLee(c, '#franjas', /puerta 2/));
    await sleep(300); await foto(c, sello + '-conductor-7-mensaje');
    await c.click('[data-franja=chat]');
    ok(T('y queda en el hilo'), await seLee(c, '#m-hilo', /puerta 2/));
    await c.click('#m-rapidas button >> nth=0');
    ok(T('la respuesta de un toque llega a la central, y se ve que salió'), await seLee(k, '#m-hilo', /Ya voy saliendo/) && await hasta(async () => /Tú · .*✓\s+Ya voy/.test(await c.innerText('#m-hilo'))), await c.innerText('#m-hilo'));
    { const b = await c.locator('#m-voz').boundingBox(); await c.mouse.move(b.x + 20, b.y + 20); await c.mouse.down(); await sleep(1500); await c.mouse.up(); }
    ok(T('y la voz, apretando'), await hasta(() => k.isVisible('#m-hilo [data-oir]')));
    await foto(c, sello + '-conductor-8-central'); await foto(k, sello + '-central-9-hilo');
    await c.click('[data-tab=turno]'); await k.click('[data-lado=volver]'); if (anchoCentral < 900) await k.click('#nav [data-ver=carreras]');

    // ── SOS ──
    const perilla = async (hasta) => { const b = await c.locator('#sos').boundingBox(); await c.mouse.move(b.x + 30, b.y + 30); await c.mouse.down(); await c.mouse.move(b.x + 30 + (b.width - 74) * hasta, b.y + 30, { steps: 6 }); await c.mouse.up(); };
    await c.click('#sos b'); await perilla(.6); await sleep(500);
    ok(T('un toque o media pasada no manda un SOS'), !await c.isVisible('#alarma') && !await k.isVisible('#sosbarra'));
    await c.route('**/sos', r => r.abort()); await c.evaluate(() => { window.__sos = RT.sendSos; RT.sendSos = async () => ({ ok: false }); });
    await perilla(1);
    ok(T('si no sale, lo dice y da a quién llamar'), await seLee(c, '#d-hoja', /El SOS no salió/) && await c.isVisible('#d-hoja a[href="tel:105"]') && !/Alerta enviada/.test(await c.innerText('body')));
    await foto(c, sello + '-conductor-9-sos-no-salio');
    await c.evaluate(() => { RT.sendSos = window.__sos; }); await c.click('[data-sosotravez]');
    ok(T('enviada sólo cuando el servidor la recibió'), await seLee(c, '#d-titulo', /Alerta enviada/));
    ok(T('en la central suena la barra roja con quién es'), await seLee(k, '#sosbarra', new RegExp(A + '.*pide ayuda')));
    await foto(c, sello + '-conductor-10-sos'); await foto(k, sello + '-central-10-sos');
    await c.click('[data-tipo=accidente]');
    ok(T('el tipo llega después, sin pedir otro SOS'), await seLee(k, '#s-texto', /accidente/));
    await sleep(900); await k.click('#s-visto');
    ok(T('atendido: se calla la central y el conductor lo sabe'), await hasta(async () => !await k.isVisible('#sosbarra')) && await seLee(c, '#franjas', /vio tu SOS/));
    await c.click('#franjas button >> text=Cerrar');

    await c.click('#avanzar');
    ok(T('terminé: LIBRE otra vez'), await seLee(c, '#t-titulo', /^LIBRE$/));
    ok(T('la central se queda sin carreras abiertas'), await hasta(async () => !await k.locator('.abierta').count()));

    // ── pasa sola, y darle la carrera a otra ──
    await tocarMapa(); await k.waitForSelector('#ref'); await k.fill('#ref', 'Puerta del hospital');
    await k.click('[data-haz=lugar]'); await k.fill('#lugar', 'Hospital'); await k.press('#lugar', 'Enter');
    ok(T('el lugar queda guardado, sin perder la referencia'), await seLee(k, '#paso', /«Hospital» quedó guardado/) && (await k.inputValue('#ref')) === 'Puerta del hospital');
    await k.click('[data-haz=nueva]'); await k.click('[data-lugar]');
    ok(T('y la próxima vez es un toque'), await hasta(async () => (await k.inputValue('#ref')) === 'Hospital')); await k.fill('#ref', 'Puerta del hospital');
    await k.click('[data-haz=sinvoz]');
    await k.waitForSelector(`.mandar[data-manda="${A}"]`);
    ok(T('de fábrica no pasa sola: lo elige la operadora'), !await k.isChecked('#sola'));
    await k.check('#sola');
    await foto(k, sello + '-central-7-pasa-sola');
    await k.locator(`.mandar[data-manda="${A}"]`).click();
    await c.waitForSelector('#oferta:not([hidden])');
    await (await deslizar(c, -.7))();
    ok(T('la deja y pasa sola a la siguiente, y la central lo lee'), await seLee(k, '#paso', new RegExp(`${A} la dejó. Pasó sola a ${B}`)), await k.innerText('#paso'));
    await k.click('[data-haz=frenar]');
    ok(T('se puede frenar'), await hasta(async () => !await k.locator('[data-haz=frenar]').count()));
    const oC = (await pedir('GET', '/mi-carrera', t[B])).b.oferta;
    await pedir('POST', '/mi-carrera/responder', t[B], { ofertaId: oC.ofertaId, toma: false });
    await k.locator(`.mandar[data-manda="${A}"]`).click();
    await c.waitForSelector('#oferta:not([hidden])');
    await (await deslizar(c, .7))();
    await hasta(() => c.isVisible('#tomada'));
    // El celular echado en el soporte: nada tapa el botón ni el SOS
    for (const [w, h] of [[740, 360], [568, 320]]) {
      await c.setViewportSize({ width: w, height: h }); await sleep(250);
      const tapa = await c.evaluate(() => ['#avanzar', '#sos', '#c-problema'].filter(s => { const r = document.querySelector(s).getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.width < 180 || r.bottom > innerHeight || !e || !e.closest(s); }));
      ok(T(`echado a ${w}×${h}: «Ya llegué», «No puedo ir» y el SOS se pueden tocar`), !tapa.length, tapa);
    }
    await foto(c, sello + '-conductor-16-echado'); await c.setViewportSize({ width: 360, height: 740 }); await sleep(250);
    await c.click('#c-problema'); await sleep(300); await foto(c, sello + '-conductor-11-no-puedo');
    await c.click('[data-suelta=lejos]');
    ok(T('el conductor la devuelve: la central lee por qué'), await seLee(k, '#paso', /ya no va: está muy lejos/) && await seLee(c, '#t-titulo', /^LIBRE$/), await k.innerText('#paso'));
    await k.uncheck('#sola'); await k.locator(`.mandar[data-manda="${A}"]`).click();
    await c.waitForSelector('#oferta:not([hidden])'); await (await deslizar(c, .7))(); await hasta(() => c.isVisible('#tomada'));
    await k.click('[data-haz=reasignar]');
    ok(T('dársela a otra: el conductor lo lee y queda LIBRE'), await seLee(c, '#t-aviso', /a otra unidad/) && await seLee(c, '#t-titulo', /^LIBRE$/));
    ok(T('y la carrera vuelve a la lista'), await seLee(k, '#paso', /ya no va/));
    await k.click('[data-haz=cancelar]');
    await k.waitForSelector('[data-haz=deshacer]'); await foto(k, sello + '-central-13-deshacer'); await k.click('[data-haz=deshacer]');
    ok(T('deshacer la cancelación: vuelve lista para mandar'), await seLee(k, '#paso', /Volvió a la lista/) && await hasta(async () => await k.locator('.mandar').count() > 0) && await k.locator('.abierta').count() === 1, await k.innerText('#paso'));
    await k.click('[data-haz=cancelar]');

    // ── el día ──
    await hasta(async () => !await k.locator('.abierta').count());
    await k.click('#dia');
    ok(T('el resumen del día cuenta las dos'), await seLee(k, '#d-datos', /2\s+carreras\s+1\s+terminadas\s+1\s+canceladas/), await k.innerText('#d-datos'));
    await foto(k, sello + '-central-8-dia');
    await k.fill('#d-buscar', 'portón');
    ok(T('y se busca por referencia'), await hasta(async () => await k.locator('#d-datos tbody').first().locator('tr').count() === 1));
    const [baja] = await Promise.all([k.waitForEvent('download'), k.click('#d-csv')]);
    ok(T('y baja la hoja'), /^carreras-\d{4}-\d\d-\d\d\.csv$/.test(baja.suggestedFilename()), baja.suggestedFilename());
    await k.click('#d-cerrar');

    // ── programar, de noche, y buscar una unidad ──
    await tocarMapa(); await k.waitForSelector('#ref'); await k.fill('#ref', 'Aeropuerto');
    await k.fill('#para', await k.evaluate(() => new Date(Date.now() + 40 * 60_000).toTimeString().slice(0, 5))); await k.click('[data-haz=sinvoz]');
    ok(T('una para más tarde dice su hora y queda aparte'), await seLee(k, '#paso', /Es para las \d\d:\d\d/) && await seLee(k, '#abiertas', /Programadas \(1\)/));
    await k.click('[data-haz=nueva]'); await k.click('#ajustes'); await k.click('[data-op="tema:noche"]'); await foto(k, sello + '-central-11-ajustes'); await k.click('#d-hoja [data-cerrar]');
    if (anchoCentral < 900) await k.click('#nav [data-ver=flota]');
    await k.fill('#busca', B); await k.press('#busca', 'Enter');
    ok(T('buscar una unidad abre su ficha'), await seLee(k, '#f-alto', new RegExp(B)));
    await foto(k, sello + '-central-12-noche');
    if (anchoCentral < 900) await k.click('#nav [data-ver=carreras]');
    await k.click('.abierta'); await k.click('[data-haz=cancelar]'); await hasta(async () => !await k.locator('.abierta').count());
    await c.click('[data-tab=mapa]');
    {
      const donde = () => c.evaluate(() => { const p = plano.getCenter(); return [p.lat, p.lng].map(n => n.toFixed(4)).join(); });
      const arrastrar = async () => { const b = await c.locator('#m-plano').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height * .4; await c.mouse.move(x, y); await c.mouse.down(); await c.mouse.move(x - 110, y + 40, { steps: 6 }); await c.mouse.up(); await sleep(400); };
      ok(T('el mapa entero, con él y sin las unidades de los demás'), await hasta(() => c.evaluate(() => !!document.querySelector('#m-plano .uni.yo') && document.querySelectorAll('#m-plano .uni').length === 1)) && await seLee(c, '#pl-dice', /La central te ve/), await c.innerText('#plano'));
      const antes = await donde(); await arrastrar();
      ok(T('un roce no mueve el mapa'), await donde() === antes);
      await foto(c, sello + '-conductor-16-mapa');
      await c.click('#mover'); await arrastrar();
      ok(T('se mueve cuando lo pide'), await donde() !== antes && /Volver a mí/.test(await c.innerText('#mover')));
      await c.click('#mover');
      ok(T('y vuelve a él, quieto'), await hasta(async () => await donde() === antes) && /Toca para mover/.test(await c.innerText('#mover')), [antes, await donde()]);
    }
    await c.click('[data-tab=hoy]');
    ok(T('sus carreras de hoy: la que hizo y las que no'), await seLee(c, '#hoy', /Hoy hiciste 1 carrera[\s\S]*Portón verde/), await c.innerText('#hoy'));
    ok(T('sus horas y sus carreras de 7 días'), await seLee(c, '#h-periodo', /en turno[\s\S]*carrera/) && await c.locator('#h-periodo .barras div').count() === 7);
    await foto(c, sello + '-conductor-12-hoy');
    await c.click('[data-periodo="30"]'); ok(T('y de 30'), await hasta(async () => await c.locator('#h-periodo .barras div').count() === 30)); await foto(c, sello + '-conductor-17-mes');
    await c.click('[data-abre=veo]'); ok(T('qué ve de él la central'), await seLee(c, '#d-hoja', /Ahora te ve libre/), await c.innerText('#d-hoja')); await foto(c, sello + '-conductor-18-veo'); await c.click('#d-hoja [data-cerrar]');
    await c.click('[data-tab=turno]');
    await c.click('#turno [data-abre=ajustes]'); await foto(c, sello + '-conductor-13-ajustes');
    await c.click('[data-fila=clave]'); await c.fill('[name=actual]', 'no-es-esta'); await c.fill('[name=nueva]', 'otra-clave'); await c.click('#d-hoja .primario');
    ok(T('una contraseña equivocada se dice ahí mismo'), await seLee(c, '#d-hoja [role=alert]', /no es esa/)); await foto(c, sello + '-conductor-19-clave');
    await c.click('.volver'); await c.click('[data-fila=nombre]'); await c.fill('[name=alias]', 'El Zorro'); await c.click('#d-hoja .primario');
    ok(T('el apodo se guarda y la fila lo dice'), await seLee(c, '#d-hoja', /te ve como El Zorro/) && (await c.click('.volver'), await seLee(c, '[data-fila=nombre]', /El Zorro/)));
    await c.click('[data-fila=nombre]'); await c.fill('[name=alias]', ''); await c.click('#d-hoja .primario'); await seLee(c, '#d-hoja', /Listo/); await c.click('.volver');
    await c.click('[data-fila=pantalla]'); await c.click('[data-op="tema:noche"]'); await c.click('.volver'); ok(T('la fila dice cómo quedó'), await seLee(c, '[data-fila=pantalla]', /Noche/)); await c.click('#d-hoja [data-cerrar]'); await foto(c, sello + '-conductor-14-noche');
    await sleep(300); await c.click('#ausente');
    ok(T('ausente, y la central lo ve'), await seLee(c, '#t-titulo', /^AUSENTE$/) && await hasta(async () => (await vistos())[A].clase === 'ausente'));
    await foto(c, sello + '-conductor-15-ausente');
    await sleep(700); await c.click('#cambiar'); ok(T('y vuelve'), await seLee(c, '#t-titulo', /^LIBRE$/));

    // ── ocupado, y sin red en la pantalla grande ──
    await sleep(300); await c.click('#cambiar');
    ok(T('un toque: OCUPADO'), await seLee(c, '#t-titulo', /^OCUPADO$/));
    ok(T('con pasajero el auto queda cargado; sin movimiento si se pidió menos'), await hasta(() => c.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('#t-letrero .carroceria')).transform).m42 === 6)) && await (async () => { await c.emulateMedia({ reducedMotion: 'reduce' }); const n = await c.evaluate(() => { ponerLetrero('prendido', 'uno'); const x = document.querySelector('#t-letrero').getAnimations({ subtree: true }).filter(a => !(a instanceof CSSTransition)).length; ponerLetrero('apagado', 'dos'); return x; }); await c.emulateMedia({ reducedMotion: null }); return n === 0; })());
    ok(T('y el letrero se apaga'), /apagado/.test(await c.getAttribute('#t-letrero', 'class')));
    ok(T('y la central lo ve ocupado'), await hasta(async () => (await vistos())[A].clase === 'ocupada'));
    await foto(c, sello + '-conductor-5-ocupado');
    await c.click('#cambiar'); await seLee(c, '#t-titulo', /^LIBRE$/);
    // Le mandan una apenas se corta: al volver la pide sola. Va sin voz. Se
    // arma antes, porque a los 6 s sin señal (SIN_SENAL_MS) ya no se la ofrece.
    await tocarMapa(); await k.waitForSelector('#ref'); await k.fill('#ref', 'Esquina del mercado');
    await k.click('[data-haz=sinvoz]'); await k.waitForSelector(`.mandar[data-manda="${A}"]`);
    await c.context().setOffline(true);
    await k.locator(`.mandar[data-manda="${A}"]`).click();
    ok(T('sin red el título no dice LIBRE'), await seLee(c, '#t-titulo', /^Sin red$/));
    ok(T('la central ve que todavía no le llega'), await seLee(k, '#paso', /Todavía no le llega/));
    await foto(c, sello + '-conductor-6-sin-red');
    await c.context().setOffline(false);
    ok(T('al volver la red aparece la carrera que se perdió'), await hasta(async () => await c.isVisible('#oferta') && /Esquina del mercado/.test(await c.innerText('#o-ref')), 12000));
    await k.click('[data-haz=cancelar]');
    ok(T('la central cancela: se le quita y se le dice'), await seLee(c, '#t-aviso', /canceló/) && await seLee(c, '#t-titulo', /^LIBRE$/));

    // ── termina el turno ──
    await c.click('#terminar-turno');
    ok(T('terminar turno pide confirmar'), /Toca otra vez/.test(await c.innerText('#terminar-turno')));
    await c.click('#terminar-turno');
    ok(T('y sale del mapa de la central'), await c.isVisible('#puerta') && await hasta(async () => !(await vistos())[A] || (await vistos())[A].clase !== 'libre'));
    clearInterval(pulso);
    await c.context().close(); await k.context().close();
    for (const v in t) await pedir('POST', '/presencia', t[v], { estado: 'fuera' });
  }

  try {
    // Una empresa por recorrido: así van los cuatro a la vez
    const taxi = await empresa('UI-TX', 'taxi', 'U', 5), moto = await empresa('UI-MT', 'mototaxi', 'M', 5);
    const taxi2 = await empresa('UI-TY', 'taxi', 'T', 5), moto2 = await empresa('UI-MY', 'mototaxi', 'N', 5), ruta = await empresa('UI-RT', 'ruta', 'R', 1);
    const rec = await Promise.allSettled([recorrido(taxi, 'taxi', 1366, 360), recorrido(moto, 'mototaxi', 1366, 360),
      recorrido(taxi2, 'taxi', 360, 1366), recorrido(moto2, 'mototaxi', 360, 1366)]);
    for (const x of rec) if (x.status === 'rejected') ok('un recorrido se cortó', false, x.reason.stack.split('\n').slice(0, 6));

    console.log('\n── las otras empresas ──');
    const k = await abrir('carreras.html', 1366); await entrar(k, ruta.central);
    ok('la central de una empresa de ruta va a despacho.html', await hasta(async () => k.url().endsWith('/despacho.html')), k.url());
    await k.goto(API + '/carreras.html');
    ok('y con la sesión ya abierta también', await hasta(async () => k.url().endsWith('/despacho.html')), k.url());
    const c = await abrir('conductor.html', 360); await entrar(c, ruta.v[0]);
    ok('su chofer va a Prototipo.html', await hasta(async () => c.url().endsWith('/Prototipo.html')), c.url());
    // ── la gerencia, en el celular y en la computadora ──
    for (const [emp, ancho] of [[taxi, 1366], [moto, 360]]) {
      const G = (n) => `gerencia ${ancho} · ${n}`;
      const e = await abrir('empresa.html', ancho); await entrar(e, emp.central);
      ok(G('la cuenta de la central no entra'), await seLee(e, '#ingreso .error', /es de la gerencia/));
      await entrar(e, emp.id + '-G');
      const sobra = () => e.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const parte = async (p) => { await e.click(`[data-parte=${p}]`); await e.waitForFunction(() => !/^Cargando/.test(document.querySelector('#cuerpo').innerText)); };
      ok(G('los números cuentan las carreras de hoy'), await seLee(e, '#cuerpo h2', /^\d+ carreras? en 7 días$/), await e.innerText('#cuerpo'));
      const vistas = [];
      for (const p of ['numeros', 'unidades', 'conductores', 'marca', 'reglas']) { await parte(p); vistas.push([p, await sobra()]); await e.screenshot({ path: `${SHOT}/gerencia-${p}-${ancho}.png`, fullPage: true }); }
      ok(G('ninguna sección se sale de ancho'), vistas.every(x => x[1] <= 0), vistas);
      // Una unidad y su conductor, y que entre con esos datos
      await parte('unidades'); await e.fill('[name=vehicleId]', emp.id + '-9'); await e.click('#boton-fijo');
      ok(G('agrega una unidad'), await seLee(e, '#cuerpo', new RegExp(emp.id + '-9 agregada')));
      await parte('conductores'); await e.fill('[name=name]', 'Julia Mamani');
      const quien = await e.inputValue('[name=unitId]');
      ok(G('propone el usuario'), /^julia\.mamani\d*$/.test(quien), quien);
      await e.fill('[name=unitId]', quien + ancho); await e.selectOption('[name=vehicleId]', emp.id + '-9'); await e.click('#boton-fijo');
      await e.waitForSelector('#hoja[open] .clave'); const dado = await e.locator('.clave').allInnerTexts();
      const nuevo = (await pedir('POST', '/auth/login', null, { user: dado[0], password: dado[1] })).b;
      ok(G('el conductor entra con lo que se le entrega'), !!nuevo.token && nuevo.vehicleId === emp.id + '-9', nuevo);
      await e.screenshot({ path: `${SHOT}/gerencia-entrega-${ancho}.png` }); await e.click('#hoja [data-cerrar]');
      await e.click(`[data-baja="${dado[0]}"]`); await e.click('[data-hazbaja]');
      ok(G('dar de baja pide confirmar y lo saca'), await hasta(async () => !(await e.innerText('#cuerpo')).includes(dado[0])) && !(await pedir('POST', '/auth/login', null, { user: dado[0], password: dado[1] })).b.token);
      // La lista de Excel: revisa sin crear, crea, y las claves sirven
      await e.click('[data-lista]'); await e.setInputFiles('#planilla', { name: 'gente.csv', mimeType: 'text/csv', buffer: Buffer.from(`Nombre;Unidad\nElva Quispe Lima;${emp.id}-9\nSin Unidad;NO-HAY`) });
      ok(G('la lista se revisa antes de crear'), await seLee(e, '#hoja', /1 cuenta lista y 1 con algo por corregir[\s\S]*NO-HAY/) && !/combi/i.test(await e.innerText('#hoja')) && !(await pedir('GET', '/admin/users', (await login(emp.id + '-G')).token)).b.users.some(u => /Elva/.test(u.name)), await e.innerText('#hoja'));
      await e.screenshot({ path: `${SHOT}/gerencia-lista-${ancho}.png` });
      await e.click('[data-crealista]'); await seLee(e, '#hoja', /Una cuenta creada/);
      const deLista = { usuario: (await e.innerText('#hoja .filas small')).split(' · ')[0], clave: await e.innerText('#hoja .filas b.dato') };
      const entro = (await pedir('POST', '/auth/login', null, { user: deLista.usuario, password: deLista.clave })).b;
      ok(G('y la clave de la lista abre'), entro.vehicleId === emp.id + '-9', entro); await e.click('#hoja [data-cerrar]');
      // Quitar una unidad: con conductor no; se lo cambia y entonces sí
      await parte('unidades'); await e.click(`[data-quita="${emp.id}-9"]`);
      ok(G('con conductor no se quita, y dice quién'), await seLee(e, '#hoja', /la maneja Elva/)); await e.click('[data-aconductores]');
      await e.click(`[data-cambia="${deLista.usuario}"]`); await e.selectOption('[name=a]', emp.v[1]); await e.screenshot({ path: `${SHOT}/gerencia-cambia-${ancho}.png` }); await e.click('#hoja .primario');
      ok(G('cambia al conductor de unidad'), await hasta(async () => !await e.isVisible('#hoja') && (await pedir('GET', '/admin/users', (await login(emp.id + '-G')).token)).b.users.find(u => u.unitId === deLista.usuario).vehicleId === emp.v[1]));
      const suUnidad = async () => (await pedir('GET', '/admin/users', (await login(emp.id + '-G')).token)).b.users.find(u => u.unitId === deLista.usuario).vehicleId;
      await e.click('[data-deshacer]'); ok(G('deshacer lo devuelve a la suya'), await seLee(e, '#cuerpo', /Quedó como estaba/) && await suUnidad() === emp.id + '-9');
      await e.click(`[data-cambia="${deLista.usuario}"]`); await e.selectOption('[name=a]', emp.v[1]); await e.click('#hoja .primario'); await e.waitForSelector('[data-deshacer]');
      // Lo cambian mientras mira la puerta: empieza en la nueva, sin rebotar
      {
        const cc = await abrir('conductor.html', 360); await cc.fill('#ingreso input >> nth=0', deLista.usuario); await cc.fill('#ingreso input[type=password]', deLista.clave); await cc.click('#ingreso button.primario'); await cc.waitForSelector('#puerta:not([hidden])');
        const tk = (await login(emp.id + '-G')).token, a = (v) => pedir('POST', `/admin/users/${deLista.usuario}/combis`, tk, { combis: [v], actual: v });
        await a(emp.id + '-9'); await cc.click('#empezar');
        ok(G('si lo cambian en la puerta, empieza turno en la nueva'), await seLee(cc, '#t-titulo', /^LIBRE$/) && await seLee(cc, '#t-unidad', new RegExp(emp.id + '-9')) && await cc.isVisible('#turno'), await cc.innerText('body'));
        ok(G('en turno no se lo puede cambiar'), (await a(emp.v[1])).s === 409);
        await cc.click('#terminar-turno'); await cc.click('#terminar-turno'); await cc.waitForSelector('#puerta:not([hidden])');
        ok(G('y al terminar el turno sí'), await hasta(async () => (await a(emp.v[1])).s === 200)); await cc.context().close();
      }
      await parte('unidades'); await e.click(`[data-quita="${emp.id}-9"]`); await e.click('[data-hazquita]');
      await e.waitForSelector('[data-deshacer]'); await e.screenshot({ path: `${SHOT}/gerencia-deshacer-${ancho}.png` }); await e.click('[data-deshacer]');
      ok(G('deshacer devuelve la unidad'), await seLee(e, '#cuerpo', /Quedó como estaba/) && await e.locator(`[data-quita="${emp.id}-9"]`).count() === 1);
      await e.click(`[data-quita="${emp.id}-9"]`); await e.click('[data-hazquita]'); await e.waitForSelector('[data-deshacer]');
      ok(G('y la quita'), await hasta(async () => !await e.isVisible('#hoja') && !await e.locator(`[data-quita="${emp.id}-9"]`).count()));
      ok(G('nada se sale de ancho con los botones nuevos'), await sobra() <= 0);
      await parte('conductores'); await e.click(`[data-baja="${deLista.usuario}"]`); await e.click('[data-hazbaja]'); await hasta(async () => !await e.isVisible('#hoja'));
      // Marca y reglas, y que la central las muestre
      await parte('marca'); await e.fill('[name=name]', 'Rápidos del Sur'); await e.click('[data-color="#5B3FA6"]');
      await e.setInputFiles('#archivo', RAIZ + '/project/icon-despacho-192.png');
      ok(G('sube el logo'), await seLee(e, '#cuerpo', /Logo guardado/) && await e.isVisible('#logo-grande img'));
      await e.click('#boton-fijo'); ok(G('guarda nombre y color'), await seLee(e, '#cuerpo', /Guardado\./) && await e.innerText('#empresa') === 'Rápidos del Sur');
      await parte('reglas'); await e.click('[data-orden=llegada]'); await e.fill('[name=unidades]', 'móviles'); await e.fill('[name=unidad]', 'móvil'); await e.selectOption('[name=esperaSeg]', '30'); await e.click('#boton-fijo');
      ok(G('guarda las reglas sin perder el color'), await seLee(e, '#cuerpo', /Guardado\./) && await hasta(async () => { const m = (await pedir('GET', '/admin/carreras/ajustes', (await login(emp.central)).token)).b.modalidad; return m.orden === 'llegada' && m.esperaSeg === 30 && m.unidades === 'móviles' && m.color === '#5B3FA6'; }));
      const kg = await abrir('carreras.html', ancho); await entrar(kg, emp.central); await kg.waitForSelector('#app:not([hidden])');
      ok(G('la central lo muestra'), await hasta(async () => await kg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--acento').trim()) === '#5B3FA6' && await kg.locator('.cabeza .logo img').count() === 1));
      await e.evaluate(() => { localStorage.setItem('carreras_tema', 'noche'); }); await e.reload(); await e.waitForSelector('#cuerpo h2');
      await e.screenshot({ path: `${SHOT}/gerencia-noche-${ancho}.png`, fullPage: true });
      await e.context().close(); await kg.context().close();
    }
    const c2 = await abrir('conductor.html', 360); await entrar(c2, taxi.central);
    ok('la cuenta de la central no entra como conductor', await seLee(c2, '#ingreso .error', /es de la central/));
    const k2 = await abrir('carreras.html', 360); await entrar(k2, taxi.v[0]);
    ok('ni la del conductor como central', await seLee(k2, '#ingreso .error', /es de un conductor/));
  } catch (e) {
    let n = 0; for (const x of nav.contexts()) for (const p of x.pages()) await p.screenshot({ path: `${SHOT}/falla-${++n}.png` }).catch(() => {});
    ok('el recorrido llegó al final', false, e.stack.split('\n').slice(0, 6)); }
  ok('ninguna página tiró errores', errores.length === 0, errores);

  await nav.close();
  servidor.kill(); await new Promise(r => servidor.once('exit', r));
  for (const f of ['', '-wal', '-shm']) fs.rmSync(DB + f, { force: true });
  console.log(fallas ? `\n=== ${fallas} FALLA(S) ===` : '\n=== TODO OK ===');
  process.exit(fallas ? 1 : 0);
})();
