# 37 · Aviso de PDF incompleto (29-dic-2026)

Solo portal: sin servidor, sin migración y sin tocar nada de lo ya guardado.

## Qué pasó

`500125-CSSP001-740-XX-DR-GE-004130.pdf` no abría («Invalid PDF structure»). Se subió el 30-oct-2026 con 376.832 bytes; las copias
completas de `D:/COMUNALV01/TIRANTES APORTANTES` pesan unos 848.000. El tamaño registrado coincide con el que eligió el navegador: ya
estaba cortado al elegirlo, lo más probable porque aún se estaba generando. ALEPHIA lo aceptó sin mirar.

## Qué hace ahora

**Al subir** (archivos nuevos y «Subir nueva versión»): se leen los últimos 4 KB de cada PDF. Si empieza como PDF y no lleva la marca
final `%%EOF`, ese archivo no se envía; los demás siguen. La fila queda en ámbar, «No se subió», con «Elegir de nuevo» y «Subir de
todos modos». También se detienen el PDF vacío y el que no se puede leer (en esos dos no hay nada que subir igual). Al elegir de nuevo
una versión, se conserva el nombre del documento.

**Al abrir uno ya cortado:** «Este archivo está incompleto», con «Subir nueva versión» (solo si quien mira puede editar la carpeta),
«Descargar archivo» y «Cerrar». Si lo que se mira es una versión anterior, ofrece «Ver la vigente». Los demás errores no cambian.

## Comprobado

- 5.173 PDF reales de `Downloads`, `D:/COMUNALV01` y `C:/PQ08`: todos llevan la marca en los últimos 1.024 bytes. Ningún aviso falso.
- `pruebas/pdfCompleto.prueba.mjs`: 18 casos. Los 50 bancos del portal, en verde. `vite build` bien. eslint: ningún aviso nuevo.
- Ventana de subida real sobre servidor simulado, en Chrome: 16/16. Lector: 4/4 (cortado, entero, no es PDF, no existe).
- En su Chrome, con el 004130 real: sale el aviso, «Subir nueva versión» detiene uno cortado y sigue con uno entero, con el nombre del
  documento. Los envíos estaban bloqueados: no se subió nada.

## Límites

- Solo detecta que falta el final. Un PDF entero pero dañado por dentro sube como antes.
- Multimedia, Fotos y el Plan de entrega suben por otro camino y no llevan esta revisión.
- Los PDF que ya están en ALEPHIA no se han revisado: si hay otros cortados, se sabrá al abrirlos.
