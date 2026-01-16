/**
 * Centralized DynamoDB Client
 *
 * Provides a cached DynamoDB Client instance that can be reused
 * across all table operations to avoid creating multiple connections.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { config } from '../config.js'

/**
 * Cached DynamoDB Client instance
 * @type {DynamoDBClient | null}
 */
let cachedClient = null

/**
 * Get or create DynamoDB Client
 *
 * Returns a cached instance to avoid creating multiple connections.
 * The Document Client automatically handles marshalling/unmarshalling
 * between JavaScript types and DynamoDB types.
 *
 * @returns {DynamoDBClient}
 */
export function getDynamoClient() {
  if (!cachedClient) {
    const credentials =
      config.aws.accessKeyId && config.aws.secretAccessKey
        ? {
            accessKeyId: config.aws.accessKeyId,
            secretAccessKey: config.aws.secretAccessKey,
          }
        : undefined

    cachedClient = new DynamoDBClient({
      region: config.aws.region,
      credentials,
    })
  }

  return cachedClient
}

/**
 * Reset the cached client (useful for testing)
 */
export function resetClient() {
  cachedClient = null
}
