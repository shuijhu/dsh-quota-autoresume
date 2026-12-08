// Check which --dsw-* tokens the shipped web bundle actually defines.
const fs = require('fs')
const path = require('path')

const assets = 'D:/Programs/DeepSeek Harness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets'
const files = fs.readdirSync(assets).filter(name => name.endsWith('.css'))
const tokens = new Set()
for (const file of files) {
  const text = fs.readFileSync(path.join(assets, file), 'utf8')
  for (const match of text.matchAll(/(--dsw-[a-z0-9-]+)\s*:/g)) tokens.add(match[1])
}

const wanted = process.argv.slice(2)
if (wanted.length) {
  for (const name of wanted) {
    console.log(`${tokens.has(name) ? 'DEFINED  ' : 'MISSING  '} ${name}`)
  }
} else {
  console.log([...tokens].sort().join('\n'))
}
console.log(`\ntotal tokens in bundle css: ${tokens.size}`)
