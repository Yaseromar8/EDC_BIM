# 40 · Una marca es de quien la dibujó, no de quien se llame igual

29-dic-2026. S6 del [informe 34](34_INVESTIGACION_LECTOR_PDF_PROFESIONAL.md). **Código en GitHub; no está en producción hasta aplicar la migración 57 y desplegar.**

## Qué pasaba

La marca solo guardaba el **nombre** de su autor, y las reglas comparaban nombres. Medido con el servidor real y dos cuentas
«Juan Pérez»: el segundo veía el borrador del primero y podía cambiarlo, publicarlo, borrarlo y meterlo en una incidencia suya.
Al revés, quien cambiaba de nombre perdía sus propias marcas. El lector de DWG no lo tenía: ya guarda la cuenta.

## Qué cambia

| Dónde | Cambio |
|---|---|
| Base | Columna `pdf_markups.created_by_id` (migración 57). `created_by` sigue siendo el nombre con el que se firmó |
| Servidor | Una sola regla, `backend/autor_de_marca.py`, en lugar de comparar el nombre en cada ruta (`pdf_tools.py`, `issues.py`) |
| Web | Ya no decide: el servidor dice en cada marca si es tuya (`mia`). Con un servidor anterior, decide el nombre, como antes |
| Sin guardar | Las marcas pendientes de enviar ([informe 39](39_MARCAR_SIN_PERDER_TRABAJO.md)) también se separan por cuenta |

**Marcas que ya existen.** La migración les pone la cuenta solo si ese nombre lo lleva **una** cuenta. Si lo llevan varias, o
nadie, se quedan como hoy: no se adivina ni se le quita a nadie. Al aplicarla dice cuántas hay de cada clase.

**No cambia:** el administrador borra cualquier marca pero no cambia ni publica la de otro; lo publicado lo ve toda la obra.

## Cómo se comprobó

- `backend/herramientas/ensayo_autor_de_marca.py`, PostgreSQL 18 nuevo y desechable, rutas reales: **13/13** los de autoría. Con la
  regla de antes fallan 8 de los 13: el ensayo mide lo que dice.
- Servidor: 3.404 pruebas pasan. Falla una, `test_reconstruccion_desde_cero`, que **falla igual en lo publicado** (ocho tablas de
  otros trabajos que el bootstrap no construye).
- Web: 52 bancos; en Chrome, 53 comprobaciones con ratón y teclado, 8 de ellas de autoría.
- Sin comprobar: con los datos de producción. Cuántas marcas tienen un nombre repetido lo dirá la propia migración.

## Para publicarlo, en este orden

1. Migración `backend/sql/57_autor_de_marca_y_escala.sql`, a mano, como `ecd_migrator`.
2. Backend. **Nunca antes que la migración**: sin la columna, los planos se abrirían sin sus marcas.
3. Portal.

La vuelta atrás es revertir el código: el servidor anterior ignora la columna.

## Queda

La escala puesta a mano, que cambiaba cualquiera sin dejar historial: resuelto en el [informe 41](41_MARCAS_EN_SU_VERSION_Y_ESCALA_A_MANO.md).
