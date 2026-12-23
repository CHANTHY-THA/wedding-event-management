import type { Db } from '../db.js';

/** A stored file's bytes and type. */
export interface StoredFile {
  bytes: Uint8Array;
  contentType: string;
}

/**
 * Where uploaded files (invitation photos and design images) keep their bytes, by key. The
 * database keeps what each file is (owner, name, type); the store keeps the file itself.
 */
export interface FileStore {
  /** Shown in logs: "r2", "database" or "memory". */
  readonly name: string;
  put(key: string, file: StoredFile): Promise<void>;
  /** The file, or null when there is none under this key. */
  get(key: string): Promise<StoredFile | null>;
  /** Deletes the files; a key without a file is ignored. */
  delete(keys: string[]): Promise<void>;
}

/** The part of a Cloudflare R2 bucket binding used here (see wrangler.jsonc, `FILES`). */
export interface R2BucketLike {
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<{
    arrayBuffer(): Promise<ArrayBuffer>;
    httpMetadata?: { contentType?: string };
  } | null>;
  delete(keys: string | string[]): Promise<void>;
}

/** Cloudflare R2: files live in a bucket, under `invitation-photos/<key>`. */
export function r2FileStore(bucket: R2BucketLike): FileStore {
  const path = (key: string) => `invitation-photos/${key}`;
  return {
    name: 'r2',
    async put(key, file) {
      await bucket.put(path(key), file.bytes, { httpMetadata: { contentType: file.contentType } });
    },
    async get(key) {
      const object = await bucket.get(path(key));
      if (!object) {
        return null;
      }
      return {
        bytes: new Uint8Array(await object.arrayBuffer()),
        contentType: object.httpMetadata?.contentType ?? 'application/octet-stream',
      };
    },
    async delete(keys) {
      if (keys.length) {
        await bucket.delete(keys.map(path));
      }
    },
  };
}

/**
 * The database itself, in the photo's own row (`invitation_photos.data`, as base64). Used where
 * no bucket is set up: local development, and production until R2 is connected.
 */
export function databaseFileStore(db: Db): FileStore {
  return {
    name: 'database',
    async put(key, file) {
      await db.query('UPDATE invitation_photos SET data = $2 WHERE key = $1', [
        key,
        Buffer.from(file.bytes).toString('base64'),
      ]);
    },
    async get(key) {
      const [row] = await db.query<{ contentType: string; data: string | null }>(
        'SELECT content_type AS "contentType", data FROM invitation_photos WHERE key = $1',
        [key],
      );
      return row?.data
        ? { contentType: row.contentType, bytes: Buffer.from(row.data, 'base64') }
        : null;
    },
    // The bytes go with the row, which the caller deletes.
    async delete() {},
  };
}

/** Kept in memory only: for tests and local previews. */
export function memoryFileStore(): FileStore & { readonly files: Map<string, StoredFile> } {
  const files = new Map<string, StoredFile>();
  return {
    name: 'memory',
    files,
    async put(key, file) {
      files.set(key, { bytes: Uint8Array.from(file.bytes), contentType: file.contentType });
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async delete(keys) {
      keys.forEach((key) => files.delete(key));
    },
  };
}
