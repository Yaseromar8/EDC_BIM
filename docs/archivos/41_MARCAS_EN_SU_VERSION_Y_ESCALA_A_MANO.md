# 41 · Las marcas, en la versión que se mira; la escala a mano, con dueño

29-dic-2026. **Código en GitHub; no está en producción hasta aplicar la migración 57 y desplegar.** Se publica junto con el [informe 40](40_AUTOR_DE_MARCA_POR_CUENTA.md): una sola migración, la 57.

## 1 · Marcas en la versión equivocada

**Qué pasaba.** Al abrir un plano en la vista rápida (Revisiones, búsqueda, Conjuntos y adjuntos de incidencias), el lector no
sabía qué versión estaba enseñando. Se veían mezcladas las marcas de todas, y lo dibujado mirando la V1 se guardaba en la vigente.
Reproducido con el componente real sobre lo publicado: 4 de 6 comprobaciones mal.

**No pasaba** al abrir el plano desde Archivos, ni en el historial de versiones, que es de solo lectura.

**Qué cambia.** Quien firma la dirección del archivo dice también qué versión es y cuál es la vigente (`/api/docs/signed-url`, solo si se
le pide con `con_version=1`). La vista rápida se lo pasa al lector, que ya sabía separar versiones y avisar de las otras.

Las marcas ya guardadas en la versión equivocada **no se mueven**: no hay forma de saber cuáles son.

## 2 · La escala fijada a mano

**Qué pasaba.** Cualquiera de la obra podía cambiarla y la anterior se perdía. En una versión nueva del plano se seguía usando la
de la vieja sin decirlo. Las medidas hechas desde el [informe 36](36_MEDIR_CON_LA_ESCALA_DEL_PLANO.md) llevan su propia escala y no
cambian; las anteriores sí cambian de cifra al cambiar la de la hoja.

| | Ahora |
|---|---|
| Quién la fija | Quien tiene «Editar y subir» en esa carpeta (decisión del dueño, 29-dic) |
| Los demás | Miden igual. Si fijan una, vale solo para sus medidas y no sale de su pantalla; cada medida guarda la suya |
| Qué se ve | «Escala 1:100, a mano · Ana Ruiz, 29 dic. 2026 · antes 1:50» |
| Otra versión | «Es de la V1: compruébala con una cota.» |
| Antes de cambiarla | Dice para quién vale, cuál hay y cuántas medidas antiguas cambiarán de valor |
| Historial | Cada cambio queda en la Actividad de la obra, en el mismo acto: si no se puede registrar, la escala no cambia |

Una escala imposible (cero, negativa, sin número, unidad desconocida) ya no se guarda.

**Límite.** Se guarda una escala por hoja del documento, no una por versión. Por eso se avisa cuando viene de otra.

## Cómo se comprobó

- `backend/herramientas/ensayo_autor_de_marca.py`, PostgreSQL 18 nuevo y desechable, con permisos de carpeta reales: **18/18**.
- Sobre una copia limpia de lo publicado más estos cambios. Servidor: 3.093 pruebas pasan y tres archivos fallan igual que en lo
  publicado (`test_capacidades_con_puerta`, `test_inventory_identity_core`, `test_reconstruccion_desde_cero`). Web: 49 bancos. En Chrome: 6 de versión, 16 de escala, 53 del lector y 64 de medir, copia con marcas y barras. Ninguna mal.
- Sin comprobar: con los datos de producción.

## Para publicarlo

El orden del informe 40: subir el código → migración 57 → backend → portal. **Nunca el backend antes que la migración.**
