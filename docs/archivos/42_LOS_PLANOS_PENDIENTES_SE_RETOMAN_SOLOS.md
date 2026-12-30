# Los planos que se quedaron sin su copia rápida se retoman solos (29-dic-2026)

Pedido del propietario: «¿cómo hace Autodesk? Procesa y después cualquiera puede abrir rápido». Al contar salieron 66 PDF de
3.043 sin su copia rápida. Autorizó en local que la preparación se retome sola tras un reinicio.

**Estado: segunda versión publicada en GitHub el 30-dic (§8).** La primera se desplegó el 29-dic a las 23:41 y se devolvió a `6421b624` a las 23:57: tumbaba el servidor cada 3-4 minutos (§7). Segunda versión en §8.
Solo backend. Sin migración, sin rutas nuevas, sin cambios en el portal.

## 1 · Qué pasaba

Al subir un PDF, su miniatura, su vista previa y su mosaico esperan turno en la memoria del proceso (`_COLA_MINIATURAS`, un hilo).

1. **La lista se perdía** si el proceso se iba con planos en espera, y nadie la retomaba.
2. **Y al irse dejaba la página sin atender.** El servidor se recicla cada ~2.000 peticiones. Python, antes de salir, terminaba la
   lista entera; con un único proceso no contestaba nadie mientras tanto, hasta los 300 s en que gunicorn lo mata y se pierde el
   resto. Medido en Linux con gunicorn 25.1, 25 trabajos de 1 s en espera: **24 s sin contestar**; con el arreglo, 0,01 s.

El punto 2 explica bien las dos tandas perdidas, pero no se ha comprobado en el registro de Render de esos días.

## 2 · Qué se hizo

- **`backend/puesta_al_dia.py` (nuevo).** Tres minutos después de arrancar mira los PDF vigentes de todas las obras, del más
  reciente al más antiguo, y prepara los que no tienen mosaico. No hay una lista nueva que cuidar: lo pendiente se deduce de lo
  que existe en el almacén, así que recupera también lo perdido antes.
- **Al cerrarse, el proceso suelta lo que espera** y termina solo el plano en curso (`routes/documents.py`).
- `server.py` lo arranca, solo bajo gunicorn: ni en pruebas ni en guiones.

Cuidados, porque el servidor es de 1 CPU y 2 GB:

- De uno en uno, por la cola de siempre, con 5 s de pausa. Lo que alguien suba se cuela entre dos. Tope de 100 por arranque.
- El plano que tumbó el proceso lleva su marca (`__preparando`, ya existía) y no se repite en una semana.
- El que no se puede dibujar se intenta dos veces, se marca (`__sin_mosaico`) y no se vuelve a bajar en una semana.
- Si el almacén no contesta cinco veces seguidas, lo deja para el siguiente arranque.
- `ALEPHIA_SIN_PUESTA_AL_DIA=1` lo apaga.

**Abrir sigue sin dibujar** (regla del 14-oct): esto no depende de que nadie abra nada.

## 3 · Comprobado

- **Planos reales** (7 láminas de hidráulica y una dañada a propósito), con el código real de dibujo y una carpeta como almacén:
  proceso cortado con 0 de 8 hechas → siguiente arranque, 7 de 7 sanas en 27,6 s (3,9 s cada una en esta laptop, +131 MB de
  memoria) y la dañada marcada → tercer arranque, no toca nada.
- **13 pruebas nuevas** (`tests/test_puesta_al_dia.py`). Quitando el arreglo del cierre, la suya falla.
- **Bajo gunicorn de verdad:** el hilo arranca y el proceso se cierra en 0,2 s.

## 4 · Límites

- No prepara versiones anteriores, ni PDF de más de 120 MB, ni páginas que no sean la primera.
- Si Render mata el proceso a mitad de un plano, ese plano espera una semana: no se distingue de un plano que lo tumba.
- Mientras corre, el servidor trabaja como si alguien estuviera subiendo planos de uno en uno. En Render cada plano tardará más
  que en la laptop; no está medido allí.
- Los otros trabajos en segundo plano (sellado de integridad) siguen terminando su lista al cerrarse: ahí no conviene soltar nada.

## 5 · Batería

- **Copia limpia** (`origin/main` `6421b624` más estas piezas): 3.105 en verde. Fallan los tres ficheros que ya fallaban en lo
  publicado: `test_capacidades_con_puerta`, `test_reconstruccion_desde_cero` y `test_inventory_identity_core` (falta `prototypes`).
- **Carpeta de trabajo:** 3.440 en verde y 1 fallo, `test_reconstruccion_desde_cero`, el conocido.

## 6 · Visto y no tocado

**El borrado definitivo deja imágenes del plano.** `permanent_delete_node_internal` borra el PDF de cada versión, pero no lo que
cuelga de él: `__thumb420.jpg`, `__thumb1500.jpg` y la carpeta `__mosaico/`. Se leyó en el código; no se comprobó en el almacén.

## 7 · Por qué se retiró (29-dic-2026)

- A los 3 minutos de cada arranque el servidor caía y tardaba hasta 30 s en volver. Marcas `__preparando` del plano `000807` a las
  23:48:01, 23:51:36 y 23:55:29 (está subido tres veces); cortes vistos a las 23:48:03, 23:51:39 y 23:56:14.
- Reproducido en la laptop con el mismo PDF (12,3 MB): su miniatura de 420 px llega a **2.669 MB**; su mosaico, a 1.034 MB. Render: 2.048 MB.
- Del primer corte (23:44:45) no se identificó el plano.
- **Qué faltó en el ensayo:** se usaron 7 láminas de hidráulica, que gastan unos 130 MB, y sin poner el tope de memoria de Render.
- **El defecto de fondo es anterior a este cambio.** La subida y la petición de miniaturas dibujan ese plano sin mirar la marca. Leído en el
  código; no probado en producción a propósito.
- **Antes de volver a publicar:** que el dibujo corra en un proceso aparte con tope de memoria, y ensayarlo en Linux con 2 GB y este plano.

## 8 · Segunda versión (30-dic-2026)

Sobre `e6de224e` (informe 44, ya desplegado): cada plano se dibuja en otro proceso con tope de memoria. Además:

- **Al reiniciarse el servidor se corta el plano que se está dibujando** (`dibujo_aparte.cortar`). Antes había que esperarlo, y nadie
  atendía mientras tanto. El plano cortado sigue pendiente; no se marca como imposible.
- **Un error del programa no marca planos sanos.** Solo se marca el que no se pudo dibujar.

**Ensayo** (Linux, gunicorn real, 2 GB sin intercambio, UN procesador, almacén simulado en una carpeta):

| Prueba | Resultado | Respuestas malas | Mayor rato sin respuesta |
|---|---|---|---|
| 000807, escaneo de 70 megapíxeles, uno corriente y uno roto | 3 de 3 sanos; el roto, marcado | 0 de 215 | 122 ms |
| Lámina de 72 MB y corrientes | todas | 0 de 204 | 159 ms |
| 000826, el más lento (53 s) | sale | 0 de 482 | 127 ms |
| Reinicio a mitad de una tanda de 5 | 5 de 5 tras volver | 0 de 195 | 417 ms |
| Dos reinicios a mitad del 000826 | sigue pendiente, sin marca de imposible | 0 de 429 | 461 ms |
| ST-004133 (73 imágenes) | no cabe: falla solo y se marca | 0 de 463 | 128 ms |

El almacén simulado no reproduce la red de Google ni la velocidad del procesador de Render.

Las tres copias del 000807 llevan la marca del 29-dic: se saltan hasta el 5-ene; después, en el siguiente arranque, se preparan solas.

Pruebas: 5 nuevas (4 en `test_puesta_al_dia.py`, 1 en `test_dibujo_aparte.py`); cuatro mutantes, los cuatro detectados. Suite: copia limpia 3.128 en verde y los 3
fallos ya conocidos; disco 3.472 y 1 conocido.
