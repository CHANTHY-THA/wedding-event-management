import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_INVITATION_PHOTOS } from '../src/invitation-photos.js';
import { createTestApi } from './helpers.js';

// A real 1×1 PNG, and a tiny file that starts like a JPEG.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]).toString(
  'base64',
);
const png = (name = 'photo.png') => ({ name, dataUrl: `data:image/png;base64,${PNG}` });
const GUEST_TOKEN = 'a7d4e2c9f0614b83';

describe('invitation photos', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi();
  });

  afterAll(() => api.db.close());

  const clearAlbum = () => api.db.query('DELETE FROM invitation_photos');

  it('saves the couple’s photos and shows them in every guest’s invitation', async () => {
    await clearAlbum();
    const admin = await api.signIn();
    expect((await admin.get('/api/weddings/current/photos').expect(200)).body).toEqual([]);

    const added = (await admin.post('/api/weddings/current/photos').send(png('Angkor.png')).expect(201))
      .body;
    expect(added).toEqual({
      id: expect.any(Number),
      name: 'Angkor.png',
      url: expect.stringMatching(/^\/api\/public\/invitation-photos\/[\w-]{16,}$/),
    });
    await admin
      .post('/api/weddings/current/photos')
      .send({ name: 'Beach.jpg', dataUrl: `data:image/jpeg;base64,${JPEG}` })
      .expect(201);

    const list = (await admin.get('/api/weddings/current/photos').expect(200)).body;
    expect(list.map((photo: { name: string }) => photo.name)).toEqual(['Angkor.png', 'Beach.jpg']);

    // The guest's invitation lists the same photos, without their file names.
    const invitation = (await request(api.app).get(`/api/public/invitations/${GUEST_TOKEN}`).expect(200))
      .body;
    expect(invitation.photos).toEqual(list.map(({ id, url }: { id: number; url: string }) => ({ id, url })));

    // Anyone with the address gets the file itself, cacheable for a year.
    const file = await request(api.app).get(added.url).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(file.body).equals(Buffer.from(PNG, 'base64'))).toBe(true);
  });

  it('removes a photo, and its address stops working', async () => {
    const admin = await api.signIn();
    const [first] = (await admin.get('/api/weddings/current/photos').expect(200)).body;
    await admin.delete(`/api/weddings/current/photos/${first.id}`).send({}).expect(204);
    await admin.delete(`/api/weddings/current/photos/${first.id}`).send({}).expect(404);
    await request(api.app).get(first.url).expect(404);
    expect((await admin.get('/api/weddings/current/photos').expect(200)).body).toHaveLength(1);
  });

  it(`holds at most ${MAX_INVITATION_PHOTOS} photos`, async () => {
    await clearAlbum();
    const admin = await api.signIn();
    for (let index = 0; index < MAX_INVITATION_PHOTOS; index++) {
      await admin.post('/api/weddings/current/photos').send(png(`p${index}.png`)).expect(201);
    }
    const full = await admin.post('/api/weddings/current/photos').send(png()).expect(409);
    expect(full.body.error).toContain('full');
  });

  it('lets the planner manage photos, but not helpers or visitors', async () => {
    await clearAlbum();
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    await planner.post('/api/weddings/current/photos').send(png()).expect(201);

    const helper = await api.signIn('helper@vows.local', 'vows-helper');
    await helper.get('/api/weddings/current/photos').expect(403);
    await helper.post('/api/weddings/current/photos').send(png()).expect(403);
    await request(api.app).post('/api/weddings/current/photos').send(png()).expect(401);
  });

  it('accepts only real JPG, PNG and WebP images with a name', async () => {
    const admin = await api.signIn();
    const post = (body: object) => admin.post('/api/weddings/current/photos').send(body);
    await post({ dataUrl: png().dataUrl }).expect(400);
    await post({ name: 'x'.repeat(201), dataUrl: png().dataUrl }).expect(400);
    await post({ name: 'a.gif', dataUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }).expect(400);
    await post({ name: 'a.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }).expect(400);
    // Says it is a JPEG, but the bytes are a PNG.
    await post({ name: 'fake.jpg', dataUrl: `data:image/jpeg;base64,${PNG}` }).expect(400);
    await post({ name: 'link.jpg', dataUrl: 'https://example.com/a.jpg' }).expect(400);
  });

  it("never shows or removes another wedding's photos", async () => {
    await clearAlbum();
    const [other] = await api.db.query<{ id: number }>(
      'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
      ['Other wedding'],
    );
    const [foreign] = await api.db.query<{ id: number }>(
      `INSERT INTO invitation_photos (wedding_id, key, name, content_type, data)
       VALUES ($1, 'foreign-photo-key-0001', 'Other couple.png', 'image/png', $2) RETURNING id`,
      [other.id, PNG],
    );
    const admin = await api.signIn();
    expect((await admin.get('/api/weddings/current/photos').expect(200)).body).toEqual([]);
    await admin.delete(`/api/weddings/current/photos/${foreign.id}`).send({}).expect(404);
    const invitation = (await request(api.app).get(`/api/public/invitations/${GUEST_TOKEN}`).expect(200))
      .body;
    expect(invitation.photos).toEqual([]);
  });

  it('stores design images apart from the album, and deletes them once the design stops using them', async () => {
    await clearAlbum();
    const admin = await api.signIn();
    const upload = async (name: string) =>
      (await admin.post('/api/weddings/current/design-images').send(png(name)).expect(201)).body
        .url as string;
    const cover = await upload('cover.png');
    const qr = await upload('qr.png');
    expect(cover).toMatch(/^\/api\/public\/invitation-photos\/[\w-]{16,}$/);
    // Not part of the album, so they never take an album place.
    expect((await admin.get('/api/weddings/current/photos').expect(200)).body).toEqual([]);
    for (let index = 0; index < MAX_INVITATION_PHOTOS; index++) {
      await admin.post('/api/weddings/current/photos').send(png(`p${index}.png`)).expect(201);
    }

    await admin
      .put('/api/weddings/current/invitation')
      .send({ coverPhotoUrl: cover, giftQrKhr: qr })
      .expect(200);
    const guest = (await request(api.app).get(`/api/public/invitations/${GUEST_TOKEN}`).expect(200)).body;
    expect(guest.settings).toMatchObject({ coverPhotoUrl: cover, giftQrKhr: qr });
    expect(guest.photos).toHaveLength(MAX_INVITATION_PHOTOS);
    await request(api.app).get(cover).expect(200);

    // Replace the cover and remove the QR code: the old files go once they are over an hour old
    // (newer ones may still be waiting, unsaved, in another tab).
    const newCover = await upload('new-cover.png');
    await api.db.query(
      "UPDATE invitation_photos SET created_at = now() - interval '2 hours' WHERE kind = 'design'",
    );
    const waiting = await upload('not-saved-yet.png');
    await admin
      .put('/api/weddings/current/invitation')
      .send({ coverPhotoUrl: newCover, giftQrKhr: '' })
      .expect(200);
    await request(api.app).get(cover).expect(404);
    await request(api.app).get(qr).expect(404);
    await request(api.app).get(newCover).expect(200);
    await request(api.app).get(waiting).expect(200);
    // The album is untouched.
    expect((await admin.get('/api/weddings/current/photos').expect(200)).body).toHaveLength(
      MAX_INVITATION_PHOTOS,
    );
    await admin.put('/api/weddings/current/invitation').send({ coverPhotoUrl: null }).expect(200);
  });

  it('checks design images like album photos, for managers only', async () => {
    const admin = await api.signIn();
    await admin
      .post('/api/weddings/current/design-images')
      .send({ name: 'fake.jpg', dataUrl: `data:image/jpeg;base64,${PNG}` })
      .expect(400);
    const helper = await api.signIn('helper@vows.local', 'vows-helper');
    await helper.post('/api/weddings/current/design-images').send(png()).expect(403);
    await request(api.app).post('/api/weddings/current/design-images').send(png()).expect(401);
    // The album's remove button cannot delete a design image.
    const [design] = await api.db.query<{ id: number }>(
      "SELECT id FROM invitation_photos WHERE kind = 'design' LIMIT 1",
    );
    await admin.delete(`/api/weddings/current/photos/${design.id}`).send({}).expect(404);
  });

  it('answers 404 for unknown photo addresses', async () => {
    await request(api.app).get('/api/public/invitation-photos/not-a-real-photo-key').expect(404);
    await request(api.app).get('/api/public/invitation-photos/x').expect(404);
  });
});
