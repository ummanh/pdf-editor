/** Kullanıcıya gösterilecek hata; metni i18n.js içindeki anahtardan gelir. */
export class UserError extends Error {
  constructor(key, params = {}) {
    super(key);
    this.key = key;
    this.params = params;
  }
}
