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
    { accion: 'quitarColores', frases: ['quita los colores', 'quitar los colores', 'quita colores', 'quitar colores', 'quita el color', 'sin colores',
        'borra los colores', 'borrar colores', 'limpia los colores', 'limpiar colores', 'elimina los colores', 'resetea los colores'] },
    { accion: 'mostrarTodo', frases: ['muestra todo', 'mostrar todo', 'muestrame todo', 'ver todo', 'todo el modelo', 'quita los filtros',
        'quitar filtros', 'quita filtros', 'limpia los filtros', 'limpiar filtros', 'reinicia', 'reset', 'restablece', 'show all'] },
    { accion: 'seleccionado', frases: ['que tengo seleccionado', 'tengo seleccionado', 'lo seleccionado', 'seleccion actual', 'la seleccion',
        'seleccionado', 'seleccionados', 'seleccionada', 'seleccionadas', 'selected'] },
    // LAS MANOS (11-dic-2026, docs/visor/93). Las de frase hecha van aquí; «selecciona» y «acércate», con los demás verbos.
    { accion: 'vistaAnterior', frases: ['vuelve a la vista anterior', 'volver a la vista anterior', 'regresa a la vista anterior', 'regresar a la vista anterior',
        'vuelve a la vista de antes', 'vista anterior', 'vuelve a como estaba', 'como estaba antes', 'como estaba', 'vuelve atras', 'volver atras', 'vuelve a lo de antes',
        'vuelve a lo anterior', 'deshaz eso', 'deshaz', 'deshacer', 'regresa'] },
    { accion: 'quitarCorte', frases: ['quita el corte', 'quitar el corte', 'quita los cortes', 'quitar los cortes', 'quita corte', 'sin corte', 'sin el corte',
        'borra el corte', 'elimina el corte', 'quita la seccion', 'quitar la seccion'] },
    { accion: 'corte', frases: ['haz un corte', 'hazme un corte', 'haz corte', 'hacer un corte', 'dame un corte', 'quiero un corte', 'pon un corte', 'ponme un corte',
        'haz una seccion', 'hazme una seccion', 'corta el modelo', 'corta en', 'corta por', 'corta el', 'corta al', 'corte en', 'corte por', 'corte del', 'corte al', 'secciona'] },
    { accion: 'queVeo', frases: ['que estoy viendo', 'que estoy mirando', 'que estamos viendo', 'que se esta viendo', 'que se ve', 'que veo', 'que hay en pantalla',
        'que tengo en pantalla', 'que esta aislado', 'que tengo aislado', 'que esta oculto', 'que tengo oculto', 'que esta pintado', 'que tengo pintado',
        'que significan los colores', 'que muestra el visor', 'que muestra la pantalla', 'estado de la vista', 'describe la vista', 'describe lo que veo'] },
    { accion: 'planta', frases: ['vista en planta', 'en planta', 'vista de planta', 'vista superior', 'desde arriba', 'top view'] },
    { accion: 'colorear', frases: ['colorea', 'colorear', 'pinta', 'pintar', 'colorealo', 'pintalo', 'colores'] },
    { accion: 'sumar', frases: ['suma', 'sumar', 'sumame', 'metrado', 'metrar', 'cuanto mide', 'cuanto miden', 'total de'] },
    { accion: 'revisar', frases: ['revisa', 'revisar', 'audita', 'auditar', 'verifica', 'verificar', 'busca', 'buscar', 'encuentra'] },
    { accion: 'contar', frases: ['cuantos', 'cuantas', 'cuanto', 'cuanta', 'cuenta', 'contar', 'cuentame', 'count', 'how many'] },
    { accion: 'seleccionar', frases: ['selecciona', 'seleccionar', 'seleccioname', 'select'] },
    { accion: 'acercar', frases: ['acercate', 'acercame', 'acercar', 'acerca', 'haz zoom', 'zoom', 'enfoca', 'enfocar', 'encuadra', 'encuadrar', 'llevame'] },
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
    ['sinPartida', ['no tienen codigo de partida', 'no tiene codigo de partida', 'no tienen partida', 'no tiene partida', 'sin codigo de partida', 'sin partida', 'sin partidas', 'sin codigo', 'partida vacia', 'codigo de partida vacio',
        'codigo vacio']],
    // El mismo elemento de Revit (mismo UniqueId) en dos o más modelos del frente (11-dic-2026). Antes que «duplicados»,
    // que es otra cosa: mismo modelo, misma caja.
    ['repetidosEntreModelos', ['repetidos entre modelos', 'repetidas entre modelos', 'duplicados entre modelos', 'duplicadas entre modelos',
        'repetidos entre los modelos', 'duplicados entre los modelos', 'repetidos en dos modelos', 'repetidos en varios modelos',
        'repetidas en dos modelos', 'repetidas en varios modelos',
        'repetidos en otro modelo', 'repetidos en otros modelos', 'en mas de un modelo', 'estan en dos modelos', 'estan dos veces',
        // «repetidos» a secas, como en «sin repetidos»: el mismo elemento en dos modelos (11-dic-2026; antes, «duplicados»).
        'elementos repetidos', 'repetidos', 'repetidas']],
    ['duplicados', ['elementos duplicados', 'duplicados', 'duplicadas', 'duplicado', 'superpuestos', 'superpuestas']],
];
// «sin repetidos»: contar y sumar quitando las copias de un elemento que está en dos modelos (11-dic-2026). Se busca
// exacta y antes que las revisiones: si no, «repetidos» se leía como la revisión de duplicados.
export const SIN_REPETIDOS = ['sin repetidos', 'sin repetidas', 'sin repetir', 'sin los repetidos', 'sin las repetidas', 'sin duplicados',
    'sin duplicadas', 'sin los duplicados', 'sin las duplicadas', 'sin repeticiones', 'quitando los repetidos', 'quitando repetidos',
    'sin contar los repetidos', 'sin contar repetidos', 'sin contar los duplicados', 'descontando los repetidos', 'descontando repetidos',
    'sin contar dos veces', 'sin elementos repetidos'];
// EL ESTÁNDAR DEL FRENTE (docs/visor/91): las reglas del Excel de requisitos. Se buscan ANTES que «lo que no se
// calcula»: «no cumplen el estándar» es una revisión de datos, no de normas. `cumplen`: se piden los que sí cumplen.
export const ESTANDAR = {
    fallan: ['sin los parametros completos', 'sin parametros completos', 'sin todos los parametros', 'sin todos sus parametros',
        'no tienen los parametros completos', 'no tiene los parametros completos', 'no tienen todos los parametros',
        'no tiene todos los parametros', 'con parametros incompletos', 'con los parametros incompletos', 'parametros incompletos',
        'parametros faltantes', 'parametros que faltan', 'parametros que les faltan', 'parametros obligatorios',
        'tienen los parametros completos', 'tiene los parametros completos', 'parametros completos',
        'no cumplen el estandar', 'no cumple el estandar', 'no cumplen con el estandar', 'no cumple con el estandar',
        'incumplen el estandar', 'incumple el estandar', 'fuera del estandar', 'fuera de estandar',
        'segun el estandar', 'segun estandar', 'contra el estandar', 'con el estandar', 'del estandar', 'el estandar', 'estandar',
        'que le falta', 'que les falta', 'que le faltan', 'que les faltan', 'le falta', 'les falta', 'le faltan', 'les faltan',
        'el modelo contra los requisitos', 'el modelo contra el estandar', 'el modelo segun el estandar',
        'contra los requisitos', 'segun los requisitos', 'requisitos de informacion', 'los requisitos', 'requisitos'],
    cumplen: ['con los parametros completos', 'con parametros completos', 'con todos los parametros', 'con todos sus parametros',
        'cumplen el estandar', 'cumple el estandar', 'cumplen con el estandar', 'cumple con el estandar', 'que cumplen el estandar',
        'cumplen los requisitos', 'cumple los requisitos'],
};
export const PALABRAS_DE_VACIO = ['vacios', 'vacias', 'vacio', 'vacia', 'en blanco', 'sin llenar', 'sin dato', 'sin datos', 'sin valor',
    'sin rellenar', 'sin informacion', 'sin info', 'no tienen', 'no tiene', 'no tengan', 'no tenga', 'no contienen', 'no contengan',
    'no llevan', 'no lleven', 'sin'];
// Lo que puede ir entre «no tiene» y la columna: «no tengan información en comentarios».
export const GENERICAS_DE_DATO = ['informacion', 'info', 'dato', 'datos', 'valor', 'valores', 'nada', 'contenido'];

// COLUMNAS POR SU NOMBRE COMÚN. Cómo se llama en Revit (castellano e inglés) lo que el usuario dice «tipo», «familia»…
// Se mira primero la que tiene datos en los elementos de la pregunta (CS_SECHURA: «Datos de identidad::Tipo» tiene 246
// elementos y «Nombre de tipo» 283.672; «muros por tipo» salía todo «(sin valor)», 10-dic). `@familia` es el nombre
// del elemento sin su id («Muro básico [10381939]» → «Muro básico»).
export const COLUMNAS_COMUNES = [
    { nombre: 'tipo', plural: 'tipos', formas: ['tipo', 'tipos', 'nombre de tipo', 'type', 'types'],
        claves: ['Datos de identidad::Nombre de tipo', 'Identity Data::Type Name', 'Otros::Tipo', 'Other::Type', 'Datos de identidad::Tipo'] },
    { nombre: 'familia', plural: 'familias', formas: ['familia', 'familias', 'family'], claves: ['@familia'] },
    { nombre: 'comentarios', plural: 'comentarios', formas: ['comentarios', 'comentario', 'comments'],
        claves: ['Datos de identidad::Comentarios', 'Identity Data::Comments'] },
    { nombre: 'marca de tipo', plural: 'marcas de tipo', formas: ['marca de tipo', 'marcas de tipo', 'type mark'],
        claves: ['Datos de identidad::Marca de tipo', 'Identity Data::Type Mark'] },
    { nombre: 'marca', plural: 'marcas', formas: ['marca', 'marcas', 'mark'], claves: ['Datos de identidad::Marca', 'Identity Data::Mark'] },
    { nombre: 'material', plural: 'materiales', formas: ['material', 'materiales'],
        claves: ['Materiales y acabados::Material estructural', 'Materials and Finishes::Structural Material', 'Materiales y acabados::Material',
            'Mecánica::Material', 'Otra::Material', 'Datos de identidad::Material'] },
    { nombre: 'sistema', plural: 'sistemas', formas: ['sistema', 'sistemas', 'tipo de sistema'],
        claves: ['Mecánica::Tipo de sistema', 'Mechanical::System Type', 'Mecánica::Clasificación de sistema', 'Mechanical::System Classification',
            'Datos de identidad::CGM_Sistema', 'Datos de identidad::Sistema', 'Mecánica::Sistema'] },
    { nombre: 'descripción', plural: 'descripciones', formas: ['descripcion', 'descripciones'],
        claves: ['Datos de identidad::Descripción', 'Identity Data::Description'] },
];

// NEGAR. La palabra niega el filtro que la sigue («que no son de estructuras», «excepto los del nivel 1»).
export const NEGACIONES = ['no', 'ni', 'excepto', 'salvo', 'menos', 'excluyendo', 'quitando', 'sin contar', 'sin incluir', 'aparte de'];
// Lo que puede ir entre la negación y lo negado.
export const PUENTE_DE_NEGACION = ['son', 'sea', 'sean', 'es', 'esta', 'estan', 'este', 'esten', 'de', 'del', 'los', 'las', 'el', 'la', 'lo', 'en',
    'que', 'pertenecen', 'pertenece', 'pertenezcan', 'a', 'al'];

// COMPARAR UN NÚMERO. «volumen mayor a 2 m3», «más de 3 m», «entre 1 y 2 m3». `entre` lleva dos números.
export const COMPARADORES = [
    ['>=', ['mayor o igual a', 'mayor o igual que', 'mayores o iguales a', 'al menos', 'como minimo']],
    ['<=', ['menor o igual a', 'menor o igual que', 'menores o iguales a', 'como maximo']],
    ['>', ['mayor a', 'mayor que', 'mayor de', 'mayores a', 'mayores que', 'mayores de', 'mas de', 'mas que', 'superior a', 'superiores a']],
    ['<', ['menor a', 'menor que', 'menor de', 'menores a', 'menores que', 'menores de', 'menos de', 'menos que', 'inferior a', 'inferiores a']],
    ['entre', ['entre']],
];
// Unidades de un comparador: a qué se refieren y su factor a la unidad base (m, m², m³, kg). «lineal» (mm, cm) sin
// medida escrita: diámetro si los elementos lo tienen; si no, se pregunta.
export const UNIDADES_DE_COMPARAR = {
    m3: ['volumen', 1], 'metros cubicos': ['volumen', 1], 'metro cubico': ['volumen', 1], cm3: ['volumen', 1e-6],
    m2: ['area', 1], 'metros cuadrados': ['area', 1], 'metro cuadrado': ['area', 1], cm2: ['area', 1e-4],
    m: ['longitud', 1], ml: ['longitud', 1], metros: ['longitud', 1], metro: ['longitud', 1], cm: ['lineal', 0.01], mm: ['lineal', 0.001],
    pulg: ['diametro', 0.0254], pulgada: ['diametro', 0.0254], pulgadas: ['diametro', 0.0254],
    kg: ['peso', 1], kilos: ['peso', 1], kilogramos: ['peso', 1], t: ['peso', 1000], ton: ['peso', 1000], toneladas: ['peso', 1000],
};

// ORDENAR. «¿qué nivel tiene más tuberías?», «las 10 columnas de mayor volumen».
export const ORDEN = { mas: 'desc', menos: 'asc', mayor: 'desc', menor: 'asc', mayores: 'desc', menores: 'asc', maximo: 'desc', minimo: 'asc' };
export const PUENTE_DE_ORDEN = ['tiene', 'tienen', 'tenga', 'tengan', 'con', 'hay', 'que', 'es', 'son', 'el', 'la', 'los', 'las', 'de', 'del',
    'cual', 'cuales', 'esta', 'estan', 'en', 'lleva', 'llevan'];

// PORCENTAJE. «¿qué porcentaje de los elementos no tiene nivel?».
export const PORCENTAJE = ['que porcentaje', 'cual es el porcentaje', 'porcentaje', 'por ciento', 'que proporcion', 'proporcion', 'que parte', '%'];

// DÓNDE: por nivel. CATÁLOGO: qué parámetros tiene algo.
export const DONDE = ['donde estan', 'donde esta', 'donde se ubican', 'donde se ubica', 'donde se encuentran', 'donde se encuentra', 'donde hay', 'donde'];
export const CATALOGO = ['parametros', 'parametro', 'propiedades', 'propiedad', 'atributos', 'campos'];

// SEGUIR la pregunta anterior. «¿y en el segundo nivel?», «aíslalas», «solo los de arquitectura».
// Un verbo con pronombre pegado («aíslalas», «píntalos», «cuéntalas») actúa sobre lo de antes.
export const VERBOS_CON_PRONOMBRE = {
    aisla: 'aislar', aislar: 'aislar', muestra: 'aislar', mostrar: 'aislar', ensena: 'aislar', selecciona: 'seleccionar', seleccionar: 'seleccionar',
    acerca: 'acercar', acercar: 'acercar', enfoca: 'acercar', enfocar: 'acercar', encuadra: 'acercar', encuadrar: 'acercar',
    oculta: 'ocultar', ocultar: 'ocultar', esconde: 'ocultar', esconder: 'ocultar',
    pinta: 'colorear', pintar: 'colorear', colorea: 'colorear', colorear: 'colorear',
    cuenta: 'contar', contar: 'contar', suma: 'sumar', sumar: 'sumar',
};
export const DEMOSTRATIVOS = ['esos', 'esas', 'estos', 'estas', 'ellos', 'ellas', 'mismos', 'mismas', 'anteriores', 'anterior'];

// LO QUE HAY EN PANTALLA (11-dic-2026, docs/visor/93). «de lo aislado», «lo seleccionado», «lo pintado»: un filtro con los
// elementos que tiene el visor en ese momento. Exactas. Para «lo seleccionado» ver también la orden `seleccionado`.
export const REFERENCIAS = [
    ['@aislado', ['lo que esta aislado', 'lo que tengo aislado', 'los que estan aislados', 'las que estan aisladas', 'lo aislado', 'los aislados', 'las aisladas',
        'aislado', 'aislados', 'aislada', 'aisladas']],
    ['@oculto', ['lo que esta oculto', 'los que estan ocultos', 'las que estan ocultas', 'lo oculto', 'los ocultos', 'las ocultas', 'oculto', 'ocultos', 'ocultas']],
    ['@pintado', ['lo que esta pintado', 'los que estan pintados', 'las que estan pintadas', 'lo pintado', 'los pintados', 'las pintadas', 'pintado', 'pintados', 'pintadas']],
    ['@vista', ['lo que estoy viendo', 'lo que se ve', 'lo que veo', 'lo que hay en pantalla', 'lo visible', 'los visibles', 'las visibles']],
    ['@seleccion', ['lo que tengo seleccionado', 'lo que esta seleccionado', 'los que estan seleccionados', 'las que estan seleccionadas', 'lo seleccionado',
        'el seleccionado', 'la seleccionada', 'los seleccionados', 'las seleccionadas', 'el elemento seleccionado', 'la seleccion', 'mi seleccion',
        'seleccionado', 'seleccionados', 'seleccionada', 'seleccionadas']],
];
export const NOMBRE_DE_REFERENCIA = { '@aislado': 'lo aislado', '@oculto': 'lo oculto', '@pintado': 'lo pintado', '@vista': 'lo que se ve', '@seleccion': 'lo seleccionado',
    '@anterior': 'la respuesta anterior', '@estos': 'estos', '@esos': 'esos' };
// «estos» señala algo a la vista (primero lo seleccionado); «ellas», «esos», lo que se acaba de decir (primero la
// respuesta anterior). Como pronombre («de estos», «a ellas»), no delante de un nombre («estas columnas»).
export const PRONOMBRES = { '@estos': ['estos', 'estas', 'esto', 'este'], '@esos': ['ellos', 'ellas', 'esos', 'esas', 'eso'] };
// Preguntas por lo seleccionado: la orden `seleccionado` (la ficha del elemento), no un filtro.
export const PREGUNTA_POR_SELECCION = ['que tengo seleccionado', 'que esta seleccionado', 'que hay seleccionado', 'que he seleccionado', 'que seleccione',
    'tengo seleccionado', 'seleccion actual', 'selected'];
// «de este mismo tipo», «del mismo nivel», «iguales a este».
export const MISMO = ['mismo', 'misma', 'mismos', 'mismas'];
export const IGUAL_A_ESTE = ['iguales a este', 'iguales a esta', 'igual a este', 'igual a esta', 'como este', 'como el seleccionado', 'iguales al seleccionado',
    'igual al seleccionado', 'parecidos a este'];

// PREGUNTAR SOLO LEE (11-dic-2026, docs/visor/93). Pedir que se cambie el modelo no se cuenta ni se corrige («borra» salía
// «barras»): se dice que no. Formas de orden, exactas, con o sin pronombre («bórralos»); el infinitivo solo si se pide
// («borrar los muros», «quiero mover…»), no en «los que debo corregir».
export const ESCRITURA = {
    ordenes: ['borra', 'borrame', 'elimina', 'eliminame', 'suprime', 'modifica', 'modificame', 'cambia', 'cambiame', 'mueve', 'mueveme', 'desplaza', 'traslada', 'corrige',
        'corrigeme', 'renombra', 'edita', 'crea', 'creame', 'agrega', 'agregame', 'anade', 'inserta', 'asigna', 'asignale', 'rellena', 'actualiza', 'reemplaza', 'sustituye',
        'duplicame', 'rota', 'demuele', 'delete', 'remove'],
    infinitivos: ['borrar', 'eliminar', 'suprimir', 'modificar', 'cambiar', 'mover', 'desplazar', 'trasladar', 'corregir', 'renombrar', 'editar', 'crear', 'agregar',
        'anadir', 'insertar', 'asignar', 'rellenar', 'actualizar', 'reemplazar', 'sustituir', 'rotar', 'demoler'],
    antesDelInfinitivo: ['puedes', 'podrias', 'quiero', 'quisiera', 'necesito', 'favor', 'porfa', 'a', 'me', 'y'],
    // Esto no es el modelo, es la vista: «borra los colores», «cambia el color», «mueve la cámara», «borra la selección».
    deLaVista: ['color', 'colores', 'filtro', 'filtros', 'vista', 'camara', 'corte', 'cortes', 'seccion', 'seleccion', 'zoom', 'pantalla', 'planta'],
};

// COLORES para «píntalos de rojo». Hex de la paleta de Filtros cuando la tiene.
export const COLORES = [
    ['rojo', '#EF4444', ['rojo', 'roja', 'rojos', 'rojas']],
    ['naranja', '#F97316', ['naranja', 'naranjas', 'anaranjado', 'anaranjada', 'anaranjados', 'anaranjadas']],
    ['amarillo', '#EAB308', ['amarillo', 'amarilla', 'amarillos', 'amarillas']],
    ['verde', '#10B981', ['verde', 'verdes']],
    ['celeste', '#22D3EE', ['celeste', 'celestes', 'cian']],
    ['azul', '#2563EB', ['azul', 'azules']],
    ['morado', '#A855F7', ['morado', 'morada', 'morados', 'moradas', 'violeta', 'violetas', 'purpura', 'lila']],
    ['rosado', '#EC4899', ['rosado', 'rosada', 'rosados', 'rosadas', 'rosa', 'rosas', 'fucsia']],
    ['gris', '#9CA3AF', ['gris', 'grises', 'plomo']],
    ['marrón', '#92400E', ['marron', 'marrones', 'cafe', 'cafes']],
    ['negro', '#1F2937', ['negro', 'negra', 'negros', 'negras']],
    ['blanco', '#F9FAFB', ['blanco', 'blanca', 'blancos', 'blancas']],
];
// La paleta con que Filtros da un color a cada valor (lib/filterVisualDriver.js, CLOSED: se copia, no se importa).
export const PALETA_DE_FILTROS = ['#7e9bbd', '#F97316', '#10B981', '#F43F5E', '#A855F7', '#5f7fa3', '#EAB308',
    '#EF4444', '#8B5CF6', '#EC4899', '#6366F1', '#14B8A6', '#84CC16', '#F59E0B'];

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
    'aqui', 'ahi', 'alli', 'visor', 'modelo cargado', 'frente', 'proyecto', 'obra', 'hola', 'gracias', 'ok', 'vista',
    // 10-dic: palabras que frenaban frases de uso diario («aislame aquellos elementos…», «un color distinto por piso»).
    'aquellos', 'aquellas', 'aquel', 'aquella', 'distinto', 'distinta', 'distintos', 'distintas', 'diferente', 'diferentes',
    'cierto', 'cierta', 'ciertos', 'ciertas', 'ellos', 'ellas', 'mismos', 'mismas', 'cuyo', 'cuya', 'cuyos', 'cuyas',
]);
// Palabras de la gramática: si quedan sin usar NO pueden ser una categoría (no se ofrece la lista de categorías).
export const GRAMATICA = new Set(['porcentaje', 'proporcion', 'mas', 'menos', 'mayor', 'menor', 'mayores', 'menores', 'maximo', 'minimo',
    'primero', 'primeros', 'primeras', 'ultimos', 'top', 'donde', 'parametros', 'propiedades', 'valores', 'valor', 'color', 'colores',
    'entre', 'excepto', 'salvo', 'no', 'ni', 'cada', 'uno', 'una', 'cual', 'cuales', 'tengan', 'tenga', 'contengan', 'digan', 'dicen',
    'informacion', 'nada', 'algo', 'igual', 'iguales', 'grande', 'grandes', 'pequeno', 'pequenos', 'nuevo', 'nuevos', 'nuevas']);
// «hola»/«gracias» son relleno: una frase solo de relleno no da cifra («Escribe qué quieres…»), pero no se queja de ellas.

// Unidades de longitud que se escriben con un número («4 pulgadas», «110 mm»), en milímetros.
export const UNIDADES_DE_LONGITUD = { pulg: 25.4, pulgada: 25.4, pulgadas: 25.4, in: 25.4, inch: 25.4, mm: 1, cm: 10, m: 1000 };
