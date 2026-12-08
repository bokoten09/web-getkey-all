
const rand = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(24)),
    x => x.toString(16).padStart(2, '0')
  ).join('');

const hash = async s =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(s)
      )
    ),
    x => x.toString(16).padStart(2, '0')
  ).join('');

const json = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...headers
    }
  });

const fail = (error, status = 400) =>
  json({ ok: false, error }, status);

const eq = async (a, b) => {
  if (!a || !b) return false;

  const x = await hash(a);
  const y = await hash(b);

  let n = 0;

  for (let i = 0; i < x.length; i++) {
    n |= x.charCodeAt(i) ^ y.charCodeAt(i);
  }

  return n === 0;
};

const body = async r => {
  const s = await r.text();

  if (s.length > 4096) {
    throw Error('BODY_TOO_LARGE');
  }

  return JSON.parse(s);
};

const cookie = r =>
  r.headers.get('Cookie')
    ?.match(/(?:^|;\s*)owner=([a-f0-9]{48})(?:;|$)/)?.[1];

const row = (e, id) =>
  e.DB.prepare(
    'SELECT * FROM sessions WHERE id=?'
  ).bind(id).first();

const duration = e =>
  Math.max(
    1,
    Math.min(8760, Number(e.LICENSE_HOURS) || 24)
  ) * 3600000;


// ==========================================
// CAU HINH HE THONG NGUYENBANG
// ==========================================

const LINK_LIFETIME = 30 * 60 * 1000;
const KEY_ACTIVATION = 15 * 60 * 1000;

const providersConfig = {
  1: {
    name: 'GTraffic',
    endpoint:
      'https://manager.gtraffic.io/api/cong-khai/tao-lien-ket',
    domain: 'https://gtraffic.io/'
  },

  2: {
    name: 'TrafficSo1',
    endpoint:
      'https://manager.trafficso1.com/api/cong-khai/tao-lien-ket',
    domain: 'https://trafficso1.com/'
  }
};


// ==========================================
// KIEM TRA TRANG THAI KEY
// ==========================================

function status(s, e, t = Date.now()) {

  if (s.state === 'failed') {
    return 'failed';
  }

  if (s.revoked) {
    return 'revoked';
  }

  if (s.state === 'pending') {
    return t >= s.deadline
      ? 'link_expired'
      : 'pending';
  }

  if (s.activated) {
    return t >= s.activated + duration(e)
      ? 'expired'
      : 'active';
  }

  return t >= s.issued + KEY_ACTIVATION
    ? 'key_expired'
    : 'ready';
}


// ==========================================
// TAO KEY NB-XXXXXXXXXX
// ==========================================

const alphabet =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function makeKey(n = 10) {

  let out = '';

  while (out.length < n) {

    const bytes = crypto.getRandomValues(
      new Uint8Array(32)
    );

    for (const x of bytes) {

      if (x < 248 && out.length < n) {
        out += alphabet[x % 62];
      }

    }
  }

  return 'NB-' + out;
}


// ==========================================
// CAP KEY KHONG TRUNG LAP
// ==========================================

async function issue(e, id, p) {

  let s = await row(e, id);

  if (
    !s ||
    s.provider !== String(p) ||
    s.state !== 'pending' ||
    s.revoked ||
    s.deadline <= Date.now()
  ) {
    return s;
  }

  let n = 10;

  for (let attempt = 0; attempt < 64; attempt++) {

    const t = Date.now();

    await e.DB.prepare(`
      UPDATE OR IGNORE sessions
      SET state='issued', license=?, issued=?
      WHERE id=?
      AND provider=?
      AND state='pending'
      AND deadline>?
      AND revoked=0
    `).bind(
      makeKey(n),
      t,
      id,
      String(p),
      t
    ).run();

    s = await row(e, id);

    if (
      !s ||
      s.state !== 'pending' ||
      s.deadline <= Date.now() ||
      s.revoked
    ) {
      return s;
    }

    if (attempt % 4 === 3) {

      const count = await e.DB.prepare(`
        SELECT CAST(COUNT(*) AS TEXT) AS total
        FROM sessions
        WHERE length(license)=?
        AND substr(license,1,3)=?
      `).bind(n + 3, 'NB-').first();

      if (
        BigInt(count.total) >=
        62n ** BigInt(n)
      ) {
        n++;
      }
    }
  }

  throw Error('KEY_GENERATION_RETRY');
}


// ==========================================
// BAO MAT LINK QUAY VE
// ==========================================

// Return proof verifies possession of the
// destination URL, not completion of ads.

async function returnProof(owner, id, provider) {

  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(owner),
    {
      name: 'HMAC',
      hash: 'SHA-256'
    },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'HMAC',
    k,
    new TextEncoder().encode(
      'return-v1:' + id + ':' + provider
    )
  );

  return Array.from(
    new Uint8Array(signature),
    x => x.toString(16).padStart(2, '0')
  ).join('');
}


// ==========================================
// KET NOI API GTRAFFIC + TRAFFICSO1
// ==========================================

async function createLink(e, p, id, returnUrl) {

  const config = providersConfig[p];

  const token = e[
    'PROVIDER_' + p + '_TOKEN'
  ]?.trim();

  if (!config || !token) {
    throw Error('MISSING_PROVIDER_CONFIG');
  }

  const endpoint = new URL(config.endpoint);

  endpoint.searchParams.set(
    'apikey',
    token
  );

  endpoint.searchParams.set(
    'url',
    returnUrl
  );

  console.log(
    'Starting provider:',
    config.name
  );

  let r;

  try {

    r = await fetch(endpoint, {
      method: 'GET',

      headers: {
        'Accept': 'application/json'
      },

      redirect: 'manual',

      signal: AbortSignal.timeout(15000)
    });

  } catch (err) {

    if (
      err.name === 'TimeoutError' ||
      err.name === 'AbortError'
    ) {
      throw Error('UPSTREAM_TIMEOUT');
    }

    throw Error('UPSTREAM_CONNECTION_ERROR');
  }

  console.log(
    'Provider:',
    config.name,
    'HTTP:',
    r.status
  );

  if (r.status >= 300 && r.status < 400) {
    throw Error(
      'UPSTREAM_REDIRECT_' + r.status
    );
  }

  if (!r.ok) {
    throw Error(
      'UPSTREAM_HTTP_' + r.status
    );
  }

  let d;

  try {
    d = await r.json();
  } catch {
    throw Error('UPSTREAM_NOT_JSON');
  }

  if (!d || typeof d !== 'object') {
    throw Error('UPSTREAM_INVALID_RESPONSE');
  }

  // Ho tro phan hoi id o cap goc hoac data.

  const shortId = d.id ?? d.data?.id;

  if (
    typeof shortId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(shortId)
  ) {

    if (
      d.remaining === 0 ||
      d.remaining === '0'
    ) {
      throw Error('PROVIDER_LIMIT_REACHED');
    }

    throw Error('UPSTREAM_NO_VALID_ID');
  }

  console.log(
    'Provider success:',
    config.name
  );

  return new URL(
    shortId,
    config.domain
  ).href;
}


// ==========================================
// SERVER API
// ==========================================

const app = {

  async fetch(r, e) {

    try {

      const u = new URL(r.url);
      const p = u.pathname;
      const m = r.method;
      const t = Date.now();

      if (!p.startsWith('/api/')) {
        return e.ASSETS.fetch(r);
      }


      // ====================================
      // KIEM TRA SERVER
      // ====================================

      if (
        p === '/api/health' &&
        m === 'GET'
      ) {

        await e.DB.prepare(
          'SELECT 1'
        ).first();

        return json({
          ok: true,
          demo: e.DEMO_MODE === 'true'
        });
      }


      // ====================================
      // BAT DAU GET KEY
      // ====================================

      if (
        p === '/api/start' &&
        m === 'POST'
      ) {

        if (
          r.headers.get('Origin') !== u.origin
        ) {
          return fail('ORIGIN', 403);
        }

        const owner = cookie(r) || rand();

        const oh = await hash(owner);

        let providers = Object.keys(
          providersConfig
        ).filter(
          i => e['PROVIDER_' + i + '_TOKEN']?.trim()
        );

        if (e.DEMO_MODE === 'true') {
          providers = ['demo'];
        }

        if (!providers.length) {
          return fail(
            'NO_PROVIDER_CONFIGURED',
            503
          );
        }

        while (providers.length) {

          const index = Math.floor(
            Math.random() * providers.length
          );

          const i = providers.splice(
            index, 1
          )[0];

          const id = rand();
          const created = Date.now();

          await e.DB.prepare(`
            INSERT INTO sessions
            (id,owner,provider,created,deadline)
            VALUES(?,?,?,?,?)
          `).bind(
            id,
            oh,
            String(i),
            created,
            created + LINK_LIFETIME
          ).run();

          try {

            let link;

            if (i === 'demo') {

              link =
                u.origin +
                '/?id=' + id +
                '&demo=1';

            } else {

              const proof = await returnProof(
                owner,
                id,
                i
              );

              const returnUrl = new URL(
                '/api/return',
                u.origin
              );

              returnUrl.searchParams.set(
                'id',
                id
              );

              returnUrl.searchParams.set(
                'proof',
                proof
              );

              link = await createLink(
                e,
                i,
                id,
                returnUrl.href
              );
            }

            return json(
              {
                ok: true,
                url: link
              },
              200,
              {
                'Set-Cookie':
                  'owner=' + owner +
                  '; Path=/' +
                  '; HttpOnly' +
                  '; Secure' +
                  '; SameSite=Lax' +
                  '; Max-Age=31536000'
              }
            );

          } catch (err) {

            console.error(
              'Provider creation failed',
              String(i),
              err.message
            );

            await e.DB.prepare(`
              UPDATE sessions
              SET state='failed',revoked=1
              WHERE id=?
              AND state='pending'
            `).bind(id).run();
          }
        }

        return fail(
          'PROVIDERS_UNAVAILABLE',
          503
        );
      }


      // ====================================
      // QUAY VE TRANG NHAN KEY
      // ====================================

      if (
        p === '/api/return' &&
        m === 'GET'
      ) {

        const id =
          u.searchParams.get('id') || '';

        const proof =
          u.searchParams.get('proof') || '';

        const owner = cookie(r);

        if (
          !/^[a-f0-9]{48}$/.test(id) ||
          !owner ||
          !/^[a-f0-9]{64}$/.test(proof)
        ) {
          return fail(
            'INVALID_RETURN',
            403
          );
        }

        const s = await row(e, id);

        if (
          !s ||
          !providersConfig[s.provider] ||
          !await eq(
            s.owner,
            await hash(owner)
          ) ||
          !await eq(
            proof,
            await returnProof(
              owner,
              id,
              s.provider
            )
          )
        ) {
          return fail(
            'INVALID_RETURN',
            403
          );
        }

        if (
          !s.revoked &&
          s.state === 'pending' &&
          s.deadline > Date.now()
        ) {

          await issue(
            e,
            id,
            s.provider
          );
        }

        return new Response(null, {

          status: 303,

          headers: {
            'Location':
              u.origin + '/?id=' + id,

            'Cache-Control':
              'no-store',

            'Referrer-Policy':
              'no-referrer'
          }
        });
      }


      // ====================================
      // XEM LAI KEY CU
      // ====================================

      if (
        p === '/api/session' &&
        m === 'GET'
      ) {

        const s = await row(
          e,
          u.searchParams.get('id') || ''
        );

        const owner = cookie(r);

        if (
          !s ||
          !owner ||
          !await eq(
            s.owner,
            await hash(owner)
          )
        ) {
          return fail('NOT_FOUND', 404);
        }

        return json({

          ok: true,

          status: status(s, e),

          key: s.license,

          deadline: s.deadline,

          activation_deadline:
            s.issued
              ? s.issued + KEY_ACTIVATION
              : null,

          expires_at:
            s.activated
              ? s.activated + duration(e)
              : null

        });
      }


      // ====================================
      // CHE DO DEMO
      // ====================================

      if (
        p === '/api/demo' &&
        m === 'POST'
      ) {

        if (
          e.DEMO_MODE !== 'true' ||
          r.headers.get('Origin') !== u.origin
        ) {
          return fail('DISABLED', 403);
        }

        const b = await body(r);

        const s = await row(
          e,
          b.id || ''
        );

        if (
          !s ||
          !cookie(r) ||
          !await eq(
            s.owner,
            await hash(cookie(r))
          )
        ) {
          return fail('NOT_FOUND', 404);
        }

        const result = await issue(
          e,
          s.id,
          'demo'
        );

        if (!result || result.state !== 'issued') {
          return fail(
            'INVALID_OR_EXPIRED',
            409
          );
        }

        return json({ ok: true });
      }


      // ====================================
      // CALLBACK XAC NHAN TU NHA CUNG CAP
      // ====================================

      if (
        /^\/api\/callback\/[123]$/.test(p) &&
        m === 'POST'
      ) {

        const i = p.at(-1);

        const secret = e[
          'CALLBACK_' + i + '_SECRET'
        ];

        if (
          !secret ||
          !await eq(
            r.headers.get('Authorization'),
            'Bearer ' + secret
          )
        ) {
          return fail('UNAUTHORIZED', 401);
        }

        const b = await body(r);

        if (
          b.verified !== true ||
          typeof b.session_id !== 'string'
        ) {
          return fail('UNVERIFIED');
        }

        const s = await issue(
          e,
          b.session_id,
          i
        );

        return (
          s &&
          s.provider === i &&
          s.state === 'issued'
        )
          ? json({ ok: true })
          : fail('INVALID_OR_EXPIRED', 409);
      }


      // ====================================
      // XAC THUC KEY TRONG APP
      // ====================================

      if (
        p === '/api/verify' &&
        m === 'POST'
      ) {

        const b = await body(r);

        if (
          typeof b.key !== 'string' ||
          !/^NB-[a-zA-Z0-9]{10,}$/.test(b.key) ||
          typeof b.device_id !== 'string' ||
          !b.device_id.trim() ||
          b.device_id.length > 256
        ) {
          return fail('INVALID_INPUT');
        }

        const device = await hash(
          b.device_id
        );

        await e.DB.prepare(`
          UPDATE sessions
          SET activated=?,device=?
          WHERE license=?
          AND state='issued'
          AND revoked=0
          AND activated IS NULL
          AND issued+900000>?
          AND (
            provider!='demo'
            OR ?='true'
          )
        `).bind(
          t,
          device,
          b.key,
          t,
          e.DEMO_MODE || 'false'
        ).run();

        const s = await e.DB.prepare(`
          SELECT * FROM sessions
          WHERE license=?
        `).bind(b.key).first();

        if (
          !s ||
          (
            s.provider === 'demo' &&
            e.DEMO_MODE !== 'true'
          )
        ) {
          return fail('INVALID_KEY', 403);
        }

        if (
          status(s, e) !== 'active' ||
          s.device !== device
        ) {

          return fail(
            s.device &&
            s.device !== device
              ? 'DEVICE_MISMATCH'
              : status(s, e),

            403
          );
        }

        return json({

          ok: true,

          expires_at:
            s.activated + duration(e),

          server_time:
            Date.now()

        });
      }


      // ====================================
      // TRANG QUAN TRI ADMIN
      // ====================================

      if (p.startsWith('/api/admin/')) {

        if (
          !e.ADMIN_TOKEN ||
          !await eq(
            r.headers.get('Authorization'),
            'Bearer ' + e.ADMIN_TOKEN
          )
        ) {
          return fail('UNAUTHORIZED', 401);
        }


        // DANH SACH KEY

        if (
          p === '/api/admin/list' &&
          m === 'GET'
        ) {

          const d = await e.DB.prepare(`
            SELECT * FROM sessions
            ORDER BY created DESC
            LIMIT 200
          `).all();

          return json({

            ok: true,

            items: d.results.map(s => ({

              id: s.id,

              provider: s.provider,

              key: s.license,

              status: status(s, e),

              created: s.created,

              issued: s.issued,

              activated: s.activated,

              expires_at:
                s.activated
                  ? s.activated + duration(e)
                  : null

            }))
          });
        }


        // THU HOI KEY

        if (
          p === '/api/admin/revoke' &&
          m === 'POST'
        ) {

          const b = await body(r);

          const result = await e.DB.prepare(`
            UPDATE sessions
            SET revoked=1
            WHERE id=?
          `).bind(
            b.id || ''
          ).run();

          if (!result.meta?.changes) {
            return fail('NOT_FOUND', 404);
          }

          return json({ ok: true });
        }
      }

      return fail('NOT_FOUND', 404);

    } catch (err) {

      console.error(
        'SERVER_ERROR',
        err.name || 'Error'
      );

      return fail('SERVER_ERROR', 500);
    }
  }
};


// ==========================================
// CORS - KET NOI GITHUB PAGES
// ==========================================

export default {

  async fetch(r, e) {

    const u = new URL(r.url);

    const origin = r.headers.get('Origin');

    const admin = u.pathname.startsWith(
      '/api/admin/'
    );

    const allowed =
      admin &&
      !!e.GITHUB_ORIGIN &&
      origin === e.GITHUB_ORIGIN;

    const cors = {

      'Access-Control-Allow-Origin':
        origin || '',

      'Access-Control-Allow-Methods':
        'GET, POST, OPTIONS',

      'Access-Control-Allow-Headers':
        'Authorization, Content-Type',

      'Vary':
        'Origin'
    };

    if (
      admin &&
      r.method === 'OPTIONS'
    ) {

      return allowed

        ? new Response(null, {
            status: 204,
            headers: cors
          })

        : fail('ORIGIN', 403);
    }

    const res = await app.fetch(r, e);

    if (!allowed) {
      return res;
    }

    const headers = new Headers(
      res.headers
    );

    for (
      const [k, v] of Object.entries(cors)
    ) {
      headers.set(k, v);
    }

    return new Response(res.body, {
      status: res.status,
      headers
    });
  }
};
