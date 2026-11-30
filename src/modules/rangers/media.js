// Photo and video handling for incidents.
// Phone photos are shrunk before upload. Videos, and anything marked as a camera-system export,
// go up untouched: the original file is the evidence.
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { arrayUnion, doc, Timestamp, updateDoc } from 'firebase/firestore';
import { db, storage } from '../../firebase.js';

export const VIDEO_WARN_BYTES = 80 * 1024 * 1024;
const MAX_EDGE = 1600;

export const kindOf = (file) => (file.type.startsWith('video/') ? 'video' : 'image');

export function prettySize(bytes) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

// Returns a smaller JPEG, or the original file when it is already small or cannot be read.
export async function compressImage(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.type === 'image/jpeg') return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

const safeName = (name) => name.replace(/[^\w.\-]+/g, '_').slice(-80);

// Uploads one file under the incident and records it on the incident. Resolves to the media entry.
export async function uploadMedia(incidentId, file, by, { source = 'phone', onProgress } = {}) {
  const kind = kindOf(file);
  const body = kind === 'image' && source === 'phone' ? await compressImage(file) : file;
  const path = `rangers/incidents/${incidentId}/${Date.now()}_${safeName(body.name)}`;
  const task = uploadBytesResumable(ref(storage, path), body, { contentType: body.type });
  await new Promise((resolve, reject) => {
    task.on('state_changed', (s) => onProgress?.(s.bytesTransferred / s.totalBytes), reject, resolve);
  });
  const entry = { path, kind, name: file.name, size: body.size, source, note: '', uploadedBy: by, uploadedAt: Timestamp.now() };
  await updateDoc(doc(db, 'rangers_incidents', incidentId), { media: arrayUnion(entry) });
  return entry;
}

export const mediaUrl = (path) => getDownloadURL(ref(storage, path));
