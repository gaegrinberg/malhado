"use strict";

/* ==========================================================================
   1. CATÁLOGO E TREINOS PADRÃO
   Os exercícios não moram mais neste arquivo. Vêm de dados/catalogo.json, e os
   três treinos de fábrica de dados/treinos-padrao.json. Os dois são estáticos,
   servidos junto com o app e guardados em cache pelo service worker, então
   também estão disponíveis sem internet.
   ========================================================================== */
let catalogo = {};        /* id do exercício -> ficha, vindo de catalogo.json */
let padrao = null;        /* conteúdo de treinos-padrao.json, ou null se falhou */
let erroCarga = "";       /* mensagem a exibir se algum arquivo de dados falhou */

const CHAVE = "treino_v2";        /* Estado atual. */
const CHAVE_V1 = "treino_v1";     /* Versão 1. Preservada como backup, nunca apagada. */
/* Quando foi a última exportação. Chave própria, e não um campo dentro de
   treino_v2: é fato deste aparelho e não do treino. Ver a seção 12. */
const CHAVE_BACKUP = "treino_backup";
/* Cópia do texto de treino_v2 quando ele não pôde ser lido por inteiro. */
const CHAVE_ILEGIVEL = "treino_v2_ilegivel";

/* Tradução das chaves de histórico da versão 1 para os ids do catálogo. É
   histórica: não altere, ou o histórico da versão 1 passa a ser atribuído ao
   exercício errado. */
const MAPA_V1 = {
  a1:"0431", a2:"0314", a3:"0336", a4:"0405", a5:"0334", a6:"0200", a7:"2135",
  b1:"1757", b2:"2330", b3:"0180", b4:"3645", b5:"0203", b6:"0294", b7:"0705",
  c1:"0410", c2:"0245", c3:"0279", c4:"1269", c5:"0795", c6:"0417", c7:"0175"
};

/* Letra do treino na versão 1 para o id do treino na versão 2. */
function treinoIdDaLetra(letra){
  return "t_" + String(letra || "").toLowerCase();
}

async function carregarJSON(url){
  const resp = await fetch(url);
  if(!resp.ok) throw new Error(url + " respondeu " + resp.status);
  return resp.json();
}

async function carregarArquivosDeDados(){
  const [cat, pad] = await Promise.allSettled([
    carregarJSON("dados/catalogo.json"),
    carregarJSON("dados/treinos-padrao.json")
  ]);
  if(cat.status === "fulfilled" && cat.value && cat.value.exercicios){
    catalogo = cat.value.exercicios;
  }else{
    erroCarga = "Não foi possível carregar o catálogo de exercícios.";
  }
  if(pad.status === "fulfilled" && pad.value && Array.isArray(pad.value.treinos)){
    padrao = pad.value;
  }else if(!erroCarga){
    erroCarga = "Não foi possível carregar os treinos padrão.";
  }
}

/* Ficha de um exercício. Procura no catálogo e, se não achar, nos exercícios
   criados à mão pelo usuário, cujos ids têm o prefixo cus_. Devolve null se o
   id não existe em lugar nenhum, o que pode acontecer com histórico importado
   de outro aparelho. */
function exercicio(exId){
  if(catalogo[exId]) return catalogo[exId];
  if(state.exerciciosCustom && state.exerciciosCustom[exId]) return state.exerciciosCustom[exId];
  return null;
}

function nomeExercicio(exId){
  const ex = exercicio(exId);
  return ex ? ex.nome : "Exercício " + exId + " (fora do catálogo)";
}

/* ==========================================================================
   2. ESTADO E PERSISTÊNCIA
   Modelo versão 2. A mudança em relação à versão 1: "entradas" é indexada pelo
   id do exercício no catálogo, e não pela posição dentro do treino. Assim o
   histórico segue o exercício quando ele muda de treino, muda de ordem ou sai
   e volta, e trocar o exercício de uma posição não contamina o histórico dela.

   {
     version: 2,
     config: { metaSemanal: 3 },
     treinos: [ { id, nome, foco, cardio, itens:[{exId,series,reps,descanso,obs}] } ],
     exerciciosCustom: { "cus_1": { nome, instrucoes:[] } },
     sessoes: [ { id, data:"AAAA-MM-DD", treinoId, concluida, concluidaEm, peso,
                  criadaEm, entradas:{ "0431": {feito,carga,reps} } } ],
     atual: id da sessão em edição ou null
   }

   Consequência do índice por exercício: o mesmo exercício duas vezes no mesmo
   treino compartilharia uma única entrada. O editor da etapa 5 não pode
   permitir exId repetido dentro de um treino.
   ========================================================================== */
let state = estadoVazio();
let mensagemInicial = "";
/* Ligado quando há dado no aparelho que o app não conseguiu ler nem copiar.
   Gravar por cima apagaria o que ainda dá para recuperar. */
let gravacaoBloqueada = false;
/* Quantas sessões a última chamada de lerSessoes() recusou. */
let sessoesDescartadas = 0;

function estadoVazio(){
  return { version:2, config:{ metaSemanal:3 }, treinos:[], exerciciosCustom:{}, sessoes:[], atual:null };
}

/* Preenche o que estiver faltando, para o app não quebrar por causa de um JSON
   importado incompleto. Sem treinos, cai nos treinos de fábrica. */
function normalizar(dados){
  const s = estadoVazio();
  if(padrao && padrao.config && typeof padrao.config.metaSemanal === "number"){
    s.config.metaSemanal = padrao.config.metaSemanal;
  }
  if(padrao) s.treinos = normalizarTreinos(padrao.treinos);
  sessoesDescartadas = 0;
  if(!dados || typeof dados !== "object") return s;
  if(dados.config && typeof dados.config.metaSemanal === "number"){
    s.config.metaSemanal = inteiro(dados.config.metaSemanal, 1, 7, 3);
  }
  if(Array.isArray(dados.treinos)){
    const treinos = normalizarTreinos(dados.treinos);
    if(treinos.length) s.treinos = treinos;
  }
  if(dados.exerciciosCustom && typeof dados.exerciciosCustom === "object") s.exerciciosCustom = dados.exerciciosCustom;
  if(Array.isArray(dados.sessoes)) s.sessoes = lerSessoes(dados.sessoes);
  s.atual = comoTexto(dados.atual) || null;
  if(s.atual && !s.sessoes.some(x => x.id === s.atual)) s.atual = null;
  return s;
}

/* Sessão sem data válida não tem lugar no calendário nem na ordem do
   histórico, e uma só delas impediria o app de abrir. Fica de fora e é
   contada, para quem chamou poder avisar. */
function lerSessoes(lista){
  const boas = lista.filter(x => x && typeof x === "object" && dataValida(x.data));
  sessoesDescartadas = lista.length - boas.length;
  return boas.map(normalizarSessao);
}

/* "AAAA-MM-DD" de um dia que existe: 2026-02-31 não passa. */
function dataValida(v){
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && isoDe(deISO(v)) === v;
}

function normalizarSessao(x){
  const entradas = {};
  const origem = (x.entradas && typeof x.entradas === "object") ? x.entradas : {};
  Object.keys(origem).forEach(k => {
    const e = origem[k];
    if(!e || typeof e !== "object") return;
    entradas[k] = Object.assign({}, e, {
      feito: !!e.feito, carga: comoTexto(e.carga), reps: comoTexto(e.reps)
    });
  });
  return {
    id: comoTexto(x.id) || novoId(),
    data: x.data,
    treinoId: comoTexto(x.treinoId) || null,
    concluida: !!x.concluida,
    concluidaEm: x.concluidaEm || null,
    planejado: Array.isArray(x.planejado) ? x.planejado.map(String) : null,
    peso: comoTexto(x.peso),
    criadaEm: Number(x.criadaEm) || 0,
    entradas: entradas
  };
}

/* Garante o formato dos treinos, venham eles do arquivo padrão, do
   localStorage ou de um JSON importado. Sem isto o editor teria que
   desconfiar de cada campo antes de mexer nele, e a prescrição escrita à mão
   num JSON importado poderia aparecer como "undefined x undefined".

   Devolve objetos novos, então também serve de cópia profunda: os treinos
   padrão nunca são alterados por referência.

   Item sem exId e exId repetido dentro do mesmo treino são descartados.
   Repetido não pode existir: as duas ocorrências dividiriam uma única entrada
   de carga e repetições, porque o histórico é indexado por exercício. */
function normalizarTreinos(lista){
  const idsUsados = [];
  return lista.filter(t => t && typeof t === "object").map(t => {
    let id = String(t.id || "").trim();
    while(!id || idsUsados.indexOf(id) !== -1) id = "t_" + novoId();
    idsUsados.push(id);

    const vistos = [];
    const itens = (Array.isArray(t.itens) ? t.itens : [])
      .filter(it => it && it.exId)
      .filter(it => {
        const ex = String(it.exId);
        if(vistos.indexOf(ex) !== -1) return false;
        vistos.push(ex);
        return true;
      })
      .map(it => ({
        exId: String(it.exId),
        series: inteiro(it.series, 1, 20, 3),
        reps: comoTexto(it.reps),
        descanso: inteiro(it.descanso, 0, 600, 0),
        obs: comoTexto(it.obs)
      }));

    return { id:id, nome:comoTexto(t.nome) || "Treino", foco:comoTexto(t.foco),
             cardio:comoTexto(t.cardio), itens:itens };
  });
}

function comoTexto(v){
  return v == null ? "" : String(v);
}

function inteiro(v, min, max, reserva){
  const n = Math.round(Number(v));
  if(!isFinite(n)) return reserva;
  return Math.max(min, Math.min(max, n));
}

/* Migração da versão 1. Reescreve as chaves de "entradas" de a1 a c7 para os
   ids do catálogo, e a letra do treino para o id do treino. Chave desconhecida
   é mantida como está, para não perder registro. O treino_v1 continua no
   localStorage como backup e nunca é apagado por aqui. */
function migrarV1(v1){
  const s = normalizar(null);
  const sessoes = Array.isArray(v1.sessoes) ? v1.sessoes : [];
  s.sessoes = lerSessoes(sessoes.map(sv => {
    if(!sv || typeof sv !== "object") return null;
    const entradas = {};
    Object.keys(sv.entradas || {}).forEach(k => {
      entradas[MAPA_V1[k] || k] = sv.entradas[k];
    });
    return {
      id: sv.id, data: sv.data, treinoId: treinoIdDaLetra(sv.treino),
      concluida: sv.concluida, concluidaEm: sv.concluidaEm, peso: sv.peso,
      criadaEm: sv.criadaEm, entradas: entradas
    };
  }));
  s.atual = comoTexto(v1.atual) || null;
  if(s.atual && !s.sessoes.some(x => x.id === s.atual)) s.atual = null;
  return s;
}

/* Guarda o texto original antes que a próxima gravação passe por cima. Uma
   cópia anterior diferente não é substituída. Devolve se deu certo. */
function guardarCopiaIlegivel(texto){
  try{
    const anterior = localStorage.getItem(CHAVE_ILEGIVEL);
    const chave = (anterior === null || anterior === texto)
      ? CHAVE_ILEGIVEL : CHAVE_ILEGIVEL + "_" + Date.now();
    localStorage.setItem(chave, texto);
    return true;
  }catch(e){
    return false;
  }
}

function carregar(){
  let bruto = null;
  gravacaoBloqueada = false;
  try{
    bruto = localStorage.getItem(CHAVE);
  }catch(e){
    /* localStorage bloqueado. Segue com estado padrão e sem persistência: se a
       leitura falhou mas a gravação funcionar, gravar apagaria o histórico. */
    gravacaoBloqueada = true;
    state = normalizar(null);
    mensagemInicial = "Não foi possível ler os dados salvos neste navegador. Nada será gravado até o app ser reaberto.";
    return;
  }

  if(bruto){
    try{
      const dados = JSON.parse(bruto);
      if(!dados || typeof dados !== "object") throw new Error("treino_v2 não é um objeto");
      state = normalizar(dados);
    }catch(e){
      /* JSON corrompido. O primeiro toque num treino já grava por cima, então
         o texto original vai antes para uma chave própria. Se nem isso couber,
         o app para de gravar. */
      state = normalizar(null);
      gravacaoBloqueada = !guardarCopiaIlegivel(bruto);
      mensagemInicial = "Os dados salvos estão ilegíveis e não foram carregados. " + (gravacaoBloqueada
        ? "Nada foi apagado, e nada será gravado até você importar um backup."
        : "O texto original foi guardado e está na aba App, em Importar JSON.");
      return;
    }
    if(sessoesDescartadas){
      const n = sessoesDescartadas;
      gravacaoBloqueada = !guardarCopiaIlegivel(bruto);
      mensagemInicial = (n === 1 ? "1 sessão com data inválida não foi carregada. "
                                 : n + " sessões com data inválida não foram carregadas. ") + (gravacaoBloqueada
        ? "Nada foi apagado, e nada será gravado até você importar um backup."
        : "O texto original foi guardado e está na aba App, em Importar JSON.");
    }
    return;
  }

  /* Sem versão 2 gravada. Tenta migrar a versão 1 antes de começar do zero. */
  let brutoV1 = null;
  try{ brutoV1 = localStorage.getItem(CHAVE_V1); }catch(e){}
  if(brutoV1){
    try{
      const v1 = JSON.parse(brutoV1);
      if(v1 && Array.isArray(v1.sessoes)){
        /* Sem os treinos padrão a migração sairia sem treino nenhum e ainda
           assim marcaria a versão 1 como já migrada. Melhor adiar. */
        if(!padrao){
          state = normalizar(null);
          mensagemInicial = "Os treinos padrão não carregaram, então a migração do histórico antigo foi adiada. Abra o app com internet uma vez.";
          return;
        }
        state = migrarV1(v1);
        salvar();
        mensagemInicial = "Histórico migrado para o modelo novo: " + sessoesTexto(state.sessoes.length) +
                          ". O registro antigo continua guardado como backup.";
        return;
      }
    }catch(e){
      mensagemInicial = "Havia dados da versão anterior, mas ilegíveis. Nada foi migrado nem apagado.";
    }
  }

  state = normalizar(null);
  /* Só grava o estado inicial se ele for de verdade. Gravar um estado sem
     treinos deixaria o app com a impressão de já ter sido inicializado. */
  if(padrao) salvar();
}

function salvar(){
  if(gravacaoBloqueada){
    const texto = "Nada está sendo gravado, para não apagar os dados que não puderam ser lidos.";
    aviso("dados", texto);
    aviso("treino", texto);
    return;
  }
  try{
    localStorage.setItem(CHAVE, JSON.stringify(state));
  }catch(e){
    /* Cota cheia ou armazenamento desabilitado, em modo privado por exemplo. */
    aviso("dados", "Não foi possível salvar. Exporte o JSON para não perder o registro.");
  }
}

/* ==========================================================================
   3. UTILITÁRIOS DE DATA
   Semana começa na segunda-feira. Para mudar para domingo, ajuste inicioSemana.
   ========================================================================== */
function hojeISO(){
  const d = new Date();
  return isoDe(d);
}
function isoDe(d){
  const m = String(d.getMonth()+1).padStart(2,"0");
  const dia = String(d.getDate()).padStart(2,"0");
  return d.getFullYear()+"-"+m+"-"+dia;
}
function deISO(s){
  const p = s.split("-");
  return new Date(Number(p[0]), Number(p[1])-1, Number(p[2]));
}
function dataCurta(iso){
  return iso.split("-").reverse().slice(0,2).join("/");
}
/* "sex., 05/09". Na lista de sessoes o dia da semana e o que situa: treino e
   rotina semanal, e "quarta" diz mais do que a data. */
function dataComDia(iso){
  return deISO(iso).toLocaleDateString("pt-BR", {weekday:"short", day:"2-digit", month:"2-digit"});
}
function inicioSemana(d){
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay()+6)%7; /* 0 = segunda */
  x.setDate(x.getDate()-dow);
  return x;
}
function somaDias(d, n){
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate()+n);
  return x;
}

/* ==========================================================================
   4. OPERAÇÕES SOBRE TREINOS E SESSÕES
   ========================================================================== */
function novoId(){
  return Date.now().toString(36) + Math.random().toString(36).slice(2,7);
}

function treinoPorId(id){
  return state.treinos.find(t => t.id === id) || null;
}

function sessaoAtual(){
  if(!state.atual) return null;
  return state.sessoes.find(s => s.id === state.atual) || null;
}

/* Seis horas: cobre o treino que passa da meia-noite e a sessão de hoje cuja
   data foi corrigida à mão, e não alcança o treino do dia seguinte. */
const DURACAO_SESSAO = 6 * 3600 * 1000;

/* Sessão antiga que o usuário abriu de propósito pelo aviso. Não é guardada. */
let reaberta = { id:null, em:0 };

/* A sessão ainda é a de agora, ou é de outro dia e ficou aberta? Continuar
   numa sessão velha gravaria o treino de hoje por cima do antigo. */
function sessaoEmCurso(s){
  if(s.data === hojeISO()) return true;
  if(reaberta.id === s.id && Date.now() - reaberta.em < DURACAO_SESSAO) return true;
  return !s.concluida && Date.now() - s.criadaEm < DURACAO_SESSAO;
}

/* Solta a sessão que não é mais a de agora. O registro continua no histórico.
   Devolve se soltou. */
function soltarSessaoAntiga(){
  const s = sessaoAtual();
  if(!s || sessaoEmCurso(s)) return false;
  state.atual = null;
  return true;
}

/* A mais recente que ficou sem concluir nos últimos sete dias. Sem o aviso ela
   sairia da tela sem nunca contar na semana nem no calendário. */
function sessaoPendente(){
  const hoje = hojeISO();
  const limite = isoDe(somaDias(deISO(hoje), -7));
  return state.sessoes
    .filter(s => !s.concluida && s.id !== state.atual && s.data < hoje && s.data >= limite && !sessaoVazia(s))
    .sort((a,b) => a.data === b.data ? b.criadaEm - a.criadaEm : (a.data < b.data ? 1 : -1))[0] || null;
}

/* Os exercícios que contam no placar de uma sessão. Na que está na tela, os do
   treino e os que foram feitos e depois saíram dele. Na de outro dia, as
   entradas dela, criadas para cada exercício que apareceu na tela: o treino
   pode ter mudado desde então. */
function planejadoDe(s){
  const t = s.id === state.atual ? treinoPorId(s.treinoId) : null;
  if(!t) return Object.keys(s.entradas);
  const ids = t.itens.map(i => i.exId);
  Object.keys(s.entradas).forEach(k => {
    if(s.entradas[k].feito && ids.indexOf(k) === -1) ids.push(k);
  });
  return ids;
}

/* Feitos e total. O total é fixado ao concluir, em "planejado", para editar o
   treino não mudar o placar do que já passou. Sessão concluída antes de esse
   campo existir usa as próprias entradas. */
function placarDe(s){
  const ids = s.planejado || (s.concluida ? Object.keys(s.entradas) : planejadoDe(s));
  return { feitos: ids.filter(k => s.entradas[k] && s.entradas[k].feito).length, total: ids.length };
}

function concluirSessao(s){
  s.concluida = true;
  s.concluidaEm = new Date().toISOString();
  s.planejado = planejadoDe(s);
}

/* Uma sessão é considerada vazia quando não foi concluída e não tem nenhum
   registro. Sessões assim são descartadas ao trocar de treino, para o histórico
   não acumular registros criados só por toque no seletor. */
function sessaoVazia(s){
  if(s.concluida) return false;
  if(s.peso) return false;
  return !Object.keys(s.entradas).some(k => {
    const e = s.entradas[k];
    return e.feito || e.carga || e.reps;
  });
}

/* Seleciona um treino: reaproveita a sessão de hoje daquele treino, se houver;
   caso contrário cria uma nova. */
function selecionarTreino(treinoId){
  const hoje = hojeISO();
  state.sessoes = state.sessoes.filter(x => x.treinoId === treinoId || !sessaoVazia(x));
  let s = state.sessoes.find(x => x.data === hoje && x.treinoId === treinoId);
  if(!s){
    s = { id:novoId(), data:hoje, treinoId:treinoId, concluida:false, concluidaEm:null,
          planejado:null, peso:"", criadaEm:Date.now(), entradas:{} };
    state.sessoes.push(s);
  }
  state.atual = s.id;
  /* Trocar de treino recomeça a sanfona: o aberto volta a ser o primeiro
     exercício ainda não feito do treino novo, mesmo que a lista estivesse
     toda fechada no treino anterior. */
  exAberto = null;
  aberturaAutomatica = true;
  salvar();
  renderSessao();
  renderPicker();
  renderPendente();
}

function entrada(s, exId){
  if(!s.entradas[exId]) s.entradas[exId] = { feito:false, carga:"", reps:"" };
  return s.entradas[exId];
}

/* Última sessão anterior com registro deste exercício, em qualquer treino. É
   isto que o índice por exercício compra: trocar o exercício de treino ou de
   posição não perde a referência de carga. */
function ultimoRegistro(exId){
  const atual = state.atual;
  const cands = state.sessoes
    .filter(s => s.id !== atual)
    .filter(s => s.entradas[exId] && (s.entradas[exId].carga || s.entradas[exId].reps))
    .sort((a,b) => a.data === b.data ? b.criadaEm - a.criadaEm : (a.data < b.data ? 1 : -1));
  return cands.length ? { s:cands[0], e:cands[0].entradas[exId] } : null;
}

function ultimoPeso(){
  const atual = state.atual;
  const cands = state.sessoes
    .filter(s => s.id !== atual && s.peso)
    .sort((a,b) => a.data === b.data ? b.criadaEm - a.criadaEm : (a.data < b.data ? 1 : -1));
  return cands.length ? cands[0] : null;
}

function concluidasNaSemana(ref){
  const ini = inicioSemana(ref || new Date());
  const fim = somaDias(ini, 7);
  return state.sessoes.filter(s => {
    if(!s.concluida) return false;
    const d = deISO(s.data);
    return d >= ini && d < fim;
  });
}

/* ==========================================================================
   5. RENDERIZAÇÃO
   ========================================================================== */
const $ = id => document.getElementById(id);

/* ---- Manchas ----
   A marca visual do app: o que está feito é uma mancha preta de vaca, em
   pixel. A forma sai de um sorteio com semente, e por isso o mesmo dia e o
   mesmo exercício têm sempre a mesma mancha. As cores ficam em styles.css. */
function sorteio(semente){
  let h = 7;
  for(const c of String(semente)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}

function svgPixel(w, h, d, classe){
  return '<svg class="px ' + classe + '" viewBox="0 0 ' + w + " " + h +
    '" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
}

/* Uma mancha solta. A borda anda a cada três linhas: a cada uma, sairia
   serrilha e não mancha. */
function mancha(semente, w, h){
  const r = sorteio(semente);
  let esq = 0, dir = 0, d = "";
  for(let y = 0; y < h; y++){
    if(y % 3 === 0){ esq = Math.floor(r() * 3); dir = Math.floor(r() * 3); }
    const borda = Math.min(y, h - 1 - y);
    const recuo = borda === 0 ? 2 : (borda === 1 ? 1 : 0);
    const a = Math.max(esq, recuo) + (borda === 0 ? Math.floor(r() * 2) : 0);
    const b = w - Math.max(dir, recuo) - (borda === 0 ? Math.floor(r() * 2) : 0);
    d += "M" + a + " " + y + "H" + b + "v1H" + a + "z";
  }
  return svgPixel(w, h, d, "mancha");
}

/* As da semana são pequenas demais para sorteio: três desenhos que se
   revezam. */
const MANCHAS_SEMANA = [
  "M3 0h4v1h2v2h1v3H9v1H7v1H3V7H1V6H0V3h1V1h2z",
  "M2 0h5v1h2v1h1v4H9v1H6v1H3V7H1V5H0V2h1V1h1z",
  "M4 0h4v1h1v2h1v3H8v1H6v1H2V7H1V6H0V3h1V2h1V1h2z"
];

/* A caixa vazia e o sinal de feito, no mesmo pixel da mancha. */
const CAIXA = svgPixel(12, 12, "M2 0h8v1H2zM2 11h8v1H2zM0 2h1v8H0zM11 2h1v8h-1zM1 1h1v1H1zM10 1h1v1h-1zM1 10h1v1H1zM10 10h1v1h-1z", "caixa");
const TIQUE = svgPixel(12, 10, "M10 0h2v2h-2zM8 2h2v2H8zM6 4h2v2H6zM0 4h2v2H0zM4 6h2v2H4zM2 6h2v2H2zM3 8h2v1H3z", "tique");

/* O couro do mês, um desenho só atrás do calendário. Cada dia tem 12 por 14
   pixels e a mancha pode passar até dois para o vizinho. Dias seguidos viram
   uma mancha só. "semanas" é uma lista de sete datas, null no dia sem sessão. */
function couroDoMes(semanas){
  const L = 12, A = 14, w = 7 * L, h = semanas.length * A;
  const grade = Array.from({length:h}, () => new Uint8Array(w));
  const pinta = (x, y) => { if(x >= 0 && y >= 0 && x < w && y < h) grade[y][x] = 1; };
  semanas.forEach((semana, j) => semana.forEach((iso, i) => {
    if(!iso) return;
    const r = sorteio(iso + "m");
    let esq = 0, dir = 0;
    for(let y = 0; y < A; y++){
      const borda = Math.min(y, A - 1 - y);
      const recuo = borda === 0 ? 1 : (borda === 1 ? 0 : -1);
      if(y % 4 === 0){ esq = Math.floor(r() * 4) - 2; dir = Math.floor(r() * 4) - 2; }
      if(borda > 0 && semana[i-1]) esq = -1;
      if(borda > 0 && semana[i+1]) dir = -1;
      for(let x = Math.max(esq, recuo); x < L - Math.max(dir, recuo); x++) pinta(i * L + x, j * A + y);
    }
    const ini = 2 + Math.floor(r() * 4), larg = 3 + Math.floor(r() * 4);
    for(let x = ini; x < ini + larg; x++){
      pinta(i * L + x, j * A - 1);
      if(x > ini) pinta(i * L + x, j * A + A);
    }
  }));
  let d = "";
  grade.forEach((linha, y) => {
    for(let x = 0; x < w; x++){
      if(!linha[x]) continue;
      const ini = x;
      while(x < w && linha[x]) x++;
      d += "M" + ini + " " + y + "H" + x + "v1H" + ini + "z";
    }
  });
  return svgPixel(w, h, d, "mancha");
}

function renderCabecalho(){
  const d = new Date();
  $("hojeLabel").textContent = d.toLocaleDateString("pt-BR", {weekday:"short", day:"2-digit", month:"2-digit"});
}

/* O seletor é montado a partir dos treinos salvos, e não fixo em A, B e C,
   porque a etapa 5 permite criar e renomear treinos. */
function renderPicker(){
  const s = sessaoAtual();
  const seq = s ? null : sequencia();
  const box = $("picker");
  box.innerHTML = "";
  state.treinos.forEach(t => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t.nome;
    b.setAttribute("aria-label", "Treino " + t.nome);
    /* Letra é grande; nome escrito por extenso usa a fonte de texto. */
    if(String(t.nome).length > 3) b.classList.add("extenso");
    b.setAttribute("aria-pressed", String(!!s && s.treinoId === t.id));
    if(seq && seq.proximo === t) b.classList.add("proximo");
    b.addEventListener("click", () => selecionarTreino(t.id));
    box.appendChild(b);
  });
  renderSequencia(seq);
  if(!state.treinos.length) aviso("treino", erroCarga || "Nenhum treino cadastrado.");
}

/* O último treino concluído e o que vem depois dele na ordem da aba Treinos.
   Treino apagado não tem lugar na ordem, e com um treino só não há sequência:
   nos dois casos "proximo" é null. Devolve null sem nada concluído. */
function sequencia(){
  const ultima = state.sessoes.filter(s => s.concluida)
    .sort((a,b) => a.data === b.data ? b.criadaEm - a.criadaEm : (a.data < b.data ? 1 : -1))[0];
  if(!ultima) return null;
  const i = state.treinos.findIndex(t => t.id === ultima.treinoId);
  return {
    data: ultima.data,
    ultimo: i === -1 ? null : state.treinos[i],
    proximo: i === -1 || state.treinos.length < 2 ? null : state.treinos[(i + 1) % state.treinos.length]
  };
}

/* Antes de escolher o treino a aba Hoje era três letras e uma tela vazia. O
   app só informa a ordem, não escolhe: a sessão continua nascendo do toque. */
function renderSequencia(seq){
  $("sequencia").classList.toggle("hidden", !seq || !seq.ultimo);
  if(!seq || !seq.ultimo) return;
  const ultimo = "O último foi o " + seq.ultimo.nome + ", " + dataComDia(seq.data) + ".";
  const p = seq.proximo;
  $("sequenciaNome").textContent = p ? "Na sequência, treino " + p.nome : "";
  $("sequenciaTexto").textContent = (p && p.foco ? p.foco + ". " : "") + ultimo;
}

/* Aviso da sessão de outro dia que ficou sem concluir. */
function renderPendente(){
  const s = sessaoPendente();
  $("secaoPendente").classList.toggle("hidden", !s);
  if(!s) return;
  const t = treinoPorId(s.treinoId);
  const p = placarDe(s);
  $("pendenteTexto").textContent = (t ? "O treino " + t.nome : "Um treino") + " de " + dataComDia(s.data) +
    " ficou sem concluir, com " + p.feitos + " de " + p.total +
    " exercícios feitos. Sem concluir, ele não conta na semana nem no calendário.";
}

function renderSemana(){
  const meta = state.config.metaSemanal || 3;
  const n = concluidasNaSemana().length;
  $("weekCount").textContent = n + " de " + meta + " na semana";
  $("semanaManchas").innerHTML = Array.from({length:meta}, (_, i) =>
    svgPixel(10, 8, MANCHAS_SEMANA[i % MANCHAS_SEMANA.length], "mancha" + (i < n ? "" : " vazia"))).join("");
}

/* Qual exercício está aberto na sanfona da sessão, ou null se estão todos
   fechados. Fica fora do estado persistido de propósito: é posição de leitura,
   não dado de treino.

   "aberturaAutomatica" separa dois nulos que não significam a mesma coisa:
   ainda não houve escolha, e aí o app abre sozinho o primeiro exercício por
   fazer, e o usuário fechou o que estava aberto, e aí a lista fica fechada até
   ele tocar em outra linha. Sem essa distinção, tocar no exercício aberto para
   fechá-lo reabria o mesmo exercício no redesenho seguinte, que é o que
   acontecia até a etapa 12. */
let exAberto = null;
let aberturaAutomatica = true;

function renderSessao(){
  const s = sessaoAtual();
  const box = $("sessao");
  const t = s ? treinoPorId(s.treinoId) : null;

  /* O título mora na capa e existe também sem sessão aberta. Nome comprido não
     cabe ao lado da vaca e desce para baixo dela, em letra menor. */
  const titulo = t ? "Treino " + t.nome : "Hoje";
  $("sessaoTitulo").textContent = titulo;
  $("sessaoTitulo").classList.toggle("longo", titulo.length > 8);
  $("sessaoFoco").textContent = t ? (t.foco || "") : "Escolha o treino.";

  if(!s || !t){ box.classList.add("hidden"); return; }
  box.classList.remove("hidden");

  $("cardioTexto").textContent = t.cardio || "";
  $("cardioBox").classList.toggle("hidden", !t.cardio);
  $("dataSessao").value = s.data;
  $("pesoCorporal").value = s.peso || "";
  const up = ultimoPeso();
  $("pesoUltimo").textContent = up ? ("Último: " + up.peso + " kg em " + dataCurta(up.data)) : "";

  renderLista(s, t);
  atualizarBotaoConcluir();
}

/* Desde a etapa 6 a lista é uma sanfona: um exercício aberto por vez, e desde
   a etapa 12 também nenhum. Quando exAberto não aponta para nenhum exercício
   deste treino, o que acontece no primeiro render, ao trocar de treino e
   depois de tirar do treino o exercício que estava aberto, o aberto passa a
   ser o primeiro que ainda não foi feito, que é onde a sessão está. Isso vale
   só enquanto o usuário não tiver fechado a sanfona à mão. */
function renderLista(s, t){
  if(!t.itens.some(item => item.exId === exAberto)){
    exAberto = null;
    if(aberturaAutomatica){
      const proximo = t.itens.find(item => !(s.entradas[item.exId] || {}).feito);
      exAberto = proximo ? proximo.exId : null;
    }
  }
  const lista = $("lista");
  lista.innerHTML = "";
  t.itens.forEach((item, i) => lista.appendChild(cardExercicio(s, item, i)));
}

/* Abre um exercício e fecha o que estiver aberto. Tocar no que já está aberto
   fecha, e aí a lista fica com todos fechados até o próximo toque: a partir
   daqui quem manda na sanfona é o usuário, e não o primeiro por fazer.
   Redesenhar a lista inteira aqui não fere o invariante do foco: aquilo vale
   para handler de input, e este é de clique, quando não há campo sendo
   digitado. O foco volta para o botão tocado porque o elemento antigo morreu
   no redesenho. */
function alternarAberto(exId){
  const s = sessaoAtual();
  const t = s ? treinoPorId(s.treinoId) : null;
  if(!s || !t) return;
  exAberto = (exAberto === exId) ? null : exId;
  aberturaAutomatica = false;
  renderLista(s, t);
  const alvo = Array.from($("lista").children).find(el => el.dataset.ex === exId);
  if(!alvo) return;
  const botao = alvo.querySelector(".ex-abre");
  if(botao) botao.focus({preventScroll:true});
  alvo.scrollIntoView({block:"nearest"});
}

/* Monta o cartão de um exercício da sessão. "item" é a prescrição, que mora no
   treino; o nome vem do catálogo. Fechado é só o cabeçalho. Para acrescentar
   um campo novo (RPE, séries realizadas, nota), adicione o input no corpo e o
   campo em "entrada()". O restante do fluxo já persiste automaticamente. */
function cardExercicio(s, item, indice){
  const e = entrada(s, item.exId);
  const aberto = item.exId === exAberto;
  const nome = nomeExercicio(item.exId);

  const el = document.createElement("div");
  el.className = "ex" + (e.feito ? " feito" : "") + (aberto ? " aberto" : "");
  el.dataset.ex = item.exId;

  /* Dois alvos de toque separados, e agora ambos são botão de verdade. O
     quadrado marca como feito, o resto da linha abre e fecha. Até a etapa 5
     era a área do nome que marcava como feito, e não havia sanfona. */
  const ex = exercicio(item.exId);
  const thumb = ex && ex.thumb ? ex.thumb : "";
  const head = document.createElement("div");
  head.className = "ex-head";

  const check = document.createElement("button");
  check.type = "button";
  check.className = "ex-check";
  check.innerHTML = CAIXA + mancha(item.exId, 13, 11) + TIQUE;
  check.setAttribute("aria-pressed", String(!!e.feito));
  check.setAttribute("aria-label", "Marcar como feito: " + nome);
  check.addEventListener("click", () => {
    e.feito = !e.feito;
    el.classList.toggle("feito", e.feito);
    abre.querySelector(".ex-presc").textContent = linhaDeBaixo(item, e, aberto);
    check.setAttribute("aria-pressed", String(e.feito));
    salvar();
    atualizarBotaoConcluir();
    if(e.feito) descansoAoMarcar(item);
  });

  const abre = document.createElement("button");
  abre.type = "button";
  abre.className = "ex-abre";
  abre.setAttribute("aria-expanded", String(aberto));
  abre.innerHTML = (thumb && !aberto ? '<img class="ex-thumb" alt="">' : "") +
    '<div class="ex-txt"><div class="ex-nome"></div><div class="ex-presc"></div></div>';
  if(thumb && !aberto) porMiniatura(abre.querySelector(".ex-thumb"), thumb);
  abre.querySelector(".ex-nome").textContent = nome;
  abre.querySelector(".ex-presc").textContent = linhaDeBaixo(item, e, aberto);
  abre.addEventListener("click", () => alternarAberto(item.exId));

  head.appendChild(abre);
  head.appendChild(check);
  el.appendChild(head);

  if(!aberto) return el;

  const corpo = document.createElement("div");
  corpo.className = "ex-corpo";

  if(item.obs || thumb){
    const meio = document.createElement("div");
    meio.className = "ex-meio";
    if(thumb){
      const img = document.createElement("img");
      img.alt = "";
      porMiniatura(img, thumb);
      meio.appendChild(img);
    }
    if(item.obs){
      const obs = document.createElement("div");
      obs.className = "ex-obs";
      obs.textContent = item.obs;
      meio.appendChild(obs);
    }
    corpo.appendChild(meio);
  }

  const campos = document.createElement("div");
  campos.className = "ex-campos";
  campos.appendChild(campo("Carga (kg)", "carga", e, item, indice));
  campos.appendChild(campo("Repetições", "reps", e, item, indice));
  corpo.appendChild(campos);

  /* A Ficha saiu do cabeçalho e passou a viver no corpo aberto. No cabeçalho
     ela roubava largura do nome do exercício em 360 px de tela, e só se abre
     a ficha do exercício que se vai executar, que é justamente o aberto.
     Desde a etapa 7 ela divide a linha com o botão de descanso, que vem
     primeiro por ser tocado uma vez por série, e o rótulo encurtou para
     "Ficha": "Descansar 90s" mais "Ficha de execução" não cabem na mesma
     linha nem em 390 px de tela, e empilhar os dois botões devolve altura
     de rolagem que a etapa 6 tinha acabado de tirar. O nome inteiro
     continua no aria-label. */
  const acoes = document.createElement("div");
  acoes.className = "ex-acoes";

  if(item.descanso){
    const btnDescanso = document.createElement("button");
    btnDescanso.type = "button";
    btnDescanso.className = "btn forte";
    btnDescanso.textContent = "Descansar " + item.descanso + "s";
    btnDescanso.setAttribute("aria-label", "Iniciar descanso de " + item.descanso + " segundos: " + nome);
    btnDescanso.addEventListener("click", () => iniciarDescanso(item.descanso, item.exId));
    acoes.appendChild(btnDescanso);
  }

  const btnFicha = document.createElement("button");
  btnFicha.type = "button";
  btnFicha.className = "btn";
  btnFicha.textContent = "Ficha";
  btnFicha.setAttribute("aria-label", "Ficha de execução: " + nome);
  btnFicha.addEventListener("click", () => abrirFicha(item.exId, item, btnFicha));
  acoes.appendChild(btnFicha);

  corpo.appendChild(acoes);

  el.appendChild(corpo);
  return el;
}

/* Marcar o exercício como feito é o fim de uma série, então também abre o
   descanso. Não abre quando não sobrou exercício por fazer: ali a sessão
   acabou e um cronômetro correndo é só barulho. Ver a seção 11. */
function descansoAoMarcar(item){
  if(!item.descanso) return;
  const s = sessaoAtual();
  const t = s ? treinoPorId(s.treinoId) : null;
  if(!s || !t) return;
  const falta = t.itens.some(it => !(s.entradas[it.exId] || {}).feito);
  if(falta) iniciarDescanso(item.descanso, item.exId);
}

/* Sem internet e fora do cache a miniatura some, em vez de virar ícone de
   arquivo quebrado. */
function porMiniatura(img, endereco){
  img.onerror = () => { img.remove(); };
  img.src = endereco;
}

/* A segunda linha do exercício. Feito e fechado mostra o que foi registrado,
   que é o que interessa depois da série; no resto do tempo é a prescrição. A
   carga é texto livre, então só ganha "kg" quando é um número sozinho. */
function linhaDeBaixo(item, e, aberto){
  const carga = String(e.carga || "").trim(), reps = String(e.reps || "").trim();
  const feito = [/^\d+([.,]\d+)?$/.test(carga) ? carga + " kg" : carga, reps].filter(x => x).join(", ");
  return e.feito && !aberto && feito ? feito : prescricao(item);
}

/* O descanso agora é número em segundos, e não mais o texto "90s". */
function prescricao(item){
  let txt = item.series + " x " + item.reps;
  if(item.descanso) txt += ", descanso " + item.descanso + "s";
  return txt;
}

/* O id do input usa a posição no treino, e não o exId, para não gerar id
   repetido no documento caso o mesmo exercício apareça duas vezes. */
function campo(rotulo, chave, e, item, indice){
  const wrap = document.createElement("div");
  wrap.className = "field";
  const id = "f_" + indice + "_" + chave;

  const lab = document.createElement("label");
  lab.setAttribute("for", id);
  lab.textContent = rotulo;

  const inp = document.createElement("input");
  inp.id = id;
  inp.type = "text";
  inp.inputMode = "decimal";
  inp.value = e[chave] || "";
  inp.placeholder = chave === "carga" ? "kg" : item.reps;
  /* Salva a cada digitação. Não redesenha a lista, para não perder o foco. */
  inp.addEventListener("input", () => { e[chave] = inp.value.trim(); salvar(); });

  const last = document.createElement("div");
  last.className = "last";
  const u = ultimoRegistro(item.exId);
  if(u){
    const valor = chave === "carga" ? (u.e.carga || "sem registro") : (u.e.reps || "sem registro");
    last.textContent = "Última: " + valor + " em " + dataCurta(u.s.data);
  }

  wrap.appendChild(lab); wrap.appendChild(inp); wrap.appendChild(last);
  return wrap;
}

function atualizarBotaoConcluir(){
  const s = sessaoAtual();
  const btn = $("btnConcluir");
  if(!s) return;
  const t = treinoPorId(s.treinoId);
  if(!t) return;
  const feitos = t.itens.filter(item => s.entradas[item.exId] && s.entradas[item.exId].feito).length;
  if(s.concluida){
    btn.textContent = "Sessão concluída em " + s.data.split("-").reverse().join("/");
    btn.classList.remove("primary");
    btn.disabled = false;
    $("msgSessao").textContent = "Toque no botão para desfazer a conclusão.";
  }else{
    /* Rótulo curto porque em 360 px de tela "Marcar sessão como concluída"
       mais a contagem quebra em duas linhas dentro do botão. */
    btn.textContent = "Concluir sessão (" + feitos + " de " + t.itens.length + ")";
    btn.classList.add("primary");
    btn.disabled = false;
    $("msgSessao").textContent = "";
  }
}

/* ---- Calendário do mês ----
   Um mês por vez, segunda a domingo, com os dois botões de navegação. Até a
   etapa 12 eram as últimas oito semanas em fila contínua, que respondia
   "treinei nos últimos dias" mas não "o que fiz em agosto": as linhas não
   batiam com o mês, o mês não estava escrito em lugar nenhum e não havia como
   voltar.

   O mês exibido não é persistido, pelo mesmo motivo de exAberto e da aba
   aberta: é posição de leitura e não dado de treino, e o calendário tem que
   abrir no mês corrente, que é o que se olha na academia.

   A navegação é limitada ao intervalo que tem registro, mais o mês corrente. O
   app não agenda nada, então mês fora disso é grade vazia, e um botão que só
   serve para mostrar vazio é botão que engana. Como o intervalo é curto,
   voltar ao mês de hoje são poucos toques e não existe botão Hoje. */
let mesCal = null;

function primeiroDoMes(d){ return new Date(d.getFullYear(), d.getMonth(), 1); }
function somaMeses(d, n){ return new Date(d.getFullYear(), d.getMonth()+n, 1); }
function mesISO(d){ return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0"); }
/* "Setembro 2026". O toLocaleDateString do pt-BR devolve o mês em minúscula. */
function nomeMes(d){
  const nome = d.toLocaleDateString("pt-BR", {month:"long"});
  return nome.charAt(0).toUpperCase() + nome.slice(1) + " " + d.getFullYear();
}

function mudarMes(n){
  if(!mesCal) return;
  mesCal = somaMeses(mesCal, n);
  renderCalendario();
}

function renderCalendario(){
  const hoje = hojeISO();
  const mesHoje = primeiroDoMes(deISO(hoje));
  if(!mesCal) mesCal = mesHoje;

  /* Mapa data -> nomes dos treinos concluídos naquele dia. Um treino apagado
     depois de ter sessão registrada vira ponto de interrogação, em vez de
     sumir do calendário. */
  const mapa = {};
  const feitas = state.sessoes.filter(s => s.concluida);
  feitas.forEach(s => {
    const t = treinoPorId(s.treinoId);
    const nome = t ? t.nome : "?";
    mapa[s.data] = (mapa[s.data] ? mapa[s.data] + "/" : "") + nome;
  });

  /* Os limites vão do mês da primeira sessão ao da última, e o mês corrente
     está sempre dentro deles: a sessão de hoje pode ainda não existir, e a
     data de uma sessão é editável, então registro em mês futuro também
     precisa ter como ser alcançado. */
  const datas = feitas.map(s => s.data).sort();
  let mesMin = mesHoje, mesMax = mesHoje;
  if(datas.length){
    const primeiro = primeiroDoMes(deISO(datas[0]));
    const ultimo = primeiroDoMes(deISO(datas[datas.length-1]));
    if(primeiro < mesMin) mesMin = primeiro;
    if(ultimo > mesMax) mesMax = ultimo;
  }
  /* Importar um arquivo pode mudar os limites debaixo do mês que está à
     vista, então a poda vem antes de desenhar, e não só no clique. */
  if(mesCal < mesMin) mesCal = mesMin;
  if(mesCal > mesMax) mesCal = mesMax;

  $("calTitulo").textContent = nomeMes(mesCal);
  $("calAnterior").disabled = mesCal <= mesMin;
  $("calProximo").disabled = mesCal >= mesMax;

  const tabela = $("cal");
  tabela.innerHTML = "";
  const dias = ["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"];

  const thead = document.createElement("thead");
  const trh = document.createElement("tr");
  dias.forEach(d => { const th = document.createElement("th"); th.textContent = d; trh.appendChild(th); });
  thead.appendChild(trh);
  tabela.appendChild(thead);

  /* A grade começa na segunda da semana em que o mês começa e termina na
     semana em que ele acaba, então tem cinco ou seis linhas. Dia de outro mês
     não é desenhado: fica a célula vazia, que é o que dá ao mês a sua forma. */
  const tbody = document.createElement("tbody");
  const manchas = [];
  const fimMes = new Date(mesCal.getFullYear(), mesCal.getMonth()+1, 0);
  let semana = inicioSemana(mesCal);
  while(semana <= fimMes){
    const tr = document.createElement("tr");
    manchas.push([]);
    for(let d = 0; d < 7; d++){
      const dia = somaDias(semana, d);
      const td = document.createElement("td");
      const cel = document.createElement("div");
      cel.className = "cell";
      if(dia.getMonth() !== mesCal.getMonth()){
        cel.classList.add("fora");
        manchas[manchas.length-1].push(null);
      }else{
        const iso = isoDe(dia);
        manchas[manchas.length-1].push(mapa[iso] ? iso : null);
        if(mapa[iso]) cel.classList.add("has");
        if(mapa[iso] && mapa[iso].length > 3) cel.classList.add("extenso");
        if(iso === hoje) cel.classList.add("today");
        if(iso > hoje) cel.classList.add("future");
        cel.innerHTML = '<div class="d"></div><div class="w"></div>';
        cel.querySelector(".d").textContent = dia.getDate();
        cel.querySelector(".w").textContent = mapa[iso] || "";
      }
      td.appendChild(cel);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
    semana = somaDias(semana, 7);
  }
  tabela.appendChild(tbody);
  $("couroMes").innerHTML = couroDoMes(manchas);

  /* A contagem é de sessões e não de dias marcados: dois treinos no mesmo dia
     dividem uma célula. */
  const noMes = feitas.filter(s => s.data.slice(0,7) === mesISO(mesCal)).length;
  $("legendaCal").textContent = (noMes === 0
      ? "Nenhuma sessão concluída neste mês."
      : (noMes === 1 ? "Uma sessão concluída neste mês." : noMes + " sessões concluídas neste mês.")) +
    " A letra é o treino realizado.";
}

/* ---- Aba Histórico ----
   O calendário responde "treinei?". Estes dois blocos respondem "o que
   aconteceu?": o peso corporal ao longo do tempo, que é o número que diz se o
   objetivo do programa está sendo atingido, e a lista das sessões, que é o
   registro em si.

   O peso usa o mesmo gráfico da progressão de carga da etapa 9, com a mesma
   regra: menos de dois registros não desenha nada, e aí a seção inteira fica
   escondida. Trinta pontos, e não os vinte da ficha, porque com três sessões
   por semana isso é o mesmo par de meses que o calendário mostra logo acima.
   O título vem do cartão, então o gráfico é pedido sem o dele. */
const PONTOS_PESO = 30;
const SESSOES_LISTADAS = 12;

/* Texto livre, igual à carga: o usuário escreve "80" ou "80,5". */
function pesoDe(s){
  const ns = numerosDe(s.peso);
  return ns.length ? ns[0] : null;
}

function renderPeso(){
  const box = $("pesoGrafico");
  box.innerHTML = "";
  const todos = state.sessoes
    .filter(s => pesoDe(s) !== null)
    .map(s => ({ data:s.data, criadaEm:s.criadaEm || 0, peso:pesoDe(s) }))
    .sort((a, b) => a.data === b.data ? a.criadaEm - b.criadaEm : (a.data < b.data ? -1 : 1));
  const pontos = todos.slice(-PONTOS_PESO);
  const g = graficoDeMetrica("Peso corporal", "kg", pontos, "peso", true);
  $("secaoPeso").classList.toggle("hidden", !g);
  if(!g) return;
  box.appendChild(g);
  const nota = document.createElement("div");
  nota.className = "legend";
  nota.textContent = (todos.length > pontos.length
      ? "Últimos " + pontos.length + " de " + todos.length + " registros"
      : pontos.length + " registros") +
    ", um ponto por sessão com peso anotado.";
  box.appendChild(nota);
}

function renderSessoes(){
  const box = $("listaSessoes");
  box.innerHTML = "";
  /* Sessão vazia não entra: tocar num treino do seletor já cria uma, e a
     lista viraria um registro de toques. É a mesma regra do aviso de backup. */
  const todas = state.sessoes
    .filter(s => !sessaoVazia(s))
    .sort((a, b) => a.data === b.data ? b.criadaEm - a.criadaEm : (a.data < b.data ? 1 : -1));

  if(!todas.length){
    const p = document.createElement("div");
    p.className = "meta";
    p.textContent = "Nenhuma sessão registrada ainda.";
    box.appendChild(p);
    $("legendaSessoes").textContent = "";
    return;
  }

  todas.slice(0, SESSOES_LISTADAS).forEach(s => box.appendChild(linhaSessao(s)));
  $("legendaSessoes").textContent = todas.length > SESSOES_LISTADAS
    ? "As " + SESSOES_LISTADAS + " mais recentes de " + todas.length + " sessões registradas."
    : (todas.length === 1 ? "Uma sessão registrada." : todas.length + " sessões registradas.");
}

/* Uma sessão da lista. A letra do treino na mancha é a mesma informação da
   célula do calendário, e por isso é preta pelo mesmo motivo: sessão
   concluída está marcada. Treino apagado depois de registrado vira ponto de
   interrogação, também como no calendário. */
function linhaSessao(s){
  const t = treinoPorId(s.treinoId);
  const placar = placarDe(s);

  const linha = document.createElement("div");
  linha.className = "sess";
  linha.innerHTML =
    '<div class="sess-letra">' + mancha(s.data, 13, 11) + "<span></span></div>" +
    '<div class="sess-txt"><div class="sess-data"></div><div class="sess-sub"></div></div>' +
    '<div class="sess-num"></div>';

  const letra = linha.querySelector(".sess-letra");
  letra.querySelector("span").textContent = t ? t.nome : "?";
  if(t && String(t.nome).length > 3) letra.classList.add("extenso");
  if(s.concluida) letra.classList.add("feita");

  linha.querySelector(".sess-data").textContent = dataComDia(s.data);
  linha.querySelector(".sess-sub").textContent =
    /* Só a exceção é escrita: "Concluída" se repetiria em todas as linhas. */
    [s.peso ? s.peso + " kg" : "", s.concluida ? "" : "Em andamento"]
      .filter(x => x).join(". ");
  linha.querySelector(".sess-num").textContent = placar.total ? placar.feitos + "/" + placar.total : "";
  return linha;
}

/* Desenha o que e comum a todas as abas. Os paineis escondidos sao redesenhados
   junto: sao poucos elementos e assim trocar de aba nunca mostra tela velha.
   Fora daqui ficam a aba Treinos, que tem estado proprio e e redesenhada ao
   entrar nela, e a aba Catalogo, que sao 124 linhas com miniatura e so vale
   montar quando alguem vai olhar. */
function renderTudo(){
  renderCabecalho();
  renderPicker();
  renderPendente();
  renderSemana();
  renderSessao();
  renderCalendario();
  renderPeso();
  renderSessoes();
  renderBackup();
}

function aviso(alvo, texto){
  const mapa = { dados:"msgDados", app:"msgApp", treino:"msgTreino" };
  const el = $(mapa[alvo] || "msgSessao");
  if(el) el.textContent = texto;
}

/* ==========================================================================
   6. NAVEGAÇÃO. ABAS E CAMADAS
   Duas coisas trocam o que está na tela, e elas não são a mesma coisa.

   As abas, da etapa 11, dividem a página em cinco painéis: Hoje, Histórico,
   Treinos, Catálogo e App. Todos existem no mesmo documento o tempo todo e o
   que os separa é a classe hidden. Não há rota, não há hash e não há
   histórico do navegador: hash faria o botão Voltar do Android trocar de aba,
   e ele hoje não fecha camada nenhuma, então metade da navegação passaria a
   responder ao botão e a outra metade não, que é pior do que nenhuma.

   A aba aberta não é persistida, pelo mesmo motivo de exAberto: é posição de
   leitura e não dado de treino. O app abre em Hoje, que é para o que ele é
   aberto dentro da academia.

   As camadas, ficha de execução e seletor de exercício, cobrem a tela inteira
   e são modais. Três regras valem para as duas.

   Rolagem. Enquanto qualquer camada estiver aberta, o corpo da página não
   rola, senão o toque arrasta as duas. Como uma camada abre sobre a outra, a
   ficha a partir do seletor, quem controla é uma contagem e não uma marca
   solta: fechar a de cima não pode destravar o fundo enquanto a de baixo
   continua aberta. A mesma contagem põe a classe com-camada no body, que é o
   que faz o cronômetro descer até o rodapé: a barra de abas está coberta.

   Empilhamento. A ordem está no z-index de cada id em styles.css e é
   repetida em CAMADAS, na seção 13, porque o Escape fecha só a de cima.

   Foco. Cada camada guarda o elemento que a abriu e devolve o foco a ele ao
   fechar. Esse elemento pode ter sido descartado por um render no meio do
   caminho, e nesse caso não há para onde devolver.
   ========================================================================== */

/* ---- Abas ---- */
const PAINEL = {
  hoje:"pnHoje", historico:"pnHistorico", treinos:"pnTreinos",
  catalogo:"pnCatalogo", app:"pnApp"
};
let abaAtual = "hoje";
/* Onde cada aba estava quando foi deixada. Sair da lista de exercícios da
   sessão para conferir o calendário e voltar ao topo seria perder o lugar no
   meio do treino. */
const rolagemAba = {};

function irParaAba(id){
  if(!PAINEL[id]) return;
  /* Tocar na aba que já está aberta volta ao topo, que é o que a barra de
     baixo de um app faz. */
  if(id === abaAtual){ window.scrollTo(0, 0); return; }

  rolagemAba[abaAtual] = window.scrollY;
  const saiuDosTreinos = abaAtual === "treinos";
  abaAtual = id;

  /* O editor grava a cada tecla e não redesenha o resto do app enquanto está
     sendo usado. Trocar de aba é o que fechar a camada era antes da etapa 11:
     é aqui que o treino do dia, o calendário e a mídia guardada acertam. */
  renderTudo();
  if(saiuDosTreinos && editorMudou){
    editorMudou = false;
    renderStatusMidia();
    precarregarMidia();
  }
  if(id === "treinos") renderEditor();
  if(id === "catalogo") renderAbaCatalogo();
  document.body.classList.toggle("na-hoje", id === "hoje");
  corDaBarra();

  Object.keys(PAINEL).forEach(a => $(PAINEL[a]).classList.toggle("hidden", a !== id));
  document.querySelectorAll(".aba").forEach(b => {
    if(b.dataset.aba === id) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  /* Depois de trocar a classe hidden, senão o painel novo ainda não tem
     altura e o navegador recusa a rolagem. */
  window.scrollTo(0, rolagemAba[id] || 0);
}

/* ---- Camadas ---- */
let camadasAbertas = 0;

/* A barra de estado do Android continua a cor do topo da tela. Os valores são
   --rosa e --papel de styles.css: atributo de meta não aceita var(). */
function corDaBarra(){
  $("corBarra").setAttribute("content", camadasAbertas || abaAtual === "hoje" ? "#ffc0ce" : "#ffffff");
}

function travarFundo(){
  camadasAbertas++;
  document.body.style.overflow = "hidden";
  document.body.classList.add("com-camada");
  corDaBarra();
}

function soltarFundo(){
  camadasAbertas = Math.max(0, camadasAbertas - 1);
  if(camadasAbertas === 0){
    document.body.style.overflow = "";
    document.body.classList.remove("com-camada");
    corDaBarra();
  }
}

function camadaAberta(id){
  return !$(id).classList.contains("hidden");
}

function devolverFoco(el){
  if(el && document.body.contains(el)) el.focus();
}

/* ---- Blocos de conteúdo, usados pela ficha e pelo editor ---- */
function bloco(titulo, ehAviso){
  const box = document.createElement("div");
  box.className = "bloco" + (ehAviso ? " bloco-aviso" : "");
  if(titulo){
    const h = document.createElement("h3");
    h.textContent = titulo;
    box.appendChild(h);
  }
  return box;
}

function blocoTexto(titulo, corpo, ehAviso){
  const box = bloco(titulo, ehAviso);
  const p = document.createElement("p");
  p.textContent = corpo;
  box.appendChild(p);
  return box;
}

function blocoLista(titulo, itens, ordenada){
  const box = bloco(titulo);
  const lista = document.createElement(ordenada ? "ol" : "ul");
  itens.forEach(t => {
    const li = document.createElement("li");
    li.textContent = t;
    lista.appendChild(li);
  });
  box.appendChild(lista);
  return box;
}

/* Um bloco só de título, sem nenhuma linha, é pior que bloco nenhum. Acontece
   com exercício criado à mão, que não tem músculo alvo cadastrado. */
function temAlgumValor(pares){
  return pares.some(par => par[1]);
}

function blocoPares(titulo, pares){
  const box = bloco(titulo);
  pares.forEach(par => {
    if(!par[1]) return;
    const linha = document.createElement("div");
    linha.className = "par";
    const rot = document.createElement("span");
    rot.textContent = par[0];
    const val = document.createElement("span");
    val.textContent = par[1];
    linha.appendChild(rot);
    linha.appendChild(val);
    box.appendChild(linha);
  });
  return box;
}

/* ==========================================================================
   7. FICHA DE EXECUÇÃO
   Tela de detalhe de um exercício, aberta pelo botão Ficha de cada item da
   sessão e também de dentro do seletor do catálogo. Todo o conteúdo vem do
   catálogo: nada de texto de exercício escrito aqui. Os campos preparacao,
   erros e respiracao não existem no dataset de origem, são autorais e entram
   no catálogo por scripts/ficha-execucao.json. Exercício sem esses campos
   aparece só com os passos do dataset.

   A ordem das seções tem motivo. A nota e o aviso de texto não conferido vêm
   logo depois da animação porque são o que muda a execução: ajuste de banco e
   de apoio, e texto que ainda pode estar errado.

   A animação é um boneco 3D desenhado na hora, e não um vídeo. O player e o
   three.js estão em lib/player3d.js, 560 KB que só são lidos ao abrir a
   primeira ficha. Existe um player por vez, o da ficha aberta: o navegador
   limita quantos contextos WebGL a página pode ter, e cada ficha esquecida
   aberta gastaria um.
   ========================================================================== */
let fichaOrigem = null;   /* botão que abriu a ficha, para devolver o foco */
let fichaAnim = null;     /* { player, solta } da ficha aberta, ou null */

/* A miniatura entra primeiro e o canvas a cobre quando a animação estiver
   pronta. As duas mostram o mesmo quadro, da mesma câmera, então a troca não
   dá salto. Sem WebGL, sem o arquivo ou com erro, a miniatura continua valendo
   e a legenda diz o motivo. */
function blocoMidia(ex){
  const box = document.createElement("div");
  box.className = "ficha-midia";
  const legenda = document.createElement("div");
  legenda.className = "ficha-legenda";
  legenda.setAttribute("role", "status");
  const anim = ex.anim && ex.anim.clipe ? ex.anim : null;

  if(!anim && !ex.thumb){
    legenda.textContent = "Sem imagem para este exercício.";
    box.appendChild(legenda);
    return box;
  }

  const palco = document.createElement("div");
  palco.className = "palco";
  box.appendChild(palco);
  box.appendChild(legenda);

  let img = null;
  if(ex.thumb){
    img = document.createElement("img");
    img.alt = "Execução de " + ex.nome;
    /* Sem internet e sem cache nem a miniatura carrega. Melhor o quadro vazio,
       ou nenhum quadro quando também não há animação, do que o ícone de
       arquivo quebrado. */
    img.onerror = () => {
      img.remove();
      if(!palco.children.length) palco.classList.add("hidden");
    };
    img.src = ex.thumb;
    palco.appendChild(img);
  }

  if(!anim){
    legenda.textContent = "Imagem estática. Este exercício não tem animação.";
    return box;
  }

  ligarAnimacao(ex, anim, box, palco, legenda);
  return box;
}

/* Monta o canvas e os controles e carrega a animação. Os botões já entram no
   lugar, desabilitados, para o texto da ficha não descer quando ela chegar. */
async function ligarAnimacao(ex, anim, box, palco, legenda){
  const vez = fichaAnim = { player:null, solta:false };
  const erros = anim.erros || [];
  let pronta = false;
  let perdida = false;
  let erro = null;        /* erro à mostra, ou null para a forma certa */
  let marcado = false;    /* o boneco tem o lugar do erro pintado */

  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Animação de " + ex.nome + ". As setas esquerda e direita giram o boneco.");
  palco.appendChild(canvas);

  const controles = document.createElement("div");
  controles.className = "anim-controles";
  const botao = (texto, aoTocar) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.textContent = texto;
    b.addEventListener("click", () => { aoTocar(); atualizar(); });
    return b;
  };

  const linha = document.createElement("div");
  linha.className = "btn-row";
  const btnPausa = botao("Pausar", () => {
    if(vez.player.playing) vez.player.pause();
    else vez.player.play();
  });
  const btnLento = botao("0,5x", () => { vez.player.speed = vez.player.speed === 1 ? 0.5 : 1; });
  btnLento.setAttribute("aria-label", "Velocidade 0,5x");
  linha.appendChild(btnPausa);
  linha.appendChild(btnLento);
  controles.appendChild(linha);

  /* Forma certa e erros são uma escolha só: um deles está sempre marcado. */
  const formas = document.createElement("div");
  formas.className = "anim-formas";
  formas.setAttribute("role", "group");
  formas.setAttribute("aria-label", "Forma mostrada na animação");
  const botoesForma = !erros.length ? [] : [null].concat(erros).map(e => {
    const b = botao(e ? e.rotulo : "Forma certa", () => {
      erro = e;
      marcado = vez.player.compare(e ? { id:e.id, region:e.regiao } : null);
    });
    formas.appendChild(b);
    return { b, e };
  });
  if(erros.length){
    const rotulo = document.createElement("div");
    rotulo.className = "anim-rotulo";
    rotulo.textContent = "Forma certa e erros comuns";
    controles.appendChild(rotulo);
    controles.appendChild(formas);
  }
  box.appendChild(controles);

  function atualizar(){
    controles.querySelectorAll("button").forEach(b => { b.disabled = !pronta || perdida; });
    const rodando = !vez.player || vez.player.playing;
    btnPausa.textContent = rodando ? "Pausar" : "Reproduzir";
    btnLento.setAttribute("aria-pressed", String(!!vez.player && vez.player.speed !== 1));
    botoesForma.forEach(f => f.b.setAttribute("aria-pressed", String(f.e === erro)));
    legenda.textContent =
      !pronta ? "Carregando a animação." :
      perdida ? "O aparelho interrompeu a animação. Se ela não voltar, feche e abra a ficha." :
      !erro ? "Arraste para girar. Em vermelho, os músculos que trabalham." :
      /* Este erro é o mesmo movimento, só que mais rápido. */
      erro.id === "tempo" && !rodando ? "Este erro é de ritmo e só aparece com a animação rodando." :
      marcado ? "Em vermelho, o lugar do erro." : "Mostrando o erro.";
  }
  atualizar();

  try{
    const lib = await import("./lib/player3d.js");
    if(vez.solta) return;
    vez.player = new lib.ExercisePlayer(canvas, {
      data: "midia/3d",
      onLost: sim => {
        perdida = sim;
        canvas.classList.toggle("pronto", !sim);
        atualizar();
      }
    });
    await vez.player.load(anim.clipe, anim.musculos || []);
    if(vez.solta) return;
    pronta = true;
    canvas.classList.toggle("pronto", !perdida);
    atualizar();
  }catch(e){
    if(vez.solta) return;
    soltarAnimacao();
    canvas.remove();
    controles.remove();
    if(!palco.children.length) palco.classList.add("hidden");
    legenda.textContent = motivoSemAnimacao(e) +
      (palco.children.length ? " A imagem é um momento do movimento." : "");
  }
}

function motivoSemAnimacao(e){
  if(e.name === "NoWebGLError") return "Este navegador não desenha a animação 3D.";
  /* O import() que não chega ao arquivo falha com TypeError. */
  if(e.name === "OfflineError" || (e.name === "TypeError" && !navigator.onLine)){
    return "Sem internet, e esta animação ainda não foi guardada neste aparelho.";
  }
  console.error(e);
  return "A animação não carregou.";
}

/* Para o player e devolve o contexto WebGL na hora, sem esperar o coletor de
   lixo. Também cancela a animação que ainda estiver carregando. */
function soltarAnimacao(){
  if(!fichaAnim) return;
  fichaAnim.solta = true;
  if(fichaAnim.player) fichaAnim.player.dispose();
  fichaAnim = null;
}

/* "item" é a prescrição do treino e pode ser null quando a ficha for aberta de
   fora de uma sessão, o que vai acontecer no editor da etapa 5. */
function abrirFicha(exId, item, origem){
  const ex = exercicio(exId);
  const corpo = $("fichaCorpo");
  soltarAnimacao();
  corpo.innerHTML = "";

  $("fichaNome").textContent = nomeExercicio(exId);

  if(!ex){
    /* Acontece com histórico importado de um aparelho cujo catálogo era outro. */
    $("fichaSub").textContent = "";
    corpo.appendChild(blocoTexto("Fora do catálogo",
      "Este exercício não está no catálogo deste aparelho, então não há ficha. O histórico dele continua guardado.", true));
    mostrarFicha(origem);
    return;
  }

  const sub = [ex.grupo, ex.equipamento].filter(x => x).join(". ");
  $("fichaSub").textContent = sub ? sub + "." : "";

  corpo.appendChild(blocoMidia(ex));

  if(ex.nota){
    corpo.appendChild(blocoTexto("Como fazer aqui", ex.nota));
  }
  if(ex.revisado === false){
    corpo.appendChild(blocoTexto("Texto não conferido",
      "Os passos abaixo vêm da tradução automática do dataset e ainda não foram revisados à mão." +
      (ex.anim ? " Confira contra a animação antes de seguir." : ""), true));
  }

  if(item){
    const pares = [
      ["Séries", item.series ? String(item.series) : ""],
      ["Repetições", item.reps || ""],
      ["Descanso", item.descanso ? item.descanso + " s" : ""]
    ];
    if(temAlgumValor(pares) || item.obs){
      const presc = blocoPares("Prescrição no treino", pares);
      if(item.obs){
        const obs = document.createElement("p");
        obs.textContent = item.obs;
        presc.appendChild(obs);
      }
      corpo.appendChild(presc);
    }
  }

  if(ex.preparacao && ex.preparacao.length){
    corpo.appendChild(blocoLista("Preparação", ex.preparacao, false));
  }
  if(ex.instrucoes && ex.instrucoes.length){
    corpo.appendChild(blocoLista("Execução", ex.instrucoes, true));
  }
  if(ex.erros && ex.erros.length){
    corpo.appendChild(blocoLista("Erros comuns", ex.erros, false));
  }
  if(ex.respiracao){
    corpo.appendChild(blocoTexto("Respiração", ex.respiracao, false));
  }

  const musculos = [
    ["Alvo", ex.alvo || ""],
    ["Secundários", (ex.secundarios || []).join(", ")]
  ];
  if(temAlgumValor(musculos)) corpo.appendChild(blocoPares("Músculos", musculos));

  const u = ultimoRegistro(exId);
  if(u){
    corpo.appendChild(blocoPares("Última vez", [
      ["Data", dataCurta(u.s.data)],
      ["Carga", u.e.carga ? u.e.carga + " kg" : "sem registro"],
      ["Repetições", u.e.reps || "sem registro"]
    ]));
  }else{
    corpo.appendChild(blocoTexto("Última vez", "Sem registro anterior deste exercício.", false));
  }

  /* Os gráficos vêm depois de "Última vez", que é a informação exata do que
     se fez da outra vez, e por último na ficha: durante a série o que importa
     é a animação e a prescrição, e a progressão se olha com calma. Com menos
     de dois registros não há bloco nenhum, ver a seção 8. */
  const prog = blocoProgressao(exId);
  if(prog) corpo.appendChild(prog);

  mostrarFicha(origem);
}

function mostrarFicha(origem){
  fichaOrigem = origem || null;
  $("ficha").classList.remove("hidden");
  travarFundo();
  $("fichaCorpo").scrollTop = 0;
  $("btnFecharFicha").focus();
}

function fecharFicha(){
  if(!camadaAberta("ficha")) return;
  $("ficha").classList.add("hidden");
  soltarFundo();
  soltarAnimacao();
  $("fichaCorpo").innerHTML = "";
  const origem = fichaOrigem;
  fichaOrigem = null;
  devolverFoco(origem);
}

/* ==========================================================================
   8. GRÁFICO DE PROGRESSÃO
   Dois gráficos de linha por exercício, carga e repetições, desenhados em SVG
   à mão. Sem biblioteca: vinte pontos numa caixa são meia dúzia de contas, e
   a única biblioteca do app é a que desenha a animação 3D da ficha.

   Moram no fim da ficha de execução, que já é o único lugar do app aberto por
   exercício. Não há tela nova nem entrada nova de navegação.

   Quatro decisões que não são óbvias.

   Carga e repetições em dois gráficos empilhados, e não duas linhas no mesmo.
   Duas linhas no mesmo gráfico pedem duas escalas de y e duas cores, e a
   única cor com significado neste app é o preto, que quer dizer "está
   marcado" e não pode virar nome de série. Empilhados, os dois compartilham o
   eixo x e cada um fica com a altura inteira para ele.

   As repetições são desenhadas porque o programa é de progressão dupla com
   teto de 10 kg. Um gráfico só de carga mostraria uma linha reta por meses,
   que é o oposto do que estaria acontecendo: no teto, quem sobe é a
   repetição.

   O eixo x é a ordem dos registros, não o calendário. Com três sessões por
   semana os intervalos já são quase regulares, e um eixo de tempo de verdade
   amontoaria os pontos de uma semana cheia para deixar em branco a semana
   parada. As datas dos dois extremos ficam escritas embaixo.

   O número sai de campo de texto livre. Enquanto não existir registro por
   série, carga e repetições são o que o usuário digitou com o polegar dentro
   da academia, e é daqui que o gráfico tira o valor. As regras de leitura
   estão em numerosDe(), cargaDe() e repsDe(), e são o que ele precisa saber
   para o gráfico não mentir.
   ========================================================================== */

/* Números escritos à mão: "10", "7,5", "10/10", "12 10 8", "10 por perna".
   Vírgula entre dígitos é separador decimal, que é como se escreve 7,5 em
   português. Vírgula seguida de espaço separa dois números, e duas vírgulas
   seguidas também: "8,10,10" são três cargas. */
function numerosDe(txt){
  const achados = String(txt == null ? "" : txt)
    .replace(/\d+(?:,\d+){2,}/g, m => m.replace(/,/g, " "))
    .replace(/(\d),(\d)/g, "$1.$2")
    .match(/\d+(?:\.\d+)?/g);
  return achados ? achados.map(Number).filter(n => isFinite(n)) : [];
}

/* A carga é um número só. Havendo mais de um no texto, vale o primeiro:
   "10 kg cada lado" é dez. "2x10" são dois halteres de dez, e vale o dez. */
function cargaDe(e){
  const ns = numerosDe(comoTexto(e && e.carga).replace(/\d+\s*[x×]\s*(?=\d)/gi, ""));
  return ns.length ? ns[0] : null;
}

/* A repetição é a média dos números do texto, e não o primeiro. "10/10" é
   unilateral com dez de cada lado, e a média devolve dez; "12 10 8" são três
   séries que caíram, e a média devolve dez, que é o que descreve a sessão. O
   primeiro número diria doze e esconderia a queda.

   Repetição é sempre número inteiro, então vírgula e ponto aqui separam:
   "12,10,8" é o mesmo que "12 10 8". E "3x10" é série vezes repetição, como na
   prescrição: três vezes o dez, e não a média entre três e dez. */
function repsDe(e){
  const ns = [];
  const re = /(?:(\d+)\s*[x×]\s*)?(\d+)/gi;
  const txt = comoTexto(e && e.reps);
  for(let m = re.exec(txt); m; m = re.exec(txt)){
    const vezes = m[1] ? inteiro(m[1], 1, 20, 1) : 1;
    for(let i = 0; i < vezes; i++) ns.push(Number(m[2]));
  }
  if(!ns.length) return null;
  return ns.reduce((a, b) => a + b, 0) / ns.length;
}

/* Meio quilo aparece como 7,5, com vírgula, que é como o usuário escreveu. */
function fmtNumero(n){
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

const PONTOS_MAX = 20;   /* Registros desenhados. O resto fica na contagem. */

/* Série do exercício em ordem cronológica, um ponto por sessão que tenha
   carga ou repetição registrada, em qualquer treino. A sessão em edição entra:
   o ponto de hoje é justamente o que se quer olhar durante o treino, ao
   contrário de ultimoRegistro(), que é a referência do que veio antes. */
function serieDoExercicio(exId){
  const todos = state.sessoes
    .filter(s => s.entradas && s.entradas[exId])
    .map(s => ({
      data: s.data,
      criadaEm: s.criadaEm || 0,
      carga: cargaDe(s.entradas[exId]),
      reps: repsDe(s.entradas[exId])
    }))
    .filter(p => p.carga !== null || p.reps !== null)
    .sort((a, b) => a.data === b.data ? a.criadaEm - b.criadaEm : (a.data < b.data ? -1 : 1));
  return { pontos: todos.slice(-PONTOS_MAX), total: todos.length };
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(nome, attrs){
  const el = document.createElementNS(SVG_NS, nome);
  Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
  return el;
}

/* Área de desenho, em unidades do viewBox e não em pixels: o SVG escala junto
   com a largura do cartão. A esquerda é larga o bastante para "12,5". */
const G_L = 36, G_R = 314, G_TOPO = 12, G_BASE = 74;

/* Um gráfico de uma métrica. "pontos" é a série inteira, e não só os pontos
   que têm esta métrica, para os dois gráficos ficarem alinhados no mesmo eixo
   x. Ponto sem valor não é desenhado e interrompe a linha, em vez de ligar
   dois registros distantes como se fossem seguidos.

   Devolve null com menos de dois valores: dois pontos são o mínimo para
   existir progressão, e um ponto sozinho já está escrito em "Última vez".

   semTitulo serve a quem já nomeia o gráfico por fora, como o cartão Peso
   corporal da aba Histórico: o rótulo continua valendo para o aria-label, que
   é a única descrição que um leitor de tela tem do desenho. */
function graficoDeMetrica(rotulo, unidade, pontos, chave, semTitulo){
  const com = pontos.filter(p => p[chave] != null);
  if(com.length < 2) return null;

  const vals = com.map(p => p[chave]);
  const min = Math.min.apply(null, vals);
  const max = Math.max.apply(null, vals);
  /* Série sem variação, que é o caso normal no teto de 10 kg: uma linha só,
     no meio da caixa. Sem isto a conta dividiria pela amplitude zero. */
  const plano = (max - min) < 0.05;

  const px = i => G_L + (G_R - G_L) * (pontos.length < 2 ? 0.5 : i / (pontos.length - 1));
  const py = v => plano ? (G_TOPO + G_BASE) / 2
                        : G_BASE - (G_BASE - G_TOPO) * (v - min) / (max - min);

  const primeiro = com[0];
  const ultimo = com[com.length - 1];
  const un = unidade ? " " + unidade : "";
  /* "De 10 a 10" não diz nada. Série sem variação se descreve como o que é. */
  const legenda = plano
    ? fmtNumero(min) + un + " em todos os registros, de " + dataCurta(primeiro.data) +
      " a " + dataCurta(ultimo.data) + "."
    : "De " + fmtNumero(primeiro[chave]) + un + " em " + dataCurta(primeiro.data) +
      " a " + fmtNumero(ultimo[chave]) + un + " em " + dataCurta(ultimo.data) + ".";

  const svg = svgEl("svg", {
    viewBox: "0 0 320 94",
    class: "grafico",
    role: "img",
    "aria-label": rotulo + ". " + legenda
  });

  /* A superfície recuada é um retângulo e não o fundo do SVG inteiro, para as
     datas caberem embaixo dela: dentro da caixa elas encostam na linha de
     baixo e no primeiro ponto. */
  svg.appendChild(svgEl("rect", {class:"g-fundo", x:0, y:0, width:320, height:80}));

  /* Grade: só os extremos da escala, com o valor escrito à esquerda. Mais
     linhas do que isto, em 92 unidades de altura, viram hachura. */
  (plano ? [min] : [max, min]).forEach(v => {
    const y = py(v);
    svg.appendChild(svgEl("line", {class:"g-grade", x1:G_L, y1:y, x2:G_R, y2:y}));
    const rot = svgEl("text", {class:"g-eixo", x:G_L - 6, y:y,
                               "text-anchor":"end", "dominant-baseline":"middle"});
    rot.textContent = fmtNumero(v);
    svg.appendChild(rot);
  });

  let d = "";
  let ligado = false;
  pontos.forEach((p, i) => {
    if(p[chave] == null){ ligado = false; return; }
    d += (ligado ? "L" : "M") + px(i).toFixed(1) + " " + py(p[chave]).toFixed(1) + " ";
    ligado = true;
  });
  svg.appendChild(svgEl("path", {class:"g-linha", d:d.trim()}));

  /* Os pontos são quadrados, no pixel do resto do app. O último registro é
     maior e tem anel da cor do fundo: é o que se procura primeiro ao abrir a
     ficha, e o anel o separa do vizinho quando os vinte ficam juntos. */
  pontos.forEach((p, i) => {
    if(p[chave] == null) return;
    const ehUltimo = p === ultimo;
    const lado = ehUltimo ? 9 : 5;
    svg.appendChild(svgEl("rect", {
      class: "g-ponto" + (ehUltimo ? " g-ultimo" : ""),
      x: (px(i) - lado / 2).toFixed(1),
      y: (py(p[chave]) - lado / 2).toFixed(1),
      width: lado,
      height: lado
    }));
  });

  /* Datas dos extremos, no lugar de um eixo de tempo. */
  const dIni = svgEl("text", {class:"g-eixo", x:G_L, y:91, "text-anchor":"start"});
  dIni.textContent = dataCurta(pontos[0].data);
  svg.appendChild(dIni);
  const dFim = svgEl("text", {class:"g-eixo", x:G_R, y:91, "text-anchor":"end"});
  dFim.textContent = dataCurta(pontos[pontos.length - 1].data);
  svg.appendChild(dFim);

  const box = document.createElement("div");
  box.className = "grafico-box";
  if(!semTitulo){
    const h = document.createElement("h4");
    h.textContent = rotulo;
    box.appendChild(h);
  }
  box.appendChild(svg);
  const cap = document.createElement("div");
  cap.className = "grafico-legenda";
  cap.textContent = legenda;
  box.appendChild(cap);
  return box;
}

/* Bloco da ficha. Devolve null quando não há dois registros de nada, e nesse
   caso a ficha não desenha seção nenhuma. */
function blocoProgressao(exId){
  const serie = serieDoExercicio(exId);
  const gCarga = graficoDeMetrica("Carga", "kg", serie.pontos, "carga");
  const gReps = graficoDeMetrica("Repetições", "", serie.pontos, "reps");
  if(!gCarga && !gReps) return null;

  const box = bloco("Progressão");
  if(gCarga) box.appendChild(gCarga);
  if(gReps) box.appendChild(gReps);

  const nota = document.createElement("p");
  nota.className = "grafico-nota";
  nota.textContent = (serie.total > serie.pontos.length
      ? "Últimos " + serie.pontos.length + " de " + serie.total + " registros"
      : serie.pontos.length + " registros") +
    ", um ponto por sessão, na ordem em que foram registradas. A repetição é a média dos números digitados.";
  box.appendChild(nota);
  return box;
}

/* ==========================================================================
   9. EDITOR DE TREINOS. A ABA TREINOS
   Duas telas no mesmo painel: a lista de treinos, com a meta semanal, e a
   edição de um treino, com nome, foco, cardio e exercícios.

   Era uma camada, aberta por um botão no cartão do treino do dia, e virou
   aba na etapa 11. O que mudou: não existe mais fechar, então o botão Fechar
   e o foco de volta saíram, e quem redesenha a tela de trás é a troca de
   aba, em irParaAba(). O botão Voltar continua, mas agora só vai da edição
   de um treino para a lista.

   Regras que valem para o editor inteiro:

   - Grava a cada tecla, direto no objeto do treino, e nunca redesenha a tela
     de dentro de um handler de input, senão o campo perde o foco no meio da
     digitação. O resumo do item é atualizado como texto solto, o que não é
     redesenho.
   - As outras abas só são redesenhadas ao sair desta. Enquanto o editor está
     à vista elas não estão, e redesenhar a cada tecla seria trabalho jogado
     fora.
   - Remover ou trocar um exercício não mexe no histórico. As entradas das
     sessões já registradas continuam guardadas pelo id do exercício e voltam
     a aparecer se ele voltar ao treino. É por isso que nada aqui pede
     confirmação por medo de perder registro: não há registro a perder.
   - O mesmo exercício não pode aparecer duas vezes no mesmo treino. Quem
     impede é o seletor da seção 10.
   ========================================================================== */
let editorTreinoId = null;   /* null na tela de lista, id na tela de treino */
let editorItemAberto = null; /* exId do item expandido, ou null */
/* Mudou o conjunto de exercícios de algum treino, e portanto mudou a mídia
   que vale a pena guardar offline. Quem consome e zera é irParaAba(), ao
   sair da aba: o exercício que acabou de entrar no treino ainda não está no
   cache. Ver a seção 14. */
let editorMudou = false;

function renderEditor(){
  const corpo = $("editorCorpo");
  corpo.innerHTML = "";
  const t = editorTreinoId ? treinoPorId(editorTreinoId) : null;
  if(!t) editorTreinoId = null;
  if(t) telaTreino(corpo, t);
  else telaListaTreinos(corpo);
}

function irParaLista(){
  editorTreinoId = null;
  editorItemAberto = null;
  renderEditor();
  window.scrollTo(0, 0);
}

function irParaTreino(id){
  editorTreinoId = id;
  editorItemAberto = null;
  renderEditor();
  window.scrollTo(0, 0);
}

/* Campo de formulário do editor. aoDigitar recebe o valor a cada tecla e
   grava. aoSair devolve o valor a exibir quando o campo perde o foco, e é
   onde ficam as normalizações que atrapalhariam a digitação: aparar espaço
   antes da hora impede digitar espaço, e recusar número fora da faixa a cada
   tecla impede apagar o campo para escrever outro. */
function campoTexto(cfg){
  const wrap = document.createElement("div");
  wrap.className = "field";
  const id = "ed_" + cfg.chave;

  const lab = document.createElement("label");
  lab.setAttribute("for", id);
  lab.textContent = cfg.rotulo;

  const inp = document.createElement(cfg.multilinha ? "textarea" : "input");
  inp.id = id;
  if(!cfg.multilinha) inp.type = cfg.tipo || "text";
  if(cfg.modo) inp.inputMode = cfg.modo;
  if(cfg.placeholder) inp.placeholder = cfg.placeholder;
  inp.value = cfg.valor == null ? "" : cfg.valor;
  inp.addEventListener("input", () => cfg.aoDigitar(inp.value));
  if(cfg.aoSair) inp.addEventListener("blur", () => { inp.value = cfg.aoSair(inp.value); });

  wrap.appendChild(lab);
  wrap.appendChild(inp);
  if(cfg.dica){
    const d = document.createElement("div");
    d.className = "last";
    d.textContent = cfg.dica;
    wrap.appendChild(d);
  }
  return wrap;
}

function botao(rotulo, classe, desativado, acao, perigo){
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn" + (perigo ? " danger" : "") + " " + classe;
  b.textContent = rotulo;
  b.disabled = !!desativado;
  b.addEventListener("click", () => acao(b));
  return b;
}

/* Título e lista direto sobre o papel, sem a caixa de bloco(). */
function grupo(titulo){
  const box = document.createElement("div");
  box.className = "grupo";
  if(titulo){
    const h = document.createElement("h3");
    h.textContent = titulo;
    box.appendChild(h);
  }
  return box;
}

/* ---- Tela de lista ---- */
function telaListaTreinos(corpo){
  $("editorTitulo").textContent = "Treinos";
  $("editorSub").textContent = plural(state.treinos.length, "treino", "treinos") + ". Toque em um para editar.";
  $("btnVoltarEditor").classList.add("hidden");

  const lista = grupo();
  state.treinos.forEach(t => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "linha";
    b.innerHTML = '<div class="linha-nome"></div><div class="linha-sub"></div>';
    b.querySelector(".linha-nome").textContent = "Treino " + t.nome;
    b.querySelector(".linha-sub").textContent =
      (t.foco ? t.foco + ". " : "") + plural(t.itens.length, "exercício", "exercícios") + ".";
    b.addEventListener("click", () => irParaTreino(t.id));
    lista.appendChild(b);
  });
  if(!state.treinos.length){
    const p = document.createElement("p");
    p.textContent = "Nenhum treino cadastrado.";
    lista.appendChild(p);
  }
  corpo.appendChild(lista);

  const novo = document.createElement("button");
  novo.type = "button";
  novo.className = "btn";
  novo.textContent = "Criar treino";
  novo.addEventListener("click", criarTreino);
  corpo.appendChild(novo);

  /* Por último: a meta se define uma vez, a lista se abre sempre. */
  const meta = bloco();
  meta.appendChild(campoTexto({
    chave:"meta", rotulo:"Meta semanal", tipo:"number", modo:"numeric",
    valor:String(state.config.metaSemanal || 3),
    dica:"Sessões concluídas por semana, de 1 a 7.",
    aoDigitar:v => {
      const n = Number(v);
      if(n >= 1 && n <= 7){ state.config.metaSemanal = Math.round(n); salvar(); }
    },
    aoSair:() => String(state.config.metaSemanal)
  }));
  corpo.appendChild(meta);
}

/* Nome do treino novo é a primeira letra livre, para o seletor continuar
   sendo A, B, C, D. Esgotado o alfabeto, cai em Novo. */
function letraLivre(){
  const usados = state.treinos.map(t => String(t.nome).trim().toUpperCase());
  for(let i = 0; i < 26; i++){
    const letra = String.fromCharCode(65 + i);
    if(usados.indexOf(letra) === -1) return letra;
  }
  return "Novo";
}

function criarTreino(){
  const t = { id:"t_" + novoId(), nome:letraLivre(), foco:"", cardio:"", itens:[] };
  state.treinos.push(t);
  salvar();
  irParaTreino(t.id);
}

/* ---- Tela de um treino ---- */
function telaTreino(corpo, t){
  $("editorTitulo").textContent = "Treino " + t.nome;
  $("editorSub").textContent = plural(t.itens.length, "exercício", "exercícios") + ".";
  $("btnVoltarEditor").classList.remove("hidden");

  const ident = bloco("Identificação");
  ident.appendChild(campoTexto({
    chave:"nome", rotulo:"Nome", valor:t.nome, placeholder:"A",
    dica:"É o que aparece no seletor de treino e no calendário.",
    aoDigitar:v => { t.nome = v; salvar(); $("editorTitulo").textContent = "Treino " + v; },
    aoSair:v => {
      /* Nome vazio deixaria um botão sem rótulo no seletor da tela inicial. */
      if(!v.trim()){
        t.nome = letraLivre();
        salvar();
        $("editorTitulo").textContent = "Treino " + t.nome;
      }
      return t.nome;
    }
  }));
  ident.appendChild(campoTexto({
    chave:"foco", rotulo:"Foco", valor:t.foco, placeholder:"Empurrar e quadríceps",
    aoDigitar:v => { t.foco = v; salvar(); },
    aoSair:v => { t.foco = v.trim(); salvar(); return t.foco; }
  }));
  ident.appendChild(campoTexto({
    chave:"cardio", rotulo:"Cardio", valor:t.cardio, multilinha:true,
    placeholder:"Em branco esconde o quadro de cardio na sessão.",
    aoDigitar:v => { t.cardio = v; salvar(); },
    aoSair:v => { t.cardio = v.trim(); salvar(); return t.cardio; }
  }));
  corpo.appendChild(ident);

  const exs = grupo("Exercícios");
  t.itens.forEach((item, i) => exs.appendChild(itemEditor(t, item, i)));
  if(!t.itens.length){
    const p = document.createElement("p");
    p.textContent = "Nenhum exercício neste treino.";
    exs.appendChild(p);
  }
  corpo.appendChild(exs);

  const add = document.createElement("button");
  add.type = "button";
  add.className = "btn";
  add.textContent = "Adicionar exercício";
  add.addEventListener("click", () => abrirSeletor({ treino:t, item:null, origem:add }));
  corpo.appendChild(add);

  const zona = document.createElement("div");
  const apagar = document.createElement("button");
  apagar.type = "button";
  apagar.className = "btn danger";
  /* Rótulo sem o nome do treino de propósito: o nome é editável logo acima e
     o botão ficaria desatualizado no meio da digitação. A confirmação nomeia. */
  apagar.textContent = "Apagar este treino";
  apagar.disabled = state.treinos.length <= 1;
  apagar.addEventListener("click", () => apagarTreino(t));
  const dica = document.createElement("div");
  dica.className = "legend";
  dica.textContent = apagar.disabled
    ? "Não dá para apagar o único treino cadastrado."
    : "As sessões já registradas com este treino continuam no histórico.";
  zona.appendChild(apagar);
  zona.appendChild(dica);
  corpo.appendChild(zona);
}

/* Item do treino. Fechado mostra ordem, nome e prescrição; aberto revela os
   campos e os botões. Só um fica aberto por vez: sete itens abertos de uma
   vez viram uma tela em que não se acha nada no celular. */
function itemEditor(t, item, i){
  const aberto = editorItemAberto === item.exId;
  const el = document.createElement("div");
  el.className = "item" + (aberto ? " aberto" : "");
  el.dataset.ex = item.exId;

  const cab = document.createElement("button");
  cab.type = "button";
  cab.className = "item-cab";
  cab.setAttribute("aria-expanded", String(aberto));
  cab.innerHTML =
    '<div class="item-ordem" aria-hidden="true"></div>' +
    '<div class="item-txt"><div class="item-nome"></div><div class="item-presc"></div></div>';
  cab.querySelector(".item-ordem").textContent = String(i + 1);
  cab.querySelector(".item-nome").textContent = nomeExercicio(item.exId);
  /* O resumo é atualizado no lugar a cada tecla, sem redesenhar o item. */
  const resumo = cab.querySelector(".item-presc");
  resumo.textContent = prescricao(item);
  cab.addEventListener("click", () => {
    editorItemAberto = aberto ? null : item.exId;
    renderEditor();
    focarNoItem(item.exId, ".item-cab");
  });
  el.appendChild(cab);
  if(!aberto) return el;

  const det = document.createElement("div");
  det.className = "item-det";

  const grade = document.createElement("div");
  grade.className = "grade2";
  grade.appendChild(campoTexto({
    chave:"series", rotulo:"Séries", valor:String(item.series), tipo:"number", modo:"numeric",
    aoDigitar:v => {
      const n = Number(v);
      if(n >= 1 && n <= 20){ item.series = Math.round(n); salvar(); resumo.textContent = prescricao(item); }
    },
    aoSair:() => String(item.series)
  }));
  grade.appendChild(campoTexto({
    chave:"descanso", rotulo:"Descanso (s)", valor:String(item.descanso), tipo:"number", modo:"numeric",
    aoDigitar:v => {
      const n = Number(v);
      if(n >= 0 && n <= 600){ item.descanso = Math.round(n); salvar(); resumo.textContent = prescricao(item); }
    },
    aoSair:() => String(item.descanso)
  }));
  det.appendChild(grade);

  det.appendChild(campoTexto({
    chave:"reps", rotulo:"Repetições", valor:item.reps, placeholder:"8 a 12",
    dica:"Texto livre: serve para 8 a 12, 10 por perna ou 30 a 45s.",
    aoDigitar:v => { item.reps = v; salvar(); resumo.textContent = prescricao(item); },
    aoSair:v => { item.reps = v.trim(); salvar(); resumo.textContent = prescricao(item); return item.reps; }
  }));
  det.appendChild(campoTexto({
    chave:"obs", rotulo:"Observação", valor:item.obs, multilinha:true,
    placeholder:"Aparece embaixo do nome do exercício, na sessão.",
    aoDigitar:v => { item.obs = v; salvar(); },
    aoSair:v => { item.obs = v.trim(); salvar(); return item.obs; }
  }));

  const linhaUm = document.createElement("div");
  linhaUm.className = "btn-row";
  linhaUm.appendChild(botao("Ficha", "item-ficha", false, b => abrirFicha(item.exId, item, b)));
  linhaUm.appendChild(botao("Trocar", "item-trocar", false, b => abrirSeletor({ treino:t, item:item, origem:b })));
  det.appendChild(linhaUm);

  const linhaDois = document.createElement("div");
  linhaDois.className = "btn-row";
  linhaDois.appendChild(botao("Subir", "item-sobe", i === 0, () => moverItem(t, i, -1)));
  linhaDois.appendChild(botao("Descer", "item-desce", i === t.itens.length - 1, () => moverItem(t, i, 1)));
  det.appendChild(linhaDois);

  det.appendChild(botao("Remover do treino", "item-remove", false, () => removerItem(t, item), true));

  el.appendChild(det);
  return el;
}

/* Devolve o foco a um elemento de dentro de um item depois do redesenho.
   Informa se conseguiu, porque o botão de origem pode ter ficado desabilitado
   no caminho. */
function focarNoItem(exId, seletor){
  const el = $("editorCorpo").querySelector('[data-ex="' + exId + '"] ' + seletor);
  if(!el || el.disabled) return false;
  el.focus();
  return true;
}

/* Reordenar não muda o conjunto de exercícios, então não mexe na mídia
   guardada e não marca editorMudou. */
function moverItem(t, i, passo){
  const destino = i + passo;
  if(destino < 0 || destino >= t.itens.length) return;
  const movido = t.itens[i];
  t.itens[i] = t.itens[destino];
  t.itens[destino] = movido;
  salvar();
  renderEditor();
  const botaoUsado = passo < 0 ? ".item-sobe" : ".item-desce";
  if(!focarNoItem(movido.exId, botaoUsado)) focarNoItem(movido.exId, ".item-cab");
}

function removerItem(t, item){
  const nome = nomeExercicio(item.exId);
  if(!confirm("Remover " + nome + " do treino " + t.nome +
              "? O que já foi registrado dele continua no histórico.")) return;
  t.itens = t.itens.filter(x => x !== item);
  if(editorItemAberto === item.exId) editorItemAberto = null;
  salvar();
  editorMudou = true;
  renderEditor();
}

/* As sessões do treino apagado não são removidas: o histórico é o único dado
   que não dá para recuperar. Elas continuam no calendário, onde o treino sem
   nome vira ponto de interrogação. */
function apagarTreino(t){
  if(state.treinos.length <= 1) return;
  const n = state.sessoes.filter(x => x.treinoId === t.id).length;
  const nota = !n ? "" : n === 1 ? " A sessão registrada com ele continua no histórico."
                        : " As " + n + " sessões registradas com ele continuam no histórico.";
  if(!confirm("Apagar o treino " + t.nome + "?" + nota)) return;
  state.treinos = state.treinos.filter(x => x.id !== t.id);
  const atual = sessaoAtual();
  if(atual && atual.treinoId === t.id) state.atual = null;
  salvar();
  editorMudou = true;
  irParaLista();
}

/* ==========================================================================
   10. CATÁLOGO. O SELETOR E A ABA
   Os 124 exercícios com busca e dois filtros, em dois lugares. O seletor é a
   camada aberta de dentro da aba Treinos, para trocar ou acrescentar um
   exercício. A aba Catálogo é a mesma lista em modo consulta, onde tocar na
   linha abre a ficha de execução e não escolhe nada.

   A busca e os filtros ficam fora do bloco que é redesenhado nos dois casos.
   No seletor isso é a faixa entre o topo fixo e o corpo rolável; na aba é um
   bloco grudado no topo da página. Sem isso o campo de busca perderia o foco
   a cada tecla digitada.

   Exercício que já está no treino aparece desabilitado. É aqui que o
   invariante de não repetir exId dentro de um treino é aplicado: duas
   ocorrências do mesmo exercício dividiriam uma única entrada de carga e
   repetições, porque o histórico é indexado por exercício.

   Trocar mantém a prescrição da posição, e não a leva junto com o exercício
   antigo. Séries, repetições, descanso e observação são do lugar no treino;
   quem segue o exercício é o histórico.
   ========================================================================== */
let seletorCtx = null;   /* { treino, item, origem }. item null é adicionar. */

function abrirSeletor(ctx){
  seletorCtx = ctx;
  $("seletorTitulo").textContent = ctx.item ? "Trocar exercício" : "Adicionar exercício";
  $("seletorSub").textContent = ctx.item
    ? "Substitui " + nomeExercicio(ctx.item.exId) + " no treino " + ctx.treino.nome +
      ". A prescrição da posição é mantida."
    : "Entra no fim do treino " + ctx.treino.nome + ".";
  $("buscaEx").value = "";
  montarFiltros($("filtroGrupo"), $("filtroEquip"));
  renderCatalogo();
  $("seletor").classList.remove("hidden");
  travarFundo();
  $("seletorCorpo").scrollTop = 0;
  $("btnFecharSeletor").focus();
}

function fecharSeletor(){
  if(!camadaAberta("seletor")) return;
  $("seletor").classList.add("hidden");
  soltarFundo();
  /* Esvaziar a lista solta as miniaturas carregadas. */
  $("seletorLista").innerHTML = "";
  const origem = seletorCtx ? seletorCtx.origem : null;
  seletorCtx = null;
  devolverFoco(origem);
}

/* Os filtros saem do próprio catálogo, e não de uma lista escrita aqui: se
   scripts/gerar-catalogo.py trouxer um grupo ou equipamento novo, ele aparece
   sem ninguém precisar lembrar de acrescentar. Recebe os dois select porque
   há dois pares deles, o do seletor e o da aba Catálogo. */
function montarFiltros(selGrupo, selEquip){
  const grupos = [];
  const equipamentos = [];
  Object.keys(catalogo).forEach(id => {
    const ex = catalogo[id];
    if(ex.grupo && grupos.indexOf(ex.grupo) === -1) grupos.push(ex.grupo);
    if(ex.equipamento && equipamentos.indexOf(ex.equipamento) === -1) equipamentos.push(ex.equipamento);
  });
  preencherSelect(selGrupo, "Grupo", grupos.sort(comparaTexto));
  preencherSelect(selEquip, "Equipamento", equipamentos.sort(comparaTexto));
}

function comparaTexto(a, b){
  return String(a).localeCompare(String(b), "pt-BR");
}

function preencherSelect(sel, rotuloVazio, valores){
  sel.innerHTML = "";
  const todos = document.createElement("option");
  todos.value = "";
  todos.textContent = rotuloVazio;
  sel.appendChild(todos);
  valores.forEach(v => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v;
    sel.appendChild(o);
  });
  sel.value = "";
}

/* Busca sem acento e sem caixa. Ninguém acerta o acento de "tríceps" no
   teclado do celular com a mão suada. */
function semAcento(v){
  return String(v == null ? "" : v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/* Filtro comum ao seletor e à aba Catálogo, já ordenado por nome. */
function filtrarCatalogo(busca, grupo, equipamento){
  const b = semAcento(busca);
  return Object.keys(catalogo).filter(id => {
    const ex = catalogo[id];
    if(grupo && ex.grupo !== grupo) return false;
    if(equipamento && ex.equipamento !== equipamento) return false;
    if(!b) return true;
    return semAcento([ex.nome, ex.grupo, ex.equipamento, ex.alvo].join(" ")).indexOf(b) !== -1;
  }).sort((a, b2) => comparaTexto(catalogo[a].nome, catalogo[b2].nome));
}

function renderCatalogo(){
  const lista = $("seletorLista");
  lista.innerHTML = "";
  if(!seletorCtx) return;

  /* O exercício que está sendo trocado não conta como ocupado: trocar por ele
     mesmo é inofensivo. */
  const ocupados = seletorCtx.treino.itens
    .filter(x => x !== seletorCtx.item)
    .map(x => x.exId);

  const achados = filtrarCatalogo($("buscaEx").value.trim(),
                                  $("filtroGrupo").value, $("filtroEquip").value);

  $("seletorContagem").textContent = achados.length
    ? achados.length + " de " + Object.keys(catalogo).length + " exercícios do catálogo."
    : "Nenhum exercício com esta busca.";

  achados.forEach(id => lista.appendChild(linhaCatalogo(id, ocupados.indexOf(id) !== -1, false)));
}

/* ---- Aba Catálogo ----
   O mesmo catálogo em modo consulta, para olhar um exercício sem estar
   editando treino nenhum. Não há o que escolher, então a linha inteira abre a
   ficha e o botão da direita sairia sobrando. */
function renderAbaCatalogo(){
  const lista = $("catLista");
  lista.innerHTML = "";
  const achados = filtrarCatalogo($("buscaCat").value.trim(),
                                  $("filtroGrupoCat").value, $("filtroEquipCat").value);

  $("catContagem").textContent = achados.length
    ? achados.length + " de " + Object.keys(catalogo).length + " exercícios. Toque para ver a ficha."
    : "Nenhum exercício com esta busca.";

  achados.forEach(id => lista.appendChild(linhaCatalogo(id, false, true)));
}

/* Em quais treinos o exercício já está. Na aba Catálogo é o que separa o que
   já é rotina do que é candidato a entrar. */
function treinosComExercicio(exId){
  return state.treinos.filter(t => t.itens.some(i => i.exId === exId)).map(t => t.nome);
}

/* Uma linha do catálogo. No seletor a área grande escolhe o exercício e o
   botão da direita abre a ficha, que são dois alvos de toque separados. Em
   consulta a linha inteira é um alvo só e abre a ficha. */
function linhaCatalogo(exId, jaNoTreino, consulta){
  const ex = catalogo[exId];
  const linha = document.createElement("div");
  linha.className = "cat-linha";

  const escolher = document.createElement("button");
  escolher.type = "button";
  escolher.className = "cat-escolher";
  escolher.disabled = !consulta && jaNoTreino;
  escolher.innerHTML =
    '<div class="cat-thumb"></div>' +
    '<div class="cat-txt"><div class="cat-nome"></div><div class="cat-sub"></div></div>';
  escolher.querySelector(".cat-nome").textContent = ex.nome;

  const onde = consulta ? treinosComExercicio(exId) : [];
  escolher.querySelector(".cat-sub").textContent =
    [ex.grupo, ex.equipamento].filter(x => x).join(". ") +
    (jaNoTreino && !consulta ? ". Já está neste treino." : ".") +
    (onde.length ? " No treino " + onde.join(", ") + "." : "");

  escolher.addEventListener("click", () => {
    if(consulta) abrirFicha(exId, null, escolher);
    else escolherExercicio(exId);
  });

  if(ex.thumb){
    /* Carregamento preguiçoso porque são 124 miniaturas. Fora do cache e sem
       internet a imagem some e sobra o quadrado, melhor que ícone de arquivo
       quebrado. Quem abre o seletor com internet acaba guardando as
       miniaturas que viu, porque o service worker grava tudo que passa por
       midia/. */
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = "";
    img.onerror = () => { img.remove(); };
    img.src = ex.thumb;
    escolher.querySelector(".cat-thumb").appendChild(img);
  }

  linha.appendChild(escolher);

  if(!consulta){
    const ficha = document.createElement("button");
    ficha.type = "button";
    ficha.className = "cat-ficha";
    ficha.textContent = "Ficha";
    ficha.setAttribute("aria-label", "Ficha de execução: " + ex.nome);
    /* A ficha aceita ser aberta sem prescrição de treino, com item nulo. */
    ficha.addEventListener("click", () => abrirFicha(exId, null, ficha));
    linha.appendChild(ficha);
  }

  return linha;
}

function escolherExercicio(exId){
  const ctx = seletorCtx;
  if(!ctx) return;
  /* O botão do exercício repetido já vem desabilitado. Esta é a segunda
     tranca do invariante, porque quebrá-lo estraga o histórico em silêncio. */
  if(ctx.treino.itens.some(x => x !== ctx.item && x.exId === exId)){
    $("seletorSub").textContent = "Este exercício já está no treino " + ctx.treino.nome + ".";
    return;
  }
  if(ctx.item){
    ctx.item.exId = exId;
  }else{
    ctx.treino.itens.push({ exId:exId, series:3, reps:"8 a 12", descanso:90, obs:"" });
  }
  salvar();
  editorMudou = true;
  editorItemAberto = exId;
  fecharSeletor();
  renderEditor();
  focarNoItem(exId, ".item-cab");
}

/* ==========================================================================
   11. CRONÔMETRO DE DESCANSO
   Uma barra no rodapé com o tempo que falta, o exercício, +30s e Parar.
   Existe porque descanso medido é o que separa três séries de uma sequência
   apressada, e contar no relógio do celular tira o app da tela.

   Começa por toque, nunca sozinho, em dois lugares. No botão Descansar do
   exercício aberto, que é o uso normal, uma vez por série. E ao marcar o
   exercício como feito, que é o fim da última série, menos quando não sobrou
   nenhum exercício por fazer: ali a sessão acabou e um cronômetro correndo é
   só barulho.

   O tempo é contado por instante de término e não por soma de ticks. O
   navegador estrangula temporizador de aba escondida, então tick perdido não
   pode virar atraso: sair do app e voltar mostra o tempo certo.

   Três avisos no fim, do mais confiável para o menos. Vibração e bipe, que
   dependem de a página estar viva, e é para isso que serve o Wake Lock, que
   segura a tela ligada durante o descanso. E notificação, para quando o app
   estiver em segundo plano, que é justamente o caso em que o navegador pode
   ter congelado a contagem e atrasado o aviso. Nenhum dos três é garantido, e
   nenhum é necessário: o número na tela é o cronômetro, o resto é aviso.

   O estado não é persistido de propósito. Descanso é coisa de noventa
   segundos; recarregar a página no meio cancela, e isso é melhor do que
   ressuscitar no localStorage um descanso vencido ontem.
   ========================================================================== */
let cron = null;          /* { exId, nome, duracao, fim, avisou } ou null */
let cronTicker = null;
let wakeLock = null;
let audioCtx = null;

/* Depois de terminado, a barra continua contando para cima por este tempo,
   que é a informação de quanto o descanso já passou do previsto, e some
   sozinha em seguida para não ficar de enfeite no rodapé. */
const CRON_SOBRA = 120;

function iniciarDescanso(segundos, exId){
  if(!segundos) return;
  cron = {
    exId: exId,
    nome: nomeExercicio(exId),
    duracao: segundos,
    fim: Date.now() + segundos * 1000,
    avisou: false
  };
  /* Aqui é dentro do toque que iniciou o descanso, que é o único momento em
     que o navegador deixa criar o contexto de áudio. */
  destravarAudio();
  pedirWakeLock();
  $("cron").classList.remove("hidden", "fim");
  document.body.classList.add("com-cron");
  desenharCron();
  if(!cronTicker) cronTicker = setInterval(desenharCron, 200);
}

function pararDescanso(){
  cron = null;
  if(cronTicker){ clearInterval(cronTicker); cronTicker = null; }
  soltarWakeLock();
  $("cron").classList.add("hidden");
  $("cron").classList.remove("fim");
  document.body.classList.remove("com-cron");
}

/* +30s durante o descanso estende o que falta. Depois do fim, recomeça com
   30 segundos a partir de agora, que é o uso real: o descanso acabou e ainda
   não dá para levantar. */
function esticarDescanso(segundos){
  if(!cron) return;
  const base = Math.max(Date.now(), cron.fim);
  cron.fim = base + segundos * 1000;
  if(cron.avisou){
    cron.avisou = false;
    cron.duracao = segundos;
    $("cron").classList.remove("fim");
    pedirWakeLock();
  }else{
    cron.duracao += segundos;
  }
  desenharCron();
}

function mmss(seg){
  const m = Math.floor(seg / 60);
  const r = seg % 60;
  return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
}

function desenharCron(){
  if(!cron) return;
  const restante = Math.ceil((cron.fim - Date.now()) / 1000);

  if(restante > 0){
    $("cronTempo").textContent = mmss(restante);
    $("cronEx").textContent = "Descanso, " + cron.nome;
    $("cronFill").style.width = Math.min(100, (restante / cron.duracao) * 100) + "%";
    return;
  }

  if(!cron.avisou){
    cron.avisou = true;
    avisarFimDescanso();
  }
  const passou = -restante;
  if(passou >= CRON_SOBRA){ pararDescanso(); return; }
  $("cron").classList.add("fim");
  $("cronTempo").textContent = "+" + mmss(passou);
  $("cronEx").textContent = "Descanso terminado, " + cron.nome;
  $("cronFill").style.width = "100%";
}

function avisarFimDescanso(){
  /* A tela não precisa mais ficar acesa à força. */
  soltarWakeLock();
  try{ if(navigator.vibrate) navigator.vibrate([200,120,200]); }catch(e){}
  tocarBipe();
  notificarFim();
}

/* ---- Aviso sonoro ----
   Dois osciladores, e não um arquivo de som: não há CDN em tempo de execução,
   e um MP3 no cache do app custa mais do que estas linhas. */
function destravarAudio(){
  try{
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    if(!audioCtx) audioCtx = new AC();
    if(audioCtx.state === "suspended") audioCtx.resume();
  }catch(e){
    audioCtx = null;
  }
}

function tocarBipe(){
  if(!audioCtx) return;
  try{
    const t0 = audioCtx.currentTime;
    [[0, 880], [0.18, 1175]].forEach(par => {
      const osc = audioCtx.createOscillator();
      const vol = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = par[1];
      /* Rampa exponencial não aceita zero, daí o valor mínimo. Sem rampa o
         corte seco do oscilador estala. */
      vol.gain.setValueAtTime(0.0001, t0 + par[0]);
      vol.gain.exponentialRampToValueAtTime(0.35, t0 + par[0] + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, t0 + par[0] + 0.16);
      osc.connect(vol);
      vol.connect(audioCtx.destination);
      osc.start(t0 + par[0]);
      osc.stop(t0 + par[0] + 0.18);
    });
  }catch(e){
    /* Celular no silencioso, contexto bloqueado, aparelho sem áudio. A
       vibração e o número na tela continuam valendo. */
  }
}

/* ---- Wake Lock ----
   Segura a tela ligada enquanto o descanso corre. É o que mantém a página
   viva para o bipe tocar na hora, além de evitar destravar o celular a cada
   série. O navegador solta sozinho quando a aba deixa de estar visível, por
   isso o pedido é refeito ao voltar. */
async function pedirWakeLock(){
  if(!("wakeLock" in navigator) || wakeLock || document.hidden) return;
  try{
    const trava = await navigator.wakeLock.request("screen");
    /* O descanso pode ter sido parado, ou outro pedido atendido, enquanto este
       esperava. Guardar a trava assim deixaria a tela acesa sem ninguém para
       soltá-la. */
    if(wakeLock || !cron || cron.avisou){ trava.release(); return; }
    wakeLock = trava;
    trava.addEventListener("release", () => { if(wakeLock === trava) wakeLock = null; });
  }catch(e){
    /* Bateria fraca ou aparelho sem suporte. O descanso corre do mesmo jeito. */
  }
}

function soltarWakeLock(){
  if(!wakeLock) return;
  try{ wakeLock.release(); }catch(e){}
  wakeLock = null;
}

document.addEventListener("visibilitychange", () => {
  if(document.hidden || !cron) return;
  /* Voltou para o app. O tempo sai do instante de término, então o número já
     está certo; o que precisa ser refeito é o Wake Lock. */
  desenharCron();
  if(cron && !cron.avisou) pedirWakeLock();
});

/* ---- Aviso em segundo plano ----
   Só quando a tela não está à vista: com o app aberto o bipe já avisou. No
   Android o construtor Notification não funciona em página com service
   worker, quem mostra é o registro. */
function notificarFim(){
  if(!("Notification" in window) || Notification.permission !== "granted") return;
  if(!document.hidden || !registroSW) return;
  try{
    registroSW.showNotification("Descanso terminado", {
      body: cron ? cron.nome : "",
      tag: "descanso",
      renotify: true,
      icon: "icones/icon-192.png",
      badge: "icones/icon-192.png",
      vibrate: [200,120,200]
    });
  }catch(e){}
}

/* O botão e o texto de estado moram no cartão App, junto com os do uso
   offline, porque é lá que ficam as permissões do aparelho. */
function renderStatusAvisos(){
  const el = $("statusAvisos");
  const btn = $("btnAvisos");
  if(!("Notification" in window)){
    el.textContent = "Este navegador não mostra aviso de fim de descanso em segundo plano.";
    btn.classList.add("hidden");
    return;
  }
  if(Notification.permission === "granted"){
    el.textContent = "Aviso de fim de descanso ligado, para o app em segundo plano.";
    btn.classList.add("hidden");
    return;
  }
  if(Notification.permission === "denied"){
    el.textContent = "Aviso em segundo plano bloqueado nas permissões do navegador. Com o app na tela, o descanso continua avisando por som e vibração.";
    btn.classList.add("hidden");
    return;
  }
  el.textContent = "Com o app na tela, o descanso avisa por som e vibração. Em segundo plano, é preciso permitir o aviso.";
  btn.classList.remove("hidden");
}

$("btnAvisos").addEventListener("click", async () => {
  try{
    await Notification.requestPermission();
  }catch(e){
    /* Navegador antigo, que devolve por callback em vez de promessa. */
  }
  renderStatusAvisos();
  aviso("app", Notification.permission === "granted" ? "Aviso ligado." : "Aviso não autorizado.");
  if(Notification.permission === "granted") protegerDados();
});

$("btnCronMais").addEventListener("click", () => esticarDescanso(30));
$("btnCronParar").addEventListener("click", pararDescanso);

/* ==========================================================================
   12. AVISO DE BACKUP VENCIDO
   O histórico mora só no localStorage deste aparelho. Desinstalar o app,
   limpar os dados do site ou trocar de celular apaga tudo, e o único backup
   que existe é o JSON exportado à mão. Quem exporta à mão esquece, e este
   módulo é o lembrete.

   O gatilho é sessão, não tempo. Um mês sem exportar não perde nada se também
   foi um mês sem treinar, então "faz N dias" avisaria justamente quem não tem
   o que perder e calaria em cima de uma semana cheia. LIMITE_BACKUP é o número
   de sessões registradas desde a última exportação que faz o aviso aparecer:
   três, que com a meta de três treinos por semana é uma semana de registro em
   risco.

   O registro do backup fica em chave própria do localStorage e não dentro de
   treino_v2, por duas razões. É fato deste aparelho e não do treino, então não
   tem por que viajar dentro do arquivo exportado. E, se viajasse, o arquivo
   exportado carregaria a data do backup anterior a ele mesmo, que não serve
   para nada e ainda faria a importação em outro aparelho herdar uma data de
   backup que não é dele.

   O app não tem como saber onde o arquivo foi parar. Copiar, baixar e enviar
   registram o backup do mesmo jeito, e importar também, porque nesse caso o
   arquivo existe em algum lugar por definição. O que fica registrado é a
   exportação, e a legenda do cartão Dados diz isso com todas as letras.
   ========================================================================== */
const LIMITE_BACKUP = 3;

/* { em: instante da última exportação em ms, adiadoAte: dia em que o usuário
     tocou em Depois }. Fora de "state" de propósito, ver acima. */
let backup = { em:0, adiadoAte:"" };

function carregarBackup(){
  let bruto = null;
  try{ bruto = localStorage.getItem(CHAVE_BACKUP); }catch(e){}
  if(!bruto) return;
  try{
    const d = JSON.parse(bruto);
    if(d && typeof d === "object"){
      backup.em = Number(d.em) || 0;
      backup.adiadoAte = typeof d.adiadoAte === "string" ? d.adiadoAte : "";
    }
  }catch(e){
    /* Ilegível é o mesmo que não existir: o app volta a avisar, que é o lado
       seguro do erro. */
  }
}

function salvarBackup(){
  try{ localStorage.setItem(CHAVE_BACKUP, JSON.stringify(backup)); }catch(e){}
}

/* O instante em que a sessão passou a ser uma coisa que vale um backup: a
   criação ou, se for depois, a conclusão. A conclusão entra porque a sessão
   começa vazia de manhã e só tem registro no fim: exportar no meio dela e
   concluir depois não pode contar como já guardado.

   Sem os dois, o que sobra é a data escrita na sessão, que é o caso do
   histórico migrado da versão 1 e do importado de arquivo antigo. */
function instanteDaSessao(s){
  const criada = Number(s.criadaEm) || 0;
  const concluida = s.concluidaEm ? Date.parse(s.concluidaEm) : 0;
  const t = Math.max(criada, concluida || 0);
  return t || deISO(s.data).getTime();
}

/* Sem backup nenhum, backup.em é zero e o histórico inteiro conta.

   Sessão vazia fica de fora: tocar num treino do seletor já cria uma, e ela é
   descartada sozinha na próxima troca. Contar isso como registro em risco
   faria o aviso aparecer por causa de três toques no seletor. */
function sessoesDesdeBackup(){
  return state.sessoes.filter(s => !sessaoVazia(s) && instanteDaSessao(s) > backup.em).length;
}

function registrarBackup(){
  backup.em = Date.now();
  backup.adiadoAte = "";
  salvarBackup();
  renderBackup();
}

/* Depois esconde a faixa até o dia seguinte, e não para sempre: o aviso existe
   para voltar. */
function adiarAvisoBackup(){
  backup.adiadoAte = hojeISO();
  salvarBackup();
  renderBackup();
}

function plural(n, um, varios){
  return n + " " + (n === 1 ? um : varios);
}

function sessoesTexto(n){
  return plural(n, "sessão", "sessões");
}

/* Duas saídas para a mesma conta: a linha permanente no cartão Dados, que
   informa mesmo quando está tudo em dia, e a faixa no topo, que só aparece
   passado o limite. */
function renderBackup(){
  const n = sessoesDesdeBackup();
  $("statusBackup").textContent = textoStatusBackup(n);
  const mostrar = n >= LIMITE_BACKUP && backup.adiadoAte !== hojeISO();
  $("secaoBackup").classList.toggle("hidden", !mostrar);
  if(!mostrar) return;
  $("backupTitulo").textContent = sessoesTexto(n) + " sem backup";
  $("backupTexto").textContent = textoAvisoBackup();
}

function dataDoBackup(){
  return dataCurta(isoDe(new Date(backup.em)));
}

function textoStatusBackup(n){
  if(!backup.em){
    return "Nenhum backup neste aparelho, e " +
           (n ? sessoesTexto(n) + " no histórico." : "nenhuma sessão no histórico.");
  }
  return "Último backup em " + dataDoBackup() + ", e " +
         (n ? sessoesTexto(n) + " desde então." : "nada registrado desde então.");
}

/* Curto porque a faixa aparece nas cinco abas. */
function textoAvisoBackup(){
  return (backup.em ? "O último foi em " + dataDoBackup() + ". O que veio depois" : "O histórico") +
         " só existe neste aparelho.";
}

/* ---- Enviar o arquivo para outro aparelho ----
   Não é sincronização, e a etapa 10 decidiu que sincronização de verdade não
   entra: ver a seção 4 do CLAUDE.md. É a folha de compartilhamento do sistema
   levando o mesmo JSON de sempre para o Drive, para o e-mail ou direto para o
   outro celular, onde ele entra por Importar JSON. Sem servidor, sem conta,
   sem biblioteca. */
function arquivoDeBackup(){
  return new File([JSON.stringify(state, null, 2)],
                  "treino_" + hojeISO() + ".json",
                  { type:"application/json" });
}

/* Perguntado uma vez, na inicialização. O navegador não passa a compartilhar
   arquivo no meio da sessão, e montar o JSON inteiro a cada render para
   perguntar de novo seria trabalho jogado fora. */
function podeEnviarArquivo(){
  try{
    if(!navigator.share || !navigator.canShare) return false;
    return navigator.canShare({ files:[arquivoDeBackup()] });
  }catch(e){
    /* Construtor File ausente, ou canShare recusando o tipo. */
    return false;
  }
}

/* ==========================================================================
   13. EVENTOS
   Os botões do seletor de treino não estão aqui: são criados em renderPicker(),
   com o handler ligado na criação.
   ========================================================================== */
/* ---- Abas ----
   Um handler por botão, lendo o data-aba do próprio botão. Os cinco existem
   no HTML: ao contrário do seletor de treino, a lista de abas não muda. */
document.querySelectorAll(".aba").forEach(b => {
  b.addEventListener("click", () => irParaAba(b.dataset.aba));
});

/* ---- Camadas sobrepostas ----
   A ordem é da mais alta para a mais baixa, a mesma do z-index em styles.css,
   porque o Escape fecha só a de cima. */
const CAMADAS = [
  ["ficha", fecharFicha],
  ["seletor", fecharSeletor]
];

document.addEventListener("keydown", ev => {
  if(ev.key !== "Escape") return;
  const camada = CAMADAS.find(c => camadaAberta(c[0]));
  if(camada) camada[1]();
});

$("btnFecharFicha").addEventListener("click", fecharFicha);
$("fichaFundo").addEventListener("click", fecharFicha);

$("btnVoltarEditor").addEventListener("click", irParaLista);

/* ---- Calendário ----
   Só o calendário é redesenhado: trocar o mês exibido não mexe em estado
   nenhum, e os limites da navegação são recalculados dentro dele. */
$("calAnterior").addEventListener("click", () => mudarMes(-1));
$("calProximo").addEventListener("click", () => mudarMes(1));

$("btnFecharSeletor").addEventListener("click", fecharSeletor);
$("seletorFundo").addEventListener("click", fecharSeletor);
/* A busca e os filtros ficam fora do bloco que é redesenhado, tanto no
   seletor quanto na aba Catálogo, então redesenhar a lista de resultados
   aqui não tira o foco do campo que está sendo digitado. */
$("buscaEx").addEventListener("input", renderCatalogo);
$("filtroGrupo").addEventListener("change", renderCatalogo);
$("filtroEquip").addEventListener("change", renderCatalogo);
$("buscaCat").addEventListener("input", renderAbaCatalogo);
$("filtroGrupoCat").addEventListener("change", renderAbaCatalogo);
$("filtroEquipCat").addEventListener("change", renderAbaCatalogo);

$("dataSessao").addEventListener("change", ev => {
  const s = sessaoAtual();
  if(!s || !ev.target.value) return;
  s.data = ev.target.value;
  salvar();
  renderSemana();
  renderCalendario();
  atualizarBotaoConcluir();
});

$("pesoCorporal").addEventListener("input", ev => {
  const s = sessaoAtual();
  if(!s) return;
  s.peso = ev.target.value.trim();
  salvar();
});

$("btnConcluir").addEventListener("click", () => {
  const s = sessaoAtual();
  if(!s) return;
  if(s.concluida){
    if(!confirm("Desfazer a conclusão desta sessão?")) return;
    s.concluida = false;
    s.concluidaEm = null;
    s.planejado = null;
  }else{
    concluirSessao(s);
  }
  salvar();
  /* A partir daqui há registro que vale proteger. */
  protegerDados();
  renderSemana();
  renderCalendario();
  atualizarBotaoConcluir();
  /* Concluir é o instante que faz a sessão contar para o aviso de backup. */
  renderBackup();
});

/* ---- Sessão de outro dia sem concluir ---- */
$("btnPendenteConcluir").addEventListener("click", () => {
  const s = sessaoPendente();
  if(!s) return;
  concluirSessao(s);
  salvar();
  renderTudo();
  protegerDados();
});
$("btnPendenteAbrir").addEventListener("click", () => {
  const s = sessaoPendente();
  if(!s) return;
  reaberta = { id:s.id, em:Date.now() };
  state.atual = s.id;
  exAberto = null;
  aberturaAutomatica = true;
  salvar();
  renderTudo();
});

/* O app instalado fica dias na memória do Android sem recarregar. Ao voltar
   para a tela é preciso conferir se o dia mudou, e não só na abertura. */
let diaNaTela = hojeISO();
document.addEventListener("visibilitychange", () => {
  if(document.hidden) return;
  const soltou = soltarSessaoAntiga();
  if(!soltou && diaNaTela === hojeISO()) return;
  diaNaTela = hojeISO();
  renderTudo();
});

/* ---- Exportação ---- */
/* Abre sem alternar, que é o que o botão da faixa de aviso precisa: tocar nele
   com o painel já aberto não pode fechá-lo. */
function abrirPainelExport(){
  $("painelImport").classList.add("hidden");
  $("painelExport").classList.remove("hidden");
  $("txtExport").value = JSON.stringify(state, null, 2);
  aviso("dados", "");
}

$("btnExport").addEventListener("click", () => {
  if($("painelExport").classList.contains("hidden")) abrirPainelExport();
  else $("painelExport").classList.add("hidden");
});

$("btnCopiar").addEventListener("click", async () => {
  const ta = $("txtExport");
  try{
    await navigator.clipboard.writeText(ta.value);
    registrarBackup();
    aviso("dados", "JSON copiado. Backup registrado.");
  }catch(e){
    /* Clipboard API pode estar indisponível dependendo do contexto. */
    ta.focus(); ta.select();
    aviso("dados", "Copie manualmente o texto selecionado.");
  }
});

$("btnBaixar").addEventListener("click", () => {
  try{
    const blob = new Blob([JSON.stringify(state, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "treino_" + hojeISO() + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    registrarBackup();
    aviso("dados", "Download iniciado. Backup registrado.");
  }catch(e){
    aviso("dados", "Download bloqueado. Use o botão Copiar.");
  }
});

/* O botão só existe onde o navegador compartilha arquivo, então quem chega
   aqui já passou por podeEnviarArquivo(). Fechar a folha de compartilhamento
   sem escolher destino não é erro e não vira mensagem. */
$("btnEnviar").addEventListener("click", async () => {
  try{
    await navigator.share({ files:[arquivoDeBackup()], title:"Backup do Malhado" });
    registrarBackup();
    aviso("dados", "Backup enviado.");
  }catch(e){
    if(e && e.name === "AbortError") return;
    aviso("dados", "Não foi possível enviar. Use Baixar arquivo.");
  }
});

/* ---- Importação ---- */
$("btnImport").addEventListener("click", () => {
  $("painelExport").classList.add("hidden");
  $("painelImport").classList.toggle("hidden");
  aviso("dados", "");
});

/* Aceita tanto um JSON da versão 2 quanto um da versão 1, que é convertido na
   entrada pela mesma tabela usada na migração local. */
function aplicarImportacao(texto){
  let dados;
  try{
    dados = JSON.parse(texto);
  }catch(e){
    aviso("dados", "JSON inválido.");
    return;
  }
  if(!dados || !Array.isArray(dados.sessoes)){
    aviso("dados", "Estrutura não reconhecida. Esperado um objeto com a lista sessoes.");
    return;
  }
  const ehV1 = !Array.isArray(dados.treinos) &&
               dados.sessoes.some(s => s && s.treino && !s.treinoId);
  if(ehV1 && !padrao){
    aviso("dados", "É um arquivo da versão 1 e os treinos padrão não carregaram. Tente de novo com internet.");
    return;
  }
  if(!confirm("Importar substitui todos os dados atuais. Continuar?")) return;
  state = ehV1 ? migrarV1(dados) : normalizar(dados);
  const recusadas = sessoesDescartadas;
  /* O usuário acabou de mandar substituir tudo. */
  gravacaoBloqueada = false;
  soltarSessaoAntiga();
  salvar();
  /* O arquivo importado existe em algum lugar por definição, então o histórico
     deste aparelho acabou de ficar guardado fora dele. */
  registrarBackup();
  renderTudo();
  $("painelImport").classList.add("hidden");
  aviso("dados", "Importado: " + sessoesTexto(state.sessoes.length) +
                 (ehV1 ? ", convertidas da versão 1." : ".") +
                 (recusadas ? " " + recusadas + " com data inválida " + (recusadas === 1 ? "ficou" : "ficaram") + " de fora." : ""));
}

$("btnImportColado").addEventListener("click", () => aplicarImportacao($("txtImport").value));
$("btnImportArquivo").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", ev => {
  const f = ev.target.files && ev.target.files[0];
  if(!f) return;
  const r = new FileReader();
  r.onload = () => aplicarImportacao(String(r.result));
  r.onerror = () => aviso("dados", "Falha ao ler o arquivo.");
  r.readAsText(f);
  ev.target.value = "";
});

/* ---- Faixa de aviso de backup ---- */
/* O cartao Dados mudou de lugar na etapa 11: esta na aba App, e nao mais no
   fim da mesma rolagem. O botao troca de aba antes de abrir o painel. */
$("btnBackupAgora").addEventListener("click", () => {
  irParaAba("app");
  abrirPainelExport();
  const parado = matchMedia("(prefers-reduced-motion:reduce)").matches;
  $("secaoDados").scrollIntoView({ behavior: parado ? "auto" : "smooth", block:"start" });
});
$("btnBackupDepois").addEventListener("click", adiarAvisoBackup);

/* ---- Reset e apagar ---- */
$("btnResetSemana").addEventListener("click", () => {
  const ini = inicioSemana(new Date());
  const fim = somaDias(ini, 7);
  const alvo = state.sessoes.filter(s => { const d = deISO(s.data); return d >= ini && d < fim; });
  if(alvo.length === 0){ aviso("dados", "Não há sessões nesta semana."); return; }
  if(!confirm("Apagar " + sessoesTexto(alvo.length) + " da semana atual? Esta ação não pode ser desfeita.")) return;
  const ids = alvo.map(s => s.id);
  state.sessoes = state.sessoes.filter(s => ids.indexOf(s.id) === -1);
  if(ids.indexOf(state.atual) !== -1) state.atual = null;
  salvar();
  renderTudo();
  aviso("dados", "Semana atual apagada.");
});

/* Apaga o histórico e os treinos personalizados, voltando aos treinos de
   fábrica. O backup treino_v1 não é tocado. */
$("btnApagar").addEventListener("click", () => {
  if(!confirm("Apagar todo o histórico deste aparelho? Esta ação não pode ser desfeita.")) return;
  if(!confirm("Confirmação final. Exportou o JSON antes?")) return;
  state = normalizar(null);
  gravacaoBloqueada = false;
  try{
    Object.keys(localStorage).filter(k => k.indexOf(CHAVE_ILEGIVEL) === 0)
      .forEach(k => localStorage.removeItem(k));
  }catch(e){}
  $("txtImport").value = "";
  salvar();
  renderTudo();
  aviso("dados", "Todos os dados foram apagados. Os treinos voltaram ao padrão.");
});

/* ==========================================================================
   14. INSTALAÇÃO E FUNCIONAMENTO OFFLINE
   O service worker guarda o app inteiro em cache no primeiro acesso. Depois
   disso o app abre do cache, com ou sem rede. Ao publicar uma versão nova, o
   service worker baixa todos os arquivos dela em segundo plano, e ela entra
   inteira pelo botão Atualizar agora ou depois de fechar o app. Nada disso funciona em file://, apenas em HTTPS ou localhost.
   ========================================================================== */
let promptInstalacao = null;
let registroSW = null;

let precarregando = false;

/* Tudo que a ficha de um exercício precisa sem internet: a miniatura e os
   arquivos da animação. */
function arquivosDe(ex){
  const lista = (ex.anim && ex.anim.arquivos) || [];
  return ex.thumb ? [ex.thumb].concat(lista) : lista;
}

/* Exercícios dos treinos salvos que têm mídia, sem repetir os que aparecem em
   mais de um treino. É este o conjunto que vale a pena guardar offline: o
   usuário só executa o que está nos treinos. */
function exerciciosComMidia(){
  const ids = [];
  state.treinos.forEach(t => t.itens.forEach(item => {
    if(ids.indexOf(item.exId) === -1) ids.push(item.exId);
  }));
  return ids.map(exercicio).filter(ex => ex && arquivosDe(ex).length);
}

/* Devolve { arquivos, exercicios } com o que ainda não está no cache, ou null
   se este navegador não expõe a Cache API, caso em que não dá para saber nem
   para pré-carregar. Os arquivos vêm sem repetição: o corpo, a pele e os
   aparelhos são divididos por muitos exercícios.

   Procura em qualquer cache de mídia deste app, em vez de num nome fixo
   combinado com sw.js. Nome fixo quebra na troca de versão do service worker:
   enquanto o worker antigo ainda controla a página, é ele que grava, e pode
   gravar com outro nome. O app diria que não tem nada guardado e baixaria os
   arquivos de novo. O começo do nome importa porque o domínio é dividido com
   outros sites, que têm os caches deles. Quem grava é sempre o service worker,
   a página só lê. */
async function midiaFaltando(exs){
  if(!("caches" in window)) return null;
  try{
    const nomes = (await caches.keys())
      .filter(n => n.indexOf("malhado-") === 0 && n.indexOf("midia") !== -1);
    const guardados = new Set();
    for(const nome of nomes){
      const cache = await caches.open(nome);
      (await cache.keys()).forEach(req => guardados.add(req.url));
    }
    const falta = a => !guardados.has(new URL(a, document.baseURI).href);
    return {
      arquivos: Array.from(new Set(exs.flatMap(arquivosDe))).filter(falta),
      exercicios: exs.filter(ex => arquivosDe(ex).some(falta))
    };
  }catch(e){
    return null;
  }
}

async function renderStatusMidia(){
  const el = $("statusMidia");
  const btn = $("btnBaixarMidia");
  const exs = exerciciosComMidia();
  if(!exs.length){ el.textContent = ""; btn.classList.add("hidden"); return; }
  const faltam = await midiaFaltando(exs);
  /* O pré-carregamento pode ter começado enquanto o cache era lido, e aí quem
     escreve nesta linha é ele. */
  if(precarregando) return;
  if(faltam === null){
    el.textContent = "Este navegador não guarda as animações para uso offline.";
    btn.classList.add("hidden");
    return;
  }
  el.textContent = "Animações dos treinos guardadas: " +
                   (exs.length - faltam.exercicios.length) + " de " + exs.length + " exercícios.";
  btn.classList.toggle("hidden", faltam.arquivos.length === 0);
}

/* Baixa um arquivo de cada vez, e não todos de uma vez, para não disputar
   banda com o resto do app. A gravação é do service worker: a página só pede o
   arquivo e ele intercepta. Sem service worker no controle, o pedido iria para
   a rede sem ser guardado, então nem tenta. */
async function precarregarMidia(){
  if(precarregando) return;
  const el = $("statusMidia");
  if(!("serviceWorker" in navigator) || !navigator.serviceWorker.controller){
    el.textContent = "As animações serão guardadas na próxima abertura do app.";
    return;
  }
  if(!navigator.onLine){
    await renderStatusMidia();
    return;
  }
  precarregando = true;
  const faltam = await midiaFaltando(exerciciosComMidia());
  const arquivos = faltam ? faltam.arquivos : [];
  if(arquivos.length) $("btnBaixarMidia").classList.add("hidden");
  for(let n = 0; n < arquivos.length; n++){
    el.textContent = "Guardando animações: " + n + " de " + arquivos.length + " arquivos.";
    try{
      /* Ler até o fim, senão o próximo começa com este ainda baixando. */
      await (await fetch(arquivos[n])).arrayBuffer();
    }catch(e){
      /* Perdeu a conexão no meio. O que já baixou continua guardado. */
      break;
    }
  }
  precarregando = false;
  await renderStatusMidia();
}

$("btnBaixarMidia").addEventListener("click", precarregarMidia);

/* ---- Armazenamento protegido ----
   Sem este pedido o navegador pode apagar o histórico sozinho quando o aparelho
   fica sem espaço. O Chrome decide sem perguntar, pelo uso, pela instalação e
   pela permissão de aviso, e uma recusa pode ser refeita mais tarde. */
async function protegerDados(){
  try{
    if(navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())){
      await navigator.storage.persist();
    }
  }catch(e){}
  await renderProtecao();
}

async function renderProtecao(){
  let protegido = null;
  try{ protegido = await navigator.storage.persisted(); }catch(e){}
  $("statusProtecao").textContent =
    protegido === null ? "Este navegador não informa se protege os dados. O backup é a garantia." :
    protegido ? "Dados protegidos contra a limpeza automática do navegador." :
    "O navegador ainda pode apagar os dados se faltar espaço no aparelho. Instalar o app ajuda, e o backup é a garantia.";
}

function statusApp(){
  const el = $("statusOffline");
  const instalado = window.matchMedia("(display-mode: standalone)").matches;
  if(!("serviceWorker" in navigator)){
    el.textContent = "Este navegador não guarda o app para uso offline.";
    return;
  }
  if(navigator.serviceWorker.controller){
    el.textContent = instalado ? "App instalado e disponível offline." : "Disponível offline. Ainda não instalado na tela de início.";
  }else{
    el.textContent = "Preparando o app para uso offline.";
  }
}

if("serviceWorker" in navigator){
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js")
      .then(reg => {
        registroSW = reg;
        statusApp();
        renderAtualizacao();
        /* Versão nova encontrada pelo próprio navegador ao abrir o app. */
        reg.addEventListener("updatefound", () => {
          if(reg.installing) reg.installing.addEventListener("statechange", renderAtualizacao);
        });
      })
      .catch(() => { $("statusOffline").textContent = "Não foi possível preparar o uso offline."; });
  });
  /* Na primeira abertura o service worker assume o controle depois do render.
     Só a partir daí ele consegue guardar a mídia, então é aqui que a tentativa
     de pré-carregamento acontece de novo. */
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if(atualizando){ location.reload(); return; }
    statusApp();
    precarregarMidia();
  });
}

window.addEventListener("beforeinstallprompt", ev => {
  /* Impede o convite automático do navegador e usa o botão do app. */
  ev.preventDefault();
  promptInstalacao = ev;
  $("btnInstalar").classList.remove("hidden");
});

window.addEventListener("appinstalled", () => {
  promptInstalacao = null;
  $("btnInstalar").classList.add("hidden");
  aviso("app", "App instalado.");
  statusApp();
  protegerDados();
});

$("btnInstalar").addEventListener("click", async () => {
  if(!promptInstalacao){
    aviso("app", "Use o menu do navegador e escolha Adicionar à tela inicial.");
    return;
  }
  promptInstalacao.prompt();
  const escolha = await promptInstalacao.userChoice;
  promptInstalacao = null;
  $("btnInstalar").classList.add("hidden");
  aviso("app", escolha.outcome === "accepted" ? "Instalando." : "Instalação cancelada.");
});

/* ---- Atualização ----
   Com uma versão baixada e esperando, o botão deixa de procurar e passa a
   aplicar. A página só recarrega se foi o usuário quem pediu. */
let atualizando = false;

function versaoEsperando(){
  /* Sem ninguém no controle é a primeira instalação, e não uma atualização. */
  return registroSW && navigator.serviceWorker.controller ? registroSW.waiting : null;
}

function renderAtualizacao(){
  const pronta = !!versaoEsperando();
  $("btnAtualizar").textContent = pronta ? "Atualizar agora" : "Procurar atualização";
  if(pronta) aviso("app", "Versão nova baixada.");
}

/* update() termina quando a versão nova começa a baixar, e não quando acaba.
   Olhar só para a que está esperando diria que não há nada. */
function esperarInstalar(sw){
  return new Promise(ok => {
    const ver = () => {
      if(sw.state === "installing") return;
      sw.removeEventListener("statechange", ver);
      ok(sw.state !== "redundant");
    };
    sw.addEventListener("statechange", ver);
    ver();
  });
}

$("btnAtualizar").addEventListener("click", async () => {
  if(!registroSW){ aviso("app", "Uso offline indisponível neste contexto."); return; }
  const pronta = versaoEsperando();
  if(pronta){
    atualizando = true;
    aviso("app", "Atualizando.");
    pronta.postMessage("atualizar");
    return;
  }
  aviso("app", "Procurando atualização.");
  try{
    await registroSW.update();
  }catch(e){
    aviso("app", "Sem conexão para verificar.");
    return;
  }
  if(registroSW.installing){
    aviso("app", "Baixando a versão nova.");
    if(!(await esperarInstalar(registroSW.installing))){
      aviso("app", "A versão nova não baixou por inteiro. Tente de novo com internet.");
      return;
    }
  }
  if(versaoEsperando()) renderAtualizacao();
  else aviso("app", "O app já está na versão mais recente.");
});

/* ==========================================================================
   15. INICIALIZAÇÃO
   Ponto de entrada. O catálogo e os treinos padrão são lidos antes de qualquer
   render, porque tanto a migração da versão 1 quanto o estado inicial dependem
   dos treinos padrão. Módulo novo que desenhe algo numa aba sempre visível
   registra a chamada de render em renderTudo(). O cronômetro de descanso, os
   gráficos da ficha, a aba Treinos e a aba Catálogo não estão lá porque não
   desenham nada até o toque que os abre.

   O app abre sempre na aba Hoje, que é a que está marcada no HTML. A aba não
   é persistida, ver a seção 6.
   ========================================================================== */
async function iniciar(){
  await carregarArquivosDeDados();
  carregar();
  carregarBackup();
  $("btnEnviar").classList.toggle("hidden", !podeEnviarArquivo());
  /* Os filtros da aba Catálogo são montados uma vez: o catálogo é arquivo
     estático e não muda em execução. Os do seletor são montados a cada
     abertura, que é onde eles voltam a "todos". */
  montarFiltros($("filtroGrupoCat"), $("filtroEquipCat"));
  soltarSessaoAntiga();
  renderTudo();
  statusApp();
  if(erroCarga) aviso("treino", erroCarga);
  if(mensagemInicial){
    aviso("dados", mensagemInicial);
    /* Dado que não abriu precisa ser visto na primeira tela. */
    if(!erroCarga) aviso("treino", mensagemInicial);
  }
  try{ $("txtImport").value = localStorage.getItem(CHAVE_ILEGIVEL) || ""; }catch(e){}
  if(state.sessoes.some(s => !sessaoVazia(s))) protegerDados();
  else renderProtecao();

  /* As animações são guardadas depois da tela montada, não antes: são alguns
     MB e não podem atrasar o primeiro render. Roda a cada abertura porque o
     conjunto muda quando o usuário troca exercício. */
  renderStatusMidia();
  renderStatusAvisos();
  setTimeout(precarregarMidia, 2000);
}

iniciar();
