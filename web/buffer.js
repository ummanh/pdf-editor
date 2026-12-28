// Motorun kullandığı Node "Buffer"ının tarayıcıdaki küçük karşılığı.
const CHUNK = 8192;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

globalThis.setImmediate ??= (fn) => setTimeout(fn, 0);
globalThis.Buffer = class extends Uint8Array {
  static from(data, encoding = "utf8") {
    if (typeof data !== "string") return new this(data);
    if (encoding !== "latin1") return new this(new TextEncoder().encode(data));
    const out = new this(data.length);
    for (let i = 0; i < data.length; i++) out[i] = data.charCodeAt(i);
    return out;
  }

  static alloc(size) { return new this(size); }

  static concat(list) {
    const out = new this(list.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of list) { out.set(b, at); at += b.length; }
    return out;
  }

  toString(encoding = "utf8", start = 0, end = this.length) {
    const part = this.subarray(start, end);
    if (encoding !== "latin1") return new TextDecoder().decode(part);
    let s = "";
    for (let i = 0; i < part.length; i += CHUNK) s += String.fromCharCode.apply(null, part.subarray(i, i + CHUNK));
    return s;
  }

  copy(target, at = 0) { target.set(this, at); }
  readUInt16LE(at) { return view(this).getUint16(at, true); }
  readUInt32LE(at) { return view(this).getUint32(at, true); }
  writeUInt16LE(value, at) { view(this).setUint16(at, value, true); }
  writeUInt32LE(value, at) { view(this).setUint32(at, value, true); }
};
