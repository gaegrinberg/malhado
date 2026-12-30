"""Gera os movimentos 3D próprios do Malhado com o motor de talktofit-3d-exercises.

    python scripts/movimentos/gerar.py              todos
    python scripts/movimentos/gerar.py 0795 0336    só estes
    python scripts/movimentos/gerar.py --conferir   não gera, só confere o que já existe no clone
    python scripts/movimentos/gerar.py --copiar     copia para midia/3d e escreve proprios.tsv

O motor não é nosso: https://github.com/cihataykas/talktofit-3d-exercises, licença MIT,
Copyright dos autores daquele repositório, ver LICENSE e PROVENANCE.md de lá. Aqui ficam só as
descrições dos nossos exercícios (malhado.py), que usam as funções dele.

O clone fica em scripts/tmp/t3d, no commit de COMMIT, e nenhum arquivo do original é alterado.
Este script acrescenta lá o nosso arquivo de exercícios, chama as funções do build.py, do check.py
e do hold.py como elas são, e usa no máximo dois processos.
"""
import os
for q in ('VECLIB_MAXIMUM_THREADS', 'OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS'): os.environ.setdefault(q, '1')
import json, shutil, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parents[1]
CLONE = RAIZ / 'scripts/tmp/t3d'
COMMIT = '8fc05f3660be8f147a9da154aa6e653af374ee83'
SAIDA = RAIZ / 'midia/3d'
NOSSO = CLONE / 'motions/sets/z_malhado.py'
PROCESSOS = 2


def instalar():
    commit = subprocess.run(['git', '-C', str(CLONE), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
    if commit != COMMIT: sys.exit(f'O clone em {CLONE} não está no commit {COMMIT}.')
    texto = (AQUI / 'malhado.py').read_bytes()
    if not NOSSO.exists() or NOSSO.read_bytes() != texto: NOSSO.write_bytes(texto)


def motor():
    """O build.py do original, importado com os nossos exercícios já instalados."""
    if str(CLONE / 'motions') not in sys.path: sys.path.insert(0, str(CLONE / 'motions'))
    import build
    return build


def nossos(build, pedidos):
    return [(i, e) for i, e in enumerate(build.lib.ALL) if e['id'].startswith('malhado-') and (not pedidos or e['id'][8:] in pedidos)]


def gerar(indice):
    b = motor(); t = time.time(); r = b.build((indice, 'male'))
    return f'{r}  [{time.time() - t:.0f} s]'


def conferir(id_):
    motor(); import check, hold
    linhas = [f'{id_} check: ' + '; '.join(x) for x in [check.check((id_, 'male', 'z_malhado'))[2]] if x]
    linhas += [f'{id_} erros: ' + '; '.join(x) for x in [check.wrong((id_, 'male', ''))[2]] if x]
    _, _, lo, hi, prop, partes, quando = hold.dist((id_, 'male'))
    # os mesmos limites do hold.py
    tipo = [('segura' if b < 30 else 'SOLTA' if a < 25 and b > 45 else 'frouxa' if a < 30 else 'vazia') for a, b in zip(lo, hi)]
    linhas.append(f'{id_} mãos: L {lo[0]:.0f}..{hi[0]:.0f} {tipo[0]}, R {lo[1]:.0f}..{hi[1]:.0f} {tipo[1]} {quando if "SOLTA" in tipo else ""}')
    return '\n'.join(linhas)


def catalogar(build, lista):
    """O player do clone lê data/catalog.json. Os nossos entram no fim."""
    f = CLONE / 'data/catalog.json'; c = [e for e in json.loads(f.read_text(encoding='utf-8')) if not e['id'].startswith('malhado-')]
    todos = [e for _, e in nossos(build, []) if (CLONE / f'data/clips/{e["id"]}-male.bin').exists()]
    c += [dict(id=e['id'], name=e['name'], muscles=[dict(name=m, share=s) for m, s in e['muscles']], mistakes=[dict(id=m[0], label=m[1], region=m[2]) for m in build.mistakes.of(e)], frames=round(e['seconds'] * build.FPS), fps=build.FPS, set=e['set']) for e in todos]
    f.write_text(json.dumps(c, indent=1), encoding='utf-8')


def copiar(build, lista):
    from files import header, needs
    (SAIDA / 'clips').mkdir(parents=True, exist_ok=True); (SAIDA / 'equipment').mkdir(parents=True, exist_ok=True)
    pecas, sets, linhas = set(), set(), ['exId\tclipe\tmusculos\terros\tmotivo']
    for _, e in lista:
        f = CLONE / f'data/clips/{e["id"]}-male.bin'
        if not f.exists(): print('sem clipe:', e['id']); continue
        shutil.copyfile(f, SAIDA / 'clips' / f.name); n = needs(header(f)); sets |= {x for x in n if x.startswith('set-')}; pecas |= {x for x in n if not x.startswith('set-')}
        linhas.append('\t'.join([e['id'][8:], e['id'], json.dumps([[m, s] for m, s in e['muscles']], ensure_ascii=False), json.dumps([[m[0], m[2], m[1]] for m in build.mistakes.of(e)], ensure_ascii=False), e['motivo']]))
    for velho in (SAIDA / 'equipment').glob('set-*'):
        if velho.stem not in sets and velho.stem in anteriores(): velho.unlink()
    for s in sets:
        for x in ('bin', 'json'): shutil.copyfile(CLONE / f'data/equipment/{s}.{x}', SAIDA / f'equipment/{s}.{x}')
    (CLONE.parent / 'sets-malhado.json').write_text(json.dumps(sorted(sets | anteriores())))
    (RAIZ / 'scripts/proprios.tsv').write_text('\n'.join(linhas) + '\n', encoding='utf-8', newline='\n')
    print(len(linhas) - 1, 'clipes,', len(sets), 'conjuntos. Peças do original usadas:', ' '.join(sorted(pecas)))


def anteriores():
    """Os conjuntos que este script já copiou, para só apagar o que é nosso."""
    f = CLONE.parent / 'sets-malhado.json'; return set(json.loads(f.read_text())) if f.exists() else set()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    opcoes = {a for a in sys.argv[1:] if a.startswith('--')}; pedidos = [a for a in sys.argv[1:] if not a.startswith('--')]
    instalar(); b = motor(); lista = nossos(b, pedidos); (CLONE / 'data/clips').mkdir(exist_ok=True)
    if '--copiar' in opcoes: copiar(b, lista); sys.exit()
    with ProcessPoolExecutor(min(PROCESSOS, max(1, len(lista)))) as pool:
        if '--conferir' not in opcoes:
            for linha in pool.map(gerar, [i for i, _ in lista]): print(linha, flush=True)
        prontos = [e['id'] for _, e in lista if (CLONE / f'data/clips/{e["id"]}-male.bin').exists()]
        for linha in pool.map(conferir, prontos): print(linha, flush=True)
    catalogar(b, lista)
