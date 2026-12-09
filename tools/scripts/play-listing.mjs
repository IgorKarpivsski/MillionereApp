// Writes the Hebrew store listing (texts + phone screenshots from docs/promo) to Google Play and commits the edit.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const key = JSON.parse(readFileSync(process.env.KEY_FILE, 'utf8'));
const pkg = process.env.PKG;
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

async function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 600,
  });
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  return (await r.json()).access_token;
}

const t = await token();
const api = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}`;
const call = async (method, path) => {
  const r = await fetch(api + path, { method, headers: { authorization: `Bearer ${t}` } });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};


import { readFileSync as rf } from 'node:fs';
const short = rf('docs/promo/store_short.txt', 'utf8').trim();
const full = rf('docs/promo/store_full.txt', 'utf8').trim();
const out = { at: new Date().toISOString() };
const edit = await call('POST', '/edits');
if (edit.status !== 200) { console.log(JSON.stringify(edit)); process.exit(1); }
const id = edit.body.id;
const list = (await call('GET', `/edits/${id}/listings`)).body?.listings ?? [];
const he = list.find((l) => /^(iw|he)/.test(l.language));
if (!he) { console.log(JSON.stringify({ error: 'no hebrew listing', langs: list.map((l) => l.language) })); process.exit(1); }
const r = await fetch(`${api}/edits/${id}/listings/${he.language}`, {
  method: 'PATCH', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' },
  body: JSON.stringify({ shortDescription: short, fullDescription: full }),
});
out.patch = r.status;
if (r.status !== 200) out.patchBody = await r.text();

// phone screenshots: replace all with docs/promo/shot_N.png (in order)
const shots = [];
for (let i = 1; i <= 8; i++) {
  try { shots.push(rf(`docs/promo/shot_${i}.png`)); } catch { break; }
}
if (process.env.IMAGES !== '0' && shots.length) {
  const base = `/edits/${id}/listings/${he.language}/phoneScreenshots`;
  out.deleteall = (await call('DELETE', base)).status;
  out.uploads = [];
  for (const img of shots) {
    const u = await fetch(`https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkg}${base}?uploadType=media`, {
      method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'image/png' }, body: img,
    });
    out.uploads.push(u.status);
    if (u.status !== 200) out.uploadErr = await u.text();
  }
}
const c = await call('POST', `/edits/${id}:commit`);
out.commit = c.status;
if (c.status !== 200) out.commitBody = c.body;
out.lang = he.language;
console.log(JSON.stringify(out, null, 2));
if (out.commit !== 200) process.exit(1);
