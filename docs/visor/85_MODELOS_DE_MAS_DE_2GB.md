# 85 · Modelos de más de 2 GB y traer modelos de ACC (2-dic-2026)

## Lo medido

En el Desktop Connector de GHEMET (100017-E.S. SECHURA, `01_WIP`), los RVT **propios** de 15 especialidades son 68
archivos y ~31 GB. Las subcarpetas `Consumed` (copias de otras especialidades por Colaboración de diseño) son 25 RVT y
~75 GB más: no se traen. Tres RVT de arquitectura pasan de 2 GB (el mayor, 3,1 GB).

## Lo cambiado (en local)

- **Límite de subida a ALEPHIA Docs**: 5 GB para modelos (RVT, RFA, NWC, NWD, IFC, DWG, DXF), `file_validator.py ·
  MAX_MB_MODELOS`. PDF, vídeo y ZIP siguen en 2 GB. El límite absoluto (extensiones desconocidas) también pasa a 5 GB.
- **Copia a Autodesk en tandas** (`routes/docs_cad.py · _upload_to_oss`): Autodesk firma como mucho 25 trozos por
  petición; con trozos de 90 MB eso eran los 2 GB reales. Ahora se piden tandas de 25 con la misma `uploadKey`, cada
  una justo antes de usarla (las URL caducan a los 60 min). Pruebas: `tests/test_subida_oss_por_tandas.py` (35 trozos =
  3,1 GB: tandas 1–25 y 26–35, un solo cierre) y `tests/test_porcentaje_de_preparacion.py`.
- **Sin medir**: cuánto aguanta el disco temporal de Render con un RVT de 3 GB (la copia pasa por un fichero temporal,
  como los de hasta 2 GB de hoy) y cuánto tarda Autodesk en traducirlo.

## Traer los modelos de ACC

- Sin acceso APS a la cuenta de la obra. El dueño **descarga a mano** («Solo archivo anfitrión» en ACC web, o copia
  desde el Desktop Connector) y sube a ALEPHIA Docs con el **mismo nombre** en la misma carpeta: Docs lo guarda como
  versión nueva y el visor avisa «New version available».
- Un RVT descargado **no lleva sus vínculos**: los vínculos son otros archivos; «publicar con vínculos» solo cambia la
  vista que genera ACC.
- Un espejo nocturno automático desde el Desktop Connector quedó **aparcado** (sin publicar): el dueño prefirió subir a
  mano.
- El Desktop Connector se atascó por un Excel con ruta de 260 caracteres (`01.30_RR\…\RIBA 04\…`); se arregló
  volviendo a sincronizar. Arreglo de fondo: rutas largas de Windows (`LongPathsEnabled`), lo hace el dueño.
