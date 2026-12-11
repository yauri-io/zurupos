import { Type } from 'typebox'
import { DateTime, Money, Nullable, Qty } from '../../http/schemas.js'

export const IMPORT_CONSUMES = ['multipart/form-data']
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const SheetKey = Type.Enum(['bahan', 'menu', 'pilihan', 'efek', 'resep'])
const Entity = Type.Enum([
  'ingredients',
  'stock_in',
  'categories',
  'items',
  'groups',
  'options',
  'recipes',
  'effects',
])

// A problem in the file: sheet, spreadsheet row and column header where known.
// `code` is translated by the dashboard; `params` fill its placeholders.
const Issue = Type.Object({
  sheet: Nullable(SheetKey),
  row: Nullable(Type.Integer()),
  column: Nullable(Type.String()),
  code: Type.String(),
  params: Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()])),
})

const Summary = {
  sheets: Type.Array(
    Type.Object({
      sheet: SheetKey,
      rows: Type.Integer(),
      errors: Type.Integer(),
      entities: Type.Array(
        Type.Object({
          entity: Entity,
          create: Type.Integer(),
          update: Type.Integer(),
          unchanged: Type.Integer(),
        }),
      ),
    }),
  ),
  errors: Type.Array(Issue),
  warnings: Type.Array(Issue),
}

const Line = Type.Object({ name: Type.String(), qty: Qty })

export const PreviewResponse = Type.Object({
  file_name: Type.String(),
  hash: Type.String(),
  ok: Type.Boolean(),
  // This exact file was applied before (its stock-in would be added again).
  already_applied_at: Nullable(DateTime),
  ...Summary,
  recipe_changes: Type.Array(
    Type.Object({ item: Type.String(), before: Nullable(Type.Array(Line)), after: Type.Array(Line) }),
  ),
  stock_in: Type.Array(Type.Object({ ingredient: Type.String(), qty: Qty, total_cost: Money })),
})

export const ApplyResponse = Type.Object({
  applied: Type.Literal(true),
  file_name: Type.String(),
  hash: Type.String(),
  ...Summary,
})
