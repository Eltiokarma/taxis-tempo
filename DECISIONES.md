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
| En la demo de internet el conductor aparece en Juliaca y no usa el GPS real | Se mira desde cualquier ciudad, y a lo lejos no hay carrera cercana | `DEMO_DESPACHO` en `project/conductor.html` |
| La unidad ocupada en la demo no cambia nunca, y una está siempre ausente y otra sin señal | Para que se vean los cuatro estados | `herramientas/flota-despacho.js` |

## Pendiente para el dueño del proyecto

- Marca, dominio, despliegue y publicación: no se tocó nada.
