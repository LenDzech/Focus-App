import * as fs from 'node:fs';
import * as path from 'node:path';
export interface Store<T> { load(): T | null; save(s: T): void }
/** JSON file with atomic replace; a corrupt file is kept as .corrupt and treated as missing. */
export class FileStore<T> implements Store<T> {
  constructor(private file: string) {}
  load(): T | null {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) as T; }
    catch (e: any) { if (e.code !== 'ENOENT') try { fs.renameSync(this.file, this.file + '.corrupt'); } catch {} return null; }
  }
  save(s: T) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, this.file);
  }
}
