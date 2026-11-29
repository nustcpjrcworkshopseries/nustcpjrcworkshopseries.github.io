import { Directory, File, Paths } from 'expo-file-system';

const photoDir = () => new Directory(Paths.document, 'photos');

/**
 * Move a freshly taken picture out of the cache into permanent app storage,
 * so it survives until it has been uploaded.
 */
export function persistPhoto(tempUri: string, id: string): string {
  const dir = photoDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const dest = new File(dir, `${id}.jpg`);
  if (dest.exists) dest.delete();
  new File(tempUri).moveSync(dest);
  return dest.uri;
}

export async function readPhotoBytes(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}

export function deletePhoto(uri: string) {
  const f = new File(uri);
  if (f.exists) f.delete();
}
