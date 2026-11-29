// HS256 JSON Web Tokens with node:crypto only. Supabase signs its access tokens, its legacy anon
// and service_role keys and its storage signed URLs this way, with one project secret.
import { createHmac, timingSafeEqual } from 'node:crypto';

const b64url = (input) => Buffer.from(input).toString('base64url');
const hmac = (data, secret) => createHmac('sha256', secret).update(data).digest();

export class JwtError extends Error {
  /** @param {'malformed'|'algorithm'|'signature'|'expired'|'not_yet_valid'|'claims'} reason */
  constructor(reason, message) {
    super(message);
    this.name = 'JwtError';
    this.reason = reason;
  }
}

/**
 * Sign claims with HS256.
 * `iat` is added when missing. `expiresIn` (seconds, may be negative to mint an already expired
 * token) sets `exp` unless the claims carry their own.
 */
export function sign(claims, secret, { expiresIn, now = Date.now() } = {}) {
  if (!secret) throw new Error('jwt.sign: secret is required');
  const iat = Math.floor(now / 1000);
  const payload = { ...claims };
  if (payload.iat === undefined) payload.iat = iat;
  if (payload.exp === undefined && expiresIn !== undefined) payload.exp = iat + expiresIn;
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  return `${head}.${body}.${hmac(`${head}.${body}`, secret).toString('base64url')}`;
}

/** Decode without checking anything. Returns null when the text is not a three-part JWT. */
export function decode(token) {
  try {
    const parts = String(token).split('.');
    if (parts.length !== 3) return null;
    return {
      header: JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')),
      payload: JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')),
    };
  } catch {
    return null;
  }
}

/**
 * Verify signature (HS256 only), `exp` and `nbf`. Returns the claims or throws JwtError.
 * A token without `exp` never expires, as in PostgREST. `leeway` is the clock skew in seconds
 * that is still accepted (PostgREST allows 30, GoTrue allows none).
 */
export function verify(token, secret, { now = Date.now(), leeway = 0 } = {}) {
  if (!secret) throw new Error('jwt.verify: secret is required');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new JwtError('malformed', `Expected 3 parts in JWT; got ${parts.length}`);
  const decoded = decode(token);
  if (!decoded || typeof decoded.payload !== 'object' || decoded.payload === null || Array.isArray(decoded.payload)) {
    throw new JwtError('malformed', "JWT couldn't be decoded");
  }
  if (!decoded.header || decoded.header.alg !== 'HS256') {
    throw new JwtError('algorithm', 'Wrong or unsupported encoding algorithm');
  }
  const expected = hmac(`${parts[0]}.${parts[1]}`, secret);
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new JwtError('signature', 'No suitable key or wrong key type');
  }
  const claims = decoded.payload;
  const seconds = Math.floor(now / 1000);
  if (claims.exp !== undefined) {
    if (typeof claims.exp !== 'number') throw new JwtError('claims', "The JWT 'exp' claim must be a number");
    if (seconds - leeway > claims.exp) throw new JwtError('expired', 'JWT expired');
  }
  if (claims.nbf !== undefined) {
    if (typeof claims.nbf !== 'number') throw new JwtError('claims', "The JWT 'nbf' claim must be a number");
    if (seconds + leeway < claims.nbf) throw new JwtError('not_yet_valid', 'JWT not yet valid');
  }
  return claims;
}
