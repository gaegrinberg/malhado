/* Empacota o player 3D e o three.js em lib/player3d.js, um módulo ES só.
   Ferramenta de autor: o resultado é versionado e o app nunca executa isto.

     cd scripts/player3d
     npm ci
     npm run build
*/
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const aqui = fileURLToPath(new URL('.', import.meta.url))

const { metafile } = await build({
  absWorkingDir: aqui,
  entryPoints: ['src/player.ts'],
  outfile: '../../lib/player3d.js',
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  /* Os avisos completos estão em licencas/. O cabeçalho mantém os autores
     junto do código, que é o que a licença MIT pede. */
  legalComments: 'none',
  banner: {
    js: `/*! Gerado por scripts/player3d/empacotar.mjs. Não editar à mão.
 * Player adaptado de cihataykas/talktofit-3d-exercises, MIT License,
 * Copyright (c) 2026 Mustafa Cihat Aykaş. Texto em licencas/talktofit-3d-exercises.txt.
 * three.js, MIT License, Copyright © 2010-2026 three.js authors. Texto em licencas/three.txt.
 */`
  },
  charset: 'utf8',
  metafile: true
})

for (const [arquivo, { bytes }] of Object.entries(metafile.outputs)) {
  console.log(arquivo, Math.round(bytes / 1024) + ' KB')
}
