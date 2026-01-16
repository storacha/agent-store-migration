/**
 * Configuration for the legacy spaces migration tool
 */
import dotenv from 'dotenv'

// Load environment-specific .env file based on STORACHA_ENV
const envFile =
  process.env.STORACHA_ENV === 'production'
    ? '.env-production'
    : process.env.STORACHA_ENV === 'staging'
    ? '.env-staging'
    : process.env.STORACHA_ENV === 'forge-prod'
    ? '.env-forge-prod'
    : '.env-development'

console.log('Loading environment-specific .env file:', envFile)
dotenv.config({ path: envFile, override: true })

import * as Signer from '@ucanto/principal/ed25519'
import { DID } from '@ucanto/core'
import { multiaddr } from '@multiformats/multiaddr'
import { peerIdFromString } from '@libp2p/peer-id'
import * as Proof from '@storacha/client/proof'

/**
 * Environment-specific defaults
 * @type {Record<string, {
 *  region: string,
 *  tablePrefix: string,
 *  agentIndexInventoryBucket: string,
 *  agentIndexInventoryPrefix: string,
 * }>}
 */
const ENVIRONMENTS = {
  production: {
    region: 'us-west-2',
    tablePrefix: 'prod-w3infra',
    agentIndexInventoryBucket: 'invocation-store-prod-inventory',
    agentIndexInventoryPrefix: 'invocation-store-prod-0/ListEverything/data',
  },
  'forge-prod': {
    agentIndexInventoryBucket: 'forge-prod-invocation-store-inventory',
    agentIndexInventoryPrefix:
      'forge-prod-upload-api-invocation-store-0/ListEverything/data',
    region: 'us-west-2',
    tablePrefix: 'forge-prod-upload-api',
  },
  staging: {
    region: 'us-east-2',
    tablePrefix: 'staging-w3infra',
    agentIndexInventoryBucket: 'invocation-store-staging-inventory',
    agentIndexInventoryPrefix: 'invocation-store-staging-0/ListEverything/data',
  },
}

/**
 * Get current environment from ENV var or default to production
 */
const getEnvironment = () => {
  const env = process.env.STORACHA_ENV || 'staging'
  if (!ENVIRONMENTS[env]) {
    throw new Error(
      `Invalid STORACHA_ENV: ${env}. Must be 'production' or 'staging'`
    )
  }
  return ENVIRONMENTS[env]
}

const env = getEnvironment()

export const config = {
  environment: process.env.STORACHA_ENV || 'staging',

  aws: {
    region: process.env.AWS_REGION || env.region,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },

  tables: {
    agentIndex:
      process.env.AGENT_INDEX_TABLE_NAME || `${env.tablePrefix}-agent-index`,
  },

  addresses: {},

  services: {},

  queues: {},

  storage: {
    agentIndexInventoryBucket:
      process.env.AGENT_INDEX_INVENTORY_BUCKET || env.agentIndexInventoryBucket,
    agentIndexInventoryPrefix:
      process.env.AGENT_INDEX_INVENTORY_PREFIX || env.agentIndexInventoryPrefix,
    agentIndexConvertedInventoryKey:
      process.env.AGENT_INDEX_CONVERTED_INVENTORY_KEY ||
      'converted-agent-index.csv',
  },

  migration: {
    batchSize: parseInt(process.env.BATCH_SIZE || '100', 10),
    maxConcurrency: parseInt(process.env.MAX_CONCURRENCY || '10', 10),
    dryRun: process.env.DRY_RUN === 'true',
  },

  credentials: {},

  admin: {},

  encryption: {},
}

/**
 * Validate required configuration
 */
export function validateConfig() {
  const required = [['AWS_REGION', config.aws.region]]

  const missing = required.filter(([, value]) => !value).map(([name]) => name)

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`
    )
  }
}
