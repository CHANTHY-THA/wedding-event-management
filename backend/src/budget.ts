import type { Db } from './db.js';
import { HttpError } from './http.js';

const MAX_AMOUNT = 999999999999.99;
const MAX_INTEGER = 2147483647;

export interface BudgetExpenseInput {
  name: string;
  vendorId: number | null;
  vendorName: string;
  category: string;
  estimated: number;
  paid: number;
  dueDate: string;
  notes: string;
}

export interface BudgetExpense extends BudgetExpenseInput {
  id: number;
}

export interface BudgetData {
  total: number;
  expenses: BudgetExpense[];
}

type BudgetExpenseRow = BudgetExpense;

function first<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new Error('The database returned no budget row.');
  }
  return row;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'Budget details are required.');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, maxLength: number, required = false): string {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field} must be text.`);
  }
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) {
    throw new HttpError(400, `${field} is required.`);
  }
  if (result.length > maxLength) {
    throw new HttpError(400, `${field} is too long.`);
  }
  return result;
}

function amount(value: unknown, field: string, allowZero: boolean): number {
  if (typeof value !== 'number') {
    throw new HttpError(400, `${field} must be a valid amount.`);
  }
  const result = value;
  if (
    !Number.isFinite(result) ||
    result > MAX_AMOUNT ||
    result < 0 ||
    (!allowZero && result === 0) ||
    Math.abs(result * 100 - Math.round(result * 100)) > 0.000001
  ) {
    throw new HttpError(400, `${field} must be a valid amount.`);
  }
  return result;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseBudgetTotal(value: unknown): number {
  return amount(object(value)['total'], 'Total budget', true);
}

export function parseBudgetExpense(value: unknown): BudgetExpenseInput {
  const input = object(value);
  const rawVendorId = input['vendorId'];
  let vendorId: number | null = null;
  if (rawVendorId !== undefined && rawVendorId !== null) {
    if (
      typeof rawVendorId !== 'number' ||
      !Number.isInteger(rawVendorId) ||
      rawVendorId <= 0 ||
      rawVendorId > MAX_INTEGER
    ) {
      throw new HttpError(400, 'Vendor is not valid.');
    }
    vendorId = rawVendorId;
  }

  const dueDate = text(input['dueDate'], 'Due date', 10);
  if (dueDate && !validDate(dueDate)) {
    throw new HttpError(400, 'Due date must be a valid calendar date.');
  }

  return {
    name: text(input['name'], 'Item name', 160, true),
    vendorId,
    vendorName: text(input['vendorName'], 'Vendor name', 120),
    category: text(input['category'], 'Category', 80, true),
    estimated: amount(input['estimated'], 'Estimated cost', false),
    paid: amount(input['paid'], 'Paid amount', true),
    dueDate,
    notes: text(input['notes'], 'Notes', 1000),
  };
}

export async function getBudget(db: Db, weddingId: number): Promise<BudgetData> {
  const [budget] = await db.query<{ total: number }>(
    `SELECT COALESCE(
       (SELECT total FROM wedding_budgets WHERE wedding_id = $1),
       0
     )::double precision AS total`,
    [weddingId],
  );
  return {
    total: budget?.total ?? 0,
    expenses: await listBudgetExpenses(db, weddingId),
  };
}

export async function setBudgetTotal(
  db: Db,
  weddingId: number,
  total: number,
): Promise<number> {
  const rows = await db.query<{ total: number }>(
    `INSERT INTO wedding_budgets (wedding_id, total)
     VALUES ($1, $2)
     ON CONFLICT (wedding_id)
     DO UPDATE SET total = EXCLUDED.total, updated_at = now()
     RETURNING total::double precision AS total`,
    [weddingId, total],
  );
  return first(rows).total;
}

const EXPENSE_COLUMNS = `
  id, name, vendor_id AS "vendorId", vendor_name AS "vendorName", category,
  estimated::double precision AS estimated,
  paid::double precision AS paid,
  COALESCE(due_date::text, '') AS "dueDate", notes`;

export function listBudgetExpenses(db: Db, weddingId: number): Promise<BudgetExpense[]> {
  return db.query<BudgetExpenseRow>(
    `SELECT ${EXPENSE_COLUMNS}
       FROM budget_expenses
      WHERE wedding_id = $1
      ORDER BY category, name, id`,
    [weddingId],
  );
}

async function budgetExpense(
  db: Db,
  weddingId: number,
  id: number,
): Promise<BudgetExpense> {
  const rows = await db.query<BudgetExpenseRow>(
    `SELECT ${EXPENSE_COLUMNS}
       FROM budget_expenses
      WHERE wedding_id = $1 AND id = $2`,
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Budget item not found.');
  }
  return first(rows);
}

export async function createBudgetExpense(
  db: Db,
  weddingId: number,
  input: BudgetExpenseInput,
): Promise<BudgetExpense> {
  const rows = await db.query<{ id: number }>(
    `INSERT INTO budget_expenses
       (wedding_id, name, vendor_id, vendor_name, category, estimated, paid, due_date, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      weddingId,
      input.name,
      input.vendorId,
      input.vendorName,
      input.category,
      input.estimated,
      input.paid,
      input.dueDate || null,
      input.notes,
    ],
  );
  return budgetExpense(db, weddingId, first(rows).id);
}

export async function updateBudgetExpense(
  db: Db,
  weddingId: number,
  id: number,
  input: BudgetExpenseInput,
): Promise<BudgetExpense> {
  const rows = await db.query<{ id: number }>(
    `UPDATE budget_expenses SET
       name = $3, vendor_id = $4, vendor_name = $5, category = $6, estimated = $7,
       paid = $8, due_date = $9, notes = $10, updated_at = now()
     WHERE id = $1 AND wedding_id = $2
     RETURNING id`,
    [
      id,
      weddingId,
      input.name,
      input.vendorId,
      input.vendorName,
      input.category,
      input.estimated,
      input.paid,
      input.dueDate || null,
      input.notes,
    ],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Budget item not found.');
  }
  return budgetExpense(db, weddingId, id);
}

export async function deleteBudgetExpense(
  db: Db,
  weddingId: number,
  id: number,
): Promise<void> {
  const rows = await db.query<{ id: number }>(
    'DELETE FROM budget_expenses WHERE id = $1 AND wedding_id = $2 RETURNING id',
    [id, weddingId],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Budget item not found.');
  }
}
