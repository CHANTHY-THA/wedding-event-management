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
      .send({ status: "Confirmed", attendees: 2, mealChoice: "Vegan", wish: "See you soon" })
      .expect(204);
    const savedResponse = await agent.get("/api/guests").expect(200);
    expect(savedResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.id,
          rsvp: "Confirmed",
          attendingCount: 2,
          mealChoice: "Vegan",
          wish: "See you soon",
        }),
      ]),
    );
    await request(api.app)
      .post(`/api/public/invitations/${created.invitationToken}/rsvp`)
      .send({ status: "Confirmed", attendees: 5, mealChoice: "Vegan", wish: "Congratulations!" })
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

  it("accepts a decline with zero attendees and keeps the guest's wish", async () => {
    const agent = await api.signIn();
    const created = (
      await agent
        .post("/api/guests")
        .send({
          name: "Decline Tester",
          partySize: 2,
          plusOnes: 1,
          children: 0,
          side: "Shared",
        })
        .expect(201)
    ).body;
    const rsvpUrl = `/api/public/invitations/${created.invitationToken}/rsvp`;
    const findGuest = async () => {
      const { body } = await agent.get("/api/guests").expect(200);
      return body.find((guest: { id: number }) => guest.id === created.id);
    };

    // First confirm with a meal, then change to a decline
    await request(api.app)
      .post(rsvpUrl)
      .send({ status: "Confirmed", attendees: 2, mealChoice: "Vegan" })
      .expect(204);

    await request(api.app)
      .post(rsvpUrl)
      .send({
        status: "Declined",
        attendees: 0,
        mealChoice: "",
        wish: "Congratulations!",
      })
      .expect(204);
    expect(await findGuest()).toMatchObject({
      rsvp: "Declined",
      attendingCount: 0,
      mealChoice: "",
      tableId: null,
      wish: "Congratulations!",
    });

    // The invitation page gets the saved wish back
    const publicResponse = await request(api.app)
      .get(`/api/public/invitations/${created.invitationToken}`)
      .expect(200);
    expect(publicResponse.body.guest.wish).toBe("Congratulations!");

    // A reply from an older page (no wish field) must not erase the saved wish
    await request(api.app)
      .post(rsvpUrl)
      .send({ status: "Declined", attendees: 0, mealChoice: "" })
      .expect(204);
    expect(await findGuest()).toMatchObject({ wish: "Congratulations!" });

    // Wishes are cut to 500 characters
    await request(api.app)
      .post(rsvpUrl)
      .send({
        status: "Declined",
        attendees: 0,
        mealChoice: "",
        wish: "a".repeat(600),
      })
      .expect(204);
    expect((await findGuest()).wish).toHaveLength(500);

    // Bad requests are still rejected
    await request(api.app)
      .post(rsvpUrl)
      .send({ status: "Maybe", attendees: 1, mealChoice: "" })
      .expect(400);
    await request(api.app)
      .post(rsvpUrl)
      .send({ status: "Confirmed", attendees: 0, mealChoice: "Vegan" })
      .expect(400);
  });

  it("rejects party counts that exceed the invited guest count", async () => {
    const agent = await api.signIn();
    await agent
      .post("/api/guests")
      .send({ name: "Invalid Party", partySize: 2, plusOnes: 1, children: 2 })
      .expect(400);
  });

  it("saves the invitation language and shows it on the public invitation", async () => {
    const agent = await api.signIn();
    const created = (
      await agent.post("/api/guests").send({ name: "Sok Dara", language: "km" }).expect(201)
    ).body;
    expect(created.language).toBe("km");

    const publicResponse = await request(api.app)
      .get(`/api/public/invitations/${created.invitationToken}`)
      .expect(200);
    expect(publicResponse.body.guest.language).toBe("km");

    const defaulted = (
      await agent.post("/api/guests").send({ name: "No Language" }).expect(201)
    ).body;
    expect(defaulted.language).toBe("");

    await agent.post("/api/guests").send({ name: "Bad", language: "fr" }).expect(400);
  });

  it("renames and deletes groups and tags across guests", async () => {
    const agent = await api.signIn();
    const make = (name: string, group: string, tags: string[]) =>
      agent.post("/api/guests").send({ name, group, tags }).expect(201);
    const one = (await make("One", "Work", ["VIP", "Team"])).body;
    const two = (await make("Two", "Work", ["Team", "Old friends"])).body;
    const other = (await make("Other", "Family", ["VIP"])).body;
    const find = async (id: number) => {
      const { body } = await agent.get("/api/guests").expect(200);
      return body.find((guest: { id: number }) => guest.id === id);
    };

    // Rename a group: only guests in that group change
    const renamed = await agent
      .post("/api/guests/labels")
      .send({ kind: "group", from: "Work", to: "CKSN team" })
      .expect(200);
    expect(renamed.body).toHaveLength(2);
    expect((await find(one.id)).group).toBe("CKSN team");
    expect((await find(other.id)).group).toBe("Family");

    // Rename a tag onto one a guest already has: the two merge, nothing is duplicated
    await agent
      .post("/api/guests/labels")
      .send({ kind: "tag", from: "Old friends", to: "Team" })
      .expect(200);
    expect((await find(two.id)).tags).toEqual(["Team"]);

    // Delete a tag
    await agent.post("/api/guests/labels").send({ kind: "tag", from: "VIP", to: "" }).expect(200);
    expect((await find(one.id)).tags).toEqual(["Team"]);
    expect((await find(other.id)).tags).toEqual([]);

    // Delete a group
    await agent.post("/api/guests/labels").send({ kind: "group", from: "Family" }).expect(200);
    expect((await find(other.id)).group).toBe("");

    // Bad requests
    await agent.post("/api/guests/labels").send({ kind: "side", from: "x" }).expect(400);
    await agent.post("/api/guests/labels").send({ kind: "tag", from: "" }).expect(400);
    await request(api.app)
      .post("/api/guests/labels")
      .send({ kind: "tag", from: "Team", to: "X" })
      .expect(401);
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
