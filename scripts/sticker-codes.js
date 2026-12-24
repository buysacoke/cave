// Writes stickers.csv (code,url) for the sticker printer.
// Usage: npm run stickers -- 300        (codes 001 to 300)
//        npm run stickers -- 301 500    (codes 301 to 500, for a reorder)
import { writeFileSync } from 'node:fs'

const [a, b] = process.argv.slice(2).map(Number)
const from = b ? a : 1
const to = b || a || 300
const rows = ['code,url']
for (let i = from; i <= to; i++) {
  const code = String(i).padStart(3, '0')
  rows.push(`${code},https://buysacoke.com/cave/?b=${code}`)
}
writeFileSync('stickers.csv', rows.join('\n') + '\n')
console.log(`Wrote stickers.csv with codes ${String(from).padStart(3, '0')} to ${String(to).padStart(3, '0')}`)
