self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("push",e=>e.waitUntil(fetch("/api/inbox/last").then(r=>r.json()).catch(()=>({})).then(j=>self.registration.showNotification("Elsimart",{body:j.text||"Nouvelle notification",icon:"/icon-a192.png",badge:"/icon-a192.png"}))));
self.addEventListener("notificationclick",e=>{e.notification.close();e.waitUntil(clients.openWindow("/inbox"))});
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);
if(e.request.method!=="GET"||u.origin!==location.origin||/^\/(api|img)\//.test(u.pathname))return;
e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open("els2").then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request)))});
