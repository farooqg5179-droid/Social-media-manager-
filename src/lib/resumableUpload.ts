import type { SupabaseClient } from '@supabase/supabase-js'
import * as tus from 'tus-js-client'

type UploadOptions = {
  supabase: SupabaseClient
  file: File
  path: string
  onProgress?: (percent: number) => void
}

const BUCKET = 'social-media-assets'

export async function uploadResumable({ supabase, file, path, onProgress }: UploadOptions) {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const accessToken = data.session?.access_token
  if (!accessToken) throw new Error('Your session expired. Please sign in again.')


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
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024,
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
          : `${uploadError.message}. Check internet connection and Storage CORS access.`
        reject(new Error(`Storage upload failed: ${detail}`))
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
