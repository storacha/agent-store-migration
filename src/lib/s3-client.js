/**
 * @import { NodeJsClient } from '@smithy/types'
 */

import { S3Client } from '@aws-sdk/client-s3'
import { config } from '../config.js'

/**
 * Cached S3 clients
 * @type {NodeJsClient<S3Client> | null}
 */
let cachedS3Client = null

/**
 * Get or create S3 client for AWS S3
 * Caches the client to avoid creating multiple connections
 */
export function getS3Client() {
  if (!cachedS3Client) {
    cachedS3Client = /** @type {NodeJsClient<S3Client>} */ (
      new S3Client({
        region: config.aws.region,
        credentials: config.aws.accessKeyId
          ? {
              accessKeyId: config.aws.accessKeyId,
              secretAccessKey: config.aws.secretAccessKey || '',
            }
          : undefined,
      })
    )
  }
  return cachedS3Client
}
