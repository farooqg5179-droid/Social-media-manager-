import type { SupabaseClient } from '@supabase/supabase-js'

type UploadOptions = {
  supabase: SupabaseClient
  file: File
  path: string
  onProgress?: (percent: number) => void
}

const BUCKET = 'social-media-assets'
const CHUNK_SIZE = 6 * 1024 * 1024

function encodeMetadata(value: string) {
  return btoa(unescape(encodeURIComponent(value)))
}

function request(
  method: string,
  url: string,
  headers: Record<string, string>,
  body?: Blob,
  onProgress?: (loaded: number) => void,
): Promise<{ status: number; headers: XMLHttpRequest; response: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url, true)
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value))
    xhr.onload = () => resolve({ status: xhr.status, headers: xhr, response: xhr.responseText })
    xhr.onerror = () => reject(new Error('Network error while uploading. Check your internet and retry.'))
    xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry.'))
    xhr.timeout = 120000
    if (onProgress && body) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded)
      }
    }
    xhr.send(body ?? null)
  })
}

export async function uploadResumable({ supabase, file, path, onProgress }: UploadOptions) {
  const [{ data: { session }, error: sessionError }] = await Promise.all([
    supabase.auth.getSession(),
  ])
  if (sessionError) throw sessionError
  if (!session?.access_token) throw new Error('Your session expired. Please sign in again.')

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
  const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
  const endpoint = `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
  const authHeaders = {
    authorization: `Bearer ${session.access_token}`,
    apikey: publishableKey,
    'Tus-Resumable': '1.0.0',
  }

  const metadata = [
    ['bucketName', BUCKET],
    ['objectName', path],
    ['contentType', file.type || 'application/octet-stream'],
    ['cacheControl', '3600'],
  ].map(([key, value]) => `${key} ${encodeMetadata(value)}`).join(',')

  const created = await request('POST', endpoint, {
    ...authHeaders,
    'Upload-Length': String(file.size),
    'Upload-Metadata': metadata,
  })
  if (created.status !== 201) {
    throw new Error(`Storage could not start the upload (HTTP ${created.status}). ${created.response}`)
  }

  const location = created.headers.getResponseHeader('Location')
  if (!location) throw new Error('Storage did not return an upload address.')
  const uploadUrl = new URL(location, endpoint).toString()
  let offset = 0
  let retries = 0

  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE, file.size)
    const chunk = file.slice(offset, end)
    try {
      const result = await request('PATCH', uploadUrl, {
        ...authHeaders,
        'Content-Type': 'application/offset+octet-stream',
        'Upload-Offset': String(offset),
      }, chunk, (loaded) => {
        const percent = Math.min(99, Math.round(((offset + loaded) / file.size) * 100))
        onProgress?.(percent)
      })

      if (result.status !== 204) {
        throw new Error(`Storage rejected an upload chunk (HTTP ${result.status}). ${result.response}`)
      }
      const nextOffset = Number(result.headers.getResponseHeader('Upload-Offset'))
      if (!Number.isFinite(nextOffset) || nextOffset <= offset) {
        throw new Error('Storage did not confirm upload progress.')
      }
      offset = nextOffset
      retries = 0
      onProgress?.(Math.min(99, Math.round((offset / file.size) * 100)))
    } catch (error) {
      retries += 1
      if (retries > 3) throw error
      const head = await request('HEAD', uploadUrl, authHeaders)
      if (head.status !== 200) throw error
      const confirmedOffset = Number(head.headers.getResponseHeader('Upload-Offset'))
      if (!Number.isFinite(confirmedOffset) || confirmedOffset < offset) throw error
      offset = confirmedOffset
    }
  }

  onProgress?.(100)
  return path
}
