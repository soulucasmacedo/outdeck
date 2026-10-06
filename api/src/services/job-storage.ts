import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

type StagedDirectory = {original:string;staged:string};
// Quarantine first so a database rollback can restore every directory.
export async function stageJobDirectories(ids:string[]):Promise<StagedDirectory[]> {
  const moved:StagedDirectory[]=[];
  const root=path.resolve(process.env.OUTDECK_STORAGE_ROOT || '/app/storage');
  try {
    for(const id of ids) {
      if(!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Invalid job directory');
      for(const folder of ['generated','scratch']) {
        const parent=path.join(root,folder), original=path.resolve(parent,id);
        if(path.dirname(original)!==parent) throw new Error('Directory escaped storage');
        try {
          const stat=await fs.lstat(original);
          if(stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Invalid job directory');
          if(path.dirname(await fs.realpath(original))!==await fs.realpath(parent)) throw new Error('Directory escaped storage');
          const trash=path.join(root,'.deleted');
          await fs.mkdir(trash,{recursive:true});
          const trashStat=await fs.lstat(trash);
          if(trashStat.isSymbolicLink() || path.dirname(await fs.realpath(trash))!==await fs.realpath(root)) throw new Error('Invalid quarantine directory');
          const staged=path.join(trash,`${id}-${folder}-${randomUUID()}`);
          await fs.rename(original,staged); moved.push({original,staged});
        } catch(error) { if((error as NodeJS.ErrnoException).code!=='ENOENT') throw error; }
      }
    }
    return moved;
  } catch(error) { await rollbackDirectories(moved); throw error; }
}
export async function rollbackDirectories(items:StagedDirectory[]) {
  for(const item of [...items].reverse()) await fs.rename(item.staged,item.original);
}
export async function purgeDirectories(items:StagedDirectory[]) {
  let complete=true;
  for(const item of items) { try { await fs.rm(item.staged,{recursive:true,force:true}); } catch { complete=false; } }
  return complete;
}
