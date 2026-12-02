// frontend-react/src/lib/motorGrafico.js
//
// EL MOTOR GRÁFICO DEL VISOR: WebGL (el de siempre) o WebGPU (2-dic-2026) — docs/rendimiento/22 §1.5.
//
// El visor de Autodesk que cargamos (7.*, hoy 7.133) trae WebGPU, la tecnología gráfica nueva, pero apagado. Medido en
// el Chrome del dueño con Sechura (26 RVT): al girar 142 imágenes por segundo en vez de unas 100, sin tirones (el peor
// fotograma 14 ms en vez de hasta 90), primera imagen nítida en 12,2 s en vez de 14,7–16,6, y el mismo aspecto
// (aristas, sombra ambiental, colores, sección).
//
// Se elige ANTES de arrancar el motor: es la opción `renderer` de `Autodesk.Viewing.Initializer`. Si el equipo o el
// navegador no lo admiten (Firefox, Safari, gráficas sin soporte), el propio motor vuelve a WebGL solo.
//
// POR AHORA VA APAGADO PARA TODOS y se enciende por navegador, para probarlo con las herramientas de la obra antes de
// encenderlo para nadie más. La elección se recuerda en ese navegador:
//
//     ?graficos=webgpu   enciende WebGPU en este navegador
//     ?graficos=webgl    vuelve al de siempre (borra lo recordado)

export const CLAVE = 'alephia_motor_grafico';
export const POR_DEFECTO = 'webgl';
const MOTORES = ['webgl', 'webgpu'];

/** El motor que vale: 'webgl' o 'webgpu'. La dirección manda sobre lo recordado. */
export function motorGraficoPedido(busca, guardado) {
  let enLaDireccion = null;
  try { enLaDireccion = new URLSearchParams(busca || '').get('graficos'); } catch { /* dirección rara: se ignora */ }
  if (enLaDireccion !== null) {
    // Un valor que no se conoce vale como el de siempre.
    const motor = MOTORES.includes(enLaDireccion) ? enLaDireccion : POR_DEFECTO;
    try {
      if (motor === POR_DEFECTO) guardado?.removeItem(CLAVE); else guardado?.setItem(CLAVE, motor);
    } catch { /* sin almacenamiento: vale para esta carga */ }
    return motor;
  }
  try {
    const recordado = guardado?.getItem(CLAVE) || '';
    return MOTORES.includes(recordado) ? recordado : POR_DEFECTO;
  } catch { return POR_DEFECTO; }
}

/**
 * Añade a las opciones de `Autodesk.Viewing.Initializer` el motor que vale. Con el de siempre no añade nada: el motor
 * avisa de que pedir 'webgl' explícitamente está «en desuso». Devuelve el motor pedido.
 */
export function elegirMotorGrafico(opciones, busca, guardado) {
  const motor = motorGraficoPedido(busca, guardado);
  if (motor === 'webgpu') opciones.renderer = 'webgpu';
  return motor;
}

// LA ELECCIÓN SE ANOTA AL CARGAR LA PÁGINA: el motor arranca más tarde (al entrar en un proyecto) y para entonces la
// dirección puede haber cambiado.
if (typeof window !== 'undefined') {
  try { motorGraficoPedido(window.location.search, window.localStorage); } catch { /* sin dirección o sin almacenamiento */ }
}
