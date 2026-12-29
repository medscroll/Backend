const COOKIE = "market_session";
const ITERATIONS = 100000;
const encoder = new TextEncoder();

const SCHEMA = [
`CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 salt TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'seller',
 seller_status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
)`,
`CREATE TABLE IF NOT EXISTS shops (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 seller_id INTEGER NOT NULL UNIQUE,
 name TEXT NOT NULL,
 whatsapp TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id)
)`,
`CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 seller_id INTEGER NOT NULL,
 shop_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 description TEXT DEFAULT '',
 price REAL NOT NULL,
 currency TEXT NOT NULL CHECK(currency IN ('CDF','USD')),
 image_url TEXT DEFAULT '',
 whatsapp TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id),
 FOREIGN KEY(shop_id) REFERENCES shops(id)
)`,
`CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 seller_id INTEGER NOT NULL,
 buyer_name TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'new',
 items_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id)
)`,
`CREATE TABLE IF NOT EXISTS subscriptions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 seller_id INTEGER NOT NULL,
 plan TEXT NOT NULL,
 operator TEXT NOT NULL,
 reference TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id)
)`
];

const json = (data, status=200, headers={}) => new Response(JSON.stringify(data), {
 status, headers: {"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}
});
const fail = (message,status=400)=>json({error:message},status);
const random = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
async function sha(text){return b64(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(text))))}
async function passwordHash(password,salt){
 const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:fromB64(salt),iterations:ITERATIONS,hash:"SHA-256"},key,256);
 return b64(new Uint8Array(bits));
}
async function readBody(req){try{return await req.json()}catch{return null}}
function validEmail(s){return typeof s==="string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length<=190}
function cookie(token){return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`}
function clearCookie(){return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`}
function getCookie(req){return (req.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)||""}
let schemaReady;
async function init(db){
 if(!schemaReady) schemaReady=(async()=>{for(const sql of SCHEMA) await db.prepare(sql).run();})();
 return schemaReady;
}
async function currentUser(req,db){
 const token=getCookie(req);if(!token)return null;
 const hash=await sha(token);
 const row=await db.prepare(`SELECT u.id,u.email,u.role,u.seller_status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).bind(hash,Date.now()).first();
 return row||null;
}
async function requireUser(req,db){const u=await currentUser(req,db);if(!u)throw new Error("Connexion requise.");return u}
function admin(u){if(u.role!=="admin")throw new Error("Accès administrateur refusé.");}
function seller(u){if(u.role!=="seller"||u.seller_status!=="approved")throw new Error("Compte vendeur non encore approuvé.");}
async function session(db,userId){
 const token=b64(random(32)),hash=await sha(token);
 await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(hash,userId,Date.now()+7*86400000).run();
 return token;
}
async function register(req,env){
 const b=await readBody(req);if(!b||!validEmail(b.email)||typeof b.password!=="string"||b.password.length<10)return fail("E-mail invalide ou mot de passe trop court (10 caractères minimum).");
 const email=b.email.trim().toLowerCase(),salt=b64(random(16)),hash=await passwordHash(b.password,salt);
 try{
  const r=await env.DB.prepare("INSERT INTO users(email,password_hash,salt,role,seller_status) VALUES(?,?,?,'seller','pending')").bind(email,hash,salt).run();
  await env.DB.prepare("INSERT INTO shops(seller_id,name,status) VALUES(?,?,?)").bind(r.meta.last_row_id,email.split("@")[0],"pending").run();
  return json({ok:true,message:"Demande vendeur enregistrée. Attendez l'approbation."},201);
 }catch{return fail("Cette adresse e-mail est déjà utilisée.");}
}
async function login(req,env){
 const b=await readBody(req);if(!b||!validEmail(b.email)||typeof b.password!=="string")return fail("Informations invalides.");
 const u=await env.DB.prepare("SELECT id,email,role,seller_status,password_hash,salt FROM users WHERE email=?").bind(b.email.trim().toLowerCase()).first();
 if(!u||await passwordHash(b.password,u.salt)!==u.password_hash)return fail("E-mail ou mot de passe incorrect.",401);
 const token=await session(env.DB,u.id);
 return json({user:{id:u.id,email:u.email,role:u.role,seller_status:u.seller_status}},200,{"set-cookie":cookie(token)});
}
async function setupAdmin(req,env){
 const b=await readBody(req);
 if(!env.ADMIN_SETUP_KEY)return fail("Le secret ADMIN_SETUP_KEY n'est pas configuré dans Cloudflare.",503);
 if(!b||b.key!==env.ADMIN_SETUP_KEY)return fail("Clé d'initialisation incorrecte.",403);
 if(!validEmail(b.email)||typeof b.password!=="string"||b.password.length<12)return fail("E-mail invalide ou mot de passe inférieur à 12 caractères.");
 const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first();
 if(count.n>0)return fail("L'administrateur existe déjà.",409);
 const salt=b64(random(16)),hash=await passwordHash(b.password,salt);
 const r=await env.DB.prepare("INSERT INTO users(email,password_hash,salt,role,seller_status) VALUES(?,?,?,'admin','approved')").bind(b.email.trim().toLowerCase(),hash,salt).run();
 const token=await session(env.DB,r.meta.last_row_id);
 return json({user:{id:r.meta.last_row_id,email:b.email,role:"admin"}},200,{"set-cookie":cookie(token)});
}
async function handle(req,env){
 const url=new URL(req.url),p=url.pathname,m=req.method,db=env.DB;
 if(p==="/api/health")return json({ok:true});
 if(p==="/api/auth/register"&&m==="POST")return register(req,env);
 if(p==="/api/auth/login"&&m==="POST")return login(req,env);
 if(p==="/api/auth/logout"&&m==="POST"){const t=getCookie(req);if(t)await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha(t)).run();return json({ok:true},200,{"set-cookie":clearCookie()})}
 if(p==="/api/auth/me"&&m==="GET"){const u=await currentUser(req,db);return u?json({user:u}):fail("Non connecté.",401)}
 if(p==="/api/admin/setup"&&m==="POST")return setupAdmin(req,env);

 if(p==="/api/products"&&m==="GET"){
  const q=(url.searchParams.get("q")||"").slice(0,100),c=url.searchParams.get("currency")||"";
  let sql="SELECT p.id,p.name,p.description,p.price,p.currency,p.image_url,p.whatsapp,s.name AS shop_name FROM products p JOIN shops s ON s.id=p.shop_id WHERE p.status='approved' AND s.status='approved'";
  const args=[];if(q){sql+=" AND (p.name LIKE ? OR s.name LIKE ?)";args.push("%"+q+"%","%"+q+"%")}if(c==="CDF"||c==="USD"){sql+=" AND p.currency=?";args.push(c)}sql+=" ORDER BY p.created_at DESC LIMIT 100";
  const rows=await db.prepare(sql).bind(...args).all();return json({products:rows.results||[]});
 }
 if(p==="/api/orders"&&m==="POST"){
  const b=await readBody(req);if(!b||!Array.isArray(b.items)||!b.items.length||b.items.length>30)return fail("Panier invalide.");
  const ids=[...new Set(b.items.map(Number).filter(Number.isInteger))];if(!ids.length)return fail("Panier vide.");
  const placeholders=ids.map(()=>"?").join(",");
  const rows=(await db.prepare(`SELECT id,seller_id,name,price,currency FROM products WHERE status='approved' AND id IN (${placeholders})`).bind(...ids).all()).results;
  if(rows.length!==ids.length)return fail("Un produit n'est plus disponible.");
  const groups={};for(const x of rows)(groups[x.seller_id]??=[]).push(x);
  for(const [sellerId,items] of Object.entries(groups))await db.prepare("INSERT INTO orders(seller_id,items_json) VALUES(?,?)").bind(Number(sellerId),JSON.stringify(items)).run();
  return json({ok:true});
 }
 if(p.startsWith("/api/")){
  let u;try{u=await requireUser(req,db)}catch(e){return fail(e.message,401)}
  if(p==="/api/seller/dashboard"&&m==="GET"){try{seller(u)}catch(e){return fail(e.message,403)}const a=await db.prepare("SELECT COUNT(*) n FROM products WHERE seller_id=?").bind(u.id).first(),b=await db.prepare("SELECT COUNT(*) n FROM orders WHERE seller_id=?").bind(u.id).first();return json({products:a.n,orders:b.n,status:u.seller_status})}
  if(p==="/api/seller/products"&&m==="GET"){try{seller(u)}catch(e){return fail(e.message,403)}const r=await db.prepare("SELECT id,name,price,currency,status FROM products WHERE seller_id=? ORDER BY id DESC").bind(u.id).all();return json({products:r.results})}
  if(p==="/api/seller/products"&&m==="POST"){try{seller(u)}catch(e){return fail(e.message,403)}const b=await readBody(req);if(!b||typeof b.name!=="string"||!b.name.trim()||!Number.isFinite(Number(b.price))||Number(b.price)<=0||!["CDF","USD"].includes(b.currency))return fail("Informations produit invalides.");const shop=await db.prepare("SELECT id FROM shops WHERE seller_id=?").bind(u.id).first();await db.prepare("INSERT INTO products(seller_id,shop_id,name,description,price,currency,image_url,whatsapp,status) VALUES(?,?,?,?,?,?,?,?, 'pending')").bind(u.id,shop.id,b.name.trim().slice(0,120),String(b.description||"").slice(0,2000),Number(b.price),b.currency,String(b.image_url||"").slice(0,500),String(b.whatsapp||"").replace(/\D/g,"").slice(0,20)).run();return json({ok:true},201)}
  if(p==="/api/seller/orders"&&m==="GET"){try{seller(u)}catch(e){return fail(e.message,403)}const r=await db.prepare("SELECT id,status,items_json FROM orders WHERE seller_id=? ORDER BY id DESC LIMIT 100").bind(u.id).all();return json({orders:r.results.map(o=>({id:o.id,status:o.status,items:JSON.parse(o.items_json).map(x=>x.name).join(", ")}))})}
  const orderMatch=p.match(/^\/api\/seller\/orders\/(\d+)$/);if(orderMatch&&m==="PATCH"){try{seller(u)}catch(e){return fail(e.message,403)}const b=await readBody(req);if(!["new","confirmed","preparing","delivered","cancelled"].includes(b?.status))return fail("Statut invalide.");await db.prepare("UPDATE orders SET status=? WHERE id=? AND seller_id=?").bind(b.status,Number(orderMatch[1]),u.id).run();return json({ok:true})}
  if(p==="/api/seller/subscription"&&m==="GET"){const r=await db.prepare("SELECT status FROM subscriptions WHERE seller_id=? ORDER BY id DESC LIMIT 1").bind(u.id).first();return json({status:r?.status||"inactive"})}
  if(p==="/api/seller/subscription"&&m==="POST"){const b=await readBody(req);if(!["monthly","yearly"].includes(b?.plan)||!["M-Pesa","Orange Money","Airtel Money"].includes(b?.operator)||typeof b.reference!=="string"||!b.reference.trim())return fail("Informations de paiement invalides.");await db.prepare("INSERT INTO subscriptions(seller_id,plan,operator,reference) VALUES(?,?,?,?)").bind(u.id,b.plan,b.operator,b.reference.trim().slice(0,100)).run();return json({ok:true},201)}
  if(p.startsWith("/api/admin/")){
   try{admin(u)}catch(e){return fail(e.message,403)}
   if(p==="/api/admin/dashboard"&&m==="GET"){const a=await db.prepare("SELECT COUNT(*) n FROM users WHERE role='seller'").first(),b=await db.prepare("SELECT COUNT(*) n FROM products").first(),c=await db.prepare("SELECT COUNT(*) n FROM orders").first(),d=await db.prepare("SELECT COUNT(*) n FROM subscriptions WHERE status='pending'").first();return json({vendeurs:a.n,produits:b.n,commandes:c.n,"paiements à vérifier":d.n})}
   if(p==="/api/admin/sellers"&&m==="GET"){const r=await db.prepare("SELECT id,email,seller_status AS status FROM users WHERE role='seller' ORDER BY id DESC").all();return json({sellers:r.results})}
   const sm=p.match(/^\/api\/admin\/sellers\/(\d+)$/);if(sm&&m==="PATCH"){const b=await readBody(req);if(!["approved","rejected","suspended"].includes(b?.status))return fail("Statut invalide.");await db.prepare("UPDATE users SET seller_status=? WHERE id=? AND role='seller'").bind(b.status,Number(sm[1])).run();await db.prepare("UPDATE shops SET status=? WHERE seller_id=?").bind(b.status==="approved"?"approved":"suspended",Number(sm[1])).run();return json({ok:true})}
   if(p==="/api/admin/products"&&m==="GET"){const r=await db.prepare("SELECT p.id,p.name,p.status,u.email FROM products p JOIN users u ON u.id=p.seller_id ORDER BY p.id DESC LIMIT 200").all();return json({products:r.results})}
   const pm=p.match(/^\/api\/admin\/products\/(\d+)$/);if(pm&&m==="PATCH"){const b=await readBody(req);if(!["approved","rejected","suspended"].includes(b?.status))return fail("Statut invalide.");await db.prepare("UPDATE products SET status=? WHERE id=?").bind(b.status,Number(pm[1])).run();return json({ok:true})}
   if(p==="/api/admin/subscriptions"&&m==="GET"){const r=await db.prepare("SELECT s.id,s.plan,s.operator,s.reference,s.status,u.email FROM subscriptions s JOIN users u ON u.id=s.seller_id ORDER BY s.id DESC").all();return json({subscriptions:r.results})}
   const sub=p.match(/^\/api\/admin\/subscriptions\/(\d+)$/);if(sub&&m==="PATCH"){const b=await readBody(req);if(!["approved","rejected"].includes(b?.status))return fail("Statut invalide.");await db.prepare("UPDATE subscriptions SET status=? WHERE id=?").bind(b.status,Number(sub[1])).run();return json({ok:true})}
   if(p==="/api/admin/shops"&&m==="GET"){const r=await db.prepare("SELECT s.id,s.name,s.status,u.email FROM shops s JOIN users u ON u.id=s.seller_id ORDER BY s.id DESC").all();return json({shops:r.results})}
  }
  return fail("Route API inconnue.",404);
 }
 return env.ASSETS.fetch(req);
}
export default {
 async fetch(request,env,ctx){
  if(!env.DB)return fail("La base D1 n'est pas liée sous le nom DB.",500);
  try{await init(env.DB);return await handle(request,env)}catch(e){return fail("Erreur serveur : "+(e?.message||"inconnue"),500)}
 }
};