import sharp from 'sharp'
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const source = process.argv[2]
if (!source)
  throw new Error(
    'Usage: node apps/web/scripts/optimize-images.mjs /path/to/formlane-assets',
  )
const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(
  await readFile(path.join(web, 'scripts/image-sources.json'), 'utf8'),
)
let original = 0,
  optimized = 0,
  count = 0
async function convert(input, destination, widths) {
  const file = path.join(source, input)
  const info = await sharp(file).metadata()
  original += (await stat(file)).size
  await mkdir(path.dirname(destination), { recursive: true })
  for (const [suffix, width] of widths) {
    const output = `${destination}${suffix}.webp`
    await sharp(file)
      .rotate()
      .resize({ width: Math.min(width, info.width), withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(output)
    optimized += (await stat(output)).size
    count++
  }
}
for (const [slug, [main, model]] of Object.entries(manifest.products)) {
  const dir = path.join(web, 'public/images/products', slug)
  await convert(main, path.join(dir, 'main'), [
    ['-400', 400],
    ['-800', 800],
    ['', 1200],
  ])
  if (model)
    await convert(model, path.join(dir, 'model'), [
      ['-400', 400],
      ['-800', 800],
      ['', 1000],
    ])
}
for (const [name, file] of Object.entries(manifest.editorial))
  await convert(file, path.join(web, 'public/images/editorial', name), [
    ['-800', 800],
    ['', 1600],
  ])
console.log(
  `Source: ${(original / 1024 / 1024).toFixed(1)} MiB; optimized: ${(optimized / 1024 / 1024).toFixed(1)} MiB across ${count} WebP files`,
)

await writeFile(
  path.join(web, 'src/image-manifest.json'),
  JSON.stringify(
    Object.fromEntries(
      Object.entries(manifest.products).map(([slug, [, model]]) => [
        slug,
        Boolean(model),
      ]),
    ),
    null,
    2,
  ) + '\n',
)
