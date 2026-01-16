import { listAgentIndexEntries } from './lib/stores/agent-index.js'
import { config } from './config.js'
import { consumeAgentIndexEntries } from './lib/tables/agent-index.js'

async function main() {
  console.log(
    `Starting Agent Index migration to table: ${config.tables.agentIndex}`
  )

  let count = 0

  try {
    await consumeAgentIndexEntries(listAgentIndexEntries())
    console.log(`Migration complete. Total entries migrated: ${count}`)
  } catch (err) {
    console.error('Migration failed:', err)
    process.exit(1)
  }
}

main()
