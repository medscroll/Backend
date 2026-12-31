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
