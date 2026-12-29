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
  ok('ninguna de las dos pantallas usa el rojo reservado a emergencia', !['carreras.html', 'conductor.html', 'carreras-comun.css'].some(f => /ff2d55/i.test(fs.readFileSync(RAIZ + '/project/' + f, 'utf8'))));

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
        if (!t || ['SCRIPT', 'STYLE'].includes(el.tagName) || !visible(el) || el.closest('.leaflet-container')) continue;
        if (parseFloat(getComputedStyle(el).fontSize) < 12) chicos.push(t.slice(0, 30));
        const g = document.createRange(); g.selectNodeContents(w.currentNode);
        for (const r of g.getClientRects()) if (r.width && (r.left < -1 || r.right > innerWidth + 1)) fuera.push(t.slice(0, 30));
      }
      for (const el of document.querySelectorAll('button, input')) if (visible(el) && (el.type === 'checkbox' ? el.closest('label') : el).getBoundingClientRect().height < 44) dedos.push(el.textContent.trim().slice(0, 30));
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
    ok(T('con el mapa, la referencia y el botón'), /Portón verde/.test(await c.innerText('#c-ref')) && await c.isVisible('#termine') && await c.isVisible('#mapa .marca-cliente'));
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
    await c.click('#termine');
    ok(T('terminé: LIBRE otra vez'), await seLee(c, '#t-titulo', /^LIBRE$/));
    ok(T('la central se queda sin carreras abiertas'), await hasta(async () => !await k.locator('.abierta').count()));

    // ── pasa sola, y darle la carrera a otra ──
    await tocarMapa(); await k.waitForSelector('#ref'); await k.fill('#ref', 'Puerta del hospital'); await k.click('[data-haz=sinvoz]');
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
    await k.click('[data-haz=reasignar]');
    ok(T('dársela a otra: el conductor lo lee y queda LIBRE'), await seLee(c, '#t-aviso', /a otra unidad/) && await seLee(c, '#t-titulo', /^LIBRE$/));
    ok(T('y la carrera vuelve a la lista'), await seLee(k, '#paso', /ya no va/));
    await k.uncheck('#sola'); await k.click('[data-haz=cancelar]');

    // ── el día ──
    await hasta(async () => !await k.locator('.abierta').count());
    await k.click('#dia');
    ok(T('el resumen del día cuenta las dos'), await seLee(k, '#d-datos', /De 2 carreras, 1 terminadas, 1 canceladas/), await k.innerText('#d-datos'));
    await foto(k, sello + '-central-8-dia');
    const [baja] = await Promise.all([k.waitForEvent('download'), k.click('#d-csv')]);
    ok(T('y baja la hoja'), /^carreras-\d{4}-\d\d-\d\d\.csv$/.test(baja.suggestedFilename()), baja.suggestedFilename());
    await k.click('#d-cerrar');

    // ── ocupado, y sin red en la pantalla grande ──
    await sleep(300); await c.click('#cambiar');
    ok(T('un toque: OCUPADO'), await seLee(c, '#t-titulo', /^OCUPADO$/));
    ok(T('y la central lo ve ocupado'), await hasta(async () => (await vistos())[A].clase === 'ocupada'));
    await foto(c, sello + '-conductor-5-ocupado');
    await c.click('#cambiar'); await seLee(c, '#t-titulo', /^LIBRE$/);
    await c.context().setOffline(true);
    ok(T('sin red el título no dice LIBRE'), await seLee(c, '#t-titulo', /^Sin red$/));
    await foto(c, sello + '-conductor-6-sin-red');
    // Mientras tanto le mandan una: al volver la pide sola. Va sin voz.
    await tocarMapa(); await k.waitForSelector('#ref'); await k.fill('#ref', 'Esquina del mercado');
    await k.click('[data-haz=sinvoz]');
    await k.locator(`.mandar[data-manda="${A}"]`).click();
    ok(T('la central ve que todavía no le llega'), await seLee(k, '#paso', /Todavía no le llega/));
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
