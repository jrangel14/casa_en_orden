// Flujo completo del módulo de hogares. Uso: API=http://localhost:3001/api/v1 node prueba-hogares.mjs
const API = process.env.API ?? 'http://localhost:3001/api/v1';
const sufijo = Date.now();
const req = async (m, p, body, tok) => {
  const res = await fetch(API + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = null;
  try { j = await res.json(); } catch {}
  return { s: res.status, j };
};
let fallos = 0;
const ok = (n, c, info = '') => { if (!c) fallos++; console.log(`${c ? '✔' : '✘'} ${n}${info ? '  → ' + info : ''}`); };
const pct = (h) => h.miembros.map((m) => `${m.nombres}:${m.rol.codigo}:${m.porcentajeBps}`).join(', ');
const suma = (h) => h.miembros.reduce((s, m) => s + m.porcentajeBps, 0);
const registrar = async (n) => {
  const correo = `prueba.hogar.${n.toLowerCase()}+${sufijo}@casaenorden.test`;
  const r = await req('POST', '/auth/registro', { correo, contrasena: 'ClaveSegura123', nombres: n });
  return { nombre: n, correo, tok: r.j.accessToken, id: r.j.perfil.id };
};
const A = await registrar('Ana'), B = await registrar('Beto'), C = await registrar('Caro'), D = await registrar('Dani');

// ---------- Flujo pedido ----------
let x = await req('POST', '/hogares', { nombre: 'Casa de prueba' }, A.tok);
const H = x.j?.id;
ok('A crea hogar → 201, A propietario al 100 %', x.s === 201 && pct(x.j) === 'Ana:PROPIETARIO:10000', `${x.s} ${x.j && pct(x.j)}`);
x = await req('GET', '/hogares', null, A.tok);
ok('GET /hogares de A → 1 hogar con rol y permisos', x.s === 200 && x.j.length === 1 && x.j[0].rol.codigo === 'PROPIETARIO' && x.j[0].permisos.length === 17, `permisos=${x.j[0]?.permisos.length}`);
x = await req('POST', `/hogares/${H}/invitaciones`, {}, A.tok);
const inv1 = x.j;
ok('A invita (rol por defecto MIEMBRO) → 201 con código de 8', x.s === 201 && /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(inv1.codigo) && inv1.rol.codigo === 'MIEMBRO', `codigo=${inv1?.codigo} vence=${inv1?.expiraEn}`);
x = await req('POST', '/hogares/unirse', { codigo: ` ${inv1.codigo.toLowerCase()} ` }, B.tok);
ok('B se une con el código (en minúsculas y con espacios) → 200', x.s === 200, x.j && pct(x.j));
x = await req('GET', `/hogares/${H}`, null, B.tok);
ok('B ve el hogar con los dos miembros al 50 %', x.s === 200 && pct(x.j) === 'Ana:PROPIETARIO:5000, Beto:MIEMBRO:5000', x.j && pct(x.j));
x = await req('PATCH', `/hogares/${H}`, { nombre: 'Hackeado' }, B.tok);
ok('B intenta editar el hogar → 403', x.s === 403, x.j?.codigo);

// ---------- Invitaciones ----------
ok('reusar el mismo código → 409 INVITACION_USADA', (await req('POST', '/hogares/unirse', { codigo: inv1.codigo }, C.tok)).j?.codigo === 'INVITACION_USADA');
ok('A invita con rolId 1 (PROPIETARIO) → 400', (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 1 }, A.tok)).s === 400);
ok('B (MIEMBRO) invita como ADMINISTRADOR → 403', (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 2 }, B.tok)).s === 403);
x = await req('POST', `/hogares/${H}/invitaciones`, { rolId: 4, correo: 'OTRA.Persona@Ejemplo.com' }, B.tok);
const invCorreo = x.j;
ok('B (MIEMBRO) invita como LECTOR a un correo → 201 (correo en minúsculas)', x.s === 201 && x.j.correo === 'otra.persona@ejemplo.com', x.j?.correo);
ok('A invita por correo a alguien que ya es miembro → 409 YA_ES_MIEMBRO', (await req('POST', `/hogares/${H}/invitaciones`, { correo: B.correo }, A.tok)).j?.codigo === 'YA_ES_MIEMBRO');
ok('C usa la invitación dirigida a otro correo → 403 INVITACION_DE_OTRO_CORREO', (await req('POST', '/hogares/unirse', { codigo: invCorreo.codigo }, C.tok)).j?.codigo === 'INVITACION_DE_OTRO_CORREO');
ok('código inexistente → 404 INVITACION_INVALIDA', (await req('POST', '/hogares/unirse', { codigo: 'ZZZZZZZZ' }, C.tok)).j?.codigo === 'INVITACION_INVALIDA');
ok('código con caracteres excluidos (0/O/1/I) → 400', (await req('POST', '/hogares/unirse', { codigo: 'ABCD0O1I' }, C.tok)).s === 400);

const inv2 = (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 4 }, A.tok)).j;
const [uC, uD] = await Promise.all([
  req('POST', '/hogares/unirse', { codigo: inv2.codigo }, C.tok),
  req('POST', '/hogares/unirse', { codigo: inv2.codigo }, D.tok),
]);
ok('C y D usan el mismo código A LA VEZ → uno 200 y otro 409 INVITACION_USADA', [uC.s, uD.s].sort().join() === '200,409', `C=${uC.s}/${uC.j?.codigo ?? 'ok'} D=${uD.s}/${uD.j?.codigo ?? 'ok'}`);
const tercero = uC.s === 200 ? C : D, sobra = uC.s === 200 ? D : C;
x = await req('GET', `/hogares/${H}`, null, A.tok);
ok('3 miembros en IGUAL → 3334/3333/3333 (residuo al propietario)', x.j.miembros.map((m) => m.porcentajeBps).join() === '3334,3333,3333', pct(x.j));

x = await req('GET', `/hogares/${H}/invitaciones`, null, A.tok);
ok('GET invitaciones → solo las vigentes (queda la de correo)', x.s === 200 && x.j.length === 1 && x.j[0].id === invCorreo.id, `n=${x.j?.length}`);
ok('revocar invitación → 204', (await req('DELETE', `/hogares/${H}/invitaciones/${invCorreo.id}`, null, A.tok)).s === 204);
ok('revocarla otra vez → 404 INVITACION_NO_VIGENTE', (await req('DELETE', `/hogares/${H}/invitaciones/${invCorreo.id}`, null, A.tok)).j?.codigo === 'INVITACION_NO_VIGENTE');
ok('usar un código revocado → 404 INVITACION_INVALIDA', (await req('POST', '/hogares/unirse', { codigo: invCorreo.codigo }, sobra.tok)).j?.codigo === 'INVITACION_INVALIDA');
ok('LECTOR no puede invitar → 403', (await req('POST', `/hogares/${H}/invitaciones`, {}, tercero.tok)).s === 403);

// ---------- Miembros y porcentajes ----------
ok('porcentaje en modo IGUAL → 409 MODO_REPARTO_IGUAL', (await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok)).j?.codigo === 'MODO_REPARTO_IGUAL');
x = await req('PATCH', `/hogares/${H}`, { modoReparto: 'PERSONALIZADO' }, A.tok);
ok('A cambia a PERSONALIZADO → conserva los porcentajes', x.s === 200 && x.j.modoReparto === 'PERSONALIZADO' && x.j.miembros.map((m) => m.porcentajeBps).join() === '3334,3333,3333', pct(x.j));
x = await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok);
ok('B → 40 %: el propietario absorbe la diferencia (suma 10000)', x.s === 200 && suma(x.j) === 10000, pct(x.j));
x = await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 9000 }, A.tok);
ok('B → 90 % no cabe (propietario < 0) → 400 PORCENTAJES_INVALIDOS', x.s === 400 && x.j.codigo === 'PORCENTAJES_INVALIDOS', x.j?.mensaje);
x = await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 2 }, A.tok);
ok('A sube a B a ADMINISTRADOR → 200', x.s === 200 && x.j.miembros.find((m) => m.usuarioId === B.id)?.rol.codigo === 'ADMINISTRADOR');
ok('asignar rol PROPIETARIO → 400', (await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 1 }, A.tok)).s === 400);
ok('modificar al propietario → 403', (await req('PATCH', `/hogares/${H}/miembros/${A.id}`, { rolId: 2 }, A.tok)).s === 403);
ok('LECTOR (sin miembros.gestionar) edita a otro → 403', (await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 3 }, tercero.tok)).s === 403);
ok('retirar al propietario → 403', (await req('DELETE', `/hogares/${H}/miembros/${A.id}`, null, B.tok)).s === 403);
ok('el propietario no puede salir → 403', (await req('POST', `/hogares/${H}/salir`, null, A.tok)).s === 403);
ok(`${tercero.nombre} sale del hogar → 204`, (await req('POST', `/hogares/${H}/salir`, null, tercero.tok)).s === 204);
x = await req('GET', `/hogares/${H}`, null, A.tok);
ok('  en PERSONALIZADO su parte pasa al propietario (suma 10000)', x.j.miembros.length === 2 && suma(x.j) === 10000, pct(x.j));
x = await req('PATCH', `/hogares/${H}`, { modoReparto: 'IGUAL' }, A.tok);
ok('volver a IGUAL → 5000/5000', x.j.miembros.map((m) => m.porcentajeBps).join() === '5000,5000', pct(x.j));
x = await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 3 }, A.tok);
ok('A devuelve a B a MIEMBRO → 200', x.s === 200);

// ---------- Paso final pedido: A retira a B ----------
ok('A retira a B → 204', (await req('DELETE', `/hogares/${H}/miembros/${B.id}`, null, A.tok)).s === 204);
x = await req('GET', `/hogares/${H}`, null, A.tok);
ok('  queda solo A al 100 %', pct(x.j) === 'Ana:PROPIETARIO:10000', pct(x.j));
ok('  B ya no ve el hogar → 403', (await req('GET', `/hogares/${H}`, null, B.tok)).s === 403);
ok('  GET /hogares de B → vacío', (await req('GET', '/hogares', null, B.tok)).j.length === 0);

// ---------- Reingreso y validaciones ----------
const inv3 = (await req('POST', `/hogares/${H}/invitaciones`, {}, A.tok)).j;
x = await req('POST', '/hogares/unirse', { codigo: inv3.codigo }, B.tok);
ok('B vuelve a unirse (reactiva su membresía) → 200 y 50 %', x.s === 200 && pct(x.j) === 'Ana:PROPIETARIO:5000, Beto:MIEMBRO:5000', x.j && pct(x.j));
ok('hogarId que no es uuid → 400', (await req('GET', '/hogares/abc', null, A.tok)).s === 400);
ok('hogar ajeno → 403', (await req('GET', `/hogares/${crypto.randomUUID()}`, null, A.tok)).s === 403);
ok('sin token → 401', (await req('GET', '/hogares')).s === 401);
console.log(`\nHOGAR=${H}\nA=${A.id}\nB=${B.id}\nSUFIJO=${sufijo}\nFALLOS=${fallos}`);
