/* Testes das regras de app.js que não dependem da tela. O app não usa isto.
   Rodar na raiz: node --test scripts/testes.mjs

   app.js é um script de página, então roda aqui num contexto com um documento
   de mentira. Cada teste abre um app novo. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
const ler = nome => fs.readFileSync(new URL(nome, raiz), "utf8");
const codigo = ler("app.js");

function elemento(){
  const classes = new Set();
  return {
    children: [], style: {}, dataset: {}, textContent: "", value: "", ouvintes: {},
    classList: {
      add: (...n) => n.forEach(x => classes.add(x)),
      remove: (...n) => n.forEach(x => classes.delete(x)),
      contains: n => classes.has(n),
      toggle: (n, liga) => { (liga === undefined ? !classes.has(n) : liga) ? classes.add(n) : classes.delete(n); }
    },
    addEventListener(tipo, f){ this.ouvintes[tipo] = f; },
    appendChild(f){ this.children.push(f); return f; },
    setAttribute(){}, removeAttribute(){}, remove(){}, focus(){}, scrollIntoView(){},
    querySelector: () => elemento(), querySelectorAll: () => []
  };
}

async function abrir({ guardado = {}, navegador = {}, cota = false } = {}){
  const dados = new Map(Object.entries(guardado));
  const els = {};
  const ctx = vm.createContext({
    console, setTimeout: () => 0, setInterval: () => 1, clearInterval(){}, URL, Blob, confirm: () => true,
    fetch: async url => ({ ok: true, json: async () => JSON.parse(ler(url)) }),
    navigator: navegador,
    localStorage: {
      getItem: k => dados.has(k) ? dados.get(k) : null,
      setItem: (k, v) => { if(cota && k !== "treino_v2") throw new Error("cota"); dados.set(k, String(v)); },
      removeItem: k => dados.delete(k)
    },
    document: {
      body: elemento(), hidden: false, addEventListener(){}, querySelectorAll: () => [],
      getElementById: id => els[id] || (els[id] = elemento()),
      createElement: elemento, createElementNS: elemento
    },
    addEventListener(){}, matchMedia: () => ({ matches: false }), scrollTo(){}
  });
  ctx.window = ctx;
  vm.runInContext(codigo.replace(/\niniciar\(\);\s*$/, "\n"), ctx);
  await ctx.iniciar();
  return { ctx, els, dados, js: expr => vm.runInContext(expr, ctx) };
}

const DIA = 864e5;
const iso = d => new Date(d - new Date(d).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const sessao = (extra = {}) => ({
  id: "s1", data: iso(Date.now()), treinoId: "t_a", concluida: false, concluidaEm: null, peso: "",
  criadaEm: Date.now(), entradas: { "0431": { feito: true, carga: "10", reps: "10/10" } }, ...extra
});
const estado = (sessoes, atual = null) => ({
  treino_v2: JSON.stringify({ version: 2, config: { metaSemanal: 3 }, sessoes, atual })
});

test("repetições escritas à mão", async () => {
  const { ctx } = await abrir();
  const casos = { "10/10": 10, "12 10 8": 10, "12,10,8": 10, "12,10": 11, "12.10.8": 10, "12-10-8": 10,
    "3x10": 10, "3 x 12": 12, "3X10": 10, "2x10 1x7": 9, "8 a 12": 10, "10 por perna": 10, "30 a 45s": 37.5 };
  for(const [txt, n] of Object.entries(casos)) assert.equal(ctx.repsDe({ reps: txt }), n, txt);
  assert.equal(ctx.repsDe({ reps: "" }), null);
  assert.equal(ctx.repsDe({ reps: "falhei" }), null);
});

test("carga escrita à mão", async () => {
  const { ctx } = await abrir();
  const casos = { "10": 10, "7,5": 7.5, "7.5": 7.5, "10 kg cada lado": 10, "8,10,10": 8, "2x10": 10, "2x7,5": 7.5 };
  for(const [txt, n] of Object.entries(casos)) assert.equal(ctx.cargaDe({ carga: txt }), n, txt);
  assert.equal(ctx.cargaDe({ carga: "" }), null);
});

test("sessão de outro dia sem concluir não reabre, e é oferecida", async () => {
  const velha = sessao({ data: iso(Date.now() - 2 * DIA), criadaEm: Date.now() - 2 * DIA });
  const { ctx, js, els } = await abrir({ guardado: estado([velha], "s1") });
  assert.equal(js("state.atual"), null);
  assert.equal(ctx.sessaoPendente().id, "s1");
  assert.equal(els.secaoPendente.classList.contains("hidden"), false);

  ctx.selecionarTreino("t_a");
  assert.notEqual(js("state.atual"), "s1");
  assert.equal(js('state.sessoes.find(s => s.id === "s1").entradas["0431"].carga'), "10");

  els.btnPendenteConcluir.ouvintes.click();
  assert.equal(js('state.sessoes.find(s => s.id === "s1").concluida'), true);
  assert.equal(ctx.sessaoPendente(), null);
  /* O mesmo total que o aviso mostrava, e não o do treino de hoje. */
  assert.equal(js('placarDe(state.sessoes.find(s => s.id === "s1")).total'), 1);
});

test("sessão antiga aberta pelo aviso continua aberta", async () => {
  const velha = sessao({ data: iso(Date.now() - 2 * DIA), criadaEm: Date.now() - 2 * DIA });
  const { ctx, js, els } = await abrir({ guardado: estado([velha], "s1") });
  els.btnPendenteAbrir.ouvintes.click();
  assert.equal(js("state.atual"), "s1");
  assert.equal(ctx.soltarSessaoAntiga(), false);
});

test("sessão de agora continua aberta, mesmo passando da meia-noite", async () => {
  assert.equal((await abrir({ guardado: estado([sessao()], "s1") })).js("state.atual"), "s1");
  const virou = sessao({ data: iso(Date.now() - DIA), criadaEm: Date.now() - 36e5 });
  assert.equal((await abrir({ guardado: estado([virou], "s1") })).js("state.atual"), "s1");
});

test("dado ilegível é copiado antes de qualquer gravação", async () => {
  const ruim = '{"version":2,"sessoes":[{"data":"2026-09-01" QUEBRADO';
  const { ctx, dados, els } = await abrir({ guardado: { treino_v2: ruim } });
  ctx.selecionarTreino("t_a");
  assert.equal(dados.get("treino_v2_ilegivel"), ruim);
  assert.equal(els.txtImport.value, ruim);
});

test("sem espaço para a cópia, o app não grava por cima até importar", async () => {
  const { ctx, dados } = await abrir({ guardado: { treino_v2: "{ruim" }, cota: true });
  ctx.selecionarTreino("t_a");
  assert.equal(dados.get("treino_v2"), "{ruim");
  ctx.aplicarImportacao(JSON.stringify({ version: 2, treinos: [], sessoes: [sessao({ concluida: true })] }));
  assert.equal(JSON.parse(dados.get("treino_v2")).sessoes.length, 1);
});

test("importação com formato estranho não trava o app", async () => {
  const { ctx, js, els } = await abrir();
  ctx.aplicarImportacao(JSON.stringify({ version: 2, treinos: [null], sessoes: [
    null, { data: 20260901 }, { data: "2026-02-31" }, { data: "ontem" },
    { id: 7, data: "2026-09-01", concluida: true, peso: 80, entradas: { "0431": null, "0314": { feito: 1, carga: 8 } } }
  ] }));
  assert.equal(js("state.sessoes.length"), 1);
  assert.equal(js('state.sessoes[0].entradas["0314"].carga'), "8");
  assert.equal(js("state.treinos.length"), 3);
  assert.match(els.msgDados.textContent, /4 com data inválida/);
});

test("placar de sessão concluída não muda ao editar o treino", async () => {
  const { ctx, js } = await abrir();
  ctx.selecionarTreino("t_a");
  js('treinoPorId("t_a").itens.forEach(i => { entrada(sessaoAtual(), i.exId).feito = true; })');
  js("concluirSessao(sessaoAtual())");
  js('treinoPorId("t_a").itens.splice(0, 2)');
  assert.deepEqual({ ...js("placarDe(state.sessoes[0])") }, { feitos: 7, total: 7 });
  js("salvar(); carregar()");
  assert.equal(js("placarDe(state.sessoes[0]).total"), 7);
});

test("placar de sessão anterior ao campo planejado", async () => {
  const antiga = sessao({ concluida: true, entradas: {
    "0431": { feito: true, carga: "", reps: "" }, "0314": { feito: false, carga: "", reps: "" } } });
  const { js } = await abrir({ guardado: estado([antiga]) });
  assert.deepEqual({ ...js("placarDe(state.sessoes[0])") }, { feitos: 1, total: 2 });
});

test("migração da versão 1", async () => {
  const v1 = { sessoes: [{ id: "x", data: "2026-08-20", treino: "A", concluida: true,
    entradas: { a1: { feito: true, carga: "8", reps: "10" }, zz: { feito: false, carga: "1", reps: "" } } }] };
  const { js, dados } = await abrir({ guardado: { treino_v1: JSON.stringify(v1) } });
  assert.equal(js("state.sessoes[0].treinoId"), "t_a");
  assert.equal(js('state.sessoes[0].entradas["0431"].carga'), "8");
  assert.equal(js("state.sessoes[0].entradas.zz.carga"), "1");
  assert.equal(dados.get("treino_v1"), JSON.stringify(v1));
});

test("descanso parado antes da trava de tela chegar não deixa a tela presa", async () => {
  let soltas = 0, entregar;
  const navegador = { wakeLock: { request: () => new Promise(r => { entregar = r; }) } };
  const { ctx } = await abrir({ navegador });
  ctx.iniciarDescanso(60, "0431");
  ctx.pararDescanso();
  entregar({ release(){ soltas++; }, addEventListener(){} });
  await new Promise(r => setImmediate(r));
  assert.equal(soltas, 1);
});

test("na sequência vem o treino depois do último concluído", async () => {
  const feita = (id, treinoId, data) => sessao({ id, treinoId, data, concluida: true });
  const { js } = await abrir({ guardado: estado([
    feita("1", "t_c", "2026-09-01"), feita("2", "t_a", "2026-09-03"),
    sessao({ id: "3", treinoId: "t_b", data: "2026-09-05", concluida: false })
  ]) });
  assert.equal(js("sequencia().proximo.id"), "t_b");
  js('state.sessoes[1].treinoId = "t_c"');
  assert.equal(js("sequencia().proximo.id"), "t_a");
  js('state.sessoes[1].treinoId = "t_apagado"');
  assert.equal(js("sequencia().ultimo"), null);
  assert.equal(js("sequencia().proximo"), null);
  js("state.sessoes = []");
  assert.equal(js("sequencia()"), null);
});
