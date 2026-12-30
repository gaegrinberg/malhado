# Gera dados/catalogo.json: textos deste script, animações de gerar-3d.py.
# Ferramenta de autor, não faz parte do app. O app só lê o resultado.
#
# Uso:
#   python scripts/gerar-catalogo.py            gera o catálogo e baixa o 3D
#   python scripts/gerar-catalogo.py --triagem  lista os candidatos do dataset
#
# O dataset bruto tem 20 MB, é baixado para scripts/tmp/ e não é versionado.
# Dele saem só os textos, que são MIT. As imagens e os GIFs de lá não são
# livres e não entram no app.
#
# Fonte: fork tutods/exercises-dataset, branch feat/add-portuguese-instructions,
# fixado no commit abaixo, derivado de hasaneyldrm/exercises-dataset.

import importlib.util
import json
import os
import re
import sys
import urllib.request

COMMIT = "93475e2982117339d2cbf88eb900ad2ceb8d97d6"
BASE = "https://raw.githubusercontent.com/tutods/exercises-dataset/" + COMMIT + "/"

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = os.path.join(RAIZ, "scripts", "tmp")
DATASET = os.path.join(TMP, "exercises.json")
SELECAO = os.path.join(RAIZ, "scripts", "selecao-catalogo.tsv")
REVISAO = os.path.join(RAIZ, "scripts", "texto-revisado.json")
FICHA = os.path.join(RAIZ, "scripts", "ficha-execucao.json")
DESTINO = os.path.join(RAIZ, "dados", "catalogo.json")

# Equipamento e músculo vêm em inglês no dataset. O app é em português.
EQUIPAMENTO = {
    "body weight": "Peso corporal",
    "dumbbell": "Halteres",
    "cable": "Polia",
    "weighted": "Com anilha",
}

# Cobre tanto "target" quanto "secondary_muscles", que usam vocabulários
# diferentes para o mesmo músculo. O gerador avisa quando aparece um nome novo.
MUSCULO = {
    "abs": "abdômen", "abductors": "abdutores", "adductors": "adutores",
    "ankles": "tornozelos", "biceps": "bíceps", "brachialis": "braquial",
    "calves": "panturrilhas", "chest": "peitorais", "core": "core",
    "delts": "deltoides", "deltoids": "deltoides", "feet": "pés",
    "forearms": "antebraços", "glutes": "glúteos",
    "hamstrings": "isquiotibiais", "hip flexors": "flexores do quadril",
    "lats": "dorsais", "latissimus dorsi": "dorsais",
    "levator scapulae": "elevador da escápula", "lower back": "lombar",
    "obliques": "oblíquos", "pectorals": "peitorais", "quads": "quadríceps",
    "quadriceps": "quadríceps", "rear deltoids": "deltoide posterior",
    "rhomboids": "romboides", "serratus anterior": "serrátil anterior",
    "shoulders": "ombros", "spine": "eretores da espinha",
    "trapezius": "trapézio", "traps": "trapézio", "triceps": "tríceps",
    "upper back": "costas", "upper chest": "peitoral superior",
}

# Triagem: o que uma academia pequena comporta. Serve só para listar candidatos
# quando o catálogo for ampliado. O catálogo em si sai da seleção à mão.
EQUIP_OK = {"body weight", "dumbbell", "cable", "weighted"}
NOME_FORA = [
    "stretch", "parallel bars", "ring", "rings", "box", "bosu", "sled",
    "smith", "machine", "band", "ball", "roller", "kettlebell", "medicine",
    "olympic", "trap bar", "tire", "ergometer", "skierg", "elliptical",
    "stepmill", "bike", "suspended", "straps",
]


def baixar(url, destino):
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    with urllib.request.urlopen(url, timeout=120) as r:
        dados = r.read()
    with open(destino, "wb") as f:
        f.write(dados)
    return len(dados)


def carregar_dataset():
    if not os.path.exists(DATASET):
        print("baixando o dataset, 20 MB")
        baixar(BASE + "data/exercises.json", DATASET)
    with open(DATASET, encoding="utf-8") as f:
        return {e["id"]: e for e in json.load(f)}


def traduzir_musculo(nome, faltando):
    if nome not in MUSCULO:
        faltando.add(nome)
        return nome
    return MUSCULO[nome]


def ler_selecao():
    linhas = []
    with open(SELECAO, encoding="utf-8") as f:
        for n, bruto in enumerate(f, 1):
            linha = bruto.rstrip("\n")
            if not linha.strip() or linha.lstrip().startswith("#"):
                continue
            campos = linha.split("\t")
            if len(campos) < 3:
                sys.exit("selecao-catalogo.tsv linha %d: separe as colunas com tabulação" % n)
            campos += [""] * (4 - len(campos))
            linhas.append({
                "id": campos[0].strip(),
                "grupo": campos[1].strip(),
                "nome": campos[2].strip(),
                "nota": campos[3].strip(),
                "linha": n,
            })
    return linhas


def triagem(dataset):
    fora = re.compile(r"\b(" + "|".join(NOME_FORA) + r")\b")
    candidatos = [
        e for e in dataset.values()
        if e["equipment"] in EQUIP_OK
        and e["body_part"] not in ("cardio", "neck")
        and not fora.search(e["name"].lower())
    ]
    grupos = {}
    for e in candidatos:
        grupos.setdefault(e["target"], []).append(e)
    os.makedirs(TMP, exist_ok=True)
    saida = os.path.join(TMP, "candidatos.txt")
    escolhidos = {l["id"] for l in ler_selecao()}
    with open(saida, "w", encoding="utf-8") as f:
        for alvo in sorted(grupos, key=lambda a: -len(grupos[a])):
            f.write("\n=== %s (%d) ===\n" % (alvo, len(grupos[alvo])))
            for e in sorted(grupos[alvo], key=lambda e: (e["equipment"], e["name"])):
                marca = "*" if e["id"] in escolhidos else " "
                f.write("%s %s %-11s %s\n" % (marca, e["id"], e["equipment"], e["name"]))
    print("%d candidatos em %s. O asterisco marca os que já estão no catálogo." %
          (len(candidatos), saida))


def carregar_gerar_3d():
    """gerar-3d.py tem hífen no nome, então não dá para usar import comum."""
    spec = importlib.util.spec_from_file_location(
        "gerar_3d", os.path.join(RAIZ, "scripts", "gerar-3d.py"))
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def gerar(dataset):
    selecao = ler_selecao()
    with open(REVISAO, encoding="utf-8") as f:
        revisao = json.load(f)
    revisados = set(revisao.get("revisados", []))
    correcoes = revisao.get("correcoes", {})
    equipamentos = revisao.get("equipamentos", {})

    # Preparacao, erros e respiracao nao existem no dataset. Sao autorais e
    # entram aqui. Ver o comentario de cabecalho de scripts/ficha-execucao.json.
    with open(FICHA, encoding="utf-8") as f:
        fichas = json.load(f).get("fichas", {})

    vistos = {}
    for item in selecao:
        if item["id"] not in dataset:
            sys.exit("linha %d: id %s não existe no dataset" % (item["linha"], item["id"]))
        if item["id"] in vistos:
            sys.exit("linha %d: id %s repetido, já usado na linha %d" %
                     (item["linha"], item["id"], vistos[item["id"]]))
        vistos[item["id"]] = item["linha"]

    # Id de catálogo é permanente porque o histórico é indexado por ele. Sair da
    # seleção quer dizer que alguma sessão registrada pode perder a referência.
    if os.path.exists(DESTINO):
        with open(DESTINO, encoding="utf-8") as f:
            anterior = json.load(f).get("exercicios", {})
        sumiram = sorted(set(anterior) - set(vistos))
        if sumiram:
            print("ATENÇÃO: saíram do catálogo, o histórico deles fica órfão: " +
                  ", ".join(sumiram))

    exercicios = {}
    sem_traducao = set()
    for item in selecao:
        e = dataset[item["id"]]
        instrucoes = e["instruction_steps"]["ptBR"]
        if item["id"] in correcoes:
            instrucoes = correcoes[item["id"]]["instrucoes"]

        alvo = traduzir_musculo(e["target"], sem_traducao)
        secundarios = [traduzir_musculo(m, sem_traducao) for m in e["secondary_muscles"]]
        secundarios = [m for m in dict.fromkeys(secundarios) if m != alvo]

        registro = {
            "nome": item["nome"],
            "grupo": item["grupo"],
            "equipamento": equipamentos.get(
                item["id"], EQUIPAMENTO.get(e["equipment"], e["equipment"])),
            "alvo": alvo,
            "secundarios": secundarios,
            "instrucoes": instrucoes,
            "revisado": item["id"] in revisados or item["id"] in correcoes,
            "nomeOriginal": e["name"],
        }
        if item["nota"]:
            registro["nota"] = item["nota"]
        ficha = fichas.get(item["id"])
        if ficha:
            for campo in ("preparacao", "erros", "respiracao"):
                if ficha.get(campo):
                    registro[campo] = ficha[campo]
        exercicios[item["id"]] = registro

    tresd = carregar_gerar_3d()
    tresd.animar(exercicios)

    catalogo = {
        "versao": 2,
        "fonte": {
            "repositorio": "tutods/exercises-dataset",
            "branch": "feat/add-portuguese-instructions",
            "commit": COMMIT,
            "licenca": "MIT, só os textos",
        },
        "animacoes": {
            "repositorio": tresd.REPO,
            "commit": tresd.COMMIT,
            "licenca": "MIT",
        },
        "exercicios": exercicios,
    }
    os.makedirs(os.path.dirname(DESTINO), exist_ok=True)
    with open(DESTINO, "w", encoding="utf-8", newline="\n") as f:
        json.dump(catalogo, f, ensure_ascii=False, indent=1, sort_keys=False)
        f.write("\n")

    # Os treinos de fábrica apontam para o catálogo. Se um id sair da seleção,
    # o treino padrão fica quebrado antes mesmo de chegar ao celular.
    padrao = os.path.join(RAIZ, "dados", "treinos-padrao.json")
    if os.path.exists(padrao):
        with open(padrao, encoding="utf-8") as f:
            treinos = json.load(f)["treinos"]
        usados = [i["exId"] for t in treinos for i in t["itens"]]
        orfaos = sorted(set(usados) - set(exercicios))
        if orfaos:
            sys.exit("treinos-padrao.json aponta para ids fora do catálogo: " +
                     ", ".join(orfaos))
        print("treinos-padrao.json: %d itens, todos no catálogo" % len(usados))

    if sem_traducao:
        print("ATENÇÃO: músculos sem tradução em MUSCULO: " +
              ", ".join(sorted(sem_traducao)))

    fora = sorted(set(fichas) - set(exercicios))
    if fora:
        print("ATENCAO: ficha-execucao.json descreve ids fora do catalogo: " +
              ", ".join(fora))
    com_ficha = sum(1 for r in exercicios.values() if "preparacao" in r)
    print("%d com ficha de execucao a mao, %d so com os passos do dataset" %
          (com_ficha, len(exercicios) - com_ficha))

    revisados_n = sum(1 for r in exercicios.values() if r["revisado"])
    print("%d exercícios em %s" % (len(exercicios), os.path.relpath(DESTINO, RAIZ)))
    print("%d com texto revisado à mão, %d com o texto do dataset" %
          (revisados_n, len(exercicios) - revisados_n))


if __name__ == "__main__":
    dataset = carregar_dataset()
    if "--triagem" in sys.argv:
        triagem(dataset)
    else:
        gerar(dataset)
