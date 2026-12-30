/* Gera midia/thumb/<exId>.webp, a miniatura de cada exercício com animação.
   Ferramenta de autor: roda na máquina do autor, o resultado é versionado e o
   app nunca executa isto.

   Quem desenha é o próprio lib/player3d.js, no Chrome instalado e sem janela,
   no mesmo quadro em que a animação começa. É por isso que a troca da
   miniatura pela animação, na ficha, não dá salto.

     node scripts/miniaturas.mjs                 só as que faltam
     node scripts/miniaturas.mjs 0294 0314       só estes exercícios
     node scripts/miniaturas.mjs --refazer       todas, por cima das que existem
     node scripts/miniaturas.mjs --raiz <pasta>  outra pasta com dados/, midia/ e lib/

   Mídia publicada é imutável: o celular que já guardou a miniatura não procura
   outra com o mesmo nome. --refazer serve antes de publicar.

   Precisa de Node 22 ou mais novo e do Chrome. Se ele não estiver no lugar de
   costume, a variável CHROME diz onde está. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const LADO = 360;         /* px. A lista mostra em 46 e a ficha em até 380. */
const QUALIDADE = 0.82;

const { values: opcoes, positionals: pedidos } = parseArgs({
  allowPositionals: true,
  options: {
    raiz: { type: "string", default: fileURLToPath(new URL("..", import.meta.url)) },
    refazer: { type: "boolean", default: false }
  }
});
const raiz = path.resolve(opcoes.raiz);
const { exercicios } = JSON.parse(fs.readFileSync(path.join(raiz, "dados/catalogo.json"), "utf8"));

for(const id of pedidos){
  if(!exercicios[id]) sair("Exercício " + id + " não está no catálogo.");
  if(!exercicios[id].anim) sair("Exercício " + id + " não tem animação.");
}
const destino = id => path.join(raiz, "midia/thumb", id + ".webp");
const ids = (pedidos.length ? pedidos : Object.keys(exercicios))
  .filter(id => exercicios[id].anim)
  .filter(id => opcoes.refazer || !fs.existsSync(destino(id)));
if(!ids.length) sair("Nenhuma miniatura a gerar.", 0);

function sair(texto, codigo = 1){
  console.log(texto);
  process.exit(codigo);
}

/* ---- Servidor local, só enquanto o script roda ---- */
const TIPOS = { ".js":"text/javascript", ".json":"application/json", ".jpg":"image/jpeg" };
const servidor = http.createServer((req, resp) => {
  const caminho = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if(caminho === "/"){
    resp.writeHead(200, { "content-type":"text/html; charset=utf-8" });
    resp.end(`<!doctype html><canvas style="width:${LADO}px;height:${LADO}px"></canvas>`);
    return;
  }
  const arquivo = path.join(raiz, caminho);
  if(!arquivo.startsWith(raiz + path.sep) || !fs.existsSync(arquivo)){
    resp.writeHead(404).end();
    return;
  }
  resp.writeHead(200, { "content-type":TIPOS[path.extname(arquivo)] || "application/octet-stream" });
  fs.createReadStream(arquivo).pipe(resp);
});
await new Promise(ok => servidor.listen(0, "127.0.0.1", ok));

/* ---- Chrome sem janela, comandado pelo protocolo de depuração ---- */
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].find(c => c && fs.existsSync(c));
if(!chrome) sair("Chrome não encontrado. Informe o caminho na variável CHROME.");

const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "miniaturas-"));
const processo = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + perfil,
  "--no-first-run", "--force-device-scale-factor=1", "about:blank"
], { stdio:"ignore" });

const espera = ms => new Promise(ok => setTimeout(ok, ms));

async function abrirPagina(){
  let porta = "";
  for(let i = 0; i < 100 && !porta; i++){
    await espera(100);
    try{ porta = fs.readFileSync(path.join(perfil, "DevToolsActivePort"), "utf8").split("\n")[0]; }catch(e){}
  }
  if(!porta) throw new Error("O Chrome não abriu.");
  const endereco = "http://127.0.0.1:" + servidor.address().port + "/";
  const aba = await (await fetch("http://127.0.0.1:" + porta + "/json/new?" + endereco, { method:"PUT" })).json();
  const soquete = new WebSocket(aba.webSocketDebuggerUrl);
  await new Promise((ok, erro) => { soquete.onopen = ok; soquete.onerror = erro; });
  let n = 0;
  const pendentes = new Map();
  soquete.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if(!pendentes.has(m.id)) return;
    pendentes.get(m.id)(m);
    pendentes.delete(m.id);
  };
  /* Roda uma expressão na página e devolve o valor, esperando a promessa. */
  return async expressao => {
    const id = ++n;
    const m = await new Promise(ok => {
      pendentes.set(id, ok);
      soquete.send(JSON.stringify({ id, method:"Runtime.evaluate",
        params:{ expression:expressao, awaitPromise:true, returnByValue:true } }));
    });
    const falha = m.error || (m.result && m.result.exceptionDetails);
    if(falha) throw new Error(falha.message || (falha.exception && falha.exception.description) || falha.text);
    return m.result.result.value;
  };
}

/* Roda dentro da página. O player desenha sobre transparente, então o branco
   entra aqui. drawImage tem que vir na mesma tarefa que o desenho, antes de o
   navegador limpar o canvas. */
async function fotografar(clipe, musculos, lado, qualidade){
  if(!window.player){
    const lib = await import("/lib/player3d.js");
    window.capa = lib.COVER;
    window.player = new lib.ExercisePlayer(document.querySelector("canvas"), { data:"/midia/3d" });
  }
  await window.player.load(clipe, musculos);
  window.player.pause();
  const folha = document.createElement("canvas");
  folha.width = folha.height = lado;
  const ctx = folha.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, lado, lado);
  window.player.seek(window.capa);
  ctx.drawImage(document.querySelector("canvas"), 0, 0, lado, lado);
  return folha.toDataURL("image/webp", qualidade).split(",")[1];
}

let falhas = 0;
let bytes = 0;
try{
  const rodar = await abrirPagina();
  while(await rodar("location.protocol + document.readyState") !== "http:complete") await espera(50);
  fs.mkdirSync(path.join(raiz, "midia/thumb"), { recursive:true });
  for(const id of ids){
    const { clipe, musculos } = exercicios[id].anim;
    try{
      const base64 = await rodar(`(${fotografar})(${[clipe, musculos || [], LADO, QUALIDADE].map(x => JSON.stringify(x)).join(",")})`);
      const imagem = Buffer.from(base64, "base64");
      fs.writeFileSync(destino(id), imagem);
      bytes += imagem.length;
      console.log(id, clipe, Math.round(imagem.length / 1024) + " KB");
    }catch(e){
      falhas++;
      console.log(id, clipe, "FALHOU:", e.message.split("\n")[0]);
    }
  }
}finally{
  servidor.close();
  const fim = new Promise(ok => processo.once("exit", ok));
  processo.kill();
  await Promise.race([fim, espera(3000)]);
  try{ fs.rmSync(perfil, { recursive:true, force:true, maxRetries:5, retryDelay:200 }); }catch(e){}
}
console.log((ids.length - falhas) + " miniaturas, " + Math.round(bytes / 1024) + " KB. Falhas: " + falhas + ".");
process.exit(falhas ? 1 : 0);
