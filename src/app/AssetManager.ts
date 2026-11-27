interface Entry<T> {promise:Promise<T>;value?:T;error?:string}

/** Owns shared resources; instance-owned materials/skeletons are disposed by their views. */
export class AssetManager<T> {
  private readonly entries=new Map<string,Entry<T>>();
  private isDisposed=false;
  private readonly requests=new AbortController();
  constructor(private readonly adapter:{load:(key:string,signal:AbortSignal)=>Promise<T>;release:(value:T)=>void}) {}

  load(key:string):Promise<T> {
    if(this.isDisposed) return Promise.reject(new Error('资源管理器已释放'));
    const cached=this.entries.get(key);
    if(cached&&!cached.error) return cached.promise;
    const entry:Entry<T>={promise:Promise.resolve().then(()=>this.adapter.load(key,this.requests.signal))};
    entry.promise=entry.promise.then(value=>{
      if(this.isDisposed) {this.adapter.release(value);throw new Error('加载已取消');}
      entry.value=value;return value;
    }).catch((error:unknown)=>{entry.error=error instanceof Error?error.message:String(error);throw error;});
    this.entries.set(key,entry);return entry.promise;
  }
  get(key:string):T|undefined {return this.entries.get(key)?.value;}
  getDiagnostics():{loaded:number;pending:number;failed:string[]} {
    const entries=[...this.entries];
    return {loaded:entries.filter(([,entry])=>entry.value!==undefined).length,pending:entries.filter(([,entry])=>!entry.value&&!entry.error).length,failed:entries.filter(([,entry])=>entry.error).map(([key,entry])=>`${key}: ${entry.error}`)};
  }
  dispose():void {
    if(this.isDisposed) return;
    this.isDisposed=true;this.requests.abort();
    for(const entry of this.entries.values()) {if(entry.value!==undefined) this.adapter.release(entry.value);}
    this.entries.clear();
  }
}
