// Motorun kullandığı Node "Buffer"ının tarayıcıdaki küçük karşılığı: yalnızca bayt ↔ latin1 çevirisi.
const CHUNK = 8192;

globalThis.Buffer = class extends Uint8Array {
  static from(data, encoding) {
    if (typeof data !== "string") return new this(data);
    if (encoding !== "latin1") throw new Error("Buffer: yalnızca latin1");
    const out = new this(data.length);
    for (let i = 0; i < data.length; i++) out[i] = data.charCodeAt(i);
    return out;
  }

  toString() {
    let s = "";
    for (let i = 0; i < this.length; i += CHUNK) s += String.fromCharCode.apply(null, this.subarray(i, i + CHUNK));
    return s;
  }
};
