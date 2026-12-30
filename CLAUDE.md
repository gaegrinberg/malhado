# CLAUDE.md

Malhado: app de rotina de academia, PWA sem framework e sem build, de uso
pessoal. Repositório público, servido pelo GitHub Pages em
`https://gaegrinberg.github.io/malhado/`.

**Nada pessoal entra aqui.** Peso, altura, objetivo, local de treino e backup
exportado ficam fora do git. O perfil e as decisões de treino estão em
`CLAUDE.local.md`, ignorado pelo git: ler antes de sugerir troca de exercício.

## 1. O que o app faz

1. Registra a sessão: carga, repetições, peso corporal e data.
2. Mostra como executar cada exercício, com texto em português e animação 3D.
3. Deixa trocar exercícios e montar treinos pelo celular.

## 2. Arquivos

```
index.html  app.js  styles.css     marcação, comportamento, visual
manifest.webmanifest  sw.js        instalação e funcionamento offline
lib/player3d.js                    player 3D com three.js, empacotado
dados/catalogo.json                124 exercícios, gerado por script
dados/treinos-padrao.json          treinos A, B e C de fábrica
midia/3d/{clips,rigs,skins,equipment}   animações
midia/thumb/<id>.webp              miniaturas, tiradas do próprio player
fontes/  icones/  licencas/
scripts/                           ferramentas de autor e testes, o app não usa
```

| Para mudar | Editar | Rodar |
|---|---|---|
| Nome, grupo ou nota de exercício | `scripts/selecao-catalogo.tsv` | `python scripts/gerar-catalogo.py` |
| Passos do exercício | `scripts/texto-revisado.json` | idem |
| Preparação, erros, respiração | `scripts/ficha-execucao.json` | idem |
| Animação pronta de um exercício | `scripts/mapa-3d.tsv` | `python scripts/gerar-3d.py --limpar` |
| Movimento próprio | `scripts/movimentos/malhado.py` | `gerar.py` da mesma pasta, depois `gerar-3d.py` |
| Player | `scripts/player3d/src/` | `npm ci` e `npm run build` naquela pasta |
| Miniatura | a animação | `node scripts/miniaturas.mjs <id>` |
| Marca e ícones | `$GRADE` em `scripts/gerar-icones.ps1` | o script, e colar os três caminhos no `index.html` |

Nunca corrigir `dados/catalogo.json` à mão.

## 3. Publicar

Push na `main` publica. Antes, incrementar `VERSAO` em `sw.js`: sem isso o
celular nunca recebe a mudança.

Testes das regras de dados: `node --test scripts/testes.mjs`.

Teste local: `python -m http.server 5173` na raiz. O service worker funciona em
`localhost` e serve só do cache, então mudança em `app.js` ou `styles.css` não
aparece até marcar "Update on reload" em DevTools, Application, Service workers.
No ar o app fica numa subpasta, então todo caminho é relativo.

## 4. Decisões de arquitetura

- **O domínio é dividido com outros sites.** `sw.js` só apaga cache que começa
  por `malhado-` e só responde dentro do próprio escopo. As chaves do
  `localStorage` são visíveis aos outros sites do mesmo domínio.
- **O app abre só do cache da versão instalada,** sem esperar a rede, e página e
  código são sempre da mesma versão. A versão nova baixa inteira em segundo
  plano e entra pelo botão Atualizar agora ou depois de fechar o app.
- **Sessão de outro dia não reabre,** para o treino de hoje não ser gravado por
  cima. `sessaoEmCurso()` decide, na abertura e ao voltar para a tela. A que
  ficou sem concluir nos últimos sete dias aparece num aviso na aba Hoje.
- **Na sequência:** sem sessão aberta, a aba Hoje mostra o treino que vem depois do
  último concluído, na ordem da aba Treinos. Só informa: quem escolhe é o toque.
- **Dado que não abre nunca é sobrescrito.** O texto original vai para
  `treino_v2_ilegivel`; se a cópia falhar, o app para de gravar.
- **Armazenamento protegido:** `protegerDados()` pede ao navegador para não
  apagar o histórico por falta de espaço. Ele pode recusar.
- **Mídia entra em cache por demanda.** Dois segundos depois de abrir, o app
  guarda só o que os treinos salvos usam, cerca de 12 MB nos de fábrica. Quem
  grava é sempre o service worker; a página só lê.
- **O cache de mídia não leva a versão no nome,** para uma publicação não
  descartar o que já foi baixado.
- **Um player 3D por vez.** `soltarAnimacao()` devolve o contexto WebGL ao
  fechar a ficha. O player só é lido ao abrir a primeira ficha. Sem WebGL, sem
  rede ou com erro, fica a miniatura e a legenda diz o motivo.
- **Cinco abas no mesmo documento:** Hoje, Histórico, Treinos, Catálogo e App.
  A aba aberta, o mês do calendário e o exercício aberto não são guardados: são
  posição de leitura. Não viram hash porque o botão Voltar do Android passaria
  a responder só em parte da navegação.
- **Camadas:** abas em 40, camadas de 50 a 70, cronômetro em 80. A ordem vive em
  `styles.css` e na lista `CAMADAS` de `app.js`. A trava de rolagem do fundo é
  contada, porque a ficha abre sobre o seletor.
- **Sanfona da sessão:** `aberturaAutomatica` separa "ainda não escolheu" de
  "fechou". Sem isso, fechar reabre no redesenho.
- **Capa:** o cabeçalho é um só. A classe `na-hoje` do `body`, posta por
  `irParaAba()`, faz dele a capa com a vaca, o seletor e a semana.
  `corDaBarra()` acompanha a cor da barra de estado.
- **Manchas** são SVG montado em `app.js`, com sorteio de semente fixa: o mesmo
  dia e o mesmo exercício têm sempre a mesma forma. A cor fica no CSS.
- **Cronômetro** conta por instante de término, não por ticks, e começa por
  toque. O número na tela é o único aviso garantido.
- **Aviso de backup conta sessões, não dias.** Copiar, baixar, enviar e importar
  registram o backup. Sessão vazia não conta.
- **Sem sincronização entre aparelhos.** Pediria servidor ou conta de terceiro.
  O caminho é Enviar backup e Importar JSON.
- **Um campo de texto livre por exercício** para carga e outro para repetições.
  Registro por série foi avaliado e saiu. Quem interpreta o texto é o gráfico:
  `numerosDe()`, `cargaDe()` e `repsDe()`. "3x10" é série vezes repetição.

## 5. Dados

`treino_v2` no `localStorage`:

```json
{
  "version": 2,
  "config": { "metaSemanal": 3 },
  "treinos": [{ "id": "t_a", "nome": "A", "foco": "", "cardio": "",
    "itens": [{ "exId": "0431", "series": 3, "reps": "10 por perna", "descanso": 90, "obs": "" }] }],
  "exerciciosCustom": {},
  "sessoes": [{ "id": "", "data": "AAAA-MM-DD", "treinoId": "t_a", "concluida": true,
    "concluidaEm": null, "planejado": ["0431"], "peso": "", "criadaEm": 0,
    "entradas": { "0431": { "feito": true, "carga": "10", "reps": "10/10" } } }],
  "atual": null
}
```

`treino_backup` guarda a data do último backup, fora do arquivo exportado.
`entradas` é indexada pelo id do exercício, e não pela posição no treino.
`planejado` é fixado ao concluir e guarda o total do placar daquela sessão.

## 6. Fontes

- **Animações:** `cihataykas/talktofit-3d-exercises`, MIT, fixado no commit
  `8fc05f3`. 83 exercícios usam o clipe pronto e 41 têm movimento próprio,
  escrito para o mesmo motor (`malhado-<id>`, listados em `scripts/proprios.tsv`).
- **Textos:** `hasaneyldrm/exercises-dataset`, MIT só para código e texto. A
  tradução é automática e erra em detalhe que muda o exercício; o campo
  `revisado` diz quais já foram conferidos. **As imagens e os GIFs desse dataset
  são da Gym Visual e não podem entrar aqui.**
- **Fontes:** Jersey 10 e Atkinson Hyperlegible Next, OFL. As licenças estão em
  `fontes/`.

## 7. Invariantes

- Ids do catálogo são permanentes: o histórico é indexado por eles.
- Mídia publicada é imutável. Arquivo corrigido ganha nome novo.
- Nenhum `exId` repetido no mesmo treino.
- `MAPA_V1` em `app.js` é tabela histórica e não se altera.
- Sem framework, sem build no app, sem CDN em tempo de execução.
- `localStorage` sempre dentro de try/catch.
- Nada de redesenhar a lista dentro de handler de `input`: o campo perde o foco.
- `.hidden` fica por último em `styles.css`.
- Tema claro fixo.
- Alvo de toque de 48 px, sem rolagem horizontal em 360 px.
- Grade de duas colunas usa `minmax(0,1fr)`.
- Exportar e importar JSON continuam existindo: são o único backup.

## 8. Visual e texto

- **Treinar pinta as manchas da vaca.** Preto quer dizer "está marcado": treino
  escolhido, exercício feito, dia com sessão, meta da semana, descanso terminado,
  opção da animação e o botão Concluir sessão. Fora disso, preto é só texto e
  contorno.
- Branco é o papel. Rosa é superfície. Rosa forte é a ação principal
  (`.btn.forte`) e o descanso. Tudo nos tokens de `styles.css`; `--rosa` e
  `--papel` também estão em `corDaBarra()` e no manifest.
- Vermelho escuro é ação destrutiva ou aviso de texto incorreto. O vermelho dentro
  da animação marca músculo ou lugar do erro, e só ali.
- Canto em degraus de pixel, no token `--canto`. Sem raio, sem sombra. Ele recorta
  a borda, então contorno é a peça pintada com um `::before` por dentro, e o foco
  fica do lado de dentro.
- Sem cartão: a lista vai direto no papel, e o aberto é uma faixa rosa de borda a
  borda.
- Sete tamanhos de letra: `--t-*` em Atkinson, nenhum abaixo de 14 px, e `--p-*` em
  Jersey, sempre múltiplo de 10. Jersey em título, letra de treino e número;
  Atkinson no resto. Título sem caixa alta.
- Todo botão responde ao toque com `:active`. Só a mancha do exercício, a camada e
  o cronômetro têm animação, e `prefers-reduced-motion` tira o deslocamento.
- Português direto, sem travessão, sem emoji, sem frase motivacional.
