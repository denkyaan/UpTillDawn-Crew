import {crc32,deflateRawSync} from 'node:zlib'

// Plain valid ZIPs for hand-authored Office XML fixtures. Node built-ins keep
// these checks runnable in the Worker job with root dependencies hidden.
export class BriefingZipFixture {
 #parts=new Map()
 file(path,contents){
  this.#parts.set(path,contents)
  return this
 }
 async generateAsync({type,compression='STORE'}){
  if(type!=='uint8array'||!['STORE','DEFLATE'].includes(compression))throw Error('Unsupported briefing fixture format')
  const local=[],central=[]
  const method=compression==='DEFLATE'?8:0
  let offset=0
  for(const [path,contents] of this.#parts){
   const name=Buffer.from(path),source=Buffer.from(contents),digest=crc32(source)
   const payload=method===8?deflateRawSync(source):source
   const header=Buffer.alloc(30),entry=Buffer.alloc(46)
   header.writeUInt32LE(0x04034b50,0)
   header.writeUInt16LE(20,4)
   header.writeUInt16LE(method,8)
   header.writeUInt32LE(digest,14)
   header.writeUInt32LE(payload.length,18)
   header.writeUInt32LE(source.length,22)
   header.writeUInt16LE(name.length,26)
   entry.writeUInt32LE(0x02014b50,0)
   entry.writeUInt16LE(20,4)
   entry.writeUInt16LE(20,6)
   entry.writeUInt16LE(method,10)
   entry.writeUInt32LE(digest,16)
   entry.writeUInt32LE(payload.length,20)
   entry.writeUInt32LE(source.length,24)
   entry.writeUInt16LE(name.length,28)
   entry.writeUInt32LE(offset,42)
   local.push(header,name,payload)
   central.push(entry,name)
   offset+=header.length+name.length+payload.length
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0)
  end.writeUInt16LE(this.#parts.size,8)
  end.writeUInt16LE(this.#parts.size,10)
  end.writeUInt32LE(directory.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,directory,end])
 }
}
