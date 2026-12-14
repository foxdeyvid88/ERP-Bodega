// Íconos de la PWA a partir del logo oficial de SYNTECH (public/syntech-logo.png).
import sharp from 'sharp'
const src = new URL('../public/syntech-logo.png', import.meta.url).pathname
for (const s of [192, 512]) await sharp(src).resize(s, s).png().toFile(new URL(`../public/icon-${s}.png`, import.meta.url).pathname)
