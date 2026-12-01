// Pruebas del módulo de gastos (API + base). Se copia a src/ para ejecutarla:
//   cp pruebas-manuales/prueba-gastos.ts src/__pg.ts && node --env-file=.env --import tsx src/__pg.ts; rm src/__pg.ts
import { QueryTypes } from 'sequelize';
import { sequelize } from './db/sequelize.js';
import { Auditoria, GastoReparto } from './models/index.js';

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
  const r = await req('POST', '/auth/registro', { correo: `prueba.gasto.${n.toLowerCase()}+${sufijo}@casaenorden.test`, contrasena: 'ClaveSegura123', nombres: n });
  return { tok: r.j.accessToken as string, id: r.j.perfil.id as string };
};
const repartoDe = (g: any) => Object.fromEntries(g.reparto.map((r: any) => [r.nombres, r.valorCop]));
const saldos = async (hogarId: string) =>
  Object.fromEntries(
    (await sequelize.query<{ usuario_id: string; saldo_cop: string }>(
      'SELECT usuario_id, saldo_cop FROM vw_saldos_miembros WHERE hogar_id = :hogarId',
      { replacements: { hogarId }, type: QueryTypes.SELECT },
    )).map((f) => [f.usuario_id, Number(f.saldo_cop)]),
  );

const A = await registrar('Ana'), B = await registrar('Beto'), L = await registrar('Lina'), X = await registrar('Xavi');
// Hogar H: A (propietario) + B (miembro) + L (lector), modo IGUAL.
const H = (await req('POST', '/hogares', { nombre: 'Casa gastos' }, A.tok)).j.id as string;
for (const [u, rolId] of [[B, 3], [L, 4]] as const) {
  const inv = (await req('POST', `/hogares/${H}/invitaciones`, { rolId }, A.tok)).j;
  await req('POST', '/hogares/unirse', { codigo: inv.codigo }, u.tok);
}
// El LECTOR no participa del reparto si tiene porcentaje; en IGUAL cuenta como miembro activo.
// Para que el reparto IGUAL sea entre A y B, L sale del hogar (se probó LECTOR → 403 antes).
const G = `/hogares/${H}/gastos`;
ok('LECTOR crea un gasto → 403', (await req('POST', G, { categoriaId: '00000000-0000-4000-8000-000000000000', valorCop: 1, fechaGasto: '2026-11-01' }, L.tok)).s === 403);
ok('LECTOR lista gastos (gastos.ver) → 200', (await req('GET', G, undefined, L.tok)).s === 200);
await req('POST', `/hogares/${H}/salir`, undefined, L.tok);

const cats = Object.fromEntries(((await req('GET', `/hogares/${H}/categorias`, undefined, A.tok)).j as any[]).map((c) => [c.nombre, c.id]));
const luz = (await req('POST', `/hogares/${H}/servicios-recurrentes`, { categoriaId: cats.Luz, nombre: 'Luz', proveedor: 'Air-e', diaVencimiento: 20 }, A.tok)).j;

console.log('── 1. Modo IGUAL (A y B)');
let x = await req('POST', G, { categoriaId: cats.Mercado, valorCop: 321501, fechaGasto: '2026-11-15', comercio: 'Éxito' }, A.tok);
const g1 = x.j;
ok('321.501 pagado por A → A 160.751, B 160.750', x.s === 201 && repartoDe(g1).Ana === 160751 && repartoDe(g1).Beto === 160750, JSON.stringify(repartoDe(g1)));
ok('  respuesta con categoría, pagadoPor (nombre) y periodo por defecto = mes de la fecha', g1.categoria.nombre === 'Mercado' && g1.pagadoPor.nombres === 'Ana' && g1.periodo === '2026-11' && g1.comercio === 'Éxito');

console.log('\n── 2. Modo PERSONALIZADO 60/40');
await req('PATCH', `/hogares/${H}`, { modoReparto: 'PERSONALIZADO' }, A.tok);
await req('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok);
x = await req('POST', G, { categoriaId: cats.Agua, valorCop: 100000, fechaGasto: '2026-11-18', pagadoPorId: B.id }, A.tok);
ok('100.000 → A 60.000, B 40.000 (pagadoPorId = B)', x.s === 201 && repartoDe(x.j).Ana === 60000 && repartoDe(x.j).Beto === 40000 && x.j.pagadoPor.nombres === 'Beto', JSON.stringify(repartoDe(x.j)));
await req('PATCH', `/hogares/${H}`, { modoReparto: 'IGUAL' }, A.tok);

console.log('\n── 3. Reparto manual');
x = await req('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 30000 }, { usuarioId: B.id, valorCop: 10000 }] }, A.tok);
ok('reparto que no suma el total → 400 REPARTO_INVALIDO', x.s === 400 && x.j.codigo === 'REPARTO_INVALIDO' && x.j.detalles.suma === 40000, x.j?.mensaje);
x = await req('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 25000 }, { usuarioId: A.id, valorCop: 25000 }] }, A.tok);
ok('reparto con un miembro repetido → 400', x.s === 400 && x.j.detalles?.tipo === 'REPETIDO');
x = await req('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: X.id, valorCop: 50000 }] }, A.tok);
ok('reparto con alguien que no es miembro → 400', x.s === 400 && x.j.detalles?.tipo === 'NO_ES_MIEMBRO');
x = await req('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 35000 }, { usuarioId: B.id, valorCop: 15000 }] }, A.tok);
ok('reparto manual válido → 201', x.s === 201 && repartoDe(x.j).Ana === 35000 && repartoDe(x.j).Beto === 15000);

console.log('\n── 4–5. Servicios y categorías');
x = await req('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 185000, fechaGasto: '2026-11-21' }, A.tok);
ok('gasto de Luz en 2026-11 → 201', x.s === 201 && x.j.servicio.nombre === 'Luz');
x = await req('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 10000, fechaGasto: '2026-11-25' }, B.tok);
ok('segundo gasto de Luz en 2026-11 → 409 GASTO_SERVICIO_DUPLICADO', x.s === 409 && x.j.codigo === 'GASTO_SERVICIO_DUPLICADO', x.j?.mensaje);
x = await req('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 10000, fechaGasto: '2026-11-25', periodo: '2026-10' }, A.tok);
ok('  Luz con periodo 2026-10 (otro mes) → 201', x.s === 201 && x.j.periodo === '2026-10');
x = await req('POST', G, { categoriaId: cats.Mercado, servicioRecurrenteId: luz.id, valorCop: 1000, fechaGasto: '2026-11-25', periodo: '2026-09' }, A.tok);
ok('servicio Luz con categoría Mercado → 400 SERVICIO_CATEGORIA_DISTINTA', x.s === 400 && x.j.codigo === 'SERVICIO_CATEGORIA_DISTINTA', x.j?.mensaje);
const H2 = (await req('POST', '/hogares', { nombre: 'Otro hogar' }, X.tok)).j.id as string;
const catOtro = ((await req('GET', `/hogares/${H2}/categorias`, undefined, X.tok)).j as any[])[0].id;
x = await req('POST', G, { categoriaId: catOtro, valorCop: 1000, fechaGasto: '2026-11-25' }, A.tok);
ok('categoría de otro hogar → 404', x.s === 404, x.j?.mensaje);

console.log('\n── Validaciones de entrada');
ok('fecha futura → 400 FECHA_INVALIDA', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2026-12-31' }, A.tok)).j?.codigo === 'FECHA_INVALIDA');
ok('fecha anterior a 2020 → 400', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2019-12-31' }, A.tok)).s === 400);
ok('fecha inexistente (2026-02-30) → 400', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2026-02-30' }, A.tok)).s === 400);
ok('valor con decimales → 400', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000.5, fechaGasto: '2026-11-01' }, A.tok)).s === 400);
ok('valor > 100.000.000 → 400', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 100_000_001, fechaGasto: '2026-11-01' }, A.tok)).s === 400);
ok('pagadoPorId que no es miembro → 400 PAGADOR_INVALIDO', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2026-11-01', pagadoPorId: X.id }, A.tok)).j?.codigo === 'PAGADOR_INVALIDO');
ok('campo no permitido (facturaUrl) → 400', (await req('POST', G, { categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2026-11-01', facturaUrl: 'x' }, A.tok)).s === 400);

console.log('\n── 6. Permisos de edición');
x = await req('PATCH', `${G}/${g1.id}`, { nota: 'cambio de B' }, B.tok);
ok('MIEMBRO edita un gasto de otro → 403', x.s === 403, x.j?.mensaje);
ok('MIEMBRO inactiva un gasto de otro → 403', (await req('DELETE', `${G}/${g1.id}`, undefined, B.tok)).s === 403);
const gB = (await req('POST', G, { categoriaId: cats.Otros, valorCop: 20000, fechaGasto: '2026-11-12' }, B.tok)).j;
x = await req('PATCH', `${G}/${gB.id}`, { nota: 'mío', comercio: 'Tienda' }, B.tok);
ok('MIEMBRO edita el suyo → 200', x.s === 200 && x.j.nota === 'mío' && x.j.comercio === 'Tienda');
ok('PROPIETARIO (editar_todos) edita el de B → 200', (await req('PATCH', `${G}/${gB.id}`, { nota: null }, A.tok)).j?.nota === null);

console.log('\n── Edición del reparto (UNIQUE con filas inactivas)');
x = await req('PATCH', `${G}/${gB.id}`, { reparto: [{ usuarioId: B.id, valorCop: 20000 }] }, A.tok);
ok('reparto solo a B → la fila de A pasa a estado -1', x.s === 200 && JSON.stringify(repartoDe(x.j)) === '{"Beto":20000}');
x = await req('PATCH', `${G}/${gB.id}`, { valorCop: 30001 }, A.tok);
ok('cambiar el valor → recalcula IGUAL y REACTIVA la fila de A (sin violar el UNIQUE)', x.s === 200 && repartoDe(x.j).Beto === 15001 && repartoDe(x.j).Ana === 15000, JSON.stringify(repartoDe(x.j)));
const filas = await GastoReparto.scope('todos').findAll({ where: { gastoId: gB.id }, attributes: ['usuarioId', 'estado'], raw: true });
ok('  siguen siendo 2 filas en gastos_reparto (ninguna duplicada)', filas.length === 2 && filas.every((f) => f.estado === 1));
const aud = await Auditoria.findOne({ where: { entidadId: gB.id, accion: 'EDITAR_GASTO' }, order: [['id', 'DESC']], raw: true });
ok('  auditoría EDITAR_GASTO con antes y después', (aud?.datos as any)?.antes?.valorCop === 20000 && (aud?.datos as any)?.despues?.valorCop === 30001);

console.log('\n── 7. Saldos (vw_saldos_miembros)');
const H3 = (await req('POST', '/hogares', { nombre: 'Casa saldos' }, A.tok)).j.id as string;
const inv3 = (await req('POST', `/hogares/${H3}/invitaciones`, {}, A.tok)).j;
await req('POST', '/hogares/unirse', { codigo: inv3.codigo }, B.tok);
const cat3 = ((await req('GET', `/hogares/${H3}/categorias`, undefined, A.tok)).j as any[]).find((c) => c.nombre === 'Mercado').id;
const gs = (await req('POST', `/hogares/${H3}/gastos`, { categoriaId: cat3, valorCop: 100000, fechaGasto: '2026-11-20' }, A.tok)).j;
let s = await saldos(H3);
ok('gasto de 100.000 pagado por A → A +50.000, B −50.000', s[A.id] === 50000 && s[B.id] === -50000, JSON.stringify(s));
await req('PATCH', `/hogares/${H3}/gastos/${gs.id}`, { valorCop: 200000 }, A.tok);
s = await saldos(H3);
ok('editar a 200.000 → A +100.000, B −100.000', s[A.id] === 100000 && s[B.id] === -100000, JSON.stringify(s));
ok('inactivar el gasto → 204', (await req('DELETE', `/hogares/${H3}/gastos/${gs.id}`, undefined, A.tok)).s === 204);
s = await saldos(H3);
ok('  saldos vuelven a 0', s[A.id] === 0 && s[B.id] === 0, JSON.stringify(s));
ok('  el gasto inactivo ya no se ve → 404', (await req('GET', `/hogares/${H3}/gastos/${gs.id}`, undefined, A.tok)).s === 404);
const repInactivos = await GastoReparto.scope('todos').count({ where: { gastoId: gs.id, estado: -1 } });
ok('  su reparto también quedó en estado -1', repInactivos === 2);

console.log('\n── 8. Listado, filtros, paginación y totales');
x = await req('GET', `${G}?periodo=2026-11`, undefined, A.tok);
const total11 = 321501 + 100000 + 50000 + 185000 + 30001;
ok('noviembre: 5 gastos activos y totalCop correcto', x.s === 200 && x.j.paginacion.total === 5 && x.j.totales.totalCop === total11, `total=${x.j.paginacion.total}, totalCop=${x.j.totales.totalCop}`);
const porCat = Object.fromEntries(x.j.totales.porCategoria.map((c: any) => [c.nombre, c.totalCop]));
ok('  totales por categoría', porCat.Mercado === 321501 && porCat.Agua === 100000 && porCat.Luz === 185000 && porCat.Otros === 80001, JSON.stringify(porCat));
const fechas = x.j.items.map((i: any) => i.fechaGasto);
ok('  orden por fecha_gasto desc', JSON.stringify(fechas) === JSON.stringify([...fechas].sort().reverse()), fechas.join(','));
ok('  cada item trae reparto, pagadoPor y categoría', x.j.items.every((i: any) => i.reparto.length > 0 && i.pagadoPor.nombres && i.categoria));
x = await req('GET', `${G}?periodo=2026-11&limite=2&pagina=2`, undefined, A.tok);
ok('paginación: página 2 de 2 en 2 → 2 items, total 5', x.j.items.length === 2 && x.j.paginacion.total === 5 && x.j.paginacion.pagina === 2);
x = await req('GET', `${G}?periodo=2026-11&pagina=3&limite=2`, undefined, A.tok);
ok('  página 3 → 1 item', x.j.items.length === 1);
x = await req('GET', `${G}?periodo=2026-11&tipo=SERVICIO`, undefined, A.tok);
ok('filtro tipo=SERVICIO → Agua y Luz; totales solo de esos', x.j.paginacion.total === 2 && x.j.totales.totalCop === 285000, `total=${x.j.paginacion.total}, totalCop=${x.j.totales.totalCop}`);
x = await req('GET', `${G}?periodo=2026-11&pagadoPorId=${B.id}`, undefined, A.tok);
ok('filtro pagadoPorId=B → 2 gastos (Agua y el de B)', x.j.paginacion.total === 2);
x = await req('GET', `${G}?periodo=2026-10&servicioRecurrenteId=${luz.id}`, undefined, A.tok);
ok('filtro servicio + periodo 2026-10 → 1', x.j.paginacion.total === 1 && x.j.items[0].servicio.nombre === 'Luz');
x = await req('GET', G, undefined, A.tok);
ok('sin periodo → mes actual en Bogotá', /^\d{4}-\d{2}$/.test(x.j.periodo), `periodo=${x.j.periodo}`);
ok('limite > 100 → 400', (await req('GET', `${G}?limite=101`, undefined, A.tok)).s === 400);
ok('parámetro de más en la query → 400', (await req('GET', `${G}?orden=asc`, undefined, A.tok)).s === 400);

console.log(`\nSUFIJO=${sufijo}\nFALLOS=${fallos}`);
await sequelize.close();
