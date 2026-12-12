# -*- coding: utf-8 -*-
"""Preguntar por frente, compartido con el equipo (10-dic-2026, docs/visor/91 §4, migración 55).

Rutas (solo el perfil del visor; con sesión, ver politica.py):
  GET  /api/preguntar/frente?project=<frente>
       -> {servidor, vigentes: {estandar, sinonimos, aprendidas}, versiones, no_entendidas, puede_editar}
  POST /api/preguntar/frente {project, accion: 'guardar', tipo, contenido}     solo el administrador de la obra
  POST /api/preguntar/frente {project, accion: 'restaurar', tipo, version}     solo el administrador de la obra
  POST /api/preguntar/no-entendida {project, accion: 'anotar', clave, frase, dudas}   cualquiera con acceso a la obra
  POST /api/preguntar/no-entendida {project, accion: 'quitar', clave}                 solo el administrador de la obra
  GET  /api/preguntar/claude?project=<frente>        ¿puede preguntar a Claude?; al administrador, gasto y últimas
  POST /api/preguntar/claude {project, accion: 'empezar', frase, contexto}            solo el administrador de la obra
  POST /api/preguntar/claude {project, accion: 'seguir', id, resultados, ms_fichas}   solo el administrador de la obra
  POST /api/preguntar/claude {project, accion: 'corregir', id, problemas}             solo el administrador de la obra
  POST /api/preguntar/claude {project, accion: 'ajustes', ajustes}                    solo el administrador de la obra
       (Claude: docs/visor/92, migración 56, preguntar_claude.py)

La obra se comprueba con `guardia_de_obra` en todas (el frente es el `scope_id` del inventario, como los conjuntos de
modelos de la 54). Sin la migración 55: GET responde `servidor: false` y escribir, 503 MIGRATION_MISSING.
"""
import traceback

from flask import Blueprint, g, jsonify, request

import preguntar_claude as pc
import preguntar_del_frente as pf
from db import get_db_connection
from perimetro_de_obra import guardia_de_obra

preguntar_bp = Blueprint('preguntar', __name__)

LIMITE_CUERPO = pf.MAX_BYTES + 64 * 1024


def _usuario_id():
    try:
        return int((getattr(g, 'current_user', None) or {}).get('id'))
    except (TypeError, ValueError):
        return None


def _es_admin(frente):
    from perimetro_de_obra import _es_admin_de_esta_obra
    return bool(_es_admin_de_esta_obra(getattr(g, 'current_user', None) or {}, frente))


def _error(mensaje, estado, codigo):
    return jsonify({'success': False, 'error': mensaje, 'code': codigo}), estado


def _frente_y_datos():
    """(frente, datos, None) o (None, None, respuesta)."""
    if request.method == 'GET':
        datos = {}
        frente = request.args.get('project')
    else:
        if request.content_length is not None and request.content_length > LIMITE_CUERPO:
            return None, None, _error('Es demasiado grande para guardarlo.', 413, 'DEMASIADO_GRANDE')
        datos = request.get_json(silent=True)
        if not isinstance(datos, dict):
            return None, None, _error('Cuerpo JSON requerido.', 400, 'CUERPO_INVALIDO')
        frente = datos.get('project')
    if not isinstance(frente, str) or not frente.strip() or len(frente) > 200:
        return None, None, _error('Falta el frente.', 400, 'SIN_FRENTE')
    return frente.strip(), datos, None


@preguntar_bp.route('/api/preguntar/frente', methods=['GET', 'POST'])
def preguntar_del_frente():
    frente, datos, negativa = _frente_y_datos()
    if negativa:
        return negativa
    negativa = guardia_de_obra(frente, 'leer o cambiar el estándar y las frases de Preguntar del frente')
    if negativa:
        return negativa
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            if request.method == 'GET':
                return jsonify({'success': True, **pf.leer(cur, frente), 'puede_editar': _es_admin(frente)}), 200
            if not _es_admin(frente):
                return _error('Solo el administrador de la obra cambia el estándar, los sinónimos y las frases '
                              'aprendidas del frente: lo ve todo el equipo.', 403, 'SOLO_ADMIN')
            accion = datos.get('accion')
            if accion == 'guardar':
                r = pf.guardar(cur, frente, datos.get('tipo'), datos.get('contenido'), _usuario_id())
            elif accion == 'restaurar':
                r = pf.restaurar(cur, frente, datos.get('tipo'), datos.get('version'), _usuario_id())
            else:
                return _error('Acción no válida.', 400, 'ACCION_INVALIDA')
            conn.commit()
            return jsonify({'success': True, **r}), 200
    except pf.Negativa as e:
        return _error(e.mensaje, e.estado, e.codigo)
    except (TypeError, ValueError):
        return _error('Petición no válida.', 400, 'PETICION_INVALIDA')
    except Exception:
        traceback.print_exc()
        return _error('No se pudo leer o guardar lo de Preguntar del frente.', 500, 'ERROR')


@preguntar_bp.route('/api/preguntar/no-entendida', methods=['POST'])
def preguntar_no_entendida():
    frente, datos, negativa = _frente_y_datos()
    if negativa:
        return negativa
    negativa = guardia_de_obra(frente, 'anotar o quitar una frase no entendida del frente')
    if negativa:
        return negativa
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            accion = datos.get('accion')
            if accion == 'anotar':
                pf.anotar_no_entendida(cur, frente, datos.get('clave'), datos.get('frase'), datos.get('dudas'),
                                       _usuario_id())
            elif accion == 'quitar':
                if not _es_admin(frente):
                    return _error('Solo el administrador de la obra quita frases de la lista.', 403, 'SOLO_ADMIN')
                pf.quitar_no_entendida(cur, frente, datos.get('clave'))
            else:
                return _error('Acción no válida.', 400, 'ACCION_INVALIDA')
            conn.commit()
            return jsonify({'success': True}), 200
    except pf.Negativa as e:
        return _error(e.mensaje, e.estado, e.codigo)
    except Exception:
        traceback.print_exc()
        return _error('No se pudo anotar o quitar la frase.', 500, 'ERROR')


@preguntar_bp.route('/api/preguntar/claude', methods=['GET', 'POST'])
def preguntar_con_claude():
    """Preguntar con Claude (docs/visor/92). Las fichas las ejecuta el navegador; aquí la clave, los topes y el registro."""
    frente, datos, negativa = _frente_y_datos()
    if negativa:
        return negativa
    negativa = guardia_de_obra(frente, 'preguntar a Claude sobre los modelos del frente')
    if negativa:
        return negativa
    es_admin = _es_admin(frente)
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            migrada = pc.tablas_existen(cur)
            almacen = pc.AlmacenSQL(cur, conn)
            if request.method == 'GET':
                return jsonify({'success': True, **pc.estado(almacen, frente, es_admin, migrada=migrada)}), 200
            if not es_admin:
                return _error('Por ahora Claude solo lo usa el administrador de la obra.', 403, 'SOLO_ADMIN')
            if not migrada:
                return _error('Claude está apagado: falta la migración 56 en la base.', 503, 'MIGRATION_MISSING')
            accion = datos.get('accion')
            if accion == 'ajustes':
                almacen.guardar_ajustes(frente, pc.validar_ajustes(datos.get('ajustes')), _usuario_id())
                conn.commit()
                return jsonify({'success': True, **pc.estado(almacen, frente, True, migrada=True)}), 200
            if accion not in ('empezar', 'seguir', 'corregir'):
                return _error('Acción no válida.', 400, 'ACCION_INVALIDA')
            apagado = pc.motivo_de_apagado()
            if apagado:
                return _error(apagado, 409, 'APAGADO')
            cliente = pc.crear_cliente()
            if accion == 'empezar':
                r = pc.empezar(almacen, frente, _usuario_id(), datos.get('frase'), datos.get('contexto'), cliente)
            elif accion == 'corregir':
                r = pc.corregir(almacen, frente, _usuario_id(), datos.get('id'), datos.get('problemas'), cliente)
            else:
                r = pc.seguir(almacen, frente, _usuario_id(), datos.get('id'), datos.get('resultados'),
                              datos.get('ms_fichas'), cliente)
            conn.commit()
            return jsonify({'success': True, **r}), 200
    except pc.Negativa as e:
        return _error(e.mensaje, e.estado, e.codigo)
    except Exception:
        traceback.print_exc()
        return _error('No se pudo preguntar a Claude.', 500, 'ERROR')
