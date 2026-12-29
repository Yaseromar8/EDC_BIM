/**
 * LA ESCALA QUE YA TRAE EL PLANO (29-dic-2026, docs/archivos/36).
 *
 * AutoCAD y Civil 3D guardan en el PDF, por cada ventana de la lamina, su caja y cuantas unidades del dibujo hay en un punto
 * de papel (`/VP` con `/Measure`, ISO 32000). Con eso se mide cada dibujo con SU escala: hasta ahora habia una por hoja, y en
 * dos de cada tres laminas hay varias.
 *
 * El PDF no dice si el dibujo esta en metros o en milimetros, y la lamina pudo imprimirse ampliada o reducida (de A3 a A1): el
 * rotulo dice 1:500 y en ese papel son 1:250. Las dos cosas se deducen. La primera ventana suele ser el papel, y dice cuanto se
 * amplio; la unidad es aquella con la que las escalas de la hoja salen normales (1:500 y no 1:0,5). Son deducciones: el lector
 * pide comprobar con una cota, y se puede fijar a mano.
 *
 * Todo en metros y en coordenadas del PDF. Modulo puro: lo prueba `pruebas/escalasDelPlano.prueba.mjs`.
 */
export const METROS_POR_PUNTO = 0.0254 / 72;         // lo que mide en el papel un punto del PDF
const NORMALES = [1, 2, 2.5, 5, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50, 60, 75, 80, 100, 120, 125, 150, 200, 250, 300, 400, 500, 600,
  750, 800, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7500, 8000, 10000, 12500, 15000, 20000, 25000, 30000, 40000,
  50000, 75000, 100000];
const UNIDADES = { m: 1, mm: 0.001 };                 // las del dibujo que se consideran, la mas usual primero
const TOPE_EN_METROS = 10000;                         // 1:20.000 en metros es casi siempre un detalle 1:20 en milimetros

/** La escala de uso normal a la que se parece `n`, o null. */
export const escalaNormal = (n) => NORMALES.find(r => Math.abs(n / r - 1) <= 0.01) ?? null;

const dentro = ([x, y], [x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const areaDe = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);

// EL PAPEL viene como una ventana mas, la primera, que abarca a las otras (339 de 341 hojas reales con varias). Dice cuanto
// se amplio al imprimir: un punto son 0,3528 mm de papel --o 1/72 de pulgada--; si pone la mitad, se imprimio al doble.
const ampliacion = (c) => { const mm = c / METROS_POR_PUNTO / 1000; return mm > 0.15 ? mm : c * 72; };

/**
 * Las ventanas de una hoja, con su escala. `crudas`: [{ caja, c }], como las da el PDF; `vista`: la caja de la hoja.
 * Devuelve [{ caja, razon, porPunto }] en el orden del PDF: `razon`, la del rotulo (1:500); `porPunto`, los metros que hay de
 * verdad en un punto de esta hoja. `razon` null = no se sabe, y ahi no se mide con ella.
 */
export function ventanasConEscala(crudas, vista) {
  const todas = (crudas || [])
    .filter(v => Array.isArray(v?.caja) && v.caja.length === 4 && v.caja.every(Number.isFinite) && v.c > 0 && Number.isFinite(v.c))
    .map(({ caja: [a, b, c, d], c: factor }) => ({ caja: [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)], c: factor }))
    .filter(v => v.caja[2] - v.caja[0] > 5 && v.caja[3] - v.caja[1] > 5);
  const [primera, ...resto] = todas;
  if (!primera) return [];
  const abarca = resto.every(v => areaDe(v.caja) <= areaDe(primera.caja) * 1.02);
  const hayPapel = abarca && areaDe(primera.caja) >= 0.6 * areaDe(vista)
    && (resto.length > 0 || Math.abs(ampliacion(primera.c) - 1) < 0.002);     // sola, solo si es claramente el papel
  // Hay hojas que traen el papel dos veces.
  const otroPapel = (v) => Math.abs(v.c / primera.c - 1) < 0.001 && areaDe(v.caja) >= 0.8 * areaDe(primera.caja);
  const dibujos = hayPapel ? resto.filter(v => !otroPapel(v)) : todas;
  const impresa = hayPapel ? ampliacion(primera.c) : 1;

  // Una lamina sale de un solo dibujo: una sola unidad para todas sus ventanas, la que deja mas escalas normales.
  const razonDe = (v, unidad) => v.c * UNIDADES[unidad] / METROS_POR_PUNTO / impresa;
  const votos = (unidad) => dibujos.filter(v => { const r = escalaNormal(razonDe(v, unidad)); return r && (unidad !== 'm' || r <= TOPE_EN_METROS); }).length;
  const enM = votos('m'), enMm = votos('mm'), unidad = enMm > enM ? 'mm' : 'm';
  return dibujos.map(v => {
    const r = razonDe(v, unidad), normal = escalaNormal(r);
    if (normal) return { caja: v.caja, razon: normal, porPunto: normal * impresa * METROS_POR_PUNTO };
    // Una escala rara (1:437, «ajustada al papel») vale si se sabe la unidad; si no, solo con tamaño de obra.
    const vale = r >= 1 && r <= 100000 && (enM + enMm > 0 || r >= 20);
    return { caja: v.caja, razon: vale ? Number(r.toPrecision(3)) : null, porPunto: vale ? v.c * UNIDADES[unidad] : null };
  });
}

/** Las escalas distintas de la hoja, de la que ocupa mas papel a la que menos: lo que se ensena para confirmar. */
export function escalasDistintas(ventanas) {
  const papel = new Map();
  for (const v of ventanas || []) if (v.razon) papel.set(v.razon, (papel.get(v.razon) || 0) + areaDe(v.caja));
  return [...papel].sort((a, b) => b[1] - a[1]).map(([razon]) => razon);
}

/**
 * La ventana de un punto. Si se pisan manda la MAS PEQUEÑA: es el detalle puesto encima del plano. La norma (ISO 32000) dice
 * «la ultima», pero AutoCAD escribe a veces la grande al final: en 500125-CSSP001-000-XX-DR-HD-000800 la planta 1:2500 va la
 * ultima y rodea a las secciones 1:50, que se medirian 50 veces mas grandes.
 */
export const ventanaDe = (punto, ventanas) => (ventanas || []).reduce((mejor, v) => (
  dentro(punto, v.caja) && (!mejor || areaDe(v.caja) <= areaDe(mejor.caja)) ? v : mejor), null);

/** Si un punto mas cabe en la medida empezada en `ventana`: tiene que caer en un dibujo con la misma escala. */
export const cabeEn = (ventana, punto, ventanas) => !ventana || ventanaDe(punto, ventanas)?.razon === ventana.razon;

export const textoDeEscala = (razon) => `1:${Number(razon).toLocaleString('es-PE', { maximumFractionDigits: 1 })}`;

/** La del rotulo y, si la hoja se imprimio ampliada o reducida, la que tiene de verdad en este papel. */
export function rotuloDeVentana({ razon, porPunto }) {
  const aqui = porPunto / METROS_POR_PUNTO;
  return Math.abs(aqui / razon - 1) > 0.02 ? `${textoDeEscala(razon)} (en esta hoja, ${textoDeEscala(Number(aqui.toPrecision(3)))})` : textoDeEscala(razon);
}

/**
 * Lo que se guarda con la medida (`style.escala`): con esto, cambiar la escala despues no cambia lo ya medido. `alturas`:
 * cuantas veces estan ampliadas en un perfil (H 1:500, V 1:50 = 10); `eje`: cual de los del PDF es el vertical.
 */
export function escalaParaGuardar(ventana, alturas = 1, eje = 'y') {
  if (!ventana?.porPunto) return null;
  return {
    units_per_pdf: ventana.porPunto, display_unit: 'm', razon: ventana.razon, origen: 'plano',
    caja: ventana.caja.map(n => Math.round(n * 100) / 100), ...(alturas > 1 ? { alturas, eje } : {}),
  };
}

/** Metros de una linea y metros cuadrados de una figura (en la unidad de `escala`), con las alturas en su sitio. */
export function largoReal(puntos, escala) {
  const k = escala.alturas > 1 ? escala.alturas : 1, [kx, ky] = escala.eje === 'x' ? [k, 1] : [1, k];
  let s = 0;
  for (let i = 1; i < puntos.length; i++) s += Math.hypot((puntos[i][0] - puntos[i - 1][0]) / kx, (puntos[i][1] - puntos[i - 1][1]) / ky);
  return s * escala.units_per_pdf;
}
export function areaReal(puntos, escala) {
  let s = 0;
  puntos.forEach(([x1, y1], i) => { const [x2, y2] = puntos[(i + 1) % puntos.length]; s += x1 * y2 - x2 * y1; });
  return Math.abs(s) / 2 * escala.units_per_pdf ** 2 / (escala.alturas > 1 ? escala.alturas : 1);
}

/** Los totales de la hoja, cada medida con su escala y sin mezclar unidades: { m: 12.5 }. Las que no tienen, no suman. */
export function totales(marcas, deLaHoja, medir) {
  const por = {};
  for (const m of marcas) {
    const e = escalaDeLaMarca(m, deLaHoja);
    if (e && Array.isArray(m.geometry?.points)) por[e.display_unit] = (por[e.display_unit] || 0) + medir(m.geometry.points, e);
  }
  return por;
}

/** La escala con la que se hizo una medida: la suya; si es de antes de guardarla, la de la hoja. */
export function escalaDeLaMarca(marca, deLaHoja) {
  const suya = marca?.style?.escala;
  return suya && suya.units_per_pdf > 0 && Number.isFinite(suya.units_per_pdf) ? suya : deLaHoja || null;
}

// ── LA FIJADA A MANO (docs/archivos/41) ──
const METROS = { m: 1, cm: 0.01, km: 1000, ft: 0.3048 };
const esMedida = (m) => m.kind === 'measure' || m.kind === 'area';
/** ¿Es la misma, aunque una esté en centímetros y la otra en metros? */
export const mismaEscala = (a, b) => !!a && !!b
  && Math.abs((a.units_per_pdf * METROS[a.display_unit]) / (b.units_per_pdf * METROS[b.display_unit]) - 1) <= 0.01;
/** Medidas a mano hechas con otra escala que la que se usa ahora: comparan mal entre sí. */
export const conOtraEscala = (marcas, enUso) => (enUso ? marcas.filter(m => esMedida(m) && m.style?.escala?.origen === 'mano'
  && !mismaEscala(m.style.escala, enUso)).length : 0);
/** Medidas antiguas, sin escala propia: si se cambia la de la hoja, cambia su cifra. */
export const dependenDeLaHoja = (marcas) => marcas.filter(m => esMedida(m) && !(m.style?.escala?.units_per_pdf > 0)).length;

const pocas = (n, una, varias) => (n === 1 ? una : `${n} ${varias}`);

/** «Escala 1:100, a mano · Ana Ruiz, 29/12/2026 · antes 1:50.» y lo que haya que comprobar antes de fiarse. */
export function rotuloAMano({ aMano, solo, por, fecha, antes, versionFijada, otras }) {
  const quien = [por, fecha].filter(Boolean).join(', ');
  return {
    titulo: aMano || 'fijada',
    detalle: solo ? 'solo para tus medidas' : ['a mano', quien, antes && `antes ${antes}`].filter(Boolean).join(' · '),
    aviso: versionFijada && !solo ? `Es de la V${versionFijada}: compruébala con una cota.`
      : otras ? pocas(otras, 'Una medida usa otra escala.', 'medidas usan otra escala.') : '',
  };
}

/** Al fijarla: para quién vale, qué escala había y qué cifras cambian. */
export function avisoAlFijar({ puedeFijar, aMano, por, dependen }) {
  if (!puedeFijar) return 'Vale solo para tus medidas: la del plano la fija quien puede editar en esta carpeta.';
  if (!aMano) return 'Vale para toda la obra.';
  return `Vale para toda la obra. Ahora es ${aMano}${por ? `, de ${por}` : ''}.${dependen
    ? ` ${pocas(dependen, 'Una medida antigua cambiará', 'medidas antiguas cambiarán')} de valor.` : ''}`;
}

export const medidaDelPlano = (marca) => marca?.style?.escala?.origen === 'plano' && Array.isArray(marca.style.escala.caja);

/** Una medida tomada con la escala de su dibujo no puede moverse a otro: seguiria con la escala del primero. */
export function sigueEnSuDibujo(marca, puntos, ventanas) {
  if (!medidaDelPlano(marca)) return true;
  const { caja, razon } = marca.style.escala;
  return (puntos || []).every(p => (ventanas?.length ? ventanaDe(p, ventanas)?.razon === razon : dentro(p, caja)));
}
