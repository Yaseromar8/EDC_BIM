# 44 · Un plano pesado no puede tumbar el servidor

30-dic-2026 · **DESPLEGADO** (`e6de224e`, 08:26) y comprobado en producción con la miniatura del 000807. Continúa el informe 42 (§7).

## 1 · Qué pasaba

El 29-dic, el plano `TP-000807` tumbó el servidor varias veces. Pesa 12,3 MB, pero lleva dentro un escaneo de
18.876 × 35.826 puntos. Su miniatura de 420 px gasta 2.645 MB y el servidor tiene 2.048 MB. El defecto es anterior a
aquel cambio: entrar en la carpeta de ese plano o volver a subirlo también lo dibuja.

## 2 · Qué se hizo

1. **Cada dibujo corre en otro proceso** (`backend/dibujo_aparte.py`), con tope de memoria y de tiempo (10 min). Si se pasa,
   falla ese plano y el servidor sigue. El tope es lo que el servidor tiene libre en ese momento (2.048 MB menos lo que
   usa y 250 de margen; entre 400 y 1.500). Ese proceso no recibe las claves del servidor.
2. **La hoja que es, sobre todo, un escaneo enorme se dibuja con PDFium** (ya era el segundo motor). Lo demás sigue con MuPDF.
3. **A demanda** (apagado en producción), la hoja con mucha imagen tampoco se dibuja dentro del servidor.
4. **La miniatura que no sale se reintenta pasada una hora**, no cada vez que alguien entra en la carpeta.

Sin migración, sin variables obligatorias y sin cambios en las pantallas.

## 3 · Medido

Linux, gunicorn real, tope de 2 GB sin intercambio, preguntando al servidor cada 0,1 s:

| | Antes | Ahora |
|---|---|---|
| Miniatura del 000807 | el proceso muere (SIGKILL) | sale |
| Respuestas malas mientras dibuja | 128 de 129 | 0 de 381 |
| Respuesta más lenta | 1.854 ms | 12 ms |

- 000807 completo (dos imágenes y 147 teselas): 11,7 s.
- Planos con un escaneo de 70 megapíxeles: el mosaico pasa de unos 50 s a unos 4 s (cinco planos, cuatro dibujando a la vez).
- De los 14 planos con más imagen entre los que se miraron, salen 13. El que no, un PDF de 210 MB.
- Una lámina de 72 MB sale completa en 9,6 s. Una corriente: miniatura en 0,4–0,5 s, contando el arranque del proceso
  (en la laptop; en Render será más lento).

## 4 · Lo que se probó y se descartó

- **Pintar por franjas con MuPDF.** Bajaba a 434 MB, pero cortaba filas de números en las uniones. El promedio de diferencia
  (0,07 %) no lo dejaba ver; se vio mirando la imagen. Se retiró.
- **El atajo de pypdfium2 para recortar.** Estiraba la hoja hasta un punto hacia abajo. Se dibuja a la medida exacta.
- **Tope fijo de 1.000 MB.** No protege cuando el servidor está cargado.

## 5 · Límites

- **`ST-004133` no sale**: lleva 73 imágenes y no cabe en el tope. Se abre como hasta hoy, sin copia rápida. Si ya la tiene, la conserva.
- No se sabe cuánta memoria usa el servidor en reposo en Render; el ensayo puso 250–300 MB de lastre.
- El tope solo existe en Linux. En Windows el dibujo va aparte, sin tope.
- Las fotos (JPG, PNG) se siguen reduciendo dentro del servidor.
- Entre los dos motores hay menos de un punto de diferencia de posición (0,07 mm en el papel).

## 6 · Pruebas

`backend/tests/test_dibujo_aparte.py`: 20 pruebas (2 solo en Linux). Cinco mutantes, los cinco detectados.
En `test_mosaicos_almacen.py` la sustitución pasa de `mosaicos.preparar` a `dibujo_aparte.mosaico` (3 sitios): es donde
ahora se llama. Suite: copia limpia 3.110 en verde y los 3 fallos ya conocidos
(`test_capacidades_con_puerta`, `test_inventory_identity_core`, `test_reconstruccion_desde_cero`); disco 3.467 y 1 conocido.

## 7 · Orden para publicar (cada paso, con su autorización)

1. Esto solo, y comprobar en producción con el 000807.
2. Después, volver a publicar el informe 42 (los planos pendientes se retoman solos).
