/**
 * Delegation table operations for storing space delegations
 *
 * Stores delegations in DynamoDB for indexing and S3/R2 for content.
 * Simplified version for migration - only supports putMany for now.
 */
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { config } from '../../config.js'
import { toIndexEntry, toCSVAttributes } from '../index-entry.js'
import { getErrorMessage } from '../error-utils.js'
import { getS3Client } from '../s3-client.js'

/**
 * List all Agent Index entries from S3/R2
 * @returns {AsyncGenerator<import('../index-entry.js').IndexEntry>}
 */
export async function* listAgentIndexEntries() {
  const bucketName = config.storage.agentIndexInventoryBucket
  const prefix = config.storage.agentIndexInventoryPrefix
  const client = getS3Client()
  /** @type {string | undefined} */
  let continuationToken = undefined
  /** @type {Promise<import('@aws-sdk/client-s3').ListObjectsV2CommandOutput> | null} */
  let nextPagePromise = null

  // Start listing the inventory files
  const command = new ListObjectsV2Command({
    Bucket: bucketName,
    Prefix: prefix,
    ContinuationToken: continuationToken,
  })
  nextPagePromise = client.send(command)

  do {
    // Wait for the current page to complete
    /** @type {import('@aws-sdk/client-s3').ListObjectsV2CommandOutput} */
    const response = await nextPagePromise

    // Start fetching the next page immediately if there is one
    if (response.IsTruncated && response.NextContinuationToken) {
      continuationToken = response.NextContinuationToken
      /** @type {ListObjectsV2Command} */
      const nextCommand = new ListObjectsV2Command({
        Bucket: bucketName,
        ContinuationToken: continuationToken,
      })
      nextPagePromise = client.send(nextCommand)
    } else {
      continuationToken = undefined
      nextPagePromise = null
    }

    // Yield entries from the current page while next page loads
    if (response.Contents) {
      for (const object of response.Contents) {
        if (!object.Key) continue

        try {
          const getObject = new GetObjectCommand({
            Bucket: bucketName,
            Key: object.Key,
          })
          const getObjectResponse = await client.send(getObject)
          if (!getObjectResponse.Body) {
            console.warn(`Object ${object.Key} has no body, skipping`)
            continue
          }

          // Create gunzip stream to decompress
          const gunzipStream = createGunzip()

          // Pipe body through gunzip
          const decompressedStream = getObjectResponse.Body.pipe(gunzipStream)

          // Create readline interface for line-by-line processing
          const rl = createInterface({
            input: decompressedStream,
            crlfDelay: Infinity,
          })

          // Process each line of the CSV
          for await (const line of rl) {
            // Skip empty lines and header
            if (!line || line.startsWith('"Bucket"')) continue

            try {
              // Parse CSV line - second column is the Key
              // CSV format: "Bucket","Key","Size",...
              const columns = line.split(',')
              if (columns.length < 2) {
                console.warn(`Invalid CSV line in ${object.Key}: ${line}`)
                continue
              }

              // Remove quotes from the key (second column)
              const key = decodeURIComponent(columns[1].replace(/^"|"$/g, ''))
              // Parse the key as an index entry and yield it
              const entry = toIndexEntry(key)
              yield entry
            } catch (error) {
              console.warn(
                `Failed to parse line in ${object.Key}: ${getErrorMessage(
                  error
                )}`
              )
              // Continue processing other lines
            }
          }
        } catch (error) {
          console.error(
            `Failed to process inventory file ${object.Key}: ${getErrorMessage(
              error
            )}`
          )
          // Continue processing other files
        }
      }
    }
  } while (continuationToken && nextPagePromise)
}

/**
 * Write agent index entries to a CSV file in S3
 * @param {AsyncGenerator<import('../index-entry.js').IndexEntry>} entries
 * @returns {Promise<{ written: number }>}
 */
export async function writeEntriesCSV(entries) {
  const bucketName = config.storage.agentIndexInventoryBucket
  const outputFileKey = config.storage.agentIndexConvertedInventoryKey
  const s3Client = getS3Client()

  // Create a PassThrough stream to write CSV data
  const stream = new PassThrough()
  let written = 0

  // Start the upload to S3 using Upload from @aws-sdk/lib-storage
  const upload = new Upload({
    client: s3Client,
    params: {
      Bucket: bucketName,
      Key: outputFileKey,
      Body: stream,
      ContentType: 'text/csv',
    },
  })

  // Start uploading (non-blocking)
  const uploadPromise = upload.done()

  try {
    // Write CSV header
    stream.write('taskkind,identifier\n')

    // Write entries as they arrive
    for await (const entry of entries) {
      try {
        const [taskkind, identifier] = toCSVAttributes(entry)
        // Escape and quote values if needed
        const escapedTaskkind =
          taskkind.includes(',') || taskkind.includes('"')
            ? `"${taskkind.replace(/"/g, '""')}"`
            : taskkind
        const escapedIdentifier =
          identifier.includes(',') || identifier.includes('"')
            ? `"${identifier.replace(/"/g, '""')}"`
            : identifier

        stream.write(`${escapedTaskkind},${escapedIdentifier}\n`)
        written++

        if (written % 1000 === 0) {
          console.log(`Written ${written} entries to CSV...`)
        }
      } catch (error) {
        console.warn(`Failed to write entry: ${getErrorMessage(error)}`)
      }
    }

    // Signal end of stream
    stream.end()

    // Wait for the upload to complete
    await uploadPromise

    console.log(`Successfully wrote ${written} entries to ${outputFileKey}`)
  } catch (error) {
    stream.destroy(new Error(getErrorMessage(error)))
    throw new Error(`Failed to write CSV to S3: ${getErrorMessage(error)}`)
  }

  return { written }
}
