// Qué clase de empresa es: de ruta fija (combis), de taxis o de mototaxis.
//
// Puro: ni base, ni HTTP. TODO lo que separa a un taxi de un mototaxi está en
// esta tabla. Si hace falta que uno haga algo distinto, se agrega una columna
// acá y el código la lee; un `if (tipo === 'mototaxi')` suelto en otro archivo
// es el comienzo de dos programas que se separan.
//
//   despacha     la central le manda carreras a cada unidad
//   unidad(es)   cómo se le dice al vehículo en pantalla
//   conductor    cómo se le dice al que lo maneja
//   icono        qué dibujo usa (project/carreras-comun.js)
//   esperaSeg    cuánto suena una carrera antes de vencer
//   sugeridos    cuántas unidades se le proponen a la central
//   radioM       hasta dónde una unidad cuenta como cercana
//   intentos     a cuántas unidades pasa sola una carrera antes de volver
//                a la central
//   orden        a quién se propone primero: `cerca` la más cercana, `llegada`
//                la que lleva más rato esperando, entre las que están cerca
//
// Los números de arranque son un supuesto: se afinan con la calle.
'use strict';

const MODALIDADES = Object.freeze({
  ruta: Object.freeze({
    despacha: false, unidad: 'combi', unidades: 'combis', conductor: 'chofer', icono: 'combi',
  }),
  taxi: Object.freeze({
    despacha: true, unidad: 'taxi', unidades: 'taxis', conductor: 'conductor', icono: 'auto',
    esperaSeg: 20, sugeridos: 5, radioM: 4000, intentos: 5, orden: 'cerca',
  }),
  mototaxi: Object.freeze({
    despacha: true, unidad: 'mototaxi', unidades: 'mototaxis', conductor: 'conductor', icono: 'mototaxi',
    esperaSeg: 20, sugeridos: 5, radioM: 2000, intentos: 5, orden: 'cerca',
  }),
});
const TIPO_INICIAL = 'ruta';

const tipoValido = (tipo) => typeof tipo === 'string' && Object.hasOwn(MODALIDADES, tipo);

// Un tipo desconocido en la base se trata como ruta: lo de siempre
function modalidadDe(tipo) {
  const t = tipoValido(tipo) ? tipo : TIPO_INICIAL;
  return { tipo: t, ...MODALIDADES[t] };
}

// Lo que cada empresa puede cambiar de su modalidad, con sus topes. Lo que
// falta queda como viene de fábrica; lo que no se entiende se rechaza.
const COLORES = Object.freeze(['#1668C4', '#0B6B33', '#5B3FA6', '#0B5F66', '#8A3A00', '#22384F']);
const ORDENES = Object.freeze(['cerca', 'llegada']);
const NUMEROS = Object.freeze({
  esperaSeg: [10, 60, 'Los segundos que suena van de 10 a 60'],
  radioM: [300, 20_000, 'La distancia va de 300 metros a 20 kilómetros'],
  intentos: [1, 15, 'A cuántas pasa sola va de 1 a 15'],
});
function ajustesValidos(crudo) {
  const ajustes = {};
  for (const [k, [min, max, error]] of Object.entries(NUMEROS)) {
    if (crudo[k] == null || crudo[k] === '') continue;
    const n = Number(crudo[k]);
    if (!Number.isInteger(n) || n < min || n > max) return { error };
    ajustes[k] = n;
  }
  for (const k of ['unidad', 'unidades']) {
    if (crudo[k] == null || crudo[k] === '') continue;
    const t = typeof crudo[k] === 'string' ? crudo[k].trim().toLowerCase() : '';
    if (!/^[\p{L}][\p{L} ]{1,17}$/u.test(t)) return { error: 'Cómo llaman a sus unidades va en letras, hasta 18' };
    ajustes[k] = t;
  }
  if (crudo.color != null && crudo.color !== '') {
    // De una lista, y no libre: en todos se lee la letra blanca (4,5 o más)
    if (!COLORES.includes(crudo.color)) return { error: 'Ese color no está en la lista' };
    ajustes.color = crudo.color;
  }
  if (crudo.orden != null && crudo.orden !== '') {
    if (!ORDENES.includes(crudo.orden)) return { error: 'El orden es «cerca» o «llegada»' };
    ajustes.orden = crudo.orden;
  }
  return { ajustes };
}

module.exports = { COLORES, ajustesValidos, MODALIDADES, TIPO_INICIAL, tipoValido, modalidadDe };
