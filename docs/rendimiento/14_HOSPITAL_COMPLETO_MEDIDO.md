# 14 · El hospital completo, medido (29-nov-2026)

**Por qué:** el dueño recordó que en el hospital de Sechura faltan ~15 NWC por subir: eléctricas, sanitarias y aceros,
con miles de elementos más. Antes de construir F1.4 y F3 (doc 12) se mide qué pasa a esa escala.

**Cómo:**
- Se generó un inventario sintético con la forma del PL: unas 198 propiedades por pieza.
  - 150.000 piezas: 50 MB en gzip.
  - 300.000 piezas: 100 MB en gzip.
  - Generador: `scratchpad/f1/generar_inventario.py`.
- **Visor:** el código publicado (`origin/main`) lo carga con `scratchpad/f1/medir_carga.mjs`. «Congela» es el
  tiempo seguido sin que la pantalla respire.
- **Servidor:** `scratchpad/f1/medir_servidor.py` hace la capa plata + JSON + gzip, como `_construir_cuerpo`, en este
  PC y sin contar la lectura de la base.

## Visor (código publicado)

| | 52.000 (PL hoy) | 150.000 | 300.000 (hospital) |
|---|---|---|---|
| Leer y normalizar (no congela) | 12,7 s | 27 s | **77 s** |
| Memoria del inventario | 180 MB | 514 MB | 1.026 MB |
| + copia de la tabla `{...fila}` | +155 MB | +447 MB | **+895 MB** |
| **Memoria total** | 357 MB | 1.021 MB | **2.041 MB** |
| Filtros al abrir (congela) | 0,65 s | 1,7 s | **5,0 s** |
| Filtros otra vez | 0,36 s | 1,0 s | 3,4 s |
| **Cada clic de filtro** (congela) | 0,26 s | 0,7 s | **2,6 s** |

## Servidor

- Construir el cuerpo de 300.000 piezas cuesta **41 s** en este PC, más la lectura de la base. En Render (1 CPU,
  más lenta) puede pasar de **2 a 4 minutos**, cerca del corte de 300 s de Gunicorn.
- Esto se repite **en cada cambio**: un modelo nuevo, una edición o una versión nueva reconstruyen el frente entero.
- El cuerpo ocupa **95 MB**. La caché del servidor admite hasta 128 MB por cuerpo: con algo más de hospital, deja de
  guardarse y se reconstruye en cada apertura.
- La caché del navegador no guarda inventarios de más de 50.000 filas: **el hospital se baja entero (100 MB) en cada
  apertura**.

## Qué dice esto

1. **El problema mayor no es el navegador, es el «frente entero de una vez».**
   - Cada cambio reconstruye y vuelve a bajar los 15 modelos.
   - Pero cada instantánea de un modelo está **sellada**: no cambia nunca.
   - Lo estándar es servir el inventario **por modelo**, como piezas inmutables con huella. El servidor construye
     solo lo nuevo, el navegador guarda cada modelo aparte, y una versión nueva de un NWC solo baja ese NWC.
   - Además encaja con la Fase C: los modelos pendientes simplemente no están.
2. **La copia de la tabla duplica casi toda la memoria** (+895 MB). Quitarla es barato y deja el hospital en ~1 GB.
3. **Cada clic de filtro congela 2,6 s.** Ahí sí hace falta el índice columnar (F1.4).
4. **La carga de 77 s no congela**, pero es larga. Con el inventario por modelo y la caché por modelo, solo la paga
   la primera apertura de cada versión.

## Orden propuesto

| # | Qué | Efecto medido o esperado |
|---|---|---|
| 1 | **Inventario por modelo** (servidor y visor), inmutable y con caché por modelo | Un NWC nuevo no reconstruye ni rebaja los otros 14; aperturas siguientes desde la caché local |
| 2 | **Tabla sin copia** | −895 MB a 300.000 piezas |
| 3 | **F1.4 · índice columnar de Filtros** | El clic de 2,6 s pasa a décimas |
| 4 | F3 · propiedades bajo demanda | Solo si tras 1–3 la memoria sigue alta |

**Lo que estas cifras no miden:**
- el visor 3D (la geometría de los 15 NWC ocupa su propia memoria);
- un PC más lento que este.

Son un límite inferior.
