// Fonctions communes aux trois pages
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
async function api(path, method = "GET", body) {
  const r = await fetch("/api/" + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "Réponse invalide du serveur" }));
  if (!r.ok) throw new Error(j.error || "Erreur");
  return j;
}
function toast(text, bad) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : ""); t.textContent = text;
  (document.querySelector("dialog[open]") || document.body).append(t);
  setTimeout(() => t.remove(), 4500);
}
const run = async fn => { try { await fn(); } catch (e) { toast(e.message, true); } };
const money = (n, c) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: c === "USD" ? 2 : 0 }).format(n) + (c === "USD" ? " $" : " FC");
const sums = (usd, cdf) => [usd ? money(usd, "USD") : "", cdf ? money(cdf, "CDF") : ""].filter(Boolean).join(" + ") || money(0, "USD");
const day = ms => new Date(ms).toLocaleDateString("fr-FR");
const currencies = (sel = "USD") => ["USD", "CDF"].map(c => `<option value="${c}" ${c === sel ? "selected" : ""}>${c === "USD" ? "Dollars ($)" : "Francs (FC)"}</option>`).join("");

// Réduit la photo sur le téléphone avant l'envoi (économise la base gratuite)
async function compress(file, max = 700, limit = 120000) {
  const img = await createImageBitmap(file);
  let size = max, quality = 0.8, out;
  do {
    const k = Math.min(1, size / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL("image/jpeg", quality);
    size *= 0.85; quality -= 0.06;
  } while (out.length > limit && quality > 0.3);
  return out;
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

async function start(pre) {
  const config = pre?.config || await api("config"), { user } = pre || await api("me");
  if ($("#brand")) $("#brand").textContent = config.site_name;
  document.querySelectorAll(".contacts").forEach(e => e.innerHTML = `Contact : <a href="https://wa.me/243999068707">WhatsApp 0999 068 707</a>` + (config.emails || []).map(m => `<a href="mailto:${esc(m)}">${esc(m)}</a>`).join(""));
  const box = $("#auth");
  if (user) {
    box.innerHTML = `<small style="color:#cbd8f0">${esc(user.name)}</small> <button class="sec" id="out">Quitter</button>`;
    $("#out").onclick = () => run(async () => { await api("auth/logout", "POST", {}); location.reload(); });
  } else if (config.clientId) {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => {
      google.accounts.id.initialize({ client_id: config.clientId, callback: r => run(async () => { await api("auth/google", "POST", { credential: r.credential }); location.reload(); }) });
      google.accounts.id.renderButton(box, { theme: "outline", size: "medium", text: "signin_with" });
    };
    document.head.append(s);
  } else box.innerHTML = "<small style='color:#cbd8f0'>Connexion Google non configurée</small>";
  return { config, user };
}

const CATS = [["Alimentation","🍎"],["Vêtements","👕"],["Électronique","📱"],["Beauté","💄"],["Maison","🏠"],["Autres","🧺"]];
const catField = v => `<label for="cat">Catégorie</label><select id="cat"><option value="">Choisir…</option>${CATS.map(([n]) => `<option ${n === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
const extraFields = p => catField(p.category) + `<label for="old_price">Ancien prix (promo, facultatif)</label><input id="old_price" type="number" min="0" step="0.01" value="${+p.old_price || ""}"><label for="more">Autres photos (3 maximum)</label><input id="more" type="file" accept="image/*" multiple>`;
const extras = async () => ({ category: $("#cat").value, old_price: $("#old_price").value, photos: await Promise.all([...$("#more").files].slice(0, 3).map(f => compress(f, 600, 90000))) });
function ask(title, value, type) {
  return new Promise(done => {
    const d = document.createElement("dialog");
    d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>${value === undefined ? "" : type ? `<input type="${type}" value="${esc(value)}">` : `<textarea rows="3">${esc(value)}</textarea>`}<div class="row end"><button value="ok">Confirmer</button><button class="sec" value="">Annuler</button></div></form>`;
    d.onclose = () => { done(d.returnValue === "ok" ? d.querySelector("input,textarea")?.value ?? true : null); d.remove(); };
    document.body.append(d); d.showModal();
  });
}
let theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
try { theme = localStorage.getItem("theme") || theme; } catch {}
const paint = () => document.documentElement.dataset.theme = theme;
paint();
const tb = document.createElement("button");
tb.className = "theme"; tb.textContent = "🌓"; tb.ariaLabel = "Mode clair ou sombre";
tb.onclick = () => { theme = theme === "dark" ? "light" : "dark"; paint(); try { localStorage.setItem("theme", theme); } catch {} };
($("#auth")?.closest(".acc") || $("#auth"))?.before(tb);
document.querySelectorAll("footer").forEach(f => f.remove());
document.body.insertAdjacentHTML("beforeend", `<footer class="site"><div><b>Elsimart</b>Pensez Grand. Elsimart fait le lien.</div><div><b>Liens</b><a href="/">Boutiques</a><a href="/vendeur">Vendre ici</a><a href="/legal">Confidentialité et conditions</a></div><div><b>Contact</b><span class="contacts"></span></div></footer>`);
