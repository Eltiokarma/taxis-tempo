// Lo común de las dos pantallas del modo despacho (carreras.html y
// conductor.html): la sesión, los pedidos, el mapa y los dibujos. JavaScript
// directo: esto lo abre un celular barato, y Babel en el teléfono cuesta.
//
// Las diferencias entre taxi y mototaxi llegan del servidor, en `modalidad`
// (server/modalidades.js). Acá se leen; no se pregunta por el nombre del tipo.
(function () {
  'use strict';

  // Abierta sin red, config.js no llega (nunca se cachea) y realtime.js se iría
  // al servidor que trae escrito. Estas pantallas hablan sólo con el suyo; por
  // eso este archivo se carga ANTES que realtime.js.
  if (!window.REALTIME_SERVER_URL) window.REALTIME_SERVER_URL = location.origin.replace(/^http/, 'ws');

  // ─── Día, noche o automática ───────────────────────────────
  // La misma regla que Prototipo.html: día de fábrica; automática es noche de
  // 18:30 a 5:30. El cambio es de un golpe: una letra a medio aclarar no se lee.
  const TEMAS = ['dia', 'noche', 'auto'];
  const tema = {
    get elegido() { try { const t = localStorage.getItem('carreras_tema'); return TEMAS.includes(t) ? t : 'dia'; } catch { return 'dia'; } },
    get oscuro() {
      if (this.elegido !== 'auto') return this.elegido === 'noche';
      const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
      return m >= 18 * 60 + 30 || m < 5 * 60 + 30;
    },
    elegir(t) { try { localStorage.setItem('carreras_tema', t); } catch {} this.poner(); },
    poner() {
      const o = this.oscuro;
      if ((document.documentElement.dataset.tema === 'noche') === o && this.puesto) return;
      this.puesto = true;
      if (o) document.documentElement.dataset.tema = 'noche'; else delete document.documentElement.dataset.tema;
      const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = o ? '#03060A' : '#F7FAFD';
      dispatchEvent(new Event('tema'));
    },
  };
  tema.poner(); setInterval(() => tema.poner(), 30_000);

  const JULIACA = [-15.4950, -70.1330];

  // ─── Pedidos ───────────────────────────────────────────────
  // `e.status` 0 es que no hubo respuesta: puede haber llegado o no
  async function api(metodo, ruta, token, cuerpo, ms = 8000) {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), ms);
    let res;
    try {
      res = await fetch(ruta, {
        method: metodo, signal: corte.signal, cache: 'no-store',
        headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      const datos = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new Error((datos && datos.error) || 'No se pudo'), { status: res.status, datos });
      if (!datos) throw Object.assign(new Error('Respuesta incompleta'), { status: 0 });
      return datos;
    } catch (e) {
      if (e.status !== undefined) throw e;
      throw Object.assign(new Error('Sin conexión con el servidor'), { status: 0 });
    } finally { clearTimeout(reloj); }
  }

  // Un enlace puede traer con quién entrar (`?usuario=U-01`): llena la puerta, y
  // la sesión guardada de otra cuenta no se le adelanta.
  const PEDIDO = (new URLSearchParams(location.search).get('usuario') || '').trim().toUpperCase().slice(0, 40);
  const sesion = (clave) => ({
    leer() { try { const d = JSON.parse(localStorage.getItem(clave) || 'null'); return PEDIDO && d && d.unitId !== PEDIDO ? null : d; } catch { return null; } },
    guardar(d) { try { localStorage.setItem(clave, JSON.stringify(d)); } catch {} },
    borrar() { try { localStorage.removeItem(clave); } catch {} },
  });

  // La puerta. `alEntrar` recibe lo que contestó el login, y puede tirar un
  // Error con el texto que se muestra.
  // La hermana de Micros Tempo: el mismo reloj en la «o»
  const LOGOTIPO = `<div class="logotipo" role="img" aria-label="taxis tempo">taxis&nbsp;temp<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="8"/><path d="M50 4v12M50 84v12M4 50h12M84 50h12M50 50L38 34M50 50l15-17" stroke="currentColor" stroke-width="8" stroke-linecap="round" fill="none"/></svg></div>`;
  function ingreso(caja, { titulo, alEntrar, aviso }) {
    caja.innerHTML = `<form novalidate>${LOGOTIPO}
      <h1 class="titular"></h1>
      <label>Usuario <input name="usuario" autocomplete="username" autocapitalize="characters" spellcheck="false"></label>
      <label>Contraseña <input name="clave" type="password" autocomplete="current-password"></label>
      <div class="error" role="alert" hidden></div>
      <button class="primario">Entrar</button></form>`;
    const f = caja.querySelector('form'), error = caja.querySelector('.error'), boton = caja.querySelector('button');
    caja.querySelector('h1').textContent = titulo;
    if (PEDIDO) f.usuario.value = PEDIDO;
    const decir = (t) => { error.textContent = t || ''; error.hidden = !t; };
    decir(aviso);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (boton.disabled) return;
      decir(''); boton.disabled = true; boton.textContent = 'Entrando…';
      try { await alEntrar(await api('POST', '/auth/login', null, { user: f.usuario.value.trim(), password: f.clave.value })); }
      catch (e) { if (e instanceof TypeError || e instanceof ReferenceError) console.error(e); decir(e.message); }
      finally { boton.disabled = false; boton.textContent = 'Entrar'; }
    });
  }

  // ─── Dibujos ───────────────────────────────────────────────
  const trazo = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  // `modalidad.icono` elige uno de estos
  const VEHICULOS = {
    auto: trazo('<path d="M3 16v-3l2-1 2-5h9l3 5 2 1v3h-2M9 16h6M3 16h2"/><circle cx="7" cy="16.5" r="2"/><circle cx="17" cy="16.5" r="2"/>'),
    mototaxi: trazo('<path d="M8 17V6h9q3 4 3 9M8 6 4 13M4 15l0-2h4M8 12h12"/><circle cx="4.5" cy="17.5" r="2"/><circle cx="18" cy="17.5" r="2"/><path d="M8 17h8"/>'),
  };
  // El vehículo de frente, debajo del letrero de techo del conductor. Lo que
  // cambia entre un taxi y un mototaxi es esta tabla. Adentro va la gente: el
  // que maneja, y el pasajero cuando está ocupado. `n` separa los degradados
  // de cada copia: dos iguales en la página comparten el de la primera.
  const busto = (clase, x, y, k) => `<g class="${clase}" transform="translate(${x} ${y}) scale(${k})"><ellipse rx="12.500" ry="15"/><path d="M-6 10V20Q-31 23-34 62H34Q31 23 6 20V10z"/></g>`;
  const frente = ({ carro, vidrio, extra, chofer, pasajero }) => (n) => `<svg viewBox="0 0 320 178" aria-hidden="true">
    <defs><linearGradient id="chapa${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="ch1"/><stop offset=".35" class="ch2"/><stop offset="1" class="ch3"/></linearGradient>
      <linearGradient id="vidrio${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#23394A"/><stop offset="1" stop-color="#0B141C"/></linearGradient>
      <radialGradient id="luz${n}" cx=".5" cy="0" r=".62"><stop offset="0" class="lz" stop-opacity=".95"/><stop offset="1" class="lz" stop-opacity="0"/></radialGradient>
      <clipPath id="hueco${n}"><path d="${vidrio}"/></clipPath></defs>
    <path d="${carro}" fill="url(#chapa${n})" class="canto"/><path d="${carro}" fill="url(#luz${n})" class="derrame"/>
    <path d="${vidrio}" fill="url(#vidrio${n})" stroke="#0B141C" stroke-width="3"/>
    <g clip-path="url(#hueco${n})">${busto('pasajero', ...pasajero)}${busto('chofer', ...chofer)}<path d="M96 24L30 190h36L142 24z" fill="#fff" opacity=".07"/></g>${extra}</svg>`;
  const TECHOS = {
    auto: frente({ carro: 'M12 178Q46 56 90 24Q108 10 160 10T230 24Q274 56 308 178z', vidrio: 'M38 178Q66 64 100 41Q116 31 160 31T220 41Q254 64 282 178z',
      extra: '<path d="M98 19Q118 13 160 13T222 19" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".75"/><rect x="142" y="36" width="36" height="11" rx="5" fill="#0B141C" stroke="#4A6274" stroke-width="1.5"/>', chofer: [204, 70, 1], pasajero: [116, 74, .88] }),
    mototaxi: frente({ carro: 'M34 50Q38 10 78 10H242Q282 10 286 50L278 60L292 178H28L42 60z', vidrio: 'M58 62H262L274 178H46z',
      extra: '<path d="M34 48q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0q15.750 17 31.500 0L280 34H40z" fill="var(--toldo)"/><path d="M60 15H260" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>', chofer: [186, 86, .9], pasajero: [110, 89, .78] }),
  };
  const DIBUJO = {
    ojo: trazo('<path d="M2 12q10-14 20 0q-10 14-20 0z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
    lapiz: trazo('<path d="M4 20l1-5L16 4l4 4L9 19z"/>'),
    campana: trazo('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'),
    salir: trazo('<path d="M10 4H4v16h6M9 12h12M17 8l4 4-4 4"/>'),
    lugar: trazo('<path d="M12 22Q5 14 5 9a7 7 0 0 1 14 0q0 5-7 13z"/><circle cx="12" cy="9" r="2.500"/>'),
    sigue: trazo('<path d="M9 5l7 7-7 7"/>'), vuelve: trazo('<path d="M15 5l-7 7 7 7"/>'),
    mapa: trazo('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>'),
    candado: trazo('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    abierto: trazo('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.500-2"/>'),
    persona: trazo('<circle cx="12" cy="7" r="4" fill="currentColor"/><path d="M4 21q0-8 8-8t8 8z" fill="currentColor"/>'),
    pausa: trazo('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
    duda: trazo('<path d="M8 9q0-4 4-4t4 4q0 3-4 4v2M12 19v.2" stroke-width="2.8"/>'),
    altavoz: trazo('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16.5 8.5q3 3.5 0 7M19 6q5 6 0 12"/>'),
    tilde: trazo('<path d="M4 13l5 5L20 6" stroke-width="3.4"/>'),
    telefono: trazo('<path d="M6 3h3l2 5-2.500 1.500a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>'),
    sol: trazo('<circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
    luna: trazo('<path d="M20 14A8.500 8.500 0 0 1 10 4a8.500 8.500 0 1 0 10 10z" fill="currentColor"/>'),
    ajustes: trazo('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>'),
    globo: trazo('<path d="M4 5h16v11H11l-5 4v-4H4z"/>'),
    lista: trazo('<path d="M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1" stroke-width="2.6"/>'),
    enviar: trazo('<path d="M4 12h15M13 6l6 6-6 6" stroke-width="2.8"/>'),
    ir: trazo('<path d="M21 3L3 10.500l7.500 3L13.500 21z"/>'),
    microfono: trazo('<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11q0 7 7 7t7-7M12 18v3"/>'),
  };
  const ESTADOS = {
    libre: { uno: 'libre', varios: 'libres' }, ocupada: { uno: 'ocupada', varios: 'ocupadas', dibujo: 'persona' },
    ausente: { uno: 'ausente', varios: 'ausentes', dibujo: 'pausa' }, sinsenal: { uno: 'sin señal', varios: 'sin señal', dibujo: 'duda' },
  };
  // Lo que no se sabe pesa más que lo que se supo: sin señal, ni «libre» vale
  const estadoDe = (u) => u.sinSenal ? 'sinsenal' : u.presencia === 'ausente' ? 'ausente' : u.libre === false ? 'ocupada' : 'libre';
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fichaUnidad = (estado, texto, modalidad, extra = '') =>
    `<span class="uni ${estado} ${extra}">${ESTADOS[estado].dibujo ? DIBUJO[ESTADOS[estado].dibujo] : (VEHICULOS[modalidad.icono] || VEHICULOS.auto)}<span>${esc(texto)}</span></span>`;
  const distancia = (m) => m == null ? '' : m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

  // ─── El mapa ───────────────────────────────────────────────
  // La misma cascada que Prototipo.html (`CapaCascada`): donde hay mapa propio
  // sale de este servidor, y si una cuadra falla la cubre el proveedor.
  const ZONAS = window.TILES_ZONAS || {};
  function zonaDe(c) {
    const n = 2 ** c.z, lon = (c.x + 0.5) / n * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (c.y + 0.5) / n))) * 180 / Math.PI;
    return Object.keys(ZONAS).find(id => {
      const z = ZONAS[id];
      return c.z >= z.zooms[0] && c.z <= z.zooms[1] && lon >= z.bbox[0] && lon <= z.bbox[2] && lat >= z.bbox[1] && lat <= z.bbox[3];
    }) || null;
  }
  function crearMapa(caja, opciones = {}) {
    const mapa = L.map(caja, { center: JULIACA, zoom: 15, zoomControl: false, ...opciones });
    mapa.attributionControl.setPrefix(false);
    const Cascada = L.TileLayer.extend({
      getTileUrl(c) {
        const id = zonaDe(c);
        if (!id) return L.TileLayer.prototype.getTileUrl.call(this, c);
        const e = tema.oscuro ? 'oscuro' : 'claro';
        const v = ZONAS[id].versiones && ZONAS[id].versiones[e];
        return `/tiles/xyz/${id}/${e}${v ? '/v' + v : ''}/${c.z}/${c.x}/${c.y}.png`;
      },
      createTile(c, listo) {
        const t = L.TileLayer.prototype.createTile.call(this, c, listo);
        if (zonaDe(c)) {
          const socorro = L.TileLayer.prototype.getTileUrl.call(this, c), alFallar = t.onerror;
          t.onerror = function (e) { if (t.src === socorro) return alFallar && alFallar.call(this, e); t.src = socorro; };
        }
        return t;
      },
    });
    const proveedor = () => `https://maps.geoapify.com/v1/tile/${tema.oscuro ? 'dark-matter' : 'positron'}/{z}/{x}/{y}{r}.png?apiKey=${window.TILES_KEY || ''}`;
    const capa = new Cascada(proveedor(), {
      maxZoom: 19,
      attribution: '<a href="https://www.geoapify.com/">Geoapify</a> · © OpenMapTiles · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(mapa);
    addEventListener('tema', () => capa.setUrl(proveedor()));
    return mapa;
  }
  // ─── Hablar apretando ──────────────────────────────────────
  // Un botón que graba mientras se mantiene apretado, con el dedo o con la
  // barra espaciadora. `alEstado(texto)` va contando; `alListo(dataUrl, seg)`
  // recibe la voz; `alFallar(texto)` dice qué hacer.
  let grabacion = null;
  const grabando = () => !!grabacion;
  function soltar() { if (grabacion) { grabacion.suelto = true; if (grabacion.parar) grabacion.parar(); } }
  async function grabar(boton, { maxMs, alEstado, alListo, alFallar, sinMicro = '' }) {
    if (grabacion) return;
    const g = grabacion = { suelto: false, trozos: [] };
    const fin = () => { if (grabacion === g) grabacion = null; boton.classList.remove('grabando'); };
    const fallar = (t) => { fin(); alFallar(t); };
    if (!navigator.mediaDevices || !window.MediaRecorder) { fallar('Este navegador no deja usar el micrófono aquí. ' + sinMicro); return; }
    alEstado('Espera…');
    let audio;
    try { audio = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { fallar('No hay permiso para el micrófono. Actívalo en el navegador. ' + sinMicro); return; }
    const apagar = () => audio.getTracks().forEach(t => t.stop());
    if (g.suelto) { apagar(); fallar('Mantén apretado mientras hablas y suelta al terminar.'); return; }
    const tipo = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
    let grabador;
    try { grabador = new MediaRecorder(audio, { ...(tipo ? { mimeType: tipo } : {}), audioBitsPerSecond: 24_000 }); grabador.start(); }
    catch { apagar(); fallar('El micrófono no arrancó. Prueba de nuevo.'); return; }
    const desde = performance.now();
    boton.classList.add('grabando');
    const contar = () => {
      const queda = Math.max(0, maxMs - (performance.now() - desde));
      alEstado(`Habla. Quedan ${Math.ceil(queda / 1000)} s`);
      if (!queda) soltar();
    };
    contar();
    const reloj = setInterval(contar, 100);
    grabador.ondataavailable = (e) => { if (e.data.size) g.trozos.push(e.data); };
    grabador.onstop = () => {
      const duro = performance.now() - desde;
      clearInterval(reloj); apagar(); fin();
      if (duro < 600 || !g.trozos.length) { alFallar('Quedó muy corta. Mantén apretado mientras hablas.'); return; }
      const lector = new FileReader();
      lector.onload = () => alListo(lector.result, Math.max(1, Math.round(duro / 1000)));
      lector.onerror = () => alFallar('La grabación no se pudo leer. Prueba de nuevo.');
      lector.readAsDataURL(new Blob(g.trozos, { type: grabador.mimeType || tipo }));
    };
    g.parar = () => { if (grabador.state === 'recording') grabador.stop(); };
  }
  function apretarParaHablar(b, opciones) {
    b.classList.add('apretar');
    b.addEventListener('pointerdown', (ev) => { if (ev.button || b.disabled) return; ev.preventDefault(); try { b.setPointerCapture(ev.pointerId); } catch {} grabar(b, opciones); });
    for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, soltar);
    b.addEventListener('keydown', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); if (!ev.repeat && !b.disabled) grabar(b, opciones); } });
    b.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') soltar(); });
    b.addEventListener('blur', soltar);
    b.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  // ─── La conversación ───────────────────────────────────────
  const hora = (t) => new Date(t).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
  const hace = (t) => { const m = Math.max(0, Math.floor((Date.now() - t) / 60_000)); return m < 1 ? 'recién' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const SOS_TIPOS = { mecanica: 'Falla mecánica', accidente: 'Accidente', policia: 'Policía' };
  // Un mensaje del servidor, venga del historial o recién llegado
  const mensaje = (m) => ({ id: m.msgId ?? m.sosId, tipo: m.kind || { chat_msg: 'chat', voice_msg: 'voice', photo_msg: 'photo', sos_alert: 'sos' }[m.type] || 'chat',
    de: m.unitId, nombre: m.driverName, rol: m.role, unidad: m.vehicleId || null, para: m.toVehicleId || null, persona: m.toPersonId || null,
    texto: m.text, data: m.data || null, seg: m.duration, en: m.timestamp, sosTipo: m.sosTipo, atendido: m.atendidoPorNombre || null });
  const globo = (m, { mio, quien, extra = '', clase = '' }) => {
    const cuerpo = m.tipo === 'voice' ? (m.data || m.id != null ? `<button class="oir" data-oir="${esc(m.id)}">${DIBUJO.altavoz}Voz, ${m.seg || 1} s</button>` : 'Nota de voz')
      : m.tipo === 'sos' ? `Pidió ayuda${m.sosTipo ? ': ' + SOS_TIPOS[m.sosTipo].toLowerCase() : ''}${m.atendido ? `. Lo atendió ${esc(m.atendido)}` : ''}`
      : m.tipo === 'photo' ? 'Foto' : esc(m.texto);
    return `<div class="globo ${mio ? 'mio' : ''} ${m.tipo === 'sos' ? 'sos' : ''} ${clase}"><small>${esc(quien)}${quien ? ' · ' : ''}${hora(m.en)}${extra}</small>${cuerpo}</div>`;
  };
  // Los números que no cambian. El de la central y el serenazgo los da la empresa
  const telefonos = (marca) => [
    marca && marca.central && { n: marca.central, t: 'Tu central', s: marca.nombre || '' },
    { n: '105', t: 'Policía', s: '' }, { n: '106', t: 'SAMU', s: 'Ambulancia' }, { n: '116', t: 'Bomberos', s: 'Accidentes y rescate' },
    marca && marca.serenazgo && { n: marca.serenazgo, t: 'Serenazgo', s: '' }].filter(Boolean)
    .map(x => `<a class="telefono" href="tel:${esc(x.n.replace(/[^\d+]/g, ''))}"><span>${esc(x.t)}${x.s ? `<small>${esc(x.s)}</small>` : ''}</span><b class="dato">${esc(x.n)}</b></a>`).join('');
  const logo = (marca) => marca && marca.logo ? `<span class="logo"><img src="${esc(marca.logo)}" alt=""></span>`
    : `<span class="logo" aria-hidden="true">${esc((marca && marca.iniciales) || 'T')}</span>`;

  const marcaCliente = (donde) => L.marker(donde, {
    zIndexOffset: 2000, keyboard: false, interactive: false,
    icon: L.divIcon({ className: 'marca-cliente', iconSize: [38, 48], iconAnchor: [19, 46],
      html: '<svg width="38" height="48" viewBox="0 0 38 48"><path d="M19 46Q3 29 3 19a16 16 0 0 1 32 0q0 10-16 27z" class="pin" stroke="#fff" stroke-width="3"/><circle cx="19" cy="15" r="4.5" fill="#fff"/><path d="M10.5 27q0-7 8.5-7t8.5 7z" fill="#fff"/></svg>' }),
  });
  const marcaUnidad = (donde, html, tocable = false) => L.marker(donde, { keyboard: false, interactive: tocable,
    icon: L.divIcon({ className: 'marca-unidad', html }) });

  // El plazo lo dice el servidor en milisegundos que RESTAN; acá se cuenta con
  // el reloj monótono, que no salta si el teléfono corrige la hora.
  const plazo = (restanMs, esperaMs) => {
    const fin = performance.now() + restanMs;
    return { restan: () => Math.max(0, fin - performance.now()), parte: () => Math.max(0, Math.min(1, (fin - performance.now()) / esperaMs)) };
  };

  // Abre rápido y sin red. Si falla, la página anda igual.
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(() => {}));

  window.Carreras = { tema, grabando, apretarParaHablar, mensaje, globo, hora, hace, telefonos, logo, SOS_TIPOS, api, sesion, ingreso, VEHICULOS, TECHOS, DIBUJO, ESTADOS, estadoDe, esc, fichaUnidad, distancia, crearMapa, marcaCliente, marcaUnidad, plazo };
})();
