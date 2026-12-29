"""La marca es de la CUENTA que la dibujó, no de quien se llame igual (migración 57, docs/archivos/40). Sin base: que las
consultas valgan en PostgreSQL y que la migración reparta bien lo mide herramientas/ensayo_autor_de_marca.py."""
import re
from pathlib import Path

import pytest

import autor_de_marca as autor

BACKEND = Path(__file__).resolve().parents[1]
YO = {'id': 7, 'name': 'Ana'}


@pytest.mark.parametrize('cuenta,nombre,mia', [
    (7, 'Ana', True),
    (7, 'Ana Ruiz', True),          # cambió de nombre: sigue siendo suya
    (8, 'Ana', False),              # otra persona que se llama igual
    (None, 'Ana', True),            # anterior a la 57 y sin cuenta: por el nombre, como antes
    (None, 'Luis', False),
    (None, None, False),
])
def test_manda_la_cuenta_y_el_nombre_solo_si_no_la_hay(cuenta, nombre, mia):
    assert autor.es_mia(cuenta, nombre, YO) is mia


@pytest.mark.parametrize('usuario', [None, {}, {'name': ''}, {'id': None, 'name': None}])
def test_sin_cuenta_ni_nombre_nada_es_suyo(usuario):
    assert not autor.es_mia(None, '', usuario) and not autor.es_mia(None, None, usuario) and not autor.es_mia(7, 'Ana', usuario)
    assert autor.de(usuario) == [None, None]            # en SQL, NULL no casa con nada


def test_la_condicion_y_sus_huecos():
    assert autor.es_mia_sql('m') == '(m.created_by_id = %s OR (m.created_by_id IS NULL AND m.created_by = %s))'
    assert autor.es_mia_sql().count('%s') == len(autor.de(YO)) == 2


def test_nadie_mas_compara_el_nombre_de_una_marca():
    """La regla vive en un solo sitio: si alguien vuelve a comparar nombres, dos homónimos vuelven a compartir borradores."""
    for f in ('routes/pdf_tools.py', 'routes/issues.py', 'nubes_de_issue.py', 'almacen_de_nubes.py'):
        codigo = (BACKEND / f).read_text(encoding='utf-8')
        for consulta in re.findall(r'"""(?:(?!""").)*pdf_markups(?:(?!""").)*"""|"[^"\n]*pdf_markups[^"\n]*"', codigo, re.S):
            assert not re.search(r'created_by = %s', consulta), f


def test_la_migracion_es_aditiva_y_no_adivina():
    sql = (BACKEND / 'sql/57_autor_de_marca_y_escala.sql').read_text(encoding='utf-8')
    codigo = re.sub(r'--.*', '', sql)
    assert 'ADD COLUMN IF NOT EXISTS created_by_id INTEGER' in codigo and 'HAVING count(*) = 1' in codigo
    assert "current_user <> 'ecd_migrator'" in codigo and not re.search(r'\b(DROP|DELETE|TRUNCATE)\b', codigo)
