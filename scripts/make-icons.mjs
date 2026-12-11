import sharp from 'sharp'
import { readFileSync } from 'node:fs'
const svg = readFileSync(new URL('../public/icon.svg', import.meta.url))
for (const s of [192, 512]) await sharp(svg).resize(s, s).png().toFile(new URL(`../public/icon-${s}.png`, import.meta.url).pathname)
