// El modo despacho: la central manda una carrera, el conductor la toma o la
// deja (server/carreras.js, server/modalidades.js).
//
// Contra el servidor de verdad, con sockets y con la base. Todo corre dos
// veces, con taxi y con mototaxi, sobre el MISMO código: si algún día uno
// necesita su propio caso acá, es que se metió un `if` donde iba una columna
// de modalidades.js.
const RAIZ = require('path').join(__dirname, '..');
const S = __dirname;
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const WebSocket = require(RAIZ + '/server/node_modules/ws');
const Database = require(RAIZ + '/server/node_modules/better-sqlite3');
const { MODALIDADES, tipoValido, modalidadDe } = require(RAIZ + '/server/modalidades');
const { AUDIO_MAX } = require(RAIZ + '/server/carreras');

const DB = S + '/carreras-test.db';
const P = 3196;
const API = `http://localhost:${P}`;
const CLAVE = 'clave-de-prueba';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fallas = 0;
const ok = (n, c, e) => {
  if (c !== true) fallas++;
  console.log((c === true ? '  ok   ' : '  FALLA') + '  ' + n + (e !== undefined && c !== true ? '  → ' + JSON.stringify(e) : ''));
};
async function hasta(cond, ms = 5000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return true; await sleep(60); }
  return false;
}

const ENV = { ...process.env, PORT: String(P), DB_FILE: DB, DISPATCH_PASSWORD: 'despacho99', MODO: 'demo',
  STATE_INTERVAL_MS: '200', SIN_SENAL_MS: '4000', CARRERA_AUDIO_MS: '3000' };
let servidor = null;
async function arrancar() {
  servidor = spawn('node', [RAIZ + '/server/index.js'], { env: ENV, stdio: ['ignore', 'ignore', 'pipe'] });
  servidor.stderr.on('data', d => process.stderr.write('[srv] ' + d));
  for (let i = 0; i < 80; i++) { await sleep(200); try { await fetch(API + '/ping'); return; } catch {} }
  throw new Error('el servidor no arrancó');
}
const apagar = (senal) => new Promise(r => { servidor.once('exit', r); servidor.kill(senal); });

const pedir = (metodo, ruta, token, cuerpo) => fetch(API + ruta, {
  method: metodo,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
}).then(async r => ({ s: r.status, b: await r.json().catch(() => null) }));
const login = async (user) => (await pedir('POST', '/auth/login', null, { user, password: CLAVE })).b;
const consola = (...a) => execFileSync('node', [RAIZ + '/server/empresa.js', ...a], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

// Una pantalla abierta: guarda todo lo que le llega
async function pantalla(token) {
  const ws = new WebSocket(API.replace('http', 'ws'));
  const m = [];
  ws.on('message', d => m.push(JSON.parse(d)));
  await new Promise((r, x) => { ws.on('open', r); ws.on('error', x); });
  ws.send(JSON.stringify({ type: 'identify', token }));
  await hasta(() => m.some(x => x.type === 'state'));
  return { ws, m, de: t => m.filter(x => x.type === t), ultimo: t => m.filter(x => x.type === t).at(-1), limpiar: () => { m.length = 0; } };
}

const VOZ = 'data:audio/webm;codecs=opus;base64,' + Buffer.from('voz de la central '.repeat(40)).toString('base64');
const CLIENTE = { lat: -15.4900, lng: -70.1300 };
// N metros al norte del cliente
const aMetros = (m) => ({ lat: CLIENTE.lat + m / 111320, lng: CLIENTE.lng });

async function empresa(id, tipo, prefijo, unidades) {
  consola('alta', id, 'Empresa ' + id, '--ruta', id + '-FLOTA', '--despacho', id + '-C', '--clave', CLAVE, ...(tipo ? ['--tipo', tipo] : []));
  consola('gerencia', id, id + '-G', CLAVE);
  const g = (await login(id + '-G')).token;
  for (let i = 1; i <= unidades; i++) {
    const v = `${prefijo}-0${i}`;
    await pedir('POST', '/admin/vehicles', g, { vehicleId: v });
    const r = await pedir('POST', '/admin/users', g, { unitId: v, name: 'Conductor ' + v, password: CLAVE, vehicleId: v });
    if (r.s !== 200) throw new Error('alta de ' + v + ': ' + JSON.stringify(r.b));
  }
  return { central: (await login(id + '-C')), gerencia: g };
}
const gps = (token, donde) => pedir('POST', '/gps', token, { posiciones: [{ ...donde, speed: 0, timestamp: Date.now() }] });

async function conTipo(tipo, X) {
  const id = X, otra = X + 'B';
  const T = (n) => `${tipo}: ${n}`;
  const { central: login1 } = await empresa(id, tipo, X, 4);
  const { central: ajena } = await empresa(otra, tipo, X + 'B', 1);
  const c1 = login1.token, c2 = (await login(id + '-C')).token;
  ok(T('el login de la central trae su modalidad, la de la tabla'), JSON.stringify(login1.modalidad) === JSON.stringify(modalidadDe(tipo)), login1.modalidad);

  const V = [1, 2, 3, 4].map(i => `${X}-0${i}`);
  const t = {};
  for (const v of V) t[v] = (await login(v)).token;
  const tAjena = (await login(`${X}B-01`)).token;
  for (const tk of [...Object.values(t), tAjena]) await pedir('POST', '/presencia', tk, { estado: 'ruta' });
  const lugar = { [V[0]]: 300, [V[1]]: 900, [V[2]]: 1500, [V[3]]: 2500 };
  const latir = async () => { for (const v of V) await gps(t[v], aMetros(lugar[v])); await gps(tAjena, aMetros(50)); };
  await latir();
  // Que nadie caiga en «sin señal» mientras corre la prueba
  const pulso = setInterval(() => latir().catch(() => {}), 1200);

  const p1 = await pantalla(c1), p2 = await pantalla(c2), pAjena = await pantalla(ajena.token);
  const d = {}; for (const v of V) d[v] = await pantalla(t[v]);

  const crear = (extra = {}, tk = c1) => pedir('POST', '/admin/carreras', tk, { ...CLIENTE, audio: VOZ, referencia: 'portón verde', ...extra });
  const ofrecer = (cid, v, tk = c1) => pedir('POST', `/admin/carreras/${cid}/ofrecer`, tk, { vehicleId: v });
  const responder = (v, ofertaId, toma) => pedir('POST', '/mi-carrera/responder', t[v], { ofertaId, toma });

  // ── (2) el ciclo completo ──
  let r = await crear();
  const cid = r.b?.carrera?.id;
  ok(T('crear: queda pendiente y dice que tiene voz, sin devolverla'), r.s === 201 && r.b.carrera.estado === 'pendiente' && r.b.carrera.tieneAudio === true && !JSON.stringify(r.b).includes('base64'), r);
  r = await pedir('GET', `/admin/carreras/${cid}/cercanos`, c1);
  ok(T('cercanos: por distancia, con metros, sólo las propias'), JSON.stringify(r.b.unidades?.map(u => u.vehicleId)) === JSON.stringify(V) && Math.abs(r.b.unidades[0].distanciaM - 300) < 5, r.b);
  ok(T('cercanos: marca la que queda fuera del radio de su modalidad'), r.b.unidades[3].lejos === (2500 > MODALIDADES[tipo].radioM) && r.b.unidades[0].lejos === false, r.b.unidades);

  r = await ofrecer(cid, V[0]);
  const espera = r.b?.carrera?.oferta?.esperaMs;
  ok(T('ofrecer: queda ofrecida a esa unidad, con el plazo de la modalidad'), r.s === 200 && r.b.carrera.estado === 'ofrecida' && r.b.carrera.oferta.vehicleId === V[0] && espera === MODALIDADES[tipo].esperaSeg * 1000, r);
  await hasta(() => d[V[0]].de('carrera_oferta').length);
  const of = d[V[0]].ultimo('carrera_oferta');
  ok(T('al conductor le llega con la voz, el lugar y la referencia'), of?.audio === VOZ && of.lat === CLIENTE.lat && of.referencia === 'portón verde' && of.restanMs > 0, of && { ...of, audio: (of.audio || '').length });

  // ── (6) el audio no llega a nadie más ──
  await sleep(300);
  const otros = [p1, p2, pAjena, ...V.slice(1).map(v => d[v])];
  ok(T('la voz no le llega a otra unidad, ni a la central, ni a otra empresa'), otros.every(x => !JSON.stringify(x.m).includes(VOZ.slice(40, 90)) && !x.de('carrera_oferta').length));
  ok(T('ni la pide otra unidad por su cuenta'), (await pedir('GET', '/mi-carrera', t[V[1]])).b.oferta === null);

  r = await pedir('GET', '/mi-carrera', t[V[0]]);
  ok(T('GET /mi-carrera trae la misma oferta, para el que vuelve de estar sin red'), r.b.oferta?.ofertaId === of.ofertaId && r.b.oferta.audio === VOZ, r.b);
  p1.limpiar();
  await pedir('POST', '/mi-carrera/recibida', t[V[0]], { ofertaId: of.ofertaId });
  await pedir('POST', '/mi-carrera/recibida', t[V[0]], { ofertaId: of.ofertaId });
  await hasta(() => p1.de('carrera_cambio').length);
  await sleep(150);
  ok(T('la central se entera de que el teléfono la recibió, una vez'), p1.de('carrera_cambio').length === 1 && p1.ultimo('carrera_cambio').carrera.oferta.recibidaEn > 0, p1.de('carrera_cambio').length);
  ok(T('responder la oferta de otra unidad es 404'), (await responder(V[1], of.ofertaId, true)).s === 404);

  r = await responder(V[0], of.ofertaId, true);
  ok(T('tomarla: el servidor la confirma'), r.s === 200 && r.b.tomada === true && r.b.carrera.carreraId === cid, r);
  r = await responder(V[0], of.ofertaId, true);
  ok(T('repetir la respuesta no repite nada'), r.s === 200 && r.b.repetida === true && r.b.tomada === true, r);
  ok(T('y decir ahora lo contrario es 409'), (await responder(V[0], of.ofertaId, false)).s === 409);
  await hasta(() => p2.ultimo('carrera_cambio')?.carrera.estado === 'tomada');
  ok(T('las dos operadoras ven quién la tomó'), [p1, p2].every(x => x.ultimo('carrera_cambio').carrera.vehicleId === V[0] && x.ultimo('carrera_cambio').carrera.estado === 'tomada'));
  const libre = (x, v) => x.ultimo('state')?.units.find(u => u.unitId === v)?.libre;
  ok(T('el `state` la da por ocupada y a las demás libres'), await hasta(() => libre(p1, V[0]) === false && libre(p1, V[1]) === true));

  // ocupadas, ausentes y ajenas no reciben oferta
  const c3 = (await crear({ audio: undefined })).b.carrera.id;
  r = await ofrecer(c3, V[0]);
  ok(T('no se ofrece a la que tiene carrera tomada'), r.s === 409 && /ocupada/.test(r.b.error), r);
  await pedir('POST', '/disponible', t[V[1]], { libre: false });
  r = await ofrecer(c3, V[1]);
  ok(T('ni a la que se marcó ocupada'), r.s === 409 && /ocupada/.test(r.b.error), r);
  await pedir('POST', '/presencia', t[V[2]], { estado: 'ausente' });
  r = await ofrecer(c3, V[2]);
  ok(T('ni a la ausente'), r.s === 409 && /ausente/.test(r.b.error), r);
  ok(T('ni a la de otra empresa: 404, igual que una inventada'), (await ofrecer(c3, `${X}B-01`)).s === 404 && (await ofrecer(c3, 'NADA-99')).s === 404);
  r = await pedir('GET', `/admin/carreras/${c3}/cercanos`, c1);
  ok(T('y en cercanos sólo queda la libre con señal'), JSON.stringify(r.b.unidades.map(u => u.vehicleId)) === JSON.stringify([V[3]]), r.b);
  ok(T('con carrera tomada no se puede decir «libre»'), (await pedir('POST', '/disponible', t[V[0]], { libre: true })).s === 409);
  await pedir('POST', '/presencia', t[V[2]], { estado: 'ruta' });
  await pedir('POST', '/presencia', t[V[1]], { estado: 'fuera' });
  await pedir('POST', '/presencia', t[V[1]], { estado: 'ruta' });
  await gps(t[V[1]], aMetros(lugar[V[1]]));
  ok(T('«ocupada» se limpia al salir de turno'), (await pedir('GET', '/mi-carrera', t[V[1]])).b.libre === true);

  // ── (7) el servidor se cae con la carrera tomada ──
  const c4 = (await crear()).b.carrera.id;
  await ofrecer(c4, V[3]);
  await pedir('POST', '/disponible', t[V[2]], { libre: false });
  clearInterval(pulso);
  await apagar('SIGKILL');
  // Lo que venció mientras estaba apagado
  { const db = new Database(DB); db.prepare('UPDATE carrera_ofertas SET venceEn = ? WHERE carreraId = ?').run(Date.now() - 1000, c4); db.close(); }
  await arrancar();
  r = await pedir('GET', '/admin/carreras', c1);
  const estadoDe = (x) => r.b.carreras.find(c => c.id === x);
  ok(T('tras un reinicio la carrera sigue tomada por la misma'), estadoDe(cid)?.estado === 'tomada' && estadoDe(cid).vehicleId === V[0], r.b);
  ok(T('y la oferta que venció con el servidor apagado volvió a pendiente'), estadoDe(c4)?.estado === 'pendiente' && estadoDe(c4).intentos.at(-1)?.respuesta === 'vencida', estadoDe(c4));
  r = await pedir('GET', '/mi-carrera', t[V[0]]);
  ok(T('el conductor la recupera entera, sin tener que declarar nada antes'), r.b.carrera?.carreraId === cid && r.b.carrera.audio === VOZ && r.b.libre === false, r.b);
  ok(T('la que se marcó ocupada sigue ocupada'), (await pedir('GET', '/mi-carrera', t[V[2]])).b.libre === false);
  // Lo que hace el teléfono al reconectar
  for (const v of V) await pedir('POST', '/presencia', t[v], { estado: 'ruta', redeclara: true });
  await pedir('POST', '/disponible', t[V[2]], { libre: true });

  r = await pedir('POST', '/mi-carrera/terminar', t[V[0]], { carreraId: cid });
  ok(T('terminar la cierra y la unidad queda libre'), r.s === 200 && r.b.libre === true, r);
  r = await pedir('POST', '/mi-carrera/terminar', t[V[0]], { carreraId: cid });
  ok(T('terminarla dos veces no rompe nada'), r.s === 200 && r.b.repetida === true, r);
  ok(T('una carrera terminada no se cancela'), (await pedir('POST', `/admin/carreras/${cid}/cancelar`, c1, {})).s === 409);

  // ── (3) dejar, vencer y responder tarde ──
  const pulso2 = setInterval(() => latir().catch(() => {}), 1200);
  await latir();
  const q1 = await pantalla(c1), q0 = await pantalla(t[V[0]]);
  r = await ofrecer(c4, V[0]);
  const o1 = r.b.carrera?.oferta?.ofertaId;
  r = await responder(V[0], o1, false);
  ok(T('dejarla: vuelve a pendiente'), r.s === 200 && r.b.tomada === false && await hasta(() => q1.ultimo('carrera_cambio')?.carrera.estado === 'pendiente'), r);
  r = await pedir('GET', `/admin/carreras/${c4}/cercanos`, c1);
  // V[3] no contestó antes del reinicio y V[0] la dejó: arriba, las que faltan
  ok(T('y la lista vuelve con la siguiente arriba'), JSON.stringify(r.b.unidades.map(u => u.vehicleId)) === JSON.stringify([V[1], V[2], V[0], V[3]]), r.b.unidades);
  r = await ofrecer(c4, V[0]);
  const o2 = r.b.carrera.oferta.ofertaId;
  { const db = new Database(DB); db.prepare('UPDATE carrera_ofertas SET venceEn = ? WHERE id = ?').run(Date.now() - 1, o2); db.close(); }
  r = await responder(V[0], o2, true);
  ok(T('la respuesta tardía es 409, aunque la alarma no haya sonado'), r.s === 409 && r.b.motivo === 'vencida', r);
  ok(T('y no la toma nadie'), (await pedir('GET', '/admin/carreras', c1)).b.carreras.find(c => c.id === c4).estado === 'pendiente');
  ok(T('al conductor se le retira de la pantalla'), await hasta(() => q0.ultimo('carrera_retirada')?.motivo === 'vencida'));
  // La única que espera el plazo de verdad: una vez alcanza
  if (tipo === 'taxi') {
    q0.limpiar(); q1.limpiar();
    await ofrecer(c4, V[0]);
    const desde = Date.now();
    await hasta(() => q0.ultimo('carrera_retirada'), 25000);
    const tardo = Date.now() - desde;
    ok(T('sin respuesta, vence sola a su hora'), q0.ultimo('carrera_retirada')?.motivo === 'vencida' && Math.abs(tardo - espera) < 1500 && await hasta(() => q1.ultimo('carrera_cambio')?.carrera.estado === 'pendiente'), tardo);
  }

  // ── (4) dos operadoras a la vez ──
  const dos = await Promise.all([ofrecer(c4, V[0], c1), ofrecer(c4, V[1], c2)]);
  const entro = dos.filter(x => x.s === 200), rebote = dos.filter(x => x.s === 409);
  ok(T('dos operadoras mandan la misma carrera: entra una, la otra recibe 409 con el motivo'), entro.length === 1 && rebote.length === 1 && /sonando en/.test(rebote[0].b.error), dos);
  const conOferta = entro[0].b.carrera.oferta.vehicleId;
  r = await ofrecer(c3, conOferta, c2);
  ok(T('y a la unidad que ya está viendo una no le entra otra'), r.s === 409 && /viendo otra/.test(r.b.error), r);
  { const db = new Database(DB, { readonly: true });
    ok(T('en la base hay una sola oferta viva'), db.prepare('SELECT COUNT(*) n FROM carrera_ofertas WHERE carreraId = ? AND respuesta IS NULL').get(c4).n === 1); db.close(); }
  // el conductor que se va con la carrera sonando
  await pedir('POST', '/presencia', t[conOferta], { estado: 'fuera' });
  ok(T('si el conductor termina turno mientras suena, vuelve a pendiente en el acto'), (await pedir('GET', '/admin/carreras', c1)).b.carreras.find(c => c.id === c4).estado === 'pendiente');
  await pedir('POST', '/presencia', t[conOferta], { estado: 'ruta' });
  await latir();

  // ── (5) entre empresas ──
  for (const [m, u, b] of [['GET', `/admin/carreras/${c4}/cercanos`], ['POST', `/admin/carreras/${c4}/ofrecer`, { vehicleId: `${X}B-01` }], ['POST', `/admin/carreras/${c4}/cancelar`, {}]]) {
    ok(T(`otra empresa: ${m} ${u.replace(/\d+/, ':id')} es 404`), (await pedir(m, u, ajena.token, b)).s === 404);
  }
  ok(T('ni la ve en su lista'), (await pedir('GET', '/admin/carreras', ajena.token)).b.carreras.length === 0);
  ok(T('ni le llegó un solo aviso'), !JSON.stringify(pAjena.m).includes('carrera_'));
  await ofrecer(c4, V[0]);
  const o3 = (await pedir('GET', '/mi-carrera', t[V[0]])).b.oferta;
  ok(T('un conductor ajeno no responde ni confirma: 404'), (await pedir('POST', '/mi-carrera/responder', tAjena, { ofertaId: o3.ofertaId, toma: true })).s === 404 &&
    (await pedir('POST', '/mi-carrera/recibida', tAjena, { ofertaId: o3.ofertaId })).s === 404 && (await pedir('POST', '/mi-carrera/terminar', tAjena, { carreraId: c4 })).s === 404);

  // ── los pasos, devolverla, y el cliente que no apareció ──
  const paso = (v, carreraId, x) => pedir('POST', '/mi-carrera/paso', t[v], { carreraId, paso: x });
  const c8 = (await crear()).b.carrera.id;
  const tomar = async (cid, v) => responder(v, (await ofrecer(cid, v)).b.carrera.oferta.ofertaId, true);
  await tomar(c8, V[1]);
  r = await paso(V[1], c8, 'llegue');
  const llego = r.b.carrera?.llegoEn;
  ok(T('llegué: queda la hora y la central lo ve'), llego > 0 && await hasta(() => q1.ultimo('carrera_cambio')?.carrera.llegoEn === llego), r);
  ok(T('repetirlo no cambia la hora'), (await paso(V[1], c8, 'llegue')).b.carrera?.llegoEn === llego);
  ok(T('otra unidad no mueve sus pasos, ni una empresa ajena; un paso inventado es 400'), (await paso(V[2], c8, 'abordo')).s === 409 &&
    (await pedir('POST', '/mi-carrera/paso', tAjena, { carreraId: c8, paso: 'abordo' })).s === 404 && (await paso(V[1], c8, 'volar')).s === 400);
  await paso(V[1], c8, 'abordo');
  r = await pedir('POST', '/mi-carrera/soltar', t[V[1]], { carreraId: c8, motivo: 'lejos' });
  ok(T('con el cliente a bordo no se devuelve'), r.s === 409, r);
  r = await paso(V[1], c8, 'voy');
  ok(T('volver atrás borra las horas'), r.b.carrera?.llegoEn === null && r.b.carrera.abordoEn === null, r);
  ok(T('devolverla sin motivo conocido es 400'), (await pedir('POST', '/mi-carrera/soltar', t[V[1]], { carreraId: c8, motivo: 'x' })).s === 400);
  r = await pedir('POST', '/mi-carrera/soltar', t[V[1]], { carreraId: c8, motivo: 'mecanica' });
  ok(T('por falla mecánica vuelve a la lista y la unidad queda ocupada'), r.s === 200 && r.b.libre === false && await hasta(() => { const x = q1.ultimo('carrera_cambio')?.carrera; return x.id === c8 && x.estado === 'pendiente' && /mec/i.test(x.motivoSoltada); }), [r, q1.ultimo('carrera_cambio')]);
  await pedir('POST', '/disponible', t[V[1]], { libre: true });
  await tomar(c8, V[1]);
  r = await pedir('POST', '/mi-carrera/terminar', t[V[1]], { carreraId: c8, sinCliente: true });
  ok(T('el cliente no apareció: se cierra y queda libre'), r.s === 200 && r.b.libre === true, r);
  r = await pedir('GET', '/mi-carrera/periodo?dias=7', t[V[1]]);
  ok(T('su semana: siete días, sus horas y sus carreras'), r.s === 200 && r.b.dias.length === 7 && r.b.segundos === r.b.dias.reduce((n, d) => n + d.segundos, 0) && r.b.segundos > 0 && r.b.terminadas === r.b.dias[6].terminadas && r.b.sinCliente >= 1 && r.b.soltadas >= 1, r);
  ok(T('30 días también; otro periodo es 400; la central no entra'), (await pedir('GET', '/mi-carrera/periodo?dias=30', t[V[1]])).b.dias?.length === 30 && (await pedir('GET', '/mi-carrera/periodo?dias=5', t[V[1]])).s === 400 && (await pedir('GET', '/mi-carrera/periodo')).s === 401);
  r = await pedir('GET', '/mi-carrera/hoy', t[V[1]]);
  ok(T('sus carreras de hoy: sólo las suyas, sin el lugar'), r.b.carreras?.[0]?.sinCliente === true && r.b.carreras.length === 1 && !JSON.stringify(r.b).includes('"lat"'), r.b);

  // ── lugares y programadas ──
  r = await pedir('POST', '/admin/lugares', c1, { nombre: '  Hospital ', ...CLIENTE });
  const lugarId = r.b.lugares?.[0]?.id;
  ok(T('guardar un lugar'), r.s === 200 && r.b.lugares[0].nombre === 'Hospital', r);
  ok(T('otra empresa no lo ve ni lo borra; un conductor tampoco'), (await pedir('GET', '/admin/lugares', ajena.token)).b.lugares.length === 0 && (await pedir('DELETE', '/admin/lugares/' + lugarId, ajena.token)).s === 404 && (await pedir('GET', '/admin/lugares', t[V[0]])).s === 403);
  ok(T('sin nombre o sin lugar, 400; borrarlo'), (await pedir('POST', '/admin/lugares', c1, { nombre: '', ...CLIENTE })).s === 400 && (await pedir('POST', '/admin/lugares', c1, { nombre: 'x' })).s === 400 && (await pedir('DELETE', '/admin/lugares/' + lugarId, c1)).b.lugares.length === 0);
  const para = Date.now() + 3600_000;
  r = await crear({ paraEn: para });
  ok(T('programada: guarda la hora; para la semana que viene, 400'), r.b.carrera?.paraEn === para && (await crear({ paraEn: Date.now() + 7 * 86400_000 })).s === 400, r);
  await pedir('POST', `/admin/carreras/${r.b.carrera.id}/cancelar`, c1, {});

  // ── cómo trabaja la empresa ──
  const ger = (await login(id + '-G')).token;
  // La lista difícil: título suelto, columnas en otro orden, filas en blanco, repetidas y a medias
  {
    const subir = (extra) => pedir('POST', '/admin/users/importar', ger, extra), M = ['Taxi', 'Móvil', 'Unidad'][tipo === 'taxi' ? 0 : 2];
    const csv = ['Conductores 2026', '', `Celular;${M};Apellidos y nombres;Usuario`, `951;${V[2]};Ramos Pilco Inés;`, '', `95-x;${V[3].toLowerCase()};Ñaupa Cutipa José;`, `1;NO-HAY;Sin Unidad;`, `2;${V[2]};;`, `3;;Sin Movil;`, `951;${V[2]};Ramos Pilco Inés;`, `4;${V[2]};Uno Dos;${X}rep`, `5;${V[2]};Otro Dos;${X}REP`].join('\r\n');
    const cuantos = async () => (await pedir('GET', '/admin/users', ger)).b.users.length, antes = await cuantos();
    const rev = (await subir({ archivo: Buffer.from('\ufeff' + csv).toString('base64'), nombre: 'lista.csv' })).b, de = (n) => rev.filas?.find(f => f.fila === n);
    ok(T('lista: cada fila lleva el número de su Excel, con las vacías contadas'), rev.filas?.map(f => f.fila).join() === '4,6,7,8,9,10,11,12', rev);
    ok(T('lista: entran las buenas y cada mala dice por qué'), de(4)?.ok && de(11)?.ok && /NO-HAY/.test(de(7)?.motivo) && /nombre/i.test(de(8)?.motivo) && de(6)?.combi === V[3] && de(6).ok && /Falta la/.test(de(9)?.motivo) && /Ya hay alguien/.test(de(10)?.motivo) && /ya está|existe|tomado/i.test(de(12)?.motivo), rev.filas);
    ok(T('lista: avisa qué columna no usa, y revisar no crea a nadie'), rev.ignoradas?.join() === 'Celular' && await cuantos() === antes, rev.ignoradas);
    const x = (await subir({ archivo: require('fs').readFileSync(__dirname + '/planillas/despacho-dificil.xlsx').toString('base64'), nombre: 'a.xlsx' })).b;
    ok(T('lista en .xlsx: también cuenta las filas que Excel no guarda'), x.filas?.map(f => f.fila).join() === '4,6,7,8,9,10,11,12', x);
  }
  // Quitar una unidad: sólo la gerencia, sólo la suya y sólo si nadie la maneja
  const gerAjena = (await login(otra + '-G')).token, quitar = (tk, v) => pedir('DELETE', '/admin/carreras/unidades/' + v, tk);
  await pedir('POST', '/admin/vehicles', ger, { vehicleId: id + '-LIBRE' });
  ok(T('quitar una unidad: la central 403, otra empresa 404, con conductor 409 y dice quién'), (await quitar(c1, id + '-LIBRE')).s === 403 && (await quitar(gerAjena, id + '-LIBRE')).s === 404
    && await (async () => { const x = await quitar(ger, V[1]); return x.s === 409 && x.b.motivo === 'gente' && /Todavía la maneja \S/.test(x.b.error); })());
  ok(T('sin conductor se quita, y no sale más'), (await quitar(ger, id + '-LIBRE')).s === 200 && (await quitar(ger, id + '-LIBRE')).s === 404 && !(await pedir('GET', '/admin/vehicles', ger)).b.vehicles.some(v => v.vehicleId === id + '-LIBRE'));
  ok(T('los ajustes no los cambia la central ni otra empresa'), (await pedir('POST', '/admin/carreras/ajustes', c1, { esperaSeg: 30 })).s === 403 && (await pedir('POST', '/admin/carreras/ajustes', t[V[0]], { esperaSeg: 30 })).s === 403);
  ok(T('un color que no se lee o una espera absurda, 400'), (await pedir('POST', '/admin/carreras/ajustes', ger, { color: '#FFFF00' })).s === 400 && (await pedir('POST', '/admin/carreras/ajustes', ger, { esperaSeg: 2 })).s === 400);
  await pedir('POST', '/admin/carreras/ajustes', ger, { esperaSeg: 45, unidad: 'móvil', unidades: 'móviles', color: '#0B6B33' });
  const lg = (await login(id + '-C')).modalidad;
  ok(T('la gerencia los cambia y rigen desde el próximo login'), lg.esperaSeg === 45 && lg.unidad === 'móvil' && lg.color === '#0B6B33' && lg.tipo === tipo, lg);
  const c9 = (await crear()).b.carrera.id;
  r = await ofrecer(c9, V[1]);
  ok(T('y desde la próxima oferta'), r.b.carrera?.oferta.esperaMs === 45_000, r);
  await pedir('POST', `/admin/carreras/${c9}/cancelar`, c1, {});
  ok(T('sin tocar a la otra empresa'), (await login(otra + '-C')).modalidad.esperaSeg === MODALIDADES[tipo].esperaSeg);
  // ── por orden de llegada ──
  await pedir('POST', '/admin/carreras/ajustes', ger, { orden: 'llegada' });
  const c10 = (await crear()).b.carrera.id;
  const cola = async (id) => (await pedir('GET', `/admin/carreras/${id}/cercanos`, c1)).b.unidades.map(u => u.vehicleId);
  const [P, Q] = await cola(c10);
  for (const v of [P, Q]) await pedir('POST', '/disponible', t[v], { libre: false });
  for (const v of [P, Q]) { await pedir('POST', '/disponible', t[v], { libre: true }); await new Promise(z => setTimeout(z, 20)); }
  const antes = (await cola(c10)).filter(v => v === P || v === Q);
  for (const v of [P, Q]) await pedir('POST', '/disponible', t[v], { libre: false });
  for (const v of [Q, P]) { await pedir('POST', '/disponible', t[v], { libre: true }); await new Promise(z => setTimeout(z, 20)); }
  const luego = (await cola(c10)).filter(v => v === P || v === Q);
  ok(T('por orden de llegada va primero la que espera hace más, no la más cercana'), P && Q && antes[0] === P && luego[0] === Q, [antes, luego]);
  await ofrecer(c10, Q);
  await pedir('POST', '/mi-carrera/responder', t[Q], { ofertaId: (await pedir('GET', '/mi-carrera', t[Q])).b.oferta.ofertaId, toma: false });
  const c11 = (await crear()).b.carrera.id;
  ok(T('dejarla cuesta el turno'), (await cola(c11)).filter(v => v === P || v === Q)[0] === P);
  for (const x of [c10, c11]) await pedir('POST', `/admin/carreras/${x}/cancelar`, c1, {});
  ok(T('un orden inventado, 400'), (await pedir('POST', '/admin/carreras/ajustes', ger, { orden: 'suerte' })).s === 400);
  await pedir('POST', '/admin/carreras/ajustes', ger, {});
  r = await pedir('GET', '/admin/carreras/periodo?dias=7', ger);
  ok(T('el periodo cuadra con el día, y no cuenta lo ajeno'), r.b.dias?.length === 7 && r.b.dias[6].total === (await pedir('GET', '/admin/carreras/dia', ger)).b.total && r.b.horas.reduce((a, b) => a + b) === r.b.total && (await pedir('GET', '/admin/carreras/periodo?dias=7', ajena.token)).b.total === (await pedir('GET', '/admin/carreras/dia', ajena.token)).b.total, r.b);
  ok(T('un conductor no ve los números'), (await pedir('GET', '/admin/carreras/periodo', t[V[0]])).s === 403);

  // ── cancelar, desde los tres estados ──
  q0.limpiar();
  r = await pedir('POST', `/admin/carreras/${c4}/cancelar`, c1, {});
  ok(T('cancelar mientras suena: al conductor se le retira'), r.b.carrera?.estado === 'cancelada' && await hasta(() => q0.ultimo('carrera_retirada')?.motivo === 'cancelada'), r);
  ok(T('y ya no la puede tomar'), (await responder(V[0], o3.ofertaId, true)).b.motivo === 'cancelada');
  ok(T('cancelar la pendiente'), (await pedir('POST', `/admin/carreras/${c3}/cancelar`, c1, {})).b.carrera?.estado === 'cancelada');
  const c5 = (await crear()).b.carrera.id;
  const o5 = (await ofrecer(c5, V[0])).b.carrera.oferta.ofertaId;
  await responder(V[0], o5, true);
  r = await pedir('POST', `/admin/carreras/${c5}/cancelar`, c1, {});
  ok(T('cancelar la tomada: la unidad vuelve a estar libre'), r.b.carrera?.estado === 'cancelada' && (await pedir('GET', '/mi-carrera', t[V[0]])).b.libre === true, r);

  // ── deshacer la cancelación ──
  const deshacer = (cid, tk = c1) => pedir('POST', `/admin/carreras/${cid}/deshacer`, tk, {});
  ok(T('deshacer: ni otra empresa ni una terminada'), (await deshacer(c5, ajena.token)).s === 404 && (await deshacer(cid)).s === 409);
  r = await deshacer(c5);
  ok(T('deshacer: vuelve a la lista sin unidad y con su voz; repetirlo no cambia nada'), r.b.carrera?.estado === 'pendiente' && !r.b.carrera.vehicleId && r.b.carrera.tieneAudio && (await deshacer(c5)).b.repetida === true, r);
  r = await ofrecer(c5, V[0]);
  ok(T('y se la puede volver a tomar la misma'), (await responder(V[0], r.b.carrera?.oferta?.ofertaId, true)).s === 200, r);
  // Con el cliente arriba y sin señal ya no figura en turno: igual no se lo mueve
  {
    const g2 = (await login(id + '-G')).token, quien = (await pedir('GET', '/admin/users', g2)).b.users.find(u => u.vehicleId === V[0] && u.role === 'driver');
    r = await pedir('POST', `/admin/users/${quien.unitId}/combis`, g2, { combis: [V[1]], actual: V[1] });
    ok(T('con una carrera en curso no se lo cambia de unidad'), r.s === 409, r);
  }
  await pedir('POST', `/admin/carreras/${c5}/cancelar`, c1, {});

  // ── otro conductor con el mando ──
  const g = (await login(id + '-G')).token;
  await pedir('POST', '/admin/users', g, { unitId: `${X}-REL`, name: 'Relevo', password: CLAVE, vehicleId: V[0] });
  const rel = (await login(`${X}-REL`)).token;
  const c6 = (await crear()).b.carrera.id;
  const o6 = (await ofrecer(c6, V[0])).b.carrera.oferta.ofertaId;
  r = await pedir('POST', '/mi-carrera/responder', rel, { ofertaId: o6, toma: true });
  ok(T('el que no tiene el mando de la unidad no responde por ella'), r.s === 409 && r.b.motivo === 'mando', r);
  ok(T('ni ve la voz'), (await pedir('GET', '/mi-carrera', rel)).b.oferta === null);
  await pedir('POST', `/admin/carreras/${c6}/cancelar`, c1, {});

  // ── lo que se rechaza ──
  r = await crear({ audio: 'data:audio/webm;base64,' + 'A'.repeat(AUDIO_MAX) });
  ok(T('una voz pasada de largo se rechaza diciendo por qué'), r.s === 413 && /15 segundos/.test(r.b.error), r);
  ok(T('algo que no es audio, sin lugar, sin voz ni referencia, o con referencia eterna: 400'),
    (await crear({ audio: 'data:text/html;base64,AAAA' })).s === 400 && (await crear({ lat: 'x' })).s === 400 &&
    (await crear({ audio: undefined, referencia: '  ' })).s === 400 && (await crear({ referencia: 'x'.repeat(141) })).s === 400);
  ok(T('sin sesión, 401; con la cuenta del otro lado, 403'), (await pedir('GET', '/admin/carreras', null)).s === 401 &&
    (await pedir('GET', '/admin/carreras', t[V[0]])).s === 403 && (await pedir('GET', '/mi-carrera', c1)).s === 403);

  // ── la voz no se guarda (24 h; acá, 3 s) ──
  const voces = () => { const db = new Database(DB, { readonly: true }); const n = db.prepare('SELECT COUNT(*) n FROM carreras WHERE companyId = ? AND cerradaEn IS NOT NULL AND audio IS NOT NULL').get(id).n; db.close(); return n; };
  ok(T('la voz de las carreras cerradas se borra al cumplir su plazo'), await hasta(() => voces() === 0, 9000), voces());

  clearInterval(pulso2);
  // ── sin señal ──
  const c7 = (await crear()).b.carrera.id;
  const callada = await hasta(async () => { r = await ofrecer(c7, V[3]); if (r.s === 200) { await pedir('POST', '/mi-carrera/responder', t[V[3]], { ofertaId: r.b.carrera.oferta.ofertaId, toma: false }); await sleep(800); } return r.s === 409; }, 18000);
  ok(T('no se ofrece a la que perdió la señal'), callada && /sin señal/.test(r.b.error), r);
  for (const x of [p1, p2, pAjena, q0, q1, ...Object.values(d)]) x.ws.terminate();
}

(async () => {
  // ── la tabla ──
  ok('modalidades: las que despachan traen los mismos campos', JSON.stringify(Object.keys(MODALIDADES.taxi)) === JSON.stringify(Object.keys(MODALIDADES.mototaxi)));
  ok('modalidades: un tipo raro no vale, y en la base cuenta como ruta', !tipoValido('__proto__') && !tipoValido('avion') && !tipoValido(null) && modalidadDe('avion').tipo === 'ruta');
  // Un `if` por tipo fuera de la tabla es el comienzo de dos programas
  const sueltos = ['server/carreras.js', 'server/index.js', 'server/cooperativas.js', 'project/carreras.html', 'project/conductor.html', 'project/empresa.html', 'project/carreras-comun.js']
    .filter(f => fs.existsSync(RAIZ + '/' + f) && /===?\s*['"](moto)?taxi['"]/.test(fs.readFileSync(RAIZ + '/' + f, 'utf8')));
  ok('nada decide por el nombre del tipo fuera de modalidades.js', sueltos.length === 0, sueltos);

  for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
  await arrancar();

  // ── (1) la empresa de ruta no nota nada ──
  await empresa('RUTA', null, 'R', 1);
  const lr = await login('RUTA-C'), lc = await login('R-01');
  ok('ruta: el login no trae ningún campo nuevo', !('modalidad' in lr) && !('modalidad' in lc) && !('tipo' in lr));
  await pedir('POST', '/presencia', lc.token, { estado: 'ruta' });
  await gps(lc.token, CLIENTE);
  const pr = await pantalla(lr.token);
  await hasta(() => pr.ultimo('state')?.units.length);
  const u = pr.ultimo('state').units[0];
  ok('ruta: el `state` no trae `libre`', !!u && !('libre' in u) && !JSON.stringify(pr.ultimo('state')).includes('"libre"'));
  for (const [m, ruta, tk, b] of [['GET', '/admin/carreras', lr.token], ['POST', '/admin/carreras', lr.token, { ...CLIENTE, referencia: 'x' }],
    ['GET', '/admin/carreras/1/cercanos', lr.token], ['POST', '/admin/carreras/1/ofrecer', lr.token, { vehicleId: 'R-01' }], ['POST', '/admin/carreras/1/cancelar', lr.token, {}],
    ['GET', '/mi-carrera', lc.token], ['GET', '/mi-carrera/periodo?dias=7', lc.token], ['POST', '/mi-carrera/recibida', lc.token, { ofertaId: 1 }], ['POST', '/mi-carrera/responder', lc.token, { ofertaId: 1, toma: true }],
    ['DELETE', '/admin/carreras/unidades/R-01', lr.token], ['POST', '/admin/carreras/1/deshacer', lr.token, {}], ['POST', '/mi-carrera/terminar', lc.token, {}], ['POST', '/mi-carrera/paso', lc.token, { carreraId: 1, paso: 'llegue' }], ['POST', '/mi-carrera/soltar', lc.token, { carreraId: 1, motivo: 'otro' }], ['GET', '/mi-carrera/hoy', lc.token],
    ['GET', '/admin/lugares', lr.token], ['GET', '/admin/carreras/ajustes', lr.token], ['GET', '/admin/carreras/periodo', lr.token], ['POST', '/disponible', lc.token, { libre: true }]]) {
    ok(`ruta: ${m} ${ruta} es 404`, (await pedir(m, ruta, tk, b)).s === 404);
  }
  pr.ws.terminate();
  { const db = new Database(DB, { readonly: true });
    ok('las empresas que ya estaban quedan como ruta', db.prepare("SELECT COUNT(*) n FROM companies WHERE tipo <> 'ruta'").get().n === 0); db.close(); }
  let mal = null; try { consola('alta', 'MALA', 'Mala', '--tipo', 'avion'); } catch (e) { mal = String(e.stderr); }
  ok('un tipo que no existe no se da de alta', /ruta, taxi, mototaxi/.test(mal || ''), mal);

  // ── (8) lo mismo con los dos ──
  await conTipo('taxi', 'T');
  await conTipo('mototaxi', 'M');

  { const db = new Database(DB, { readonly: true });
    const clases = db.prepare("SELECT DISTINCT action, clase FROM audit WHERE action LIKE 'carrera_%'").all();
    ok('todo queda en la Actividad, como operación del día', clases.length === 12 && clases.every(x => x.clase === 'operacion'), clases); db.close(); }
})().catch(e => { ok('la suite corrió entera', false, e.stack); })
  .finally(async () => {
    if (servidor) await apagar('SIGTERM').catch(() => {});
    for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
    console.log(fallas ? `\n=== ${fallas} FALLA(S) ===` : '\n=== TODO OK ===');
    process.exit(fallas ? 1 : 0);
  });
