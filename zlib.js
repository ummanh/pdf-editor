// Excel dosyaları için Node "zlib"inin tarayıcıdaki karşılığı.
import { deflateSync, inflateSync } from "./fflate.js";

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export default {
  deflateRawSync: (data) => Buffer.from(deflateSync(data)),
  inflateRawSync: (data) => Buffer.from(inflateSync(data)),
  crc32: (data) => (data.reduce((c, b) => TABLE[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0,
};
