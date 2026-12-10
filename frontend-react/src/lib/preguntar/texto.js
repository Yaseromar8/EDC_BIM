// PREGUNTAR · el texto como lo escribe el propietario (8-dic-2026, docs/visor/86 §6).
// Mayúsculas, sin tildes, con letras cambiadas de sitio, una de menos o una de más: «ESTRUCUTRAS», «AHGO», «APRA».
// Aquí solo se normaliza y se compara palabra con palabra. Sin IA: reglas que se pueden leer y probar.

/** minúsculas, sin tildes ni diéresis, sin signos (salvo el punto decimal y la comilla de pulgadas), un espacio. */
export function normalizar(s) {
    return String(s ?? '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/(\d),(\d)/g, '$1.$2')                                     // «2,5» es 2.5 (coma decimal)
        .replace(/[«»“”]/g, '"')
        // Un texto entre comillas («"PCF-04"») no son pulgadas aunque acabe en cifra: la comilla que abre no va tras un número.
        .replace(/(^|[^\d\s])(\s*)"([^"]+)"/g, '$1$2 \uE000 $3 \uE000 ')
        .replace(/[¿?¡!,;:()[\]{}]/g, ' ')
        .replace(/(\d)\s*(?:"|''|(?:pulgadas?|pulg|in)\b)/g, '$1 pulg')
        .replace(/[\uE000"]/g, ' " ')
        .replace(/(\d)(mm|cm|m|ml|m2|m3|kg)\b/g, '$1 $2')                // «110mm» → «110 mm»
        .replace(/(\d)\s*[°º]/g, '$1')                                     // «1°» → «1»
        .replace(/\s+/g, ' ')
        .trim();
}

/** Palabras de una frase ya normalizada. «01» y «1» son el mismo número. */
export function palabras(s) {
    return normalizar(s).split(' ').filter(Boolean).map(p => (/^\d+$/.test(p) ? String(Number(p)) : p));
}

/** Singular sencillo del castellano y del inglés de Revit: «columnas» → «columna», «walls» → «wall», «tuberias» → «tuberia». */
export function singular(p) {
    if (p.length <= 3 || /^\d/.test(p)) return p;
    if (/ces$/.test(p)) return p.slice(0, -3) + 'z';                // luces → luz
    if (/[lrndzj]es$/.test(p)) return p.slice(0, -2);               // niveles → nivel, paredes → pared, vigas no
    if (/[^s]s$/.test(p)) return p.slice(0, -1);                    // columnas → columna, walls → wall, pipes → pipe
    return p;
}

/** Distancia de Damerau-Levenshtein (con intercambio de dos letras vecinas), cortando al pasar de `tope`. */
export function distancia(a, b, tope = 2) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > tope) return tope + 1;
    const n = a.length, m = b.length;
    let prev2 = null, prev = Array.from({ length: m + 1 }, (_, j) => j);
    for (let i = 1; i <= n; i++) {
        const cur = [i];
        let minFila = i;
        for (let j = 1; j <= m; j++) {
            const coste = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + coste);
            if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
            cur.push(v);
            if (v < minFila) minFila = v;
        }
        if (minFila > tope) return tope + 1;
        prev2 = prev; prev = cur;
    }
    return prev[m];
}

/** Cuántos errores de tipeo se perdonan según el largo: nada en palabras cortas (y nunca en números). */
export const toleranciaDe = p => (/\d/.test(p) ? 0 : p.length <= 4 ? 0 : p.length <= 6 ? 1 : 2);

/**
 * ¿Es la palabra escrita `p` la palabra `q`? Devuelve el coste (0 = igual) o null si no lo es.
 * Se compara también en singular, para que «columnas», «COLUMNA» y «colunmas» den con «Columna».
 */
const formas = w => [...new Set([w, singular(w), w.length > 3 ? w.replace(/(?<!s)s$/, '') : w])];
export function parecida(p, q) {
    if (p === q) return 0;
    const fp = formas(p), fq = formas(q);
    if (fp.some(a => fq.includes(a))) return 0;
    const tope = Math.min(toleranciaDe(p), toleranciaDe(q));
    if (!tope) return null;
    let d = tope + 1;
    for (const a of fp) for (const b of fq) d = Math.min(d, distancia(a, b, tope));
    return d <= tope ? d : null;
}
