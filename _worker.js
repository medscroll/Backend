const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'buyer',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
)`,
  `CREATE TABLE IF NOT EXISTS subscriptions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL UNIQUE,
 shop_name TEXT NOT NULL,
 plan TEXT NOT NULL,
 operator TEXT,
 payment_reference TEXT,
 status TEXT NOT NULL DEFAULT 'pending',
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
)`,
  `CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 seller_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 description TEXT DEFAULT '',
 price INTEGER NOT NULL,
 image_url TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id)
)`,
  `CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 product_id INTEGER NOT NULL,
 seller_id INTEGER NOT NULL,
 buyer_id INTEGER NOT NULL,
 note TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'new',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(product_id) REFERENCES products(id),
 FOREIGN KEY(seller_id) REFERENCES users(id),
 FOREIGN KEY(buyer_id) REFERENCES users(id)
)`
];

const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}
});
const fail = (message,status=400)=>json({error:message},status);
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const random = n => { const b=new Uint8Array(n); crypto.getRandomValues(b); return b; };
async function hashText(s){ return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))); }
async function passwordHash(password,salt){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:120000,hash:"SHA-256"},key,256);
 return salt+":"+hex(bits);
}
async function verifyPassword(password,stored){
 const [salt]=stored.split(":"); return await passwordHash(password,salt)===stored;
}
function cookie(name,value,maxAge){return `${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;}
function getCookie(request,name){return (request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(name+"="))?.slice(name.length+1)||"";}
async function body(request){try{return await request.json();}catch{return {};}}
async function currentUser(request,env){
 const token=getCookie(request,"session"); if(!token)return null;
 const th=await hashText(token);
 return await env.DB.prepare("SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(th,Date.now()).first();
}
async function requireUser(request,env){const u=await currentUser(request,env);return u||null;}
function admin(u){return u?.role==="admin";}
async function init(env){for(const statement of SCHEMA) await env.DB.prepare(statement).run();}
async function createSession(userId,env){
 const token=hex(random(32)), th=await hashText(token), expires=Date.now()+30*24*60*60*1000;
 await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(th,userId,expires).run();
 return token;
}
export default {
 async fetch(request,env){
  try{
   await init(env);
   const url=new URL(request.url), path=url.pathname, method=request.method;
   if(path.startsWith("/api/")){
    if(method==="OPTIONS")return new Response(null,{headers:{"Access-Control-Allow-Origin":url.origin,"Access-Control-Allow-Credentials":"true","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS"}});
    if(path==="/api/health")return json({ok:true,service:"marketplace-api"});
    if(path==="/api/admin/setup"&&method==="POST"){
      if(!env.ADMIN_SETUP_KEY)return fail("Configure d'abord le secret ADMIN_SETUP_KEY dans Cloudflare.",503);
      const b=await body(request);
      if(b.setup_key!==env.ADMIN_SETUP_KEY)return fail("Clé de configuration incorrecte.",403);
      const existing=await env.DB.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").first();
      if(existing)return fail("Un administrateur existe déjà.",409);
      if(!b.email||!b.password||b.password.length<12)return fail("Email et mot de passe d'au moins 12 caractères requis.");
      const ph=await passwordHash(b.password,hex(random(16)));
      const r=await env.DB.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'admin')").bind(b.name||"Administrateur",String(b.email).toLowerCase(),ph).run();
      return json({ok:true,admin_id:r.meta.last_row_id});
    }
    if(path==="/api/register"&&method==="POST"){
      const b=await body(request), name=String(b.name||"").trim(), email=String(b.email||"").trim().toLowerCase(), password=String(b.password||"");
      if(name.length<2||!email.includes("@")||password.length<8)return fail("Nom, email valide et mot de passe de 8 caractères minimum requis.");
      const ph=await passwordHash(password,hex(random(16)));
      try{const r=await env.DB.prepare("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)").bind(name,email,ph).run();
        const token=await createSession(r.meta.last_row_id,env);
        return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":cookie("session",token,2592000)}});
      }catch{return fail("Cet email est déjà utilisé.",409);}
    }
    if(path==="/api/login"&&method==="POST"){
      const b=await body(request), email=String(b.email||"").toLowerCase();
      const u=await env.DB.prepare("SELECT id,password_hash FROM users WHERE email=?").bind(email).first();
      if(!u||!await verifyPassword(String(b.password||""),u.password_hash))return fail("Email ou mot de passe incorrect.",401);
      const token=await createSession(u.id,env);
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":cookie("session",token,2592000)}});
    }
    if(path==="/api/logout"&&method==="POST"){
      const token=getCookie(request,"session"); if(token)await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hashText(token)).run();
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":cookie("session","",0)}});
    }
    if(path==="/api/me"&&method==="GET"){const u=await currentUser(request,env);return u?json({user:u}):fail("Non connecté.",401);}
    if(path==="/api/products"&&method==="GET"){
      const {results}=await env.DB.prepare("SELECT p.*,u.name AS seller_name,COALESCE(s.shop_name,u.name) AS shop_name FROM products p JOIN users u ON u.id=p.seller_id LEFT JOIN subscriptions s ON s.user_id=u.id WHERE u.role='seller' ORDER BY p.id DESC").all();
      return json({products:results});
    }
    if(path==="/api/products"&&method==="POST"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      if(u.role!=="seller"&&!admin(u))return fail("Un abonnement vendeur actif est nécessaire.",403);
      const b=await body(request),name=String(b.name||"").trim(),price=Number(b.price);
      if(!name||!Number.isFinite(price)||price<0)return fail("Nom et prix valides requis.");
      await env.DB.prepare("INSERT INTO products(seller_id,name,description,price,image_url) VALUES(?,?,?,?,?)").bind(u.id,name,String(b.description||""),Math.round(price),String(b.image_url||"")).run();
      return json({ok:true});
    }
    if(path==="/api/my-products"&&method==="GET"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const {results}=await env.DB.prepare("SELECT * FROM products WHERE seller_id=? ORDER BY id DESC").bind(u.id).all();return json({products:results});
    }
    const productMatch=path.match(/^\/api\/products\/(\d+)$/);
    if(productMatch&&method==="DELETE"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const id=Number(productMatch[1]),p=await env.DB.prepare("SELECT seller_id FROM products WHERE id=?").bind(id).first();
      if(!p)return fail("Produit introuvable.",404);if(p.seller_id!==u.id&&!admin(u))return fail("Accès refusé.",403);
      await env.DB.prepare("DELETE FROM products WHERE id=?").bind(id).run();return json({ok:true});
    }
    if(path==="/api/subscription"&&method==="GET"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const s=await env.DB.prepare("SELECT * FROM subscriptions WHERE user_id=?").bind(u.id).first();return json(s||{status:"none"});
    }
    if(path==="/api/subscription"&&method==="POST"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const b=await body(request);if(!String(b.shop_name||"").trim())return fail("Nom de boutique requis.");
      if(u.role==="admin")return fail("L'administrateur ne peut pas demander un abonnement vendeur.");
      await env.DB.prepare("INSERT INTO subscriptions(user_id,shop_name,plan,operator,payment_reference,status,updated_at) VALUES(?,?,?,?,?,'pending',CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET shop_name=excluded.shop_name,plan=excluded.plan,operator=excluded.operator,payment_reference=excluded.payment_reference,status=CASE WHEN subscriptions.status='active' THEN 'active' ELSE 'pending' END,updated_at=CURRENT_TIMESTAMP").bind(u.id,String(b.shop_name),String(b.plan||"mensuel"),String(b.operator||""),String(b.payment_reference||"")).run();
      return json({ok:true});
    }
    if(path==="/api/admin/overview"&&method==="GET"){
      const u=await requireUser(request,env);if(!admin(u))return fail("Accès administrateur requis.",403);
      const count=async sql=>(await env.DB.prepare(sql).first())?.n||0;
      const {results}=await env.DB.prepare("SELECT s.user_id,s.shop_name,s.operator,s.payment_reference,u.name,u.email FROM subscriptions s JOIN users u ON u.id=s.user_id WHERE s.status='pending' ORDER BY s.id").all();
      return json({users:await count("SELECT COUNT(*) n FROM users"),sellers:await count("SELECT COUNT(*) n FROM users WHERE role='seller'"),products:await count("SELECT COUNT(*) n FROM products"),pending:results.length,requests:results});
    }
    if(path==="/api/admin/approve"&&method==="POST"){
      const u=await requireUser(request,env);if(!admin(u))return fail("Accès administrateur requis.",403);
      const b=await body(request),id=Number(b.user_id);if(!id)return fail("Utilisateur invalide.");
      const s=await env.DB.prepare("SELECT id FROM subscriptions WHERE user_id=?").bind(id).first();if(!s)return fail("Demande introuvable.",404);
      await env.DB.batch([
        env.DB.prepare("UPDATE subscriptions SET status='active',updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(id),
        env.DB.prepare("UPDATE users SET role='seller' WHERE id=?").bind(id)
      ]);return json({ok:true});
    }
    if(path==="/api/orders"&&method==="POST"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const b=await body(request),p=await env.DB.prepare("SELECT id,seller_id FROM products WHERE id=?").bind(Number(b.product_id)).first();
      if(!p)return fail("Produit introuvable.",404);if(p.seller_id===u.id)return fail("Tu ne peux pas commander ton propre produit.");
      await env.DB.prepare("INSERT INTO orders(product_id,seller_id,buyer_id,note) VALUES(?,?,?,?)").bind(p.id,p.seller_id,u.id,String(b.note||"")).run();return json({ok:true});
    }
    if(path==="/api/my-orders"&&method==="GET"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const {results}=await env.DB.prepare("SELECT o.*,p.name product_name,b.name buyer_name,b.email buyer_email FROM orders o JOIN products p ON p.id=o.product_id JOIN users b ON b.id=o.buyer_id WHERE o.seller_id=? ORDER BY o.id DESC").bind(u.id).all();return json({orders:results});
    }
    const orderMatch=path.match(/^\/api\/orders\/(\d+)$/);
    if(orderMatch&&method==="PATCH"){
      const u=await requireUser(request,env);if(!u)return fail("Connexion requise.",401);
      const id=Number(orderMatch[1]),b=await body(request),status=String(b.status||"");
      if(!["contacted","completed"].includes(status))return fail("Statut invalide.");
      const r=await env.DB.prepare("UPDATE orders SET status=? WHERE id=? AND seller_id=?").bind(status,id,u.id).run();
      if(!r.meta.changes)return fail("Commande introuvable ou accès refusé.",404);return json({ok:true});
    }
    return fail("Route API introuvable.",404);
   }
   return env.ASSETS.fetch(request);
  }catch(e){return json({error:"Erreur serveur : "+(e?.message||"inconnue")},500);}
 }
};