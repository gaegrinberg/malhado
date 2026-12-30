"""Exercícios próprios do Malhado, escritos para o motor de talktofit-3d-exercises.

O motor e as funções importadas abaixo são de https://github.com/cihataykas/talktofit-3d-exercises,
licença MIT, ver LICENSE e PROVENANCE.md de lá. As poses daqui saem da descrição do exercício e da
técnica correta, e não de medição de outra animação.

Quem instala, gera e copia é o gerar.py. No clone este arquivo se chama sets/z_malhado.py, para
carregar depois dos conjuntos de que ele importa.
"""
from lib import *
import mistakes
from mistakes import M, add, arch, back, bent, each, half, knees, neck, num, pike, sag, shrug, swing, tip
from sets.a_squat import UP_, SIDES_
from sets.b_lunge import split, ON, DB
from sets.d_hinge import D, ONEL, SL, HM
from sets.e_glutes import EDGE, rail, POLE, STANDR, FK1
from sets.b_lunge import ONE_
from sets.d_hinge import NEAR, ACROSS, GM, dumb, th, thrust
from sets.e_glutes import SUP, sidemat
from sets.g_push import bench_x, pushup
from sets.h_press import REST, SITP, SP
from sets.i_raise import DOWN, LA, LB, PIK, PRONEI, R1, S0, S1, SM, SW, Y_, raise_
from sets.j_arms import alternate, c, curl, two_, wrist
from sets.k_rows import KN, KNEEL, OV, RM, ST, STA, UN, dtwo, dhandle, ptower, ropeh, straight, vhandle
from sets.l_pulls import PD, LAT
from sets.m_core import CO, FEET, UPARM, LEGF, PALMS as MAOS_NO_CHAO, SP as PRANCHA_LADO, SPK, TILT, floor, matf, sidep, side_cable as cabo_ao_lado
from sets.q_mobility import PLK, SB, SL as NO_CHAO, tosky
from sets.s_machines import on_bench
from gear import BLUE, WOOD
import numpy as np

# A lista de erros do original é escolhida pelo nome do conjunto e está em inglês. Os nossos ids
# têm lista própria, e todos os outros continuam com a do original.
ERROS = {}
_original = mistakes.of
mistakes.of = lambda e: ERROS[e['id']] if e['id'] in ERROS else _original(e)

def nosso(ex_id, motivo, erros):
    """Dá ao último exercício escrito o id do catálogo, o motivo e os erros comuns."""
    e = ALL[-1]; e.update(id=f'malhado-{ex_id}', motivo=motivo); ERROS[e['id']] = erros
def rapido(label, region='torso'): return ('tempo', label, region, 'home', None)      # a forma correta no dobro da velocidade
def rotulo(erro, label): return (erro[0], label, *erro[2:])

# --- 0795 flexão de joelhos em pé, com caneleira. A coxa fica parada, só o joelho dobra
def caneleira(g, k='L'): g.move(0, .150, .150, BLUE, lambda i: g.limb(k, .78, 0, i), lambda i: g.limb(k, .95, 0, i))
ex('Flexão de joelhos em pé com caneleira', 'h ca.3 g.2', [dict(kbL=24, apL=-22), dict(kbL=104, apL=0)], 4.2, (.05, .32, .40, .93),
   {**STANDR, 'lean': 2, 'hfL': 3, 'haL': 1, **POLE, 'uL': LOOSE['u'], 'elL': LOOSE['el'], 'ebL': 14, 'twL': 72},
   rig='grip', armR='ik', hand='w', gear=lambda g: (rail(g), caneleira(g)), camera=(-1, .2, .45), **FK1)
nosso('0795', 'Não existe no original.', [
    M('coxa', 'A coxa vai para trás junto com o calcanhar', 'hips', 'side', add(1, 0, 'L', hf=-30)),
    M('impulso', 'O tronco balança para ajudar', 'torso', 'side', add(1, 0, lean=18)),
    rapido('Descer solto', 'knees')])

# --- 0336 avanço estático: os pés ficam no lugar
split('Avanço estático com halteres', 'q g.9 h.45 ad.4 ca.3 fa.3', HANG, **DB)
nosso('0336', 'O original só tem avanço com passo ou com um halter no peito.', [
    M('passo', 'Passo curto, o joelho passa muito do pé', 'knees', 'side', each(lambda k, x: k.update(fzR=.17, fzL=-.20))),
    tip(26, 'O tronco cai sobre a perna da frente'),
    rapido('Descer rápido e bater o joelho no chão', 'knees')])

# --- 2330 puxada em pé no meio do crossover, uma alça em cada polia alta
def crossover_alto(g):
    for s, k in SIDES_: p = g.side_tower(s * 1.05, 2.22, .14); g.cable(p, g.d_handle(k, p))
ex('Puxada alta pronada em pé', LAT, [dict(h=(.17, .55, .10), sh=(0, .012, 0), lean=1), dict(h=(.21, -.07, .13), sh=(0, -.022, -.008), lean=-5)], 3.6, REP,
   {'fw': .085, 'fo': 10, 'drop': .020, 'nod': -4, 'th': OV, 'el': (1, -.8, -.1)}, arm='ik', rig='grip', gear=crossover_alto, camera=(.8, .18, 1))
nosso('2330', 'O original só tem a puxada sentada, com barra.', [
    M('tronco', 'O tronco inclina muito para trás', 'back', 'side', add(1, 0, lean=-20, bend=-6)),
    shrug(label='Os ombros sobem em direção às orelhas'),
    half('As alças param alto demais', 'elbows', .5)])

# --- 0245 puxada supinada, sentado na ponta de um banco comum, sem apoio de coxa
def banco_e_polia(g):
    h = g.at('hips'); g.pad(('pelvis', 'thigh'), UP_, (.30, 1.05, .08), centre=h * V(0, 1, 1) - V(0, 0, .32)); g.feet(V(0, h[1] - .13, h[2]), h[2] - .68, h[2] + .02)
    p = g.tower(g.at('shoulderL')[2] + .50, 2.22, back=1); straight(g, p, .20)
ex('Puxada alta supinada', 'la bi.8 ub.7 fa.4', [dict(bar=(.60, .16), lean=-4, sh=(0, .012, 0)), dict(bar=(-.06, .18), lean=-14, sh=(0, -.022, -.008))], 3.6, REP,
   {**PD, 'gw': .11, 'th': UN, 'el': (.15, -1, .5)}, arm='bar', barf='sh', root='fix', rig='grip', gear=banco_e_polia, camera=(1, .20, .8))
nosso('0245', 'O original prende as coxas na máquina de puxada, que não existe na estação.', [
    M('tronco', 'O tronco recosta demais', 'back', 'side', add(1, 0, lean=-20, bend=-6)),
    half('A barra para alto demais', 'elbows', .5),
    shrug(label='Os ombros sobem em direção às orelhas')])

# --- 0417 panturrilha na borda do degrau. O ciclo começa embaixo, com 2 s de pausa
def degrau(g): g.box([0, .06 * g.S, g.b.ball[2] + .10], [.60, .12 * g.S, .26], WOOD, .01)      # a borda fica logo atrás da ponta do pé
ex('Panturrilha em pé com halteres', 'ca fa.2', [dict(fp=-20, drop=-1.), dict(fp=36, drop=-1.)], 5.2, (.20, .42, .50, .815),
   {**EDGE, 'fy': .12, 'hip': (0, 0, .055), **HANG}, ball=True, root='bal', gear=degrau, prop='dumbbell', held='LR', camera=(1, .2, .55))
nosso('0417', 'O original não tem a versão com dois halteres nem a pausa embaixo.', [
    half('Amplitude curta', 'feet', .45, 'side'),
    M('tronco', 'O corpo balança para a frente', 'torso', 'side', add(1, 0, lean=18)),
    rapido('Repetições rápidas, no impulso', 'feet')])

# --- 1757 stiff unilateral: um halter do lado da perna livre, a outra mão na estação
APOIO = {'hR': (.34, 1.12, .46), 'thR': (0, 1, 0), 'elR': (.8, -.7, -.3)}
ex('Stiff unilateral com apoio', HM + ' ab.4', [dict(drop=.006, lean=2, hfL=4, kbL=30, apL=-28), dict(drop=.045, lean=70, hfL=-68, kbL=10, apL=20, pside=0, uL=(.10, -1, -.18))], 4.6, LOWER,
   {**ONEL, **{k + 'L': v for k, v in D.items()}, **APOIO}, rig='grip', prop='dumbbell', held='L', armR='ik', hand='w', gear=rail, camera=(-1, .22, .6), **SL)
nosso('1757', 'O original usa dois halteres e não tem apoio.', [
    M('coluna', 'A coluna arredonda', 'back', 'side', add(1, 0, bend=36, lean=-8, nod=-9)),
    M('bacia', 'A bacia abre para o lado', 'hips', 'home', add(1, 0, pside=14)),
    M('agachar', 'O joelho dobra e vira agachamento', 'knees', 'side', add(1, 0, lean=-20, drop=.065))])

# --- 0431 subida no banco na altura do joelho, pé inteiro em cima, sem empurrar com a perna de trás
BANCO = .50
def banco(g):
    y, z = BANCO * g.S, .38 * g.S; g.slab([0, y, z], UP_, (1.10, .34, .08))
    for s in (-1, 1): g.beam([s * .40, 0, z], [s * .40, y - .07, z], .05); g.box([s * .40, .02, z], [.05, .04, .40])
def subida(h=BANCO, z=.36):
    S = h / 1.82; em_cima = dict(fzR=z, fyR=h)
    return [dict(drop=.004, lean=2, hip=(0, 0, 0)), dict(drop=.012, lean=18, hip=(0, 0, .03), **em_cima), dict(drop=.10 - S * .35, lean=30, hip=(0, 0, .22), fzL=-.13, fpL=36, **em_cima),
            dict(drop=.04 - S * .7, lean=20, hip=(0, 0, .33), fzL=-.13, fyL=h + .09, fpL=24, **em_cima), dict(drop=.006 - S, lean=2, hip=(0, 0, z), fzL=z, fyL=h, **em_cima)]
ex('Subida no banco com halteres', 'q g.9 h.45 ad.4 ca.3', subida(), 6.4, [(0, 0), (.03, 0), (.16, 1), (.21, 1), (.31, 2), (.41, 3), (.51, 4), (.59, 4), (.70, 3), (.81, 2), (.88, 1), (.97, 0), (1, 0)],
   {**ON, **HANG, 'u': (.21, -1, .0)}, root='high', lift=.05, box=True, gear=banco, **DB)
def na_ponta(k, x):
    if float(k['fyR']) > .3: k['fzR'] = float(k['fzR']) - .15
nosso('0431', 'O original usa caixa, e não banco.', [
    M('ponta', 'Só a ponta do pé fica no banco', 'feet', 'side', each(na_ponta)),
    rotulo(knees(.36, 'R'), 'O joelho da frente cai para dentro'),
    rapido('Descer soltando o corpo', 'knees')])

# ---------------------------------------------------------------- os que não existem no original
# --- 0329 encolhimento sentado no banco inclinado, de costas para o encosto, braços soltos
ex('Encolhimento no banco inclinado', SM, [S0, S1], 2.8, (.05, .40, .52, .92), {**lying(45), 'u': (.18, -1, .0), 'el': (.3, 0, -1), 'eb': 6, 'tw': 88},
   prop='dumbbell', held='LR', rig='grip', gear=lambda g: g.bench(False), **LIE(45)); on_bench(ALL[-1], 'bench-45')
nosso('0329', 'Não existe no original.', [
    bent(40, 'Os cotovelos dobram e viram remada'), half('Os ombros sobem só até a metade', 'shoulders', .45), neck(26, .3, 'A cabeça vai para a frente')])

# --- 3667 adução deitado de lado: quem sobe é a perna de baixo, com o pé de cima apoiado à frente
ex('Adução de quadril deitado', 'ad g.3 h.2', [dict(haL=1), dict(haL=-22)], 3.0, None,
   {**SIDELIE, 'floor': .019, 'hfL': -2, 'kbL': 4, 'apL': -8, 'hfR': 62, 'kbR': 78, 'haR': -14, 'apR': 10}, root='rest', on=('pelvis', 'chest'), af='c', leg='fk', camera=(.15, .3, 1), gear=sidemat)
nosso('3667', 'Não existe no original.', [
    M('rolar', 'O quadril rola para trás', 'hips', 'home', add(1, 0, pturn=-18)), M('joelho', 'O joelho da perna de baixo dobra', 'knees', 'home', add(1, 0, 'L', kb=42)), rapido('Subir no impulso', 'hips')])

# --- 0168 adução na polia baixa: de lado para a coluna, a perna de dentro cruza à frente da de apoio
def adutora(g):
    p = g.side_tower(-1.10, .16, .10); g.cable(p, g.cuff('L')); h = g.grip('L', 0); g.tube(h - Y * .10, h + Y * .10, .016); [g.beam(h + Y * y, V(-1.16, h[1] + y, h[2]), .03) for y in (-.1, .1)]
ex('Adução de quadril na polia', 'ad g.4 q.3', [dict(haL=26, hfL=12), dict(haL=-15, hfL=24)], 3.2, None,
   {**STANDR, **{k + 'R': v for k, v in HIPS.items()}, 'kbL': 9, 'apL': -14, 'hL': (.50, 1.14, .12), 'thL': (0, 1, 0), 'elL': (.4, -1, -.4)}, armL='ik', hand='w', rig='grip', gear=adutora, camera=(.45, .2, 1), **FK1)
nosso('0168', 'Não existe no original.', [
    M('lado', 'O tronco inclina para puxar', 'torso', 'front', add(1, 0, side=14)), half('A perna não cruza a linha média', 'hips', .45), M('joelho', 'O joelho dobra', 'knees', 'home', add(1, 0, 'L', kb=40))])

# --- 0198 a mesma montagem da 0245, com pegada pronada
ex('Puxada na polia', LAT, [dict(bar=(.60, .16), lean=-4, sh=(0, .012, 0)), dict(bar=(-.03, .18), lean=-14, sh=(0, -.022, -.008))], 3.6, REP,
   {**PD, 'gw': .175, 'th': OV, 'el': (1, -.7, -.15)}, arm='bar', barf='sh', root='fix', rig='grip', gear=banco_e_polia, camera=(1, .20, .8))
nosso('0198', 'O original prende as coxas na máquina de puxada, que não existe na estação.', [
    M('tronco', 'O tronco recosta demais', 'back', 'side', add(1, 0, lean=-20, bend=-6)), half('A barra para alto demais', 'elbows', .5), shrug(label='Os ombros sobem em direção às orelhas')])

# --- 2137 desenvolvimento Arnold sentado, com encosto
ex('Desenvolvimento Arnold sentado', SP, [dict(h=(-.03, .02, .20), th=(1, .1, .1), el=(.25, -1, .2)), dict(h=(.13, .20, .10), th=(.1, .1, -1), el=(.8, -1, .4)), dict(h=(-.01, .64, -.01), th=(-1, 0, -.15), el=(1, -.4, .3), sh=(-.004, .03, 0))],
   4.0, [(0, 0), (.04, 0), (.24, 1), (.46, 2), (.52, 2), (.74, 1), (.96, 0), (1, 0)], SITP, prop='dumbbell', held='LR', arm='ik', rig='overhead', load=.15, root='fix', gear=lambda g: g.bench(False)); on_bench(ALL[-1], 'bench-75', z=-.25)
nosso('2137', 'O original é em pé.', [
    arch(-20, .1, 'A lombar arqueia e sai do encosto', 12), half('Os braços param antes do topo', 'elbows', .55), rapido('Subir no impulso', 'shoulders')])

# --- 0178 elevação lateral com os dois braços, cabos cruzados das polias baixas
def cruzados(g):
    for s, k in SIDES_: p = g.side_tower(-s * 1.05, .18, .34); g.cable(p, g.d_handle(k, p))
ex('Elevação lateral na polia', 'sd fd.4 tp.4', [dict(u=(.06, -1, .32), el=(.6, 0, -1), eb=14, tw=100), dict(u=(1, -.07, .22), el=(.0, -.25, -1), eb=14, tw=94)], 3.4, REP, {**SW, 'fw': .085}, rig='grip', gear=cruzados, camera=(.5, .2, 1))
nosso('0178', 'O original é de um braço só.', [
    swing(label='O tronco balança para ajudar'), M('alto', 'Os braços passam da altura dos ombros', 'shoulders', 'home', add(1, 0, u=(0, .62, 0))), bent(45, 'Os cotovelos dobram demais')])

# --- 0369 e 0368 roscas de punho: ajoelhado atrás do banco, antebraços apoiados, punhos para fora da borda
def banco_antebraco(g):
    z = g.at('wristL')[2] - .035 - .15; c = g.pad(('fore0L', 'fore1L', 'fore0R', 'fore1R'), UP_, (1.10, .30, .08), centre=V(0, 0, z)); g.mat(-.62, .16)
    for s in (-1, 1): g.beam([s * .40, 0, c[2]], [s * .40, c[1] - .07, c[2]], .05); g.box([s * .40, .02, c[2]], [.05, .04, .34])
def punho(nome, tw, a, b): ex(nome, 'fa', [dict(wr=a), dict(wr=b)], 2.8, REP, {**KN, 'hf': 25, 'kb': 116, 'lean': 42, 'bend': 6, 'nod': 4, 'u': (.0, -.92, .38), 'el': (0, -.3, -1), 'eb': 67, 'tw': tw}, prop='dumbbell', held='LR', rig='grip', gear=banco_antebraco, camera=(1, .24, .7), lf='w', **KNEEL)
punho('Rosca de punho no banco', 2, -42, 44)
nosso('0369', 'O original apoia os antebraços nas coxas.', [half('O punho sobe só até a metade', 'wrists', .45), M('antebraco', 'O antebraço sai do banco', 'elbows', 'side', add(1, 0, eb=26)), rapido('Deixar o halter cair', 'wrists')])
punho('Rosca de punho inversa no banco', 176, 42, -40)
nosso('0368', 'O original apoia os antebraços nas coxas.', [half('O punho sobe só até a metade', 'wrists', .45), M('antebraco', 'O antebraço sai do banco', 'elbows', 'side', add(1, 0, eb=26)), rapido('Deixar o halter cair', 'wrists')])

# --- 0620 elevação de pernas deitado no banco plano, mãos sob os glúteos
ex('Elevação de pernas no banco', 'co hf.8', [dict(hf=91), dict(hf=168)], 3.8, LOWER, {'lean': -90, 'nod': 6, 'hip': (0, .53, -.40), 'kb': 5, 'ha': 1, 'ap': 12, 'u': (.14, -1, -.14), 'el': (1, 0, -.2), 'eb': 14, 'tw': 86},
   root='fix', af='c', leg='fk', lf='w', rig='palm', gear=lambda g: g.bench(False), camera=(1, .26, .6)); on_bench(ALL[-1], 'bench-0')
nosso('0620', 'O original é no chão.', [
    M('lombar', 'A lombar sai do banco', 'back', 'side', add(0, 1, bend=-20, nod=8)), M('joelho', 'Os joelhos dobram', 'knees', 'side', add(1, 0, kb=45)), rapido('Deixar as pernas caírem', 'hips')])

# --- 0129 mergulho no banco com os joelhos dobrados e os pés inteiros no chão
def banco_atras(g): bench_x(.46, g.grip('R', 0)[2] - .115)(g)
ex('Mergulho no banco', 'tr fd.6 ch.4', [dict(hip=(0, .512, .165), lean=-4), dict(hip=(0, .30, .195), lean=2)], 3.2, LOWER, {'h': (.24, .455, 0), 'th': (-1, 0, 0), 'el': (.25, .2, -1), 'fw': .07, 'fo': 6, 'fz': .66, 'kn': (.08, 1, .4)},
   root='fix', arm='ik', hand='w', rig='palm', gear=banco_atras, camera=(1, .22, .5))
nosso('0129', 'O original é com as pernas estendidas.', [
    half('A descida para na metade', 'elbows', .45, 'side'), shrug(.05, .6, 'Os ombros sobem em direção às orelhas'), M('longe', 'O quadril se afasta do banco', 'hips', 'side', add(1, .5, hip=(0, 0, .12)))])

# ---------------------------------------------------------------- os parecidos que mudam em pegada, posição ou equipamento
OMBROS = shrug(label='Os ombros sobem em direção às orelhas')
METADE = lambda label, region, f=.5, view='home': half(label, region, f, view)

# --- 0177 puxada com corda, em pé
ex('Puxada na polia com corda em pé', LAT, [dict(h=(-.09, .44, .38), lean=8, sh=(0, .012, 0)), dict(h=(-.03, -.24, .20), lean=-6, sh=(0, -.022, -.008))], 3.6, REP,
   {**ST, 'th': (0, 1, -.35), 'el': (.5, -1, -.2)}, arm='ik', rig='grip', gear=ptower(2.22, ropeh, .95), camera=(1, .20, .7))
nosso('0177', 'O original é sentado na máquina, com triângulo.', [M('tronco', 'O tronco inclina muito para trás', 'back', 'side', add(1, 0, lean=-20, bend=-6)), METADE('A corda para alto demais', 'elbows'), OMBROS])

# --- 0189 remada de um braço com o tronco inclinado
ex('Remada unilateral curvado na polia', RM, [dict(hL=(-.02, -.38, .44), twist=8), dict(hL=(.05, -.22, -.10), twist=-8)], 3.4, REP, {**STA, 'lean': 48, 'drop': .075, 'nod': -12, 'thL': (0, 1, .3), 'elL': (.25, .5, -1)},
   arm='fk', armL='ik', rig='grip', root='high', gear=ptower(.30, dhandle, 1.15, x=-.12), camera=(-1, .22, .6))
nosso('0189', 'O original é com o tronco em pé.', [rotulo(back(30, 1., -14), 'As costas arredondam'), M('girar', 'O tronco gira com o braço', 'torso', 'home', add(1, 0, twist=-20, pturn=-8)), METADE('O cotovelo para cedo demais', 'elbows')])

# --- 0234 remada em pé com triângulo
ex('Remada em pé na polia com triângulo', RM, [dict(h=(-.12, -.14, .60)), dict(h=(-.11, -.29, .175))], 3.2, REP, {**ST, 'lean': 12, 'drop': .045, 'th': (0, 1, 0), 'el': (.3, -.7, -1)}, arm='ik', rig='grip', gear=ptower(.95, vhandle), camera=(1, .22, .6))
nosso('0234', 'O original usa barra reta.', [swing(label='O corpo balança para puxar'), METADE('Os cotovelos param cedo demais', 'elbows'), OMBROS])

# --- 0167 remada ajoelhado, sentado sobre os calcanhares, barra reta com as palmas para cima
ex('Remada ajoelhado na polia', RM, [dict(h=(.0, -.04, .56), lean=8), dict(h=(.0, -.30, .20), lean=-4)], 3.4, REP, {**KN, 'hf': 56, 'kb': 151, 'ap': 60, 'th': UN, 'el': (.2, -1, -.6)}, arm='ik', rig='grip', lf='w',
   gear=lambda g: (g.mat(-.62, .30), ptower(.78, straight, 1.15)(g)), camera=(1, .22, .6), **KNEEL)
nosso('0167', 'O original usa corda e puxa até o rosto.', [M('tronco', 'O tronco vai para trás', 'back', 'side', add(1, 0, lean=-18, bend=-4)), METADE('Os cotovelos param cedo demais', 'elbows'), OMBROS])

# --- 3541 elevação em Y, só o Y, com halteres
ex('Elevação em Y no banco inclinado', 'tp rd.8 ub.8 sd.4', [dict(DOWN, u=(.08, -.25, 1), tw=88), Y_], 3.6, REP, PRONEI, prop='dumbbell', held='LR', rig='grip', **PIK)
nosso('3541', 'O original alterna Y e T e é sem carga.', [bent(45, 'Os cotovelos dobram'), M('pescoco', 'A cabeça joga para trás', 'neck', 'side', add(1, .3, nod=-30)), OMBROS])

# --- 2298 remada invertida com os pés no banco
def remada_invertida(a1=4, y0=.55, contact=.17, thick=.19, arm=.54, L=1.38):
    """A conta do hang_under do original, com os calcanhares à altura y0."""
    C = L - contact; a = np.radians(a1); z = C * np.cos(a) - thick * np.sin(a); H = y0 + C * np.sin(a) + thick * np.cos(a); b_ = a
    for _ in range(80): dy = np.sqrt(max(.01, arm ** 2 - (L * np.cos(b_) - z) ** 2)); b_ += .5 * (np.arcsin((H - dy - y0) / L) - b_)
    return H, z, np.degrees(b_)
def barra_e_banco(g):
    y = g.bars[0][1]; g.tube([-.72, y, 0], [.72, y, 0], .0155)
    for s in (-1, 1): g.beam([s * .70, 0, 0], [s * .70, y + .20, 0], .06); g.box([s * .70, .025, 0], [.07, .05, .9])
    c = g.pad(('footL', 'footR'), UP_, (1.0, .32, .08), centre=V(0, 0, g.at('ankleL')[2]))
    for s in (-1, 1): g.beam([s * .36, 0, c[2]], [s * .36, c[1] - .07, c[2]], .05); g.box([s * .36, .02, c[2]], [.05, .04, .42])
H_, Z_, A_ = remada_invertida()
ex('Remada invertida com os pés no banco', 'ub la.8 rd.7 bi.6 co.4', [dict(lean=-90 + A_, nod=4), dict(lean=-86, nod=10)], 3.4, REP, {'bar': (H_, 0), 'gw': .18, 'th': OV, 'el': (.6, -.1, -1), 'pin': (0, .55, Z_), 'hf': 0, 'kb': 3, 'ha': 2.5, 'ap': -4, 'bend': -2},
   arm='bar', barf='w', af='c', root='pin', at='feet', leg='fk', rig='grip', gear=barra_e_banco, camera=(1, .22, .5))
nosso('2298', 'O original é com os pés no chão.', [M('quadril', 'O quadril cai', 'hips', 'side', add(1, .2, bend=8, hf=13)), METADE('O peito para longe da barra', 'chest', .5, 'side'), neck(28, .4, 'A cabeça vai para a frente')])

# --- 0220 encolhimento de frente para a polia baixa
ex('Encolhimento na polia', SM, [S0, S1], 2.8, (.05, .40, .52, .92), {**SW, 'fw': .085, 'u': (-.02, -1, .30), 'el': (.5, 0, -1), 'eb': 6, 'tw': 150}, rig='grip', gear=ptower(.18, dtwo, .95), camera=(1, .22, .7))
nosso('0220', 'O original é com o tronco inclinado, entre duas polias.', [bent(40, 'Os cotovelos dobram e viram remada'), METADE('Os ombros sobem só até a metade', 'shoulders', .45), neck(26, .3, 'A cabeça vai para a frente')])

# --- 0355 elevação lateral de um braço, com o corpo reto
raise_('Elevação lateral unilateral', a=R1(LA), b=R1(LB), base={**SW, **REST}, held='L', camera=(-.5, .24, 1))
nosso('0355', 'O original é com o corpo inclinado, segurando um apoio.', [M('lado', 'O corpo inclina para o lado', 'torso', 'front', add(1, 0, side=14)), M('alto', 'O braço passa da altura do ombro', 'shoulders', 'home', add(1, 0, u=(0, .62, 0))), bent(45, 'O cotovelo dobra demais')])

# --- 0285 rosca alternada
curl('Rosca alternada', keys=alternate(*c(tw=(70, 4))), sec=5.2, times=ALT, **two_)
nosso('0285', 'O original sobe os dois braços juntos.', [M('cotovelo', 'O cotovelo vai para a frente', 'elbows', 'side', add(1, 0, u=(0, .35, .75))), swing(label='O corpo balança para ajudar'), METADE('A rosca para na metade', 'elbows')])

# --- 0259 flexão fechada no chão
pushup('Flexão fechada', 'tr ch.8 fd.6 co.4', wide=.165, low=.24, el=(.45, .1, -1), hand=dict(hy=12))
nosso('0259', 'O original é com as mãos no banco.', [M('sag', 'O quadril cai', 'hips', 'side', add(.5, 1, lean=-11, hf=-19, nod=-5)), M('abrir', 'Os cotovelos abrem', 'elbows', 'high', add(1, .3, el=(1.6, 0, .6))), METADE('A descida para na metade', 'elbows', .45, 'side')])

# --- 0364 rosca de punho de um braço, antebraço na coxa
wrist('Rosca de punho unilateral', 'fa', 2, 'dumbbell', 'L', keys=[dict(wrL=-42), dict(wrL=44)], base={'uR': (.20, -1, .30), 'ebR': 62, 'twR': 150}); on_bench(ALL[-1], 'bench-0', sit=True, z=-.34)
nosso('0364', 'O original é com os dois braços.', [METADE('O punho sobe só até a metade', 'wrists', .45), M('antebraco', 'O antebraço sai da coxa', 'elbows', 'side', add(1, 0, 'L', eb=24)), rapido('Deixar o halter cair', 'wrists')])

# --- 0411 agachamento em uma perna, um halter em cada mão
ex('Agachamento unilateral com halteres', 'q g.9 ad.4 hf.4', [dict(drop=.006, lean=4, hf=30, kb=10, ap=-8), dict(drop=.205, lean=40, hf=74, kb=6, ap=-8, u=(.20, -1, .02))], 4.4, LOWER, {**ONE_, **HANG, 'u': (.18, -1, .02)}, legL='fk', lf='w', root='balx', **DB)
nosso('0411', 'O original é sem carga.', [rotulo(knees(.36, 'R'), 'O joelho cai para dentro'), rotulo(back(28, .1), 'As costas arredondam'), METADE('A descida para na metade', 'hips', .55, 'side')])

# --- 2368 afundo estático sem carga
split('Afundo estático', 'q g.9 h.45 ad.4 ca.3', HIPS)
nosso('2368', 'O original é a posição parada, sem descer e subir.', [rotulo(knees(.36), 'Os joelhos caem para dentro'), tip(26, 'O tronco cai sobre a perna da frente'), half('O joelho de trás para alto demais', 'knees', .55, 'side', only=('drop',))])

# --- 1459 terra romeno, com os joelhos levemente dobrados
dumb('Levantamento terra romeno com halteres', HM, 64, .075, low=NEAR(.14))
COLUNA = M('coluna', 'A coluna arredonda', 'back', 'side', add(1, 0, bend=36, lean=-8, nod=-9))
nosso('1459', 'O original é com os joelhos quase estendidos.', [COLUNA, M('agachar', 'Os joelhos dobram e vira agachamento', 'knees', 'side', add(1, 0, lean=-20, drop=.065)), M('longe', 'Os halteres se afastam das pernas', 'arms', 'side', add(1, 0, u=(0, 0, .45)))])

# --- 3561 ponte com marcha: o quadril fica no alto e os pés se alternam
alto = down_(27); sobe = dict(alto, fyL=.52, fzL=-.10, fpL=-20, knL=(.05, 1, .1))
ex('Elevação de quadril com marcha', 'g h.7 co.6 hf.4', alt(alto, sobe), 5.0, ALT, {**BRIDGE, **PALMS}, rig='palm-flat', lift=0, gear=lambda g: g.mat(-1.45, .15), **ONBACK)
nosso('3561', 'O original mantém uma perna no alto e sobe o quadril.', [M('cair', 'O quadril cai quando o pé sobe', 'hips', 'side', add(1, 0, lean=14)), M('girar', 'O quadril inclina para um lado', 'hips', 'home', add(1, 0, pturn=9)), rapido('Marchar depressa demais', 'hips')])

# --- 0130 extensão de quadril com as costas no banco, sem carga
thrust('Extensão de quadril no banco', GM, ACROSS, keys=[{**th(-34), 'u': (.95, -.16, -.02), 'el': (.2, -.72, .73)}, {**th(0), 'u': (.95, -.12, -.11)}], af='c')
nosso('0130', 'O original é na máquina, deitado de bruços.', [half('O quadril para baixo demais', 'hips', .5, 'side'), M('arquear', 'A lombar arqueia no alto', 'back', 'side', add(1, 0, bend=-20, nod=26)), rapido('Subir no impulso', 'hips')])

# --- 1373 panturrilha no chão, com os dois pés e uma mão no apoio
ex('Panturrilha em pé sem carga', 'ca', [dict(fp=0, drop=-1.), dict(fp=36, drop=-1.)], 3.0, (.05, .40, .52, .93), {**EDGE, 'hip': (0, 0, .03), **POLE, 'h': (.35, 1.18, .20), 'uL': LOOSE['u'], 'elL': LOOSE['el'], 'ebL': 14, 'twL': 72}, root='high', armR='ik', hand='w', soft=True, rig='grip', gear=rail, camera=(1, .2, .55))
nosso('1373', 'O original é em uma perna, no degrau.', [half('Os calcanhares sobem só até a metade', 'feet', .45, 'side'), M('tronco', 'O corpo balança para a frente', 'torso', 'side', add(1, 0, lean=18)), rapido('Repetições rápidas, no impulso', 'feet')])

# --- 0464 prancha alta com rotação: um braço vai ao teto, os pés e o quadril ficam firmes
prancha = dict(PLK, fl=1); sai = dict(prancha, flL=0, hL=(.46, .16, .12), thL=(0, .1, 1), elL=(.5, .5, -.8), twist=-18, look=-8, lean=74, hip=(0, .42, -.195)); teto = tosky(dict(prancha, twist=-46, look=-22, lean=67, hip=(0, .44, -.195)), 'L')
SAI, TETO = alt(prancha, sai)[2], alt(prancha, teto)[2]
ex('Prancha frontal com rotação', 'co ob.9 fd.5 g.3', [prancha, sai, teto, teto, sai, prancha, SAI, TETO, TETO, SAI], 8.0, [0, .11, .22, .30, .40, .50, .61, .72, .80, .90], SB, flow=True, **NO_CHAO)
nosso('0464', 'O original é a prancha parada, nos antebraços.', [M('sag', 'O quadril cai', 'hips', 'side', add(1, 1, hip=(0, -.07, 0), bend=-6)), M('bracos', 'Só o braço sobe, o tronco não gira', 'torso', 'home', lambda K, w: [k.update(twist=.2 * num(k['twist']), pturn=.2 * num(k['pturn'])) for k in K]), rapido('Girar no impulso')])

# --- 3544 prancha lateral com o antebraço no banco
INCLINA = 54.
def banco_lateral(g):
    e, w = g.at('elbowL'), g.at('wristL'); c = (e + w) / 2; g.box([.45, .006, .05], [.70, .012, .70], BLUE, .005); y = g.skin(('fore0L', 'fore1L', 'fore2L'))[:, 1].min() + .006; g.slab([c[0] - .06, y, c[2]], UP_, (.32, 1.10, .08))
    for s in (-1, 1): g.beam([c[0] - .06, 0, c[2] + s * .40], [c[0] - .06, y - .07, c[2] + s * .40], .05); g.box([c[0] - .06, .02, c[2] + s * .40], [.42, .04, .05])
sidep('Prancha lateral com apoio elevado', 'ob co.9 ab.5 g.4', [dict(pside=INCLINA), dict(pside=INCLINA, side=-1.5)], base=dict(UPARM, pin=(.62, .122, 0)), gear=banco_lateral)
nosso('3544', 'O original é com o antebraço no chão.', [M('sag', 'O quadril cai', 'hips', 'front', add(1, 1, side=-16, pside=9)), neck(30, 1., 'A cabeça vai para a frente')])

# --- 0873 abdominal invertido com o cabo da polia baixa preso nos tornozelos
def cabo_nos_pes(g):
    matf()(g); p = g.tower(1.25, .30, back=1); g.cuff('L'); g.cuff('R'); g.cable(p, lambda i: (g.limb('L', .92, 0, i) + g.limb('R', .92, 0, i)) / 2)
floor('Abdominal invertido na polia', 'co hf.4', [dict(hf=176, kb=92, lean=-84), dict(hf=214, kb=108, lean=-128, bend=44)], 3.4, REP, {'ha': 1, 'ap': 10, **MAOS_NO_CHAO, 'u': (.22, -1, -.05), 'pin': (0, .042, -.95)}, cabo_nos_pes, root='pin', rig='palm-flat', at='back', axes=(0, 1, 1), **LEGF)
nosso('0873', 'O original é sem cabo.', [half('O quadril quase não sai do chão', 'hips', .4, 'side'), M('neck', 'O queixo vai ao peito', 'neck', 'side', add(1, .5, nod=34)), rapido('Balançar as pernas', 'hips')])

# --- 0243 rotação de tronco, mãos na altura do peito do começo ao fim
def maos(x, z=.46): return dict(hL=(-x, 1.25, z), hR=(x, 1.34, z))
ex('Rotação de tronco na polia', 'ob co.9 fd.4 la.3', [dict(maos(.50), twist=46, look=6), dict(maos(0, .62)), dict(maos(-.46), twist=-46, look=-6)], 3.8, [(0, 0), (.05, 0), (.24, 1), (.43, 2), (.53, 2), (.74, 1), (.95, 0), (1, 0)], {'fw': .13, 'fo': 12, 'kn': (.25, 0, 1), 'th': (0, 1, 0), 'el': (.8, -.6, -.3), 'drop': .03},
   arm='ik', hand='w', soft=True, far=.93, root='high', rig='grip', gear=cabo_ao_lado(1.56), camera=(-.35, .24, 1))
nosso('0243', 'O original termina com as mãos no quadril.', [M('bracos', 'Só os braços se movem', 'torso', 'home', lambda K, w: [k.update(twist=.15 * num(k['twist'])) for k in K]), M('curva', 'As costas curvam', 'back', 'side', add(1, 1, bend=26, nod=9)), rapido('Voltar solto')])

# --- 0635 abdominal oblíquo, pés no chão
floor('Abdominal oblíquo no solo', 'ob co.9', alt(dict(bend=0, lean=-87), dict(bend=36, lean=-86, nod=12, twist=26)), 5.0, ALT, {**FEET, **HEAD})
nosso('0635', 'O original é com as pernas no ar, pedalando.', [M('neck', 'As mãos puxam o pescoço', 'neck', 'side', add(1, .2, nod=34)), METADE('As omoplatas não saem do chão', 'torso', .4, 'side'), rapido('Subir no impulso')])

# --- 1352 extensão lombar no solo, braços ao lado do corpo, pernas no chão
ex('Extensão lombar no solo', 'lb g.6 h.4 ub.4', [dict(nod=-4), dict(bend=-24, nod=-8)], 3.6, (.06, .38, .54, .92), {**SUP, 'u': (.20, -1, -.04), 'el': (1, 0, .1), 'eb': 8, 'tw': 90}, root='rest', on=('pelvis', 'thigh'), leg='fk', af='c', camera=(1, .25, .4), gear=lambda g: g.mat(-1.0, 1.15))
nosso('1352', 'O original empurra o chão com as mãos.', [M('neck', 'A cabeça joga para trás', 'neck', 'side', add(1, .3, nod=-34)), M('pernas', 'As pernas saem do chão', 'hips', 'side', add(1, 0, hf=-18)), rapido('Subir no impulso', 'back')])

# --- 1774 prancha lateral abrindo a perna de cima
sidep('Prancha lateral com abdução', 'ab ob.9 co.7 g.6', [dict(haR=2), dict(haR=34)], 3.4, REP, UPARM)
nosso('1774', 'O original levanta um halter, e não a perna.', [M('sag', 'O quadril cai', 'hips', 'front', add(1, 1, side=-16, pside=9)), half('A perna abre só até a metade', 'hips', .45), M('girar', 'O quadril gira para trás', 'hips', 'home', add(1, 0, pturn=-15))])
