// La demo del modo despacho en una dirección de internet, en un solo servicio.
//
// Con DEMO_DESPACHO=1 y MODO=demo, el servidor prende a su lado las dos flotas
// inventadas (`herramientas/flota-despacho.js`, taxi y mototaxi) y la raíz pasa
// a ser una página con los enlaces. Sin la variable este archivo ni se carga.
//
// No necesita volumen: si el despliegue borra la base, las flotas se dan de
// alta otra vez solas. Por eso mismo no guarda nada que valga la pena.
'use strict';

const path = require('path');
const { randomBytes } = require('crypto');
const { spawn } = require('child_process');

const PEDIDA = process.env.DEMO_DESPACHO === '1';
const CLAVE_MIN = 8;
const FLOTAS = [
  { tipo: 'taxi', titulo: 'Taxi', central: 'DEMO-TAXI-CENTRAL', gerencia: 'DEMO-TAXI-GERENTE', conductor: 'U-01' },
  { tipo: 'mototaxi', titulo: 'Mototaxi', central: 'DEMO-MOTO-CENTRAL', gerencia: 'DEMO-MOTO-GERENTE', conductor: 'M-01' },
];

// Antes que nada en index.js: acá se decide con qué variables arranca
function preparar() {
  if (String(process.env.MODO || '').trim().toLowerCase() !== 'demo') {
    console.error('✖ DEMO_DESPACHO=1 sólo funciona con MODO=demo. La demo no se prende.');
    return false;
  }
  if (!process.env.TZ) process.env.TZ = 'America/Lima';
  // La dirección es pública: nadie se da de alta solo, y la cuenta que
  // administra todo no queda esperando al primero que la pida.
  delete process.env.OPEN_REGISTRATION;
  if (!process.env.DISPATCH_PASSWORD) process.env.DISPATCH_PASSWORD = randomBytes(24).toString('base64url');
  return true;
}

const falta = () => (String(process.env.DEMO_CLAVE || '').length < CLAVE_MIN
  ? `Falta la variable DEMO_CLAVE, de ${CLAVE_MIN} letras o más.` : null);

const PAGINA = () => `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Demo de despacho</title>
<link rel="icon" href="/icon-conductor-192.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=JetBrains+Mono:wght@700;800&display=swap">
<link rel="stylesheet" href="/carreras-comun.css">
<style>
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; }
  h1 { font-size: 30px; line-height: 1.15; margin: 0 0 10px; } h2 { font-size: 22px; margin: 0 0 14px; }
  p { margin: 0 0 14px; color: var(--fg2); max-width: 60ch; }
  .flotas { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 32px; margin: 28px 0; }
  .paso { display: grid; gap: 6px; margin-bottom: 18px; }
  a.ir { display: grid; place-items: center; min-height: 52px; border-radius: 14px; background: var(--acento); color: var(--sobrePin); font-weight: 700; text-decoration: none; }
  a.ir.otra { background: var(--boton); color: var(--fg); }
  .probar { padding-left: 24px; max-width: 60ch; margin: 0 0 14px; } .probar li { margin-bottom: 10px; }
  .aviso { background: var(--ambarFondo); border: 1px solid var(--ambarBorde); color: var(--ambarTinta2); border-radius: 12px; padding: 12px 14px; }
</style></head><body><main>
<div class="logotipo" role="img" aria-label="taxis tempo" style="margin-bottom:20px">taxis&nbsp;temp<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="8"/><path d="M50 4v12M50 84v12M4 50h12M84 50h12M50 50L38 34M50 50l15-17" stroke="currentColor" stroke-width="8" stroke-linecap="round" fill="none"/></svg></div>
<h1 class="titular">Despacho de taxis y mototaxis</h1>
<p>La central manda la carrera con su voz a la unidad más cercana, y el conductor la toma o la deja deslizando. Las unidades son inventadas, andan por Juliaca y contestan solas.</p>
${falta() ? `<p class="aviso" role="alert">La demo todavía no está lista. ${falta()}</p>` : ''}
<p><b>Abre la central en la computadora y el conductor en el celular.</b></p>
<div class="flotas">${FLOTAS.map(f => `
<section><h2 class="titular">${f.titulo}</h2>
  <div class="paso"><a class="ir" href="/carreras.html?usuario=${f.central}">Abrir la central</a><span>Usuario <b class="dato">${f.central}</b></span></div>
  <div class="paso"><a class="ir otra" href="/conductor.html?usuario=${f.conductor}">Abrir el conductor</a><span>Usuario <b class="dato">${f.conductor}</b></span></div>
  <div class="paso"><a class="ir otra gerencia" href="/empresa.html?usuario=${f.gerencia}">Abrir la gerencia</a><span>Usuario <b class="dato">${f.gerencia}</b></span></div>
</section>`).join('')}
</div>
<h2 class="titular">Qué probar</h2>
<ol class="probar">
<li>En el conductor, toca «Empezar turno».</li>
<li>En la central, toca el mapa o un lugar guardado, mantén apretado para hablar y manda la carrera a la unidad del conductor.</li>
<li>En el conductor, desliza para tomarla. Avanza con el botón grande: ya llegué, cliente a bordo, terminé. La central lo ve en cada paso.</li>
<li>Escríbanse: en la central toca una unidad, en el conductor «La central».</li>
<li>Desliza el SOS del conductor hasta el final. En la central suena hasta que alguien toca «Atendido».</li>
<li>En el conductor, mira «Mapa» y «Tú»: sus horas y carreras de 7 y 30 días, y qué ve de él la central.</li>
<li>En «Ajustes» pon la pantalla de noche.</li>
<li>En la gerencia cambia el logo, el color y cómo llaman a las unidades, y mira los números.</li>
</ol>
<p>Las demás carreras las manda otra operadora inventada, para que la central tenga movimiento.</p>
<p>La clave es la misma para todos: pídesela a quien te pasó esta dirección.</p>
<p>El conductor aparece en Juliaca aunque estés en otro lugar. La demo se reinicia de vez en cuando y empieza de cero: si te saca, entra otra vez.</p>
</main></body></html>`;

function montar(app) {
  app.get(['/', '/demo'], (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/html; charset=utf-8').send(PAGINA());
  });
}

// Con el servidor ya escuchando. Si una flota se cae, vuelve sola.
function prender(puerto) {
  if (falta()) { console.error('✖ Demo de despacho: ' + falta()); return; }
  const vivas = new Set();
  let cerrando = false;
  const lanzar = (f) => {
    if (cerrando) return;
    const desde = Date.now();
    // La clave va por el entorno y no por argumento, que se ve en la lista de procesos
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'herramientas', 'flota-despacho.js'),
      '--tipo', f.tipo, '--telefono', f.conductor, '--servidor', `http://localhost:${puerto}`], { stdio: 'inherit' });
    vivas.add(p);
    p.on('error', (e) => console.error(`Demo de despacho: no se pudo prender la flota de ${f.tipo}: ${e.message}`));
    p.on('close', () => {
      vivas.delete(p);
      if (cerrando) return;
      const espera = Date.now() - desde > 60_000 ? 3000 : 15_000;
      console.error(`Demo de despacho: la flota de ${f.tipo} se cortó; vuelve en ${espera / 1000} s`);
      setTimeout(lanzar, espera, f).unref();
    });
  };
  // Una después de la otra: las dos escriben en la base al darse de alta
  FLOTAS.forEach((f, i) => setTimeout(lanzar, i * 4000, f).unref());
  process.on('exit', () => { cerrando = true; for (const p of vivas) p.kill(); });
}

module.exports = { PEDIDA, preparar, montar, prender };
