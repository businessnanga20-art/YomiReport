/**
 * Écriture minimale d'archives ZIP (méthode STORE, sans compression) en flux.
 *
 * Suffisant pour l'export des données d'une organisation : JSON et fichiers
 * Parquet (déjà compressés). Pas de dépendance externe. Limite : 4 Go et
 * 65 535 fichiers (pas de ZIP64), largement au-dessus des plafonds de l'export.
 */

export type ZipEntry = { name: string; data: Uint8Array; modifiedAt?: Date }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

const encoder = new TextEncoder()
const UTF8_FLAG = 0x0800

type CentralRecord = { name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number }

/** Construit l'archive au fil de l'eau : chaque fichier est émis dès qu'il est ajouté. */
export class ZipWriter {
  private offset = 0
  private records: CentralRecord[] = []
  private readonly emit: (chunk: Uint8Array) => void

  constructor(emit: (chunk: Uint8Array) => void) {
    this.emit = emit
  }

  add(entry: ZipEntry) {
    if (this.records.length >= 0xffff) throw new Error("Trop de fichiers pour une archive ZIP.")
    const name = encoder.encode(entry.name.replace(/^\/+/, ""))
    const size = entry.data.byteLength
    if (this.offset + size > 0xfffffff0) throw new Error("Archive trop volumineuse (4 Go maximum).")
    const crc = crc32(entry.data)
    const { time, date } = dosDateTime(entry.modifiedAt ?? new Date())

    const header = new Uint8Array(30 + name.length)
    const v = new DataView(header.buffer)
    v.setUint32(0, 0x04034b50, true)
    v.setUint16(4, 20, true) // version nécessaire
    v.setUint16(6, UTF8_FLAG, true)
    v.setUint16(8, 0, true) // STORE
    v.setUint16(10, time, true)
    v.setUint16(12, date, true)
    v.setUint32(14, crc, true)
    v.setUint32(18, size, true)
    v.setUint32(22, size, true)
    v.setUint16(26, name.length, true)
    v.setUint16(28, 0, true)
    header.set(name, 30)

    this.records.push({ name, crc, size, offset: this.offset, time, date })
    this.emit(header)
    if (size > 0) this.emit(entry.data)
    this.offset += header.length + size
  }

  /** Écrit le répertoire central et la fin d'archive. */
  finish() {
    const start = this.offset
    let length = 0
    for (const r of this.records) {
      const rec = new Uint8Array(46 + r.name.length)
      const v = new DataView(rec.buffer)
      v.setUint32(0, 0x02014b50, true)
      v.setUint16(4, 20, true) // version créée par
      v.setUint16(6, 20, true) // version nécessaire
      v.setUint16(8, UTF8_FLAG, true)
      v.setUint16(10, 0, true)
      v.setUint16(12, r.time, true)
      v.setUint16(14, r.date, true)
      v.setUint32(16, r.crc, true)
      v.setUint32(20, r.size, true)
      v.setUint32(24, r.size, true)
      v.setUint16(28, r.name.length, true)
      // 30 : extra, 32 : commentaire, 34 : disque, 36 : attributs internes = 0
      v.setUint32(38, 0, true) // attributs externes
      v.setUint32(42, r.offset, true)
      rec.set(r.name, 46)
      this.emit(rec)
      length += rec.length
    }
    const end = new Uint8Array(22)
    const v = new DataView(end.buffer)
    v.setUint32(0, 0x06054b50, true)
    v.setUint16(8, this.records.length, true)
    v.setUint16(10, this.records.length, true)
    v.setUint32(12, length, true)
    v.setUint32(16, start, true)
    this.emit(end)
  }
}

/**
 * Flux ZIP à partir d'une suite asynchrone de fichiers : un seul fichier en
 * mémoire à la fois. Une erreur interrompt le flux (téléchargement incomplet).
 */
export function zipStream(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array> {
  const iterator = entries[Symbol.asyncIterator]()
  let writer: ZipWriter | null = null
  let done = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (done) return
      writer ??= new ZipWriter((chunk) => controller.enqueue(chunk))
      try {
        const next = await iterator.next()
        if (next.done) {
          writer.finish()
          done = true
          controller.close()
        } else {
          writer.add(next.value)
        }
      } catch (error) {
        done = true
        controller.error(error)
      }
    },
    async cancel() {
      done = true
      await iterator.return?.()
    },
  })
}
