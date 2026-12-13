/**
 * ORDER REPOSITORY - all SQL for orders lives here (parameterized queries only).
 */

import { pool, type Queryable } from "./db";
import type { OrderStatus } from "./orderStatus";

export interface OrderItem {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface StatusChange {
  from: OrderStatus | null;
  to: OrderStatus;
  changedBy: string;
  reason: string | null;
  at: string;
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  totalCents: number;
  currency: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
  history?: StatusChange[];
}

interface OrderRow {
  id: string;
  user_id: string;
  status: OrderStatus;
  total_cents: string; // pg returns BIGINT as a STRING (it may exceed JS's safe integer range)
  currency: string;
  created_at: Date;
  updated_at: Date;
}

interface ItemRow {
  order_id: string;
  product_id: string;
  product_name: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: string;
}

const ORDER_COLUMNS = "id, user_id, status, total_cents, currency, created_at, updated_at";

function toOrder(row: OrderRow, items: OrderItem[]): Order {
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    totalCents: Number(row.total_cents),
    currency: row.currency,
    items,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Loads the items of MANY orders in ONE query (avoids one query per order: "N+1"). */
async function loadItems(orderIds: string[], db: Queryable): Promise<Map<string, OrderItem[]>> {
  const byOrder = new Map<string, OrderItem[]>(orderIds.map((id) => [id, []]));
  if (orderIds.length === 0) return byOrder;

  const { rows } = await db.query<ItemRow>(
    `SELECT order_id, product_id, product_name, unit_price_cents, quantity, line_total_cents
     FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY product_name`,
    [orderIds],
  );
  for (const row of rows) {
    byOrder.get(row.order_id)?.push({
      productId: row.product_id,
      name: row.product_name,
      unitPriceCents: row.unit_price_cents,
      quantity: row.quantity,
      lineTotalCents: Number(row.line_total_cents),
    });
  }
  return byOrder;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const orderRepository = {
  /** Inserts the order row and ALL its items. Call inside a transaction. */
  async create(
    input: {
      userId: string;
      totalCents: number;
      items: { productId: string; name: string; priceCents: number; quantity: number }[];
    },
    db: Queryable,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO orders (user_id, total_cents) VALUES ($1, $2) RETURNING id`,
      [input.userId, input.totalCents],
    );
    const orderId = rows[0]!.id;

    // One INSERT for all items: unnest() turns parallel arrays into rows.
    // Still fully parameterized - arrays are passed as values, not glued into SQL.
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::int[], $5::int[])`,
      [
        orderId,
        input.items.map((item) => item.productId),
        input.items.map((item) => item.name),
        input.items.map((item) => item.priceCents),
        input.items.map((item) => item.quantity),
      ],
    );
    return orderId;
  },

  async addHistory(
    entry: {
      orderId: string;
      from: OrderStatus | null;
      to: OrderStatus;
      changedBy: string;
      reason?: string;
    },
    db: Queryable,
  ): Promise<void> {
    await db.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [entry.orderId, entry.from, entry.to, entry.changedBy, entry.reason ?? null],
    );
  },

  async findById(id: string, db: Queryable = pool): Promise<Order | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await db.query<OrderRow>(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`, [
      id,
    ]);
    if (!rows[0]) return null;

    const items = await loadItems([id], db);
    const history = await db.query<{
      from_status: OrderStatus | null;
      to_status: OrderStatus;
      changed_by: string;
      reason: string | null;
      created_at: Date;
    }>(
      `SELECT from_status, to_status, changed_by, reason, created_at
       FROM order_status_history WHERE order_id = $1 ORDER BY id`,
      [id],
    );

    return {
      ...toOrder(rows[0], items.get(id) ?? []),
      history: history.rows.map((h) => ({
        from: h.from_status,
        to: h.to_status,
        changedBy: h.changed_by,
        reason: h.reason,
        at: h.created_at.toISOString(),
      })),
    };
  },

  /**
   * Reads an order AND LOCKS ITS ROW until the transaction ends ("SELECT ... FOR
   * UPDATE"). If an admin ships the order while the user cancels it at the same
   * moment, the second transaction waits, then sees the NEW status and the state
   * machine rejects the now-invalid transition. Without the lock, both could pass.
   * This is PESSIMISTIC locking. (Optimistic locking would instead use a version
   * column: "UPDATE ... WHERE id = $1 AND version = $2" and retry on 0 rows.)
   */
  async findForUpdate(
    id: string,
    db: Queryable,
  ): Promise<{ id: string; userId: string; status: OrderStatus } | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await db.query<{ id: string; user_id: string; status: OrderStatus }>(
      `SELECT id, user_id, status FROM orders WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return rows[0] ? { id: rows[0].id, userId: rows[0].user_id, status: rows[0].status } : null;
  },

  async updateStatus(id: string, status: OrderStatus, db: Queryable): Promise<void> {
    await db.query(`UPDATE orders SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
  },

  async list(
    filter: { userId?: string; status?: OrderStatus; page: number; limit: number },
    db: Queryable = pool,
  ): Promise<{ orders: Order[]; total: number }> {
    // Build the WHERE clause from fixed fragments + numbered parameters.
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filter.userId) {
      params.push(filter.userId);
      conditions.push(`user_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [page, count] = await Promise.all([
      db.query<OrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM orders ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, filter.limit, (filter.page - 1) * filter.limit],
      ),
      db.query<{ count: string }>(`SELECT count(*) FROM orders ${where}`, params),
    ]);

    const items = await loadItems(
      page.rows.map((row) => row.id),
      db,
    );
    return {
      orders: page.rows.map((row) => toOrder(row, items.get(row.id) ?? [])),
      total: Number(count.rows[0]?.count ?? 0),
    };
  },
};
