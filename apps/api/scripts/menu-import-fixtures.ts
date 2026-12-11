// Writes the .xlsx fixtures the dashboard e2e uploads (SPEC §20.6):
// the Kopi Demo menu, and the same with one unknown ingredient in Resep.
// Run: pnpm --filter @zurupos/api exec tsx scripts/menu-import-fixtures.ts
import { writeFileSync } from 'node:fs'
import { demoSheets } from '../src/domain/menu-import/template.js'
import { writeWorkbook } from '../src/xlsx/write.js'

const out = new URL('../../dashboard/e2e/fixtures/', import.meta.url)
writeFileSync(new URL('kopi-demo.xlsx', out), writeWorkbook(demoSheets()))
const bad = demoSheets()
bad.find((s) => s.name === 'Resep')?.rows.push(['Croissant', 'Mentega', { decimal: '10' }])
writeFileSync(new URL('kopi-demo-bad.xlsx', out), writeWorkbook(bad))
