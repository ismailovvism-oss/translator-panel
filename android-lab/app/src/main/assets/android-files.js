/* File System Access facade backed by Android's user-selected document grants. */
(() => {
  const pending = new Map(); let seq = 0;
  window.androidFileResult = (id, result) => {
    const job = pending.get(id); if (!job) return; pending.delete(id);
    if (result.error) job.reject(new DOMException(result.error, result.name || 'OperationError'));
    else job.resolve(revive(result.value));
  };
  const request = (op, args = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, {resolve, reject});
    NativeFiles.request(id, JSON.stringify({op, ...args}));
  });
  class Handle {
    constructor(data) { Object.assign(this, data); }
    queryPermission() { return request('permission', {handle: this}); }
    requestPermission() { return this.queryPermission(); }
    async isSameEntry(other) { return !!other && this.root === other.root && this.path === other.path; }
    getDirectoryHandle(name, options = {}) { return request('child', {handle: this, name, kind: 'directory', create: !!options.create}); }
    getFileHandle(name, options = {}) { return request('child', {handle: this, name, kind: 'file', create: !!options.create}); }
    async *entries() { for (const h of await request('list', {handle: this})) yield [h.name, h]; }
    async *values() { for await (const [, h] of this.entries()) yield h; }
    async getFile() {
      const text = await request('read', {handle: this});
      return new File([text], this.name, {type: 'text/plain'});
    }
    async createWritable() {
      let text = null, closed = false;
      return {
        write: async value => {
          if (closed) throw new Error('Запись уже закрыта');
          if (typeof value !== 'string') throw new Error('Ожидался текст UTF-8');
          text = value;
        },
        close: async () => { if (closed) return; closed = true; if (text !== null) await request('write', {handle: this, text}); },
        abort: async () => { closed = true; text = null; }
      };
    }
    removeEntry(name) { return request('remove', {handle: this, name}); }
  }
  function revive(value) {
    if (value && value.androidDocument === true) return new Handle(value);
    if (Array.isArray(value)) return value.map(revive);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,revive(v)]));
    return value;
  }
  window.androidRevive = revive;
  window.showDirectoryPicker = () => request('pick', {kind: 'directory'});
  window.showOpenFilePicker = async () => [await request('pick', {kind: 'file'})];
  // Older Android WebViews may not provide these ES2022/2023 helpers.
  if (!Array.prototype.findLast) Array.prototype.findLast = function(fn) { for(let i=this.length-1;i>=0;i--)if(fn(this[i],i,this))return this[i]; };
  if (!Array.prototype.findLastIndex) Array.prototype.findLastIndex = function(fn) { for(let i=this.length-1;i>=0;i--)if(fn(this[i],i,this))return i; return -1; };
})();
