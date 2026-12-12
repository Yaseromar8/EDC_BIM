"""Preguntar con Claude (11-dic-2026, docs/visor/92, migración 56). SIN red y SIN gastar: un cliente de Anthropic FALSO
que devuelve respuestas grabadas (texto, tool_use, refusal, max_tokens, errores) y un almacén en memoria.

Lo que no puede pasar:
  * que la clave salga en una respuesta, o que Claude se use sin clave, apagado, sin la migración o sin ser admin;
  * que se pase un tope (vueltas, tiempo, US$ por pregunta, US$ y preguntas por día) o que se llame a la API ya pasado;
  * que la conversación se reenvíe editada (la API la rechaza): cada vuelta lleva la anterior TAL CUAL;
  * que unos resultados que no son de las fichas pedidas lleguen a Claude;
  * que una negativa de Claude (refusal), un corte o un error no se digan, o no se anoten con su costo y su tiempo.
"""
import contextlib
import copy
from datetime import datetime, timedelta, timezone

import pytest
from flask import Flask, g

import preguntar_claude as pc

AHORA = datetime(2026, 12, 11, 15, 0, tzinfo=timezone.utc)
CONTEXTO = {
    'vocabulario': 'FRENTE · 284089 elementos\nCATEGORÍAS (2): Doors [774] | Walls [53148]',
    'herramientas': [
        {'name': 'consultar_modelo', 'description': 'Consulta el modelo.', 'input_schema': {'type': 'object', 'properties': {'pasos': {'type': 'array'}}}},
        {'name': 'buscar_columnas', 'description': 'Busca columnas.', 'input_schema': {'type': 'object', 'properties': {'texto': {'type': 'string'}}}},
    ],
}
USO = {'input_tokens': 900, 'cache_read_input_tokens': 3000, 'cache_creation_input_tokens': 0, 'output_tokens': 600}
PENSADO = {'type': 'thinking', 'thinking': '', 'signature': 'firma-opaca-123'}


def texto(t, stop='end_turn', uso=USO):
    return {'content': [PENSADO, {'type': 'text', 'text': t}], 'stop_reason': stop, 'usage': dict(uso)}


def pide(*ids, uso=USO):
    return {'content': [PENSADO, *({'type': 'tool_use', 'id': i, 'name': 'consultar_modelo',
                                    'input': {'pasos': [{'nombre': 'p', 'ficha': {'accion': 'contar'}}]}} for i in ids)],
            'stop_reason': 'tool_use', 'usage': dict(uso)}


class Cliente:
    """Como anthropic.Anthropic: client.messages.create(**params). Guarda una copia de cada petición."""
    def __init__(self, *respuestas):
        self.respuestas = list(respuestas)
        self.peticiones = []
        self.messages = self

    def create(self, **params):
        self.peticiones.append(copy.deepcopy(params))
        r = self.respuestas.pop(0)
        if isinstance(r, Exception):
            raise r
        return copy.deepcopy(r)


class Almacen:
    def __init__(self, **ajustes):
        self.a = {**pc.DEFECTOS, 'encendido': True, **ajustes}
        self.filas = {}
        self.hoy = {'usd': 0.0, 'preguntas': 0}
        self.confirmados = 0
        self.reloj = lambda: AHORA

    def ajustes(self, frente):
        return dict(self.a)

    def gasto_hoy(self, frente):
        return {'usd': self.hoy['usd'] + sum(f['costo_usd'] for f in self.filas.values()), 'preguntas': self.hoy['preguntas'] + len(self.filas)}

    def crear(self, frente, usuario_id, frase, modelo, effort, contexto, conversacion):
        i = len(self.filas) + 1
        self.filas[i] = {'id': i, 'scope_id': frente, 'usuario_id': usuario_id, 'frase': frase, 'creada': self.reloj(), 'estado': 'en_curso',
                         'motivo': None, 'modelo': modelo, 'effort': effort, 'vueltas': 0, 'tokens_entrada': 0, 'tokens_cache_leida': 0,
                         'tokens_cache_escrita': 0, 'tokens_salida': 0, 'costo_usd': 0.0, 'ms_claude': 0, 'ms_fichas': 0,
                         'stop_reason': None, 'respuesta': None, 'llamadas': [], 'fichas': [], 'contexto': contexto, 'conversacion': conversacion}
        return copy.deepcopy(self.filas[i])

    def confirmar(self):
        self.confirmados += 1

    def cargar(self, frente, id_pregunta, usuario_id):
        f = self.filas.get(id_pregunta)
        return copy.deepcopy(f) if f and f['scope_id'] == frente and f['usuario_id'] == usuario_id else None

    def guardar(self, fila):
        self.filas[fila['id']] = copy.deepcopy(fila)


def empezar(almacen, cliente, frase='qué tipos de puertas hay', ahora=AHORA):
    return pc.empezar(almacen, 'CS_SECHURA', 7, frase, copy.deepcopy(CONTEXTO), cliente, ahora=ahora)


def seguir(almacen, cliente, id_, resultados, ahora=AHORA + timedelta(seconds=5)):
    return pc.seguir(almacen, 'CS_SECHURA', 7, id_, resultados, 120, cliente, ahora=ahora)


def res(*ids, contenido='{"pasos":[{"nombre":"p","ok":true,"cifra":"774 elementos."}]}'):
    return [{'tool_use_id': i, 'contenido': contenido} for i in ids]


# ── Disponible, costo, parámetros ───────────────────────────────────────────────────────────────────────────────────

def test_sin_clave_o_apagado_por_entorno_no_hay_claude_y_la_clave_nunca_se_dice():
    assert 'falta la clave' in pc.motivo_de_apagado({})
    assert 'PREGUNTAR_CLAUDE=apagado' in pc.motivo_de_apagado({'ANTHROPIC_API_KEY': 'sk-ant-secreta', 'PREGUNTAR_CLAUDE': 'Apagado'})
    assert pc.motivo_de_apagado({'ANTHROPIC_API_KEY': 'sk-ant-secreta'}) is None
    assert 'sk-ant' not in str(pc.motivo_de_apagado({'ANTHROPIC_API_KEY': 'sk-ant-secreta', 'PREGUNTAR_CLAUDE': 'apagado'}))


def test_el_costo_es_el_de_opus_5_5_por_millon():
    u = {'entrada': 1_000_000, 'salida': 1_000_000, 'cache_escrita': 1_000_000, 'cache_leida': 1_000_000}
    assert pc.costo(u) == pytest.approx(4 + 20 + 5 + 0.2)
    assert pc.costo(pc._uso(USO)) == pytest.approx((900 * 4 + 3000 * 0.2 + 600 * 20) / 1e6)


def test_los_parametros_son_los_acordados():
    a, c = Almacen(effort='low'), Cliente(texto('774 puertas [p].'))
    empezar(a, c)
    p = c.peticiones[0]
    assert p['model'] == 'claude-opus-5-5' and p['max_tokens'] == pc.MAX_TOKENS
    assert p['output_config'] == {'effort': 'low'}
    assert 'thinking' not in p and 'tool_choice' not in p, 'Opus 5.5: razonamiento siempre; tool_choice solo auto'
    assert [t['name'] for t in p['tools']] == ['consultar_modelo', 'buscar_columnas']
    assert p['system'][0]['text'] == pc.REGLAS and 'cache_control' not in p['system'][0]
    assert p['system'][1]['cache_control'] == {'type': 'ephemeral'} and CONTEXTO['vocabulario'] in p['system'][1]['text']
    assert p['messages'] == [{'role': 'user', 'content': 'qué tipos de puertas hay'}]
    assert a.confirmados == 1, 'la pregunta queda anotada antes de llamar'


# ── Una pregunta entera ─────────────────────────────────────────────────────────────────────────────────────────────

def test_respuesta_directa_queda_registrada_y_no_devuelve_el_razonamiento():
    a, c = Almacen(), Cliente(texto('774 puertas [p].'))
    r = empezar(a, c)
    assert r['estado'] == 'respondida' and r['texto'] == '774 puertas [p].' and r['pedidos'] == []
    assert r['costo_usd'] == pytest.approx(pc.costo(pc._uso(USO)), abs=1e-4) and r['tokens']['cache_leida'] == 3000
    assert 'conversacion' not in r and 'firma-opaca' not in str(r)
    f = a.filas[r['id']]
    assert f['llamadas'][0]['stop_reason'] == 'end_turn' and f['vueltas'] == 1 and f['tokens_salida'] == 600


def test_fichas_pedidas_y_la_conversacion_se_reenvia_sin_editar():
    a, c = Almacen(), Cliente(pide('t1', 't2'), texto('Hay 774 puertas [p].'))
    r = empezar(a, c)
    assert r['estado'] == 'en_curso' and [p['id'] for p in r['pedidos']] == ['t1', 't2'] and r['pedidos'][0]['nombre'] == 'consultar_modelo'
    r2 = seguir(a, c, r['id'], res('t2', 't1'))
    assert r2['estado'] == 'respondida' and r2['texto'] == 'Hay 774 puertas [p].'
    m1, m2 = c.peticiones[0]['messages'], c.peticiones[1]['messages']
    assert m2[:len(m1)] == m1, 'lo anterior va TAL CUAL'
    assert m2[1] == {'role': 'assistant', 'content': pide('t1', 't2')['content']}, 'con el razonamiento y su firma'
    assert [b['tool_use_id'] for b in m2[2]['content']] == ['t1', 't2'], 'en el orden en que Claude las pidió'
    assert a.filas[r['id']]['ms_fichas'] == 120 and len(a.filas[r['id']]['fichas']) == 2
    with pytest.raises(pc.Negativa) as e:
        seguir(a, c, r['id'], res('t1', 't2'))
    assert e.value.codigo == 'TERMINADA'


@pytest.mark.parametrize('resultados', [res('t1'), res('t1', 't2', 't3'), res('t1', 'otra'), [{'tool_use_id': 't1'}, {'tool_use_id': 't2', 'contenido': 'x'}],
                                        res('t1', 't2', contenido='x' * (pc.MAX_RESULTADO + 1)), 'no es lista'])
def test_resultados_que_no_son_de_las_fichas_pedidas_no_llegan_a_claude(resultados):
    a, c = Almacen(), Cliente(pide('t1', 't2'))
    r = empezar(a, c)
    with pytest.raises(pc.Negativa) as e:
        seguir(a, c, r['id'], resultados)
    assert e.value.codigo == 'RESULTADOS_INVALIDOS' and len(c.peticiones) == 1


def test_otra_persona_u_otro_frente_no_siguen_la_pregunta():
    a, c = Almacen(), Cliente(pide('t1'))
    r = empezar(a, c)
    with pytest.raises(pc.Negativa) as e:
        pc.seguir(a, 'CS_SECHURA', 8, r['id'], res('t1'), 0, c, ahora=AHORA)
    assert e.value.codigo == 'NO_EXISTE'
    with pytest.raises(pc.Negativa):
        pc.seguir(a, 'OTRO', 7, r['id'], res('t1'), 0, c, ahora=AHORA)


def test_tras_la_cuarta_consulta_se_le_pide_responder_y_una_quinta_se_corta():
    a = Almacen()
    c = Cliente(pide('a'), pide('b'), pide('c'), pide('d'), pide('e'))
    r = empezar(a, c)
    for i, t in enumerate(['a', 'b', 'c']):
        r = seguir(a, c, r['id'], res(t))
        assert r['estado'] == 'en_curso' and r['consultas'] == i + 2
    assert not any(b.get('text') == pc.AVISO_ULTIMA for m in c.peticiones[-1]['messages'] for b in (m['content'] if isinstance(m['content'], list) else []))
    r = seguir(a, c, r['id'], res('d'))
    ultimo = c.peticiones[-1]['messages'][-1]['content']
    assert ultimo[-1] == {'type': 'text', 'text': pc.AVISO_ULTIMA}, 'tras la 4.ª, el aviso va con los resultados'
    assert r['estado'] == 'cortada' and r['motivo'] == 'vueltas' and r['pedidos'] == [] and 'más de 4 consultas' in r['texto']


def test_refusal_se_dice_y_se_anota():
    a = Almacen()
    r = empezar(a, Cliente({'content': [], 'stop_reason': 'refusal', 'stop_details': {'category': 'cyber'}, 'usage': USO}))
    assert r['estado'] == 'rechazada' and r['motivo'] == 'cyber' and 'Claude no responde a esta pregunta (motivo: cyber)' in r['texto']
    assert a.filas[r['id']]['costo_usd'] > 0


def test_max_tokens_corta_con_lo_que_llego_a_escribir():
    r = empezar(Almacen(), Cliente(texto('Van 774 puer', stop='max_tokens')))
    assert r['estado'] == 'cortada' and r['motivo'] == 'max_tokens' and r['texto'].startswith('Van 774 puer') and 'tope de longitud' in r['texto']


def test_un_error_de_la_api_se_dice_y_se_anota_sin_reintentar():
    class APIStatusError(Exception):
        status_code = 529
    a = Almacen()
    r = empezar(a, Cliente(APIStatusError('overloaded')))
    assert r['estado'] == 'error' and 'APIStatusError, 529' in r['texto'] and a.filas[r['id']]['estado'] == 'error'

    class APITimeoutError(Exception):
        pass
    r = empezar(Almacen(), Cliente(APITimeoutError('lento')))
    assert r['estado'] == 'cortada' and r['motivo'] == 'tiempo'


# ── Topes ───────────────────────────────────────────────────────────────────────────────────────────────────────────

def test_apagado_en_el_frente_no_llama():
    c = Cliente()
    with pytest.raises(pc.Negativa) as e:
        empezar(Almacen(encendido=False), c)
    assert e.value.codigo == 'APAGADO' and c.peticiones == []


def test_tope_del_dia_en_dinero_y_en_preguntas():
    a = Almacen(); a.hoy = {'usd': 5.0, 'preguntas': 3}
    with pytest.raises(pc.Negativa) as e:
        empezar(a, Cliente())
    assert e.value.codigo == 'TOPE_DIA' and e.value.estado == 429 and '5.00 US$' in e.value.mensaje
    a = Almacen(tope_preguntas_dia=2); a.hoy = {'usd': 0.0, 'preguntas': 2}
    with pytest.raises(pc.Negativa) as e:
        empezar(a, Cliente())
    assert e.value.codigo == 'TOPE_DIA' and '2 preguntas' in e.value.mensaje


def test_si_la_siguiente_llamada_puede_pasar_el_tope_del_dia_se_corta_antes():
    a = Almacen(); a.hoy = {'usd': 4.95, 'preguntas': 0}
    c = Cliente()
    r = empezar(a, c)
    assert r['estado'] == 'cortada' and r['motivo'] == 'tope_dia' and c.peticiones == []


def test_el_tope_por_pregunta_se_comprueba_antes_de_llamar():
    caro = {'input_tokens': 20000, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 0, 'output_tokens': 8000}
    a, c = Almacen(tope_pregunta_usd=0.30), Cliente(pide('a', uso=caro), texto('no debería llegar'))
    r = empezar(a, c)
    assert r['estado'] == 'en_curso' and r['costo_usd'] == pytest.approx(0.24, abs=1e-3)
    r = seguir(a, c, r['id'], res('a'))
    assert r['estado'] == 'cortada' and r['motivo'] == 'tope_pregunta' and len(c.peticiones) == 1 and '0.30 US$' in r['texto']


def test_pasado_el_tiempo_no_se_llama():
    a, c = Almacen(), Cliente(pide('a'))
    r = empezar(a, c)
    r = seguir(a, c, r['id'], res('a'), ahora=AHORA + timedelta(seconds=pc.TOPE_S))
    assert r['estado'] == 'cortada' and r['motivo'] == 'tiempo' and len(c.peticiones) == 1


def test_el_tiempo_que_queda_es_el_timeout_de_la_llamada():
    a, c = Almacen(), Cliente(pide('a'), texto('ok'))
    r = empezar(a, c)
    seguir(a, c, r['id'], res('a'), ahora=AHORA + timedelta(seconds=40))
    assert c.peticiones[0]['timeout'] == pc.TOPE_S and c.peticiones[1]['timeout'] == pytest.approx(20)


# ── Validación ──────────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('contexto', [
    None, {'vocabulario': '', 'herramientas': CONTEXTO['herramientas']},
    {'vocabulario': 'x' * (pc.MAX_VOCABULARIO + 1), 'herramientas': CONTEXTO['herramientas']},
    {'vocabulario': 'x', 'herramientas': CONTEXTO['herramientas'][:1]},
    {'vocabulario': 'x', 'herramientas': list(reversed(CONTEXTO['herramientas']))},
    {'vocabulario': 'x', 'herramientas': [{**CONTEXTO['herramientas'][0], 'name': 'borrar_modelo'}, CONTEXTO['herramientas'][1]]},
])
def test_contexto_que_no_es_el_de_preguntar_no_llega_a_claude(contexto):
    c = Cliente()
    with pytest.raises(pc.Negativa) as e:
        pc.empezar(Almacen(), 'CS_SECHURA', 7, 'hola', contexto, c, ahora=AHORA)
    assert e.value.codigo == 'CONTEXTO_INVALIDO' and c.peticiones == []


def test_las_herramientas_se_limpian_a_nombre_descripcion_y_esquema():
    hs = [{**h, 'cache_control': {'type': 'ephemeral'}, 'otro': 1} for h in CONTEXTO['herramientas']]
    limpio = pc.validar_contexto({'vocabulario': 'x', 'herramientas': hs})
    assert all(set(h) == {'name', 'description', 'input_schema'} for h in limpio['herramientas'])


@pytest.mark.parametrize('cambios', [{'encendido': 'si'}, {'effort': 'max'}, {'tope_pregunta_usd': 9}, {'tope_dia_usd': 0},
                                     {'tope_preguntas_dia': 0}, {'tope_preguntas_dia': True}, {'modelo': 'otro'}, []])
def test_ajustes_fuera_de_rango_se_rechazan(cambios):
    with pytest.raises(pc.Negativa):
        pc.validar_ajustes(cambios)


def test_ajustes_validos():
    assert pc.validar_ajustes({'encendido': True, 'effort': 'low', 'tope_pregunta_usd': 0.5, 'tope_dia_usd': 5, 'tope_preguntas_dia': 100}) == {
        'encendido': True, 'effort': 'low', 'tope_pregunta_usd': 0.5, 'tope_dia_usd': 5.0, 'tope_preguntas_dia': 100}


@pytest.mark.parametrize('frase', ['', '   ', None, 'x' * (pc.MAX_FRASE + 1)])
def test_frase_vacia_o_larga(frase):
    with pytest.raises(pc.Negativa):
        pc.validar_frase(frase)


# ── Ojos y memoria: lo que hay en pantalla y la conversación van en el mensaje, no en lo que se guarda en caché (docs/visor/93) ──

SITUACION = 'PANTALLA (leída del visor ahora)\n- SELECCIÓN (@seleccion): 1 elemento\n- AISLADO (@aislado): 286'


def test_la_situacion_va_en_el_mensaje_y_no_rompe_la_cache():
    a, c = Almacen(), Cliente(texto('286 columnas [p].'), texto('774 puertas [p].'))
    pc.empezar(a, 'CS_SECHURA', 7, '¿qué estoy viendo?', {**CONTEXTO, 'situacion': SITUACION}, c, ahora=AHORA)
    empezar(a, c)
    con, sin = c.peticiones
    m = con['messages'][0]['content']
    assert SITUACION in m and m.rstrip().endswith('¿qué estoy viendo?'), 'la pregunta, al final'
    assert con['system'] == sin['system'] and con['tools'] == sin['tools'], 'el prefijo en caché es el mismo'


@pytest.mark.parametrize('situacion', [7, ['x'], {'seleccion': 1}, 'x' * (pc.MAX_SITUACION + 1)])
def test_una_situacion_que_no_vale_no_llega_a_claude(situacion):
    a, c = Almacen(), Cliente()
    with pytest.raises(pc.Negativa):
        pc.empezar(a, 'CS_SECHURA', 7, 'qué veo', {**CONTEXTO, 'situacion': situacion}, c, ahora=AHORA)
    assert c.peticiones == [] and a.filas == {}


# ── Comprobación: lo que el visor no pudo respaldar vuelve a Claude UNA vez, dentro de los mismos topes ──────────────

PROBLEMA = '«ningún nivel mal escrito»: la ficha [niveles] dio 2.'


def corregir(a, c, id_, problemas=(PROBLEMA,), usuario=7, ahora=AHORA + timedelta(seconds=9)):
    return pc.corregir(a, 'CS_SECHURA', usuario, id_, list(problemas), c, ahora=ahora)


def test_corregir_devuelve_los_problemas_y_vale_la_respuesta_nueva():
    a, c = Almacen(), Cliente(texto('Ningún nivel mal escrito.'), texto('Hay 2 niveles mal escritos [niveles].'))
    r = corregir(a, c, empezar(a, c)['id'])
    assert r['estado'] == 'respondida' and r['texto'] == 'Hay 2 niveles mal escritos [niveles].'
    m = c.peticiones[1]['messages']
    assert m[:1] == c.peticiones[0]['messages'] and m[1]['role'] == 'assistant' and PROBLEMA in m[2]['content']
    assert r['costo_usd'] == pytest.approx(2 * pc.costo(pc._uso(USO)), abs=2e-4), 'el costo de la corrección también cuenta'


def test_solo_se_corrige_una_vez_y_solo_su_dueno():
    a, c = Almacen(), Cliente(texto('mal'), texto('sigue mal'))
    i = empezar(a, c)['id']
    with pytest.raises(pc.Negativa) as e:
        corregir(a, c, i, usuario=8)
    assert e.value.estado == 404
    corregir(a, c, i)
    with pytest.raises(pc.Negativa) as e:
        corregir(a, c, i)
    assert e.value.codigo == 'NO_CORREGIBLE' and e.value.estado == 409 and len(c.peticiones) == 2


def test_al_corregir_puede_pedir_otra_ficha():
    a, c = Almacen(), Cliente(texto('mal'), pide('t9'), texto('Hay 2 [p].'))
    i = empezar(a, c)['id']
    assert [p['id'] for p in corregir(a, c, i)['pedidos']] == ['t9']
    assert seguir(a, c, i, res('t9'))['texto'] == 'Hay 2 [p].'


@pytest.mark.parametrize('fallo', [RuntimeError('sin red'), texto('', stop='refusal'), texto('a medias', stop='max_tokens')])
def test_si_la_correccion_falla_queda_la_respuesta_que_ya_habia(fallo):
    a, c = Almacen(), Cliente(texto('Ningún nivel mal escrito.'), fallo)
    r = corregir(a, c, empezar(a, c)['id'])
    assert r['estado'] == 'respondida' and r['motivo'] == 'sin_corregir' and r['texto'] == 'Ningún nivel mal escrito.'


def test_corregir_no_pasa_los_topes():
    a, c = Almacen(), Cliente(texto('mal'))
    i = empezar(a, c)['id']
    r = corregir(a, c, i, ahora=AHORA + timedelta(seconds=pc.TOPE_S + 1))
    assert r['motivo'] == 'sin_corregir' and r['texto'] == 'mal' and len(c.peticiones) == 1, 'pasado el tiempo no se llama'


@pytest.mark.parametrize('problemas', [[], 'texto', [''], [7], ['x' * 601], ['x'] * (pc.MAX_PROBLEMAS + 1)])
def test_problemas_que_no_valen_no_llegan_a_claude(problemas):
    a, c = Almacen(), Cliente(texto('mal'))
    i = empezar(a, c)['id']
    with pytest.raises(pc.Negativa) as e:
        pc.corregir(a, 'CS_SECHURA', 7, i, problemas, c, ahora=AHORA)
    assert e.value.codigo == 'PROBLEMAS_INVALIDOS' and len(c.peticiones) == 1


def test_una_pregunta_en_curso_no_se_corrige():
    a, c = Almacen(), Cliente(pide('t1'))
    with pytest.raises(pc.Negativa) as e:
        corregir(a, c, empezar(a, c)['id'])
    assert e.value.codigo == 'NO_CORREGIBLE'


# ── La ruta ─────────────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.fixture
def ruta(monkeypatch):
    import perimetro_de_obra
    import routes.preguntar as rp
    estado = {'admin': False, 'migrada': True, 'commits': 0, 'cliente': Cliente(texto('774 puertas [p].')), 'almacen': Almacen()}

    class Conn:
        def cursor(self):
            return object()

        def commit(self):
            estado['commits'] += 1

    @contextlib.contextmanager
    def conexion():
        yield Conn()

    class AlmacenRuta(Almacen):
        def __new__(cls, cur, conn=None):
            return estado['almacen']

    monkeypatch.setattr(rp, 'get_db_connection', conexion)
    monkeypatch.setattr(rp, 'guardia_de_obra', lambda obra, accion: None)
    monkeypatch.setattr(perimetro_de_obra, '_es_admin_de_esta_obra', lambda u, o: estado['admin'])
    monkeypatch.setattr(pc, 'tablas_existen', lambda cur: estado['migrada'])
    monkeypatch.setattr(pc, 'AlmacenSQL', AlmacenRuta)
    monkeypatch.setattr(pc, 'crear_cliente', lambda: estado['cliente'])
    estado['almacen'].reloj = lambda: datetime.now(timezone.utc)   # la ruta usa la hora de verdad
    estado['almacen'].gasto_mes = estado['almacen'].gasto_hoy
    estado['almacen'].ultimas = lambda frente, n=20: []
    estado['almacen'].guardar_ajustes = lambda frente, cambios, uid: estado['almacen'].a.update(cambios)
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-de-prueba-no-se-dice')
    monkeypatch.delenv('PREGUNTAR_CLAUDE', raising=False)
    app = Flask(__name__)
    app.register_blueprint(rp.preguntar_bp)
    app.before_request(lambda: setattr(g, 'current_user', {'id': 7, 'name': 'Ana'}))
    return app.test_client(), estado


EMPEZAR = {'project': 'CS_SECHURA', 'accion': 'empezar', 'frase': 'qué tipos de puertas hay', 'contexto': CONTEXTO}


def test_ruta_solo_el_administrador(ruta):
    cli, estado = ruta
    r = cli.get('/api/preguntar/claude?project=CS_SECHURA')
    assert r.status_code == 200 and r.get_json()['disponible'] is False and r.get_json()['admin'] is False
    r = cli.post('/api/preguntar/claude', json=EMPEZAR)
    assert r.status_code == 403 and r.get_json()['code'] == 'SOLO_ADMIN' and estado['cliente'].peticiones == []


def test_ruta_admin_pregunta_y_la_clave_no_sale(ruta):
    cli, estado = ruta
    estado['admin'] = True
    g_ = cli.get('/api/preguntar/claude?project=CS_SECHURA').get_json()
    assert g_['disponible'] is True and g_['modelo'] == 'claude-opus-5-5' and g_['ajustes']['tope_pregunta_usd'] == 0.5
    r = cli.post('/api/preguntar/claude', json=EMPEZAR)
    assert r.status_code == 200 and r.get_json()['estado'] == 'respondida' and estado['commits'] >= 1
    for respuesta in (g_, r.get_json()):
        assert 'sk-ant' not in str(respuesta)


def test_ruta_sin_clave_sin_migracion_o_apagado(ruta, monkeypatch):
    cli, estado = ruta
    estado['admin'] = True
    monkeypatch.delenv('ANTHROPIC_API_KEY')
    r = cli.post('/api/preguntar/claude', json=EMPEZAR)
    assert r.status_code == 409 and r.get_json()['code'] == 'APAGADO'
    assert cli.get('/api/preguntar/claude?project=CS_SECHURA').get_json()['disponible'] is False
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-x')
    estado['almacen'].a['encendido'] = False
    r = cli.post('/api/preguntar/claude', json=EMPEZAR)
    assert r.status_code == 409 and 'apagado en este frente' in r.get_json()['error']
    estado['migrada'] = False
    r = cli.post('/api/preguntar/claude', json=EMPEZAR)
    assert r.status_code == 503 and r.get_json()['code'] == 'MIGRATION_MISSING'
    assert estado['cliente'].peticiones == []


def test_ruta_ajustes_y_accion_desconocida(ruta):
    cli, estado = ruta
    estado['admin'] = True
    r = cli.post('/api/preguntar/claude', json={'project': 'CS_SECHURA', 'accion': 'ajustes', 'ajustes': {'effort': 'low', 'encendido': False}})
    assert r.status_code == 200 and r.get_json()['ajustes']['effort'] == 'low' and r.get_json()['disponible'] is False
    r = cli.post('/api/preguntar/claude', json={'project': 'CS_SECHURA', 'accion': 'ajustes', 'ajustes': {'effort': 'max'}})
    assert r.status_code == 400 and r.get_json()['code'] == 'AJUSTES_INVALIDOS'
    assert cli.post('/api/preguntar/claude', json={'project': 'CS_SECHURA', 'accion': 'borrar'}).status_code == 400


def test_ruta_corregir_solo_el_administrador(ruta):
    cli, estado = ruta
    estado['admin'] = True
    estado['cliente'].respuestas.append(texto('Hay 2 [niveles].'))
    i = cli.post('/api/preguntar/claude', json=EMPEZAR).get_json()['id']
    cuerpo = {'project': 'CS_SECHURA', 'accion': 'corregir', 'id': i, 'problemas': [PROBLEMA]}
    estado['admin'] = False
    assert cli.post('/api/preguntar/claude', json=cuerpo).status_code == 403
    estado['admin'] = True
    assert cli.post('/api/preguntar/claude', json=cuerpo).get_json()['texto'] == 'Hay 2 [niveles].'
    assert cli.post('/api/preguntar/claude', json=cuerpo).status_code == 409


# ── Con el SDK de verdad, sin red: un transporte falso recoge la petición que saldría ───────────────────────────────

def test_el_sdk_oficial_acepta_la_peticion_y_su_respuesta_se_reenvia_igual():
    anthropic = pytest.importorskip('anthropic')
    httpx2 = pytest.importorskip('httpx2')
    import json
    vistas = []

    def responder(peticion):
        vistas.append(json.loads(peticion.content))
        return httpx2.Response(200, headers={'request-id': 'req_prueba'}, json={
            'id': 'msg_1', 'type': 'message', 'role': 'assistant', 'model': 'claude-opus-5-5', 'stop_reason': 'tool_use', 'stop_sequence': None,
            'content': [{'type': 'thinking', 'thinking': '', 'signature': 'firma'},
                        {'type': 'tool_use', 'id': 'toolu_1', 'name': 'consultar_modelo', 'input': {'pasos': []}}],
            'usage': {'input_tokens': 10, 'output_tokens': 5, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 3000}})

    cliente = anthropic.Anthropic(api_key='sk-falsa', max_retries=0, http_client=httpx2.Client(transport=httpx2.MockTransport(responder)))
    a = Almacen()
    a.reloj = lambda: datetime.now(timezone.utc)
    r = pc.empezar(a, 'CS_SECHURA', 7, 'hola', copy.deepcopy(CONTEXTO), cliente)
    assert r['estado'] == 'en_curso' and r['pedidos'][0]['id'] == 'toolu_1'
    p = vistas[0]
    assert p['model'] == 'claude-opus-5-5' and p['output_config'] == {'effort': 'medium'} and p['cache_control'] == {'type': 'ephemeral'}
    assert 'thinking' not in p and 'tool_choice' not in p
    f = a.filas[r['id']]
    assert f['conversacion'][-1]['content'][0] == {'type': 'thinking', 'thinking': '', 'signature': 'firma'}
    assert f['llamadas'][0]['request_id'] == 'req_prueba' and f['tokens_cache_escrita'] == 3000
