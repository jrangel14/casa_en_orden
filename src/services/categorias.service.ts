import type { Transaction } from 'sequelize';
import { sequelize, esViolacionUnica } from '../db/sequelize.js';
import { env } from '../config/env.js';
import { ESTADO } from '../constants/estado.js';
import { AppError, NoEncontradoError } from '../errors/app-error.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { categoriasRepository } from '../repositories/categorias.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import type { CrearCategoriaEntrada, EditarCategoriaEntrada } from '../schemas/categorias.schema.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';

const errorDuplicada = () => new AppError('Ya existe una categoría con ese nombre en el hogar', 409, 'CATEGORIA_DUPLICADA');

/** Bloquea el hogar (FOR UPDATE): la unicidad del nombre y el cupo no se rompen con peticiones simultáneas. */
async function bloquearHogar(hogarId: string, transaction: Transaction) {
  if (!(await hogaresRepository.bloquear(hogarId, transaction))) throw new NoEncontradoError('Hogar');
}

async function obtenerActivaOFallar(hogarId: string, categoriaId: string, transaction?: Transaction) {
  const categoria = await categoriasRepository.obtenerActiva(hogarId, categoriaId, { transaction });
  if (!categoria) throw new NoEncontradoError('Categoría', true);
  return categoria;
}

export const categoriasService = {
  async listar(hogarId: string) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    return categoriasRepository.listarActivas(hogarId);
  },

  /**
   * Crea la categoría, o REACTIVA una inactiva con el mismo nombre (sin distinguir mayúsculas).
   * `reactivada` le indica al controller si responder 200 (reactivada) o 201 (nueva).
   */
  async crear(hogarId: string, usuarioId: string, datos: CrearCategoriaEntrada, ctx: ContextoPeticion) {
    try {
      return await sequelize.transaction(async (transaction) => {
        await bloquearHogar(hogarId, transaction);

        const existente = await categoriasRepository.buscarPorNombre(hogarId, datos.nombre, { transaction });
        if (existente?.estado === ESTADO.ACTIVO) throw errorDuplicada();

        if ((await categoriasRepository.contarActivas(hogarId, { transaction })) >= env.MAX_CATEGORIAS_POR_HOGAR) {
          throw new AppError(
            `El hogar ya tiene ${env.MAX_CATEGORIAS_POR_HOGAR} categorías activas`,
            409,
            'LIMITE_CATEGORIAS',
            { maximo: env.MAX_CATEGORIAS_POR_HOGAR },
          );
        }

        const base = { entidad: 'categorias', hogarId, usuarioId, ip: ctx.ip };
        if (existente) {
          await categoriasRepository.reactivar(hogarId, existente.id, datos, { transaction });
          await auditoriaRepository.registrar(
            { ...base, accion: 'REACTIVAR_CATEGORIA', entidadId: existente.id, datos: { ...datos, tipoAnterior: existente.tipo } },
            { transaction },
          );
          return { reactivada: true, categoria: { id: existente.id, ...datos } };
        }

        const categoria = await categoriasRepository.crear({ hogarId, ...datos }, { transaction });
        await auditoriaRepository.registrar(
          { ...base, accion: 'CREAR_CATEGORIA', entidadId: categoria.id, datos: { ...datos } },
          { transaction },
        );
        return { reactivada: false, categoria };
      });
    } catch (error) {
      if (esViolacionUnica(error, 'categorias_nombre_unico')) throw errorDuplicada();
      throw error;
    }
  },

  async editar(hogarId: string, categoriaId: string, usuarioId: string, cambios: EditarCategoriaEntrada, ctx: ContextoPeticion) {
    try {
      return await sequelize.transaction(async (transaction) => {
        await bloquearHogar(hogarId, transaction);
        const antes = await obtenerActivaOFallar(hogarId, categoriaId, transaction);

        if (cambios.nombre !== undefined) {
          const otra = await categoriasRepository.buscarPorNombre(hogarId, cambios.nombre, { excluirId: categoriaId, transaction });
          if (otra?.estado === ESTADO.ACTIVO) throw errorDuplicada();
        }

        await categoriasRepository.actualizar(hogarId, categoriaId, cambios, { transaction });
        await auditoriaRepository.registrar(
          {
            accion: 'EDITAR_CATEGORIA',
            entidad: 'categorias',
            entidadId: categoriaId,
            hogarId,
            usuarioId,
            datos: { antes: { nombre: antes.nombre, icono: antes.icono }, cambios },
            ip: ctx.ip,
          },
          { transaction },
        );
        return (await categoriasRepository.obtenerActiva(hogarId, categoriaId, { transaction }))!;
      });
    } catch (error) {
      // Mismo nombre EXACTO que una categoría inactiva (el UNIQUE de la base incluye las inactivas).
      if (esViolacionUnica(error, 'categorias_nombre_unico')) {
        throw new AppError(
          'Ya existe una categoría inactiva con ese nombre. Créala de nuevo para reactivarla',
          409,
          'CATEGORIA_DUPLICADA',
        );
      }
      throw error;
    }
  },

  /** Borrado lógico. No se permite si algún servicio recurrente activo la usa; los gastos históricos la conservan. */
  async inactivar(hogarId: string, categoriaId: string, usuarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      await bloquearHogar(hogarId, transaction);
      const categoria = await obtenerActivaOFallar(hogarId, categoriaId, transaction);

      const servicios = await categoriasRepository.serviciosQueLaUsan(hogarId, categoriaId, { transaction });
      if (servicios.length > 0) {
        throw new AppError(
          `La categoría la usan ${servicios.length} servicio(s) recurrente(s) activo(s). Cámbialos de categoría o inactívalos primero`,
          409,
          'CATEGORIA_EN_USO',
          { servicios },
        );
      }

      await categoriasRepository.inactivar(hogarId, categoriaId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'INACTIVAR_CATEGORIA',
          entidad: 'categorias',
          entidadId: categoriaId,
          hogarId,
          usuarioId,
          datos: { nombre: categoria.nombre, tipo: categoria.tipo },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
  },
};
