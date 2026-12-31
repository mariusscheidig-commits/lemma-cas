/* Worker-Verwaltung: eine Rechnung nach der anderen, Abbruch nach 10 Sekunden. */
(function (root) {
  'use strict';
  const LIMIT = 10000;

  class WorkerClient {
    constructor(url, onBusy) {
      this.url = url; this.onBusy = onBusy || (() => {});
      this.queue = []; this.current = null; this.nextId = 1;
      this.start();
    }
    start() {
      this.ready = false;
      this.worker = new Worker(this.url);
      this.worker.onmessage = e => {
        if (e.data.ready) { this.ready = true; this.pump(); return; }
        if (this.current && e.data.id === this.current.id) this.finish(e.data.result);
      };
      this.worker.onerror = e => {
        e.preventDefault();
        this.restart({ ok: false, error: 'Der Rechenkern ist abgestürzt und wurde neu gestartet.' });
      };
    }
    call(type, payload) {
      return new Promise(resolve => {
        this.queue.push({ id: this.nextId++, type, payload, resolve });
        this.pump();
      });
    }
    pump() {
      if (!this.ready || this.current || !this.queue.length) return;
      const job = this.current = this.queue.shift();
      this.onBusy(true);
      job.timer = setTimeout(() => this.restart({ ok: false, error: 'Abgebrochen: Die Rechnung hat länger als 10 Sekunden gedauert.' }), LIMIT);
      this.worker.postMessage({ id: job.id, type: job.type, payload: job.payload });
    }
    finish(result) {
      const job = this.current;
      if (!job) return;
      clearTimeout(job.timer);
      this.current = null;
      if (!this.queue.length) this.onBusy(false);
      job.resolve(result);
      this.pump();
    }
    restart(result) {
      this.worker.terminate();
      this.start();
      this.finish(result);
    }
    cancel() { if (this.current) this.restart({ ok: false, error: 'Rechnung abgebrochen.' }); }
  }
  root.CAS.WorkerClient = WorkerClient;
})(self);
