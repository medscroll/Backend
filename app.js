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

const PATHS = { sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", tag: "M3 12V3h9l9 9-9 9zM8 8h.01", spark: "M12 3c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9z", shirt: "M8 4 3 7l2 5 2-1v9h10v-9l2 1 2-5-5-3a4 4 0 0 1-8 0z", shoe: "M3 8l5 1 4 5 8 2v3H3zM3 16h9", plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4", apple: "M12 8c-4-3-8 0-7 5s4 9 7 7c3 2 6-2 7-7s-3-8-7-5zM12 8c0-3 1-4 3-5", bell: "M18 9a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4", cart: "M3 4h2l2.5 11h11L21 7H6M10 20h.01M17 20h.01", moon: "M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z", back: "M15 5l-7 7 7 7", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", chat: "M4 5h16v11H9l-5 4z", save: "M6 4h12v17l-6-4-6 4z", share: "M12 15V4M8 8l4-4 4 4M5 13v7h14v-7" };
const ico = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
const cartButton = document.querySelector("#openCart");
if (cartButton) cartButton.firstChild.replaceWith(Object.assign(document.createElement("span"), { innerHTML: ico("cart") }));

// Accord sur la politique, demandé une fois sur chaque appareil
const CONSENT = "2027-01c";
let agreed; try { agreed = localStorage.getItem("consent") === CONSENT; } catch {}
if (!agreed && !location.pathname.startsWith("/legal")) {
  document.body.insertAdjacentHTML("beforeend", `<div class="consent" role="dialog" aria-modal="true"><div><h2>Avant de continuer</h2><p>Lisez nos <a href="/legal">conditions d'utilisation et notre politique de confidentialité</a>.</p><label><input type="checkbox" id="agree"> J'ai lu et j'accepte</label><button id="accept" disabled>Continuer</button></div></div>`);
  const box = document.querySelector(".consent"), ok = box.querySelector("#accept");
  box.querySelector("#agree").onchange = e => ok.disabled = !e.target.checked;
  ok.onclick = () => { try { localStorage.setItem("consent", CONSENT); } catch {} box.remove(); };
}

const links = s => esc(s).replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)]/g, u => `<a class="ext" href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

// Majuscule aux mots importants, pas aux prépositions ni aux articles
const SMALL = /^(de|du|des|la|le|les|et|à|au|aux|en|chez|pour|par|sur|of|the|and)$/i;
const title = s => String(s ?? "").trim().split(/\s+/).map((w, i) => i && SMALL.test(w) ? w.toLowerCase() : w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w).join(" ");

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

const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const HEAD = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7z"/></svg>`;
function avatar(src) { const s = $(".acc summary"); if (s) s.innerHTML = src ? `<img src="${esc(src)}" alt="">` : HEAD; }

async function start(pre) {
  const config = pre?.config || await api("config"), { user } = pre || await api("me");
  if ($("#brand")) $("#brand").textContent = config.site_name;
  const box = $("#auth");
  if (!box.closest(".acc")) { const d = document.createElement("details"); d.className = "acc"; d.innerHTML = `<summary aria-label="Mon compte"></summary>`; box.before(d); d.append(box); }
  avatar(store.get("avatar"));
  if (user && !$(".bell")) {
    box.closest(".acc").insertAdjacentHTML("beforebegin", `<a class="aibtn" href="/inbox#ai" aria-label="Elsimart AI"><svg viewBox="0 0 24 24"><path d="M11 5c.8 4.2 2.8 6.2 7 7-4.2.8-6.2 2.8-7 7-.8-4.2-2.8-6.2-7-7 4.2-.8 6.2-2.8 7-7z"/><circle cx="18" cy="5" r="1.8"/></svg></a>`);
    box.closest(".acc").insertAdjacentHTML("afterend", `<a class="bell" href="/inbox" aria-label="Messages et notifications">${ico("bell")}<i hidden></i></a>`);
    const count = () => document.hidden || api("inbox/count").then(({ n }) => { const i = $(".bell i"); i.hidden = !n; i.textContent = n > 99 ? "99+" : n; }).catch(() => {});
    count(); setInterval(count, 90000);
  }
  if (user) {
    box.innerHTML = `<b>${esc(user.name)}</b><a href="/inbox#msg">Messages</a><a href="/inbox#notes">Notifications</a><a href="/inbox#pay">Paiements</a><label class="pick">Changer ma photo<input type="file" accept="image/*" hidden></label><button class="sec" id="out">Se déconnecter</button>`;
    $("#out").onclick = () => run(async () => { await (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription())?.unsubscribe(); await api("auth/logout", "POST", {}); location.reload(); });
    box.querySelector("input").onchange = e => run(async () => { const f = e.target.files[0]; if (!f) return; const d = await compress(f, 160, 30000); store.set("avatar", d); avatar(d); });
  } else if (config.clientId) {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => {
      google.accounts.id.initialize({ client_id: config.clientId, callback: r => run(async () => { await api("auth/google", "POST", { credential: r.credential }); location.reload(); }) });
      google.accounts.id.renderButton(box, { theme: "outline", size: "medium", text: "signin_with" });
    };
    document.head.append(s);
  } else box.innerHTML = "<small style='color:#cbd8f0'>Connexion Google non configurée</small>";
  if (!["/", "/index.html"].includes(location.pathname) && !matchMedia("(display-mode: standalone)").matches) box.insertAdjacentHTML("beforeend", `<button class="sec" id="install">Installer l'app</button>`);
  return { config, user };
}

const CATS = [["Alimentation","🍎"],["Vêtements","👕"],["Électronique","📱"],["Beauté","💄"],["Maison","🏠"],["Autres","🧺"]];
const catField = v => `<label for="cat">Catégorie</label><select id="cat"><option value="">Choisir…</option>${CATS.map(([n]) => `<option ${n === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
const extraFields = p => catField(p.category) + `<label for="sizes">Tailles, pointures ou modèles (séparés par des virgules)</label><input id="sizes" maxlength="120" value="${esc(p.sizes)}"><label for="qty">Quantité en stock (même approximative, ex. 20 ou 100)</label><input id="qty" type="number" min="0" inputmode="numeric" value="${esc(p.qty)}"><label for="old_price">Ancien prix (promo, facultatif)</label><input id="old_price" type="number" min="0" step="0.01" value="${+p.old_price || ""}"><label for="more">Autres photos (3 maximum)</label><input id="more" type="file" accept="image/*" multiple>`;
const extras = async () => ({ sizes: $("#sizes").value, qty: $("#qty").value, category: $("#cat").value, old_price: $("#old_price").value, photos: await Promise.all([...$("#more").files].slice(0, 3).map(f => compress(f, 600, 90000))) });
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
tb.className = "theme"; tb.innerHTML = ico(theme === "dark" ? "sun" : "moon"); tb.ariaLabel = "Mode clair ou sombre";
tb.onclick = () => { theme = theme === "dark" ? "light" : "dark"; paint(); tb.innerHTML = ico(theme === "dark" ? "sun" : "moon"); try { localStorage.setItem("theme", theme); } catch {} };
($("#auth")?.closest(".acc") || $("#auth"))?.before(tb);
const WA = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#25d366" d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2z"/><path fill="#fff" d="M8.6 7.2c.3 0 .6 0 .8.5l.9 2.1-.7 1c.9 1.7 2.1 2.9 3.8 3.7l.9-1.1 2.200 1c0 1.300-1.200 2.200-2.400 2.200-2.900 0-7.100-4-7.100-6.900 0-1.300.8-2.500 1.600-2.500z"/></svg>`;
const GM = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M2 5h20v14H2z"/><path fill="none" stroke="#ea4335" stroke-width="2.6" d="M3.300 19V6.500L12 13l8.700-6.500V19"/></svg>`;
const manifest = document.querySelector("link[rel=manifest]")?.href || "";
const role = manifest.includes("m-d") ? "admin" : manifest.includes("m-v") ? "vendeur" : "acheteur";
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
document.querySelectorAll("footer").forEach(f => f.remove());
const home = ["/", "/index.html"].includes(location.pathname);
if (home) document.body.insertAdjacentHTML("beforeend", `<footer class="site"><b>Elsimart</b>
<div><b>Contact</b><a href="https://wa.me/243999068707">${WA}0999 068 707</a><a href="mailto:eldradorm@gmail.com">${GM}eldradorm@gmail.com</a></div>
${installed ? "" : `<div><b>Application ${role}</b>${ios ? `<details><summary>Installer sur iPhone ou iPad</summary><ol><li>Ouvrez cette page dans Safari.</li><li>Touchez <b>Partager</b> (carré avec une flèche).</li><li>Choisissez <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li></ol></details>` : `<button id="install">Installer l'app</button>`}</div>`}
<a class="terms" href="/legal">Conditions d'utilisation</a></footer>`);
let prompter;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompter = e; });
document.addEventListener("click", async e => {
  if (e.target.id !== "install") return;
  if (ios) return toast("Dans Safari : Partager, puis « Sur l'écran d'accueil ».");
  if (!prompter) return toast("Ouvrez le menu ⋮ du navigateur, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».");
  prompter.prompt(); await prompter.userChoice; prompter = null;
});
