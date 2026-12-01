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

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
  if (!supabaseUrl) {
    throw new Error('Supabase upload configuration is missing. Please contact the app administrator.')
  }

  const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
  // Prefer the project's standard API hostname for mobile-network compatibility.
  // If the browser cannot establish that request, retry through Supabase's direct Storage hostname.
  const endpoints = [
    `${supabaseUrl}/storage/v1/upload/resumable`,
    `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`,
  ]

  const uploadAt = (endpoint: string) => new Promise<string>((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000],
      headers: {
        authorization: `Bearer ${accessToken}`,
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
        if (response) {
          reject(new Error(`HTTP ${response.getStatus()}: ${response.getBody() || uploadError.message}`))
        } else {
          reject(new Error(`Network request failed: ${uploadError.message}`))
        }
      },
      onProgress(bytesUploaded, bytesTotal) {
        if (bytesTotal > 0) {
          onProgress?.(Math.min(99, Math.round((bytesUploaded / bytesTotal) * 100)))
        }
      },
      onSuccess() {
        resolve(path)
      },
    })

    try {
      upload.start()
    } catch (uploadError) {
      reject(uploadError instanceof Error ? uploadError : new Error(String(uploadError)))
    }
  })

  try {
    const result = await uploadAt(endpoints[0])
    onProgress?.(100)
    return result
  } catch (primaryError) {
    const message = primaryError instanceof Error ? primaryError.message : String(primaryError)
    // Only try the alternate host for browser/network failures. Surface real Storage responses as-is.
    if (!message.startsWith('Network request failed:')) {
      throw new Error(`Storage upload failed: ${message}`)
    }

    try {
      const result = await uploadAt(endpoints[1])
      onProgress?.(100)
      return result
    } catch (fallbackError) {
      const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
      throw new Error(`Storage upload failed on both Supabase endpoints. Standard API: ${message}. Direct Storage: ${fallbackMessage}`)
    }
  }
}
