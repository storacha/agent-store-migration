/**
 * Query Consumer Table to get space ownership (space -> customer mapping)
 */
import { PutItemCommand, BatchWriteItemCommand } from '@aws-sdk/client-dynamodb'
import { config } from '../../config.js'
import { getDynamoClient } from '../dynamo-client.js'
import { getErrorMessage } from '../error-utils.js'
import { toDynamoAttributes } from '../index-entry.js'
/**
 * Insert an entry into the Agent Index table
 * @param {import('../index-entry.js').IndexEntry} entry
 */
export async function putAgentIndexEntry(entry) {
  const dynamoClient = getDynamoClient()
  const attributes = toDynamoAttributes(entry)

  const command = new PutItemCommand({
    TableName: config.tables.agentIndex,
    Item: attributes,
    // Only insert if the item doesn't already exist
    ConditionExpression: 'attribute_not_exists(taskkind) AND attribute_not_exists(identifier)',
  })

  try {
    await dynamoClient.send(command)
  } catch (error) {
    // Ignore ConditionalCheckFailedException - item already exists
    // @ts-ignore - error is unknown but we check the name property
    if (error?.name === 'ConditionalCheckFailedException') {
      console.warn(`Agent index entry already exists: ${JSON.stringify(attributes)}`)
      return // Skip duplicate
    }
    throw new Error(
      `Failed to put agent index entry: ${getErrorMessage(error)}`
    )
  }
}

/**
 * Consume agent index entries and write them to DynamoDB in batches
 * @param {AsyncGenerator<import('../index-entry.js').IndexEntry>} entries
 * @returns {Promise<{ processed: number, failed: number }>}
 */
export async function consumeAgentIndexEntries(entries) {
  const dynamoClient = getDynamoClient()
  const tableName = config.tables.agentIndex
  const BATCH_SIZE = 25
  const MAX_CONCURRENT_FLUSHES = 100

  let processed = 0
  let failed = 0

  /**
   * Flush the current batch to DynamoDB
   * @param {import('../index-entry.js').IndexEntry[]} items
   */
  const flushBatch = async (items) => {
    if (items.length === 0) return

    const command = new BatchWriteItemCommand({
      RequestItems: {
        [tableName]: items.map((entry) => ({
          PutRequest: {
            Item: toDynamoAttributes(entry),
          },
        })),
      },
    })

    try {
      const response = await dynamoClient.send(command)

      if (
        response.UnprocessedItems &&
        response.UnprocessedItems[tableName]?.length > 0
      ) {
        const unprocessedCount = response.UnprocessedItems[tableName].length
        console.warn(
          `${unprocessedCount} items were not processed in batch, will retry`
        )
        failed += unprocessedCount

        for (const item of response.UnprocessedItems[tableName]) {
          if (!item.PutRequest?.Item) continue

          try {
            const retryCommand = new PutItemCommand({
              TableName: tableName,
              Item: item.PutRequest.Item,
              // Only insert if the item doesn't already exist
              ConditionExpression: 'attribute_not_exists(taskkind) AND attribute_not_exists(identifier)',
            })
            await dynamoClient.send(retryCommand)
            processed++
            failed--
          } catch (error) {
            // @ts-ignore - error is unknown but we check the name property
            if (error.name === 'ConditionalCheckFailedException') {
              // Item already exists, count as processed
              processed++
              failed--
            } else {
              console.error(`Failed to retry item: ${getErrorMessage(error)}`)
            }
          }
        }
      }

      processed += items.length
      if (processed % 100 === 0) {
        console.log(`Processed ${processed} items so far...`)
      }
    } catch (error) {
      console.error(`Failed to write batch: ${getErrorMessage(error)}`)
      failed += items.length
    }
  }

  /** @type {import('../index-entry.js').IndexEntry[]} */
  let batch = []
  /** @type {Set<Promise<void>>} */
  const inflightFlushes = new Set()

  for await (const entry of entries) {
    batch.push(entry)

    if (batch.length >= BATCH_SIZE) {
      // Create a copy of the batch for the flush operation
      const batchToFlush = batch
      batch = []

      // Start the flush operation
      const flushPromise = flushBatch(batchToFlush).finally(() => {
        inflightFlushes.delete(flushPromise)
      })
      inflightFlushes.add(flushPromise)

      // If we hit the concurrency limit, wait for one to complete
      if (inflightFlushes.size >= MAX_CONCURRENT_FLUSHES) {
        await Promise.race(inflightFlushes)
      }
    }
  }

  // Flush any remaining items
  if (batch.length > 0) {
    const flushPromise = flushBatch(batch).finally(() => {
      inflightFlushes.delete(flushPromise)
    })
    inflightFlushes.add(flushPromise)
  }

  // Wait for all remaining flushes to complete
  if (inflightFlushes.size > 0) {
    await Promise.all(inflightFlushes)
  }

  return { processed, failed }
}
