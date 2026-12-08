// PREGUNTAR · el DICCIONARIO (v2, 8-dic-2026, docs/visor/86 §8). UNO para todas las rutas: contar, sumar, revisar,
// aislar y colorear leen estas mismas listas, así que «columnas» significa lo mismo en todas.
//
// Aquí solo va LENGUA (cómo se dicen las categorías de Revit en inglés, en castellano y en obra, los verbos, las
// medidas y el relleno). Los criterios de OBRA, por ejemplo que «placas» son muros, no van en el código: son sinónimos
// del frente y los pone el usuario desde el panel.
// Todo se escribe normalizado: minúsculas y sin tildes. Para ampliar, se añade aquí; nunca se adivina en el código.

// Si un valor de Categoría del modelo coincide con una forma de un grupo, cualquier otra forma del grupo lo encuentra.
export const GRUPOS_DE_CATEGORIAS = [
    ['doors', 'door', 'puertas', 'puerta'],
    ['windows', 'ventanas', 'ventana'],
    ['walls', 'wall', 'muros', 'muro', 'paredes', 'pared', 'tabiques', 'tabique'],
    ['curtain panels', 'paneles de muro cortina', 'muro cortina', 'muros cortina'],
    ['floors', 'floor', 'suelos', 'suelo', 'losas', 'losa', 'pisos', 'forjados', 'forjado', 'entrepisos'],
    ['ceilings', 'techos', 'cielos rasos', 'cielo raso', 'falso techo', 'falsos techos'],
    ['roofs', 'cubiertas', 'cubierta', 'techos', 'techo'],
    ['columns', 'pilares', 'pilar', 'columnas', 'columna'],
    ['structural columns', 'pilares estructurales', 'columnas estructurales', 'columnas', 'columna', 'pilares', 'pilar'],
    ['structural framing', 'armazon estructural', 'vigas', 'viga', 'estructura de vigas'],
    ['structural foundations', 'cimentacion estructural', 'cimentaciones', 'cimentacion', 'zapatas', 'zapata', 'cimientos'],
    ['structural rebar', 'armadura estructural', 'armaduras', 'acero', 'barras', 'barras de acero', 'fierro', 'refuerzo'],
    ['stairs', 'escaleras', 'escalera'],
    ['railings', 'barandillas', 'barandilla', 'barandas', 'baranda'],
    ['ramps', 'rampas', 'rampa'],
    // Sin «tubos»: en Revit en castellano «Tubos» es Conduits (CS_SECHURA: 44.518 tubos eléctricos se contaban como tuberías).
    ['pipes', 'pipe', 'tuberias', 'tuberia', 'canerias', 'caneria'],
    ['pipe fittings', 'uniones de tuberia', 'accesorios de tuberia', 'accesorios de tuberias', 'conexiones de tuberia'],
    ['pipe accessories', 'accesorios de tuberia', 'valvulas', 'valvula'],
    ['ducts', 'conductos', 'conducto', 'ductos', 'ducto'],
    ['duct fittings', 'uniones de conducto', 'accesorios de conducto', 'accesorios de ductos'],
    ['air terminals', 'terminales de aire', 'rejillas', 'rejilla', 'difusores', 'difusor'],
    ['cable trays', 'bandejas de cables', 'bandejas', 'bandeja'],
    ['conduits', 'tubos', 'conduit', 'canalizaciones'],
    ['lighting fixtures', 'luminarias', 'luminaria', 'luces', 'luz'],
    ['electrical equipment', 'equipos electricos', 'equipo electrico', 'tableros', 'tablero'],
    ['electrical fixtures', 'dispositivos electricos', 'tomacorrientes', 'tomacorriente', 'enchufes'],
    ['mechanical equipment', 'equipos mecanicos', 'equipo mecanico'],
    ['plumbing fixtures', 'aparatos sanitarios', 'aparato sanitario', 'sanitarios', 'inodoros', 'lavatorios'],
    ['sprinklers', 'rociadores', 'rociador'],
    ['furniture', 'mobiliario', 'muebles', 'mueble'],
    ['generic models', 'modelos genericos', 'modelo generico', 'genericos'],
    ['specialty equipment', 'equipos especializados', 'equipo especializado'],
    ['rooms', 'habitaciones', 'habitacion', 'ambientes', 'ambiente', 'espacios'],
    ['topography', 'topografia', 'terreno'],
    ['mass', 'masa', 'masas'],
    ['parking', 'aparcamiento', 'estacionamiento', 'estacionamientos'],
];

// Disciplinas de los modelos (códigos ISO 19650 de los nombres, docs/visor/84) y cómo se dicen.
export const GRUPOS_DE_DISCIPLINAS = [
    ['ar', 'arquitectura', 'arquitectonico', 'arquitectonicos'],
    ['st', 'estructuras', 'estructura', 'estructural', 'estructurales'],
    ['me', 'mecanicas', 'mecanico', 'mecanica', 'hvac', 'climatizacion'],
    ['ee', 'electricas', 'electrico', 'electrica', 'electricidad'],
    ['pl', 'sanitarias', 'sanitario', 'instalaciones sanitarias', 'plomeria', 'desague'],
    ['fs', 'contra incendios', 'incendios', 'aci'],
    ['tp', 'topografia'],
    ['ls', 'paisajismo'],
    ['vt', 'transporte vertical', 'ascensores', 'ascensor'],
    ['it', 'comunicaciones', 'telecomunicaciones'],
    ['mg', 'gases medicinales', 'gases'],
];

// QUÉ HACER. Verbos y frases de cada orden. Si hay varias, manda la primera de esta lista y las demás van a `tambien`.
// «cuántos» cuenta; una medida (volumen, longitud…) convierte el contar en sumar.
export const ORDENES = [
    { accion: 'mostrarTodo', frases: ['muestra todo', 'mostrar todo', 'muestrame todo', 'ver todo', 'todo el modelo', 'quita los filtros',
        'quitar filtros', 'quita filtros', 'limpia los filtros', 'limpiar filtros', 'reinicia', 'reset', 'restablece', 'show all'] },
    { accion: 'seleccionado', frases: ['que tengo seleccionado', 'tengo seleccionado', 'lo seleccionado', 'seleccion actual', 'la seleccion',
        'seleccionado', 'seleccionados', 'seleccionada', 'seleccionadas', 'selected'] },
    { accion: 'planta', frases: ['vista en planta', 'en planta', 'vista de planta', 'vista superior', 'desde arriba', 'top view'] },
    { accion: 'colorear', frases: ['colorea', 'colorear', 'pinta', 'pintar', 'colorealo', 'pintalo', 'colores'] },
    { accion: 'sumar', frases: ['suma', 'sumar', 'sumame', 'metrado', 'metrar', 'cuanto mide', 'cuanto miden', 'total de'] },
    { accion: 'revisar', frases: ['revisa', 'revisar', 'audita', 'auditar', 'verifica', 'verificar', 'busca', 'buscar', 'encuentra'] },
    { accion: 'contar', frases: ['cuantos', 'cuantas', 'cuanto', 'cuanta', 'cuenta', 'contar', 'cuentame', 'count', 'how many'] },
    { accion: 'ocultar', frases: ['oculta', 'ocultar', 'esconde', 'esconder', 'hide'] },
    { accion: 'aislar', frases: ['aisla', 'aislar', 'aislame', 'muestra solo', 'muestrame solo', 'ver solo', 'muestra', 'muestrame',
        'mostrar', 'ensena', 'ensename', 'ver', 'isolate', 'show', 'solo'] },
];

// QUÉ MEDIR. La cantidad (contar) o la suma de una medida. Cada medida se busca en las columnas del frente por su nombre.
export const CANTIDAD = ['elementos', 'elemento', 'cantidad', 'cantidad de', 'numero de', 'objetos', 'piezas', 'unidades'];
export const MEDIDAS = [
    { alias: 'longitud', formas: ['longitud', 'largo', 'metros lineales', 'metro lineal', 'ml', 'length'] },
    { alias: 'area', formas: ['area', 'superficie', 'm2', 'metros cuadrados', 'metro cuadrado'] },
    { alias: 'volumen', formas: ['volumen', 'm3', 'metros cubicos', 'metro cubico', 'volume'] },
    { alias: 'peso', formas: ['peso', 'kg', 'kilos', 'kilogramos', 'weight'] },
];

// AGRUPAR POR. «por nivel», «cada nivel», «en cada nivel», «según el modelo»; también por una columna («por marca»).
export const PALABRAS_DE_AGRUPAR = ['por cada', 'en cada', 'para cada', 'agrupado por', 'agrupados por', 'por', 'cada', 'segun'];
export const GRUPOS_DE_AGRUPAR = [
    ['nivel', ['nivel', 'niveles', 'piso', 'pisos', 'planta', 'plantas', 'level', 'levels']],
    // «por modelo» = por archivo (CS_SECHURA: 21 modelos, no las 14 disciplinas); «por disciplina» = ST, AR, EE…
    ['modelo', ['modelo', 'modelos', 'archivo', 'archivos']],
    ['disciplina', ['disciplina', 'disciplinas', 'especialidad', 'especialidades']],
    ['categoria', ['categoria', 'categorias', 'category', 'categories']],
];

// NIVELES. Palabras que, con un número o un nombre, señalan un nivel («piso 3», «nivel sótano»). Solas no filtran:
// «pisos» a secas son losas. Ordinales en letra para «tercer nivel».
export const GENERICOS_DE_NIVEL = ['nivel', 'niveles', 'level', 'levels', 'piso', 'planta', 'n', 'nv', 'lvl', 'lv'];
export const ORDINALES = { primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2, tercer: 3, tercero: 3, tercera: 3, cuarto: 4,
    cuarta: 4, quinto: 5, quinta: 5, sexto: 6, sexta: 6, septimo: 7, septima: 7, octavo: 8, octava: 8, noveno: 9, novena: 9,
    decimo: 10, decima: 10, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };

// REVISIONES. «vacío» y «sin» van con la columna de al lado («marca vacía», «sin marca»).
export const REVISIONES = [
    ['nivelesMal', ['niveles mal escritos', 'nivel mal escrito', 'niveles mal', 'niveles repetidos', 'niveles duplicados',
        'nombres de nivel', 'niveles con nombre repetido', 'niveles iguales', 'mal escritos', 'mal escrito']],
    ['sinNivel', ['sin nivel', 'no tienen nivel', 'no tiene nivel', 'sin level', 'nivel vacio']],
    ['sinPartida', ['sin codigo de partida', 'sin partida', 'sin partidas', 'sin codigo', 'partida vacia', 'codigo de partida vacio',
        'codigo vacio']],
    ['duplicados', ['elementos duplicados', 'elementos repetidos', 'duplicados', 'duplicadas', 'duplicado', 'repetidos', 'repetidas',
        'superpuestos', 'superpuestas']],
];
export const PALABRAS_DE_VACIO = ['vacios', 'vacias', 'vacio', 'vacia', 'en blanco', 'sin llenar', 'sin dato', 'sin datos', 'sin valor',
    'sin rellenar', 'no tienen', 'no tiene', 'sin'];

// LO QUE NO SE CALCULA. Interferencias, geometría y normas: se dice que no, nunca se cuenta.
export const NO_CALCULO = [
    ['interferencias', ['atraviesa', 'atraviesan', 'atravesar', 'atraviesen', 'cruza', 'cruzan', 'cruce', 'cruces', 'interfiere',
        'interfieren', 'interferencia', 'interferencias', 'choca', 'chocan', 'choque', 'choques', 'colision', 'colisiones', 'clash',
        'clashes', 'intersecta', 'intersectan', 'interseccion', 'traslapa', 'traslapan', 'tocan', 'toca']],
    ['geometría', ['distancia', 'distancias', 'separacion', 'recubrimiento', 'cerca', 'lejos', 'encima', 'debajo', 'dentro', 'fuera',
        'contiene', 'contienen', 'pendiente', 'altura libre', 'entre ejes']],
    ['normas', ['norma', 'normas', 'normativa', 'rne', 'reglamento', 'cumple', 'cumplen', 'cumplimiento', 'incumple', 'incumplen']],
    ['costos', ['costo', 'costos', 'precio', 'precios', 'cuesta', 'cuestan', 'presupuesto', 'soles']],
];

// RELLENO: la ÚNICA lista de palabras que se pueden ignorar. Lista cerrada y sin tolerancia (una palabra parecida a
// una de estas NO es relleno). Cualquier otra palabra que no se use deja la pregunta sin cifra.
export const RELLENO = new Set([
    'el', 'la', 'los', 'las', 'lo', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'con', 'y', 'e', 'o', 'u',
    'que', 'q', 'qe', 'hay', 'ay', 'ahy', 'hai', 'tengo', 'tiene', 'tienen', 'tenemos', 'hay', 'existen', 'existe',
    'cargados', 'cargadas', 'cargado', 'cargada', 'me', 'mi', 'mis', 'se', 'su', 'sus', 'es', 'son', 'esta', 'estan', 'este',
    'estos', 'estas', 'ese', 'esa', 'esos', 'esas', 'para', 'dame', 'dime', 'decime', 'quiero', 'quisiera', 'saber', 'puedes',
    'podrias', 'porfa', 'favor', 'pls', 'please', 'todos', 'todas', 'todo', 'total', 'en total', 'the', 'of', 'in', 'all', 'pon',
    'poner', 'ponme', 'tambien', 'luego', 'despues', 'otra', 'vez', 'cual', 'cuales', 'como', 'actual', 'actuales', 'ahora',
    'aqui', 'ahi', 'alli', 'modelo cargado', 'frente', 'proyecto', 'obra', 'hola', 'gracias', 'ok', 'vista',
]);
// «hola»/«gracias» son relleno: una frase solo de relleno no da cifra («Escribe qué quieres…»), pero no se queja de ellas.

// Unidades de longitud que se escriben con un número («4 pulgadas», «110 mm»), en milímetros.
export const UNIDADES_DE_LONGITUD = { pulg: 25.4, pulgada: 25.4, pulgadas: 25.4, in: 25.4, inch: 25.4, mm: 1, cm: 10, m: 1000 };
