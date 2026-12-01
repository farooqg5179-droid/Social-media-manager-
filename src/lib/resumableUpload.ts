import type { SupabaseClient } from '@supabase/supabase-js'
import * as tus from 'tus-js-client'

type UploadOptions = {
  supabase: SupabaseClient
  file: File
  path: string
  onProgress?: (percent: number) => void
}

const BUCKET = 'social-media-assets'
const TUS_THRESHOLD = 6 * 1024 * 1024
const CHUNK_SIZE = 6 * 1024 * 1024

export async function uploadResumable({ supabase, file, path, onProgress }: UploadOptions) {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const accessToken = data.session?.access_token
  if (!accessToken) throw new Error('Your session expired. Please sign in again.')

  // Supabase recommends the standard Storage upload for smaller files.
  // Use TUS resumable uploads for files larger than 6 MB.
  if (file.size <= TUS_THRESHOLD) {
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
      cacheControl: '3600',
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    })
    if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`)
    onProgress?.(100)
    return path
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
  if (!supabaseUrl || !publishableKey) {
    throw new Error('Supabase upload configuration is missing. Please contact the app administrator.')
  }

  const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
  const endpoint = `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`

  return new Promise<string>((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: publishableKey,
      },
      chunkSize: CHUNK_SIZE,
      metadata: {
        bucketName: BUCKET,
        objectName: path,
        contentType: file.type || 'application/octet-stream',
        cacheControl: '3600',
      },
      onError(uploadError) {
        const response = (uploadError as any).originalResponse as { getStatus: () => number; getBody: () => string } | undefined
        const detail = response
          ? `HTTP ${response.getStatus()}: ${response.getBody() || uploadError.message}`
          : uploadError.message
        reject(new Error(`Resumable upload failed: ${detail}`))
      },
      onProgress(bytesUploaded, bytesTotal) {
        if (bytesTotal > 0) {
          onProgress?.(Math.min(99, Math.round((bytesUploaded / bytesTotal) * 100)))
        }
      },
      onSuccess() {
        onProgress?.(100)
        resolve(path)
      },
    })

    try {
      upload.start()
    } catch (uploadError) {
      reject(uploadError instanceof Error ? uploadError : new Error(String(uploadError)))
    }
  })
}
