// tests/stack/storage.mjs
//
// The part of the gateway that stands in for Supabase Storage (/storage/v1). Object metadata
// lives in storage.objects and every access check is a real query run as the caller, so the
// storage policies of the project decide who may upload, download and sign, as in production.
// The bytes themselves are kept in memory for the lifetime of the stack.
//
// Supported: upload (POST /object/<bucket>/<path>, multipart or raw body, x-upsert),
// authenticated download (GET /object/<bucket>/<path> and /object/authenticated/...), public
// download (GET /object/public/...), signed URLs (POST /object/sign/... and GET with ?token=).
//
// Error bodies and status codes follow supabase/storage (src/internal/errors/codes.ts and
// src/http/error-handler.ts): the body carries { statusCode, error, message } and the HTTP status
// is 400 for every client error (500 for server errors), whatever statusCode says. A duplicate
// upload is therefore HTTP 400 with statusCode "409" and error "Duplicate".

import { randomUUID, createHash } from 'node:crypto';
import * as jwt from './jwt.mjs';

export class StorageError extends Error {
  constructor(statusCode, code, message, error) {
    super(message);
    this.name = 'StorageError';
    this.httpStatus = statusCode === 500 ? 500 : 400; // storage's legacy rule, still the default
    this.body = { statusCode: String(statusCode), error: error || code, message, code };
  }
}

const ERRORS = {
  noSuchBucket: () => new StorageError(404, 'NoSuchBucket', 'Bucket not found', 'Bucket not found'),
  noSuchKey: () => new StorageError(404, 'NoSuchKey', 'Object not found', 'not_found'),
  accessDenied: (message) => new StorageError(403, 'AccessDenied', message || 'Access denied', 'Unauthorized'),
  duplicate: () => new StorageError(409, 'ResourceAlreadyExists', 'The resource already exists', 'Duplicate'),
  invalidKey: (key) => new StorageError(400, 'InvalidKey', `Invalid key: ${key}`),
  invalidJwt: (message) => new StorageError(400, 'InvalidJWT', message || 'Invalid JWT'),
  invalidSignature: (message) => new StorageError(400, 'InvalidSignature', message || 'Invalid signature'),
  invalidRequest: (message) => new StorageError(400, 'InvalidRequest', message),
  tooLarge: () => new StorageError(413, 'EntityTooLarge', 'The object exceeded the maximum allowed size', 'Payload too large'),
  invalidMime: (type) => new StorageError(415, 'InvalidMimeType', `mime type ${type} is not supported`, 'invalid_mime_type'),
  unsupported: (what) => new StorageError(400, 'NotSupported', `tests/stack gateway does not support ${what}`),
};

// Same rule as supabase/storage isValidKey
const VALID_KEY = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/;

function fromDatabaseError(error) {
  if (error instanceof StorageError) return error;
  switch (error.code) {
    case '42501': return ERRORS.accessDenied('new row violates row-level security policy');
    case '23505': return ERRORS.duplicate();
    case '23503': return new StorageError(404, 'InvalidRequest', 'The related resource does not exist');
    default: return new StorageError(500, 'DatabaseError', error.message || 'Database error');
  }
}

/**
 * Minimal multipart/form-data reader. Returns [{ name, filename, contentType, data: Buffer }].
 */
export function parseMultipart(body, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!match) throw ERRORS.invalidRequest('multipart body without a boundary');
  const delimiter = Buffer.from('--' + (match[1] || match[2]).trim());
  const parts = [];
  let position = body.indexOf(delimiter);
  while (position !== -1) {
    let start = position + delimiter.length;
    if (body[start] === 0x2d && body[start + 1] === 0x2d) break; // closing "--boundary--"
    if (body[start] === 0x0d) start += 2; // CRLF after the boundary line
    const next = body.indexOf(delimiter, start);
    if (next === -1) break;
    const headerEnd = body.indexOf('\r\n\r\n', start);
    if (headerEnd === -1 || headerEnd > next) throw ERRORS.invalidRequest('malformed multipart body');
    const headers = {};
    for (const line of body.subarray(start, headerEnd).toString('utf8').split('\r\n')) {
      const colon = line.indexOf(':');
      if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
    const disposition = headers['content-disposition'] || '';
    const name = /\bname="([^"]*)"/.exec(disposition);
    const filename = /\bfilename="([^"]*)"/.exec(disposition);
    parts.push({
      name: name ? name[1] : '',
      filename: filename ? filename[1] : undefined,
      contentType: headers['content-type'],
      data: body.subarray(headerEnd + 4, next - 2), // minus the CRLF before the next boundary
    });
    position = next;
  }
  return parts;
}

/**
 * @param {object} deps
 *   secret     JWT secret used to sign and verify signed URLs
 *   adminPool  superuser pool (bucket lookups, serving a signed or public object)
 *   asCaller   (auth, { readOnly }, fn(client)) => runs fn in a transaction as the caller's role
 * @returns {{ files: Map, handle: (request) => Promise<{ status, headers, body }> }}
 */
export function createStorage({ secret, adminPool, asCaller }) {
  /** bucket/name -> { data: Buffer, contentType, cacheControl, etag, lastModified } */
  const files = new Map();

  const json = (status, body) => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) });

  async function findBucket(bucketId) {
    const { rows } = await adminPool.query('select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1', [bucketId]);
    if (!rows.length) throw ERRORS.noSuchBucket();
    return rows[0];
  }

  // Can the caller see this object? Runs under row-level security.
  async function findObjectAsCaller(auth, bucketId, name) {
    try {
      return await asCaller(auth, { readOnly: true }, async (client) => {
        const { rows } = await client.query('select id from storage.objects where bucket_id = $1 and name = $2', [bucketId, name]);
        if (!rows.length) throw ERRORS.noSuchKey();
        return rows[0];
      });
    } catch (e) {
      throw fromDatabaseError(e);
    }
  }

  function serve(key, { download } = {}) {
    const file = files.get(key);
    if (!file) throw ERRORS.noSuchKey();
    const headers = {
      'Content-Type': file.contentType,
      'Cache-Control': file.cacheControl,
      ETag: file.etag,
      'Last-Modified': file.lastModified.toUTCString(),
      'Content-Length': String(file.data.length),
    };
    if (download !== null && download !== undefined) {
      headers['Content-Disposition'] = download ? `attachment; filename="${encodeURIComponent(download)}"` : 'attachment';
    }
    return { status: 200, headers, body: file.data };
  }

  async function upload(request, auth, bucketId, name) {
    const bucket = await findBucket(bucketId);
    if (!name || !VALID_KEY.test(name)) throw ERRORS.invalidKey(name);

    let data;
    let contentType;
    let cacheControl = 'no-cache';
    let userMetadata = null;
    const requestType = String(request.headers['content-type'] || '');
    if (requestType.toLowerCase().startsWith('multipart/form-data')) {
      // supabase-js with a Blob or File: fields "cacheControl" (seconds), "" (the file), optional "metadata"
      const parts = parseMultipart(request.body, requestType);
      const file = parts.find((p) => p.filename !== undefined) || parts.find((p) => p.name === '');
      if (!file) throw ERRORS.invalidRequest('No content provided');
      data = Buffer.from(file.data);
      contentType = file.contentType || 'application/octet-stream';
      const cache = parts.find((p) => p.name === 'cacheControl');
      if (cache) { const seconds = cache.data.toString('utf8').trim(); cacheControl = /^\d+$/.test(seconds) ? `max-age=${seconds}` : (seconds || 'no-cache'); }
      const meta = parts.find((p) => p.name === 'metadata');
      if (meta) { try { userMetadata = JSON.parse(meta.data.toString('utf8')); } catch { throw ERRORS.invalidRequest('Invalid metadata'); } }
    } else {
      // raw body: the headers describe the file
      data = Buffer.from(request.body);
      contentType = requestType || 'application/octet-stream';
      if (request.headers['cache-control']) cacheControl = String(request.headers['cache-control']);
      if (request.headers['x-metadata']) {
        try { userMetadata = JSON.parse(Buffer.from(String(request.headers['x-metadata']), 'base64').toString('utf8')); } catch { throw ERRORS.invalidRequest('Invalid metadata'); }
      }
    }
    if (bucket.file_size_limit !== null && data.length > Number(bucket.file_size_limit)) throw ERRORS.tooLarge();
    if (bucket.allowed_mime_types && bucket.allowed_mime_types.length) {
      const type = contentType.split(';')[0].trim().toLowerCase();
      const allowed = bucket.allowed_mime_types.some((pattern) => pattern === type || (pattern.endsWith('/*') && type.startsWith(pattern.slice(0, -1))));
      if (!allowed) throw ERRORS.invalidMime(type);
    }

    const upsert = String(request.headers['x-upsert'] || '').toLowerCase() === 'true';
    const owner = auth.role === 'authenticated' && auth.claims.sub ? auth.claims.sub : null;
    const now = new Date();
    const etag = '"' + createHash('md5').update(data).digest('hex') + '"';
    const metadata = { eTag: etag, size: data.length, mimetype: contentType, cacheControl, lastModified: now.toISOString(), contentLength: data.length, httpStatusCode: 200 };
    const id = randomUUID();
    const version = randomUUID();
    const values = [id, bucketId, name, owner, owner, JSON.stringify(metadata), userMetadata === null ? null : JSON.stringify(userMetadata), version];
    const insert = 'insert into storage.objects (id, bucket_id, name, owner, owner_id, metadata, user_metadata, version) values ($1, $2, $3, $4::uuid, $5, $6::jsonb, $7::jsonb, $8)';
    let objectId = id;
    try {
      await asCaller(auth, { readOnly: false }, async (client) => {
        if (!upsert) {
          // A plain insert without RETURNING: only the INSERT policy has to pass.
          await client.query(insert, values);
        } else {
          // Upsert needs INSERT, SELECT and UPDATE to pass, as in Supabase.
          const { rows } = await client.query(
            insert + ' on conflict (name, bucket_id) do update set metadata = excluded.metadata, user_metadata = excluded.user_metadata, version = excluded.version, owner = excluded.owner, owner_id = excluded.owner_id, updated_at = now() returning id',
            values,
          );
          objectId = rows[0].id;
        }
      });
    } catch (e) {
      throw fromDatabaseError(e);
    }
    files.set(`${bucketId}/${name}`, { data, contentType, cacheControl, etag, lastModified: now });
    return json(200, { Id: objectId, Key: `${bucketId}/${name}` });
  }

  async function sign(request, auth, bucketId, name) {
    let payload;
    try { payload = JSON.parse(request.body.toString('utf8') || '{}'); } catch { throw ERRORS.invalidRequest('Invalid JSON body'); }
    const expiresIn = Number(payload.expiresIn);
    if (!Number.isInteger(expiresIn) || expiresIn < 1) throw ERRORS.invalidRequest('body must have required property \'expiresIn\'');
    if (payload.transform) throw ERRORS.unsupported('image transformations on signed URLs');
    await findObjectAsCaller(auth, bucketId, name);
    const url = `${bucketId}/${name}`;
    const token = jwt.sign({ url }, secret, { expiresIn });
    // The path is returned unencoded; storage-js runs encodeURI over the final URL itself.
    return json(200, { signedURL: `/object/sign/${url}?token=${token}` });
  }

  async function serveSigned(request, bucketId, name) {
    const token = request.searchParams.get('token');
    if (!token) throw ERRORS.invalidRequest('querystring must have required property \'token\'');
    let payload;
    try {
      payload = jwt.verify(token, secret);
    } catch (e) {
      throw ERRORS.invalidJwt(e.reason === 'expired' ? '"exp" claim timestamp check failed' : e.reason === 'signature' ? 'signature verification failed' : 'Invalid Compact JWS');
    }
    if (payload.url !== `${bucketId}/${name}`) throw ERRORS.invalidSignature('The url do not match the signature');
    const { rows } = await adminPool.query('select id from storage.objects where bucket_id = $1 and name = $2', [bucketId, name]);
    if (!rows.length) throw ERRORS.noSuchKey();
    return serve(`${bucketId}/${name}`, { download: request.searchParams.has('download') ? request.searchParams.get('download') : null });
  }

  /**
   * request: { method, path (after /storage/v1, percent-decoded segments), searchParams, headers, body }
   * auth:    { role, claims } of the caller, or { error } when the token could not be verified
   */
  async function handle(request, auth) {
    try {
      const segments = request.path.split('/').filter((s) => s !== '');
      if (segments[0] !== 'object') throw ERRORS.unsupported(`the storage route /${segments[0] || ''} (only /object uploads, downloads and signed URLs)`);
      const rest = segments.slice(1);
      const split = (parts) => ({ bucketId: parts[0], name: parts.slice(1).join('/') });
      const needAuth = () => { if (auth.error) throw ERRORS.accessDenied(auth.error); };

      if (rest[0] === 'sign') {
        const { bucketId, name } = split(rest.slice(1));
        if (request.method === 'GET') return await serveSigned(request, bucketId, name);
        if (request.method === 'POST') {
          if (!name) throw ERRORS.unsupported('signing several paths in one request (createSignedUrls)');
          needAuth();
          return await sign(request, auth, bucketId, name);
        }
      } else if (rest[0] === 'public') {
        const { bucketId, name } = split(rest.slice(1));
        if (request.method === 'GET') {
          const bucket = await findBucket(bucketId);
          if (!bucket.public) throw ERRORS.noSuchBucket();
          return serve(`${bucketId}/${name}`);
        }
      } else if (['list', 'move', 'copy', 'info', 'upload'].includes(rest[0])) {
        throw ERRORS.unsupported(`the storage route /object/${rest[0]}`);
      } else {
        const { bucketId, name } = split(rest[0] === 'authenticated' ? rest.slice(1) : rest);
        if (request.method === 'POST') { needAuth(); return await upload(request, auth, bucketId, name); }
        if (request.method === 'GET') {
          needAuth();
          await findBucket(bucketId);
          await findObjectAsCaller(auth, bucketId, name);
          return serve(`${bucketId}/${name}`);
        }
      }
      throw ERRORS.unsupported(`${request.method} ${request.path} on storage`);
    } catch (e) {
      const error = e instanceof StorageError ? e : fromDatabaseError(e);
      return json(error.httpStatus, error.body);
    }
  }

  return { files, handle };
}
