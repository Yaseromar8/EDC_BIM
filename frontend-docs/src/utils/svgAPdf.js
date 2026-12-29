/**
 * DE LO QUE SE VE A LO QUE SE IMPRIME (29-dic-2026, docs/archivos/38): un SVG ya pintado, como operadores de dibujo de PDF.
 * Los colores, grosores y sitios los resuelve el navegador, así que el papel lleva lo mismo que la pantalla, y nítido a
 * cualquier tamaño. Entiende lo que usan las marcas: grupos, trazos, figuras y textos de una línea.
 */
const n = (v) => String(Math.round(v * 100) / 100 || 0);
const por = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Un arco de SVG como curvas de Bézier: [[x1,y1,x2,y2,x,y], …] (lo que PDF sabe dibujar). */
export function arcoACurvas(x0, y0, rx, ry, giro, grande, sentido, x, y) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x0 === x && y0 === y)) return [[x0, y0, x, y, x, y]];
  const f = giro * Math.PI / 180, c = Math.cos(f), s = Math.sin(f);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2, xp = c * dx + s * dy, yp = c * dy - s * dx;
  const l = (xp / rx) ** 2 + (yp / ry) ** 2;
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const den = (rx * yp) ** 2 + (ry * xp) ** 2;
  const k = (grande === sentido ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
  const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
  const cx = c * cxp - s * cyp + (x0 + x) / 2, cy = s * cxp + c * cyp + (y0 + y) / 2;
  const a0 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let d = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0;
  if (sentido && d < 0) d += 2 * Math.PI; else if (!sentido && d > 0) d -= 2 * Math.PI;
  const trozos = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2) - 1e-6)), paso = d / trozos, t = 4 / 3 * Math.tan(paso / 4);
  const en = (u, v) => [cx + rx * u * c - ry * v * s, cy + rx * u * s + ry * v * c];
  return Array.from({ length: trozos }, (_, i) => {
    const a = a0 + i * paso, b = a + paso, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return [...en(ca - t * sa, sa + t * ca), ...en(cb + t * sb, sb - t * cb), ...(i === trozos - 1 ? [x, y] : en(cb, sb))];
  });
}

const CUANTOS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** El `d` de un trazo, en operadores de PDF, llevado por la matriz `m`. */
export function trazoAPdf(d, m = [1, 0, 0, 1, 0, 0]) {
  const partes = String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const sale = [];
  const P = (x, y) => por(m, x, y).map(n).join(' ');
  let i = 0, orden = '', x = 0, y = 0, x0 = 0, y0 = 0, cx = 0, cy = 0, antes = '';
  while (i < partes.length) {
    if (/[a-zA-Z]/.test(partes[i])) orden = partes[i++];
    const O = orden.toUpperCase(), rel = orden !== O, cuantos = CUANTOS[O];
    if (cuantos === undefined) break;
    const v = partes.slice(i, i += cuantos).map(Number);
    if (v.length < cuantos || v.some(Number.isNaN)) break;
    const X = (a) => (rel ? x + a : a), Y = (a) => (rel ? y + a : a);
    const curva = (a, b, c, e, f, g) => { sale.push(`${P(a, b)} ${P(c, e)} ${P(f, g)} c`); cx = c; cy = e; x = f; y = g; };
    const cuadratica = (qx, qy, f, g) => {
      const [ax, ay] = [x, y];
      curva(ax + 2 / 3 * (qx - ax), ay + 2 / 3 * (qy - ay), f + 2 / 3 * (qx - f), g + 2 / 3 * (qy - g), f, g);
      cx = qx; cy = qy;
    };
    const recta = (f, g) => { x = f; y = g; sale.push(`${P(x, y)} l`); };
    if (O === 'M') { x = X(v[0]); y = Y(v[1]); x0 = x; y0 = y; sale.push(`${P(x, y)} m`); orden = rel ? 'l' : 'L'; }
    else if (O === 'L') recta(X(v[0]), Y(v[1]));
    else if (O === 'H') recta(X(v[0]), y);
    else if (O === 'V') recta(x, Y(v[0]));
    else if (O === 'C') curva(X(v[0]), Y(v[1]), X(v[2]), Y(v[3]), X(v[4]), Y(v[5]));
    else if (O === 'S') { const r = /[CS]/.test(antes); curva(r ? 2 * x - cx : x, r ? 2 * y - cy : y, X(v[0]), Y(v[1]), X(v[2]), Y(v[3])); }
    else if (O === 'Q') cuadratica(X(v[0]), Y(v[1]), X(v[2]), Y(v[3]));
    else if (O === 'T') { const r = /[QT]/.test(antes); cuadratica(r ? 2 * x - cx : x, r ? 2 * y - cy : y, X(v[0]), Y(v[1])); }
    else if (O === 'A') { const f = X(v[5]), g = Y(v[6]); for (const c of arcoACurvas(x, y, v[0], v[1], v[2], !!v[3], !!v[4], f, g)) curva(...c); }
    else { sale.push('h'); x = x0; y = y0; }
    antes = O;
  }
  return sale.join('\n');
}

const elipse = (cx, cy, rx, ry) => `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`;

/** El `d` equivalente de una figura, a partir de su nombre y de `v(atributo)`. null si no es una figura. */
export function figuraComoTrazo(que, v) {
  const f = (a) => Number.parseFloat(v(a)) || 0;
  if (que === 'path') return v('d') || '';
  if (que === 'line') return `M${f('x1')} ${f('y1')}L${f('x2')} ${f('y2')}`;
  if (que === 'polyline' || que === 'polygon') return `M${v('points') || ''}${que === 'polygon' ? 'Z' : ''}`;
  if (que === 'circle') return elipse(f('cx'), f('cy'), f('r'), f('r'));
  if (que === 'ellipse') return elipse(f('cx'), f('cy'), f('rx'), f('ry'));
  if (que !== 'rect') return null;
  const x = f('x'), y = f('y'), w = f('width'), h = f('height');
  const r = Math.min(f('rx') || f('ry'), w / 2, h / 2);
  if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
  const a = (dx, dy) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `M${x + r} ${y}h${w - 2 * r}${a(r, r)}v${h - 2 * r}${a(-r, r)}h${2 * r - w}${a(-r, -r)}v${2 * r - h}${a(r, -r)}Z`;
}

/** Un color ya resuelto por el navegador: [r, g, b, opacidad] de 0 a 1, o null si no pinta. */
export function leerColor(texto) {
  const t = String(texto || '');
  if (!t || t === 'none' || t === 'transparent') return null;
  const v = (t.replace(/^color\(\S+/, '').match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number);
  if (v.length < 3) return null;
  const k = /^color\(/.test(t) ? 1 : 255;
  const a = v[3] ?? 1;
  return a > 0 ? [v[0] / k, v[1] / k, v[2] / k, a] : null;
}

// Lo que WinAnsi (la letra de fábrica de todo lector de PDF) tiene fuera de Latin-1.
const ESPECIALES = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140,
  'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const PARECIDOS = { '≈': '~', '≤': '<=', '≥': '>=', '−': '-', '→': '->', '←': '<-', '\u202f': ' ', '\u2009': ' ' };

/** Un texto en hexadecimal WinAnsi. Lo que esa letra no tiene se cambia por lo más parecido, o por «?». */
export function textoAPdf(texto) {
  const uno = (c) => {
    const k = c.codePointAt(0);
    if ((k >= 32 && k < 127) || (k >= 160 && k < 256)) return k.toString(16);
    if (ESPECIALES[c]) return ESPECIALES[c].toString(16);
    if (PARECIDOS[c]) return [...PARECIDOS[c]].map(uno).join('');
    return k < 32 ? '20' : '3f';
  };
  return `<${[...String(texto).normalize('NFC')].map(uno).join('')}>`;
}

let regla = null;
const anchoDeFabrica = (texto, tamano, negrita) => {
  regla ||= document.createElement('canvas').getContext('2d');
  regla.font = `${negrita ? 'bold ' : ''}${tamano}px Helvetica, Arial, sans-serif`;
  return regla.measureText(texto).width;
};

/**
 * Los operadores de un SVG que está en el documento (aunque sea fuera de la vista), en sus propias coordenadas.
 * `opacidades` se va llenando: cada estado es el recurso `G<i>` = [relleno, trazo].
 */
export function dibujoDelSvg(svg, opacidades) {
  const sale = [];
  const estado = (a, b) => {
    if (a > 0.995 && b > 0.995) return '';
    const par = [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000];
    let i = opacidades.findIndex(o => o[0] === par[0] && o[1] === par[1]);
    if (i < 0) i = opacidades.push(par) - 1;
    return `/G${i} gs`;
  };
  const rgb = (c) => c.slice(0, 3).map(v => String(Math.round(v * 1000) / 1000)).join(' ');
  const visitar = (el, opaco) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    const o = opaco * (Number.parseFloat(cs.opacity) || 0);
    const que = el.localName;
    if (que === 'g' || que === 'svg' || que === 'a') { for (const h of el.children) visitar(h, o); return; }
    if (cs.visibility !== 'visible' || o <= 0) return;
    const t = el.getCTM();
    const m = [t.a, t.b, t.c, t.d, t.e, t.f];
    const k = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c));
    const grueso = (Number.parseFloat(cs.strokeWidth) || 0) * k;
    const relleno = leerColor(cs.fill), borde = grueso > 0 ? leerColor(cs.stroke) : null;
    if (!relleno && !borde) return;
    const gs = estado(relleno ? o * relleno[3] * Number(cs.fillOpacity) : 1, borde ? o * borde[3] * Number(cs.strokeOpacity) : 1);
    const colores = [gs, relleno && `${rgb(relleno)} rg`, borde && `${rgb(borde)} RG ${n(grueso)} w`].filter(Boolean).join(' ');
    if (que === 'text') {
      const texto = el.textContent.replace(/\s+/g, ' ').trim();
      if (!texto) return;
      const tamano = Number.parseFloat(cs.fontSize), negrita = Number(cs.fontWeight) >= 600;
      const ancho = el.getComputedTextLength();
      // Ocupa lo mismo que en pantalla, donde la letra es otra: así no se sale de su etiqueta.
      const estira = Math.min(140, Math.max(60, 100 * ancho / (anchoDeFabrica(texto, tamano, negrita) || ancho)));
      const x = (Number.parseFloat(el.getAttribute('x')) || 0) - (cs.textAnchor === 'middle' ? ancho / 2 : cs.textAnchor === 'end' ? ancho : 0);
      const y = (Number.parseFloat(el.getAttribute('y')) || 0) + (/central|middle/.test(cs.dominantBaseline) ? tamano * 0.35 : 0);
      const [px, py] = por(m, x, y);
      const poner = (modo) => `BT /${negrita ? 'F2' : 'F1'} ${n(tamano)} Tf ${n(estira)} Tz ${modo} Tr `
        + `${[m[0], m[1], -m[2], -m[3]].map(v => String(Math.round(v * 10000) / 10000)).join(' ')} ${n(px)} ${n(py)} Tm ${textoAPdf(texto)} Tj ET`;
      sale.push(`q ${colores} 1 j`, ...(borde ? [poner(1)] : []), ...(relleno ? [poner(0)] : []), 'Q');
      return;
    }
    const d = figuraComoTrazo(que, (a) => el.getAttribute(a));
    if (!d) return;
    const rayas = cs.strokeDasharray === 'none' ? '' : `[${cs.strokeDasharray.split(/[\s,]+/).map(v => n(Number.parseFloat(v) * k)).join(' ')}] 0 d`;
    const remates = `${{ round: 1, square: 2 }[cs.strokeLinecap] || 0} J ${{ round: 1, bevel: 2 }[cs.strokeLinejoin] || 0} j`;
    const par = cs.fillRule === 'evenodd' ? '*' : '';
    sale.push(`q ${colores}${borde ? ` ${remates} ${rayas}` : ''}`, trazoAPdf(d, m), relleno && borde ? `B${par}` : relleno ? `f${par}` : 'S', 'Q');
  };
  visitar(svg, 1);
  return sale.join('\n');
}

/** La inversa de una matriz de PDF [a b c d e f]. */
export function inversa([a, b, c, d, e, f]) {
  const t = a * d - b * c;
  return [d / t, -b / t, -c / t, a / t, (c * f - d * e) / t, (b * e - a * f) / t];
}
