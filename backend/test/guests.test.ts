import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApi } from "./helpers.js";

describe("guest list API", () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeEach(async () => {
    api = await createTestApi();
  });

  afterEach(() => api.db.close());

  it("returns the guest list for a signed-in manager", async () => {
    const agent = await api.signIn();
    const { body } = await agent.get("/api/guests").expect(200);

    expect(body).toEqual(expect.any(Array));
  });

  it("requires authentication", async () => {
    await request(api.app).get("/api/guests").expect(401);
  });

  it("creates, updates, disables, and restores a guest with complete party details", async () => {
    const agent = await api.signIn();
    const details = {
      name: "Jamie Lee",
      nickname: "Jamie",
      group: "Family",
      tags: ["VIP"],
      phone: "+85512345678",
      email: "jamie@example.com",
      partySize: 4,
      plusOnes: 1,
      children: 1,
      side: "Bride",
      relationship: "Cousin",
      wish: "See you soon",
      note: "Vegetarian meal",
    };

    const createdResponse = await agent
      .post("/api/guests")
      .send(details)
      .expect(201);
    const created = createdResponse.body;
    expect(created).toMatchObject({
      ...details,
      initials: "JL",
      rsvp: "Pending",
      attendingCount: 0,
      checkedIn: false,
      tableId: null,
      disabledAt: null,
    });
    expect(created.invitationToken).toEqual(expect.any(String));

    const updatedResponse = await agent
      .put(`/api/guests/${created.id}`)
      .send({
        ...details,
        name: "Jamie Lee Updated",
        partySize: 3,
        plusOnes: 1,
        children: 1,
        rsvp: "Confirmed",
        invitationToken: "attempted-token-change",
      })
      .expect(200);
    expect(updatedResponse.body).toMatchObject({
      name: "Jamie Lee Updated",
      partySize: 3,
      plusOnes: 1,
      children: 1,
      side: "Bride",
      relationship: "Cousin",
      rsvp: "Pending",
      invitationToken: created.invitationToken,
    });

    const listResponse = await agent.get("/api/guests").expect(200);
    expect(listResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.id, name: "Jamie Lee Updated" }),
      ]),
    );
    await request(api.app)
      .get(`/api/public/invitations/${created.invitationToken}`)
      .expect(200);

    await request(api.app)
      .post(`/api/public/invitations/${created.invitationToken}/rsvp`)
      .send({ status: "Confirmed", attendees: 2, mealChoice: "Vegan" })
      .expect(204);
    const savedResponse = await agent.get("/api/guests").expect(200);
    expect(savedResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.id,
          rsvp: "Confirmed",
          attendingCount: 2,
          mealChoice: "Vegan",
        }),
      ]),
    );
    await request(api.app)
      .post(`/api/public/invitations/${created.invitationToken}/rsvp`)
      .send({ status: "Confirmed", attendees: 5, mealChoice: "Vegan" })
      .expect(400);

    await agent.delete(`/api/guests/${created.id}`).send({}).expect(204);
    const afterDelete = await agent.get("/api/guests").expect(200);
    expect(afterDelete.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: created.id })]),
    );
    const disabled = await agent.get("/api/guests?disabled=true").expect(200);
    expect(disabled.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.id,
          disabledAt: expect.any(String),
        }),
      ]),
    );
    await request(api.app)
      .get(`/api/public/invitations/${created.invitationToken}`)
      .expect(404);

    await agent.post(`/api/guests/${created.id}/restore`).send({}).expect(200);
    const restored = await agent.get("/api/guests").expect(200);
    expect(restored.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.id, disabledAt: null }),
      ]),
    );
    await request(api.app)
      .get(`/api/public/invitations/${created.invitationToken}`)
      .expect(200);
  });

  it("rejects party counts that exceed the invited guest count", async () => {
    const agent = await api.signIn();
    await agent
      .post("/api/guests")
      .send({ name: "Invalid Party", partySize: 2, plusOnes: 1, children: 2 })
      .expect(400);
  });

  it("imports multiple guests and disables them in one request", async () => {
    const agent = await api.signIn();
    const details = ["Jamie Lee", "Alex Morgan"].map((name) => ({
      name,
      partySize: 2,
      plusOnes: 1,
      children: 0,
      side: "Shared",
    }));
    const imported = await agent
      .post("/api/guests/import")
      .send({ guests: details })
      .expect(201);
    expect(imported.body).toHaveLength(2);
    expect(imported.body.map((guest: { name: string }) => guest.name)).toEqual([
      "Jamie Lee",
      "Alex Morgan",
    ]);

    const disabledResponse = await agent
      .post("/api/guests/bulk-delete")
      .send({ ids: imported.body.map((guest: { id: number }) => guest.id) })
      .expect(200);
    expect(disabledResponse.body).toEqual({ disabled: 2 });
    const disabled = await agent.get("/api/guests?disabled=true").expect(200);
    expect(disabled.body).toHaveLength(2);
  });
});
