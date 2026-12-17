declare module 'busboy' {
  import type { IncomingHttpHeaders } from 'node:http'
  import type { Readable, Writable } from 'node:stream'
  interface FileStream extends Readable {
    truncated: boolean
  }
  interface FieldInfo {
    valueTruncated: boolean
  }
  interface Parser extends Writable {
    on(
      event: 'file',
      listener: (name: string, stream: FileStream) => void,
    ): this
    on(
      event: 'field',
      listener: (name: string, value: string, info: FieldInfo) => void,
    ): this
    on(
      event: 'partsLimit' | 'filesLimit' | 'fieldsLimit' | 'error' | 'close',
      listener: () => void,
    ): this
  }
  export default function busboy(options: {
    headers: IncomingHttpHeaders
    limits: {
      files: number
      fileSize: number
      fields: number
      fieldSize: number
      parts: number
    }
  }): Parser
}
