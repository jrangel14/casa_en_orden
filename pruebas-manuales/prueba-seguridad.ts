// Pruebas de las correcciones de seguridad C1–C11. Se copia a src/ para ejecutarla (usa la base y la API).
// Servidor esperado en API con MAX_MEMBRESIAS_POR_USUARIO=2, MAX_HOGARES_PROPIOS=3, AUTH_RATE_LIMIT_MAX alto.
import { z } from 'zod';
import { sequelize } from './db/sequelize.js';
import { ESTADO } from './constants/estado.js';
import { Auditoria, Hogar, Usuario } from './models/index.js';
import { validate } from './middlewares/validate.middleware.js';

const API = process.env.API ?? 'http://localhost:3001/api/v1';
const sufijo = Date.now();
type R = { s: number; j: any; h: Headers };
const req = async (m: string, p: string, body?: unknown, tok?: string, crudo?: string): Promise<R> => {
  const res = await fetch(API + p, {
    method: m,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.99', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
    body: crudo ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { s: res.status, j: await res.json().catch(() => null), h: res.headers };
};
let fallos = 0;
const ok = (n: string, c: boolean, i = '') => { if (!c) fallos++; console.log(`${c ? '✔' : '✘'} ${n}${i ? '  → ' + i : ''}`); };
const registrar = async (n: string) => {
  const correo = `prueba.seg.${n}+${sufijo}@casaenorden.test`;
  const r = await req('POST', '/auth/registro', { correo, contrasena: 'ClaveSegura123', nombres: n });
  return { correo, tok: r.j.accessToken as string, id: r.j.perfil.id as string, refresh: r.j.refreshToken as string };
};
const O = await registrar('Olga'), M = await registrar('Mario'), X = await registrar('Ximena'), Y = await registrar('Yesid');

console.log('\n── C1: invitaciones según el rol');
const H = (await req('POST', '/hogares', { nombre: 'Hogar C1' }, O.tok)).j.id as string;
const invAdmin = (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 2 }, O.tok)).j;
const invM = (await req('POST', `/hogares/${H}/invitaciones`, {}, O.tok)).j;
await req('POST', '/hogares/unirse', { codigo: invM.codigo }, M.tok);
const invDeM = (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 4 }, M.tok)).j;
let x = await req('GET', `/hogares/${H}/invitaciones`, undefined, M.tok);
const codigosM = (x.j as any[]).map((i) => i.codigo);
ok('MIEMBRO lista invitaciones → solo las suyas', x.s === 200 && codigosM.length === 1 && codigosM[0] === invDeM.codigo, `ve: ${codigosM}`);
ok('  NO ve el código de la invitación de ADMINISTRADOR', !codigosM.includes(invAdmin.codigo));
x = await req('GET', `/hogares/${H}/invitaciones`, undefined, O.tok);
ok('PROPIETARIO lista → todas (incluida la de M)', (x.j as any[]).length === 2 && (x.j as any[]).some((i) => i.id === invDeM.id), `n=${x.j.length}`);
x = await req('DELETE', `/hogares/${H}/invitaciones/${invAdmin.id}`, undefined, M.tok);
ok('MIEMBRO revoca la del propietario → 404 (no la revela)', x.s === 404 && x.j.codigo === 'INVITACION_NO_VIGENTE');
ok('  la del propietario sigue vigente', (await req('GET', `/hogares/${H}/invitaciones`, undefined, O.tok)).j.some((i: any) => i.id === invAdmin.id));
ok('MIEMBRO revoca la suya → 204', (await req('DELETE', `/hogares/${H}/invitaciones/${invDeM.id}`, undefined, M.tok)).s === 204);
const invDeM2 = (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 3 }, M.tok)).j;
ok('PROPIETARIO revoca una de M → 204', (await req('DELETE', `/hogares/${H}/invitaciones/${invDeM2.id}`, undefined, O.tok)).s === 204);

console.log('\n── C2 + C7: esquemas estrictos y errores limpios');
x = await req('POST', '/hogares', { nombre: 'X', creadoPorId: O.id }, Y.tok);
ok('POST /hogares con campo de más → 400', x.s === 400 && x.j.codigo === 'VALIDACION', JSON.stringify(x.j.detalles));
ok('  detalles = [{ campo, mensaje }] sin issues crudos', JSON.stringify(x.j.detalles) === JSON.stringify([{ campo: 'creadoPorId', mensaje: 'Campo no permitido' }]));
x = await req('PATCH', `/hogares/${H}`, { nombre: 'Y', hogarId: H }, O.tok);
ok('PATCH /hogares/:id con campo de más → 400', x.s === 400, JSON.stringify(x.j.detalles));
x = await req('POST', '/auth/login', { correo: O.correo, contrasena: 'x', esSuperadmin: true });
ok('login con campo de más → 400', x.s === 400, JSON.stringify(x.j.detalles));
x = await req('POST', '/auth/registro', { correo: 'malo', contrasena: '1', nombres: '' });
ok('mensajes en español y sin "pattern"', x.s === 400 && !JSON.stringify(x.j).includes('pattern') && x.j.detalles.every((d: any) => 'campo' in d && 'mensaje' in d), x.j.detalles.map((d: any) => `${d.campo}: ${d.mensaje}`).join(' | '));

console.log('\n── C3: cuerpo mal formado o grande');
x = await req('POST', '/auth/login', undefined, undefined, '{"correo":');
ok('JSON mal formado → 400 JSON_INVALIDO', x.s === 400 && x.j.codigo === 'JSON_INVALIDO');
x = await req('POST', '/hogares', undefined, O.tok, JSON.stringify({ nombre: 'a'.repeat(150_000) }));
ok('cuerpo de ~150 KB → 413 CUERPO_DEMASIADO_GRANDE', x.s === 413 && x.j.codigo === 'CUERPO_DEMASIADO_GRANDE');
x = await req('POST', '/hogares', undefined, O.tok, JSON.stringify({ nombre: 'a'.repeat(50_000) }));
ok('cuerpo de ~50 KB → pasa el límite (400 por el .max(80))', x.s === 400 && x.j.codigo === 'VALIDACION');

console.log('\n── C4: cupos');
ok('O crea su 2.º hogar → 201', (await req('POST', '/hogares', { nombre: 'Hogar 2' }, O.tok)).s === 201);
const H3 = (await req('POST', '/hogares', { nombre: 'Hogar 3' }, O.tok)).j.id as string;
x = await req('POST', '/hogares', { nombre: 'Hogar 4' }, O.tok);
ok('O crea su 4.º hogar → 409 LIMITE_HOGARES', x.s === 409 && x.j.codigo === 'LIMITE_HOGARES' && x.j.detalles.maximo === 3, x.j.mensaje);
const paralelo = await Promise.all(Array.from({ length: 5 }, (_, i) => req('POST', '/hogares', { nombre: `Y${i}` }, Y.tok)));
const estados = paralelo.map((p) => p.s).sort();
ok('Y crea 5 hogares A LA VEZ → exactamente 3 × 201 y 2 × 409', estados.join() === '201,201,201,409,409', estados.join());
const hogaresO = (await req('GET', '/hogares', undefined, O.tok)).j as any[];
const [h1, h2] = hogaresO.map((h) => h.id);
for (const hid of [h1, h2]) {
  const inv = (await req('POST', `/hogares/${hid}/invitaciones`, {}, O.tok)).j;
  await req('POST', '/hogares/unirse', { codigo: inv.codigo }, X.tok);
}
const invH3 = (await req('POST', `/hogares/${H3}/invitaciones`, {}, O.tok)).j;
x = await req('POST', '/hogares/unirse', { codigo: invH3.codigo }, X.tok);
ok('X (ya en 2 hogares, máx. 2) se une a otro → 409 LIMITE_MEMBRESIAS', x.s === 409 && x.j.codigo === 'LIMITE_MEMBRESIAS', x.j.mensaje);
let creadas = 1; // invH3 ya está vigente
let ultimo: R = x;
while (creadas < 25) { ultimo = await req('POST', `/hogares/${H3}/invitaciones`, {}, O.tok); if (ultimo.s !== 201) break; creadas++; }
ok('invitaciones vigentes por hogar: la 21.ª → 409 LIMITE_INVITACIONES', creadas === 20 && ultimo.s === 409 && ultimo.j.codigo === 'LIMITE_INVITACIONES', `vigentes=${creadas}, luego ${ultimo.s}`);
x = await req('POST', '/hogares', { nombre: 'Z' }, X.tok);
ok('POST /hogares lleva rate limit (encabezado RateLimit-Policy)', !!x.h.get('ratelimit-policy'), x.h.get('ratelimit-policy') ?? 'sin encabezado');
x = await req('POST', `/hogares/${H}/invitaciones`, {}, O.tok);
ok('POST /invitaciones lleva rate limit', !!x.h.get('ratelimit-policy'), x.h.get('ratelimit-policy') ?? 'sin encabezado');

console.log('\n── C5: hogar inactivo');
await Hogar.update({ estado: ESTADO.INACTIVO }, { where: { id: h2 } });
ok('listar invitaciones de un hogar inactivo → 404', (await req('GET', `/hogares/${h2}/invitaciones`, undefined, O.tok)).s === 404);
ok('crear invitación en un hogar inactivo → 404', (await req('POST', `/hogares/${h2}/invitaciones`, {}, O.tok)).s === 404);

console.log('\n── C6: refreshToken exacto');
ok('refreshToken "abc" → 400', (await req('POST', '/auth/refresh', { refreshToken: 'abc' })).s === 400);
ok('refreshToken de 200 caracteres → 400', (await req('POST', '/auth/logout', { refreshToken: 'a'.repeat(200) })).s === 400);
ok('refreshToken real (64) → 200', (await req('POST', '/auth/refresh', { refreshToken: O.refresh })).s === 200);

console.log('\n── C8: validate con query');
const locals: Record<string, unknown> = {};
validate({ query: z.strictObject({ pagina: z.coerce.number().int() }) })({ query: { pagina: '5' } } as any, { locals } as any, () => {});
ok('query validada queda en res.locals.query con tipos convertidos', (locals.query as any)?.pagina === 5, JSON.stringify(locals.query));

console.log('\n── C9: TRUST_PROXY=0 ignora X-Forwarded-For');
const u = await Usuario.findOne({ where: { correo: O.correo.toLowerCase() }, attributes: ['id'], raw: true });
const reg = await Auditoria.findOne({ where: { usuarioId: u!.id, accion: 'REGISTRO' }, attributes: ['ip'], raw: true });
ok('la IP guardada NO es la del encabezado falso (203.0.113.99)', reg?.ip !== '203.0.113.99', `ip=${reg?.ip}`);

console.log(`\nSUFIJO=${sufijo}\nFALLOS=${fallos}`);
await sequelize.close();
