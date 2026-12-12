// Corre TODOS los bancos de Preguntar (pruebas/preguntar.*.prueba.mjs), sin red y sin la API de Claude. Lo usa GitHub en
// cada cambio (.github/workflows/ci.yml) y `npm run bancos:preguntar`. Sale con error si alguno falla.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const aqui = fileURLToPath(new URL('.', import.meta.url));
const bancos = fs.readdirSync(aqui).filter(f => /^preguntar\..+\.prueba\.mjs$/.test(f)).sort();
let mal = 0;
for (const b of bancos) {
    const t = Date.now(), r = spawnSync(process.execPath, [aqui + b], { encoding: 'utf8' });
    if (r.status !== 0) mal++;
    const ultima = r.stdout.trim().split('\n').pop() || '';
    console.log(`${r.status === 0 ? 'bien ' : 'FALLA'} ${b} · ${((Date.now() - t) / 1000).toFixed(1)} s · ${ultima.slice(0, 160)}`);
    if (r.status !== 0) console.error((r.stderr || r.stdout).slice(-4000));
}
console.log(`${bancos.length - mal}/${bancos.length} bancos`);
process.exit(mal || !bancos.length ? 1 : 0);
