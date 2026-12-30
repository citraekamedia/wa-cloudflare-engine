import {prepareWAMessageMedia} from '@whiskeysockets/baileys';
import {Buffer} from 'node:buffer';
import {promises as fs} from 'node:fs';
export const MEDIA_FIXTURE='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK5j5M/9k=';
// Synthetic fixture, real Baileys encryption and message encoding, mock uploader.
// No socket, no network, no customer data.
export async function probeMedia(){
 const image=Buffer.from(MEDIA_FIXTURE,'base64');let uploaded=false;
 const msg=await prepareWAMessageMedia({image,jpegThumbnail:image,width:16,height:16,mimetype:'image/jpeg',caption:'Runtime test'},{upload:async path=>{
  const bytes=await fs.readFile(path);
  if(bytes.length<=image.length||bytes.equals(image))throw Error('Unexpected encrypted file');
  uploaded=true;
  return {mediaUrl:'https://example.invalid/probe',directPath:'/test'};
 }});
 if(!uploaded||!msg.imageMessage?.mediaKey||!msg.imageMessage.fileEncSha256)throw Error('Media metadata missing');
 return {encryption:true,encoding:true,mockUpload:true,liveUpload:false};
}
