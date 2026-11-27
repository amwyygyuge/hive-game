export class RuntimeOverlay {
  private readonly root=document.createElement('section');
  constructor(container:HTMLElement) {
    this.root.className='runtime-overlay';this.root.hidden=true;this.root.setAttribute('role','dialog');this.root.setAttribute('aria-modal','true');this.root.setAttribute('aria-label','资源与图形恢复');container.append(this.root);
  }
  show(message:string,actions:readonly {label:string;run:()=>void}[]=[]):void {
    this.root.replaceChildren();this.root.hidden=false;
    const title=document.createElement('h2');title.textContent='设施连接';
    const status=document.createElement('p');status.textContent=message;status.setAttribute('role','status');this.root.append(title,status);
    for(const action of actions) {
      const button=document.createElement('button');button.className='primary';button.textContent=action.label;button.onclick=action.run;this.root.append(button);
    }
    this.root.querySelector('button')?.focus();
  }
  hide():void {this.root.hidden=true;this.root.replaceChildren();}
  dispose():void {this.root.remove();}
}
