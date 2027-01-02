// Vitrine tournante, page produit et page boutique
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
function pickedSize(id) { return read("sizes", {})[id] || ""; }
const sizesOf = p => (p.sizes || "").split(",").map(s => s.trim()).filter(Boolean);
const pic = k => k ? `<img loading="lazy" src="/img/${esc(k)}" alt="">` : "";
const isNew = p => Date.now() - Number(p.created || 0) < 3 * 864e5;
const off = p => +p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0;
const tile = p => `<a class="pt" href="#p${p.id}">${pic(p.image)}${off(p) ? `<i>-${off(p)} %</i>` : isNew(p) ? `<i class="new">Nouveau</i>` : ""}<span><em>${esc(p.name)}</em><b>${money(p.price, p.currency)}</b><small>${esc(title(p.shop))}</small></span></a>`;
// Code du promoteur : reçu par un lien (7 jours) ou saisi à la main
const linked = new URLSearchParams(location.search).get("ref");
if (linked) write("ref", { code: linked.slice(0, 12), until: Date.now() + 7 * 864e5 });
function promoCode() { const r = read("ref", null); return r && r.until > Date.now() ? r.code : ""; }
const page = Object.assign(document.createElement("div"), { id: "page", hidden: true });
document.body.append(page);

// Blocs de 4 qui alternent boutiques et catégories, sans fin
const shuffle = l => [...l].sort(() => Math.random() - .5);
function mix(list, key = p => p.category || p.seller_id) {
  const groups = {};
  shuffle(list).forEach(p => (groups[key(p)] ||= []).push(p));
  const lists = shuffle(Object.values(groups)), out = [];
  while (lists.some(l => l.length)) lists.forEach(l => l.length && out.push(l.pop()));
  return out;
}
const chunks = l => Array.from({ length: Math.ceil(l.length / 4) }, (_, i) => l.slice(i * 4, i * 4 + 4));
const TIERS = { 1: "Bleu", 2: "Or", 3: "Violet" };
let isSeller = false, every = [3, 5, 7], cycle = 0, made = 0, touched = false, last = Date.now();
// every : Violet (le plus cher) tous les 3 blocs, Or tous les 5, Bleu tous les 7
const RANK = [3, 2, 1];
function special(tier) {
  const list = mix(products.filter(p => p.spot === String(tier) && (!p.plan_until || +p.plan_until > Date.now())), p => p.seller_id);
  if (!list.length && !isSeller) return "";
  const start = list.length ? (cycle * 4) % list.length : 0, items = [...list.slice(start), ...list.slice(0, start)].slice(0, 4);
  return `<div class="block spot t${tier}"><h4>${ico("spark")} Sélection ${TIERS[tier]}</h4>${items.map(tile).join("")}${`<button class="free" data-free="${tier}">Réservez<br>cette place</button>`.repeat(isSeller ? 4 - items.length : 0)}</div>`;
}
function shopBlocks(q) {
  const shops = [...new Map(products.map(p => [p.seller_id, p])).values()].filter(s => (s.shop + " " + (s.descr || "")).toLowerCase().includes(q));
  return shuffle(shops).map(s => `<a class="block shopblock" href="#b${s.seller_id}">${s.shop_image ? pic(s.shop_image) : `<i>${esc(s.shop[0])}</i>`}<b>${esc(title(s.shop))} ✓</b><small>${esc(title(s.city))}${s.rating ? " · ★ " + s.rating : ""}</small><p>${esc(s.descr || "Découvrez les articles de cette boutique.")}</p></a>`);
}
function nextCycle() {
  cycle++;
  const q = $("#search").value.toLowerCase(), plain = !F.k && !q;
  let blocks, list = products.filter(p => (p.name + " " + p.description).toLowerCase().includes(q) && (!F.k || F.k === "shops" || (F.k === "promo" ? off(p) : F.k === "new" ? isNew(p) : String(p[F.k]) === F.v)));
  if (F.k === "shops") blocks = shopBlocks(q);
  else {
    const order = () => [...mix(list.filter(isNew)), ...mix(list.filter(p => !isNew(p)))];
    const groups = chunks(order());
    while (plain && list.length && groups.length < 7) groups.push(...chunks(mix(list)));
    blocks = groups.map(g => `<div class="block">${g.some(isNew) ? `<h4 class="newh">${ico("spark")} Nouveautés</h4>` : ""}${g.map(tile).join("")}</div>`);
  }
  if (!plain && F.k !== "shops") return blocks;
  return blocks.flatMap(b => { made++; return [b, ...RANK.filter((t, i) => every[i] && made % every[i] === 0).map(special)]; });
}
function showcase() {
  let box = $("#showcase");
  if (!box) {
    $("#title").insertAdjacentHTML("beforebegin", `<section id="showcase" aria-label="Sélection"></section>`);
    box = $("#showcase");
    ["pointerdown", "wheel", "touchmove"].forEach(e => box.addEventListener(e, () => { touched = true; last = Date.now() - 2000; }, { passive: true }));
    box.addEventListener("scroll", () => { if (box.scrollLeft + box.clientWidth * 2.5 > box.scrollWidth) box.insertAdjacentHTML("beforeend", nextCycle().join("")); });
  }
  made = 0;
  box.innerHTML = nextCycle().join("") || `<p class="none">${F.k === "new" ? "Aucune nouveauté pour le moment." : "Aucun produit pour le moment."}</p>`;
  if (box.querySelector(".block")) for (let i = 0; i < 2 && box.children.length < 4; i++) box.insertAdjacentHTML("beforeend", nextCycle().join(""));
  box.scrollLeft = 0;
}
setInterval(() => {
  const box = $("#showcase"), first = box?.querySelector(".block");
  if (!first) return;
  const r = box.getBoundingClientRect(), seen = r.top < innerHeight * .75 && r.bottom > innerHeight * .25;
  if (!seen || !page.hidden || document.hidden || document.querySelector("dialog[open],.consent")) { last = Date.now() - (touched ? 2000 : 0); return; }
  if (Date.now() - last < (touched ? 7000 : 3000)) return;
  last = Date.now();
  const step = first.offsetWidth + 12;
  if (box.children.length > 40 && box.scrollLeft > step * 12) { for (let i = 0; i < 10; i++) box.firstElementChild.remove(); box.scrollLeft -= step * 10; }
  box.scrollBy({ left: step, behavior: "smooth" });
}, 500);

// Un seul menu pour les produits
const catIcon = c => /chauss|basket/i.test(c) ? "shoe" : /v[êe]t|mode|habil/i.test(c) ? "shirt" : /[ée]lectr|t[ée]l[ée]ph|inform/i.test(c) ? "plug" : /aliment|fruit|nourr/i.test(c) ? "apple" : /beaut|cosm/i.test(c) ? "spark" : "grid";
const choice = (k, v, label, icon) => `<button data-k="${k}" data-v="${esc(v)}" data-n="${esc(label)}">${ico(icon)}<span>${esc(label)}</span></button>`;
grid = () => { if (products.length) showcase(); };
menu = view => {
  const panel = $("#panel");
  document.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("on", x.dataset.view === view));
  if (view === "shops") return pick("shops", "", "Boutiques");
  panel.hidden = !panel.hidden && panel.dataset.v === "all"; panel.dataset.v = "all";
  panel.innerHTML = `<div class="drop">${choice("", "", "Tous les produits", "grid")}<button data-cats>${ico("shirt")}<span>Catégories</span></button>${choice("promo", "", "Promotions", "tag")}${choice("new", "", "Nouveautés", "spark")}</div>`;
};
const cats = Object.assign(document.createElement("dialog"), { id: "cats" });
document.body.append(cats);
document.addEventListener("click", e => {
  const t = e.target.closest(`[data-cats],[data-free],#cats button,#panel [data-k=""]`); if (!t) return;
  if (t.dataset.cats !== undefined) {
    const list = [...new Set(products.map(p => p.category).filter(Boolean))];
    cats.innerHTML = `<h3>Catégories</h3><div class="catgrid">${list.map(c => choice("category", c, c, catIcon(c))).join("") || "<p>Aucune catégorie.</p>"}</div><button>Fermer</button>`;
    $("#panel").hidden = true; cats.showModal();
  } else if (t.dataset.free) {
    location.href = "/inbox#plans";
  } else { if (t.dataset.k !== undefined) pick(t.dataset.k, t.dataset.v, t.dataset.n); cats.close(); }
});
new MutationObserver(() => {
  const c = $("#cart"); if (!c.firstElementChild || $("#refcode")) return;
  c.insertAdjacentHTML("beforeend", `<label for="refcode">Code promoteur (facultatif, connexion requise)</label><input id="refcode" maxlength="12" value="${esc(promoCode())}">`);
  $("#refcode").oninput = e => write("ref", { code: e.target.value.trim().toUpperCase(), until: Date.now() + 7 * 864e5 });
}).observe($("#cart"), { childList: true });

const bar = () => `<div class="pbar"><button data-go="back" aria-label="Retour">${ico("back")}</button><b>Elsimart</b><a href="#" aria-label="Rechercher" data-go="search">${ico("search")}</a><a href="/inbox#notes" aria-label="Notifications">${ico("bell")}</a><button data-go="cart" aria-label="Panier">${ico("cart")}</button></div>`;
const action = (attrs, icon, name, text) => `<${attrs.startsWith("href") ? "a" : "button"} class="act" ${attrs}>${ico(icon)}<span><b>${name}</b><small>${text}</small></span></${attrs.startsWith("href") ? "a" : "button"}>`;
const wa = (p, text) => `href="https://wa.me/${esc(p.whatsapp)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"`;

function productPage(p) {
  const sizes = sizesOf(p), others = products.filter(x => x.seller_id === p.seller_id && x.id !== p.id).slice(0, 4);
  return `<div class="gallery">${[p.image, ...(p.photos || "").split(",")].filter(Boolean).map(pic).join("")}</div>
  <div class="line"><span class="dispo ${p.available ? "" : "off"}">${p.available ? "Disponible" : "Épuisé"}</span><small>Référence : PRD-${String(p.id).padStart(3, "0")}</small></div>
  <h1>${esc(p.name)}</h1><div class="line"><b class="big">${money(p.price, p.currency)}</b>${p.rating ? `<span>★ ${p.rating}</span>` : ""}</div><p>${links(p.description)}</p>
  ${sizes.length ? `<h3>Choisir la taille ou le modèle</h3><div class="sizes">${sizes.map(s => `<button data-size="${esc(s)}" data-id="${p.id}" class="${pickedSize(p.id) === s ? "on" : ""}">${esc(s)}</button>`).join("")}</div>` : ""}
  <button class="main" data-add="${p.id}" ${p.available ? "" : "disabled"}>${ico("cart")} Ajouter au panier</button>
  <div class="acts">${action(`href="/inbox?to=${p.seller_id}"`, "chat", "Discuter ici", "Conversation dans Elsimart")}${action(wa(p, `Bonjour, je suis intéressé par « ${p.name} » sur Elsimart.`), "chat", "Discuter sur WhatsApp", "Contacter le vendeur")}${action(`data-fav="${p.id}"`, "save", read("favs", []).includes(p.id) ? "Produit enregistré" : "Enregistrer le produit", "Gardé sur cet appareil")}${action(`data-share="p${p.id}"`, "share", "Partager le produit", "Envoyer le lien")}${p.ref_type ? action(`data-earn="${p.id}"`, "tag", "Partager et gagner", `${p.ref_type === "pct" ? p.ref_value + " %" : p.ref_value + " $"} par vente payée, versé par le vendeur`) : ""}</div>
  <div class="who">${pic(p.shop_image)}<span><b>${esc(title(p.shop))}</b><small>Boutique vérifiée · ${esc(title(p.city))}</small></span></div><a class="visit" href="#b${p.seller_id}">Visiter la boutique</a>
  ${others.length ? `<h3>Aussi dans cette boutique</h3><div class="tiles">${others.map(tile).join("")}</div>` : ""}`;
}
function shopPage(list) {
  const s = list[0];
  return `<div class="shopcard">${pic(s.shop_image)}<h1>${esc(title(s.shop))} ✓</h1><p>${esc(title(s.city))} · ${list.length} produit(s)${s.rating ? " · ★ " + s.rating : ""}</p>
  <div class="line"><a class="visit" href="/inbox?to=${s.seller_id}">Discuter</a><a class="visit" ${wa(s, "Bonjour, je viens de votre boutique Elsimart.")}>WhatsApp</a><button class="visit" data-share="b${s.seller_id}">Partager</button></div></div>
  ${/^https:/.test(s.video || "") && +s.plan_until > Date.now() ? `<a class="visit" href="${esc(s.video)}" target="_blank" rel="noopener">▶ Voir la vidéo de la boutique</a>` : ""}<div class="tiles">${list.map(tile).join("")}</div><h3>Avis et commentaires</h3><div id="reviews"></div>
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
  const t = e.target.closest("[data-go],[data-size],[data-fav],[data-share],[data-earn]"); if (!t) return;
  const { go, size, fav, share, earn } = t.dataset;
  if (earn) {
    if (!me) return toast("Connectez-vous pour obtenir votre lien personnel.");
    const { code } = await api("inbox/code", "POST", {}), url = `${location.origin}/?ref=${code}#p${earn}`, text = `Mon code Elsimart : ${code}`;
    if (navigator.share) await navigator.share({ text, url }).catch(() => {}); else { await navigator.clipboard.writeText(url); toast("Lien copié. Votre code : " + code); }
    return;
  }
  if (go) { e.preventDefault(); if (go === "back") return history.length > 1 ? history.back() : (location.hash = ""); location.hash = ""; if (go === "cart") $("#openCart").click(); else $("#search").focus(); }
  else if (size) { write("sizes", { ...read("sizes", {}), [t.dataset.id]: size }); t.parentNode.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === t)); }
  else if (fav) { const f = read("favs", []), n = +fav; write("favs", f.includes(n) ? f.filter(x => x !== n) : [...f, n]); await route(); }
  else if (share) { const url = location.origin + "/#" + share; if (navigator.share) await navigator.share({ url }).catch(() => {}); else { await navigator.clipboard.writeText(url); toast("Lien copié"); } }
}));
function announce(a) {
  if (!a || read("ann", 0) >= a.id || document.querySelector(".consent")) return;
  const d = Object.assign(document.createElement("dialog"), { id: "cats", innerHTML: `<h3>${ico("bell")} Annonce</h3><p>${links(a.text)}</p><button>Compris</button>` });
  d.querySelector("button").onclick = () => { write("ann", a.id); d.remove(); };
  document.body.append(d); d.showModal();
}
const wait = setInterval(() => { if (!products.length) return; clearInterval(wait); showcase(); run(route); api("spots").then(r => { every = r.every.split(",").map(Number); isSeller = r.seller; showcase(); announce(r.ann); }).catch(() => {}); }, 250);
