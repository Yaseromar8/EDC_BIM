# 76 · Importar desde ALEPHIA Docs: lo que ya está en el frente, en gris (29-nov-2026)

**Pedido del dueño**, mientras subía los ~15 NWC del hospital: en «Import Model › ALEPHIA Docs», «lo que ya se subió se
podría poner gris u opaco en la lista; creo que Tandem es así». Hoy todos los archivos salen iguales, y es fácil volver
a elegir uno ya vinculado.

## Cómo se reconoce

Un modelo de Docs vinculado al frente trae en `/api/config/project`:
- `itemId = urn:alephia:docs.lineage:<id del documento>` (`backend/modelos_de_docs.py`);
- `versionNumber`.

Al vincular, la ventana envía `documento: <id de la fila>`, así que el `id` de cada archivo de la lista es el mismo
documento. Es el mismo entre versiones.

## Qué se ve

| Estado del archivo | En la lista |
|---|---|
| No está en el frente | Como siempre |
| En el frente con esta versión (o una más nueva) | **En gris**, «En el frente · V1». No se puede elegir |
| En el frente con una versión ANTERIOR | Normal, «V1 en el frente → V2». Se elige para actualizar |
| Versión desconocida en el frente (modelos antiguos sin `versionNumber`) | Como ya presente |

La ventana pide la lista del frente una vez, al abrirse. Si no llega, funciona como antes.

## Corrección tras publicar (mismo día): modelos que entran por el puente con Autodesk Docs

Publicado `5d7f42e9`, en la carpeta NWC del hospital **no salió nada en gris**. Visto en su Chrome:
- La carpeta usa el **puente con Autodesk Docs**, así que sus modelos entran al frente con `source: 'DOCS'` pero
  `itemId` = linaje de **Autodesk** (`urn:adsk.wipprod:dm.lineage:…`), sin el documento de Docs.
- La lista de la carpeta no trae ese linaje. Emparejarlo exactamente exigiría preguntar por cada archivo
  (`/api/docs/cad/acc-link`).

**Solución:** para esos modelos, el archivo se reconoce por su **nombre dentro del frente** (el modelo se llama
exactamente como el archivo). Se marca «en el frente» sin comparar versiones: sus versiones nuevas llegan con «Buscar
actualizaciones», y los números de versión de Autodesk no son los de Docs. Los modelos de Docs con linaje propio
siguen emparejándose de forma exacta.

**Comprobado con los datos reales** de su sesión: con la función nueva sobre las respuestas capturadas, salen en gris
exactamente los 6 que están en el frente (AR, EE, ME, MG, PL y ST), y los otros 9 normales. Incluido
`ST-100010_ACERO_`, que es otro archivo. Banco 18/18.

**Límite conocido:** dos archivos con el mismo nombre en carpetas distintas de Docs saldrían los dos en gris si uno
está en el frente por el puente.

## Cambio

- `lib/modelosEnFrente.js` (nuevo, puro): `docsEnFrente(modelos)` y `estadoEnFrente(mapa, archivo)`.
- `components/ImportarDesdeDocs.jsx`: pide la lista del frente y pinta cada fila según su estado.
- Publicado a petición del dueño, **solo este tramo** sobre `origin/main`. En el disco, el fichero lleva además la
  subida desde el equipo, que sigue sin publicar.

## Pruebas

- `pruebas/modelosEnFrente.prueba.mjs`: **12/12**. Solo modelos de Docs; ids en mayúsculas; misma versión, anterior,
  frente adelantado, sin versión y duplicados.
- `subidaPorTrozos` 27/27 e `inventarioPorModelo` 41/41.
- Compila; ESLint sin avisos en los dos ficheros.

**Sin probar:** la ventana real con el hospital. Lo verá el dueño cuando se publique.
