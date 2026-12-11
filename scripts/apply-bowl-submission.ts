import { writeFile } from 'node:fs/promises'
import { parseBowlSubmission } from '../src/bowlSubmission.ts'

const OUTPUT = new URL('../src/data/bowl-submission-2026.json', import.meta.url)

const file = parseBowlSubmission(JSON.parse(process.env.PAYLOAD ?? ''))
await writeFile(OUTPUT, `${JSON.stringify(file, null, 2)}\n`)
console.log(`Published the 2026 bowl card from ${file.savedAt}.`)
