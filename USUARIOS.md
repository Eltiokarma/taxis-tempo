# Para quién es el modo despacho

**Todo esto es supuesto.** Sale de razonar el trabajo de una central de taxis,
no de entrevistas. Lo primero que hay que hacer con esta hoja es ponerla
delante de una operadora y de tres conductores, y corregirla.

| Quién | Qué necesita | Qué le molesta | Su pantalla | Qué no le toca |
|---|---|---|---|---|
| **Operadora de la central** | Saber quién está libre y cerca sin preguntar por radio; soltar la carrera y atender la llamada que sigue | Escribir mientras habla; no saber si el conductor la oyó; perder una carrera entre varias | `carreras.html` | Dar de alta empresas; cambiar plazos |
| **Conductor** | Enterarse sin leer, decidir en un gesto y saber con certeza si la carrera es suya | Tocar cosas manejando; ir por un cliente que ya se llevó otro; que sus compañeros vean dónde anda | `conductor.html` | Ver a la flota; elegir carreras de una lista |
| **Dueño o gerente de la empresa** | Cuántas carreras hubo, cuánto se esperó, quién las hizo | Depender del cuaderno de la operadora | `empresa.html`, y la hoja para Excel en «El día» | Ver a otras empresas |
| **Dueño del vehículo que no maneja** | Saber cuánto trabajó su unidad | Enterarse por boca del conductor | Ninguna todavía: se lo pide al gerente, que tiene la hoja por unidad | Datos de otras unidades o del cliente |
| **Pasajero que llama** | Que llegue pronto y al lugar correcto | Repetir la dirección; esperar sin saber | Ninguna: habla con la operadora | — No se guarda su nombre ni su teléfono |
| **Equipo de Taxis Tempo** | Dar de alta una empresa del tipo correcto en minutos | Tocar código para cada cliente | Panel del creador, consola `server/empresa.js` | Escuchar la voz de una carrera; mirar conductores |
| **Municipalidad** | Que las unidades estén autorizadas, si lo pide | Sistemas que no puede revisar | Ninguna. No se construyó nada para ella | Posiciones en vivo de nadie |

## Lo que sale de ahí

- **La operadora no escribe.** Toca, habla y manda. La referencia es opcional.
- **El conductor no lee.** Oye la voz y desliza; medio ancho, para que un bache
  no conteste por él.
- **«Es tuya» sólo lo dice el servidor.** Es la promesa que más cuesta romper.
- **Cada conductor recibe sólo su unidad.** La flota la ve la central.
- **Pasar sola a la siguiente lo prende la operadora,** y lo puede frenar: ella
  sabe si el cliente todavía espera.
- **El tiempo del dueño es el del cliente:** desde que se creó la carrera hasta
  que alguien la tomó, no lo que sonó el último teléfono.

## Lo que hay que preguntar primero

1. ¿Veinte segundos alcanzan para oír la voz y decidir manejando?
2. ¿Los conductores aceptan que se cuente cuántas dejaron? Puede sentirse como
   castigo, y entonces apagan el teléfono.
3. ¿Quién decide a quién le toca: la distancia, o un turno acordado? En muchos
   paraderos el orden de llegada pesa más que la cercanía.
4. ¿El dueño del vehículo quiere su propia entrada?
