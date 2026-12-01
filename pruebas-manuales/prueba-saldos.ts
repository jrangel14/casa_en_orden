// Pruebas de saldos y liquidaciones (API + base). Se copia a src/ para ejecutarla:
//   cp pruebas-manuales/prueba-saldos.ts src/__ps.ts && node --env-file=.env --import tsx src/__ps.ts; rm src/__ps.ts
import { QueryTypes } from 'sequelize';
import { sequelize } from './db/sequelize.js';
import { Auditoria } from './models/index.js';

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
  const r = await req('POST', '/auth/registro', { correo: `prueba.saldo.${n.toLowerCase()}+${sufijo}@casaenorden.test`, contrasena: 'ClaveSegura123', nombres: n });
  return { tok: r.j.accessToken as string, id: r.j.perfil.id as string, nombre: n };
};
const crearHogar = async (nombre: string, duenio: any, otros: any[]) => {
  const h = (await req('POST', '/hogares', { nombre }, duenio.tok)).j.id as string;
  for (const u of otros) {
    const inv = (await req('POST', `/hogares/${h}/invitaciones`, {}, duenio.tok)).j;
    await req('POST', '/hogares/unirse', { codigo: inv.codigo }, u.tok);
  }
  const cats = Object.fromEntries(((await req('GET', `/hogares/${h}/categorias`, undefined, duenio.tok)).j as any[]).map((c) => [c.nombre, c.id]));
  return { id: h, cats };
};
const saldoDe = (s: any, u: any) => s.miembros.find((m: any) => m.usuarioId === u.id)?.saldoCop;

const A = await registrar('Ana'), B = await registrar('Beto'), C = await registrar('Caro');
const H = await crearHogar('Casa saldos', A, [B]);
const S = `/hogares/${H.id}/saldos`, L = `/hogares/${H.id}/liquidaciones`;

console.log('── 1. Gasto de 200.000 pagado por B (modo IGUAL)');
await req('POST', `/hogares/${H.id}/gastos`, { categoriaId: H.cats.Mercado, valorCop: 200000, fechaGasto: '2026-11-20' }, B.tok);
let x = await req('GET', S, undefined, A.tok);
ok('saldo A −100.000, B +100.000', saldoDe(x.j, A) === -100000 && saldoDe(x.j, B) === 100000, `A=${saldoDe(x.j, A)}, B=${saldoDe(x.j, B)}`);
const t = x.j.transferenciasSugeridas;
ok('sugerencia: A paga 100.000 a B (un solo pago)', t.length === 1 && t[0].deUsuarioId === A.id && t[0].paraUsuarioId === B.id && t[0].valorCop === 100000 && t[0].deNombres === 'Ana', JSON.stringify(t));
ok('resumen con formato COP', x.j.resumen === 'Ana le debe $100.000 a Beto', x.j.resumen);
ok('cada miembro trae pagado, leCorresponde, entregado y recibido', ['pagadoCop', 'leCorrespondeCop', 'entregadoCop', 'recibidoCop'].every((k) => k in x.j.miembros[0]));

console.log('\n── 2. A liquida 100.000 a B');
x = await req('POST', L, { paraUsuarioId: B.id, valorCop: 100000, nota: 'Nequi' }, A.tok);
ok('201 con la liquidación y los saldos actualizados', x.s === 201 && x.j.liquidacion.de.nombres === 'Ana' && x.j.liquidacion.para.nombres === 'Beto' && x.j.liquidacion.nota === 'Nequi');
ok('  ambos en 0 y "Están a paz y salvo", sin advertencia', saldoDe(x.j.saldos, A) === 0 && saldoDe(x.j.saldos, B) === 0 && x.j.saldos.resumen === 'Están a paz y salvo' && !x.j.advertencia, x.j.saldos.resumen);
ok('  fechaLiquidacion por defecto = hoy (Bogotá)', /^\d{4}-\d{2}-\d{2}$/.test(x.j.liquidacion.fechaLiquidacion), x.j.liquidacion.fechaLiquidacion);

console.log('\n── 3. Pago mayor que la deuda');
await req('POST', `/hogares/${H.id}/gastos`, { categoriaId: H.cats.Mercado, valorCop: 200000, fechaGasto: '2026-11-25' }, B.tok);
x = await req('POST', L, { paraUsuarioId: B.id, valorCop: 150000 }, A.tok);
const liqExceso = x.j.liquidacion;
ok('150.000 con deuda de 100.000 → 201 con advertencia', x.s === 201 && x.j.advertencia === 'El pago supera la deuda; ahora Beto le debe $50.000 a Ana', x.j.advertencia);
ok('  los saldos se invierten: A +50.000, B −50.000', saldoDe(x.j.saldos, A) === 50000 && saldoDe(x.j.saldos, B) === -50000);

console.log('\n── 4. Anular la liquidación');
ok('anular → 204', (await req('DELETE', `${L}/${liqExceso.id}`, undefined, A.tok)).s === 204);
x = await req('GET', S, undefined, A.tok);
ok('  el saldo vuelve: A −100.000, B +100.000', saldoDe(x.j, A) === -100000 && saldoDe(x.j, B) === 100000, `A=${saldoDe(x.j, A)}, B=${saldoDe(x.j, B)}`);
ok('  anularla otra vez → 404', (await req('DELETE', `${L}/${liqExceso.id}`, undefined, A.tok)).s === 404);
const aud = await Auditoria.findAll({ where: { hogarId: H.id }, attributes: ['accion'], raw: true });
ok('  auditoría CREAR_LIQUIDACION (2) y ANULAR_LIQUIDACION (1)', aud.filter((a) => a.accion === 'CREAR_LIQUIDACION').length === 2 && aud.filter((a) => a.accion === 'ANULAR_LIQUIDACION').length === 1);

console.log('\n── 5–6. Hogar con 3 miembros');
const H2 = await crearHogar('Casa de tres', A, [B, C]);
const L2 = `/hogares/${H2.id}/liquidaciones`, S2 = `/hogares/${H2.id}/saldos`;
x = await req('POST', L2, { deUsuarioId: A.id, paraUsuarioId: C.id, valorCop: 1000 }, B.tok);
ok('un MIEMBRO registra una liquidación entre otros dos → 403', x.s === 403, x.j?.mensaje);
const ajena = (await req('POST', L2, { deUsuarioId: B.id, paraUsuarioId: C.id, valorCop: 1000 }, A.tok)).j;
ok('el PROPIETARIO (miembros.gestionar) sí puede → 201', !!ajena?.liquidacion?.id);
ok('  B no puede anular una que no registró y sin liquidaciones.eliminar → 403', (await req('DELETE', `${L2}/${ajena.liquidacion.id}`, undefined, B.tok)).s === 403);
await req('DELETE', `${L2}/${ajena.liquidacion.id}`, undefined, A.tok);
// Gastos cruzados (IGUAL entre 3): A paga 90.000, B paga 30.001, C paga 15.000.
await req('POST', `/hogares/${H2.id}/gastos`, { categoriaId: H2.cats.Mercado, valorCop: 90000, fechaGasto: '2026-11-10' }, A.tok);
await req('POST', `/hogares/${H2.id}/gastos`, { categoriaId: H2.cats.Agua, valorCop: 30001, fechaGasto: '2026-11-11' }, B.tok);
await req('POST', `/hogares/${H2.id}/gastos`, { categoriaId: H2.cats.Otros, valorCop: 15000, fechaGasto: '2026-11-12' }, C.tok);
x = await req('GET', S2, undefined, A.tok);
const suma = x.j.miembros.reduce((s: number, m: any) => s + m.saldoCop, 0);
ok('la suma de los saldos es 0', suma === 0, x.j.miembros.map((m: any) => `${m.nombres}:${m.saldoCop}`).join(', '));
ok('transferencias sugeridas (≤ 2 pagos)', x.j.transferenciasSugeridas.length >= 1 && x.j.transferenciasSugeridas.length <= 2, x.j.resumen);
for (const tr of x.j.transferenciasSugeridas) {
  const quien = [A, B, C].find((u) => u.id === tr.deUsuarioId)!;
  await req('POST', L2, { paraUsuarioId: tr.paraUsuarioId, valorCop: tr.valorCop }, quien.tok);
}
x = await req('GET', S2, undefined, A.tok);
ok('pagar lo sugerido deja a los 3 en 0', x.j.miembros.every((m: any) => m.saldoCop === 0) && x.j.resumen === 'Están a paz y salvo', x.j.resumen);

console.log('\n── 7. Saldo mensual');
const H3 = await crearHogar('Casa mensual', A, [B]);
await req('POST', `/hogares/${H3.id}/gastos`, { categoriaId: H3.cats.Mercado, valorCop: 100000, fechaGasto: '2026-10-15' }, A.tok);
await req('POST', `/hogares/${H3.id}/gastos`, { categoriaId: H3.cats.Mercado, valorCop: 60000, fechaGasto: '2026-11-15' }, B.tok);
await req('POST', `/hogares/${H3.id}/liquidaciones`, { paraUsuarioId: A.id, valorCop: 20000, fechaLiquidacion: '2026-11-28' }, B.tok);
x = await req('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-09&hasta=2026-12`, undefined, A.tok);
const fila = (periodo: string, u: any) => x.j.periodos.find((p: any) => p.periodo === periodo).miembros.find((m: any) => m.usuarioId === u.id);
ok('4 periodos (sep–dic)', x.s === 200 && x.j.periodos.map((p: any) => p.periodo).join() === '2026-09,2026-10,2026-11,2026-12', x.j.periodos?.map((p: any) => p.periodo).join());
ok('  septiembre sin movimiento', fila('2026-09', A).movimientoCop === 0 && fila('2026-09', A).acumuladoCop === 0);
ok('  octubre: A +50.000, B −50.000 (acumulado igual)', fila('2026-10', A).movimientoCop === 50000 && fila('2026-10', B).acumuladoCop === -50000);
ok('  noviembre: A −50.000 (corresponde 30.000 + recibe 20.000), acumulado 0', fila('2026-11', A).movimientoCop === -50000 && fila('2026-11', A).recibidoCop === 20000 && fila('2026-11', A).acumuladoCop === 0, JSON.stringify(fila('2026-11', A)));
ok('  noviembre: B +50.000 (paga 60.000 − 30.000 + entrega 20.000), acumulado 0', fila('2026-11', B).movimientoCop === 50000 && fila('2026-11', B).acumuladoCop === 0);
ok('  diciembre: acumulado 0 = saldo actual de la vista', fila('2026-12', A).acumuladoCop === 0 && fila('2026-12', B).acumuladoCop === 0);
x = await req('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-11&hasta=2026-12`, undefined, A.tok);
ok('  desde noviembre: el acumulado parte del saldo de octubre', fila('2026-11', A).acumuladoCop === 0 && fila('2026-11', A).movimientoCop === -50000);
x = await req('GET', `/hogares/${H3.id}/saldos/mensual`, undefined, A.tok);
ok('  por defecto: últimos 6 meses', x.j.periodos.length === 6, `${x.j.desde} → ${x.j.hasta}`);
ok('  más de 24 meses → 400', (await req('GET', `/hogares/${H3.id}/saldos/mensual?desde=2024-01&hasta=2026-01`, undefined, A.tok)).s === 400);
ok('  desde > hasta → 400', (await req('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-12&hasta=2026-01`, undefined, A.tok)).s === 400);
const vista = (await sequelize.query<{ s: string }>('SELECT sum(abs(saldo_cop)) s FROM vw_saldos_miembros WHERE hogar_id = :h', { replacements: { h: H3.id }, type: QueryTypes.SELECT }))[0];
ok('  la vista confirma el acumulado de diciembre (todo en 0)', Number(vista?.s) === 0);

console.log('\n── 8. Validaciones');
ok('fecha futura → 400 FECHA_INVALIDA', (await req('POST', L, { paraUsuarioId: B.id, valorCop: 1000, fechaLiquidacion: '2026-12-31' }, A.tok)).j?.codigo === 'FECHA_INVALIDA');
x = await req('POST', L, { deUsuarioId: A.id, paraUsuarioId: A.id, valorCop: 1000 }, A.tok);
ok('mismo usuario en "de" y "para" → 400', x.s === 400 && x.j.codigo === 'LIQUIDACION_INVALIDA', x.j?.mensaje);
ok('valor 0 → 400', (await req('POST', L, { paraUsuarioId: B.id, valorCop: 0 }, A.tok)).s === 400);
ok('valor > 100.000.000 → 400', (await req('POST', L, { paraUsuarioId: B.id, valorCop: 100_000_001 }, A.tok)).s === 400);
ok('nota de 256 caracteres → 400', (await req('POST', L, { paraUsuarioId: B.id, valorCop: 1000, nota: 'x'.repeat(256) }, A.tok)).s === 400);
ok('para alguien que no es miembro → 400 MIEMBRO_INVALIDO', (await req('POST', L, { paraUsuarioId: C.id, valorCop: 1000 }, A.tok)).j?.codigo === 'MIEMBRO_INVALIDO');

console.log('\n── Listado');
x = await req('GET', `${L2}?limite=2`, undefined, A.tok);
ok('liquidaciones del hogar de 3 con nombres y paginación', x.s === 200 && x.j.paginacion.total >= 1 && x.j.items.every((i: any) => i.de.nombres && i.para.nombres), `total=${x.j.paginacion.total}`);
x = await req('GET', `${L}?desde=2026-11-01&hasta=2026-12-31&usuarioId=${B.id}`, undefined, A.tok);
ok('filtro por fechas y usuario (anuladas no aparecen)', x.j.paginacion.total === 1 && x.j.items[0].valorCop === 100000, `total=${x.j.paginacion.total}`);
const fechas = (await req('GET', `/hogares/${H3.id}/liquidaciones`, undefined, A.tok)).j.items.map((i: any) => i.fechaLiquidacion);
ok('orden por fecha desc', JSON.stringify(fechas) === JSON.stringify([...fechas].sort().reverse()));
ok('desde > hasta → 400', (await req('GET', `${L}?desde=2026-12-01&hasta=2026-11-01`, undefined, A.tok)).s === 400);

console.log(`\nSUFIJO=${sufijo}\nFALLOS=${fallos}`);
await sequelize.close();
