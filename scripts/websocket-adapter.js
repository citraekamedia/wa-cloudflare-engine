/* WA_CF_SOCKET */
/* replacement transport for Baileys 7.3.1, MIT upstream notice in docs. */
import { Buffer } from 'node:buffer';
import { AbstractSocketClient } from './types.js';
export class WebSocketClient extends AbstractSocketClient {
  socket=null;
  pending=false;
  generation=0;
  handshake=null;
  get isOpen(){return this.socket?.readyState===1}
  get isClosed(){return !this.pending && (!this.socket || this.socket.readyState===3)}
  get isClosing(){return this.socket?.readyState===2}
  get isConnecting(){return this.pending || this.socket?.readyState===0}
  connect(){
    if(this.pending || this.isOpen)return;
    this.pending=true;
    const generation=++this.generation;
    void this.upgrade(generation);
  }
  async upgrade(generation){
    const controller=new AbortController();
    this.handshake=controller;
    const timer=setTimeout(()=>controller.abort(Error('WebSocket handshake timeout')),this.config.connectTimeoutMs);
    try {
      if(this.config.agent)throw Error('Custom proxy agents unsupported');
      const url=new URL(this.url);
      url.protocol='https:';
      const headers=new Headers(this.config.options?.headers);
      headers.set('Upgrade','websocket');
      headers.set('Origin','https://web.whatsapp.com');
      const response=await fetch(url,{headers,redirect:'manual',signal:controller.signal});
      clearTimeout(timer);
      if(this.handshake===controller)this.handshake=null;
      const socket=response.webSocket;
      if(response.status!==101 || !socket)throw Error('WebSocket upgrade returned '+response.status);
      if(generation!==this.generation||controller.signal.aborted){socket.accept();socket.close(1000);if(generation===this.generation)throw Error('WebSocket handshake timeout');return}
      this.socket=socket;
      socket.binaryType='arraybuffer';
      socket.addEventListener('message',event=>{
        if(generation!==this.generation)return;
        if(event.data instanceof ArrayBuffer)this.emit('message',Buffer.from(event.data));
        else if(typeof event.data==='string')this.emit('message',Buffer.from(event.data));
        else this.emit('error',Error('Unsupported WebSocket frame'));
      });
      socket.addEventListener('close',event=>{if(generation===this.generation){this.socket=null;this.emit('close',event.code,Buffer.from(event.reason))}});
      socket.addEventListener('error',()=>{if(generation===this.generation)this.emit('error',Error('Outbound WebSocket error'))});
      socket.accept();
      this.pending=false;
      this.emit('open');
    } catch(error){
      if(generation!==this.generation)return;
      this.pending=false;
      this.emit('error',error);
    } finally {
      clearTimeout(timer);
      if(this.handshake===controller)this.handshake=null;
    }
  }
  async close(){
    ++this.generation;
    this.handshake?.abort();this.handshake=null;
    this.pending=false;
    const socket=this.socket;this.socket=null;
    if(socket?.readyState===1)socket.close(1000,'Stopped');
  }
  send(data,cb){
    try{if(!this.isOpen)throw Error('Socket not open');this.socket.send(data);cb?.();return true}
    catch(error){cb?.(error);return false}
  }
}
