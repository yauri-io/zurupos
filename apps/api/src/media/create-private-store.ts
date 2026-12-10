import type { PrivateMediaConfig } from '../config/env.js'
import { createPrivateLocalStore } from './private-local-store.js'
import { createPrivateS3Store } from './private-s3-store.js'
import type { PrivateStore } from './private-store.js'

export const createPrivateStore = (config: PrivateMediaConfig): PrivateStore => {
  if (config.driver === 's3') {
    if (!config.s3) throw new Error('MEDIA_PRIVATE_DRIVER=s3 needs the MEDIA_PRIVATE_S3_* variables')
    return createPrivateS3Store(config.s3)
  }
  if (!config.localDir) throw new Error('MEDIA_PRIVATE_DRIVER=local needs MEDIA_PRIVATE_LOCAL_DIR')
  return createPrivateLocalStore(config.localDir)
}
