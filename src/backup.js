// Kaydedilmemiş değişikliklerin yedeği; program beklenmedik biçimde kapanırsa geri getirilir.
import fs from "node:fs";
import path from "node:path";

export class Backup {
  constructor(dir, delay = 4000, name = "backup") {
    this.name = name;
    this.pdf = path.join(dir, `${name}.pdf`);
    this.info = path.join(dir, `${name}.json`);
    this.delay = delay;
    this.timer = null;
  }

  /** Klasördeki bütün yedekler, eskiden yeniye: {name, file, fresh, time} */
  static list(dir) {
    return fs.readdirSync(dir).flatMap((f) => {
      const [, name] = /^(backup(?:-[a-z0-9-]+)?)\.json$/.exec(f) ?? [];
      const info = name && new Backup(dir, 0, name).find();
      return info?.file ? [{ ...info, name }] : [];
    }).sort((a, b) => a.time - b.time);
  }

  /** Son değişiklikten birkaç saniye sonra yazar. info: {file, fresh}; make(): PDF baytları */
  schedule(info, make) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try {
        fs.writeFileSync(`${this.pdf}.tmp`, make());
        fs.renameSync(`${this.pdf}.tmp`, this.pdf);
        fs.writeFileSync(this.info, JSON.stringify({ ...info, time: Date.now() }));
      } catch (e) {
        console.error("Yedek yazılamadı:", e);
      }
    }, this.delay);
  }

  drop() {
    clearTimeout(this.timer);
    for (const f of [this.info, this.pdf, `${this.pdf}.tmp`]) fs.rmSync(f, { force: true });
  }

  /** {file, fresh, time} veya null */
  find() {
    try {
      return fs.existsSync(this.pdf) ? JSON.parse(fs.readFileSync(this.info, "utf8")) : null;
    } catch {
      return null;
    }
  }

  read() {
    return fs.readFileSync(this.pdf);
  }
}
