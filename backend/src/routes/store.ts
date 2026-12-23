import { Router } from 'express';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { FileStore } from '../files/file-store.js';
import { currentUser, HttpError, requireUser } from '../http.js';
import type { PaymentProvider } from '../payments/provider.js';
import { SandboxProvider } from '../payments/sandbox.js';
import {
  createOrder,
  findInvitation,
  findOrder,
  getInvitationSettings,
  listTemplates,
  orderView,
  refreshOrder,
  saveInvitationSettings,
  saveInvitationRsvp,
  setActiveTemplate,
} from '../store.js';

/** Template catalogue, purchases and the wedding's chosen design. */
export function storeRoutes(
  db: Db,
  config: Config,
  provider: PaymentProvider,
  files: FileStore,
): Router {
  const router = Router();
  // Only the couple and their planner manage the invitation and pay for it.
  const manager = requireUser('couple', 'planner');

  router.get('/templates', manager, async (_req, res) => {
    const user = currentUser(res)!;
    res.json(await listTemplates(db, user.weddingId, user.role === 'couple'));
  });

  router.post('/orders', manager, async (req, res) => {
    const user = currentUser(res)!;
    const order = await createOrder(
      db,
      provider,
      config.orderTtlMinutes,
      {
        weddingId: user.weddingId,
        userId: user.userId,
        canUsePremium: user.role === 'couple',
      },
      String(req.body?.templateId ?? ''),
    );
    res.status(201).json(orderView(order, provider));
  });

  router.get('/orders/:id', manager, async (req, res) => {
    const order = await findOrder(db, orderId(req.params['id']), currentUser(res)!.weddingId);
    res.json(orderView(await refreshOrder(db, provider, order), provider));
  });

  // Test mode only: behave as if the buyer's bank had paid the order in full.
  router.post('/orders/:id/simulate-payment', manager, async (req, res) => {
    if (!(provider instanceof SandboxProvider)) {
      throw new HttpError(404, 'Not found.');
    }
    const order = await findOrder(db, orderId(req.params['id']), currentUser(res)!.weddingId);
    provider.simulatePayment(order.provider_ref ?? '', order.amount_cents, order.currency);
    res.json(orderView(await refreshOrder(db, provider, order), provider));
  });

  router.put('/weddings/current/template', manager, async (req, res) => {
    const user = currentUser(res)!;
    const canUsePremium = user.role === 'couple';
    await setActiveTemplate(
      db,
      user.weddingId,
      String(req.body?.templateId ?? ''),
      canUsePremium,
    );
    res.json(await listTemplates(db, user.weddingId, canUsePremium));
  });

  router.get('/weddings/current/invitation', manager, async (_req, res) => {
    res.json(await getInvitationSettings(db, currentUser(res)!.weddingId));
  });

  router.put('/weddings/current/invitation', manager, async (req, res) => {
    res.json(await saveInvitationSettings(db, files, currentUser(res)!.weddingId, req.body));
  });

  // Public: a guest's link grants access only to the fields needed by their invitation.
  router.get('/public/invitations/:token', async (req, res) => {
    res.json(await findInvitation(db, String(req.params['token'])));
  });

  router.post('/public/invitations/:token/rsvp', async (req, res) => {
    await saveInvitationRsvp(db, String(req.params['token']), req.body);
    res.status(204).end();
  });

  return router;
}

function orderId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(404, 'Order not found.');
  }
  return id;
}
