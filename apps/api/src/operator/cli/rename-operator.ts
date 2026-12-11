// Sets an operator's display name, the name shop owners see on Zuru support's
// changes (SPEC §20.3, D-106), without touching the password or the
// authenticator key. Runs as the migration role, like create-operator:
//   OWNER_DATABASE_URL=… node dist/operator/cli/rename-operator.js you@example.com "Dewi"
import { required } from '../../config/env.js'
import { createDb } from '../../db/kysely.js'
import { OPERATOR_NAME_MAX, renameOperator } from '../accounts.js'

const [email = '', name = ''] = process.argv.slice(2)
if (!email || !name) {
  console.error('Usage: rename-operator.js <email> <name>')
  process.exit(2)
}
const db = createDb(required(process.env, 'OWNER_DATABASE_URL'), 1, () => {})
try {
  const result = await renameOperator(db, email, name)
  if (result === 'invalid_name') {
    console.error(`The name must be 1–${OPERATOR_NAME_MAX} characters.`)
    process.exitCode = 2
  } else if (result === 'unknown_email') {
    console.error(`No operator with the email ${email.trim().toLowerCase()}.`)
    process.exitCode = 1
  } else {
    console.log(`Operator ${email.trim().toLowerCase()} is now shown to shops as "${name.trim()}".`)
  }
} finally {
  await db.destroy()
}
