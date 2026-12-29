# Decisiones tomadas sin preguntar

Todas se pueden deshacer. Las que conviene confirmar van primero.

| Qué | Por qué | Cómo se deshace |
|---|---|---|
| Pasar sola a la siguiente viene **apagado**; la operadora lo prende y se recuerda en su equipo | El primer pedido era que la lista volviera a ella | `pasaSola` en `project/carreras.html` |
| Sola llega a 5 unidades como máximo, sólo cercanas y que no la vieron | Insistir con quien dijo que no molesta; una lejana la decide una persona | `intentos` en `server/modalidades.js` |
| 20 s de espera; cerca es 4 km en taxi y 2 km en mototaxi | Supuesto de arranque, sin medir en la calle | `server/modalidades.js` |
| El conductor no ve a sus compañeros | No lo necesita y es información de otros | `estadoPara` en `server/carreras.js` |
| Al reasignar, la carrera queda quieta en la lista | La operadora habla con el cliente antes de mandarla de nuevo | `reasignar` en `server/carreras.js` |
| El resumen cuenta cuántas dejó o no contestó cada unidad | El dueño lo va a pedir; ver la pregunta 2 de `USUARIOS.md` | `resumenDelDia` en `server/carreras.js` |
| Conductor y central tienen **un solo hilo** de mensajes por unidad, no tres canales | Manejando no se elige canal. Lo dicho a toda la flota aparece ahí mismo, marcado | `alMensaje` en `project/conductor.html` |
| La voz de la central suena sola y el texto se lee en voz alta | Es lo que hoy hace la radio. Se apaga en Ajustes | `gustos.voz` en `project/conductor.html` |
| Con el cliente a bordo no se puede devolver la carrera | Dejarlo a mitad de camino no es un botón; se habla con la central | `/mi-carrera/soltar` en `server/carreras.js` |
| Una falla mecánica deja la unidad ocupada; los otros motivos, libre | Si no, le vuelve a sonar otra carrera varado | igual |
| Una programada **no se manda sola**: suena 10 minutos antes y la manda una persona | Mandarla sola a las 5 de la mañana a quien no contesta deja al cliente parado | `AVISAR_ANTES_MS` en `project/carreras.html` |
| El color de la empresa se elige de una lista de 6 | En todos se lee la letra blanca; uno libre podía dejar botones ilegibles | `COLORES` en `server/modalidades.js` |
| De noche no se usa el color de la empresa | Esos colores no se leen sobre negro | `ponerColor` |
| El SOS suena aunque la central esté en silencio | Callar una alerta sin verla es el error caro | `tono` en `project/carreras.html` |
| En la demo hay una operadora inventada que manda carreras | Una central vacía no se entiende | `otraOperadora` en `herramientas/flota-despacho.js` |
| Las carreras viejas de la demo son inventadas, con la hora corrida | Para que «El día» tenga qué mostrar | `sembrar`, igual |
| Por orden de llegada: sólo entre las que están cerca, y dejar o no contestar manda al final de la cola | Si no, el primero frena a todos; y una lejana no le sirve al cliente | `cercanas` y `carrera_cola` en `server/carreras.js` |
| Cancelarla o reasignarla no le quita el turno a la unidad | No fue culpa del conductor | igual |
| Las claves nuevas las inventa la página y se ven una sola vez | Que la gerencia no ponga «123456», ni quede escrita en ningún lado | `claveNueva` en `project/empresa.html` |
| La puerta dice «taxis tempo» con el reloj de Micros Tempo; adentro manda la marca de la empresa | Hermana, sin tapar a la empresa | `LOGOTIPO` en `project/carreras-comun.js` |
| En la demo de internet el conductor aparece en Juliaca y no usa el GPS real | Se mira desde cualquier ciudad, y a lo lejos no hay carrera cercana | `DEMO_DESPACHO` en `project/conductor.html` |
| La unidad ocupada en la demo no cambia nunca, y una está siempre ausente y otra sin señal | Para que se vean los cuatro estados | `herramientas/flota-despacho.js` |
| El turno se ve como un letrero de techo: encendido es LIBRE, apagado es ocupado o ausente, con borde cortado es que no se sabe | Un objeto propio, no el reloj de Micros Tempo; sirve igual al taxi y al mototaxi, que sólo cambian de techo | `TECHOS` en `project/carreras-comun.js` |
| El mapa del conductor arranca quieto y lo sigue; se mueve sólo si lo pide | En el soporte, un roce se lo llevaba a otro barrio | `soltarPlano` en `project/conductor.html` |
| Al conductor se le dice qué ve de él la central, con lo que dejó y no contestó | Se lo van a reclamar: que tenga dónde mirarlo | `hojaVeo` en `project/conductor.html` |
| En la demo no se cambia la contraseña desde Ajustes | Es la misma para todos: el primero dejaba afuera al resto | `FILAS.clave`, igual |
| Una unidad con conductor no se quita; y su código no lo puede usar después otra empresa | Nadie queda sin unidad sin saberlo, y la historia de una empresa no se mezcla con otra | `/admin/carreras/unidades/:id` y `codigoAjeno` en `server/carreras.js` |
| La lista de Excel se revisa antes de crear nada | Un error de columna crearía cuentas de más | `revisarLista` en `project/empresa.html` |
| El tablero del conductor muestra horas y carreras de hoy, nunca soles | La app no mide distancia cobrada ni tarifa: un monto sería inventado | `pintarMetro` en `project/conductor.html`; `segundos` en `GET /mi-carrera/hoy` |
| El letrero se prende con un parpadeo y el auto se hunde cuando sube el pasajero; con movimiento reducido cambia de golpe | El cambio se nota sin leer, y la palabra, la luz y las siluetas dicen lo mismo | `ponerLetrero` y `resorte` en `project/conductor.html`; `TECHOS` en `project/carreras-comun.js` |
| Una carrera cancelada se puede deshacer durante 10 minutos; vuelve a la lista sin unidad | A la unidad que la tenía ya se le avisó que no va: devolvérsela sin preguntar sería peor | `/admin/carreras/:id/deshacer` en `server/carreras.js` |
| En la gerencia, quitar una unidad y cambiar a un conductor se deshacen en el mismo lugar; dar de baja no | La baja borra datos de la persona | `hecho` en `project/empresa.html` |
| Cada pantalla de despacho tiene su ícono, dibujado con código | Usaban los de la app de combis y en el celular no se distinguían | `herramientas/iconos-despacho.js` |

## Pendiente para el dueño del proyecto

- Marca, dominio, despliegue y publicación: no se tocó nada.
