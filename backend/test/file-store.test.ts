import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { memoryFileStore, r2FileStore, type R2BucketLike } from '../src/files/file-store.js';
import { moveDatabasePhotos } from '../src/invitation-photos.js';
import { createTestApi } from './helpers.js';

// A real 1×1 PNG.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const png = (name = 'photo.png') => ({ name, dataUrl: `data:image/png;base64,${PNG}` });
const keyOf = (url: string) => url.split('/').pop()!;

describe('photos kept in a file store (R2)', () => {
  const files = memoryFileStore();
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi({ files });
  });

  afterAll(() => api.db.close());

  it('puts the file in the store, not the database, and serves it from there', async () => {
    const admin = await api.signIn();
    const added = (await admin.post('/api/weddings/current/photos').send(png('Angkor.png')).expect(201))
      .body;

    const key = keyOf(added.url);
    expect(files.files.get(key)?.contentType).toBe('image/png');
    const row = await api.db.query<{ data: string | null }>(
      'SELECT data FROM invitation_photos WHERE key = $1',
      [key],
    );
    expect(row[0].data).toBeNull();

    const file = await request(api.app).get(added.url).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.from(file.body).equals(Buffer.from(PNG, 'base64'))).toBe(true);

    // Removing the photo deletes the file as well.
    await admin.delete(`/api/weddings/current/photos/${added.id}`).send({}).expect(204);
    expect(files.files.has(key)).toBe(false);
    await request(api.app).get(added.url).expect(404);
  });

  it('deletes design images the saved design no longer uses', async () => {
    const admin = await api.signIn();
    const kept = (await admin.post('/api/weddings/current/design-images').send(png('cover.png')).expect(201))
      .body.url;
    const dropped = (
      await admin.post('/api/weddings/current/design-images').send(png('old.png')).expect(201)
    ).body.url;
    // Only images older than the grace period are pruned.
    await api.db.query("UPDATE invitation_photos SET created_at = now() - interval '2 hours'");

    await admin.put('/api/weddings/current/invitation').send({ coverPhotoUrl: kept }).expect(200);
    expect(files.files.has(keyOf(kept))).toBe(true);
    expect(files.files.has(keyOf(dropped))).toBe(false);
  });

  it('still serves photos saved in the database before, and moves them to the store', async () => {
    const weddingId = (await api.db.query<{ id: number }>('SELECT id FROM weddings LIMIT 1'))[0].id;
    for (const key of ['legacy-photo-0001', 'legacy-photo-0002']) {
      await api.db.query(
        `INSERT INTO invitation_photos (wedding_id, key, name, content_type, data)
         VALUES ($1, $2, 'old.png', 'image/png', $3)`,
        [weddingId, key, PNG],
      );
    }
    await request(api.app).get('/api/public/invitation-photos/legacy-photo-0001').expect(200);
    expect((await request(api.app).get('/api/status/storage').expect(200)).body).toEqual({
      photoStorage: 'memory',
      photosInDatabase: 2,
      photosLeftToMove: 2,
    });

    expect(await moveDatabasePhotos(api.db, files, 1)).toBe(1);
    expect(await moveDatabasePhotos(api.db, files)).toBe(1);
    expect(await moveDatabasePhotos(api.db, files)).toBe(0);

    expect((await request(api.app).get('/api/status/storage').expect(200)).body).toMatchObject({
      photosLeftToMove: 0,
    });
    const left = await api.db.query(
      "SELECT 1 FROM invitation_photos WHERE key LIKE 'legacy-%' AND data IS NOT NULL",
    );
    expect(left).toHaveLength(0);
    const file = await request(api.app).get('/api/public/invitation-photos/legacy-photo-0002').expect(200);
    expect(Buffer.from(file.body).equals(Buffer.from(PNG, 'base64'))).toBe(true);
  });

  it('refuses the upload, and keeps no row, when the store is down', async () => {
    const broken = await createTestApi({
      files: {
        name: 'broken',
        put: () => Promise.reject(new Error('bucket unavailable')),
        get: () => Promise.resolve(null),
        delete: () => Promise.resolve(),
      },
    });
    try {
      const admin = await broken.signIn();
      await admin.post('/api/weddings/current/photos').send(png()).expect(503);
      expect((await broken.db.query('SELECT 1 FROM invitation_photos'))).toHaveLength(0);
    } finally {
      await broken.db.close();
    }
  });
});

describe('the storage status without a bucket', () => {
  it('says photos are saved in the database, with none to move', async () => {
    const api = await createTestApi();
    try {
      const admin = await api.signIn();
      await admin
        .post('/api/weddings/current/photos')
        .send({ name: 'a.png', dataUrl: `data:image/png;base64,${PNG}` })
        .expect(201);
      const status = await request(api.app).get('/api/status/storage').expect(200);
      expect(status.headers['cache-control']).toBe('no-store');
      expect(status.body).toEqual({ photoStorage: 'database', photosInDatabase: 1, photosLeftToMove: 0 });
    } finally {
      await api.db.close();
    }
  });
});

describe('the R2 file store', () => {
  it('saves files under one folder with their type', async () => {
    const objects = new Map<string, { bytes: Uint8Array; type?: string }>();
    const bucket: R2BucketLike = {
      async put(key, value, options) {
        objects.set(key, { bytes: Uint8Array.from(value), type: options?.httpMetadata?.contentType });
        return null;
      },
      async get(key) {
        const object = objects.get(key);
        return object
          ? {
              arrayBuffer: async () => object.bytes.slice().buffer as ArrayBuffer,
              httpMetadata: { contentType: object.type },
            }
          : null;
      },
      async delete(keys) {
        (Array.isArray(keys) ? keys : [keys]).forEach((key) => objects.delete(key));
      },
    };
    const store = r2FileStore(bucket);
    await store.put('abc', { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' });
    expect([...objects.keys()]).toEqual(['invitation-photos/abc']);

    const file = await store.get('abc');
    expect(file?.contentType).toBe('image/png');
    expect([...file!.bytes]).toEqual([1, 2, 3]);
    expect(await store.get('missing')).toBeNull();

    await store.delete(['abc']);
    expect(objects.size).toBe(0);
  });
});
