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
//
// Los números de arranque son un supuesto: se afinan con la calle.
'use strict';

const MODALIDADES = Object.freeze({
  ruta: Object.freeze({
    despacha: false, unidad: 'combi', unidades: 'combis', conductor: 'chofer', icono: 'combi',
  }),
  taxi: Object.freeze({
    despacha: true, unidad: 'taxi', unidades: 'taxis', conductor: 'conductor', icono: 'auto',
    esperaSeg: 20, sugeridos: 5, radioM: 4000, intentos: 5,
  }),
  mototaxi: Object.freeze({
    despacha: true, unidad: 'mototaxi', unidades: 'mototaxis', conductor: 'conductor', icono: 'mototaxi',
    esperaSeg: 20, sugeridos: 5, radioM: 2000, intentos: 5,
  }),
});
const TIPO_INICIAL = 'ruta';

const tipoValido = (tipo) => typeof tipo === 'string' && Object.hasOwn(MODALIDADES, tipo);

// Un tipo desconocido en la base se trata como ruta: lo de siempre
function modalidadDe(tipo) {
  const t = tipoValido(tipo) ? tipo : TIPO_INICIAL;
  return { tipo: t, ...MODALIDADES[t] };
}

module.exports = { MODALIDADES, TIPO_INICIAL, tipoValido, modalidadDe };
