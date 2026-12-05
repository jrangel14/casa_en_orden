import { randomUUID } from 'node:crypto';
import type { Transaction } from 'sequelize';
import { AppError } from '../errors/app-error.js';
import { codigosRepository, type TipoToken } from '../repositories/codigos.repository.js';
import { tiempoRepository } from '../repositories/tiempo.repository.js';
import { generarCodigoNumerico } from '../utils/codigos.js';
import { codigoCoincide, hashCodigo } from '../utils/tokens.js';

/** Reglas de los códigos de 6 dígitos (D-52). */
export const MAX_INTENTOS_CODIGO = 5;
export const SEGUNDOS_ENTRE_ENVIOS = 60;
export const MAX_CODIGOS_POR_HORA = 5;
export const VIGENCIA_MINUTOS: Record<TipoToken, number> = { VERIFICAR_CORREO: 24 * 60, RECUPERAR_CONTRASENA: 15 };

export type ResultadoCodigo = 'OK' | 'INVALIDO' | 'VENCIDO' | 'AGOTADO';

const HORA_MS = 60 * 60 * 1000;

export const codigosService = {
  /**
   * Emite un código nuevo de ese tipo y devuelve el código en claro (solo para enviarlo por correo).
   * Llamar dentro de una transacción con la fila del usuario bloqueada (usuariosRepository.bloquear), así
   * dos peticiones simultáneas no se saltan el límite por cuenta:
   * - menos de 60 s desde el último → 429 CODIGO_RECIENTE;
   * - 5 en la última hora → 429 DEMASIADOS_CODIGOS.
   * Invalida los anteriores del mismo tipo y guarda solo HMAC("<id>:<código>").
   */
  async emitir(usuarioId: string, tipo: TipoToken, transaction: Transaction): Promise<string> {
    const ahora = await tiempoRepository.ahora({ transaction });
    const emitidos = await codigosRepository.emitidosDesde(usuarioId, tipo, new Date(ahora.getTime() - HORA_MS), { transaction });

    const ultimo = emitidos[0];
    if (ultimo) {
      const segundos = Math.ceil(SEGUNDOS_ENTRE_ENVIOS - (ahora.getTime() - ultimo.getTime()) / 1000);
      if (segundos > 0) {
        throw new AppError(`Espera ${segundos} segundo(s) antes de pedir otro código`, 429, 'CODIGO_RECIENTE', {
          segundosRestantes: segundos,
        });
      }
    }
    if (emitidos.length >= MAX_CODIGOS_POR_HORA) {
      const masAntiguo = emitidos.at(-1)!;
      const segundos = Math.max(1, Math.ceil((masAntiguo.getTime() + HORA_MS - ahora.getTime()) / 1000));
      throw new AppError('Pediste demasiados códigos. Intenta más tarde', 429, 'DEMASIADOS_CODIGOS', {
        segundosRestantes: segundos,
      });
    }

    await codigosRepository.invalidarActivos(usuarioId, tipo, { transaction });
    const id = randomUUID();
    const codigo = generarCodigoNumerico();
    await codigosRepository.crear(
      { id, usuarioId, tipo, tokenHash: hashCodigo(id, codigo), expiraEn: new Date(ahora.getTime() + VIGENCIA_MINUTOS[tipo] * 60_000) },
      { transaction },
    );
    return codigo;
  },

  /**
   * Verifica el código contra el único activo de ese tipo (comparación en tiempo constante). Correcto: lo
   * marca usado. Incorrecto: suma un intento; el 5.º devuelve AGOTADO y desde ahí no se acepta ni el
   * correcto. El llamador decide qué responder; la transacción debe confirmarse también en los fallos
   * para que el intento quede contado.
   */
  async verificar(usuarioId: string, tipo: TipoToken, codigo: string, transaction: Transaction): Promise<ResultadoCodigo> {
    const vigente = await codigosRepository.bloquearVigente(usuarioId, tipo, transaction);
    if (!vigente) return 'INVALIDO';
    if (vigente.intentos >= MAX_INTENTOS_CODIGO) return 'AGOTADO';
    if (vigente.vencido) return 'VENCIDO';
    if (codigoCoincide(vigente.tokenHash, vigente.id, codigo)) {
      await codigosRepository.marcarUsado(vigente.id, { transaction });
      return 'OK';
    }
    const intentos = vigente.intentos + 1;
    await codigosRepository.registrarIntentoFallido(vigente.id, intentos, { transaction });
    return intentos >= MAX_INTENTOS_CODIGO ? 'AGOTADO' : 'INVALIDO';
  },
};
