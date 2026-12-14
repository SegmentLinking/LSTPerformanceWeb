import { gunzipSync } from 'fflate';
import untar from 'js-untar';

export interface DecompressedFile {
  name: string;
  url: string;
  kind: 'pdf' | 'root';
  buffer?: ArrayBuffer;
}

export async function decompressTarGz(buffer: ArrayBuffer): Promise<DecompressedFile[]> {
  const decompressed = gunzipSync(new Uint8Array(buffer));
  const files = await untar(decompressed.buffer as ArrayBuffer);
  const result: DecompressedFile[] = [];
  for (const file of files) {
    if (file.name.endsWith('.pdf')) {
      result.push({
        name: file.name,
        url: URL.createObjectURL((file as unknown as { blob: Blob }).blob),
        kind: 'pdf',
      });
    } else if (file.name.endsWith('.root')) {
      result.push({
        name: file.name,
        url: '',
        kind: 'root',
        buffer: file.buffer,
      });
    }
  }
  return result;
}

export function revokeFileUrls(files: DecompressedFile[]) {
  files.forEach(file => {
    if (file.url) URL.revokeObjectURL(file.url);
  });
}
