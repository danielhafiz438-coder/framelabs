import { STORAGE_KEY, parseProject } from './core.js';

// A stored photo copy expires so a browser left open on a shared machine
// stops holding someone else's photograph.
export const PHOTO_TTL_MS = 10 * 60 * 1000;
const PHOTO_MAX = 2300000;
const LOGO_MAX = 650000;
const IMAGE_DATA = /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/;

const isImage = (text, max) => typeof text === 'string' && text.length <= max && IMAGE_DATA.test(text);

export function createProjectStore(storage, now = () => Date.now()) {
  const photoKey = `${STORAGE_KEY}.photo`;
  const logoKey = `${STORAGE_KEY}.logo`;
  let lastPhoto = null;
  let lastPhotoRecord = null;
  let lastLogo = null;
  let expiresAt = null;

  const dropPhoto = () => {
    if (lastPhotoRecord !== null && storage.getItem(photoKey) === lastPhotoRecord) {
      storage.removeItem(photoKey);
    }
    lastPhoto = null;
    lastPhotoRecord = null;
    expiresAt = null;
  };

  return {
    get photoExpiresAt() { return lastPhoto ? expiresAt : null; },

    restore() {
      const raw = storage.getItem(STORAGE_KEY);
      const saved = parseProject(raw);
      lastPhotoRecord = storage.getItem(photoKey);
      let copy = null;
      if (lastPhotoRecord !== null) {
        if (isImage(lastPhotoRecord, PHOTO_MAX)) {
          // Preserve the original deadline when migrating a dated v1 copy.
          copy = { data: lastPhotoRecord, expiresAt: saved ? JSON.parse(raw).photoExpiresAt : null };
        } else {
          try { copy = JSON.parse(lastPhotoRecord); } catch { /* Invalid copy. */ }
        }
      }
      const time = now();
      if (isImage(copy?.data, PHOTO_MAX) && Number.isFinite(copy.expiresAt) &&
          copy.expiresAt > time && copy.expiresAt <= time + PHOTO_TTL_MS) {
        lastPhoto = copy.data;
        expiresAt = copy.expiresAt;
        if (lastPhotoRecord === copy.data) {
          const migrated = JSON.stringify(copy);
          storage.setItem(photoKey, migrated);
          lastPhotoRecord = migrated;
        }
      } else dropPhoto();
      if (!saved) return null;
      const oldSettings = JSON.parse(raw);
      if (oldSettings.photo != null || Object.hasOwn(oldSettings, 'photoExpiresAt')) {
        delete oldSettings.photoExpiresAt;
        storage.setItem(STORAGE_KEY, JSON.stringify({ ...oldSettings, photo: null }));
      }
      saved.photo = lastPhoto;
      lastLogo = storage.getItem(logoKey);
      if (lastLogo !== null) saved.logo = isImage(lastLogo, LOGO_MAX) ? lastLogo : null;
      return saved;
    },

    save(project) {
      let assetsSaved = true;
      if (project.photo !== lastPhoto) {
        if (project.photo == null) dropPhoto();
        else {
          try {
            const deadline = now() + PHOTO_TTL_MS;
            const record = JSON.stringify({ data: project.photo, expiresAt: deadline });
            storage.setItem(photoKey, record);
            lastPhoto = project.photo;
            lastPhotoRecord = record;
            expiresAt = deadline;
          } catch { assetsSaved = false; }
        }
      }
      if (project.logo !== lastLogo) {
        try {
          if (project.logo == null) storage.removeItem(logoKey);
          else storage.setItem(logoKey, project.logo);
          lastLogo = project.logo;
        } catch { assetsSaved = false; }
      }
      const record = { ...project, version: 1, photo: null, logo: null };
      try { storage.setItem(STORAGE_KEY, JSON.stringify(record)); }
      catch { return 'unavailable'; }
      return assetsSaved ? 'full' : 'settings';
    },

    clearPhoto() { dropPhoto(); },

    clear() {
      for (const key of [STORAGE_KEY, photoKey, logoKey]) storage.removeItem(key);
      lastPhoto = null;
      lastPhotoRecord = null;
      lastLogo = null;
      expiresAt = null;
    },
  };
}
