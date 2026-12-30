# Gera os ícones do app. Ferramenta de autor, não faz parte do app.
#
# Desenho: a vaca malhada fazendo bíceps da etapa 14, a mesma que aparece no
# selo do cabeçalho, sobre fundo tinta. A grade veio de uma imagem que o
# usuário escolheu, redesenhada célula a célula e depois retocada por ele à
# mão num editor de pixels. Substituiu a cabeça de 16 por 14 da etapa 13.
#
# A grade abaixo é a mesma que está no SVG de index.html. Se mudar aqui, rode
# o script e cole no index.html os três caminhos que ele imprime no fim, um
# por cor. Legenda: '.' fundo, 'w' creme, 'o' laranja, 'p' rosado. O fundo
# não é desenhado: aqui é o fundo do ícone, no cabeçalho é o selo em tinta.
#
# O lado da célula é inteiro e a figura é centralizada, senão a borda do pixel
# cai no meio de um pixel de tela e o desenho sai borrado. É por isso que o
# tamanho pedido é aproximado e o antisserrilhado fica desligado.
#
# As cores são os tokens de styles.css. Se a paleta mudar lá, mude aqui e rode
# o script de novo.
#
# Uso: powershell -File scripts/gerar-icones.ps1

Add-Type -AssemblyName System.Drawing

$destino = Join-Path $PSScriptRoot '..\icones'
if (-not (Test-Path $destino)) { New-Item -ItemType Directory -Force $destino | Out-Null }

$GRADE = @(
  '.........................w.....................',
  '.............w............w....................',
  '............ww............ww...................',
  '............ww...........www...................',
  '............www.wwww.....ww....................',
  '.............ww................................',
  '................ooooooooooo.ppp................',
  '..........ppp..oooooooooooo.p..p..........o....',
  '........pp...p.oooooooooooo.p.p...........o....',
  '........pp...p.o............pp...........o.....',
  '..........ppp..ww..wwwww..w....................',
  '..............www.w.www.w.w.................oo.',
  '.o............wwww..www...w...............oo...',
  '..o............wwwwwwwwwww.....................',
  '...o............www.ppppppp......wwww..........',
  '................ww.ppppppppp....wwwwww.....o...',
  '.oo.............w.pp..ppp..pp...wwwwww......oo.',
  '...oo...........w.pp..ppp..pp....wwwwww........',
  '................w.ppppppppppp.......www........',
  '..oo..........ww..pp.......p.......wwww........',
  '.o............www..ppppppp.........wwwww.......',
  '..........wwwwwwww..pppppp.www.ww..wwwww.......',
  '.........wwww..wwwww......wwwwwwww.wwwww.......',
  '........www......wwwwwwwwwwwwwwwww.wwwww.......',
  '........www......wwwwwww.wwww..wwwwwwwww.......',
  '........www......wwwwww..wwwww.wwwwwwwww.......',
  '.......wwww......wwwww.....www.wwwwwwww........',
  '.......wwwww.....wwww.......ww..wwww...........',
  '......wwww.ww..wwwww.........w.................',
  '......wwwww...wwwww..........w.................',
  '......wwwwwww..wwwww.........w.................',
  '.......wwwwwwww.wwwww.......w..................',
  '........wwwwwwww.wwwww.....ww..................',
  '...........wwwww.wwwwww..wwww..................',
  '.............www.wwwwwwwwwwww..................',
  '.....................oooo......................'
)

$FUNDO = '#17161a'
$CORES = @{ 'w' = '#f7f2e7'; 'o' = '#de5b26'; 'p' = '#eba27f' }

function New-Icone {
  param([string]$Arquivo, [int]$Tamanho, [double]$Escala)

  $colunas = $GRADE[0].Length
  $linhas  = $GRADE.Count

  # Lado da célula em pixels inteiros, o maior que cabe na escala pedida. A
  # escala é medida na largura, que é o lado maior da grade.
  $lado = [Math]::Floor($Tamanho * $Escala / $colunas)
  if ($lado -lt 1) { $lado = 1 }
  $x0 = [Math]::Round(($Tamanho - $lado * $colunas) / 2.0)
  $y0 = [Math]::Round(($Tamanho - $lado * $linhas) / 2.0)

  $bmp = New-Object System.Drawing.Bitmap($Tamanho, $Tamanho)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml($FUNDO))

  $pinceis = @{}
  foreach ($k in $CORES.Keys) {
    $pinceis[$k] = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($CORES[$k]))
  }

  # Um retângulo por sequência da mesma cor na linha. Como o lado é inteiro,
  # as sequências encostam sem emenda visível.
  for ($y = 0; $y -lt $linhas; $y++) {
    $linha = $GRADE[$y]
    $x = 0
    while ($x -lt $colunas) {
      $c = [string]$linha[$x]
      $ini = $x
      while ($x -lt $colunas -and [string]$linha[$x] -ceq $c) { $x++ }
      if ($pinceis.ContainsKey($c)) {
        $g.FillRectangle($pinceis[$c], [int]($x0 + $ini * $lado), [int]($y0 + $y * $lado), [int](($x - $ini) * $lado), [int]$lado)
      }
    }
  }

  $caminho = Join-Path $destino $Arquivo
  $bmp.Save($caminho, [System.Drawing.Imaging.ImageFormat]::Png)
  foreach ($p in $pinceis.Values) { $p.Dispose() }
  $g.Dispose(); $bmp.Dispose()
  Write-Output ("gerado: " + $caminho + "  celula de " + $lado + " px")
}

# O caminho SVG de uma cor, na forma usada no index.html: um retângulo de
# altura 1 por sequência daquela cor em cada linha.
function Get-CaminhoSvg {
  param([string]$Cor)
  $sb = New-Object System.Text.StringBuilder
  for ($y = 0; $y -lt $GRADE.Count; $y++) {
    $linha = $GRADE[$y]
    $x = 0
    while ($x -lt $linha.Length) {
      if ([string]$linha[$x] -ceq $Cor) {
        $ini = $x
        while ($x -lt $linha.Length -and [string]$linha[$x] -ceq $Cor) { $x++ }
        $n = $x - $ini
        [void]$sb.Append("M$ini $($y)h$($n)v1h-$($n)z")
      } else { $x++ }
    }
  }
  return $sb.ToString()
}

# A escala menor do maskable mantém a figura inteira dentro do círculo de
# recorte do Android, que tem 80% do lado: com célula de 6 px a diagonal da
# grade mede 355 px, contra 410 do círculo.
New-Icone -Arquivo 'icon-192.png'          -Tamanho 192 -Escala 0.86
New-Icone -Arquivo 'icon-512.png'          -Tamanho 512 -Escala 0.86
New-Icone -Arquivo 'icon-maskable-512.png' -Tamanho 512 -Escala 0.56

Write-Output ''
Write-Output 'Caminhos para o SVG do index.html:'
Write-Output ('m-creme   ' + (Get-CaminhoSvg 'w'))
Write-Output ('m-laranja ' + (Get-CaminhoSvg 'o'))
Write-Output ('m-rosado  ' + (Get-CaminhoSvg 'p'))
