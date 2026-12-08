// PREGUNTAR · sinónimos (8-dic-2026, docs/visor/86 §6). Cada grupo son formas de decir lo mismo: las categorías de
// Revit en inglés (como llegan de un Revit en inglés), en castellano (Revit en español) y como se dicen en obra.
// Si un valor del modelo coincide con cualquier forma de un grupo, cualquier otra forma del grupo lo encuentra.
// Se escriben normalizadas (minúsculas, sin tildes). Ampliar aquí, nunca adivinar en el código.

export const GRUPOS_DE_CATEGORIAS = [
    ['doors', 'door', 'puertas', 'puerta'],
    ['windows', 'ventanas', 'ventana'],
    ['walls', 'wall', 'muros', 'muro', 'paredes', 'pared', 'tabiques', 'tabique'],
    ['curtain panels', 'paneles de muro cortina', 'muro cortina', 'muros cortina'],
    ['floors', 'floor', 'suelos', 'suelo', 'losas', 'losa', 'pisos', 'piso', 'forjados', 'forjado', 'entrepisos'],
    ['ceilings', 'techos', 'cielos rasos', 'cielo raso', 'falso techo', 'falsos techos'],
    ['roofs', 'cubiertas', 'cubierta', 'techos', 'techo'],
    ['columns', 'pilares', 'pilar', 'columnas', 'columna'],
    ['structural columns', 'pilares estructurales', 'columnas estructurales', 'columnas', 'columna', 'pilares', 'pilar'],
    ['structural framing', 'armazon estructural', 'vigas', 'viga', 'estructura de vigas'],
    ['structural foundations', 'cimentacion estructural', 'cimentaciones', 'cimentacion', 'zapatas', 'zapata', 'cimientos'],
    ['structural rebar', 'armadura estructural', 'armaduras', 'acero', 'barras', 'fierro', 'refuerzo'],
    ['stairs', 'escaleras', 'escalera'],
    ['railings', 'barandillas', 'barandilla', 'barandas', 'baranda'],
    ['ramps', 'rampas', 'rampa'],
    ['pipes', 'pipe', 'tuberias', 'tuberia', 'tubos', 'tubo', 'canerias', 'caneria'],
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
    ['mechanical equipment', 'equipos mecanicos', 'equipo mecanico', 'equipos'],
    ['plumbing fixtures', 'aparatos sanitarios', 'aparato sanitario', 'sanitarios', 'inodoros', 'lavatorios'],
    ['sprinklers', 'rociadores', 'rociador', 'sprinklers'],
    ['furniture', 'mobiliario', 'muebles', 'mueble'],
    ['generic models', 'modelos genericos', 'modelo generico', 'genericos'],
    ['specialty equipment', 'equipos especializados', 'equipo especializado'],
    ['rooms', 'habitaciones', 'habitacion', 'ambientes', 'ambiente', 'espacios'],
    ['topography', 'topografia', 'terreno'],
    ['mass', 'masa', 'masas'],
    ['parking', 'aparcamiento', 'estacionamiento', 'estacionamientos'],
];

// Palabras que, seguidas de un número o de un nombre, señalan un nivel. «piso 3» es el nivel, «pisos» solos son losas.
export const PALABRAS_DE_NIVEL = ['nivel', 'niveles', 'level', 'levels', 'planta', 'piso', 'n', 'nv', 'lvl', 'sotano', 'azotea'];

// Disciplinas de los modelos (códigos ISO 19650 de los nombres, docs/visor/84) y cómo se dicen.
export const GRUPOS_DE_DISCIPLINAS = [
    ['ar', 'arquitectura', 'arquitectonico', 'arqui'],
    ['st', 'estructuras', 'estructura', 'estructural', 'estructurales'],
    ['me', 'mecanicas', 'mecanico', 'mecanica', 'hvac', 'climatizacion'],
    ['ee', 'electricas', 'electrico', 'electrica', 'electricidad'],
    ['pl', 'sanitarias', 'sanitario', 'instalaciones sanitarias', 'plomeria', 'agua', 'desague'],
    ['fs', 'contra incendios', 'incendios', 'aci'],
    ['tp', 'topografia'],
    ['ls', 'paisajismo'],
    ['vt', 'transporte vertical', 'ascensores', 'ascensor'],
    ['it', 'comunicaciones', 'datos', 'telecomunicaciones'],
    ['mg', 'gases medicinales', 'gases'],
];

// Verbos y frases de cada orden. La primera que aparezca manda; si no hay ninguna, se cuenta y se aísla.
export const ORDENES = [
    { accion: 'mostrarTodo', frases: ['muestra todo', 'mostrar todo', 'muestrame todo', 'ver todo', 'todo el modelo', 'quita los filtros',
        'quitar filtros', 'limpia los filtros', 'limpiar filtros', 'reinicia', 'reset', 'restablece', 'show all'] },
    { accion: 'seleccionado', frases: ['que tengo seleccionado', 'tengo seleccionado', 'lo seleccionado', 'seleccion actual', 'la seleccion',
        'seleccionado', 'selected'] },
    { accion: 'planta', frases: ['vista en planta', 'en planta', 'vista de planta', 'vista superior', 'desde arriba', 'top view'] },
    { accion: 'colorear', frases: ['colorea', 'colorear', 'pinta', 'pintar', 'color por', 'colores por', 'colorealo', 'pintalo'] },
    { accion: 'sumar', frases: ['suma', 'sumar', 'sumame', 'total de', 'metrado', 'metrar', 'cuanto mide', 'cuantos metros', 'longitud total',
        'area total', 'volumen total'] },
    { accion: 'ocultar', frases: ['oculta', 'ocultar', 'esconde', 'esconder', 'quita', 'hide'] },
    { accion: 'aislar', frases: ['aisla', 'aislar', 'aislame', 'muestra solo', 'muestrame solo', 'solo', 'ver solo', 'muestra', 'muestrame',
        'ensena', 'isolate', 'show'] },
    { accion: 'contar', frases: ['cuantos', 'cuantas', 'cuanto', 'cuanta', 'cantidad de', 'numero de', 'cuenta', 'contar', 'count', 'how many',
        'por nivel', 'por modelo', 'por categoria'] },
];
