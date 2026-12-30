# Liga cada exercício do catálogo a uma animação 3D e baixa a mídia que falta.
# Ferramenta de autor, não faz parte do app. O app só lê o resultado.
#
# Uso:
#   python scripts/gerar-3d.py            baixa o que falta e refaz os campos
#                                         anim e thumb de dados/catalogo.json
#   python scripts/gerar-3d.py --limpar   também apaga de midia/3d o que nenhum
#                                         exercício usa mais
#
# De onde sai a animação de cada exercício, nesta ordem:
#   1. scripts/proprios.tsv, movimentos escritos para este app. O clipe já está
#      em midia/3d/clips e aqui só se baixa o equipamento que ele referencia.
#   2. scripts/mapa-3d.tsv, clipe pronto do repositório de origem.
#   3. nenhuma: o exercício fica sem anim e a ficha mostra só o texto.
#
# Fonte: cihataykas/talktofit-3d-exercises, licença MIT, fixado no commit
# abaixo. Cada arquivo baixado é conferido contra o hash do git. Só o corpo
# masculino é usado: o feminino dobraria o peso dos clipes.

import hashlib
import json
import os
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

REPO = "cihataykas/talktofit-3d-exercises"
COMMIT = "8fc05f3660be8f147a9da154aa6e653af374ee83"
BASE = "https://raw.githubusercontent.com/%s/%s/" % (REPO, COMMIT)
SEXO = "male"

# Erros que a animação de origem mostra ao contrário do que o rótulo diz. Em
# elbow-side-plank, "Hips drop" faz o quadril subir.
ERROS_TROCADOS = {"elbow-side-plank": {"sag"}}

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(RAIZ, "scripts", "tmp")
MAPA = os.path.join(RAIZ, "scripts", "mapa-3d.tsv")
PROPRIOS = os.path.join(RAIZ, "scripts", "proprios.tsv")
ROTULOS = os.path.join(RAIZ, "scripts", "rotulos-3d.json")
CATALOGO = os.path.join(RAIZ, "dados", "catalogo.json")
DESTINO = os.path.join(RAIZ, "midia", "3d")


def buscar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": "python"})
    with urllib.request.urlopen(pedido, timeout=60) as r:
        return r.read()


def hashes():
    """Caminho no repositório de origem -> hash do git, no commit fixado."""
    guardado = os.path.join(TMP, "arvore-%s.json" % COMMIT[:8])
    if not os.path.exists(guardado):
        os.makedirs(TMP, exist_ok=True)
        dados = buscar("https://api.github.com/repos/%s/git/trees/%s?recursive=1" % (REPO, COMMIT))
        with open(guardado, "wb") as f:
            f.write(dados)
    with open(guardado, encoding="utf-8") as f:
        arvore = json.load(f)
    if arvore.get("truncated"):
        sys.exit("a lista de arquivos do repositório de origem veio cortada")
    return {a["path"]: a["sha"] for a in arvore["tree"] if a["type"] == "blob"}


def hash_git(dados):
    return hashlib.sha1(b"blob %d\0" % len(dados) + dados).hexdigest()


def garantir(caminhos, sha):
    """Baixa o que falta em midia/3d. Devolve quantos arquivos e bytes vieram."""
    def um(c):
        alvo = os.path.join(DESTINO, *c.split("/"))
        if os.path.exists(alvo):
            return 0
        origem = "data/" + c
        if origem not in sha:
            raise SystemExit("não existe na origem nem aqui: " + c)
        dados = buscar(BASE + origem)
        if hash_git(dados) != sha[origem]:
            raise SystemExit("hash diferente do esperado: " + c)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo + ".tmp", "wb") as f:
            f.write(dados)
        os.replace(alvo + ".tmp", alvo)
        return len(dados)
    with ThreadPoolExecutor(8) as p:
        vieram = [n for n in p.map(um, sorted(caminhos)) if n]
    return len(vieram), sum(vieram)


def cabecalho(clipe):
    with open(os.path.join(DESTINO, "clips", "%s-%s.bin" % (clipe, SEXO)), "rb") as f:
        inicio = f.read(8)
        if inicio[:4] != b"TTF1":
            sys.exit("clipe inválido: " + clipe)
        return json.loads(f.read(struct.unpack("<I", inicio[4:])[0] - 8))


def dependencias(clipe):
    """Tudo que o player abre para tocar este clipe, além dele."""
    h = cabecalho(clipe)
    usa = {"rigs/%s.%s" % (h["rig"], x) for x in ("bin", "json")}
    usa.add("skins/%s.jpg" % SEXO)
    nomes = [h.get("prop"), h.get("stationary")]
    nomes += [p[0] for p in h.get("pieces", [])] + h.get("rigid", [])
    for n in nomes:
        if n:
            usa |= {"equipment/%s.%s" % (n, x) for x in ("bin", "json")}
    return usa


def ler_tsv(caminho):
    if not os.path.exists(caminho):
        return []
    with open(caminho, encoding="utf-8") as f:
        linhas = [l.rstrip("\r\n") for l in f if l.strip() and not l.startswith("#")]
    nomes = linhas[0].split("\t")
    return [dict(zip(nomes, l.split("\t") + [""] * len(nomes))) for l in linhas[1:]]


def catalogo_origem(sha):
    guardado = os.path.join(TMP, "catalogo-3d-%s.json" % COMMIT[:8])
    if not os.path.exists(guardado):
        dados = buscar(BASE + "data/catalog.json")
        if hash_git(dados) != sha["data/catalog.json"]:
            sys.exit("catálogo de origem com hash diferente do esperado")
        with open(guardado, "wb") as f:
            f.write(dados)
    with open(guardado, encoding="utf-8") as f:
        return {e["id"]: e for e in json.load(f)}


def pesos(texto):
    """A coluna musculos de proprios.tsv: lista JSON de [nome, peso], na ordem do clipe."""
    return [peso for _, peso in json.loads(texto)]


def erros_proprios(texto):
    """A coluna erros de proprios.tsv: lista JSON de [id, região, rótulo]."""
    return [dict(zip(("id", "regiao", "rotulo"), e)) for e in json.loads(texto or "[]")]


def animar(exercicios):
    """Preenche anim e thumb em cada exercício. Altera o dicionário recebido."""
    sha = hashes()
    origem = catalogo_origem(sha)
    with open(ROTULOS, encoding="utf-8") as f:
        rotulos = json.load(f)["rotulos"]
    mapa = {l["id"]: l for l in ler_tsv(MAPA)}
    proprios = {l["exId"]: l for l in ler_tsv(PROPRIOS)}
    faltam = sorted(set(exercicios) - set(mapa))
    sobram = sorted((set(mapa) | set(proprios)) - set(exercicios))
    if faltam or sobram:
        sys.exit("mapa-3d.tsv não bate com o catálogo. Faltam %s, sobram %s" % (faltam, sobram))

    clipes = {}
    for i in exercicios:
        if i in proprios:
            clipes[i] = proprios[i]["clipe"]
        elif mapa[i]["clipe"] and mapa[i]["situacao"] != "falta":
            clipes[i] = mapa[i]["clipe"]
    n1, b1 = garantir({"clips/%s-%s.bin" % (c, SEXO) for c in clipes.values()}, sha)
    usa = {c: dependencias(c) for c in set(clipes.values())}
    n2, b2 = garantir(set().union(*usa.values()), sha)

    sem_rotulo = set()
    todos = set()
    for i, ex in exercicios.items():
        ex.pop("gif", None)
        ex.pop("anim", None)
        ex.pop("thumb", None)
        if i not in clipes:
            continue
        c = clipes[i]
        if i in proprios:
            musculos = pesos(proprios[i]["musculos"])
            erros = erros_proprios(proprios[i]["erros"])
        else:
            musculos = [m["share"] for m in origem[c]["muscles"]]
            erros = []
            for e in origem[c]["mistakes"]:
                if e["id"] in ERROS_TROCADOS.get(c, ()):
                    continue
                if e["label"] not in rotulos:
                    sem_rotulo.add(e["label"])
                erros.append({"id": e["id"], "regiao": e["region"],
                              "rotulo": rotulos.get(e["label"], e["label"])})
        h = cabecalho(c)
        if len(musculos) != len(h["counts"]) - 1:
            sys.exit("%s: %d músculos no catálogo e %d no clipe" % (c, len(musculos), len(h["counts"]) - 1))
        for e in erros:
            if e["id"] not in h.get("paths", {}):
                sys.exit("%s: o clipe não tem o erro %s" % (c, e["id"]))
        arquivos = {"clips/%s-%s.bin" % (c, SEXO)} | usa[c]
        todos |= arquivos
        ex["thumb"] = "midia/thumb/%s.webp" % i
        ex["anim"] = {"clipe": c, "musculos": musculos, "erros": erros,
                      "arquivos": ["midia/3d/" + a for a in sorted(arquivos)]}

    if sem_rotulo:
        print("ATENÇÃO: erros sem tradução em rotulos-3d.json:")
        for r in sorted(sem_rotulo):
            print("   " + r)
    proprios_n = sum(1 for i in clipes if i in proprios)
    peso = sum(os.path.getsize(os.path.join(DESTINO, *a.split("/"))) for a in todos)
    print("%d animações: %d da origem e %d próprias. %d exercícios só com texto: %s" %
          (len(clipes), len(clipes) - proprios_n, proprios_n, len(exercicios) - len(clipes),
           ", ".join(sorted(set(exercicios) - set(clipes))) or "nenhum"))
    print("%d arquivos baixados, %.1f MB. Em uso: %d arquivos, %.1f MB" %
          (n1 + n2, (b1 + b2) / 1048576.0, len(todos), peso / 1048576.0))
    return todos


def sobras(todos):
    achados = set()
    for pasta, _, nomes in os.walk(DESTINO):
        for n in nomes:
            achados.add(os.path.relpath(os.path.join(pasta, n), DESTINO).replace(os.sep, "/"))
    return sorted(achados - todos)


if __name__ == "__main__":
    with open(CATALOGO, encoding="utf-8") as f:
        catalogo = json.load(f)
    todos = animar(catalogo["exercicios"])
    with open(CATALOGO, "w", encoding="utf-8", newline="\n") as f:
        json.dump(catalogo, f, ensure_ascii=False, indent=1)
        f.write("\n")
    fora = sobras(todos)
    if fora:
        print("%d arquivos em midia/3d que nenhum exercício usa" % len(fora))
        for a in fora:
            print("   " + a)
            if "--limpar" in sys.argv:
                os.remove(os.path.join(DESTINO, *a.split("/")))
