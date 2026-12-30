/* ==========================================================================
   SERVICE WORKER
   Responsável por fazer o app abrir sem internet.

   Estratégias:
   - App (página, CSS, JS, JSON de dados): só do cache da versão instalada. A
     abertura não espera a rede, e página e código são sempre da mesma versão.
     A rede só entra se o arquivo não estiver no cache.
   - Mídia em midia/: cache primeiro. Animação e miniatura nunca mudam depois
     de publicadas, então não faz sentido consultar a rede.

   Ao publicar mudanças, incremente VERSAO. Sem isso o aparelho não recebe a
   mudança: é a troca deste arquivo que faz o navegador baixar a versão nova
   inteira. Ela fica esperando até o app ser fechado ou até a página mandar
   "atualizar", e só então o cache do app antigo é apagado.
   O cache de mídia sobrevive, ver o comentário em CACHE_MIDIA.

   O app mora numa subpasta de um domínio que tem outros sites. Cache e janela
   são do domínio inteiro, então tudo aqui se limita ao que é deste app: nome
   de cache começado por "malhado-" e endereço dentro do escopo do registro.
   ========================================================================== */
const VERSAO = "malhado-v18";
const CACHE_APP = VERSAO + "-app";

/* O cache de mídia não leva a versão no nome, de propósito. Os arquivos são
   imutáveis: animação corrigida ganha nome novo. Se este nome mudasse junto
   com VERSAO, cada publicação jogaria fora tudo que já foi baixado e o app
   ficaria sem animação na academia até a próxima vez com internet. */
const CACHE_MIDIA = "malhado-midia";

/* Arquivos garantidos no primeiro acesso. A mídia entra por demanda, porque o
   catálogo inteiro é pesado demais para baixar na instalação. O exercício
   aberto uma vez com internet fica guardado para sempre. */
const SHELL = [
  "./",
  "index.html",
  "styles.css",
  "fontes/jersey10-latin.woff2",
  "fontes/atkinson-hyperlegible-next-latin.woff2",
  "app.js",
  "lib/player3d.js",
  "manifest.webmanifest",
  "dados/catalogo.json",
  "dados/treinos-padrao.json",
  "icones/icon-192.png",
  "icones/icon-512.png",
  "licencas/talktofit-3d-exercises.txt",
  "licencas/gym3d.txt",
  "licencas/three.txt",
  "licencas/exercises-dataset.txt"
];

/* cache:"reload" vai à rede mesmo que o navegador tenha o arquivo no cache
   HTTP. A hospedagem manda guardar por alguns minutos, e sem isto uma versão
   nova do app poderia nascer com metade dos arquivos da antiga. */
self.addEventListener("install", ev => {
  ev.waitUntil(
    caches.open(CACHE_APP)
      .then(c => c.addAll(SHELL.map(u => new Request(u, {cache:"reload"}))))
  );
});

/* O botão Atualizar agora, da aba App. */
self.addEventListener("message", ev => {
  if(ev.data === "atualizar") self.skipWaiting();
});

self.addEventListener("activate", ev => {
  ev.waitUntil((async () => {
    /* Apaga o cache do app antigo, mas poupa qualquer cache de mídia, inclusive
       de nome diferente do atual. Descartar mídia já baixada por causa de uma
       troca de nome deixaria o app sem animação na academia. O que não começa
       por "malhado-" é de outro site do mesmo domínio. */
    const nomes = await caches.keys();
    await Promise.all(
      nomes.filter(n => n.indexOf("malhado-") === 0 && n !== CACHE_APP && n.indexOf("midia") === -1)
           .map(n => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", ev => {
  const req = ev.request;
  if(req.method !== "GET") return;

  const url = new URL(req.url);
  const escopo = self.registration.scope;
  if(url.href.indexOf(escopo) !== 0) return;
  const caminho = url.href.slice(escopo.length).split(/[?#]/)[0];

  /* Só a página do app. Um texto de licença aberto em outra janela também é
     navegação, e não pode receber o app no lugar dele. */
  if(req.mode === "navigate" && (caminho === "" || caminho === "index.html")){
    ev.respondWith(doApp("index.html", req));
    return;
  }
  if(caminho.indexOf("midia/") === 0){
    ev.respondWith(cachePrimeiro(req, CACHE_MIDIA));
    return;
  }
  ev.respondWith(doApp(req, req));
});

/* Lê só do cache desta versão, e não de caches.match(), que poderia devolver o
   arquivo de outra versão. */
async function doApp(chave, req){
  const cache = await caches.open(CACHE_APP);
  return (await cache.match(chave)) || fetch(req);
}

async function cachePrimeiro(req, nomeCache){
  const cache = await caches.open(nomeCache);
  const guardado = await cache.match(req);
  if(guardado) return guardado;
  const resp = await fetch(req);
  /* Espera gravar antes de responder. Quando a página recebe o arquivo ele já
     está guardado, e a contagem da aba App sai certa. Sem espaço no aparelho a
     gravação falha e o arquivo é entregue do mesmo jeito. */
  if(resp.status === 200){
    try{ await cache.put(req, resp.clone()); }catch(e){}
  }
  return resp;
}

/* O aviso de fim de descanso é pedido pela página, mas quem o mostra é este
   registro: no Android o construtor Notification não funciona em página
   controlada por service worker. Tocar no aviso traz de volta a janela que já
   existe, em vez de abrir outra. A lista tem as janelas do domínio inteiro,
   então as de outros sites ficam de fora pelo endereço. */
self.addEventListener("notificationclick", ev => {
  ev.notification.close();
  ev.waitUntil((async () => {
    const janelas = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    for(const c of janelas){
      if("focus" in c && c.url.indexOf(self.registration.scope) === 0) return c.focus();
    }
    if(self.clients.openWindow) return self.clients.openWindow("./");
  })());
});
