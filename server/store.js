import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

/** Tiny JSON-file store. Fine for a basic system; swap for a real DB to scale. */
export class Store {
  constructor(file) {
    this.file = file;
    this.data = { webinars: [], registrations: [], messages: [], questions: [], users: [], sessions: [], settings: {}, orgs: [], platform: {}, events: [] };
    if (file && existsSync(file)) {
      this.data = { ...this.data, ...JSON.parse(readFileSync(file, "utf8")) };
    }
    this.timer = null;
  }

  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 200);
  }

  flush() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }
}
