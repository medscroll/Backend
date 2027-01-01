// Backend unique (Cloudflare Pages + D1).
// Liaison D1 : DB. Variables : GOOGLE_CLIENT_ID, ADMIN_EMAIL (plusieurs adresses séparées par virgule), ADMIN_PATH (facultatif).
const DAY = 864e5, FOREVER = 4102444800000;
// Prix par mois : normal, Bleu, Violet, Or. Quotas d'articles par couleur (1 Bleu, 2 Violet, 3 Or)
const PLANS = { starter: ["Starter", 5, 7, 9, 12], business: ["Business", 13, 15, 18, 20], enterprise: ["Entreprise", 22, 25, 28, 30] };
const LEVELS = ["sans couleur", "Bleu", "Violet", "Or"];
const QUOTA = [{}, { 1: 3 }, { 2: 3, 1: 2 }, { 3: 3, 2: 2, 1: 2 }];
const T = (name, cols) => `CREATE TABLE IF NOT EXISTS v2_${name}(${cols})`;
const ID = "id INTEGER PRIMARY KEY AUTOINCREMENT";
const SCHEMA = [
  T("users", `${ID}, sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL`),
  T("sessions", "token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL"),
  T("sellers", "user_id INTEGER PRIMARY KEY, shop TEXT NOT NULL, whatsapp TEXT NOT NULL, city TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', note TEXT DEFAULT '', paid_until INTEGER NOT NULL DEFAULT 0"),
  T("ids", "user_id INTEGER PRIMARY KEY, data TEXT NOT NULL"),
  T("payments", `${ID}, user_id INTEGER NOT NULL, operator TEXT, reference TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', months INTEGER DEFAULT 0, created_at INTEGER NOT NULL`),
  T("products", `${ID}, seller_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL, currency TEXT NOT NULL, image TEXT DEFAULT '', available INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'pending', note TEXT DEFAULT ''`),
  T("images", "key TEXT PRIMARY KEY, data TEXT NOT NULL"),
  T("orders", `${ID}, ref TEXT NOT NULL, seller_id INTEGER NOT NULL, buyer_id INTEGER, client TEXT NOT NULL, phone TEXT DEFAULT '', items TEXT NOT NULL, usd REAL NOT NULL DEFAULT 0, cdf REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'new', ip TEXT DEFAULT '', created_at INTEGER NOT NULL`),
  T("customers", `${ID}, seller_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT DEFAULT ''`),
  T("reminders", `${ID}, seller_id INTEGER NOT NULL, client TEXT NOT NULL, note TEXT DEFAULT '', due TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0`),
  T("reviews", "seller_id INTEGER NOT NULL, user_id INTEGER NOT NULL, stars INTEGER NOT NULL, comment TEXT DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY(seller_id,user_id)"),
  T("settings", "key TEXT PRIMARY KEY, value TEXT NOT NULL"),
  T("messages", `${ID}, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, body TEXT DEFAULT '', image TEXT DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL`),
  T("notes", `${ID}, user_id INTEGER NOT NULL, text TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL`),
  T("push", "endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL"),
  T("vapid", "id INTEGER PRIMARY KEY, pub TEXT NOT NULL, key TEXT NOT NULL"),
  T("aichat", `${ID}, user_id INTEGER NOT NULL, day INTEGER NOT NULL, q TEXT NOT NULL, a TEXT NOT NULL`),
  T("ann", `${ID}, text TEXT NOT NULL, created_at INTEGER NOT NULL`),
  T("codes", "user_id INTEGER PRIMARY KEY, code TEXT NOT NULL"),
  T("spotcfg", "id INTEGER PRIMARY KEY, every TEXT NOT NULL"),
  T("ai", "user_id INTEGER NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(user_id,day)"),
  "CREATE INDEX IF NOT EXISTS v2_messages_to ON v2_messages(to_id,seen)",
  "CREATE INDEX IF NOT EXISTS v2_messages_from ON v2_messages(from_id)",
  "CREATE INDEX IF NOT EXISTS v2_notes_user ON v2_notes(user_id,seen)",
  "CREATE INDEX IF NOT EXISTS v2_orders_seller ON v2_orders(seller_id)",
  "CREATE INDEX IF NOT EXISTS v2_orders_ip ON v2_orders(ip, created_at)",
  "CREATE INDEX IF NOT EXISTS v2_products_status ON v2_products(status,id)",
  "CREATE INDEX IF NOT EXISTS v2_products_seller ON v2_products(seller_id)",
  "CREATE INDEX IF NOT EXISTS v2_customers_seller ON v2_customers(seller_id, name)"
];
let ready, jwks, jwksAt = 0;
const init = async db => { if (ready) return; await db.batch(SCHEMA.map(s => db.prepare(s))).then(() => Promise.all(["v2_products ADD COLUMN category", "v2_sellers ADD COLUMN image", "v2_products ADD COLUMN old_price", "v2_products ADD COLUMN photos", "v2_sellers ADD COLUMN pay", "v2_orders ADD COLUMN pay_ref", "v2_orders ADD COLUMN stocked", "v2_products ADD COLUMN qty", "v2_products ADD COLUMN qty0", "v2_sellers ADD COLUMN auto", "v2_products ADD COLUMN sizes", "v2_products ADD COLUMN created", "v2_products ADD COLUMN spot", "v2_sellers ADD COLUMN descr", "v2_sellers ADD COLUMN ref_type", "v2_sellers ADD COLUMN ref_value", "v2_orders ADD COLUMN ref_by", "v2_orders ADD COLUMN ref_fee", "v2_sellers ADD COLUMN plan", "v2_sellers ADD COLUMN level", "v2_sellers ADD COLUMN plan_until", "v2_sellers ADD COLUMN video", "v2_payments ADD COLUMN plan", "v2_payments ADD COLUMN level", "v2_payments ADD COLUMN picks"].map(c => db.prepare(`ALTER TABLE ${c} TEXT DEFAULT ''`).run().catch(() => {})))).catch(e => { ready = null; throw e; }); ready = true; };

class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const need = (ok, message, status) => { if (!ok) throw new Bad(message, status); };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const txt = (v, max) => String(v ?? "").trim().slice(0, max);
const amount = v => { const n = Number(v); need(v !== "" && Number.isFinite(n) && n >= 0 && n <= 1e10, "Montant invalide."); return Math.round(n * 100) / 100; };
const currency = v => { need(v === "USD" || v === "CDF", "Devise invalide."); return v; };
const phone = v => { let d = String(v ?? "").replace(/\D/g, ""); if (d.length === 10 && d[0] === "0") d = "243" + d.slice(1); need(d.length >= 9 && d.length <= 15, "Numéro WhatsApp invalide."); return d; };
const jpegData = (v, max) => { const p = "data:image/jpeg;base64,"; need(typeof v === "string" && v.startsWith(p), "Image invalide."); need(v.length <= max, "Image trop lourde."); return v.slice(p.length); };
function jpeg(b64, cache) {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Cache-Control": cache, "X-Content-Type-Options": "nosniff" } });
}
const cookie = (value, age) => ({ "Set-Cookie": `session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${age}` });
const token = r => (r.headers.get("Cookie") || "").match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1] || "";

const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const part = s => JSON.parse(new TextDecoder().decode(b64u(s)));
async function googleUser(credential, clientId) {
  try {
    const [h, p, sig] = String(credential).split("."), head = part(h);
    if (head.alg !== "RS256") return null;
    if (!jwks || Date.now() - jwksAt > 36e5 || !jwks.some(k => k.kid === head.kid)) {
      jwks = (await (await fetch("https://www.googleapis.com/oauth2/v3/certs")).json()).keys; jwksAt = Date.now();
    }
    const jwk = jwks.find(k => k.kid === head.kid);
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(sig), new TextEncoder().encode(h + "." + p))) return null;
    const c = part(p);
    const ok = c.aud === clientId && ["accounts.google.com", "https://accounts.google.com"].includes(c.iss) && c.exp * 1000 > Date.now() && c.email_verified;
    return ok ? c : null;
  } catch { return null; }
}

const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const str = s => enc(new TextEncoder().encode(s));
async function vapid(db) {
  const get = () => db.prepare("SELECT pub,key FROM v2_vapid WHERE id=1").first();
  let v = await get();
  if (!v) {
    const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    await db.prepare("INSERT OR IGNORE INTO v2_vapid VALUES(1,?,?)").bind(enc(await crypto.subtle.exportKey("raw", k.publicKey)), JSON.stringify(await crypto.subtle.exportKey("jwk", k.privateKey))).run();
    v = await get();
  }
  return v;
}
async function notify(db, uid, text) {
  if (!uid) return;
  try {
    await db.prepare("INSERT INTO v2_notes(user_id,text,created_at) VALUES(?,?,?)").bind(uid, text.slice(0, 200), Date.now()).run();
    const subs = (await db.prepare("SELECT endpoint FROM v2_push WHERE user_id=? LIMIT 5").bind(uid).all()).results;
    if (!subs.length) return;
    const v = await vapid(db), key = await crypto.subtle.importKey("jwk", JSON.parse(v.key), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    await Promise.allSettled(subs.map(async ({ endpoint }) => {
      const data = str('{"typ":"JWT","alg":"ES256"}') + "." + str(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: "mailto:eldradorm@gmail.com" }));
      const sig = enc(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(data)));
      const r = await fetch(endpoint, { method: "POST", headers: { TTL: "86400", Urgency: "high", Authorization: `vapid t=${data}.${sig}, k=${v.pub}` } });
      if (r.status === 404 || r.status === 410) await db.prepare("DELETE FROM v2_push WHERE endpoint=?").bind(endpoint).run();
    }));
  } catch (e) { console.log(e.stack); }
}

async function route(request, env, url, ctx) {
  const path = url.pathname, method = request.method, now = Date.now();
  const q = (sql, ...a) => env.DB.prepare(sql).bind(...a);
  const all = async (sql, ...a) => (await q(sql, ...a).all()).results;
  const settings = async () => Object.fromEntries((await all("SELECT key,value FROM v2_settings")).map(r => [r.key, r.value]));

  if (path.startsWith("/img/")) {
    const row = await q("SELECT data FROM v2_images WHERE key=?", path.slice(5)).first();
    need(row, "Image introuvable.", 404);
    return jpeg(row.data, "public, max-age=31536000, immutable");
  }
  const origin = request.headers.get("Origin");
  need(method === "GET" || !origin || origin === url.origin, "Origine refusée.", 403);
  const b = (method === "POST" || method === "PATCH") ? (await request.json().catch(() => null)) || {} : {};

  const session = token(request);
  const user = session ? await q("SELECT u.id,u.name,u.email FROM v2_sessions s JOIN v2_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?", await sha(session), now).first() : null;
  const adminEmails = String(env.ADMIN_EMAIL || "")
    .split(/[,;\n]/)
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
  if (user) user.admin = adminEmails.includes(user.email.toLowerCase());

  const catalog = () => all("SELECT p.id,p.name,p.description,p.price,p.currency,p.image,p.available,p.seller_id,s.shop,s.city,p.category,s.image shop_image,s.whatsapp,p.created,p.spot,s.descr,s.ref_type,s.ref_value,s.plan_until,s.video,p.old_price,p.photos,p.sizes,(SELECT ROUND(AVG(stars),1) FROM v2_reviews r WHERE r.seller_id=p.seller_id) rating FROM v2_products p JOIN v2_sellers s ON s.user_id=p.seller_id WHERE p.status='approved' AND s.status='verified' AND s.paid_until>? ORDER BY p.id DESC LIMIT 200", now);
  if (path === "/api/spots") return json({ every: (await q("SELECT every FROM v2_spotcfg WHERE id=1").first())?.every || "3,5,7", seller: !!(user && await q("SELECT 1 x FROM v2_sellers WHERE user_id=? AND status='verified'", user.id).first()), ann: await q("SELECT id,text FROM v2_ann ORDER BY id DESC LIMIT 1").first() });
  if (path === "/api/config" || path === "/api/home") {
    const s = await settings();
    const config = { emails: adminEmails, clientId: env.GOOGLE_CLIENT_ID || "", site_name: s.site_name || "Elsimart", rate: Number(s.rate) || 0, banner_text: s.banner_text || "", banner_image: s.banner_image || "" };
    if (path === "/api/config") return json(config);
    return json({ config, user: user && { name: user.name, email: user.email, admin: user.admin }, products: await catalog() });
  }
  if (path === "/api/me") return json({ user: user && { name: user.name, email: user.email, admin: user.admin } });
  const rv = path.match(/^\/api\/reviews\/(\d+)$/);
  if (rv) return json({ reviews: (await all("SELECT r.user_id,r.stars,r.comment,u.name FROM v2_reviews r JOIN v2_users u ON u.id=r.user_id WHERE r.seller_id=? ORDER BY r.created_at DESC LIMIT 20", +rv[1])).map(r => ({ ...r, name: r.name.split(" ")[0] })) });
  if (path === "/api/catalog") return json({ products: await catalog() });

  if (path === "/api/auth/google" && method === "POST") {
    need(env.GOOGLE_CLIENT_ID, "GOOGLE_CLIENT_ID n'est pas configuré.", 503);
    const g = await googleUser(b.credential, env.GOOGLE_CLIENT_ID);
    need(g, "Connexion Google refusée.", 401);
    const u = await q("INSERT INTO v2_users(sub,email,name) VALUES(?,?,?) ON CONFLICT(sub) DO UPDATE SET email=excluded.email,name=excluded.name RETURNING id", g.sub, g.email, g.name || g.email).first();
    const t = random(32);
    await q("DELETE FROM v2_sessions WHERE user_id=? AND expires_at<?", u.id, now).run();
    await q("INSERT INTO v2_sessions VALUES(?,?,?)", await sha(t), u.id, now + 30 * DAY).run();
    return json({ ok: true }, 200, cookie(t, 2592000));
  }
  if (path === "/api/auth/logout" && method === "POST") {
    if (session) await q("DELETE FROM v2_sessions WHERE token_hash=?", await sha(session)).run();
    return json({ ok: true }, 200, cookie("", 0));
  }

  // Commande : ouverte à tous, avec ou sans compte
  if (path === "/api/orders" && method === "POST") {
    const items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
    need(items.length, "Panier vide.");
    const client = txt(b.name, 60) || user?.name;
    need(client, "Indique ton nom.");
    const tel = b.phone ? phone(b.phone) : "";
    const ip = await sha(request.headers.get("CF-Connecting-IP") || "local");
    const recent = await q("SELECT COUNT(*) n FROM v2_orders WHERE ip=? AND created_at>?", ip, now - 36e5).first();
    need(recent.n < 30, "Trop de commandes en peu de temps. Réessaie plus tard.", 429);
    const ids = items.map(i => Number(i?.id) || 0);
    const rows = await all(`SELECT p.id,p.name,p.price,p.currency,p.seller_id,s.shop,s.whatsapp FROM v2_products p JOIN v2_sellers s ON s.user_id=p.seller_id WHERE p.id IN (${ids.map(() => "?")}) AND p.status='approved' AND p.available=1 AND s.status='verified' AND s.paid_until>?`, ...ids, now);
    need(rows.length === ids.length, "Un produit n'est plus disponible. Actualise la page.", 409);
    need(new Set(rows.map(r => r.seller_id)).size === 1, "Une commande par boutique.");
    const total = { USD: 0, CDF: 0 };
    const lines = items.map(i => {
      const p = rows.find(r => r.id === Number(i.id)), qty = Math.min(99, Math.max(1, Math.floor(Number(i.qty) || 1)));
      total[p.currency] += p.price * qty;
      return { id: p.id, name: p.name + (txt(i.size, 20) ? ` (${txt(i.size, 20)})` : ""), qty, price: p.price, currency: p.currency };
    });
    const ref = "CMD-" + random(3).toUpperCase(), shop = rows[0];
    await q("INSERT INTO v2_orders(ref,seller_id,buyer_id,client,phone,items,usd,cdf,ip,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", ref, shop.seller_id, user?.id ?? null, client, tel, JSON.stringify(lines), total.USD, total.CDF, ip, now).run();
    await q("INSERT INTO v2_customers(seller_id,name,phone) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM v2_customers WHERE seller_id=? AND name=? AND phone=?)", shop.seller_id, client, tel, shop.seller_id, client, tel).run();
    const money = (n, c) => n + (c === "USD" ? " $" : " FC");
    const message = [`Bonjour ${shop.shop}, je souhaite commander (réf. ${ref}) :`, ...lines.map(l => `- ${l.qty} × ${l.name} (${money(l.price, l.currency)} l'unité)`), "Total : " + Object.entries(total).filter(([, n]) => n).map(([c, n]) => money(Math.round(n * 100) / 100, c)).join(" + "), "Nom : " + client].join("\n");
    const code = String(items[0]?.ref || "").toUpperCase().slice(0, 12);
    const promoter = code && user ? await q("SELECT user_id FROM v2_codes WHERE code=?", code).first() : null;
    if (promoter && promoter.user_id !== user.id && promoter.user_id !== shop.seller_id) {
      const deal = await q("SELECT ref_type,ref_value FROM v2_sellers WHERE user_id=?", shop.seller_id).first(), v = Number(deal?.ref_value);
      if (deal?.ref_type && v > 0) {
        const fee = deal.ref_type === "pct" ? [["USD", total.USD], ["CDF", total.CDF]].filter(x => x[1]).map(([c, t]) => `${Math.round(t * v) / 100} ${c}`).join(" + ") : `${v} USD`;
        await q("UPDATE v2_orders SET ref_by=?,ref_fee=? WHERE ref=?", promoter.user_id, fee, ref).run();
        await notify(env.DB, promoter.user_id, `Une commande a été passée sur votre recommandation (${ref}).`);
        await notify(env.DB, shop.seller_id, `Commande ${ref} venue d'un promoteur : ${fee} prévus si payée.`);
      }
    }
    await notify(env.DB, shop.seller_id, `Nouvelle commande ${ref} de ${client}`);
    return json({ ref, whatsapp: `https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(message)}` });
  }

  need(path.startsWith("/api/"), "Introuvable.", 404);
  need(user, "Connexion requise.", 401);
  if (path === "/api/reviews" && method === "POST") {
    const sid = +b.seller_id;
    if (b.remove) { need(user.admin, "Accès administrateur requis.", 403); await q("DELETE FROM v2_reviews WHERE seller_id=? AND user_id=?", sid, +b.remove).run(); return json({ ok: true }); }
    const stars = Math.floor(Number(b.stars));
    need(stars >= 1 && stars <= 5, "Note de 1 à 5.");
    need(sid !== user.id && await q("SELECT 1 x FROM v2_orders WHERE buyer_id=? AND seller_id=?", user.id, sid).first(), "Commande d'abord dans cette boutique pour donner un avis.", 403);
    await q("INSERT INTO v2_reviews VALUES(?,?,?,?,?) ON CONFLICT(seller_id,user_id) DO UPDATE SET stars=excluded.stars,comment=excluded.comment,created_at=excluded.created_at", sid, user.id, stars, txt(b.comment, 300), now).run();
    return json({ ok: true });
  }
  if (path === "/api/my-orders") return json({ orders: await all("SELECT o.ref,o.usd,o.cdf,o.status,o.created_at,s.shop FROM v2_orders o JOIN v2_sellers s ON s.user_id=o.seller_id WHERE o.buyer_id=? ORDER BY o.id DESC LIMIT 30", user.id) });

  const image = async (data, max) => { const key = random(16); await q("INSERT INTO v2_images VALUES(?,?)", key, jpegData(data, max)).run(); return key; };
  const dropImage = key => key ? q("DELETE FROM v2_images WHERE key=?", key).run() : null;
  const admins = async () => adminEmails.length ? all(`SELECT id FROM v2_users WHERE lower(email) IN (${adminEmails.map(() => "?")})`, ...adminEmails) : [];
  const note = (uid, text) => notify(env.DB, uid, text);

  const stats = async id => {
    const rows = await all("SELECT client,items,usd,cdf FROM v2_orders WHERE seller_id=? AND status IN ('paid','done') ORDER BY id DESC LIMIT 500", id), items = {}, clients = {};
    for (const o of rows) {
      clients[o.client] = (clients[o.client] || 0) + 1;
      for (const l of JSON.parse(o.items)) items[l.name] = (items[l.name] || 0) + l.qty;
    }
    const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { sales: rows.length, usd: rows.reduce((n, o) => n + o.usd, 0), cdf: rows.reduce((n, o) => n + o.cdf, 0), items: top(items), clients: top(clients) };
  };
  if (path === "/api/inbox/plan" && method === "POST") {
    need(await q("SELECT 1 x FROM v2_sellers WHERE user_id=? AND status='verified'", user.id).first(), "Réservé aux vendeurs vérifiés.", 403);
    const plan = PLANS[b.plan], level = Number(b.level), reference = txt(b.reference, 80), video = txt(b.video, 200);
    need(plan && [0, 1, 2, 3].includes(level), "Choisis une formule.");
    need(reference.length >= 4, "Indique la référence de la transaction.");
    need(!video || /^https:\/\/(www\.)?(youtube\.com|youtu\.be|tiktok\.com|vm\.tiktok\.com|facebook\.com)\//.test(video), "Vidéo : lien YouTube, TikTok ou Facebook.");
    need(!await q("SELECT 1 x FROM v2_payments WHERE user_id=? AND status='pending'", user.id).first(), "Un paiement est déjà en attente.", 409);
    const left = { ...QUOTA[level] }, picks = {};
    for (const [id, tier] of Object.entries(b.picks || {})) if (left[tier] > 0) { left[tier]--; picks[+id] = +tier; }
    const label = `${plan[0]} ${LEVELS[level]} ${plan[level + 1]} $ (${Object.keys(picks).length} article(s))`;
    await q("INSERT INTO v2_payments(user_id,operator,reference,created_at,plan,level,picks) VALUES(?,?,?,?,?,?,?)", user.id, `${txt(b.operator, 30)} · ${label}`, reference, now, b.plan, String(level), JSON.stringify({ picks, video: level || b.plan !== "starter" ? video : "" })).run();
    for (const a of await admins()) await note(a.id, `Abonnement à vérifier : ${label}`);
    return json({ ok: true });
  }
  if (path === "/api/inbox/ann" && method === "POST") {
    need(user.admin, "Accès administrateur requis.", 403);
    const text = txt(b.text, 400); need(text, "Écris l'annonce.");
    await q("INSERT INTO v2_ann(text,created_at) VALUES(?,?)", text, now).run();
    await q("INSERT INTO v2_notes(user_id,text,created_at) SELECT id,?,? FROM v2_users", "Annonce : " + text.slice(0, 180), now).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/count") return json({ n: (await q("SELECT (SELECT COUNT(*) FROM v2_messages WHERE to_id=?1 AND seen=0)+(SELECT COUNT(*) FROM v2_notes WHERE user_id=?1 AND seen=0) n", user.id).first()).n });
  if (path === "/api/inbox/last") return json({ text: (await q("SELECT text FROM v2_notes WHERE user_id=? ORDER BY id DESC LIMIT 1", user.id).first())?.text || "" });
  if (path === "/api/inbox" && method === "GET") {
    const s = await q("SELECT status,paid_until,pay,auto,descr,ref_type,ref_value,plan,level,plan_until FROM v2_sellers WHERE user_id=?", user.id).first();
    if (s?.status === "verified" && s.paid_until > now && s.paid_until < now + 3 * DAY && !await q("SELECT 1 x FROM v2_notes WHERE user_id=? AND created_at>? AND text LIKE 'Ton abonnement expire%'", user.id, now - DAY).first()) await note(user.id, "Ton abonnement expire bientôt. Pense à le renouveler.");
    const rows = await all("SELECT m.*,CASE WHEN m.from_id=?1 THEN m.to_id ELSE m.from_id END peer FROM v2_messages m WHERE m.from_id=?1 OR m.to_id=?1 ORDER BY m.id DESC LIMIT 300", user.id);
    const ids = [...new Set(rows.map(r => r.peer))].slice(0, 50);
    const names = ids.length ? await all(`SELECT u.id,COALESCE(s.shop,u.name) name FROM v2_users u LEFT JOIN v2_sellers s ON s.user_id=u.id WHERE u.id IN (${ids.map(() => "?")})`, ...ids) : [];
    return json({
      me: user.id, rows, names,
      spots: user.admin ? { every: (await q("SELECT every FROM v2_spotcfg WHERE id=1").first())?.every || "3,5,7", products: await all("SELECT p.id,p.name,p.spot,s.shop FROM v2_products p JOIN v2_sellers s ON s.user_id=p.seller_id WHERE p.status='approved' AND s.status='verified' ORDER BY s.shop,p.name LIMIT 300") } : null,
      refs: await all("SELECT o.ref,o.status,o.ref_fee,o.seller_id,u.name,s.shop FROM v2_orders o JOIN v2_users u ON u.id=CAST(o.ref_by AS INTEGER) JOIN v2_sellers s ON s.user_id=o.seller_id WHERE o.seller_id=?1 OR o.ref_by=?1 ORDER BY o.id DESC LIMIT 50", user.id),
      chat: await all("SELECT q,a FROM v2_aichat WHERE user_id=? AND day=? ORDER BY id", user.id, Math.floor((now + 36e5) / DAY)), seller: s?.status === "verified" ? { pay: s.pay || "{}", auto: s.auto || "", descr: s.descr || "", ref_type: s.ref_type || "",  ref_value: s.ref_value || "", plan: s.plan || "", level: +s.level || 0, until: s.paid_until,
        pending: !!await q("SELECT 1 x FROM v2_payments WHERE user_id=? AND status='pending'", user.id).first(),
        info: (await settings()).payment_info || "",
        products: await all("SELECT id,name FROM v2_products WHERE seller_id=? AND status='approved' ORDER BY name LIMIT 200", user.id),
        stats: ["business", "enterprise"].includes(s.plan) && +s.plan_until > now ? await stats(user.id) : null } : null,
      support: (await admins()).find(a => a.id !== user.id)?.id || 0,
      shops: await all("SELECT user_id id,shop name FROM v2_sellers WHERE status='verified' AND paid_until>? AND user_id!=? ORDER BY shop LIMIT 100", now, user.id),
      notes: await all("SELECT text,seen,created_at FROM v2_notes WHERE user_id=? ORDER BY id DESC LIMIT 30", user.id),
      orders: await all("SELECT o.id,o.ref,o.usd,o.cdf,o.status,o.pay_ref,o.seller_id,s.shop,s.pay FROM v2_orders o JOIN v2_sellers s ON s.user_id=o.seller_id WHERE o.buyer_id=? ORDER BY o.id DESC LIMIT 30", user.id)
    });
  }
  if (path === "/api/inbox/seen" && method === "POST") {
    if (b.peer) await q("UPDATE v2_messages SET seen=1 WHERE to_id=? AND from_id=?", user.id, +b.peer).run();
    else await q("UPDATE v2_notes SET seen=1 WHERE user_id=?", user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/send" && method === "POST") {
    const to = +b.to, body = txt(b.body, 1000);
    need(to && to !== user.id && (body || b.image), "Message vide.");
    const ok = user.admin || (await admins()).some(a => a.id === to) || await q("SELECT 1 x FROM v2_sellers WHERE user_id=?1 AND status='verified' UNION SELECT 1 FROM v2_messages WHERE from_id=?1 AND to_id=?2 UNION SELECT 1 FROM v2_orders WHERE buyer_id=?1 AND seller_id=?2", to, user.id).first();
    need(ok, "Destinataire non autorisé.", 403);
    need((await q("SELECT COUNT(*) n FROM v2_messages WHERE from_id=? AND created_at>?", user.id, now - 6e4).first()).n < 15, "Doucement : réessaie dans une minute.", 429);
    const img = b.image ? await image(b.image, 200000) : "";
    await q("INSERT INTO v2_messages(from_id,to_id,body,image,created_at) VALUES(?,?,?,?,?)", user.id, to, body, img, now).run();
    ctx.waitUntil(note(to, "Nouveau message de " + user.name));
    const auto = (await q("SELECT auto FROM v2_sellers WHERE user_id=? AND status='verified'", to).first())?.auto;
    if (auto && !await q("SELECT 1 x FROM v2_messages WHERE from_id=? AND to_id=? AND created_at>?", to, user.id, now - DAY / 2).first())
      await q("INSERT INTO v2_messages(from_id,to_id,body,created_at) VALUES(?,?,?,?)", to, user.id, "🤖 " + auto, now + 1).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/pay" && method === "POST") {
    const reference = txt(b.reference, 80);
    need(reference.length >= 4, "Indique la référence de la transaction.");
    const o = await q("SELECT id,ref,seller_id FROM v2_orders WHERE id=? AND buyer_id=? AND status IN ('new','contacted')", +b.id, user.id).first();
    need(o, "Commande introuvable ou déjà traitée.", 409);
    await q("UPDATE v2_orders SET pay_ref=? WHERE id=?", reference, o.id).run();
    const text = `Paiement à vérifier, commande ${o.ref}, référence ${reference}`;
    if (o.seller_id !== user.id) await q("INSERT INTO v2_messages(from_id,to_id,body,created_at) VALUES(?,?,?,?)", user.id, o.seller_id, text, now).run();
    await note(o.seller_id, text);
    return json({ ok: true });
  }
  if (path === "/api/inbox/numbers" && method === "POST") {
    await q("UPDATE v2_sellers SET pay=? WHERE user_id=? AND status='verified'", JSON.stringify({ "M-Pesa": txt(b.mpesa, 20), "Airtel Money": txt(b.airtel, 20), "Orange Money": txt(b.orange, 20) }), user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/auto" && method === "POST") {
    await q("UPDATE v2_sellers SET auto=? WHERE user_id=? AND status='verified'", txt(b.auto, 800), user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/thread") {
    const peer = Number(url.searchParams.get("peer"));
    await q("UPDATE v2_messages SET seen=1 WHERE to_id=? AND from_id=? AND seen=0", user.id, peer).run();
    return json({ rows: await all("SELECT *,?2 peer FROM v2_messages WHERE (from_id=?1 AND to_id=?2) OR (from_id=?2 AND to_id=?1) ORDER BY id DESC LIMIT 100", user.id, peer) });
  }
  if (path === "/api/inbox/shop" && method === "POST") {
    const type = ["pct", "fixed"].includes(b.ref_type) ? b.ref_type : "", v = Number(b.ref_value) || 0;
    need(!type || (v > 0 && (type !== "pct" || v <= 50)), "Indique une récompense valable (50 % au maximum).");
    await q("UPDATE v2_sellers SET descr=?,ref_type=?,ref_value=? WHERE user_id=? AND status='verified'", txt(b.descr, 200), type, type ? String(v) : "", user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/code" && method === "POST") {
    await q("INSERT OR IGNORE INTO v2_codes VALUES(?,?)", user.id, String(random(4)).slice(0, 8).toUpperCase()).run();
    return json({ code: (await q("SELECT code FROM v2_codes WHERE user_id=?", user.id).first()).code });
  }
  if (path === "/api/inbox/spot" && method === "POST") {
    need(user.admin, "Accès administrateur requis.", 403);
    if (b.every !== undefined) {
      const every = String(b.every).split(",").slice(0, 3).map(n => Math.max(0, Math.floor(Number(n)) || 0)).join(",");
      await q("INSERT INTO v2_spotcfg VALUES(1,?) ON CONFLICT(id) DO UPDATE SET every=excluded.every", every).run();
    } else await q("UPDATE v2_products SET spot=? WHERE id=?", ["1", "2", "3"].includes(b.spot) ? b.spot : "", +b.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/push") {
    if (method === "GET") return json({ key: (await vapid(env.DB)).pub });
    const e = txt(b.endpoint, 600);
    need(/^https:\/\/(fcm\.googleapis\.com|[\w.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)\//.test(e), "Alertes non prises en charge sur ce navigateur.");
    await q("INSERT INTO v2_push VALUES(?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id", e, user.id).run();
    return json({ ok: true });
  }
  if (path === "/api/inbox/ai" && method === "POST") {
    need(env.AI, "Assistant pas encore activé (liaison AI à ajouter dans Cloudflare).", 503);
    const question = txt(b.question, 600); need(question, "Écris ta question.");
    const r = await q("INSERT INTO v2_ai VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET n=n+1 RETURNING n", user.id, Math.floor((now + 36e5) / DAY)).first();
    const today = Math.floor((now + 36e5) / DAY);
    await q("DELETE FROM v2_aichat WHERE day<?", today).run();
    const past = (await all("SELECT q,a FROM v2_aichat WHERE user_id=? ORDER BY id DESC LIMIT 5", user.id)).reverse();
    const sp = await q("SELECT plan FROM v2_sellers WHERE user_id=? AND CAST(plan_until AS REAL)>?", user.id, now).first(), max = { business: 25, enterprise: 50 }[sp?.plan] || 10;
    need(r.n <= max, `Limite de ${max} questions par jour atteinte.`, 429);
    const items = (await catalog()).slice(0, 30).map(p => `${p.name} (${p.price} ${p.currency}, ${p.shop})`).join("; ");
    const sales = await q("SELECT COUNT(*) n,COALESCE(SUM(usd),0) usd,COALESCE(SUM(cdf),0) cdf FROM v2_orders WHERE seller_id=? AND status IN ('paid','done')", user.id).first();
    const mine = (await all("SELECT name,price,currency,qty FROM v2_products WHERE seller_id=? LIMIT 30", user.id)).map(p => `${p.name} (${p.price} ${p.currency}${p.qty ? ", stock " + p.qty : ""})`).join("; ");
    const out = await env.AI.run(env.AI_MODEL || "@cf/google/gemma-4-26b-a4b-it", { max_tokens: 500, chat_template_kwargs: { enable_thinking: false }, messages: [
      { role: "system", content: `Tu es Elsimart AI, assistant commercial à Kinshasa. Réponds en français, brièvement. Tu aides à choisir des produits, rédiger des descriptions et conseiller les vendeurs. N'invente aucun produit ni prix. Catalogue : ${items || "vide"}. Produits de cet utilisateur : ${mine || "aucun"}. Ventes payées de cet utilisateur : ${sales.n} (${sales.usd} USD, ${sales.cdf} CDF).` },
      ...past.flatMap(x => [{ role: "user", content: x.q }, { role: "assistant", content: x.a }]),
      { role: "user", content: question }] });
    const reply = out.choices?.[0]?.message?.content || out.response;
    if (reply) await q("INSERT INTO v2_aichat(user_id,day,q,a) VALUES(?,?,?,?)", user.id, today, question, reply).run();
    return json({ answer: out.choices?.[0]?.message?.content || out.response || "Pas de réponse, réessaie." });
  }
  async function saveProduct(sellerId, old, status) {
    const name = txt(b.name, 100), description = txt(b.description, 1000), price = amount(b.price), cur = currency(b.currency), category = txt(b.category, 30);
    need(category, "Choisis une catégorie.");
    const old_price = b.old_price ? amount(b.old_price) : 0;
    need(!old_price || old_price > price, "L'ancien prix doit dépasser le prix actuel.");
    let photos = old?.photos || "";
    if (b.photos?.length) { const keys = []; for (const d of b.photos.slice(0, 3)) keys.push(await image(d, 200000)); for (const k of photos.split(",")) await dropImage(k); photos = keys.join(","); }
    need(name, "Nom du produit requis.");
    let img = old?.image || "";
    if (b.image) { const next = await image(b.image, 400000); await dropImage(img); img = next; }
    if (old) await q("UPDATE v2_products SET name=?,description=?,price=?,currency=?,image=?,status=?,note='',category=?,old_price=?,photos=? WHERE id=?", name, description, price, cur, img, status, category, old_price, photos, old.id).run();
    let pid = old?.id;
    if (!old) {
      const s = await q("SELECT plan FROM v2_sellers WHERE user_id=? AND paid_until<?", sellerId, FOREVER).first();
      if (s && (!s.plan || s.plan === "starter")) need((await q("SELECT COUNT(*) n FROM v2_products WHERE seller_id=?", sellerId).first()).n < 50, "La formule Starter est limitée à 50 produits.");
    }
    if (!old) pid = (await q("INSERT INTO v2_products(seller_id,name,description,price,currency,image,status,category,old_price,photos) VALUES(?,?,?,?,?,?,?,?,?,?)", sellerId, name, description, price, cur, img, status, category, old_price, photos).run()).meta.last_row_id;
    if (!old) await q("UPDATE v2_products SET created=? WHERE id=?", String(Date.now()), pid).run();
    if (b.sizes !== undefined) await q("UPDATE v2_products SET sizes=? WHERE id=?", txt(b.sizes, 120), pid).run();
    if (b.qty !== undefined && String(b.qty) !== String(old?.qty ?? "")) {
      const n = b.qty === "" ? "" : String(Math.min(100000, Math.max(0, Math.floor(Number(b.qty) || 0))));
      await q("UPDATE v2_products SET qty=?,qty0=?,available=? WHERE id=?", n, n, n === "0" ? 0 : 1, pid).run();
    }
  }
  async function deleteProduct(p) { await q("DELETE FROM v2_products WHERE id=?", p.id).run(); await dropImage(p.image); for (const k of (p.photos || "").split(",")) await dropImage(k); }

  if (path === "/api/admin" || path.startsWith("/api/admin/")) {
    need(user.admin, "Accès administrateur requis.", 403);
    const adminShop = async s => {
      need(s.shop_name && s.shop_whatsapp, "Dans Réglages, renseigne d'abord le nom et le WhatsApp de ta boutique.");
      await q("INSERT INTO v2_sellers(user_id,shop,whatsapp,status,paid_until) VALUES(?,?,?,'verified',?) ON CONFLICT(user_id) DO UPDATE SET shop=excluded.shop,whatsapp=excluded.whatsapp,status='verified',paid_until=excluded.paid_until", user.id, s.shop_name, s.shop_whatsapp, FOREVER).run();
    };
    if (path === "/api/admin" && method === "GET") return json({
      sellers: await all("SELECT s.*,u.email,u.name,EXISTS(SELECT 1 FROM v2_ids i WHERE i.user_id=s.user_id) has_id FROM v2_sellers s JOIN v2_users u ON u.id=s.user_id ORDER BY s.user_id DESC"),
      payments: await all("SELECT p.*,s.shop FROM v2_payments p JOIN v2_sellers s ON s.user_id=p.user_id WHERE p.status='pending' ORDER BY p.id"),
      products: await all("SELECT p.*,s.shop FROM v2_products p JOIN v2_sellers s ON s.user_id=p.seller_id ORDER BY p.id DESC LIMIT 500"),
      settings: await settings(),
      stats: await q("SELECT (SELECT COUNT(*) FROM v2_users) users,(SELECT COUNT(*) FROM v2_orders) orders").first()
    });
    const doc = path.match(/^\/api\/admin\/id\/(\d+)$/);
    if (doc) {
      const row = await q("SELECT data FROM v2_ids WHERE user_id=?", +doc[1]).first();
      need(row, "Pièce introuvable.", 404);
      return jpeg(row.data, "no-store");
    }
    need(method === "POST", "Route introuvable.", 404);
    const months = () => { const m = Math.floor(Number(b.months)); need(m >= 1 && m <= 24, "Nombre de mois : 1 à 24."); return m; };
    const extend = (id, m) => q("UPDATE v2_sellers SET paid_until=MAX(paid_until,?)+? WHERE user_id=? AND status='verified' AND paid_until<?", now, m * 30 * DAY, id, FOREVER).run();

    if (path === "/api/admin/seller") {
      const id = +b.user_id, s = await q("SELECT status,paid_until FROM v2_sellers WHERE user_id=?", id).first();
      need(s, "Vendeur introuvable.", 404);
      need(id !== user.id, "Impossible sur ta propre boutique.");
      const rules = { approve: ["pending", "verified"], reject: ["pending", "rejected"], suspend: ["verified", "suspended"], restore: ["suspended", "verified"] };
      if (b.action === "extend") { need(s.status === "verified", "Vendeur non vérifié."); await extend(id, months()); }
      else {
        const rule = rules[b.action];
        need(rule && s.status === rule[0], "Action impossible dans cet état.", 409);
        await q("UPDATE v2_sellers SET status=?,note=? WHERE user_id=?", rule[1], txt(b.note, 300), id).run();
        if (rule[0] === "pending") await q("DELETE FROM v2_ids WHERE user_id=?", id).run(); // pièce effacée après décision
      }
      return json({ ok: true });
    }
    if (path === "/api/admin/payment") {
      const p = await q("SELECT user_id,plan,level,picks FROM v2_payments WHERE id=? AND status='pending'", +b.id).first();
      need(p, "Paiement déjà traité ou introuvable.", 409);
      const approve = b.action === "approve", m = approve ? months() : 0;
      const r = await q("UPDATE v2_payments SET status=?,months=? WHERE id=? AND status='pending'", approve ? "approved" : "rejected", m, +b.id).run();
      if (approve && r.meta.changes) {
        await extend(p.user_id, m);
        if (p.plan) {
          const extra = JSON.parse(p.picks || "{}");
          await q("UPDATE v2_sellers SET plan=?,level=?,plan_until=?,video=? WHERE user_id=?", p.plan, p.level, String(now + m * 30 * DAY), extra.video || "", p.user_id).run();
          await q("UPDATE v2_products SET spot='' WHERE seller_id=?", p.user_id).run();
          for (const [id, tier] of Object.entries(extra.picks || {})) await q("UPDATE v2_products SET spot=? WHERE id=? AND seller_id=?", String(tier), +id, p.user_id).run();
        }
      }
      if (r.meta.changes) await note(p.user_id, approve ? "Abonnement activé. Merci !" : "Paiement d'abonnement refusé. Vérifie la référence.");
      return json({ ok: true });
    }
    if (path === "/api/admin/review") {
      const p = await q("SELECT id,image,photos FROM v2_products WHERE id=?", +b.id).first();
      need(p, "Produit introuvable.", 404);
      if (b.action === "delete") await deleteProduct(p);
      else {
        need(b.action === "approve" || b.action === "reject", "Action invalide.");
        await q("UPDATE v2_products SET status=?,note=? WHERE id=?", b.action === "approve" ? "approved" : "rejected", txt(b.note, 300), p.id).run();
      }
      return json({ ok: true });
    }
    if (path === "/api/admin/product") {
      let old = null;
      if (b.id) { old = await q("SELECT * FROM v2_products WHERE id=?", +b.id).first(); need(old, "Produit introuvable.", 404); }
      else await adminShop(await settings());
      await saveProduct(user.id, old, old ? old.status : "approved");
      return json({ ok: true });
    }
    if (path === "/api/admin/settings") {
      const old = await settings(), next = {};
      for (const [k, max] of [["site_name", 40], ["payment_info", 600], ["banner_text", 200], ["shop_name", 60]]) if (k in b) next[k] = txt(b[k], max);
      if ("rate" in b) next.rate = b.rate === "" ? "" : String(amount(b.rate));
      if (b.shop_whatsapp) next.shop_whatsapp = phone(b.shop_whatsapp);
      if (b.banner) { next.banner_image = await image(b.banner, 400000); await dropImage(old.banner_image); }
      if (b.remove_banner) { next.banner_image = ""; await dropImage(old.banner_image); }
      for (const [k, v] of Object.entries(next)) await q("INSERT INTO v2_settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v).run();
      const s = { ...old, ...next };
      if (s.shop_name && s.shop_whatsapp) await adminShop(s);
      return json({ ok: true });
    }
    throw new Bad("Route introuvable.", 404);
  }

  // Espace vendeur
  const seller = await q("SELECT * FROM v2_sellers WHERE user_id=?", user.id).first();
  const me = user.id;
  if (path === "/api/seller" && method === "GET") {
    if (!seller) return json({ seller: null });
    return json({
      seller, payment_info: (await settings()).payment_info || "",
      payments: await all("SELECT * FROM v2_payments WHERE user_id=? ORDER BY id DESC LIMIT 10", me),
      products: await all("SELECT * FROM v2_products WHERE seller_id=? ORDER BY id DESC", me),
      orders: await all("SELECT id,ref,client,phone,items,usd,cdf,status,created_at FROM v2_orders WHERE seller_id=? ORDER BY id DESC LIMIT 500", me),
      customers: await all("SELECT id,name,phone FROM v2_customers WHERE seller_id=? ORDER BY name", me),
      reminders: await all("SELECT * FROM v2_reminders WHERE seller_id=? ORDER BY done,due", me)
    });
  }
  const profile = () => { const shop = txt(b.shop, 60); need(shop, "Nom de boutique requis."); return [shop, phone(b.whatsapp), txt(b.city, 60)]; };
  if (path === "/api/seller/apply" && method === "POST") {
    need(!seller || ["pending", "rejected"].includes(seller.status), "Demande déjà traitée.", 409);
    const p = profile(), doc = jpegData(b.id_image, 700000);
    await q("INSERT INTO v2_sellers(user_id,shop,whatsapp,city) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET shop=excluded.shop,whatsapp=excluded.whatsapp,city=excluded.city,status='pending',note=''", me, ...p).run();
    await q("INSERT INTO v2_ids VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data", me, doc).run();
    return json({ ok: true });
  }
  need(seller?.status === "verified", "Compte vendeur non vérifié.", 403);
  const active = seller.paid_until > now;
  if (path === "/api/seller/profile" && method === "POST") {
    await q("UPDATE v2_sellers SET shop=?,whatsapp=?,city=? WHERE user_id=?", ...profile(), me).run();
    if (b.shop_image) { const k = await image(b.shop_image, 200000); await dropImage(seller.image); await q("UPDATE v2_sellers SET image=? WHERE user_id=?", k, me).run(); }
    return json({ ok: true });
  }
  if (path === "/api/seller/payment" && method === "POST") {
    const reference = txt(b.reference, 80);
    need(reference.length >= 4, "Indique la référence de la transaction.");
    need(!await q("SELECT 1 x FROM v2_payments WHERE user_id=? AND status='pending'", me).first(), "Un paiement est déjà en attente.", 409);
    await q("INSERT INTO v2_payments(user_id,operator,reference,created_at) VALUES(?,?,?,?)", me, txt(b.operator, 30), reference, now).run();
    for (const a of await admins()) await note(a.id, `Abonnement à vérifier : ${seller.shop}`);
    return json({ ok: true });
  }
  const m = path.match(/^\/api\/seller\/(products|orders|customers|reminders)(?:\/(\d+))?$/);
  need(m, "Route introuvable.", 404);
  const [, kind, rawId] = m, id = Number(rawId || b.id || 0);
  const own = id ? await q(`SELECT * FROM v2_${kind} WHERE id=? AND seller_id=?`, id, me).first() : null;
  need(!id || own, "Élément introuvable.", 404);

  if (method === "DELETE") {
    need(own && kind !== "orders", "Action impossible.");
    if (kind === "products") await deleteProduct(own);
    else await q(`DELETE FROM v2_${kind} WHERE id=?`, id).run();
  } else if (kind === "products" && method === "PATCH") {
    need(own, "Élément introuvable.", 404);
    await q("UPDATE v2_products SET available=? WHERE id=?", b.available ? 1 : 0, id).run();
  } else if (kind === "products" && method === "POST") {
    need(active, "Abonnement inactif : paie ton abonnement pour publier.", 403);
    if (!own) need((await q("SELECT COUNT(*) n FROM v2_products WHERE seller_id=?", me).first()).n < 100, "Limite de 100 produits atteinte.");
    await saveProduct(me, own, user.admin ? "approved" : "pending");
  } else if (kind === "orders" && method === "PATCH") {
    need(own && ["new", "contacted", "paid", "done", "cancelled"].includes(b.status), "Statut invalide.");
    await q("UPDATE v2_orders SET status=? WHERE id=?", b.status, id).run();
    const sold = ["paid", "done"].includes(b.status), done = own.stocked === "1";
    if (sold ? !done : done && b.status === "cancelled") {
      for (const l of JSON.parse(own.items)) {
        const p = l.id && await q("SELECT id,name,qty,qty0 FROM v2_products WHERE id=? AND seller_id=?", l.id, me).first();
        if (!p || p.qty === "" || p.qty == null) continue;
        const before = Number(p.qty), after = Math.max(0, before + (sold ? -l.qty : l.qty)), low = Number(p.qty0) / 3;
        await q("UPDATE v2_products SET qty=?,available=? WHERE id=?", String(after), after ? 1 : 0, p.id).run();
        if (!after) await note(me, `Stock épuisé : ${p.name}`);
        else if (before > low && after <= low) await note(me, `Stock à surveiller : ${p.name}, il reste environ ${after}`);
      }
      await q("UPDATE v2_orders SET stocked=? WHERE id=?", sold ? "1" : "", id).run();
    }
    if (b.status !== own.status) await note(own.buyer_id, `Commande ${own.ref} : ${({ new: "nouvelle", contacted: "vendeur en contact", paid: "paiement confirmé", done: "livrée", cancelled: "annulée" })[b.status]}`);
  } else if (kind === "orders" && method === "POST") {
    const client = txt(b.client, 60), label = txt(b.label, 100) || "Vente", price = amount(b.amount), cur = currency(b.currency);
    need(client, "Nom du client requis.");
    await q("INSERT INTO v2_orders(ref,seller_id,client,items,usd,cdf,status,created_at) VALUES(?,?,?,?,?,?,?,?)", "MAN-" + random(3).toUpperCase(), me, client, JSON.stringify([{ name: label, qty: 1, price, currency: cur }]), cur === "USD" ? price : 0, cur === "CDF" ? price : 0, b.paid ? "paid" : "new", now).run();
  } else if (kind === "customers" && method === "POST") {
    const name = txt(b.name, 60); need(name, "Nom requis.");
    await q("INSERT INTO v2_customers(seller_id,name,phone) VALUES(?,?,?)", me, name, txt(b.phone, 20)).run();
  } else if (kind === "reminders" && method === "POST") {
    const client = txt(b.client, 60), due = txt(b.due, 10);
    need(client && /^\d{4}-\d\d-\d\d$/.test(due), "Client et date requis.");
    await q("INSERT INTO v2_reminders(seller_id,client,note,due) VALUES(?,?,?,?)", me, client, txt(b.note, 300), due).run();
  } else if (kind === "reminders" && method === "PATCH") {
    need(own, "Élément introuvable.", 404);
    await q("UPDATE v2_reminders SET done=1 WHERE id=?", id).run();
  } else throw new Bad("Action impossible.", 405);
  return json({ ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname;
    // Page admin servie uniquement à l'adresse secrète (ADMIN_PATH)
    if (path === "/" + (env.ADMIN_PATH || "admin")) return env.ASSETS.fetch(new Request(new URL("/admin", url)));
    if (path === "/admin" || path === "/admin.html") return new Response("Page introuvable", { status: 404 });
    if (!path.startsWith("/api/") && !path.startsWith("/img/")) return env.ASSETS.fetch(request);
    try {
      need(env.DB, "Base D1 non liée (nom de liaison : DB).", 503);
      await init(env.DB);
      return await route(request, env, url, ctx);
    } catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status);
      console.log(e.stack);
      return json({ error: "Erreur serveur : " + e.message }, 500);
    }
  }
};
