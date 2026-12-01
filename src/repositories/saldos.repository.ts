import { QueryTypes } from 'sequelize';
import { sequelize, type OpcionesTx } from '../db/sequelize.js';

export type SaldoMiembroDatos = {
  usuarioId: string;
  nombres: string | null;
  pagadoCop: number;
  leCorrespondeCop: number;
  entregadoCop: number;
  recibidoCop: number;
  saldoCop: number;
};

export type SaldoMensualFila = {
  periodo: string; // 'AAAA-MM'
  usuarioId: string;
  pagadoCop: number;
  leCorrespondeCop: number;
  entregadoCop: number;
  recibidoCop: number;
  movimientoCop: number;
  acumuladoCop: number;
};

// Los montos llegan de Postgres como bigint (texto): se convierten a number (seguros hasta 9·10^15).
const n = (v: unknown) => Number(v ?? 0);

export const saldosRepository = {
  /**
   * Saldo acumulado de cada miembro activo (vw_saldos_miembros): saldo > 0 → le deben; < 0 → debe.
   * saldo = pagado − le corresponde + entregado − recibido.
   */
  async porMiembro(hogarId: string, { transaction }: OpcionesTx = {}): Promise<SaldoMiembroDatos[]> {
    const filas = await sequelize.query<Record<string, unknown>>(
      `SELECT s.usuario_id, p.nombres, s.pagado_cop, s.le_corresponde_cop, s.entregado_cop, s.recibido_cop, s.saldo_cop
         FROM vw_saldos_miembros s
         LEFT JOIN perfiles p ON p.usuario_id = s.usuario_id
        WHERE s.hogar_id = :hogarId
        ORDER BY s.saldo_cop DESC, p.nombres`,
      { replacements: { hogarId }, type: QueryTypes.SELECT, transaction },
    );
    return filas.map((f) => ({
      usuarioId: f.usuario_id as string,
      nombres: (f.nombres as string | null) ?? null,
      pagadoCop: n(f.pagado_cop),
      leCorrespondeCop: n(f.le_corresponde_cop),
      entregadoCop: n(f.entregado_cop),
      recibidoCop: n(f.recibido_cop),
      saldoCop: n(f.saldo_cop),
    }));
  },

  /**
   * Movimiento por mes y saldo acumulado de cada miembro activo, de `desde` a `hasta` (primeros días de
   * mes, 'AAAA-MM-01'), en UNA consulta. Gastos por `periodo`; liquidaciones por el mes de
   * `fecha_liquidacion`. El acumulado parte del saldo de todo lo anterior a `desde`. Misma fórmula y
   * mismos filtros de estado que vw_saldos_miembros, así que en `hasta` = mes actual coincide con ella.
   */
  async mensual(hogarId: string, desde: string, hasta: string): Promise<SaldoMensualFila[]> {
    const filas = await sequelize.query<Record<string, unknown>>(
      `WITH meses AS (
         SELECT generate_series(CAST(:desde AS date), CAST(:hasta AS date), interval '1 month')::date AS mes
       ),
       miembros AS (
         SELECT usuario_id FROM miembros_hogar WHERE hogar_id = :hogarId AND estado = 1
       ),
       eventos AS (
         SELECT g.pagado_por_id AS usuario_id, g.periodo AS mes,
                g.valor_cop::bigint AS pagado, 0::bigint AS corresponde, 0::bigint AS entregado, 0::bigint AS recibido
           FROM gastos g
          WHERE g.hogar_id = :hogarId AND g.estado = 1 AND g.periodo <= CAST(:hasta AS date)
         UNION ALL
         SELECT r.usuario_id, g.periodo, 0, r.valor_cop, 0, 0
           FROM gastos_reparto r
           JOIN gastos g ON g.hogar_id = r.hogar_id AND g.id = r.gasto_id
          WHERE r.hogar_id = :hogarId AND r.estado = 1 AND g.estado = 1 AND g.periodo <= CAST(:hasta AS date)
         UNION ALL
         SELECT l.de_usuario_id, date_trunc('month', l.fecha_liquidacion)::date, 0, 0, l.valor_cop, 0
           FROM liquidaciones l
          WHERE l.hogar_id = :hogarId AND l.estado = 1
            AND l.fecha_liquidacion < CAST(:hasta AS date) + interval '1 month'
         UNION ALL
         SELECT l.para_usuario_id, date_trunc('month', l.fecha_liquidacion)::date, 0, 0, 0, l.valor_cop
           FROM liquidaciones l
          WHERE l.hogar_id = :hogarId AND l.estado = 1
            AND l.fecha_liquidacion < CAST(:hasta AS date) + interval '1 month'
       ),
       movimientos AS (
         SELECT usuario_id, mes, sum(pagado) AS pagado, sum(corresponde) AS corresponde,
                sum(entregado) AS entregado, sum(recibido) AS recibido,
                sum(pagado - corresponde + entregado - recibido) AS movimiento
           FROM eventos GROUP BY usuario_id, mes
       ),
       previo AS (
         SELECT usuario_id, sum(movimiento) AS saldo FROM movimientos
          WHERE mes < CAST(:desde AS date) GROUP BY usuario_id
       )
       SELECT to_char(m.mes, 'YYYY-MM') AS periodo, mi.usuario_id,
              COALESCE(mv.pagado, 0) AS pagado, COALESCE(mv.corresponde, 0) AS corresponde,
              COALESCE(mv.entregado, 0) AS entregado, COALESCE(mv.recibido, 0) AS recibido,
              COALESCE(mv.movimiento, 0) AS movimiento,
              COALESCE(p.saldo, 0)
                + sum(COALESCE(mv.movimiento, 0)) OVER (PARTITION BY mi.usuario_id ORDER BY m.mes) AS acumulado
         FROM meses m
        CROSS JOIN miembros mi
         LEFT JOIN movimientos mv ON mv.usuario_id = mi.usuario_id AND mv.mes = m.mes
         LEFT JOIN previo p ON p.usuario_id = mi.usuario_id
        ORDER BY m.mes, mi.usuario_id`,
      { replacements: { hogarId, desde, hasta }, type: QueryTypes.SELECT },
    );
    return filas.map((f) => ({
      periodo: f.periodo as string,
      usuarioId: f.usuario_id as string,
      pagadoCop: n(f.pagado),
      leCorrespondeCop: n(f.corresponde),
      entregadoCop: n(f.entregado),
      recibidoCop: n(f.recibido),
      movimientoCop: n(f.movimiento),
      acumuladoCop: n(f.acumulado),
    }));
  },
};
