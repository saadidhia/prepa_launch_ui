import { bearerAuth } from './AuthApi'
import { instance } from './adminApi'

// Admin file manager for the S3 bucket (backend: /api/admin/storage, ADMIN only)
export const storageApi = {
  browse,
  createFolders,
  uploadFile,
  deleteFiles,
}

const auth = (admin) => ({ 'Authorization': bearerAuth(admin) })

function browse(admin, prefix = '') {
  return instance.get('/api/admin/storage/browse', {
    headers: auth(admin),
    params: { prefix },
  })
}

// names: ["cours/physique", "series/math", ...] created under `parent`
function createFolders(admin, parent, names) {
  return instance.post('/api/admin/storage/folders', { parent, names }, {
    headers: { ...auth(admin), 'Content-Type': 'application/json' },
  })
}

// One file per request so big batches never hit the server's request-size limit.
// relativePath keeps the folder structure when a folder is uploaded ("physique/serie1.pdf").
function uploadFile(admin, prefix, file, relativePath, onProgress) {
  const form = new FormData()
  form.append('prefix', prefix)
  form.append('files', file)
  form.append('paths', relativePath || file.name)
  return instance.post('/api/admin/storage/upload', form, {
    headers: auth(admin),
    onUploadProgress: (e) => onProgress && e.total && onProgress(e.loaded / e.total),
  })
}

function deleteFiles(admin, keys) {
  return instance.delete('/api/admin/storage/files', {
    headers: { ...auth(admin), 'Content-Type': 'application/json' },
    data: keys,
  })
}
