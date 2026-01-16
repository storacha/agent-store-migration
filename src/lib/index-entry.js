/**
 * @import { Link } from 'multiformats/link'
 * @typedef {('in'|'out')} Kind
 * @typedef {object} IndexEntry
 * @property {Kind} kind
 * @property {Link} task
 * @property {Link} message
 * @property {Link} [root]
 */

import { parseLink } from '@ucanto/core'

/**
 * Converts a pseudo-symlink IndexEntry into DynamoDB attribute values.
 * @param {IndexEntry} source
 * @returns {Record<string, import('@aws-sdk/client-dynamodb').AttributeValue>}
 */
export const toDynamoAttributes = ({ kind, message, task, root }) => ({
  taskkind: {
    S: `${task}.${kind}`,
  },
  identifier: {
    S: `${root ? `${root}@${message}` : message}`,
  },
})

/**
 * Converts a pseudo-symlink IndexEntry into DynamoDB attribute values.
 * @param {IndexEntry} source
 * @returns {[string, string]}
 */
export const toCSVAttributes = ({ kind, message, task, root }) => [
  `${task}.${kind}`,
  `${root ? `${root}@${message}` : message}`,
]

/**
 *
 * @param {string} kind
 * @returns {kind is Kind}
 */
const isKind = (kind) => kind === 'in' || kind === 'out'

/**
 * Takes a pseudo symlink and extracts the DAG `root` and DAG `archive`
 * identifiers.
 *
 * @param {string} path
 * @returns {IndexEntry}
 */
export const toIndexEntry = (path) => {
  const messageStart = path.indexOf('/')
  const taskOffset = path.indexOf('@')
  const extensionStart = path.indexOf('.')
  const task = parseLink(path.slice(0, messageStart))
  const kind = path.slice(extensionStart + 1)
  if (!isKind(kind)) {
    throw new Error(`Invalid index entry kind: ${kind}`)
  }
  return taskOffset > 0
    ? {
        task,
        kind,
        root: parseLink(path.slice(messageStart + 1, taskOffset)),
        message: parseLink(path.slice(taskOffset + 1, extensionStart)),
      }
    : {
        task,
        kind,
        message: parseLink(path.slice(messageStart + 1, extensionStart)),
      }
}
