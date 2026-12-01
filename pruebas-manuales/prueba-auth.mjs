// Pruebas funcionales del módulo auth contra la API corriendo. Uso: node prueba-auth.mjs
const B = process.env.API_URL ?? 'http://localhost:3000/api/v1/auth';
const correo = `Prueba.Auth+${Date.now()}@CasaEnOrden.test`;
const pwd = 'ClaveSegura123';
const IP = '203.0.113.7'; // IP de documentación (RFC 5737), simula el X-Forwarded-For del proxy
const r = async (m, p, body, tok) => {
  const res = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'user-agent': 'prueba-auth/2.0', 'x-forwarded-for': IP, ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
};
let fallos = 0;
const ok = (nombre, cond, info = '') => { if (!cond) fallos++; console.log(`${cond ? '✔' : '✘'} ${nombre}${info ? '  → ' + info : ''}`); };
const min = (iso) => Math.round((Date.parse(iso) - Date.now()) / 60000);

let x = await r('POST', '/registro', { correo, contrasena: 'solamenteletras', nombres: 'Prueba' });
ok('registro con contraseña sin número → 400', x.s === 400, x.j?.detalles?.map(d => d.message).join(' | '));
x = await r('POST', '/registro', { correo, contrasena: '12345678', nombres: 'Prueba' });
ok('registro con contraseña sin letra → 400', x.s === 400, x.j?.detalles?.map(d => d.message).join(' | '));
x = await r('POST', '/registro', { correo, contrasena: pwd, nombres: ' Prueba ', apellidos: 'Auth' });
const reg = x.j;
ok('registro → 201', x.s === 201, `claves: ${Object.keys(x.j || {})}`);
ok('  expiraEn = access (~15 min, ISO UTC)', /Z$/.test(reg.expiraEn) && Math.abs(min(reg.expiraEn) - 15) <= 1, reg.expiraEn);
ok('  refreshExpiraEn = refresh (~30 días, ISO UTC)', /Z$/.test(reg.refreshExpiraEn) && Math.abs(min(reg.refreshExpiraEn) / 1440 - 30) < 0.1, reg.refreshExpiraEn);
ok('  correo en minúsculas', reg.perfil.correo === correo.toLowerCase());
x = await r('POST', '/registro', { correo: correo.toUpperCase(), contrasena: pwd, nombres: 'X' });
ok('registro duplicado → 409', x.s === 409, x.j?.codigo);

const a = await r('POST', '/login', { correo, contrasena: 'Equivocada1' });
const b = await r('POST', '/login', { correo: 'noexiste@x.test', contrasena: 'Equivocada1' });
ok('login contraseña mala y correo inexistente → mismo 401 y mensaje', a.s === 401 && b.s === 401 && a.j.mensaje === b.j.mensaje, a.j.mensaje);
x = await r('POST', '/login', { correo, contrasena: pwd });
const log = x.j;
ok('login correcto → 200', x.s === 200, `claves: ${Object.keys(x.j || {})}`);

x = await r('GET', '/yo', null, log.accessToken);
ok('/yo con token → 200', x.s === 200, `perfil.nombres="${x.j?.perfil?.nombres}", hogares=${JSON.stringify(x.j?.hogares)}`);
ok('/yo sin token → 401', (await r('GET', '/yo')).s === 401);
ok('ninguna respuesta trae hashes', !/hash|argon2/i.test(JSON.stringify([reg, log, x.j])));

x = await r('POST', '/refresh', { refreshToken: log.refreshToken });
const rot = x.j;
ok('refresh → 200 con tokens nuevos', x.s === 200 && rot.refreshToken !== log.refreshToken && !!rot.expiraEn && !!rot.refreshExpiraEn);
x = await r('POST', '/refresh', { refreshToken: log.refreshToken });
// D-24: reuso inmediato (dentro de la gracia) = petición concurrente, no robo.
ok('reutilizar refresh viejo al instante → 401 TOKEN_YA_ROTADO', x.s === 401 && x.j?.codigo === 'TOKEN_YA_ROTADO', x.j?.codigo);
ok('  el refresh nuevo sigue vivo → 200', (await r('POST', '/refresh', { refreshToken: rot.refreshToken })).s === 200);

const l1 = (await r('POST', '/login', { correo, contrasena: pwd })).j;
ok('logout → 204', (await r('POST', '/logout', { refreshToken: l1.refreshToken })).s === 204);
ok('  logout repetido → 204 (idempotente)', (await r('POST', '/logout', { refreshToken: l1.refreshToken })).s === 204);
ok('  refresh tras logout → 401', (await r('POST', '/refresh', { refreshToken: l1.refreshToken })).s === 401);

const s1 = (await r('POST', '/login', { correo, contrasena: pwd })).j;
const s2 = (await r('POST', '/login', { correo, contrasena: pwd })).j;
ok('logout-todo sin token → 401', (await r('POST', '/logout-todo')).s === 401);
ok('logout-todo → 204', (await r('POST', '/logout-todo', null, s2.accessToken)).s === 204);
ok('  las 2 sesiones quedaron revocadas → 401 y 401',
  (await r('POST', '/refresh', { refreshToken: s1.refreshToken })).s === 401 && (await r('POST', '/refresh', { refreshToken: s2.refreshToken })).s === 401);

const intentos = [];
for (let i = 1; i <= 5; i++) intentos.push(await r('POST', '/login', { correo, contrasena: 'Equivocada' + i }));
ok('intentos 1–4 → 401', intentos.slice(0, 4).every(i => i.s === 401), intentos.slice(0, 4).map(i => i.s).join(','));
ok('intento 5 → 423 con minutos restantes', intentos[4].s === 423 && intentos[4].j.detalles?.minutosRestantes === 15, JSON.stringify(intentos[4].j));
x = await r('POST', '/login', { correo, contrasena: pwd });
ok('contraseña correcta estando bloqueada → 423', x.s === 423, x.j?.mensaje);

console.log(`\nCORREO=${correo.toLowerCase()}\nREFRESH_ROT=${rot.refreshToken}\nFALLOS=${fallos}`);
