import { expect } from 'vitest';
import type { Cliente } from './contexto.js';
import { hoyEnZona } from '../../src/utils/fechas.js';

export const CONTRASENA = 'ClaveSegura123';
let secuencia = 0;

export type Usuario = { id: string; nombre: string; correo: string; tok: string; refresh: string };
export type HogarCreado = { id: string; cats: Record<string, string> };

/** Correo único de prueba (en minúsculas, como lo guarda la API). */
export const correoPrueba = (nombre: string) => `prueba.${nombre.toLowerCase()}.${++secuencia}@casaenorden.test`;

/** Registra un usuario y devuelve sus tokens. */
export async function registrar(api: Cliente, nombre: string): Promise<Usuario> {
  const correo = correoPrueba(nombre);
  const r = await api('POST', '/auth/registro', { correo, contrasena: CONTRASENA, nombres: nombre, aceptaPoliticaDatos: true });
  expect(r.s, `registro de ${nombre}: ${JSON.stringify(r.j)}`).toBe(201);
  return { id: r.j.perfil.id, nombre, correo, tok: r.j.accessToken, refresh: r.j.refreshToken };
}

/** Inicia sesión y devuelve los tokens. */
export async function iniciarSesion(api: Cliente, u: Usuario) {
  const r = await api('POST', '/auth/login', { correo: u.correo, contrasena: CONTRASENA });
  expect(r.s).toBe(200);
  return r.j as { accessToken: string; refreshToken: string };
}

/** El dueño invita (rol 3 por defecto) y el usuario se une con el código. */
export async function unir(api: Cliente, hogarId: string, duenio: Usuario, u: Usuario, rolId = 3) {
  const inv = await api('POST', `/hogares/${hogarId}/invitaciones`, { rolId }, duenio.tok);
  expect(inv.s).toBe(201);
  const r = await api('POST', '/hogares/unirse', { codigo: inv.j.codigo }, u.tok);
  expect(r.s, `unirse: ${JSON.stringify(r.j)}`).toBe(200);
}

/** Crea un hogar, une a los demás y devuelve el id y sus categorías por nombre. */
export async function crearHogar(api: Cliente, duenio: Usuario, nombre: string, otros: Usuario[] = []): Promise<HogarCreado> {
  const r = await api('POST', '/hogares', { nombre }, duenio.tok);
  expect(r.s, `crear hogar: ${JSON.stringify(r.j)}`).toBe(201);
  for (const u of otros) await unir(api, r.j.id, duenio, u);
  const cats = Object.fromEntries(((await api('GET', `/hogares/${r.j.id}/categorias`, undefined, duenio.tok)).j as any[]).map((c) => [c.nombre, c.id]));
  return { id: r.j.id, cats };
}

export async function crearServicio(api: Cliente, hogarId: string, tok: string, cuerpo: object) {
  const r = await api('POST', `/hogares/${hogarId}/servicios-recurrentes`, cuerpo, tok);
  expect(r.s, `crear servicio: ${JSON.stringify(r.j)}`).toBe(201);
  return r.j;
}

export async function crearGasto(api: Cliente, hogarId: string, tok: string, cuerpo: object) {
  const r = await api('POST', `/hogares/${hogarId}/gastos`, cuerpo, tok);
  expect(r.s, `crear gasto: ${JSON.stringify(r.j)}`).toBe(201);
  return r.j;
}

/** Hoy y mañana en Bogotá ('AAAA-MM-DD'), para fechas que no dependan del día en que corra el CI. */
export function hoyYManana() {
  const hoy = hoyEnZona('America/Bogota');
  const manana = new Date(`${hoy}T12:00:00Z`);
  manana.setUTCDate(manana.getUTCDate() + 1);
  return { hoy, manana: manana.toISOString().slice(0, 10) };
}
