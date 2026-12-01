// Pruebas de categorías y servicios recurrentes. Se copia a src/ para ejecutarla (usa la API y la base).
import { sequelize } from './db/sequelize.js';
import { Auditoria, Gasto } from './models/index.js';
import { diasEntre, hoyEnZona } from './utils/fechas.js';

const API = process.env.API ?? 'http://localhost:3001/api/v1';
const sufijo = Date.now();
type R = { s: number; j: any };
const req = async (m: string, p: string, body?: unknown, tok?: string): Promise<R> => {
  const res = await fetch(API + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { s: res.status, j: await res.json().catch(() => null) };
};
let fallos = 0;
const ok = (n: string, c: boolean, i = '') => { if (!c) fallos++; console.log(`${c ? '✔' : '✘'} ${n}${i ? '  → ' + i : ''}`); };
const registrar = async (n: string) => {
  const r = await req('POST', '/auth/registro', { correo: `prueba.cat.${n.toLowerCase()}+${sufijo}@casaenorden.test`, contrasena: 'ClaveSegura123', nombres: n });
  return { tok: r.j.accessToken as string, id: r.j.perfil.id as string };
};
const A = await registrar('Ana'), L = await registrar('Lucas');
const H = (await req('POST', '/hogares', { nombre: 'Casa catálogos' }, A.tok)).j.id as string;
const invL = (await req('POST', `/hogares/${H}/invitaciones`, { rolId: 4 }, A.tok)).j;
await req('POST', '/hogares/unirse', { codigo: invL.codigo }, L.tok);
const C = `/hogares/${H}/categorias`, S = `/hogares/${H}/servicios-recurrentes`;

console.log('── Categorías');
let x = await req('GET', C, undefined, A.tok);
const orden = (x.j as any[]).map((c) => `${c.tipo[0]}:${c.nombre}`).join(', ');
ok('lista las 7 por defecto, por tipo y nombre', x.s === 200 && x.j.length === 7 && orden === 'S:Administración, S:Agua, S:Gas, S:Internet, S:Luz, M:Mercado, O:Otros', orden);
const cat = Object.fromEntries((x.j as any[]).map((c) => [c.nombre, c.id]));
x = await req('POST', C, { nombre: 'Mascotas', tipo: 'OTRO' }, A.tok);
const mascotas = x.j;
ok('crear "Mascotas" (OTRO) → 201', x.s === 201 && mascotas.nombre === 'Mascotas' && mascotas.icono === null, JSON.stringify(x.j));
x = await req('POST', C, { nombre: '  mascotas ', tipo: 'OTRO' }, A.tok);
ok('duplicarla ("  mascotas ") → 409 CATEGORIA_DUPLICADA', x.s === 409 && x.j.codigo === 'CATEGORIA_DUPLICADA', x.j?.mensaje);
ok('inactivarla → 204', (await req('DELETE', `${C}/${mascotas.id}`, undefined, A.tok)).s === 204);
ok('  ya no aparece en la lista (7)', (await req('GET', C, undefined, A.tok)).j.length === 7);
x = await req('POST', C, { nombre: 'Mascotas', tipo: 'OTRO', icono: 'paw' }, A.tok);
ok('volver a crearla → 200 (reactiva la MISMA, con el icono nuevo)', x.s === 200 && x.j.id === mascotas.id && x.j.icono === 'paw', JSON.stringify(x.j));
ok('  vuelve a la lista (8)', (await req('GET', C, undefined, A.tok)).j.length === 8);
x = await req('PATCH', `${C}/${mascotas.id}`, { nombre: 'LUZ' }, A.tok);
ok('renombrarla a "LUZ" (ya existe "Luz") → 409', x.s === 409, x.j?.codigo);
x = await req('PATCH', `${C}/${mascotas.id}`, { tipo: 'SERVICIO' }, A.tok);
ok('intentar cambiarle el tipo → 400 (campo no permitido)', x.s === 400 && x.j.detalles?.[0]?.campo === 'tipo', JSON.stringify(x.j?.detalles));
x = await req('PATCH', `${C}/${mascotas.id}`, { nombre: 'Mascotas y plantas' }, A.tok);
ok('renombrarla → 200', x.s === 200 && x.j.nombre === 'Mascotas y plantas');

console.log('\n── Servicios recurrentes');
const crearServ = (b: object) => req('POST', S, b, A.tok);
x = await crearServ({ categoriaId: cat.Luz, nombre: 'Luz', proveedor: 'Air-e', diaVencimiento: 20 });
const luz = x.j;
ok('crear Luz (Air-e, día 20) → 201, recordatorio por defecto 3', x.s === 201 && luz.diasRecordatorio === 3 && luz.categoria.nombre === 'Luz', JSON.stringify(x.j));
ok('crear Agua (Triple A, día 18) → 201', (await crearServ({ categoriaId: cat.Agua, nombre: 'Agua', proveedor: 'Triple A', diaVencimiento: 18 })).s === 201);
const gas = (await crearServ({ categoriaId: cat.Gas, nombre: 'Gas', proveedor: 'Gases del Caribe', diaVencimiento: 15 })).j;
ok('crear Gas (Gases del Caribe, día 15) → 201', !!gas.id);
ok('crear Administración (día 5) → 201', (await crearServ({ categoriaId: cat['Administración'], nombre: 'Administración', diaVencimiento: 5 })).s === 201);
ok('crear Internet (día 31) → 201', (await crearServ({ categoriaId: cat.Internet, nombre: 'Internet', diaVencimiento: 31 })).s === 201);
x = await crearServ({ categoriaId: cat.Mercado, nombre: 'Súper', diaVencimiento: 1 });
ok('servicio con la categoría "Mercado" → 400 CATEGORIA_INVALIDA', x.s === 400 && x.j.codigo === 'CATEGORIA_INVALIDA', x.j?.mensaje);
x = await crearServ({ categoriaId: cat.Luz, nombre: ' LUZ ', diaVencimiento: 1 });
ok('servicio duplicado (" LUZ ") → 409 SERVICIO_DUPLICADO', x.s === 409 && x.j.codigo === 'SERVICIO_DUPLICADO');
ok('diaVencimiento 32 → 400', (await crearServ({ categoriaId: cat.Luz, nombre: 'X', diaVencimiento: 32 })).s === 400);

// Pago de la luz en febrero (el módulo de gastos aún no existe: se inserta directo, solo para la prueba).
await Gasto.create({ hogarId: H, categoriaId: cat.Luz, servicioRecurrenteId: luz.id, pagadoPorId: A.id, creadoPorId: A.id, valorCop: 185000, fechaGasto: '2026-02-21', periodo: '2026-02-01' });

x = await req('GET', `${S}?periodo=2026-02`, undefined, A.tok);
const feb = x.j;
const resumen = (feb.servicios as any[]).map((s) => `${s.nombre}:${s.fechaVencimiento.slice(8)}${s.pagado ? '✓' : ''}`).join(', ');
ok('listar febrero 2026: ordenado por vencimiento', x.s === 200 && resumen === 'Administración:05, Gas:15, Agua:18, Luz:20✓, Internet:28', resumen);
const internet = feb.servicios.find((s: any) => s.nombre === 'Internet');
ok('  Internet (día 31) vence el 28 de febrero', internet.fechaVencimiento === '2026-02-28');
const luzFeb = feb.servicios.find((s: any) => s.nombre === 'Luz');
ok('  Luz pagada: valorCop y pagadoPor', luzFeb.pagado === true && luzFeb.valorCop === 185000 && luzFeb.pagadoPor.nombres === 'Ana', JSON.stringify({ valorCop: luzFeb.valorCop, pagadoPor: luzFeb.pagadoPor }));
ok('  diasParaVencer negativo (febrero ya pasó)', luzFeb.diasParaVencer === diasEntre(hoyEnZona('America/Bogota'), '2026-02-20') && luzFeb.diasParaVencer < 0, `hoy=${feb.hoy}, Luz=${luzFeb.diasParaVencer}`);
x = await req('GET', S, undefined, A.tok);
const hoyBog = hoyEnZona('America/Bogota');
ok('sin periodo → mes actual en America/Bogota', x.j.periodo === hoyBog.slice(0, 7) && x.j.hoy === hoyBog && x.j.zonaHoraria === 'America/Bogota', `periodo=${x.j.periodo}, hoy=${x.j.hoy}`);
ok('  en el mes actual Luz NO está pagada', x.j.servicios.find((s: any) => s.nombre === 'Luz').pagado === false);
ok('periodo 2026-13 → 400', (await req('GET', `${S}?periodo=2026-13`, undefined, A.tok)).s === 400);
ok('query con parámetro de más → 400', (await req('GET', `${S}?periodo=2026-02&x=1`, undefined, A.tok)).s === 400);

x = await req('DELETE', `${C}/${cat.Luz}`, undefined, A.tok);
ok('inactivar la categoría "Luz" (la usa un servicio) → 409 con la lista', x.s === 409 && x.j.codigo === 'CATEGORIA_EN_USO' && x.j.detalles.servicios[0].nombre === 'Luz', JSON.stringify(x.j.detalles));
x = await req('PATCH', `${S}/${luz.id}`, { diaVencimiento: 22, proveedor: 'Air-e S.A.S.' }, A.tok);
ok('editar Luz (día 22) → 200', x.s === 200 && x.j.diaVencimiento === 22 && x.j.proveedor === 'Air-e S.A.S.');
ok('editar Luz a categoría "Mercado" → 400', (await req('PATCH', `${S}/${luz.id}`, { categoriaId: cat.Mercado }, A.tok)).s === 400);
ok('inactivar Gas → 204', (await req('DELETE', `${S}/${gas.id}`, undefined, A.tok)).s === 204);
ok('  Gas ya no aparece', !(await req('GET', S, undefined, A.tok)).j.servicios.some((s: any) => s.nombre === 'Gas'));
ok('  y la categoría "Gas" ya se puede inactivar → 204', (await req('DELETE', `${C}/${cat.Gas}`, undefined, A.tok)).s === 204);

console.log('\n── Permisos (LECTOR)');
ok('LECTOR crea un servicio → 403', (await req('POST', S, { categoriaId: cat.Agua, nombre: 'Agua 2', diaVencimiento: 3 }, L.tok)).s === 403);
ok('LECTOR crea una categoría → 403', (await req('POST', C, { nombre: 'Hack', tipo: 'OTRO' }, L.tok)).s === 403);
ok('LECTOR lista servicios (gastos.ver) → 200', (await req('GET', S, undefined, L.tok)).s === 200);
ok('LECTOR lista categorías → 200', (await req('GET', C, undefined, L.tok)).s === 200);
ok('sin token → 401', (await req('GET', C)).s === 401);
ok('hogar ajeno → 403', (await req('GET', `/hogares/${crypto.randomUUID()}/categorias`, undefined, A.tok)).s === 403);
ok('categoriaId que no es uuid → 400', (await req('PATCH', `${C}/abc`, { nombre: 'x' }, A.tok)).s === 400);

const acciones = (await Auditoria.findAll({ where: { hogarId: H }, attributes: ['accion'], raw: true })).map((a) => a.accion);
const cuenta = (a: string) => acciones.filter((x) => x === a).length;
console.log('\nauditoría:', ['CREAR_CATEGORIA', 'REACTIVAR_CATEGORIA', 'EDITAR_CATEGORIA', 'INACTIVAR_CATEGORIA', 'CREAR_SERVICIO', 'EDITAR_SERVICIO', 'INACTIVAR_SERVICIO'].map((a) => `${a}=${cuenta(a)}`).join(' '));
ok('auditoría registrada', cuenta('CREAR_CATEGORIA') === 1 && cuenta('REACTIVAR_CATEGORIA') === 1 && cuenta('INACTIVAR_CATEGORIA') === 2 && cuenta('CREAR_SERVICIO') === 5 && cuenta('EDITAR_SERVICIO') === 1 && cuenta('INACTIVAR_SERVICIO') === 1);
console.log(`\nHOGAR=${H}\nFALLOS=${fallos}`);
await sequelize.close();
