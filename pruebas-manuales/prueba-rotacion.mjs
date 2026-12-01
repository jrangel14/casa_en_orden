// Pruebas de rotación concurrente, gracia y sesión cerrada. Uso: API_URL=... node prueba-rotacion.mjs
const B = process.env.API_URL ?? 'http://localhost:3001/api/v1/auth';
const correo = `prueba.rotacion+${Date.now()}@casaenorden.test`;
const pwd = 'ClaveSegura123';
const post = async (p, body) => { const res = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'prueba-rotacion/1.0' }, body: JSON.stringify(body) }); let j = null; try { j = await res.json(); } catch {} return { s: res.status, j }; };
const refresh = (t) => post('/refresh', { refreshToken: t });
let fallos = 0;
const ok = (n, c, info = '') => { if (!c) fallos++; console.log(`${c ? '✔' : '✘'} ${n}${info ? '  → ' + info : ''}`); };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const reg = (await post('/registro', { correo, contrasena: pwd, nombres: 'Rotación' })).j;
const sesionB = (await post('/login', { correo, contrasena: pwd })).j; // otra sesión del mismo usuario (otro dispositivo)

// 1) Dos refresh en paralelo con el mismo token, 5 rondas
let actual = reg.refreshToken; const rotados = []; let tRotacionPrimero;
for (let ronda = 1; ronda <= 5; ronda++) {
  const [a, b] = await Promise.all([refresh(actual), refresh(actual)]);
  const ganador = [a, b].find((x) => x.s === 200), perdedor = [a, b].find((x) => x.s !== 200);
  ok(`ronda ${ronda}: uno 200 y otro 401 TOKEN_YA_ROTADO`, !!ganador && perdedor?.s === 401 && perdedor.j?.codigo === 'TOKEN_YA_ROTADO', `${a.s}/${a.j?.codigo ?? 'ok'} · ${b.s}/${b.j?.codigo ?? 'ok'}`);
  if (ronda === 1) tRotacionPrimero = Date.now();
  rotados.push(actual);
  if (!ganador) break;
  actual = ganador.j.refreshToken;
}
const rB = await refresh(sesionB.refreshToken);
ok('la otra sesión del usuario sigue viva (refresh → 200)', rB.s === 200);
const sesionB2 = rB.j.refreshToken;
const rA = await refresh(actual);
ok('el último token de la cadena sigue vivo (refresh → 200)', rA.s === 200);
actual = rA.j.refreshToken;

// 2) Token cerrado por logout → SESION_CERRADA
const sesionC = (await post('/login', { correo, contrasena: pwd })).j;
ok('logout → 204', (await post('/logout', { refreshToken: sesionC.refreshToken })).s === 204);
const rc = await refresh(sesionC.refreshToken);
ok('refresh de token cerrado por logout → 401 SESION_CERRADA', rc.s === 401 && rc.j?.codigo === 'SESION_CERRADA', JSON.stringify(rc.j));
ok('  no cerró las demás sesiones (refresh de la cadena → 200)', (await refresh(actual)).s === 200 ? (actual = null, true) : false);
// (el refresh anterior rotó la cadena; tomamos el nuevo para el paso 3)
const rA2 = await post('/login', { correo, contrasena: pwd }); const sesionD = rA2.j.refreshToken;

// 3) Reutilización de un token rotado pasados 30 s → REUTILIZACION_DETECTADA
const falta = 31_000 - (Date.now() - tRotacionPrimero);
if (falta > 0) { console.log(`… esperando ${Math.ceil(falta / 1000)} s para salir de la gracia`); await esperar(falta); }
const ru = await refresh(rotados[0]);
ok('reusar token rotado hace más de 30 s → 401 REUTILIZACION_DETECTADA', ru.s === 401 && ru.j?.codigo === 'REUTILIZACION_DETECTADA', JSON.stringify(ru.j));
const rb2 = await refresh(sesionB2), rd = await refresh(sesionD);
ok('  cerró TODAS las sesiones: las demás ahora → 401 SESION_CERRADA', rb2.j?.codigo === 'SESION_CERRADA' && rd.j?.codigo === 'SESION_CERRADA', `${rb2.j?.codigo}, ${rd.j?.codigo}`);
const ru2 = await refresh(rotados[0]);
ok('  reintentar el mismo token robado → sigue 401 REUTILIZACION_DETECTADA', ru2.j?.codigo === 'REUTILIZACION_DETECTADA');
console.log(`\nCORREO=${correo}\nFALLOS=${fallos}`);
