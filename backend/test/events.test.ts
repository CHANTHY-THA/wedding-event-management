import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApi } from "./helpers.js";

describe("event API", () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeEach(async () => {
    api = await createTestApi();
  });

  afterEach(() => api.db.close());

  const details = {
    name: "Alex & Jamie",
    type: "Wedding",
    partnerOne: "Alex",
    partnerTwo: "Jamie",
    date: "2027-06-12",
    time: "15:00",
    venue: "Garden Hall",
    city: "Phnom Penh",
    venueAddress: "1 Garden Road",
    mapUrl: "https://maps.example.com/garden-hall",
    coverPhotoUrl: "/images/garden.jpg",
    programAgenda: [
      {
        date: "2027-06-12",
        programs: [{ name: "Welcome guests", time: "15:00" }],
      },
    ],
    rsvpDeadline: "2027-05-01",
  };

  it("supports wedding-scoped event CRUD, archive, restore, and managers", async () => {
    const agent = await api.signIn();
    const initial = await agent.get("/api/events").expect(200);
    expect(initial.body).toHaveLength(1);
    expect(initial.body[0]).toMatchObject({
      id: "seed-wedding",
      details: { partnerOne: "Simeng", partnerTwo: "Chanthy" },
      archived: false,
      managers: [],
    });

    const created = (await agent.post("/api/events").send(details).expect(201)).body;
    expect(created).toMatchObject({
      name: "Alex & Jamie",
      type: "Wedding",
      time: "15:00",
      coverPhotoUrl: "/images/garden.jpg",
      venueAddress: "1 Garden Road",
      mapUrl: "https://maps.example.com/garden-hall",
      programAgenda: [
        {
          date: "2027-06-12",
          programs: [{ name: "Welcome guests", time: "15:00" }],
        },
      ],
      details: {
        partnerOne: "Alex",
        partnerTwo: "Jamie",
        date: "2027-06-12",
        venue: "Garden Hall",
        city: "Phnom Penh",
        rsvpDeadline: "2027-05-01",
      },
      archived: false,
      managers: [],
    });
    expect(created.id).not.toBe("seed-wedding");

    const updated = await agent
      .put(`/api/events/${created.id}`)
      .send({ ...details, name: "Alex & Jamie Celebration", date: "2027-06-13" })
      .expect(200);
    expect(updated.body.name).toBe("Alex & Jamie Celebration");
    expect(updated.body.details.date).toBe("2027-06-13");
    expect(updated.body.programAgenda).toEqual(details.programAgenda);

    const managed = await agent
      .post(`/api/events/${created.id}/managers`)
      .send({ email: "  planner@example.com " })
      .expect(200);
    expect(managed.body.managers).toEqual(["planner@example.com"]);
    await agent
      .post(`/api/events/${created.id}/managers`)
      .send({ email: "planner@example.com" })
      .expect(409);
    const withoutManager = await agent
      .delete(`/api/events/${created.id}/managers`)
      .send({ email: "planner@example.com" })
      .expect(200);
    expect(withoutManager.body.managers).toEqual([]);

    await agent
      .patch(`/api/events/${created.id}/archive`)
      .send({ archived: true })
      .expect(200);
    await agent
      .patch("/api/events/seed-wedding/archive")
      .send({ archived: true })
      .expect(409);
    await agent
      .patch(`/api/events/${created.id}/archive`)
      .send({ archived: false })
      .expect(200);
    await agent.delete(`/api/events/${created.id}`).send({}).expect(204);

    const afterDelete = await agent.get("/api/events").expect(200);
    expect(afterDelete.body.map((event: { id: string }) => event.id)).toEqual([
      "seed-wedding",
    ]);
  });

  it("does not expose events belonging to another wedding", async () => {
    const [otherWedding] = await api.db.query<{ id: number }>(
      "INSERT INTO weddings (name) VALUES ($1) RETURNING id",
      ["Another wedding"],
    );
    await api.db.query(
      `INSERT INTO wedding_events
         (wedding_id, id, name, type, partner_one, partner_two, event_date, rsvp_deadline,
          time, venue, city)
       VALUES ($1, 'foreign-event', 'Private event', 'Wedding', 'A', 'B', '2027-06-12',
               '2027-05-01', '15:00', 'Private venue', 'Private city')`,
      [otherWedding.id],
    );

    const agent = await api.signIn();
    const events = await agent.get("/api/events").expect(200);
    expect(events.body.map((event: { id: string }) => event.id)).not.toContain(
      "foreign-event",
    );
    await agent
      .put("/api/events/foreign-event")
      .send(details)
      .expect(404);
    await agent.delete("/api/events/foreign-event").send({}).expect(404);
  });

  it("requires a couple or planner account and validates event fields", async () => {
    await request(api.app).get("/api/events").expect(401);
    const staff = await api.signIn("staff@vows.local", "vows-staff");
    await staff.get("/api/events").expect(403);

    const agent = await api.signIn();
    await agent
      .post("/api/events")
      .send({ ...details, date: "2027-02-31" })
      .expect(400);
    await agent
      .post("/api/events")
      .send({ ...details, mapUrl: "javascript:alert(1)" })
      .expect(400);
    await agent
      .post("/api/events")
      .send({ ...details, coverPhotoUrl: "blob:temporary-upload" })
      .expect(400);
    await agent
      .post("/api/events")
      .send({
        ...details,
        programAgenda: [{ date: "2027-06-12", programs: [{ name: "", time: "25:00" }] }],
      })
      .expect(400);
  });
});
