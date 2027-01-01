// Vitrine tournante, page produit et page boutique
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
function pickedSize(id) { return read("sizes", {})[id] || ""; }
const sizesOf = p => (p.sizes || "").split(",").map(s => s.trim()).filter(Boolean);
const pic = k => k ? `<img loading="lazy" src="/img/${esc(k)}" alt="">` : "";
const tile = p => `<a class="tile" href="#p${p.id}">${pic(p.image)}<span><small>${esc(title(p.shop))}</small><b>${money(p.price, p.currency)}</b></span></a>`;
const page = Object.assign(document.createElement("div"), { id: "page", hidden: true });
document.body.append(page);

// Blocs de 4 : on alterne les catégories pour varier chaque carré
function mix() {
  const groups = {};
  [...products].sort(() => Math.random() - .5).forEach(p => (groups[p.category || p.seller_id] ||= []).push(p));
  const lists = Object.values(groups), out = [];
  while (lists.some(l => l.length)) lists.forEach(l => l.length && out.push(l.pop()));
  return out;
}
let touched = 0;
function showcase() {
  let box = $("#showcase");
  if (!box) {
    $("#title").insertAdjacentHTML("beforebegin", `<section id="showcase" aria-label="Sélection"></section>`);
    box = $("#showcase");
    ["pointerdown", "wheel"].forEach(e => box.addEventListener(e, () => touched = Date.now(), { passive: true }));
  }
  const list = mix(), blocks = [];
  for (let i = 0; i < list.length; i += 4) blocks.push(`<div class="block">${list.slice(i, i + 4).map(tile).join("")}</div>`);
  box.innerHTML = blocks.join(""); box.scrollLeft = 0;
}
setInterval(() => {
  const box = $("#showcase");
  if (!box || !page.hidden || document.hidden || Date.now() - touched < 10000 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (box.scrollLeft + box.clientWidth >= box.scrollWidth - 10) showcase();
  else box.scrollBy({ left: box.firstElementChild.offsetWidth + 12, behavior: "smooth" });
}, 4500);

const bar = () => `<div class="pbar"><button data-go="back" aria-label="Retour">${ico("back")}</button><b>Elsimart</b><a href="#" aria-label="Rechercher" data-go="search">${ico("search")}</a><a href="/inbox#notes" aria-label="Notifications">${ico("bell")}</a><button data-go="cart" aria-label="Panier">${ico("cart")}</button></div>`;
const action = (attrs, icon, name, text) => `<${attrs.startsWith("href") ? "a" : "button"} class="act" ${attrs}>${ico(icon)}<span><b>${name}</b><small>${text}</small></span></${attrs.startsWith("href") ? "a" : "button"}>`;
const wa = (p, text) => `href="https://wa.me/${esc(p.whatsapp)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"`;

function productPage(p) {
  const sizes = sizesOf(p), others = products.filter(x => x.seller_id === p.seller_id && x.id !== p.id).slice(0, 4);
  return `<div class="gallery">${[p.image, ...(p.photos || "").split(",")].filter(Boolean).map(pic).join("")}</div>
  <div class="line"><span class="dispo ${p.available ? "" : "off"}">${p.available ? "Disponible" : "Épuisé"}</span><small>Référence : PRD-${String(p.id).padStart(3, "0")}</small></div>
  <h1>${esc(p.name)}</h1><div class="line"><b class="big">${money(p.price, p.currency)}</b>${p.rating ? `<span>★ ${p.rating}</span>` : ""}</div><p>${esc(p.description)}</p>
  ${sizes.length ? `<h3>Choisir la taille ou le modèle</h3><div class="sizes">${sizes.map(s => `<button data-size="${esc(s)}" data-id="${p.id}" class="${pickedSize(p.id) === s ? "on" : ""}">${esc(s)}</button>`).join("")}</div>` : ""}
  <button class="main" data-add="${p.id}" ${p.available ? "" : "disabled"}>${ico("cart")} Ajouter au panier</button>
  <div class="acts">${action(`href="/inbox?to=${p.seller_id}"`, "chat", "Discuter ici", "Conversation dans Elsimart")}${action(wa(p, `Bonjour, je suis intéressé par « ${p.name} » sur Elsimart.`), "chat", "Discuter sur WhatsApp", "Contacter le vendeur")}${action(`data-fav="${p.id}"`, "save", read("favs", []).includes(p.id) ? "Produit enregistré" : "Enregistrer le produit", "Gardé sur cet appareil")}${action(`data-share="p${p.id}"`, "share", "Partager le produit", "Envoyer le lien")}</div>
  <div class="who">${pic(p.shop_image)}<span><b>${esc(title(p.shop))}</b><small>Boutique vérifiée · ${esc(title(p.city))}</small></span></div><a class="visit" href="#b${p.seller_id}">Visiter la boutique</a>
  ${others.length ? `<h3>Aussi dans cette boutique</h3><div class="tiles">${others.map(tile).join("")}</div>` : ""}`;
}
function shopPage(list) {
  const s = list[0];
  return `<div class="shopcard">${pic(s.shop_image)}<h1>${esc(title(s.shop))} ✓</h1><p>${esc(title(s.city))} · ${list.length} produit(s)${s.rating ? " · ★ " + s.rating : ""}</p>
  <div class="line"><a class="visit" href="/inbox?to=${s.seller_id}">Discuter</a><a class="visit" ${wa(s, "Bonjour, je viens de votre boutique Elsimart.")}>WhatsApp</a><button class="visit" data-share="b${s.seller_id}">Partager</button></div></div>
  <div class="tiles">${list.map(tile).join("")}</div><h3>Avis et commentaires</h3><div id="reviews"></div>
  ${me ? `<select id="stars">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${"★".repeat(n)}</option>`).join("")}</select><input id="comment" maxlength="300" placeholder="Ton avis"><button class="main" data-review="${s.seller_id}">Publier l'avis</button>` : "<small>Connecte-toi et commande pour donner un avis.</small>"}`;
}
async function route() {
  const [, kind, id] = location.hash.match(/^#([pb])(\d+)$/) || [];
  const p = kind === "p" && products.find(x => x.id == id), list = kind === "b" ? products.filter(x => x.seller_id == id) : [];
  page.hidden = !p && !list.length; document.body.style.overflow = page.hidden ? "" : "hidden";
  if (page.hidden) return;
  page.innerHTML = bar() + `<div class="pbody">${p ? productPage(p) : shopPage(list)}</div>`; page.scrollTop = 0;
  if (!p) {
    const { reviews } = await api("reviews/" + id);
    if ($("#reviews")) $("#reviews").innerHTML = reviews.map(r => `<p><span class="stars">${"★".repeat(r.stars)}</span> <b>${esc(r.name)}</b><br>${esc(r.comment)} ${me?.admin ? `<button data-remove="${r.user_id}" data-review="${id}">Retirer</button>` : ""}</p>`).join("") || "<p>Pas encore d'avis.</p>";
  }
}
sheet = async id => { location.hash = "p" + id; };
addEventListener("hashchange", () => run(route));
page.addEventListener("click", e => run(async () => {
  const t = e.target.closest("[data-go],[data-size],[data-fav],[data-share]"); if (!t) return;
  const { go, size, fav, share } = t.dataset;
  if (go) { e.preventDefault(); if (go === "back") return history.length > 1 ? history.back() : (location.hash = ""); location.hash = ""; if (go === "cart") $("#openCart").click(); else $("#search").focus(); }
  else if (size) { write("sizes", { ...read("sizes", {}), [t.dataset.id]: size }); t.parentNode.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === t)); }
  else if (fav) { const f = read("favs", []), n = +fav; write("favs", f.includes(n) ? f.filter(x => x !== n) : [...f, n]); await route(); }
  else if (share) { const url = location.origin + "/#" + share; if (navigator.share) await navigator.share({ url }).catch(() => {}); else { await navigator.clipboard.writeText(url); toast("Lien copié"); } }
}));
const wait = setInterval(() => { if (!products.length) return; clearInterval(wait); showcase(); run(route); }, 250);
