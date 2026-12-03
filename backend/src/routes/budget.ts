import { Router } from 'express';
import type { Db } from '../db.js';
import {
  createBudgetExpense,
  deleteBudgetExpense,
  getBudget,
  parseBudgetExpense,
  parseBudgetTotal,
  setBudgetTotal,
  updateBudgetExpense,
} from '../budget.js';
import { currentUser, HttpError, requireUser } from '../http.js';

const MAX_INTEGER = 2147483647;

/** Wedding-scoped budget totals and expenses for the couple and planner. */
export function budgetRoutes(db: Db): Router {
  const router = Router();
  const manager = requireUser('couple', 'planner');

  router.get('/budget', manager, async (_req, res) => {
    res.json(await getBudget(db, currentUser(res)!.weddingId));
  });

  router.put('/budget', manager, async (req, res) => {
    const total = await setBudgetTotal(
      db,
      currentUser(res)!.weddingId,
      parseBudgetTotal(req.body),
    );
    res.json({ total });
  });

  router.post('/budget/expenses', manager, async (req, res) => {
    const expense = await createBudgetExpense(
      db,
      currentUser(res)!.weddingId,
      parseBudgetExpense(req.body),
    );
    res.status(201).json(expense);
  });

  router.put('/budget/expenses/:id', manager, async (req, res) => {
    res.json(
      await updateBudgetExpense(
        db,
        currentUser(res)!.weddingId,
        budgetExpenseId(req.params['id']),
        parseBudgetExpense(req.body),
      ),
    );
  });

  router.delete('/budget/expenses/:id', manager, async (req, res) => {
    await deleteBudgetExpense(
      db,
      currentUser(res)!.weddingId,
      budgetExpenseId(req.params['id']),
    );
    res.status(204).end();
  });

  return router;
}

function budgetExpenseId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > MAX_INTEGER) {
    throw new HttpError(404, 'Budget item not found.');
  }
  return id;
}
