# 13 · Fase C: un modelo pendiente ya no bloquea el frente (29-nov-2026)

**Pedido del dueño:** «terminemos todas las fases que nos faltan». El hospital tiene ~15 NWC más por subir
(eléctricas, sanitarias, aceros). Cada subida deja ese modelo unos minutos sin inventario.

## El problema

Si un modelo del frente no tenía inventario, `/api/inventory` respondía **409 para el frente entero**. Mientras se
extraía el NWC recién subido, los otros catorce se quedaban sin inventario: sin Filtros, sin Planilla y sin tabla.

## Qué cambia (en local, sin commit)

**Servidor (`backend/inventory_http.py`):**
- La **regla estricta de `_ensure_readable` no cambia**: con un modelo sin inventario sigue negándose. Ahora revisa
  todos los frentes pedidos y adjunta al error qué se podría servir sin ese modelo (`exc.parcial`).
- `_lectura` es la comprobación nueva de las **tres lecturas**: inventario, versión y esquema.
  - Todo listo: lectura completa, como siempre.
  - Falta alguno y hay otros listos: se sirven los listos.
  - No hay ninguno listo: sigue el 409 con los nombres. Nunca un «200 vacío».
- **Las escrituras no cambian.**
- **Lo que no se sirve:** si el modelo pendiente tiene inventario de **otra versión**, esas filas se apartan, porque
  serían propiedades viejas sobre piezas nuevas. El esquema tampoco las describe.
- **La guardia de metadata humana anterior** (`_ensure_no_hidden_legacy_user_data`) corre también en la parcial.
- **Cachés:**
  - La revisión de `/api/inventory/version` en lectura parcial es otra huella (`_huella_parcial`). Cuando el modelo
    termina, cambia, y el navegador baja el inventario nuevo.
  - La caché del servidor separa también lo parcial de lo completo.
- **Qué ve el cliente:**
  - `/api/inventory/version` añade `pendientes: [nombres]`. Es una clave nueva; las de siempre no cambian.
  - `/api/inventory` añade la cabecera `X-Inventario-Pendiente` (JSON ASCII).
- Un frente antiguo sin `model_config` no cambia: sin lectura parcial.

**Visor:**
- `lib/inventarioPendiente.js` y los tramos en `App.jsx`: se carga lo listo y sale el aviso «El inventario de
  PL.nwc sigue en preparación. El resto del frente ya está disponible; recarga cuando termine.»
- Muestra como mucho tres nombres y «y N más». El aviso se va solo a los 12 s.

## Pruebas

- `backend/tests/test_inventario_parcial.py`: **13 de 13**. Cubre:
  - un pendiente no bloquea;
  - la versión vieja no se sirve;
  - ninguno listo sigue en 409;
  - todo listo es la lectura de siempre;
  - la regla estricta no cambia;
  - la guardia humana también niega la parcial;
  - otro error no se vuelve parcial;
  - huellas;
  - cabecera;
  - las tres rutas con la base simulada;
  - la caché no mezcla parcial y completa;
  - el esquema.
- **Las pruebas existentes no se tocaron.** `test_inventario_cual_falta`, `test_inventario_por_revision`,
  categoría y ejes de Navisworks, y sin memoria: en verde.
- **Suite del backend: 3.137 pasan, 1 falla.** Es `test_reconstruccion_desde_cero` (tablas de Tableros y revisión
  CAD que el bootstrap no crea): ajena a esta fase, del WIP del disco.
- Visor:
  - `pruebas/inventarioPendiente.prueba.mjs`: 9/9.
  - inventarioPorFilas 33, inventoryIdentity 17, capturar 63, restaurar 150, savedViewV2 117, inventoryConfig 20
    y frenteDeVistas 20: todos en verde.
  - Compila: la compilación a `dist` falla porque la carpeta está bloqueada (EPERM); compilada a una carpeta aparte,
    sin errores.

**Sin probar:** un frente real con un modelo a medio extraer, en el navegador. Lo natural es al subir el próximo NWC.

## Al publicar

- Backend: `inventory_http.py` en disco era idéntico a `origin/main` antes de esta fase, así que sube entero junto
  con la prueba nueva.
- Visor: `App.jsx` lleva WIP ajeno, así que van **solo estos tramos** (import, `pendientes`, `avisarPendientes`)
  sobre `origin/main`, más `lib/inventarioPendiente.js` y su banco.
- Orden: primero el backend y después el visor. El visor nuevo con el backend viejo funciona igual que hoy (no hay
  `pendientes`).

## Lo que sigue (escala del hospital completo)

Hoy el PL solo son ~52.000 piezas y ~360 MB en el navegador. Con los ~15 NWC más pueden ser **300.000 piezas o
más**. Antes de construir F1.4 (índice compacto) y F3 (propiedades bajo demanda), hay que **medirlo** con un
inventario sintético del tamaño del hospital completo.
